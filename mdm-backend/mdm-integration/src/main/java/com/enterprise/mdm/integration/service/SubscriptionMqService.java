package com.enterprise.mdm.integration.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.util.CryptoService;
import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.integration.entity.MdmMqConnector;
import com.enterprise.mdm.integration.entity.MdmSubOutbox;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.integration.mapper.MdmMqConnectorMapper;
import com.enterprise.mdm.integration.mapper.MdmSubOutboxMapper;
import com.enterprise.mdm.integration.mapper.MdmSubscriptionViewMapper;
import com.enterprise.mdm.version.event.VersionLifecycleEvent;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.CommonClientConfigs;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.DescribeClusterResult;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.clients.producer.RecordMetadata;
import org.apache.kafka.common.Node;
import org.apache.kafka.common.config.SaslConfigs;
import org.apache.kafka.common.serialization.StringSerializer;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

/**
 * MQ 连接器管理 + CloudEvents 1.0 Outbox 投递与死信重投服务（本期支持 Apache Kafka）
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SubscriptionMqService implements MqPublisherSpi {

    private final MdmMqConnectorMapper connectorMapper;
    private final MdmSubOutboxMapper outboxMapper;
    private final MdmSubscriptionViewMapper subViewMapper;
    private final SubscriptionQueryService queryService;
    private final CryptoService cryptoService;
    private final ObjectMapper objectMapper;

    // ==================== MQ 连接器管理 ====================

    public List<MdmMqConnector> listConnectors() {
        return connectorMapper.selectList(new LambdaQueryWrapper<MdmMqConnector>()
                .orderByDesc(MdmMqConnector::getCreatedAt));
    }

    @Transactional
    public MdmMqConnector saveConnector(MdmMqConnector req) {
        if (req.getName() == null || req.getName().isBlank()) {
            throw new MdmException(400, "连接器名称不能为空");
        }
        if (req.getEndpoints() == null || req.getEndpoints().isBlank()) {
            throw new MdmException(400, "Broker 地址 (Endpoints) 不能为空");
        }
        String brokerType = req.getBrokerType() != null && !req.getBrokerType().isBlank()
                ? req.getBrokerType().toUpperCase(Locale.ROOT) : "KAFKA";
        if (!"KAFKA".equals(brokerType)) {
            throw new MdmException(400, "当前版本仅支持 Apache Kafka 连接器，" + brokerType + " 将在后续版本开放");
        }
        req.setBrokerType(brokerType);
        if (req.getAuthType() == null || req.getAuthType().isBlank()) {
            req.setAuthType("NONE");
        }
        if (req.getStatus() == null || req.getStatus().isBlank()) {
            req.setStatus("Active");
        }

        boolean isNew = req.getId() == null || req.getId().isBlank();
        MdmMqConnector existing = isNew ? null : connectorMapper.selectById(req.getId());
        if (isNew || existing == null) {
            if (isNew) {
                req.setId("mq-" + UUID.randomUUID().toString().substring(0, 8));
            }
            if (req.getSecret() != null && !req.getSecret().isBlank()) {
                req.setSecretEncrypted(cryptoService.encrypt(req.getSecret().trim()));
                req.setSecretMasked(MaskingUtil.maskSecret(req.getSecret().trim()));
            }
            req.setCreatedAt(LocalDateTime.now());
            connectorMapper.insert(req);
        } else {
            if (req.getSecret() != null && !req.getSecret().isBlank()) {
                req.setSecretEncrypted(cryptoService.encrypt(req.getSecret().trim()));
                req.setSecretMasked(MaskingUtil.maskSecret(req.getSecret().trim()));
            } else {
                req.setSecretEncrypted(existing.getSecretEncrypted());
                req.setSecretMasked(existing.getSecretMasked());
            }
            req.setCreatedAt(existing.getCreatedAt());
            if (req.getLastTestStatus() == null) req.setLastTestStatus(existing.getLastTestStatus());
            if (req.getLastTestAt() == null) req.setLastTestAt(existing.getLastTestAt());
            connectorMapper.updateById(req);
        }
        req.setSecret(null);
        return req;
    }

    @Transactional
    public MdmMqConnector toggleConnectorStatus(String id, String status) {
        MdmMqConnector conn = connectorMapper.selectById(id);
        if (conn == null) {
            throw new MdmException(404, "MQ 连接器不存在: " + id);
        }
        String next = (status != null && !status.isBlank())
                ? status
                : ("Active".equalsIgnoreCase(conn.getStatus()) ? "Disabled" : "Active");
        conn.setStatus(next);
        connectorMapper.updateById(conn);
        return conn;
    }

    @Transactional
    public void deleteConnector(String id) {
        MdmMqConnector conn = connectorMapper.selectById(id);
        if (conn == null) {
            throw new MdmException(404, "MQ 连接器不存在: " + id);
        }
        connectorMapper.deleteById(id);
    }

    @Transactional
    public Map<String, Object> testConnector(String id) {
        MdmMqConnector conn = connectorMapper.selectById(id);
        if (conn == null) {
            throw new MdmException(404, "MQ 连接器不存在: " + id);
        }
        return probeEndpoints(conn, true);
    }

    public Map<String, Object> probeEndpoints(MdmMqConnector conn, boolean persist) {
        long start = System.currentTimeMillis();
        String endpoints = normalizeBootstrapServers(conn.getEndpoints());
        boolean reachable = false;
        String detail;
        AdminClient admin = null;
        try {
            Properties props = buildKafkaClientProps(conn, 5000);
            props.put(AdminClientConfig.RETRIES_CONFIG, 0);
            admin = AdminClient.create(props);
            DescribeClusterResult cluster = admin.describeCluster();
            String clusterId = cluster.clusterId().get(5, TimeUnit.SECONDS);
            Collection<Node> nodes = cluster.nodes().get(5, TimeUnit.SECONDS);
            reachable = true;
            detail = "Kafka 集群握手与认证成功 (" + endpoints + ", clusterId=" + clusterId + ", nodes=" + nodes.size() + ")";
        } catch (Exception ex) {
            detail = "Kafka Broker 连接或认证失败 (" + endpoints + "): " + rootErrorMessage(ex);
        } finally {
            if (admin != null) {
                try {
                    admin.close(Duration.ofSeconds(2));
                } catch (Exception ignored) {}
            }
        }
        int latency = (int) Math.max(1, System.currentTimeMillis() - start);
        String status = reachable ? "OK" : "FAIL";
        LocalDateTime now = LocalDateTime.now();
        if (persist && conn.getId() != null) {
            conn.setLastTestStatus(status);
            conn.setLastTestAt(now);
            connectorMapper.updateById(conn);
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("connectorId", conn.getId());
        res.put("status", status);
        res.put("reachable", reachable);
        res.put("latencyMs", latency);
        res.put("message", detail);
        res.put("testedAt", now);
        return res;
    }

    // ==================== MQ Outbox 投递与死信重投 ====================

    public List<MdmSubOutbox> listOutboxLogs(String subscriptionId) {
        return outboxMapper.selectList(new LambdaQueryWrapper<MdmSubOutbox>()
                .eq(MdmSubOutbox::getSubscriptionId, subscriptionId)
                .orderByDesc(MdmSubOutbox::getSentAt)
                .last("LIMIT 100"));
    }

    @Transactional
    public MdmSubOutbox publishForSubscription(String subscriptionId, String eventType) {
        MdmSubscriptionView view = subViewMapper.selectById(subscriptionId);
        if (view == null) {
            throw new MdmException(404, "订阅服务不存在: " + subscriptionId);
        }
        return publishInternal(view, eventType != null && !eventType.isBlank() ? eventType.toUpperCase(Locale.ROOT) : "MANUAL_REPLAY");
    }

    @SuppressWarnings("unchecked")
    private MdmSubOutbox publishInternal(MdmSubscriptionView view, String eventType) {
        Map<String, Object> mqCfg = queryService.parseJsonMap(view.getMqConfig());
        String connectorId = mqCfg.get("connectorId") != null ? String.valueOf(mqCfg.get("connectorId")) : null;
        MdmMqConnector connector = (connectorId != null && !connectorId.isBlank()) ? connectorMapper.selectById(connectorId) : null;
        String topic = mqCfg.get("topic") != null && !String.valueOf(mqCfg.get("topic")).isBlank()
                ? String.valueOf(mqCfg.get("topic"))
                : "mdm.sub." + view.getViewCode();
        String keyStrategy = mqCfg.get("keyStrategy") != null ? String.valueOf(mqCfg.get("keyStrategy")) : "ENTITY_CODE";
        int maxRetries = mqCfg.get("maxRetries") instanceof Number n ? n.intValue() : 3;

        Map<String, Object> queryRes = queryService.executeQuery(view);
        List<Map<String, Object>> allRecords = (List<Map<String, Object>>) queryRes.getOrDefault("records", List.of());
        List<Map<String, Object>> records = ("UPDATED".equals(eventType) || "CREATED".equals(eventType)) && !allRecords.isEmpty()
                ? List.of(allRecords.get(0))
                : allRecords;

        String eventId = "evt_" + Long.toString(System.currentTimeMillis(), 36) + "_" + UUID.randomUUID().toString().substring(0, 6);
        String resolvedVersionName = String.valueOf(queryRes.getOrDefault("resolvedVersionName", "VERSION_1"));
        String objectType = String.valueOf(queryRes.getOrDefault("objectType", "ENTITY"));
        String format = String.valueOf(queryRes.getOrDefault("format", "LEAF_CURRENT"));

        Map<String, Object> envelope = buildCloudEventEnvelope(view, eventId, eventType, objectType, format, resolvedVersionName, records);
        String payloadJson;
        try {
            payloadJson = objectMapper.writeValueAsString(envelope);
        } catch (Exception e) {
            payloadJson = "{}";
        }

        Object firstCode = records.isEmpty() ? view.getViewCode()
                : records.get(0).getOrDefault("Code", records.get(0).getOrDefault("ChildCode", view.getViewCode()));
        String messageKey = switch (keyStrategy) {
            case "SUBSCRIPTION_CODE" -> view.getViewCode();
            case "NONE" -> "-";
            default -> (view.getEntityKey() != null ? view.getEntityKey() : objectType) + ":" + firstCode;
        };

        MdmSubOutbox logRow = new MdmSubOutbox();
        logRow.setId("mqlog-" + UUID.randomUUID().toString().substring(0, 8));
        logRow.setSubscriptionId(view.getId());
        logRow.setConnectorId(connector != null ? connector.getId() : null);
        logRow.setConnectorName(connector != null ? connector.getName() : "未绑定连接器");
        logRow.setBrokerType(connector != null ? connector.getBrokerType() : "KAFKA");
        logRow.setTopic(topic);
        logRow.setEventId(eventId);
        logRow.setEventType(eventType);
        logRow.setMessageKey(messageKey);
        logRow.setPayloadJson(payloadJson);
        logRow.setSentAt(LocalDateTime.now());

        if (!"Active".equalsIgnoreCase(view.getStatus())) {
            logRow.setRecordCount(0);
            logRow.setStatus("DEAD");
            logRow.setRetryCount(0);
            logRow.setLatencyMs(5);
            logRow.setErrorMessage("订阅服务 [" + view.getViewCode() + "] 已禁用，投递任务已中止");
        } else if (connector == null || !"Active".equalsIgnoreCase(connector.getStatus())) {
            logRow.setRecordCount(0);
            logRow.setStatus("DEAD");
            logRow.setRetryCount(maxRetries);
            logRow.setLatencyMs(12);
            logRow.setErrorMessage(connector != null
                    ? "MQ 连接器 [" + connector.getName() + "] 当前处于禁用状态，无法建立 Broker 连接"
                    : "未关联有效的 MQ 连接器，投递失败进入死信");
        } else {
            PublishResult pr = publish(connector, topic, messageKey, payloadJson);
            logRow.setRecordCount(pr.success() ? records.size() : 0);
            logRow.setStatus(pr.success() ? "DELIVERED" : "DEAD");
            logRow.setRetryCount(pr.success() ? 0 : maxRetries);
            logRow.setLatencyMs(pr.latencyMs());
            logRow.setErrorMessage(pr.errorMessage());
        }

        outboxMapper.insert(logRow);
        return logRow;
    }

    @Transactional
    public MdmSubOutbox retryOutboxLog(String logId) {
        MdmSubOutbox row = outboxMapper.selectById(logId);
        if (row == null) {
            throw new MdmException(404, "投递日志不存在: " + logId);
        }
        MdmSubscriptionView view = subViewMapper.selectById(row.getSubscriptionId());
        if (view == null || !"Active".equalsIgnoreCase(view.getStatus())) {
            throw new MdmException(400, "关联订阅服务不存在或已禁用，无法重投");
        }
        MdmMqConnector connector = row.getConnectorId() != null ? connectorMapper.selectById(row.getConnectorId()) : null;
        if (connector == null || !"Active".equalsIgnoreCase(connector.getStatus())) {
            throw new MdmException(400, "关联 MQ 连接器不存在或已禁用，请先启用连接器后再重投");
        }
        PublishResult pr = publish(connector, row.getTopic(), row.getMessageKey(), row.getPayloadJson());
        row.setRetryCount((row.getRetryCount() != null ? row.getRetryCount() : 0) + 1);
        row.setLatencyMs(pr.latencyMs());
        row.setSentAt(LocalDateTime.now());
        if (pr.success()) {
            row.setStatus("DELIVERED");
            row.setErrorMessage(null);
            if (row.getRecordCount() == null || row.getRecordCount() == 0) {
                Map<String, Object> payload = queryService.parseJsonMap(row.getPayloadJson());
                Object mdm = payload.get("mdm");
                if (mdm instanceof Map<?, ?> m && m.get("recordCount") instanceof Number n) {
                    row.setRecordCount(n.intValue());
                }
            }
        } else {
            row.setStatus("DEAD");
            row.setErrorMessage(pr.errorMessage());
        }
        outboxMapper.updateById(row);
        return row;
    }

    @EventListener
    public void onVersionLifecycleEvent(VersionLifecycleEvent event) {
        List<MdmSubscriptionView> views = subViewMapper.selectList(new LambdaQueryWrapper<MdmSubscriptionView>()
                .eq(MdmSubscriptionView::getModelKey, event.getModelKey())
                .eq(MdmSubscriptionView::getStatus, "Active"));
        for (MdmSubscriptionView v : views) {
            List<String> protocols = queryService.parseJsonStringList(v.getProtocols());
            if (protocols.stream().noneMatch(p -> "MQ".equalsIgnoreCase(p))) {
                continue;
            }
            Map<String, Object> mqCfg = queryService.parseJsonMap(v.getMqConfig());
            Object triggersObj = mqCfg.get("triggers");
            boolean hasVersionTrigger = false;
            if (triggersObj instanceof Collection<?> col) {
                for (Object t : col) {
                    if ("VERSION_COMMIT".equalsIgnoreCase(String.valueOf(t))) {
                        hasVersionTrigger = true;
                        break;
                    }
                }
            }
            if (!hasVersionTrigger) continue;
            try {
                publishInternal(v, "VERSION_COMMIT");
            } catch (Exception e) {
                log.warn("版本事件自动触发 MQ 推送失败 [{}]: {}", v.getViewCode(), e.getMessage());
            }
        }
    }

    @Override
    public boolean supports(String brokerType) {
        return "KAFKA".equalsIgnoreCase(brokerType);
    }

    @Override
    public PublishResult publish(MdmMqConnector connector, String topic, String messageKey, String payloadJson) {
        long start = System.currentTimeMillis();
        KafkaProducer<String, String> producer = null;
        try {
            Properties props = buildKafkaClientProps(connector, 5000);
            props.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
            props.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
            props.put(ProducerConfig.ACKS_CONFIG, "all");
            props.put(ProducerConfig.RETRIES_CONFIG, 1);
            props.put(ProducerConfig.MAX_BLOCK_MS_CONFIG, 5000);
            props.put(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, 8000);
            producer = new KafkaProducer<>(props);
            String kafkaKey = (messageKey == null || "-".equals(messageKey)) ? null : messageKey;
            RecordMetadata meta = producer.send(new ProducerRecord<>(topic, kafkaKey, payloadJson))
                    .get(10, TimeUnit.SECONDS);
            int latency = (int) Math.max(1, System.currentTimeMillis() - start);
            log.info("Kafka 投递成功: connector={}, topic={}, partition={}, offset={}, key={}, latency={}ms",
                    connector.getName(), meta.topic(), meta.partition(), meta.offset(), messageKey, latency);
            return new PublishResult(true, latency, null);
        } catch (Exception ex) {
            int latency = (int) Math.max(1, System.currentTimeMillis() - start);
            String err = rootErrorMessage(ex);
            log.warn("Kafka 投递失败: connector={}, topic={}, key={}, error={}",
                    connector.getName(), topic, messageKey, err);
            return new PublishResult(false, latency, err);
        } finally {
            if (producer != null) {
                try {
                    producer.close(Duration.ofSeconds(2));
                } catch (Exception ignored) {}
            }
        }
    }

    private Properties buildKafkaClientProps(MdmMqConnector connector, int timeoutMs) {
        Properties props = new Properties();
        props.put(CommonClientConfigs.BOOTSTRAP_SERVERS_CONFIG, normalizeBootstrapServers(connector.getEndpoints()));
        String clientId = connector.getVhostOrNamespace();
        props.put(CommonClientConfigs.CLIENT_ID_CONFIG,
                clientId != null && !clientId.isBlank() ? clientId.trim() : "mdm-producer");
        props.put(CommonClientConfigs.REQUEST_TIMEOUT_MS_CONFIG, timeoutMs);
        props.put(CommonClientConfigs.DEFAULT_API_TIMEOUT_MS_CONFIG, timeoutMs);
        props.put(CommonClientConfigs.SOCKET_CONNECTION_SETUP_TIMEOUT_MS_CONFIG, Math.min(3000, timeoutMs));
        props.put(CommonClientConfigs.SOCKET_CONNECTION_SETUP_TIMEOUT_MAX_MS_CONFIG, timeoutMs);

        String authType = connector.getAuthType() != null
                ? connector.getAuthType().trim().toUpperCase(Locale.ROOT) : "NONE";
        switch (authType) {
            case "NONE" -> props.put(CommonClientConfigs.SECURITY_PROTOCOL_CONFIG, "PLAINTEXT");
            case "SASL_PLAIN", "ACCESS_KEY" -> {
                String secret = decryptConnectorSecret(connector);
                String user = connector.getUsername() != null ? connector.getUsername().trim() : "";
                props.put(CommonClientConfigs.SECURITY_PROTOCOL_CONFIG, "SASL_PLAINTEXT");
                props.put(SaslConfigs.SASL_MECHANISM, "PLAIN");
                props.put(SaslConfigs.SASL_JAAS_CONFIG,
                        "org.apache.kafka.common.security.plain.PlainLoginModule required username=\""
                                + escapeJaasValue(user) + "\" password=\"" + escapeJaasValue(secret) + "\";");
            }
            case "SASL_SCRAM" -> {
                String secret = decryptConnectorSecret(connector);
                String user = connector.getUsername() != null ? connector.getUsername().trim() : "";
                props.put(CommonClientConfigs.SECURITY_PROTOCOL_CONFIG, "SASL_PLAINTEXT");
                props.put(SaslConfigs.SASL_MECHANISM, "SCRAM-SHA-256");
                props.put(SaslConfigs.SASL_JAAS_CONFIG,
                        "org.apache.kafka.common.security.scram.ScramLoginModule required username=\""
                                + escapeJaasValue(user) + "\" password=\"" + escapeJaasValue(secret) + "\";");
            }
            default -> throw new IllegalArgumentException("不支持的 Kafka 认证方式: " + authType);
        }
        return props;
    }

    private String decryptConnectorSecret(MdmMqConnector connector) {
        if (connector.getSecretEncrypted() != null && !connector.getSecretEncrypted().isBlank()) {
            return cryptoService.decrypt(connector.getSecretEncrypted());
        }
        return "";
    }

    private String normalizeBootstrapServers(String endpoints) {
        if (endpoints == null || endpoints.isBlank()) {
            return "";
        }
        List<String> normalized = new ArrayList<>();
        for (String item : endpoints.split(",")) {
            String trimmed = item.trim().replaceFirst("^[a-zA-Z]+://", "");
            if (!trimmed.isEmpty()) {
                normalized.add(trimmed);
            }
        }
        return String.join(",", normalized);
    }

    private String escapeJaasValue(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private String rootErrorMessage(Throwable ex) {
        Throwable cur = ex;
        if (cur instanceof ExecutionException && cur.getCause() != null) {
            cur = cur.getCause();
        }
        String msg = cur.getMessage();
        return (msg != null && !msg.isBlank()) ? cur.getClass().getSimpleName() + ": " + msg : cur.getClass().getSimpleName();
    }

    private Map<String, Object> buildCloudEventEnvelope(
            MdmSubscriptionView view,
            String eventId,
            String eventType,
            String objectType,
            String format,
            String resolvedVersionName,
            List<Map<String, Object>> records) {
        Map<String, Object> env = new LinkedHashMap<>();
        env.put("specversion", "1.0");
        env.put("id", eventId);
        env.put("source", "/mdm/models/" + view.getModelKey() + "/subscriptions/" + view.getViewCode());
        env.put("type", "com.mdm.subscription." + eventType.toLowerCase(Locale.ROOT));
        env.put("time", Instant.now().toString());
        env.put("datacontenttype", "application/json");

        Map<String, Object> mdm = new LinkedHashMap<>();
        mdm.put("subscriptionCode", view.getViewCode());
        mdm.put("subscriptionName", view.getName());
        mdm.put("modelKey", view.getModelKey());
        mdm.put("version", resolvedVersionName);
        mdm.put("objectType", objectType);
        mdm.put("format", format);
        mdm.put("recordCount", records.size());
        env.put("mdm", mdm);
        env.put("data", records.size() > 10 ? records.subList(0, 10) : records);
        return env;
    }
}
