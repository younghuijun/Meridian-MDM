package com.enterprise.mdm.integration.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.security.MdmSecurityContext;
import com.enterprise.mdm.common.security.MdmSecurityContextHolder;
import com.enterprise.mdm.common.security.SecurityAuditRecorder;
import com.enterprise.mdm.common.util.CryptoService;
import com.enterprise.mdm.integration.entity.MdmSubApiAuditLog;
import com.enterprise.mdm.integration.entity.MdmSubscriptionApiKey;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.integration.mapper.MdmSubApiAuditLogMapper;
import com.enterprise.mdm.integration.mapper.MdmSubscriptionApiKeyMapper;
import com.enterprise.mdm.integration.mapper.MdmSubscriptionViewMapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * 数据订阅服务治理、API Key 双向授权、开放消费网关与调用审计服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SubscriptionService {

    private static final DateTimeFormatter MINUTE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final MdmSubscriptionViewMapper subViewMapper;
    private final MdmSubscriptionApiKeyMapper apiKeyMapper;
    private final MdmSubApiAuditLogMapper auditLogMapper;
    private final SubscriptionQueryService queryService;
    private final SubscriptionDbViewService dbViewService;
    private final CryptoService cryptoService;
    private final ObjectMapper objectMapper;
    private final ObjectProvider<SecurityAuditRecorder> auditRecorderProvider;

    // ==================== 订阅服务 CRUD ====================

    public List<MdmSubscriptionView> listSubscriptions(String modelKey) {
        LambdaQueryWrapper<MdmSubscriptionView> qw = new LambdaQueryWrapper<>();
        if (modelKey != null && !modelKey.isBlank()) {
            qw.eq(MdmSubscriptionView::getModelKey, modelKey);
        }
        qw.orderByDesc(MdmSubscriptionView::getUpdatedAt);
        return subViewMapper.selectList(qw);
    }

    public MdmSubscriptionView requireSubscription(String id) {
        MdmSubscriptionView view = subViewMapper.selectById(id);
        if (view == null) {
            throw new MdmException(404, "订阅服务不存在: " + id);
        }
        return view;
    }

    @Transactional
    public MdmSubscriptionView saveSubscription(MdmSubscriptionView req, List<String> boundApiKeyIds) {
        if (req.getName() == null || req.getName().isBlank()) {
            throw new MdmException(400, "订阅服务名称不能为空");
        }
        if (req.getViewCode() == null || req.getViewCode().isBlank()) {
            throw new MdmException(400, "订阅编码 (viewCode) 不能为空");
        }
        req.setViewCode(req.getViewCode().trim());
        if (req.getId() == null || req.getId().isBlank()) {
            req.setId("sub-" + UUID.randomUUID().toString().substring(0, 8));
        }
        if (req.getVersionBindMode() == null || req.getVersionBindMode().isBlank()) {
            req.setVersionBindMode((req.getVersionId() != null && !req.getVersionId().isBlank() && (req.getVersionFlag() == null || req.getVersionFlag().isBlank())) ? "VERSION" : "FLAG");
        }
        if (req.getObjectType() == null || req.getObjectType().isBlank()) {
            req.setObjectType("ENTITY");
        }
        if (req.getFormat() == null || req.getFormat().isBlank()) {
            req.setFormat(queryService.normalizeFormat(req, req.getObjectType()));
        }
        if (req.getFilterLogic() == null || req.getFilterLogic().isBlank()) {
            req.setFilterLogic("AND");
        }
        if (req.getFields() == null || req.getFields().isBlank()) req.setFields("[]");
        if (req.getFilterConditions() == null || req.getFilterConditions().isBlank()) req.setFilterConditions("[]");
        if (req.getMaskedFields() == null || req.getMaskedFields().isBlank()) req.setMaskedFields("[]");
        if (req.getProtocols() == null || req.getProtocols().isBlank()) req.setProtocols("[\"WEB_API\"]");
        if (req.getSubscribers() == null || req.getSubscribers().isBlank()) req.setSubscribers("[]");
        if (req.getStatus() == null || req.getStatus().isBlank()) req.setStatus("Active");
        req.setUpdatedAt(LocalDateTime.now().format(MINUTE_FMT));

        MdmSubscriptionView existing = subViewMapper.selectById(req.getId());
        MdmSubscriptionView dupCode = subViewMapper.selectOne(new LambdaQueryWrapper<MdmSubscriptionView>()
                .eq(MdmSubscriptionView::getViewCode, req.getViewCode()));
        if (dupCode != null && !dupCode.getId().equals(req.getId())) {
            throw new MdmException(400, "订阅编码 [" + req.getViewCode() + "] 已存在，请使用唯一编码");
        }

        if (existing == null) {
            if (req.getCreatedBy() == null || req.getCreatedBy().isBlank()) {
                req.setCreatedBy(MdmSecurityContextHolder.get().getUsername());
            }
            subViewMapper.insert(req);
        } else {
            if (req.getCreatedBy() == null) req.setCreatedBy(existing.getCreatedBy());
            subViewMapper.updateById(req);
        }

        if (boundApiKeyIds != null) {
            syncApiKeyBindingsForSubscription(req, boundApiKeyIds);
        }
        dbViewService.syncDbViewForSubscription(req);
        return subViewMapper.selectById(req.getId());
    }

    @Transactional
    public MdmSubscriptionView toggleSubscriptionStatus(String id, String status) {
        MdmSubscriptionView view = requireSubscription(id);
        String next = (status != null && !status.isBlank())
                ? status
                : ("Active".equalsIgnoreCase(view.getStatus()) ? "Disabled" : "Active");
        view.setStatus(next);
        view.setUpdatedAt(LocalDateTime.now().format(MINUTE_FMT));
        subViewMapper.updateById(view);
        dbViewService.syncDbViewForSubscription(view);
        return subViewMapper.selectById(id);
    }

    @Transactional
    public void deleteSubscription(String id) {
        MdmSubscriptionView view = requireSubscription(id);
        dbViewService.dropDbViewIfExists(view);
        // 从所有 API Key 解除该订阅的绑定
        List<MdmSubscriptionApiKey> keys = apiKeyMapper.selectList(null);
        for (MdmSubscriptionApiKey k : keys) {
            List<String> boundIds = queryService.parseJsonStringList(k.getBoundSubscriptionIds());
            List<String> allowed = queryService.parseJsonStringList(k.getAllowedViews());
            boolean changed = boundIds.removeIf(id::equals) | allowed.removeIf(v -> v.equals(view.getViewCode()));
            if (changed) {
                k.setBoundSubscriptionIds(writeJson(boundIds));
                k.setAllowedViews(writeJson(allowed));
                apiKeyMapper.updateById(k);
            }
        }
        auditLogMapper.delete(new LambdaQueryWrapper<MdmSubApiAuditLog>().eq(MdmSubApiAuditLog::getSubscriptionId, id));
        subViewMapper.deleteById(id);
    }

    public Map<String, Object> previewSubscription(String id) {
        return queryService.executeQuery(requireSubscription(id));
    }

    // ==================== API Key 授权管理 ====================

    public List<MdmSubscriptionApiKey> listApiKeys() {
        return apiKeyMapper.selectList(new LambdaQueryWrapper<MdmSubscriptionApiKey>()
                .orderByDesc(MdmSubscriptionApiKey::getCreatedAt));
    }

    @Transactional
    public Map<String, Object> createApiKey(
            String consumerName,
            String consumerSystem,
            List<String> boundSubscriptionIds,
            List<String> allowedViews,
            Integer rateLimitQps,
            String description,
            String status) {
        if (consumerName == null || consumerName.isBlank()) {
            throw new MdmException(400, "API Key 名称/消费方名称不能为空");
        }
        String randomPart = UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        String rawKey = "mdm_ak_live_" + randomPart;
        String prefix = rawKey.substring(0, 18) + "...";
        String hash = cryptoService.sha256Hex(rawKey);

        ResolvedBindings bindings = resolveBindings(boundSubscriptionIds, allowedViews);
        MdmSecurityContext ctx = MdmSecurityContextHolder.get();

        MdmSubscriptionApiKey entity = new MdmSubscriptionApiKey();
        entity.setId("ak-" + UUID.randomUUID().toString().substring(0, 8));
        entity.setConsumerName(consumerName.trim());
        entity.setConsumerSystem(consumerSystem != null ? consumerSystem.trim() : "");
        entity.setKeyPrefix(prefix);
        entity.setKeyHash(hash);
        entity.setBoundSubscriptionIds(writeJson(bindings.subscriptionIds()));
        entity.setAllowedViews(writeJson(bindings.viewCodes()));
        entity.setRateLimitQps(rateLimitQps != null && rateLimitQps > 0 ? rateLimitQps : 200);
        entity.setDescription(description != null ? description.trim() : "");
        entity.setStatus(status != null && !status.isBlank() ? status : "ACTIVE");
        entity.setCreatedBy(ctx.getUsername());
        entity.setCreatedAt(LocalDateTime.now());
        apiKeyMapper.insert(entity);

        SecurityAuditRecorder recorder = auditRecorderProvider.getIfAvailable();
        if (recorder != null) {
            recorder.recordAudit(ctx.getUsername(), "API_KEY_CREATE", entity.getId(),
                    "为消费方 [" + consumerName.trim() + "] 生成订阅 API Key (" + prefix + ")");
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("apiKey", entity);
        res.put("plainKey", rawKey);
        return res;
    }

    @Transactional
    public MdmSubscriptionApiKey updateApiKey(
            String id,
            String consumerName,
            String consumerSystem,
            List<String> boundSubscriptionIds,
            List<String> allowedViews,
            Integer rateLimitQps,
            String description,
            String status) {
        MdmSubscriptionApiKey key = apiKeyMapper.selectById(id);
        if (key == null) {
            throw new MdmException(404, "API Key 不存在: " + id);
        }
        if (consumerName != null && !consumerName.isBlank()) key.setConsumerName(consumerName.trim());
        if (consumerSystem != null) key.setConsumerSystem(consumerSystem.trim());
        if (boundSubscriptionIds != null || allowedViews != null) {
            ResolvedBindings bindings = resolveBindings(boundSubscriptionIds, allowedViews);
            key.setBoundSubscriptionIds(writeJson(bindings.subscriptionIds()));
            key.setAllowedViews(writeJson(bindings.viewCodes()));
        }
        if (rateLimitQps != null && rateLimitQps > 0) key.setRateLimitQps(rateLimitQps);
        if (description != null) key.setDescription(description.trim());
        if (status != null && !status.isBlank()) key.setStatus(status);
        apiKeyMapper.updateById(key);
        return key;
    }

    @Transactional
    public MdmSubscriptionApiKey toggleApiKeyStatus(String id, String status) {
        MdmSubscriptionApiKey key = apiKeyMapper.selectById(id);
        if (key == null) {
            throw new MdmException(404, "API Key 不存在: " + id);
        }
        boolean isActive = "ACTIVE".equalsIgnoreCase(key.getStatus());
        String next = (status != null && !status.isBlank()) ? status : (isActive ? "DISABLED" : "ACTIVE");
        key.setStatus(next);
        apiKeyMapper.updateById(key);
        return key;
    }

    @Transactional
    public Map<String, Object> resetApiKey(String id) {
        MdmSubscriptionApiKey key = apiKeyMapper.selectById(id);
        if (key == null) {
            throw new MdmException(404, "API Key 不存在: " + id);
        }
        String randomPart = UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        String rawKey = "mdm_ak_live_" + randomPart;
        key.setKeyPrefix(rawKey.substring(0, 18) + "...");
        key.setKeyHash(cryptoService.sha256Hex(rawKey));
        apiKeyMapper.updateById(key);

        SecurityAuditRecorder recorder = auditRecorderProvider.getIfAvailable();
        if (recorder != null) {
            recorder.recordAudit(MdmSecurityContextHolder.get().getUsername(), "API_KEY_RESET", id,
                    "重置消费方 [" + key.getConsumerName() + "] 的订阅 API Key");
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("apiKey", key);
        res.put("plainKey", rawKey);
        return res;
    }

    @Transactional
    public void deleteApiKey(String id) {
        MdmSubscriptionApiKey key = apiKeyMapper.selectById(id);
        if (key == null) {
            throw new MdmException(404, "API Key 不存在: " + id);
        }
        apiKeyMapper.deleteById(id);
        SecurityAuditRecorder recorder = auditRecorderProvider.getIfAvailable();
        if (recorder != null) {
            recorder.recordAudit(MdmSecurityContextHolder.get().getUsername(), "API_KEY_DELETE", id,
                    "删除消费方 [" + key.getConsumerName() + "] 的订阅 API Key");
        }
    }

    // ==================== 开放数据消费网关 & 审计 ====================

    @SuppressWarnings("unchecked")
    public Map<String, Object> consumeOpenSubscription(
            String viewCode,
            String rawApiKey,
            int page,
            int pageSize,
            String clientIp,
            String source) {
        long start = System.currentTimeMillis();
        MdmSubscriptionView view = subViewMapper.selectOne(new LambdaQueryWrapper<MdmSubscriptionView>()
                .eq(MdmSubscriptionView::getViewCode, viewCode));
        if (view == null) {
            throw new MdmException(404, "订阅视图不存在: " + viewCode);
        }
        if (!"Active".equalsIgnoreCase(view.getStatus())) {
            String msg = "订阅服务 [" + viewCode + "] 当前处于已禁用状态，拒绝外部数据拉取。";
            recordAudit(view, null, "未识别调用方", null, 403, 0, start, clientIp, msg, source);
            throw new MdmException(403, msg);
        }
        if (rawApiKey == null || rawApiKey.isBlank()) {
            String msg = "请求头缺少 X-API-Key 访问凭证；Web API 必须绑定有效 API Key 后方可访问。";
            recordAudit(view, null, "匿名调用（缺失 Key）", null, 401, 0, start, clientIp, msg, source);
            throw new MdmException(401, msg);
        }
        String hash = cryptoService.sha256Hex(rawApiKey.trim());
        MdmSubscriptionApiKey key = apiKeyMapper.selectOne(new LambdaQueryWrapper<MdmSubscriptionApiKey>()
                .eq(MdmSubscriptionApiKey::getKeyHash, hash));
        if (key == null) {
            String msg = "提供的 X-API-Key 无效或不存在。";
            recordAudit(view, null, "未知凭证", safePrefix(rawApiKey), 401, 0, start, clientIp, msg, source);
            throw new MdmException(401, msg);
        }
        if (!"ACTIVE".equalsIgnoreCase(key.getStatus())) {
            String msg = "API Key [" + key.getConsumerName() + "] 已被禁用或吊销，无法访问任何订阅数据。";
            recordAudit(view, key.getId(), key.getConsumerName(), key.getKeyPrefix(), 401, 0, start, clientIp, msg, source);
            throw new MdmException(401, msg);
        }
        if (!isKeyAuthorizedForView(key, view)) {
            String msg = "API Key [" + key.getConsumerName() + "] 未绑定订阅服务 [" + viewCode + "]，无权访问该数据视图。";
            recordAudit(view, key.getId(), key.getConsumerName(), key.getKeyPrefix(), 403, 0, start, clientIp, msg, source);
            throw new MdmException(403, msg);
        }

        key.setLastUsedAt(LocalDateTime.now());
        apiKeyMapper.updateById(key);

        Map<String, Object> full = queryService.executeQuery(view);
        List<Map<String, Object>> allRecords = (List<Map<String, Object>>) full.getOrDefault("records", List.of());
        int safePage = Math.max(1, page);
        int safeSize = Math.max(1, Math.min(pageSize, 500));
        int fromIdx = Math.min((safePage - 1) * safeSize, allRecords.size());
        int toIdx = Math.min(fromIdx + safeSize, allRecords.size());
        List<Map<String, Object>> sliced = allRecords.subList(fromIdx, toIdx);

        recordAudit(view, key.getId(), key.getConsumerName(), key.getKeyPrefix(), 200, sliced.size(), start, clientIp,
                "拉取成功（page=" + safePage + ", pageSize=" + safeSize + ", total=" + allRecords.size() + "）", source);

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("subscriptionCode", view.getViewCode());
        data.put("viewCode", view.getViewCode());
        data.put("subscriptionName", view.getName());
        data.put("viewName", view.getName());
        data.put("modelKey", view.getModelKey());
        data.put("objectType", full.get("objectType"));
        data.put("format", full.get("format"));
        data.put("versionFlag", view.getVersionFlag());
        data.put("resolvedVersionId", full.get("resolvedVersionId"));
        data.put("resolvedVersion", full.get("resolvedVersionName"));
        data.put("authorizedClient", key.getConsumerName());
        data.put("page", safePage);
        data.put("pageSize", safeSize);
        data.put("total", allRecords.size());
        data.put("records", sliced);
        return data;
    }

    /**
     * 控制台 Web API 鉴权沙箱调试：不抛出 401/403 异常，完整返回 HTTP 状态码、耗时与 JSON 报文并写入审计日志
     */
    public Map<String, Object> sandboxTest(String subscriptionId, String rawApiKey, int page, int pageSize, String clientIp) {
        MdmSubscriptionView view = requireSubscription(subscriptionId);
        String endpoint = "/api/v1/open/subscriptions/" + view.getViewCode();
        long start = System.currentTimeMillis();
        try {
            Map<String, Object> data = consumeOpenSubscription(view.getViewCode(), rawApiKey, page, pageSize, clientIp, "SANDBOX");
            int latency = (int) Math.max(1, System.currentTimeMillis() - start);
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("code", 200);
            payload.put("message", "success");
            payload.put("data", data);
            payload.put("timestamp", System.currentTimeMillis());

            Map<String, Object> res = new LinkedHashMap<>();
            res.put("httpStatus", 200);
            res.put("latencyMs", latency);
            res.put("endpoint", endpoint);
            res.put("payload", payload);
            return res;
        } catch (MdmException ex) {
            int latency = (int) Math.max(1, System.currentTimeMillis() - start);
            String errorCode = ex.getCode() == 401 ? "UNAUTHORIZED" : ex.getCode() == 403 ? "FORBIDDEN" : "ERROR";
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("code", ex.getCode());
            payload.put("error", errorCode);
            payload.put("message", ex.getMessage());
            payload.put("timestamp", System.currentTimeMillis());

            Map<String, Object> res = new LinkedHashMap<>();
            res.put("httpStatus", ex.getCode());
            res.put("errorCode", errorCode);
            res.put("latencyMs", latency);
            res.put("endpoint", endpoint);
            res.put("payload", payload);
            return res;
        }
    }

    public List<MdmSubApiAuditLog> listAuditLogs(String subscriptionId, String statusFilter) {
        LambdaQueryWrapper<MdmSubApiAuditLog> qw = new LambdaQueryWrapper<MdmSubApiAuditLog>()
                .eq(MdmSubApiAuditLog::getSubscriptionId, subscriptionId);
        if ("SUCCESS".equalsIgnoreCase(statusFilter)) {
            qw.eq(MdmSubApiAuditLog::getHttpStatus, 200);
        } else if ("BLOCKED".equalsIgnoreCase(statusFilter)) {
            qw.ne(MdmSubApiAuditLog::getHttpStatus, 200);
        }
        qw.orderByDesc(MdmSubApiAuditLog::getCalledAt).last("LIMIT 200");
        return auditLogMapper.selectList(qw);
    }

    private boolean isKeyAuthorizedForView(MdmSubscriptionApiKey key, MdmSubscriptionView view) {
        List<String> boundIds = queryService.parseJsonStringList(key.getBoundSubscriptionIds());
        List<String> allowedViews = queryService.parseJsonStringList(key.getAllowedViews());
        if (boundIds.contains(view.getId())) return true;
        if (allowedViews.contains(view.getViewCode())) return true;
        return false;
    }

    private void syncApiKeyBindingsForSubscription(MdmSubscriptionView view, List<String> selectedKeyIds) {
        Set<String> targetSet = new HashSet<>(selectedKeyIds);
        List<MdmSubscriptionApiKey> allKeys = apiKeyMapper.selectList(null);
        for (MdmSubscriptionApiKey k : allKeys) {
            List<String> boundIds = queryService.parseJsonStringList(k.getBoundSubscriptionIds());
            List<String> allowed = queryService.parseJsonStringList(k.getAllowedViews());
            boolean shouldBind = targetSet.contains(k.getId());
            boolean changed = false;
            if (shouldBind) {
                if (!boundIds.contains(view.getId())) {
                    boundIds.add(view.getId());
                    changed = true;
                }
                if (!allowed.contains(view.getViewCode())) {
                    allowed.add(view.getViewCode());
                    changed = true;
                }
            } else {
                if (boundIds.removeIf(id -> id.equals(view.getId()))) changed = true;
                if (allowed.removeIf(vc -> vc.equals(view.getViewCode()))) changed = true;
            }
            if (changed) {
                k.setBoundSubscriptionIds(writeJson(boundIds));
                k.setAllowedViews(writeJson(allowed));
                apiKeyMapper.updateById(k);
            }
        }
    }

    private record ResolvedBindings(List<String> subscriptionIds, List<String> viewCodes) {}

    private ResolvedBindings resolveBindings(List<String> boundSubscriptionIds, List<String> allowedViews) {
        LinkedHashSet<String> ids = new LinkedHashSet<>();
        LinkedHashSet<String> codes = new LinkedHashSet<>();
        List<MdmSubscriptionView> all = subViewMapper.selectList(null);
        Map<String, MdmSubscriptionView> byId = new HashMap<>();
        Map<String, MdmSubscriptionView> byCode = new HashMap<>();
        for (MdmSubscriptionView v : all) {
            byId.put(v.getId(), v);
            byCode.put(v.getViewCode(), v);
        }
        if (boundSubscriptionIds != null) {
            for (String id : boundSubscriptionIds) {
                if (id == null || id.isBlank()) continue;
                ids.add(id);
                MdmSubscriptionView v = byId.get(id);
                if (v != null) codes.add(v.getViewCode());
            }
        }
        if (allowedViews != null) {
            for (String vc : allowedViews) {
                if (vc == null || vc.isBlank()) continue;
                codes.add(vc);
                MdmSubscriptionView v = byCode.get(vc);
                if (v != null) ids.add(v.getId());
            }
        }
        return new ResolvedBindings(new ArrayList<>(ids), new ArrayList<>(codes));
    }

    private void recordAudit(
            MdmSubscriptionView view,
            String apiKeyId,
            String callerName,
            String keyPrefix,
            int httpStatus,
            int recordCount,
            long startMs,
            String clientIp,
            String message,
            String source) {
        MdmSubApiAuditLog logRow = new MdmSubApiAuditLog();
        logRow.setId("audit-" + UUID.randomUUID().toString().substring(0, 8));
        logRow.setSubscriptionId(view.getId());
        logRow.setViewCode(view.getViewCode());
        logRow.setApiKeyId(apiKeyId);
        logRow.setCallerName(callerName != null ? callerName : "未知调用方");
        logRow.setKeyPrefix(keyPrefix);
        logRow.setHttpStatus(httpStatus);
        logRow.setRecordCount(recordCount);
        logRow.setLatencyMs((int) Math.max(1, System.currentTimeMillis() - startMs));
        logRow.setClientIp(clientIp != null && !clientIp.isBlank() ? clientIp : "127.0.0.1");
        logRow.setMessage(message);
        logRow.setSource(source != null ? source : "OPEN_API");
        logRow.setCalledAt(LocalDateTime.now());
        auditLogMapper.insert(logRow);
    }

    private String safePrefix(String rawKey) {
        if (rawKey == null || rawKey.isBlank()) return null;
        String t = rawKey.trim();
        return t.length() > 16 ? t.substring(0, 16) + "..." : t;
    }

    private String writeJson(Object obj) {
        try {
            return objectMapper.writeValueAsString(obj);
        } catch (Exception e) {
            return "[]";
        }
    }
}
