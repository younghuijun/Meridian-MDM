package com.enterprise.mdm.rule.service;

import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.*;

/**
 * 规则同源双通道编译服务（JSON Logic AST + PostgreSQL 下推 SQL + 业务摘要）与 AI 自然语言解析服务
 */
@Service
@RequiredArgsConstructor
public class RuleCompilerService {

    private static final List<String> DEFAULT_PLACEHOLDERS = List.of(
            "N/A", "NA", "-", "--", "无", "暂无", "待补充", "000000", "TEST", "测试"
    );

    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final ObjectMapper objectMapper;

    public String detectPattern(MdmBusinessRule r) {
        if (r.getPattern() != null && !r.getPattern().isBlank()) return r.getPattern();
        if (r.getUniquenessConfig() != null && !r.getUniquenessConfig().isBlank()) return "UNIQUENESS_CHECK";
        if (r.getAssertionConfig() != null && !r.getAssertionConfig().isBlank()) return "VALUE_ASSERTION";
        if ("SET_DEFAULT".equals(r.getActionType()) || (r.getAutoFillConfig() != null && !r.getAutoFillConfig().isBlank())) {
            return "AUTO_FILL";
        }
        return "CONDITIONAL_LOGIC";
    }

    public String detectDimension(MdmBusinessRule r) {
        if (r.getDimension() != null && !r.getDimension().isBlank()) return r.getDimension();
        String p = detectPattern(r);
        return switch (p) {
            case "UNIQUENESS_CHECK" -> "uniqueness";
            case "AUTO_FILL" -> "auto_fill";
            case "VALUE_ASSERTION" -> {
                JsonNode cfg = parseJson(r.getAssertionConfig());
                if (cfg != null && "NOT_PLACEHOLDER".equalsIgnoreCase(text(cfg, "assertionType"))) {
                    yield "completeness";
                }
                yield "validity";
            }
            default -> "REQUIRE".equalsIgnoreCase(r.getActionType()) ? "completeness" : "accuracy";
        };
    }

    public String detectGranularity(MdmBusinessRule r) {
        Set<String> fields = new LinkedHashSet<>();
        String pattern = detectPattern(r);
        if ("UNIQUENESS_CHECK".equals(pattern)) {
            JsonNode cfg = parseJson(r.getUniquenessConfig());
            if (cfg != null && cfg.has("fields") && cfg.get("fields").isArray()) {
                cfg.get("fields").forEach(n -> fields.add(n.asText()));
            }
        } else if ("VALUE_ASSERTION".equals(pattern)) {
            JsonNode cfg = parseJson(r.getAssertionConfig());
            if (cfg != null && cfg.has("targetField")) fields.add(cfg.get("targetField").asText());
        } else if ("AUTO_FILL".equals(pattern)) {
            JsonNode cfg = parseJson(r.getAutoFillConfig());
            if (cfg != null && cfg.has("targetField")) fields.add(cfg.get("targetField").asText());
        }
        if (r.getConditionField() != null && !r.getConditionField().isBlank()) fields.add(r.getConditionField());
        if (r.getActionField() != null && !r.getActionField().isBlank()) fields.add(r.getActionField());
        JsonNode af = parseJson(r.getActionFields());
        if (af != null && af.isArray()) af.forEach(n -> fields.add(n.asText()));
        JsonNode ca = parseJson(r.getConditionalAssertion());
        if (ca != null) {
            if (ca.has("leftField")) fields.add(ca.get("leftField").asText());
            if ("field".equalsIgnoreCase(text(ca, "rightSource")) && ca.has("rightValue")) {
                fields.add(ca.get("rightValue").asText());
            }
        }
        collectConditionFields(parseJson(r.getConditionTree()), fields);

        for (String f : fields) {
            if (f != null && f.contains(".")) return "cross-entity";
        }
        if (fields.size() > 1) return "cross-attribute";
        return (r.getGranularity() != null && !r.getGranularity().isBlank()) ? r.getGranularity() : "single-attribute";
    }

    public Map<String, Object> previewRule(MdmBusinessRule rule) {
        Object ast = compileJsonLogicAst(rule);
        String sql = generateSqlPreview(rule);
        String summary = summarizeRule(rule);
        String granularity = detectGranularity(rule);

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("pattern", detectPattern(rule));
        res.put("dimension", detectDimension(rule));
        res.put("granularity", granularity);
        res.put("summary", summary);
        res.put("jsonLogicAst", ast);
        res.put("sqlPreview", sql);
        return res;
    }

    public Object compileJsonLogicAst(MdmBusinessRule rule) {
        String pattern = detectPattern(rule);
        JsonNode condTree = parseJson(rule.getConditionTree());
        boolean hasPrecond = condTree != null && condTree.has("children") && condTree.get("children").size() > 0;

        if ("UNIQUENESS_CHECK".equals(pattern)) {
            JsonNode cfg = parseJson(rule.getUniquenessConfig());
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("scope", "active_in_version");
            body.put("fields", cfg != null && cfg.has("fields") ? toJavaObj(cfg.get("fields")) : List.of("Code"));
            body.put("normalization", cfg != null && cfg.has("normalization") ? cfg.get("normalization").asText("case_trim") : "case_trim");
            if (cfg != null && "fuzzy".equalsIgnoreCase(text(cfg, "normalization"))) {
                body.put("similarityThreshold", cfg.has("similarityThreshold") ? cfg.get("similarityThreshold").asInt(85) : 85);
            }
            if (cfg != null && cfg.has("reservedWords") && cfg.get("reservedWords").size() > 0) {
                body.put("reservedWords", toJavaObj(cfg.get("reservedWords")));
            }
            return Map.of("unique_within_version", body);
        }

        if ("VALUE_ASSERTION".equals(pattern)) {
            JsonNode cfg = parseJson(rule.getAssertionConfig());
            String targetField = cfg != null && cfg.has("targetField") ? cfg.get("targetField").asText() : rule.getActionField();
            String type = cfg != null && cfg.has("assertionType") ? cfg.get("assertionType").asText("REGEX") : "REGEX";
            Map<String, Object> varRef = Map.of("var", targetField != null ? targetField : "Code");
            Object assertionAst = switch (type.toUpperCase(Locale.ROOT)) {
                case "REGEX" -> Map.of("regex_match", List.of(varRef, cfg != null ? textOr(cfg, "regexPattern", "") : ""));
                case "IN_LIST" -> Map.of("in", List.of(varRef, cfg != null && cfg.has("allowedValues") ? toJavaObj(cfg.get("allowedValues")) : List.of()));
                case "BETWEEN" -> Map.of("<=", List.of(cfg != null ? textOr(cfg, "minValue", "") : "", varRef, cfg != null ? textOr(cfg, "maxValue", "") : ""));
                case "NOT_PLACEHOLDER" -> Map.of("!", List.of(Map.of("in", List.of(varRef, cfg != null && cfg.has("placeholders") ? toJavaObj(cfg.get("placeholders")) : DEFAULT_PLACEHOLDERS))));
                case "NO_ILLEGAL_CHARS" -> Map.of("no_illegal_chars", List.of(varRef, cfg != null ? textOr(cfg, "illegalChars", "@#$%^&*<>") : "@#$%^&*<>"));
                default -> true;
            };
            return hasPrecond
                    ? Map.of("if", List.of(conditionNodeToJsonLogic(condTree), Map.of("assert", assertionAst), true))
                    : Map.of("assert", assertionAst);
        }

        if ("AUTO_FILL".equals(pattern)) {
            JsonNode cfg = parseJson(rule.getAutoFillConfig());
            Map<String, Object> af = new LinkedHashMap<>();
            af.put("target", cfg != null ? textOr(cfg, "targetField", rule.getActionField()) : rule.getActionField());
            af.put("strategy", cfg != null ? textOr(cfg, "strategy", "TRIM_UPPER") : "TRIM_UPPER");
            if (cfg != null && cfg.has("fillValue") && !cfg.get("fillValue").isNull()) {
                af.put("value", cfg.get("fillValue").asText());
            }
            return Map.of("if", List.of(hasPrecond ? conditionNodeToJsonLogic(condTree) : true, Map.of("auto_fill", af), ""));
        }

        // CONDITIONAL_LOGIC
        Object condAst = hasPrecond
                ? conditionNodeToJsonLogic(condTree)
                : (rule.getConditionField() != null && !rule.getConditionField().isBlank()
                        ? leafConditionToJsonLogic(rule.getConditionField(), rule.getConditionOp(), rule.getConditionValue(), "literal")
                        : true);

        if ("ASSERT".equalsIgnoreCase(rule.getActionType())) {
            JsonNode ca = parseJson(rule.getConditionalAssertion());
            Object assertAst = ca != null
                    ? leafConditionToJsonLogic(text(ca, "leftField"), text(ca, "operator"), text(ca, "rightValue"), textOr(ca, "rightSource", "literal"))
                    : true;
            return hasPrecond ? Map.of("if", List.of(condAst, Map.of("assert", assertAst), true)) : Map.of("assert", assertAst);
        }

        if ("REQUIRE".equalsIgnoreCase(rule.getActionType())) {
            List<String> fields = parseStringList(rule.getActionFields());
            if (fields.isEmpty() && rule.getActionField() != null) fields = List.of(rule.getActionField());
            List<Map<String, String>> reqVars = fields.stream().map(f -> Map.of("var", f)).toList();
            return Map.of("if", List.of(condAst, Map.of("require_all", reqVars), true));
        }
        return condAst;
    }

    public String generateSqlPreview(MdmBusinessRule rule) {
        ModelDetailDto model = null;
        EntityDetailDto entity = null;
        try {
            if (rule.getModelKey() != null && rule.getEntityKey() != null) {
                model = modelingService.getModelDetail(rule.getModelKey());
                entity = modelingService.getEntityDetail(rule.getModelKey(), rule.getEntityKey());
            }
        } catch (Exception ignored) {}

        String tableName = entity != null ? entity.getTableName()
                : "mdm_" + safeLower(rule.getModelKey()) + "_" + safeLower(rule.getEntityKey());
        String pattern = detectPattern(rule);
        String safeMsg = (rule.getActionMessage() != null ? rule.getActionMessage() : safeStr(rule.getName())).replace("'", "''");
        String ruleId = rule.getId() != null ? rule.getId() : "BR-DRAFT";
        int priority = rule.getPriority() != null ? rule.getPriority() : 1;

        Set<String> fieldsUsed = new LinkedHashSet<>();
        collectConditionFields(parseJson(rule.getConditionTree()), fieldsUsed);
        JsonNode ca = parseJson(rule.getConditionalAssertion());
        if (ca != null) {
            if (ca.has("leftField")) fieldsUsed.add(ca.get("leftField").asText());
            if ("field".equalsIgnoreCase(text(ca, "rightSource")) && ca.has("rightValue")) {
                fieldsUsed.add(ca.get("rightValue").asText());
            }
        }
        JsonNode ac = parseJson(rule.getAssertionConfig());
        if (ac != null && ac.has("targetField")) fieldsUsed.add(ac.get("targetField").asText());

        JoinResult joinRes = buildDynamicJoins(fieldsUsed, entity, model);

        if ("UNIQUENESS_CHECK".equals(pattern)) {
            JsonNode cfg = parseJson(rule.getUniquenessConfig());
            List<String> fields = new ArrayList<>();
            if (cfg != null && cfg.has("fields") && cfg.get("fields").isArray()) {
                cfg.get("fields").forEach(n -> fields.add(n.asText()));
            }
            if (fields.isEmpty()) fields.add("Code");
            String norm = cfg != null ? textOr(cfg, "normalization", "case_trim") : "case_trim";
            List<String> keyExprs = new ArrayList<>();
            for (String f : fields) {
                String col = resolveColExpr(f, entity, joinRes.aliasMap);
                if ("case_trim".equalsIgnoreCase(norm) || "fuzzy".equalsIgnoreCase(norm)) {
                    keyExprs.add("LOWER(BTRIM(" + col + "::text))");
                } else if ("strip_symbols".equalsIgnoreCase(norm)) {
                    keyExprs.add("LOWER(REGEXP_REPLACE(" + col + "::text, '[\\s\\-_./]', '', 'g'))");
                } else {
                    keyExprs.add(col);
                }
            }
            return """
                    -- [MDM 下推 SQL - 模式 A: 复合唯一性查重 (PostgreSQL)]
                    -- 规则: %s (优先级: P%d)
                    WITH dup_cte AS (
                        SELECT
                            m.muid,
                            m.code,
                            m.name,
                            COUNT(*) OVER (PARTITION BY %s) AS dup_count
                        FROM %s m
                        WHERE m.version_id = :versionId
                          AND m.is_deleted = FALSE
                    )
                    SELECT muid, code, name, '%s' AS rule_id, '%s' AS error_message
                    FROM dup_cte
                    WHERE dup_count > 1;""".formatted(
                    safeStr(rule.getName()), priority, String.join(", ", keyExprs), tableName, ruleId, safeMsg
            );
        }

        if ("VALUE_ASSERTION".equals(pattern)) {
            String targetField = ac != null ? textOr(ac, "targetField", rule.getActionField()) : rule.getActionField();
            String col = resolveColExpr(targetField, entity, joinRes.aliasMap);
            String type = ac != null ? textOr(ac, "assertionType", "REGEX") : "REGEX";
            String violation = switch (type.toUpperCase(Locale.ROOT)) {
                case "REGEX" -> "(" + col + " IS NOT NULL AND " + col + " <> '' AND " + col + " !~ '" + textOr(ac, "regexPattern", ".*").replace("'", "''") + "')";
                case "IN_LIST" -> {
                    List<String> items = new ArrayList<>();
                    if (ac != null && ac.has("allowedValues")) {
                        ac.get("allowedValues").forEach(v -> items.add("'" + MaskingUtil.extractCleanValue(v.asText()).replace("'", "''") + "'"));
                    }
                    yield "(" + col + " IS NOT NULL AND SPLIT_PART(" + col + "::text, ' {', 1) NOT IN (" + (items.isEmpty() ? "''" : String.join(", ", items)) + "))";
                }
                case "BETWEEN" -> "(" + col + " IS NOT NULL AND (" + col + " < " + textOr(ac, "minValue", "0") + " OR " + col + " > " + textOr(ac, "maxValue", "0") + "))";
                case "NOT_PLACEHOLDER" -> {
                    List<String> ph = new ArrayList<>();
                    if (ac != null && ac.has("placeholders") && ac.get("placeholders").size() > 0) {
                        ac.get("placeholders").forEach(v -> ph.add("'" + v.asText().toUpperCase(Locale.ROOT).replace("'", "''") + "'"));
                    } else {
                        DEFAULT_PLACEHOLDERS.forEach(v -> ph.add("'" + v.toUpperCase(Locale.ROOT) + "'"));
                    }
                    yield "UPPER(BTRIM(" + col + "::text)) IN (" + String.join(", ", ph) + ")";
                }
                case "NO_ILLEGAL_CHARS" -> col + "::text ~ '[" + textOr(ac, "illegalChars", "@#$%^&*<>").replace("'", "''") + "]'";
                default -> "1=0";
            };
            JsonNode tree = parseJson(rule.getConditionTree());
            String preSql = (tree != null && tree.has("children") && tree.get("children").size() > 0)
                    ? "\n  AND " + formatSqlCond(tree, entity, joinRes.aliasMap) : "";
            return """
                    -- [MDM 下推 SQL - 模式 B: 正向值域断言 (PostgreSQL)]
                    -- 规则: %s (优先级: P%d)
                    SELECT m.muid, m.code, m.name, '%s' AS rule_id, '%s' AS error_message
                    FROM %s m%s
                    WHERE m.version_id = :versionId
                      AND m.is_deleted = FALSE%s
                      AND %s;""".formatted(
                    safeStr(rule.getName()), priority, ruleId, safeMsg, tableName,
                    joinRes.joinsSql.isEmpty() ? "" : "\n" + joinRes.joinsSql, preSql, violation
            );
        }

        if ("AUTO_FILL".equals(pattern)) {
            JsonNode cfg = parseJson(rule.getAutoFillConfig());
            String targetField = cfg != null ? textOr(cfg, "targetField", rule.getActionField()) : rule.getActionField();
            String colName = resolvePlainCol(targetField, entity);
            String strategy = cfg != null ? textOr(cfg, "strategy", "TRIM_UPPER") : "TRIM_UPPER";
            String setExpr = "TRIM_UPPER".equalsIgnoreCase(strategy)
                    ? colName + " = UPPER(BTRIM(" + colName + "))"
                    : colName + " = '" + textOr(cfg, "fillValue", "").replace("'", "''") + "'";
            JsonNode tree = parseJson(rule.getConditionTree());
            String preSql = (tree != null && tree.has("children") && tree.get("children").size() > 0)
                    ? "\n  AND " + formatSqlCond(tree, entity, joinRes.aliasMap) : "";
            String emptyGuard = "WHEN_EMPTY".equalsIgnoreCase(strategy)
                    ? "\n  AND (m." + colName + " IS NULL OR BTRIM(m." + colName + "::text) = '')" : "";
            return """
                    -- [MDM 下推 SQL - 模式 D: 批量自动补齐与格式清洗 (PostgreSQL)]
                    -- 规则: %s (优先级: P%d)
                    UPDATE %s m
                    SET %s
                    WHERE m.version_id = :versionId
                      AND m.is_deleted = FALSE%s%s;""".formatted(
                    safeStr(rule.getName()), priority, tableName, setExpr, preSql, emptyGuard
            );
        }

        // Mode C: CONDITIONAL_LOGIC
        JsonNode tree = parseJson(rule.getConditionTree());
        String condSql = (tree != null && tree.has("children") && tree.get("children").size() > 0)
                ? formatSqlCond(tree, entity, joinRes.aliasMap)
                : (rule.getConditionField() != null && !rule.getConditionField().isBlank() && !"ASSERT".equalsIgnoreCase(rule.getActionType())
                        ? formatSingleSqlCond(rule.getConditionField(), rule.getConditionOp(), rule.getConditionValue(), "literal", entity, joinRes.aliasMap)
                        : "1=1");

        String actionSql;
        if ("REQUIRE".equalsIgnoreCase(rule.getActionType())) {
            List<String> fields = parseStringList(rule.getActionFields());
            if (fields.isEmpty() && rule.getActionField() != null) fields = List.of(rule.getActionField());
            List<String> checks = new ArrayList<>();
            for (String f : fields) {
                String c = resolveColExpr(f, entity, joinRes.aliasMap);
                checks.add("(" + c + " IS NULL OR BTRIM(" + c + "::text) = '' OR " + c + "::text = '0')");
            }
            actionSql = checks.size() > 1 ? "(" + String.join(" OR ", checks) + ")" : (checks.isEmpty() ? "1=1" : checks.get(0));
        } else if ("ASSERT".equalsIgnoreCase(rule.getActionType()) && ca != null) {
            actionSql = "NOT (" + formatSingleSqlCond(
                    text(ca, "leftField"), text(ca, "operator"), text(ca, "rightValue"), textOr(ca, "rightSource", "literal"),
                    entity, joinRes.aliasMap
            ) + ")";
        } else {
            actionSql = "1=1 /* 命中条件触发 " + safeStr(rule.getActionType()) + " */";
        }

        return """
                -- [MDM 下推 SQL - 模式 C: 条件联动与跨字段/跨实体校验 (PostgreSQL)]
                -- 规则: %s (优先级: P%d)
                SELECT m.muid, m.code, m.name, '%s' AS rule_id, '%s' AS error_message
                FROM %s m%s
                WHERE m.version_id = :versionId
                  AND m.is_deleted = FALSE%s
                  AND %s;""".formatted(
                safeStr(rule.getName()), priority, ruleId, safeMsg, tableName,
                joinRes.joinsSql.isEmpty() ? "" : "\n" + joinRes.joinsSql,
                "1=1".equals(condSql) ? "" : "\n  AND " + condSql,
                actionSql
        );
    }

    public String summarizeRule(MdmBusinessRule rule) {
        String pattern = detectPattern(rule);
        if ("UNIQUENESS_CHECK".equals(pattern)) {
            JsonNode cfg = parseJson(rule.getUniquenessConfig());
            List<String> fields = new ArrayList<>();
            if (cfg != null && cfg.has("fields")) cfg.get("fields").forEach(n -> fields.add(n.asText()));
            String fStr = fields.isEmpty() ? safeStr(rule.getActionField()) : String.join(" + ", fields);
            String norm = cfg != null ? textOr(cfg, "normalization", "case_trim") : "case_trim";
            return "联合键 [" + fStr + "] (" + norm + ")";
        }
        if ("VALUE_ASSERTION".equals(pattern)) {
            JsonNode cfg = parseJson(rule.getAssertionConfig());
            String tf = cfg != null ? textOr(cfg, "targetField", rule.getActionField()) : rule.getActionField();
            String type = cfg != null ? textOr(cfg, "assertionType", "REGEX") : "REGEX";
            return tf + " 满足正向值域断言 (" + type + ")";
        }
        if ("AUTO_FILL".equals(pattern)) {
            JsonNode cfg = parseJson(rule.getAutoFillConfig());
            String tf = cfg != null ? textOr(cfg, "targetField", rule.getActionField()) : rule.getActionField();
            String st = cfg != null ? textOr(cfg, "strategy", "TRIM_UPPER") : "TRIM_UPPER";
            return tf + " 执行自动补齐/清洗 (" + st + ")";
        }
        if ("ASSERT".equalsIgnoreCase(rule.getActionType())) {
            JsonNode ca = parseJson(rule.getConditionalAssertion());
            if (ca != null) {
                return "必须满足 " + text(ca, "leftField") + " " + text(ca, "operator") + " " + text(ca, "rightValue");
            }
        }
        if ("REQUIRE".equalsIgnoreCase(rule.getActionType())) {
            List<String> fs = parseStringList(rule.getActionFields());
            return "满足前置条件时强制必填 [" + (fs.isEmpty() ? safeStr(rule.getActionField()) : String.join(", ", fs)) + "]";
        }
        return safeStr(rule.getName());
    }

    /**
     * AI 自然语言解析：根据实体元数据（Schema Grounding）将中文业务描述编译为结构化四模式规则 + 正/反向伴生测试样本
     */
    public Map<String, Object> parseNaturalLanguageRule(String modelKey, String entityKey, String prompt) {
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String p = prompt == null ? "" : prompt.trim();
        String lower = p.toLowerCase(Locale.ROOT);

        List<MdmAttribute> attrs = entity.getAttributes();
        String firstField = attrs.isEmpty() ? "Code" : attrs.get(0).getName();
        String secondField = attrs.size() > 1 ? attrs.get(1).getName() : "Name";

        MdmBusinessRule generated = new MdmBusinessRule();
        generated.setModelKey(modelKey);
        generated.setEntityKey(entityKey);
        generated.setPriority(3);
        generated.setTriggerTiming("BEFORE_SAVE");
        generated.setEnabled(false);
        generated.setStatus("Draft");

        Map<String, Object> passedSample = new LinkedHashMap<>();
        Map<String, Object> failedSample = new LinkedHashMap<>();

        if (lower.contains("唯一") || lower.contains("重复") || lower.contains("查重")) {
            String f1 = hasAttr(attrs, "ProductSubCategory") ? "ProductSubCategory" : firstField;
            String f2 = hasAttr(attrs, "Name") ? "Name" : secondField;
            generated.setName(entity.getName() + " 复合唯一性查重规则");
            generated.setDimension("uniqueness");
            generated.setPattern("UNIQUENESS_CHECK");
            generated.setGranularity("cross-attribute");
            generated.setActionType("BLOCK");
            generated.setActionField(f2);
            generated.setActionMessage("同版本有效成员下 [" + f1 + " + " + f2 + "] 不允许重复，且禁止使用保留字");
            generated.setUniquenessConfig(writeJson(Map.of(
                    "fields", List.of(f1, f2),
                    "normalization", lower.contains("相似") || lower.contains("模糊") ? "fuzzy" : "case_trim",
                    "similarityThreshold", 85,
                    "reservedWords", List.of("TEST", "SYSTEM", "ADMIN")
            )));
            passedSample.put("Code", "AI-UNIQ-01");
            passedSample.put(f2, "Unique Standard Member");
            if (!f1.equals("Code")) passedSample.put(f1, "1 {Mountain Bikes}");
            failedSample.put("Code", "AI-UNIQ-02");
            failedSample.put(f2, "TEST");
            if (!f1.equals("Code")) failedSample.put(f1, "1 {Mountain Bikes}");
        } else if (lower.contains("正则") || lower.contains("格式") || lower.contains("编码规范") || lower.contains("占位符")) {
            boolean isPlaceholder = lower.contains("占位符");
            generated.setName(isPlaceholder ? "禁止无效占位符录入" : "编码企业正则格式规范");
            generated.setDimension(isPlaceholder ? "completeness" : "validity");
            generated.setPattern("VALUE_ASSERTION");
            generated.setGranularity("single-attribute");
            generated.setTriggerTiming("ON_INPUT");
            generated.setActionType("BLOCK");
            generated.setActionField(isPlaceholder ? "Name" : "Code");
            if (isPlaceholder) {
                generated.setActionMessage("名称不允许填写 N/A、无、待补充、TEST 等无效占位符");
                generated.setAssertionConfig(writeJson(Map.of(
                        "targetField", "Name",
                        "assertionType", "NOT_PLACEHOLDER",
                        "placeholders", DEFAULT_PLACEHOLDERS
                )));
                passedSample.put("Code", "BK-M82S-42");
                passedSample.put("Name", "Mountain-100 Silver, 42");
                failedSample.put("Code", "BK-M82S-43");
                failedSample.put("Name", "N/A");
            } else {
                generated.setActionMessage("编码必须符合企业标准格式（如 BK-M82S-42 或 AR-5381）");
                generated.setAssertionConfig(writeJson(Map.of(
                        "targetField", "Code",
                        "assertionType", "REGEX",
                        "regexPattern", "^[A-Z]{2}-[A-Z0-9]{4}(-[A-Z0-9]{1,3})?$"
                )));
                passedSample.put("Code", "BK-M82S-42");
                passedSample.put("Name", "Mountain-100 Silver, 42");
                failedSample.put("Code", "invalid_code_01");
                failedSample.put("Name", "Bad Code Sample");
            }
        } else if (lower.contains("自动") || lower.contains("大写") || lower.contains("去空格") || lower.contains("补齐")) {
            generated.setName("编码自动去空格并转大写清洗");
            generated.setDimension("auto_fill");
            generated.setPattern("AUTO_FILL");
            generated.setGranularity("single-attribute");
            generated.setActionType("SET_DEFAULT");
            generated.setActionField("Code");
            generated.setActionMessage("系统已自动去除编码首尾空格并规整为大写");
            generated.setAutoFillConfig(writeJson(Map.of(
                    "targetField", "Code",
                    "strategy", "TRIM_UPPER",
                    "fillValue", ""
            )));
            passedSample.put("Code", "  bk-new-01  ");
            passedSample.put("Name", "Needs Auto Trim Upper");
            failedSample.put("Code", "BK-NEW-01");
            failedSample.put("Name", "Already Clean");
        } else if (lower.contains("重订购") || lower.contains("小于等于") || lower.contains("水位") || lower.contains("成本")) {
            String left = lower.contains("成本") && hasAttr(attrs, "StandardCost") ? "StandardCost"
                    : (hasAttr(attrs, "ReorderPoint") ? "ReorderPoint" : firstField);
            String right = lower.contains("成本") && hasAttr(attrs, "MSRP") ? "MSRP"
                    : (hasAttr(attrs, "SafetyStockLevel") ? "SafetyStockLevel" : secondField);
            generated.setName(left + " <= " + right + " 正向跨字段断言");
            generated.setDimension("accuracy");
            generated.setPattern("CONDITIONAL_LOGIC");
            generated.setGranularity("cross-attribute");
            generated.setActionType("ASSERT");
            generated.setActionField(left);
            generated.setActionMessage(left + " 必须小于等于 " + right + "，请核对业务数值");
            generated.setConditionTree(writeJson(Map.of("id", "root", "logicalOp", "AND", "children", List.of())));
            generated.setConditionalAssertion(writeJson(Map.of(
                    "leftField", left,
                    "operator", "<=",
                    "rightSource", "field",
                    "rightValue", right
            )));
            passedSample.put("Code", "AR-5381");
            passedSample.put("Name", "Valid Member");
            passedSample.put(left, 300);
            passedSample.put(right, 800);
            failedSample.put("Code", "AR-9999");
            failedSample.put("Name", "Invalid Member");
            failedSample.put(left, 900);
            failedSample.put(right, 300);
        } else if ((lower.contains("山地车") || lower.contains("颜色")) && hasAttr(attrs, "ProductSubCategory") && hasAttr(attrs, "Color")) {
            generated.setName("跨实体：山地车品类外观颜色必填");
            generated.setDimension("completeness");
            generated.setPattern("CONDITIONAL_LOGIC");
            generated.setGranularity("cross-entity");
            generated.setConditionField("ProductSubCategory.Name");
            generated.setConditionOp("CONTAINS");
            generated.setConditionValue("Mountain Bikes");
            generated.setActionType("REQUIRE");
            generated.setActionField("Color");
            generated.setActionFields(writeJson(List.of("Color")));
            generated.setActionMessage("山地车品类产品必须明确外观颜色 (Color)");
            generated.setConditionTree(writeJson(Map.of(
                    "id", "root",
                    "logicalOp", "AND",
                    "children", List.of(Map.of(
                            "id", "c-1",
                            "field", "ProductSubCategory.Name",
                            "operator", "CONTAINS",
                            "rightSource", "literal",
                            "value", "Mountain Bikes"
                    ))
            )));
            passedSample.put("Code", "BK-M82S-38");
            passedSample.put("Name", "Mountain-100 Silver, 38");
            passedSample.put("ProductSubCategory", "1 {Mountain Bikes}");
            passedSample.put("Color", "BLK {Black}");
            failedSample.put("Code", "BK-M82S-99");
            failedSample.put("Name", "Mountain-100 No Color");
            failedSample.put("ProductSubCategory", "1 {Mountain Bikes}");
            failedSample.put("Color", "");
        } else {
            // 默认生成条件联动多字段必填模板
            String condF = hasAttr(attrs, "FinishedGoodIndicator") ? "FinishedGoodIndicator" : firstField;
            String condV = hasAttr(attrs, "FinishedGoodIndicator") ? "Y {Yes}" : "Active";
            List<String> reqFields = (hasAttr(attrs, "SafetyStockLevel") && hasAttr(attrs, "MSRP"))
                    ? List.of("SafetyStockLevel", "MSRP")
                    : List.of(secondField);
            generated.setName("条件联动必填规则：" + (p.length() > 24 ? p.substring(0, 24) : (p.isEmpty() ? entity.getName() : p)));
            generated.setDimension("completeness");
            generated.setPattern("CONDITIONAL_LOGIC");
            generated.setGranularity("cross-attribute");
            generated.setConditionField(condF);
            generated.setConditionOp("==");
            generated.setConditionValue(condV);
            generated.setActionType("REQUIRE");
            generated.setActionField(reqFields.get(0));
            generated.setActionFields(writeJson(reqFields));
            generated.setActionMessage("当满足前置业务条件时，必须完整填写 " + String.join("、", reqFields));
            generated.setConditionTree(writeJson(Map.of(
                    "id", "root",
                    "logicalOp", "AND",
                    "children", List.of(Map.of(
                            "id", "c-1",
                            "field", condF,
                            "operator", "==",
                            "rightSource", "literal",
                            "value", condV
                    ))
            )));
            passedSample.put("Code", "BK-PASS-01");
            passedSample.put("Name", "Pass Sample");
            passedSample.put(condF, condV);
            for (String rf : reqFields) passedSample.put(rf, 500);
            failedSample.put("Code", "BK-FAIL-01");
            failedSample.put("Name", "Fail Sample");
            failedSample.put(condF, condV);
            for (String rf : reqFields) failedSample.put(rf, 0);
        }

        generated.setJsonLogicAst(writeJson(compileJsonLogicAst(generated)));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("prompt", p);
        result.put("generatedRule", generated);
        result.put("testSamples", Map.of("passed", passedSample, "failed", failedSample));
        result.put("preview", previewRule(generated));
        return result;
    }

    // ===================== 私有辅助方法 =====================

    private Object conditionNodeToJsonLogic(JsonNode node) {
        if (node == null || node.isNull()) return true;
        if (node.has("children") && node.get("children").isArray() && node.get("children").size() > 0) {
            String op = textOr(node, "logicalOp", "AND").toLowerCase(Locale.ROOT);
            List<Object> mapped = new ArrayList<>();
            node.get("children").forEach(c -> mapped.add(conditionNodeToJsonLogic(c)));
            if (mapped.size() == 1) return mapped.get(0);
            return Map.of(op, mapped);
        }
        return leafConditionToJsonLogic(
                text(node, "field"), text(node, "operator"),
                node.has("value") ? toJavaObj(node.get("value")) : null,
                textOr(node, "rightSource", "literal")
        );
    }

    private Object leafConditionToJsonLogic(String field, String operator, Object value, String rightSource) {
        if (field == null || field.isBlank()) return true;
        Map<String, String> varRef = Map.of("var", field);
        Object rhs = "field".equalsIgnoreCase(rightSource)
                ? Map.of("var", String.valueOf(value == null ? "" : value))
                : value;
        if (operator == null) return true;
        return switch (operator) {
            case "==" -> (value instanceof List<?> l && !"field".equalsIgnoreCase(rightSource))
                    ? (l.size() == 1 ? Map.of("==", List.of(varRef, l.get(0))) : Map.of("in", List.of(varRef, l)))
                    : Map.of("==", List.of(varRef, rhs == null ? "" : rhs));
            case "!=" -> (value instanceof List<?> l && !"field".equalsIgnoreCase(rightSource))
                    ? (l.size() == 1 ? Map.of("!=", List.of(varRef, l.get(0))) : Map.of("!", List.of(Map.of("in", List.of(varRef, l)))))
                    : Map.of("!=", List.of(varRef, rhs == null ? "" : rhs));
            case ">", "<", ">=", "<=" -> Map.of(operator, List.of(varRef, rhs == null ? "" : rhs));
            case "IS_EMPTY" -> Map.of("or", List.of(Map.of("!", List.of(varRef)), Map.of("==", List.of(varRef, ""))));
            case "NOT_EMPTY" -> Map.of("and", List.of(Map.of("!!", List.of(varRef)), Map.of("!=", List.of(varRef, ""))));
            case "CONTAINS" -> Map.of("in", List.of(rhs == null ? "" : rhs, varRef));
            case "REGEX" -> Map.of("regex_match", List.of(varRef, String.valueOf(value == null ? "" : value)));
            case "IN_LIST" -> Map.of("in", List.of(varRef, value instanceof List<?> ? value : Arrays.stream(String.valueOf(value == null ? "" : value).split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList()));
            default -> true;
        };
    }

    private String formatSqlCond(JsonNode node, EntityDetailDto entity, Map<String, String> aliasMap) {
        if (node == null || node.isNull()) return "1=1";
        if (node.has("children") && node.get("children").isArray() && node.get("children").size() > 0) {
            String glue = " " + textOr(node, "logicalOp", "AND") + " ";
            List<String> parts = new ArrayList<>();
            node.get("children").forEach(c -> parts.add(formatSqlCond(c, entity, aliasMap)));
            return parts.size() > 1 ? "(" + String.join(glue, parts) + ")" : parts.get(0);
        }
        return formatSingleSqlCond(
                text(node, "field"), text(node, "operator"),
                node.has("value") ? toJavaObj(node.get("value")) : null,
                textOr(node, "rightSource", "literal"), entity, aliasMap
        );
    }

    private String formatSingleSqlCond(String field, String op, Object value, String rightSource, EntityDetailDto entity, Map<String, String> aliasMap) {
        if (field == null || field.isBlank()) return "1=1";
        String col = resolveColExpr(field, entity, aliasMap);
        String rhs = "field".equalsIgnoreCase(rightSource)
                ? resolveColExpr(String.valueOf(value == null ? "" : value), entity, aliasMap)
                : (List.of(">", "<", ">=", "<=").contains(op) && isNumeric(value)
                        ? String.valueOf(value).trim()
                        : "'" + MaskingUtil.extractCleanValue(value).replace("'", "''") + "'");

        if (op == null) return "1=1";
        return switch (op) {
            case "==" -> {
                if (value instanceof List<?> l && !"field".equalsIgnoreCase(rightSource)) {
                    List<String> items = l.stream().map(v -> "'" + MaskingUtil.extractCleanValue(v).replace("'", "''") + "'").toList();
                    yield "SPLIT_PART(" + col + "::text, ' {', 1) IN (" + (items.isEmpty() ? "''" : String.join(", ", items)) + ")";
                }
                yield col + " = " + rhs;
            }
            case "!=" -> {
                if (value instanceof List<?> l && !"field".equalsIgnoreCase(rightSource)) {
                    List<String> items = l.stream().map(v -> "'" + MaskingUtil.extractCleanValue(v).replace("'", "''") + "'").toList();
                    yield "SPLIT_PART(" + col + "::text, ' {', 1) NOT IN (" + (items.isEmpty() ? "''" : String.join(", ", items)) + ")";
                }
                yield col + " <> " + rhs;
            }
            case ">", "<", ">=", "<=" -> col + " " + op + " " + rhs;
            case "IS_EMPTY" -> "(" + col + " IS NULL OR BTRIM(" + col + "::text) = '')";
            case "NOT_EMPTY" -> "(" + col + " IS NOT NULL AND BTRIM(" + col + "::text) <> '')";
            case "CONTAINS" -> col + "::text ILIKE '%" + String.valueOf(value == null ? "" : value).replace("'", "''") + "%'";
            case "IN_LIST" -> {
                List<String> arr = value instanceof List<?> l
                        ? l.stream().map(String::valueOf).toList()
                        : Arrays.stream(String.valueOf(value == null ? "" : value).split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
                List<String> items = arr.stream().map(v -> "'" + MaskingUtil.extractCleanValue(v).replace("'", "''") + "'").toList();
                yield "SPLIT_PART(" + col + "::text, ' {', 1) IN (" + (items.isEmpty() ? "''" : String.join(", ", items)) + ")";
            }
            default -> col + " = " + rhs;
        };
    }

    private JoinResult buildDynamicJoins(Set<String> fieldsUsed, EntityDetailDto entity, ModelDetailDto model) {
        List<String> joins = new ArrayList<>();
        Map<String, String> aliasMap = new LinkedHashMap<>();
        Set<String> added = new HashSet<>();

        for (String f : fieldsUsed) {
            if (f == null || !f.contains(".")) continue;
            String[] parts = f.split("\\.");
            String parentAlias = "m";
            EntityDetailDto curEnt = entity;
            String chain = "";
            for (int i = 0; i < parts.length - 1; i++) {
                String seg = parts[i];
                chain = chain.isEmpty() ? seg : chain + "." + seg;
                MdmAttribute attr = curEnt == null ? null : curEnt.getAttributes().stream()
                        .filter(a -> seg.equals(a.getName()) || seg.equals(a.getDomainEntity()))
                        .findFirst().orElse(null);
                String refKey = (attr != null && attr.getDomainEntity() != null) ? attr.getDomainEntity() : seg;
                EntityDetailDto targetEnt = model == null ? null : model.getEntities().stream()
                        .filter(e -> refKey.equalsIgnoreCase(e.getEntityKey())).findFirst().orElse(null);
                if (added.add(chain)) {
                    String alias = refKey.substring(0, Math.min(3, refKey.length())).toLowerCase(Locale.ROOT) + (joins.size() + 1);
                    aliasMap.put(chain, alias);
                    String fkCol = attr != null ? ddlService.resolveColumnName(attr) : seg.toLowerCase(Locale.ROOT);
                    String fallbackModel = model != null ? safeLower(model.getModelKey())
                            : (entity != null ? safeLower(entity.getModelKey()) : "model");
                    String refTable = targetEnt != null ? targetEnt.getTableName()
                            : "mdm_" + fallbackModel + "_" + refKey.toLowerCase(Locale.ROOT);
                    joins.add("LEFT JOIN " + refTable + " " + alias + "\n    ON SPLIT_PART(" + parentAlias + "." + fkCol + "::text, ' {', 1) = " + alias + ".code AND " + alias + ".version_id = :versionId AND " + alias + ".is_deleted = FALSE");
                }
                parentAlias = aliasMap.get(chain);
                curEnt = targetEnt;
            }
        }
        return new JoinResult(String.join("\n", joins), aliasMap);
    }

    private String resolveColExpr(String field, EntityDetailDto entity, Map<String, String> aliasMap) {
        if (field == null) return "m.code";
        if (field.contains(".")) {
            String[] parts = field.split("\\.");
            String chain = String.join(".", Arrays.copyOf(parts, parts.length - 1));
            String col = parts[parts.length - 1].toLowerCase(Locale.ROOT);
            String alias = aliasMap.getOrDefault(chain, parts[0].toLowerCase(Locale.ROOT));
            return alias + "." + col;
        }
        return "m." + resolvePlainCol(field, entity);
    }

    private String resolvePlainCol(String field, EntityDetailDto entity) {
        if ("Code".equalsIgnoreCase(field)) return "code";
        if ("Name".equalsIgnoreCase(field)) return "name";
        if (entity != null) {
            return entity.getAttributes().stream()
                    .filter(a -> field.equalsIgnoreCase(a.getName()))
                    .map(ddlService::resolveColumnName)
                    .findFirst().orElse(field.toLowerCase(Locale.ROOT));
        }
        return field.toLowerCase(Locale.ROOT);
    }

    private void collectConditionFields(JsonNode node, Set<String> fields) {
        if (node == null || node.isNull()) return;
        if (node.has("field") && !node.get("field").isNull()) fields.add(node.get("field").asText());
        if ("field".equalsIgnoreCase(text(node, "rightSource")) && node.has("value") && !node.get("value").isNull()) {
            fields.add(node.get("value").asText());
        }
        if (node.has("children") && node.get("children").isArray()) {
            node.get("children").forEach(c -> collectConditionFields(c, fields));
        }
    }

    private boolean hasAttr(List<MdmAttribute> attrs, String name) {
        return attrs.stream().anyMatch(a -> name.equalsIgnoreCase(a.getName()));
    }

    private JsonNode parseJson(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return objectMapper.readTree(raw);
        } catch (Exception e) {
            return null;
        }
    }

    private List<String> parseStringList(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        try {
            return objectMapper.readValue(raw, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private Object toJavaObj(JsonNode node) {
        return objectMapper.convertValue(node, Object.class);
    }

    private String writeJson(Object obj) {
        try {
            return objectMapper.writeValueAsString(obj);
        } catch (Exception e) {
            return "{}";
        }
    }

    private String text(JsonNode node, String field) {
        return (node != null && node.has(field) && !node.get(field).isNull()) ? node.get(field).asText() : null;
    }

    private String textOr(JsonNode node, String field, String def) {
        String v = text(node, field);
        return (v != null && !v.isBlank()) ? v : def;
    }

    private boolean isNumeric(Object v) {
        if (v == null) return false;
        try {
            Double.parseDouble(String.valueOf(v).trim());
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private String safeStr(String s) {
        return s == null ? "" : s;
    }

    private String safeLower(String s) {
        return s == null ? "entity" : s.toLowerCase(Locale.ROOT);
    }

    private record JoinResult(String joinsSql, Map<String, String> aliasMap) {}
}
