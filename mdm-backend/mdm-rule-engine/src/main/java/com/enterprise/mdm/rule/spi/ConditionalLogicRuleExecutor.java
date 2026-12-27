package com.enterprise.mdm.rule.spi;

import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Component
@RequiredArgsConstructor
public class ConditionalLogicRuleExecutor implements RuleExecutor {

    private final ConditionTreeEvaluator treeEvaluator;
    private final CrossEntityFieldResolver fieldResolver;

    @Override
    public String supportPattern() {
        return "CONDITIONAL_LOGIC";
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
        String now = LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss"));

        // 若规则配置了原生 AviatorScript 表达式，则优先执行预编译的字节码表达式
        if (compiled.getCompiledAviatorExpr() != null) {
            Map<String, Object> env = new HashMap<>(record);
            Object res = compiled.getCompiledAviatorExpr().execute(env);
            if (!Boolean.TRUE.equals(res)) {
                String severity = "WARN".equalsIgnoreCase(rule.getActionType()) ? "WARN" : "BLOCK";
                return List.of(ValidationIssueDto.builder()
                        .ruleId(rule.getId())
                        .ruleName(rule.getName())
                        .dimension(compiled.getResolvedDimension())
                        .pattern(supportPattern())
                        .granularity(rule.getGranularity())
                        .severity(severity)
                        .field(rule.getActionField())
                        .currentValue(record.get(rule.getActionField()))
                        .message(rule.getActionMessage())
                        .testedAt(now)
                        .build());
            }
            return List.of();
        }

        // 条件树匹配
        boolean matched = true;
        JsonNode tree = compiled.getConditionTreeNode();
        if (tree != null && tree.has("children") && tree.get("children").size() > 0) {
            matched = treeEvaluator.evaluate(tree, record, modelKey, entityKey, versionId);
        } else if (rule.getConditionField() != null && !rule.getConditionField().isBlank() && !"ASSERT".equalsIgnoreCase(rule.getActionType())) {
            Object left = fieldResolver.resolveField(rule.getConditionField(), record, modelKey, entityKey, versionId);
            matched = treeEvaluator.evalOperator(left, rule.getConditionOp(), rule.getConditionValue());
        }
        if (!matched) return List.of();

        List<ValidationIssueDto> issues = new ArrayList<>();
        String action = rule.getActionType() != null ? rule.getActionType() : "BLOCK";

        if ("REQUIRE".equalsIgnoreCase(action)) {
            List<String> targets = (compiled.getActionFieldList() != null && !compiled.getActionFieldList().isEmpty())
                    ? compiled.getActionFieldList()
                    : List.of(rule.getActionField());
            for (String tf : targets) {
                Object val = record.get(tf);
                String clean = MaskingUtil.extractCleanValue(val);
                if (val == null || clean.isEmpty() || "0".equals(clean)) {
                    issues.add(ValidationIssueDto.builder()
                            .ruleId(rule.getId())
                            .ruleName(rule.getName())
                            .dimension(compiled.getResolvedDimension())
                            .pattern(supportPattern())
                            .granularity(rule.getGranularity())
                            .severity("BLOCK")
                            .field(tf)
                            .currentValue(val)
                            .message(rule.getActionMessage() != null ? rule.getActionMessage() : tf + " 为必填项")
                            .testedAt(now)
                            .build());
                }
            }
        } else if ("ASSERT".equalsIgnoreCase(action) && compiled.getConditionalAssertionNode() != null) {
            JsonNode ca = compiled.getConditionalAssertionNode();
            String lf = ca.get("leftField").asText();
            String op = ca.get("operator").asText();
            String rs = ca.has("rightSource") ? ca.get("rightSource").asText("literal") : "literal";
            String rvRaw = ca.has("rightValue") ? ca.get("rightValue").asText("") : "";

            Object lv = fieldResolver.resolveField(lf, record, modelKey, entityKey, versionId);
            Object rv = "field".equalsIgnoreCase(rs)
                    ? fieldResolver.resolveField(rvRaw, record, modelKey, entityKey, versionId)
                    : rvRaw;

            if (!(List.of(">", "<", ">=", "<=").contains(op) &&
                    (MaskingUtil.extractCleanValue(lv).isEmpty() || MaskingUtil.extractCleanValue(rv).isEmpty()))) {
                if (!treeEvaluator.evalOperator(lv, op, rv)) {
                    issues.add(ValidationIssueDto.builder()
                            .ruleId(rule.getId())
                            .ruleName(rule.getName())
                            .dimension(compiled.getResolvedDimension())
                            .pattern(supportPattern())
                            .granularity(rule.getGranularity())
                            .severity("BLOCK")
                            .field(lf)
                            .currentValue("field".equalsIgnoreCase(rs) ? lv + " vs " + rvRaw + "=" + rv : lv)
                            .message(rule.getActionMessage() != null ? rule.getActionMessage() : rule.getName() + " 断言未通过")
                            .testedAt(now)
                            .build());
                }
            }
        } else if ("BLOCK".equalsIgnoreCase(action) || "WARN".equalsIgnoreCase(action)) {
            issues.add(ValidationIssueDto.builder()
                    .ruleId(rule.getId())
                    .ruleName(rule.getName())
                    .dimension(compiled.getResolvedDimension())
                    .pattern(supportPattern())
                    .granularity(rule.getGranularity())
                    .severity("WARN".equalsIgnoreCase(action) ? "WARN" : "BLOCK")
                    .field(rule.getActionField())
                    .currentValue(record.get(rule.getActionField()))
                    .message(rule.getActionMessage())
                    .testedAt(now)
                    .build());
        }

        return issues;
    }
}
