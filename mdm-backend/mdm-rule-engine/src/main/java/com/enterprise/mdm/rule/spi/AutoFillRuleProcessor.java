package com.enterprise.mdm.rule.spi;

import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.dto.AutoFillChangeDto;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Component
@RequiredArgsConstructor
public class AutoFillRuleProcessor {

    private final ConditionTreeEvaluator treeEvaluator;

    public List<AutoFillChangeDto> applyAutoFill(
            List<CompiledRule> rules,
            Map<String, Object> record,
            String modelKey,
            String entityKey,
            String versionId) {
        List<AutoFillChangeDto> changes = new ArrayList<>();
        for (CompiledRule cr : rules) {
            if (!"AUTO_FILL".equalsIgnoreCase(cr.getResolvedPattern()) || cr.getAutoFillConfigNode() == null) {
                continue;
            }
            MdmBusinessRule rule = cr.getRule();
            JsonNode tree = cr.getConditionTreeNode();
            if (tree != null && tree.has("children") && tree.get("children").size() > 0) {
                if (!treeEvaluator.evaluate(tree, record, modelKey, entityKey, versionId)) {
                    continue;
                }
            }
            JsonNode cfg = cr.getAutoFillConfigNode();
            String targetField = cfg.has("targetField") ? cfg.get("targetField").asText() : rule.getActionField();
            String strategy = cfg.has("strategy") ? cfg.get("strategy").asText("WHEN_EMPTY") : "WHEN_EMPTY";
            String fillValue = cfg.has("fillValue") ? cfg.get("fillValue").asText("") : "";
            Object oldVal = record.get(targetField);
            String oldClean = MaskingUtil.extractCleanValue(oldVal);

            switch (strategy) {
                case "WHEN_EMPTY" -> {
                    if (oldClean.isEmpty() && !fillValue.isEmpty()) {
                        record.put(targetField, fillValue);
                        changes.add(new AutoFillChangeDto(rule.getId(), rule.getName(), targetField, oldVal, fillValue, strategy));
                    }
                }
                case "OVERWRITE" -> {
                    if (!fillValue.equals(String.valueOf(oldVal == null ? "" : oldVal))) {
                        record.put(targetField, fillValue);
                        changes.add(new AutoFillChangeDto(rule.getId(), rule.getName(), targetField, oldVal, fillValue, strategy));
                    }
                }
                case "TRIM_UPPER" -> {
                    if (oldVal instanceof String s && !s.isEmpty()) {
                        String cleaned = s.trim().toUpperCase(Locale.ROOT);
                        if (!cleaned.equals(s)) {
                            record.put(targetField, cleaned);
                            changes.add(new AutoFillChangeDto(rule.getId(), rule.getName(), targetField, oldVal, cleaned, strategy));
                        }
                    }
                }
            }
        }
        return changes;
    }
}
