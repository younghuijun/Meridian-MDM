package com.enterprise.mdm.rule.spi;

import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.rule.cache.AviatorSandbox;
import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Pattern;

@Component
@RequiredArgsConstructor
public class ValueAssertionRuleExecutor implements RuleExecutor {

    private static final List<String> DEFAULT_PLACEHOLDERS = List.of(
            "N/A", "NA", "-", "--", "无", "暂无", "待补充", "000000", "TEST", "测试"
    );

    private final ConditionTreeEvaluator treeEvaluator;
    private final CrossEntityFieldResolver fieldResolver;

    @Override
    public String supportPattern() {
        return "VALUE_ASSERTION";
    }

    @Override
    public List<ValidationIssueDto> execute(
            CompiledRule compiled,
            Map<String, Object> record,
            String modelKey,
            String entityKey,
            String versionId,
            List<Map<String, Object>> peerRecords) {
        MdmBusinessRule rule = compiled.getRule();
        JsonNode cfg = compiled.getAssertionConfigNode();
        if (cfg == null) return List.of();

        JsonNode tree = compiled.getConditionTreeNode();
        if (tree != null && tree.has("children") && tree.get("children").size() > 0) {
            if (!treeEvaluator.evaluate(tree, record, modelKey, entityKey, versionId)) {
                return List.of();
            }
        }

        String targetField = cfg.has("targetField") ? cfg.get("targetField").asText() : rule.getActionField();
        Object rawVal = fieldResolver.resolveField(targetField, record, modelKey, entityKey, versionId);
        String cleanVal = MaskingUtil.extractCleanValue(rawVal);
        String assertionType = cfg.has("assertionType") ? cfg.get("assertionType").asText("REGEX") : "REGEX";
        boolean passed = true;

        if ("NOT_PLACEHOLDER".equalsIgnoreCase(assertionType)) {
            List<String> list = new ArrayList<>();
            if (cfg.has("placeholders") && cfg.get("placeholders").isArray() && !cfg.get("placeholders").isEmpty()) {
                cfg.get("placeholders").forEach(n -> list.add(n.asText().trim().toUpperCase(Locale.ROOT)));
            } else {
                list.addAll(DEFAULT_PLACEHOLDERS);
            }
            if (!cleanVal.isEmpty() && list.contains(cleanVal.toUpperCase(Locale.ROOT))) {
                passed = false;
            }
        } else if (!cleanVal.isEmpty()) {
            switch (assertionType.toUpperCase(Locale.ROOT)) {
                case "REGEX" -> {
                    String regex = cfg.has("regexPattern") ? cfg.get("regexPattern").asText(".*") : ".*";
                    try {
                        passed = Pattern.matches(regex, cleanVal);
                    } catch (Exception ignored) {
                        passed = true;
                    }
                }
                case "IN_LIST" -> {
                    List<String> allowed = new ArrayList<>();
                    if (cfg.has("allowedValues") && cfg.get("allowedValues").isArray()) {
                        cfg.get("allowedValues").forEach(n -> allowed.add(n.asText()));
                    }
                    passed = allowed.isEmpty() || allowed.stream().anyMatch(v -> AviatorSandbox.isSemanticEqual(rawVal, v));
                }
                case "BETWEEN" -> {
                    String min = cfg.has("minValue") ? cfg.get("minValue").asText("") : "";
                    String max = cfg.has("maxValue") ? cfg.get("maxValue").asText("") : "";
                    boolean minOk = min.isEmpty() || treeEvaluator.compareOrdered(rawVal, min, ">=");
                    boolean maxOk = max.isEmpty() || treeEvaluator.compareOrdered(rawVal, max, "<=");
                    passed = minOk && maxOk;
                }
                case "NO_ILLEGAL_CHARS" -> {
                    String chars = cfg.has("illegalChars") ? cfg.get("illegalChars").asText("@#$%^&*<>") : "@#$%^&*<>";
                    for (char ch : chars.toCharArray()) {
                        if (cleanVal.indexOf(ch) >= 0) {
                            passed = false;
                            break;
                        }
                    }
                }
            }
        }

        if (passed) return List.of();
        String severity = "WARN".equalsIgnoreCase(rule.getActionType()) ? "WARN" : "BLOCK";
        return List.of(ValidationIssueDto.builder()
                .ruleId(rule.getId())
                .ruleName(rule.getName())
                .dimension(compiled.getResolvedDimension())
                .pattern(supportPattern())
                .granularity(rule.getGranularity())
                .severity(severity)
                .field(targetField)
                .currentValue(rawVal)
                .message(rule.getActionMessage() != null ? rule.getActionMessage() : targetField + " 未满足值域校验")
                .testedAt(LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss")))
                .build());
    }
}
