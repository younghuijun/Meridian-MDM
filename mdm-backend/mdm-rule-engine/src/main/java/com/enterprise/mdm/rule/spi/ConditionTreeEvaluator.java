package com.enterprise.mdm.rule.spi;

import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.rule.cache.AviatorSandbox;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@Component
@RequiredArgsConstructor
public class ConditionTreeEvaluator {

    private final CrossEntityFieldResolver fieldResolver;

    public boolean evaluate(
            JsonNode node,
            Map<String, Object> record,
            String modelKey,
            String entityKey,
            String versionId) {
        if (node == null || node.isNull()) return true;
        JsonNode children = node.get("children");
        if (children != null && children.isArray() && !children.isEmpty()) {
            boolean isOr = "OR".equalsIgnoreCase(text(node, "logicalOp"));
            for (JsonNode child : children) {
                boolean res = evaluate(child, record, modelKey, entityKey, versionId);
                if (isOr && res) return true;
                if (!isOr && !res) return false;
            }
            return !isOr;
        }

        String field = text(node, "field");
        if (field == null || field.isBlank()) return true;
        String operator = text(node, "operator");
        String rightSource = text(node, "rightSource");
        JsonNode valueNode = node.get("value");

        Object leftRaw = fieldResolver.resolveField(field, record, modelKey, entityKey, versionId);
        Object rightRaw = "field".equalsIgnoreCase(rightSource) && valueNode != null
                ? fieldResolver.resolveField(valueNode.asText(), record, modelKey, entityKey, versionId)
                : extractNodeValue(valueNode);

        return evalOperator(leftRaw, operator, rightRaw);
    }

    public boolean evalOperator(Object leftRaw, String operator, Object rightRaw) {
        if (operator == null) return true;
        String cleanLeft = MaskingUtil.extractCleanValue(leftRaw);

        return switch (operator) {
            case "==" -> {
                if (rightRaw instanceof List<?> list) {
                    yield list.stream().anyMatch(item -> AviatorSandbox.isSemanticEqual(leftRaw, item));
                }
                yield AviatorSandbox.isSemanticEqual(leftRaw, rightRaw);
            }
            case "!=" -> {
                if (rightRaw instanceof List<?> list) {
                    yield list.stream().noneMatch(item -> AviatorSandbox.isSemanticEqual(leftRaw, item));
                }
                yield !AviatorSandbox.isSemanticEqual(leftRaw, rightRaw);
            }
            case ">", "<", ">=", "<=" -> compareOrdered(leftRaw, rightRaw, operator);
            case "IS_EMPTY" -> leftRaw == null || String.valueOf(leftRaw).trim().isEmpty();
            case "NOT_EMPTY" -> leftRaw != null && !String.valueOf(leftRaw).trim().isEmpty();
            case "CONTAINS" -> {
                String hay = leftRaw == null ? "" : String.valueOf(leftRaw).toLowerCase();
                String needle = rightRaw == null ? "" : String.valueOf(rightRaw).toLowerCase();
                String needleClean = MaskingUtil.extractCleanValue(rightRaw).toLowerCase();
                yield (!needle.isEmpty() && hay.contains(needle)) || (!needleClean.isEmpty() && hay.contains(needleClean));
            }
            case "REGEX" -> {
                String regex = rightRaw == null ? "" : String.valueOf(rightRaw);
                try {
                    yield Pattern.matches(regex, cleanLeft);
                } catch (Exception e) {
                    yield false;
                }
            }
            case "IN_LIST" -> {
                List<String> items = rightRaw instanceof List<?> list
                        ? list.stream().map(String::valueOf).toList()
                        : Arrays.stream(String.valueOf(rightRaw == null ? "" : rightRaw).split(","))
                                .map(String::trim).filter(s -> !s.isEmpty()).toList();
                yield items.stream().anyMatch(item -> AviatorSandbox.isSemanticEqual(leftRaw, item));
            }
            default -> true;
        };
    }

    public boolean compareOrdered(Object leftRaw, Object rightRaw, String op) {
        String l = MaskingUtil.extractCleanValue(leftRaw);
        String r = MaskingUtil.extractCleanValue(rightRaw);
        if (l.isEmpty() || r.isEmpty()) return false;

        try {
            if (l.matches("^\\d{4}-\\d{2}-\\d{2}.*") && r.matches("^\\d{4}-\\d{2}-\\d{2}.*")) {
                LocalDate d1 = LocalDate.parse(l.substring(0, 10));
                LocalDate d2 = LocalDate.parse(r.substring(0, 10));
                return cmp(d1.compareTo(d2), op);
            }
        } catch (Exception ignored) {}

        try {
            BigDecimal n1 = new BigDecimal(l);
            BigDecimal n2 = new BigDecimal(r);
            return cmp(n1.compareTo(n2), op);
        } catch (Exception ignored) {}

        return cmp(l.compareTo(r), op);
    }

    private boolean cmp(int diff, String op) {
        return switch (op) {
            case ">" -> diff > 0;
            case "<" -> diff < 0;
            case ">=" -> diff >= 0;
            case "<=" -> diff <= 0;
            default -> false;
        };
    }

    private Object extractNodeValue(JsonNode node) {
        if (node == null || node.isNull()) return null;
        if (node.isNumber()) return node.numberValue();
        if (node.isBoolean()) return node.booleanValue();
        if (node.isArray()) {
            java.util.ArrayList<String> list = new java.util.ArrayList<>();
            node.forEach(item -> list.add(item.asText()));
            return list;
        }
        return node.asText();
    }

    private String text(JsonNode node, String field) {
        JsonNode child = node.get(field);
        return (child != null && !child.isNull()) ? child.asText() : null;
    }
}
