package com.enterprise.mdm.rule.cache;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.enterprise.mdm.rule.mapper.MdmBusinessRuleMapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.connection.Message;
import org.springframework.data.redis.connection.MessageListener;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

@Slf4j
@Component
@RequiredArgsConstructor
public class RuleCacheManager implements MessageListener {

    private final MdmBusinessRuleMapper ruleMapper;
    private final AviatorSandbox aviatorSandbox;
    private final ObjectMapper objectMapper;
    private final StringRedisTemplate redisTemplate;

    private final Cache<String, AtomicReference<List<CompiledRule>>> ruleCache = Caffeine.newBuilder()
            .maximumSize(500)
            .expireAfterWrite(Duration.ofMinutes(30))
            .build();

    public List<CompiledRule> getActiveRules(String modelKey, String entityKey) {
        String key = cacheKey(modelKey, entityKey);
        AtomicReference<List<CompiledRule>> ref = ruleCache.get(key, k -> new AtomicReference<>(loadAndCompile(modelKey, entityKey)));
        return ref != null ? ref.get() : Collections.emptyList();
    }

    public void refreshLocal(String modelKey, String entityKey) {
        String key = cacheKey(modelKey, entityKey);
        List<CompiledRule> compiled = loadAndCompile(modelKey, entityKey);
        AtomicReference<List<CompiledRule>> ref = ruleCache.getIfPresent(key);
        if (ref != null) {
            ref.set(compiled);
        } else {
            ruleCache.put(key, new AtomicReference<>(compiled));
        }
        log.info("Reloaded {} compiled rules for {}", compiled.size(), key);
    }

    public void broadcastReload(String modelKey, String entityKey) {
        refreshLocal(modelKey, entityKey);
        try {
            redisTemplate.convertAndSend(MdmConstants.CHANNEL_RULE_RELOAD, cacheKey(modelKey, entityKey));
        } catch (Exception ex) {
            log.warn("Failed to broadcast rule reload to Redis (local cache already refreshed): {}", ex.getMessage());
        }
    }

    @Override
    public void onMessage(Message message, byte[] pattern) {
        String payload = new String(message.getBody(), StandardCharsets.UTF_8).replace("\"", "");
        String[] parts = payload.split("::", 2);
        if (parts.length == 2) {
            refreshLocal(parts[0], parts[1]);
        }
    }

    public CompiledRule compileSingle(MdmBusinessRule rule) {
        CompiledRule cr = new CompiledRule();
        cr.setRule(rule);
        cr.setResolvedPattern(detectPattern(rule));
        cr.setResolvedDimension(detectDimension(rule, cr.getResolvedPattern()));
        cr.setConditionTreeNode(parseJson(rule.getConditionTree()));
        cr.setUniquenessConfigNode(parseJson(rule.getUniquenessConfig()));
        cr.setAssertionConfigNode(parseJson(rule.getAssertionConfig()));
        cr.setConditionalAssertionNode(parseJson(rule.getConditionalAssertion()));
        cr.setAutoFillConfigNode(parseJson(rule.getAutoFillConfig()));

        if (rule.getActionFields() != null && !rule.getActionFields().isBlank()) {
            try {
                cr.setActionFieldList(objectMapper.readValue(rule.getActionFields(), new TypeReference<>() {}));
            } catch (Exception ignored) {}
        }
        if (rule.getAviatorExpr() != null && !rule.getAviatorExpr().isBlank()) {
            cr.setCompiledAviatorExpr(aviatorSandbox.compile(rule.getAviatorExpr()));
        }
        return cr;
    }

    private List<CompiledRule> loadAndCompile(String modelKey, String entityKey) {
        List<MdmBusinessRule> rules = ruleMapper.selectList(new LambdaQueryWrapper<MdmBusinessRule>()
                .eq(MdmBusinessRule::getModelKey, modelKey)
                .eq(MdmBusinessRule::getEntityKey, entityKey)
                .eq(MdmBusinessRule::getIsDeleted, false)
                .eq(MdmBusinessRule::getEnabled, true)
                .eq(MdmBusinessRule::getStatus, "Published"));
        rules.sort(Comparator.comparingInt(r -> r.getPriority() != null ? r.getPriority() : 99));
        return rules.stream().map(this::compileSingle).toList();
    }

    private JsonNode parseJson(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return objectMapper.readTree(raw);
        } catch (Exception e) {
            return null;
        }
    }

    private String detectPattern(MdmBusinessRule r) {
        if (r.getPattern() != null && !r.getPattern().isBlank()) return r.getPattern();
        if (r.getUniquenessConfig() != null) return "UNIQUENESS_CHECK";
        if (r.getAssertionConfig() != null) return "VALUE_ASSERTION";
        if ("SET_DEFAULT".equals(r.getActionType()) || r.getAutoFillConfig() != null) return "AUTO_FILL";
        return "CONDITIONAL_LOGIC";
    }

    private String detectDimension(MdmBusinessRule r, String pattern) {
        if (r.getDimension() != null && !r.getDimension().isBlank()) return r.getDimension();
        return switch (pattern) {
            case "UNIQUENESS_CHECK" -> "uniqueness";
            case "AUTO_FILL" -> "auto_fill";
            case "VALUE_ASSERTION" -> "validity";
            default -> "REQUIRE".equals(r.getActionType()) ? "completeness" : "accuracy";
        };
    }

    private String cacheKey(String modelKey, String entityKey) {
        return modelKey + "::" + entityKey;
    }
}
