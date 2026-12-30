package com.enterprise.mdm.integration.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.integration.mapper.MdmSubscriptionViewMapper;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.entity.MdmDerivedHierarchyLevel;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.version.event.VersionLifecycleEvent;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

/**
 * DB View（ETL 数据库实时普通视图）管理服务：
 * 统一在 PostgreSQL 独立 Schema（默认 mdm_sub）下执行 CREATE OR REPLACE VIEW，不引入物化视图，确保主数据强实时性。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SubscriptionDbViewService {

    private static final DateTimeFormatter TS_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final MdmSubscriptionViewMapper subViewMapper;
    private final SubscriptionQueryService queryService;
    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public Map<String, Object> generateDdlInfo(MdmSubscriptionView view) {
        Map<String, Object> cfg = queryService.parseJsonMap(view.getDbViewConfig());
        String rawSchema = stringOrDefault(cfg.get("schemaName"), "mdm_sub");
        String rawViewName = stringOrDefault(cfg.get("viewName"), "vw_" + IdentifierValidator.toSnakeIdentifier(view.getViewCode()));
        String schemaName = IdentifierValidator.requireSafeIdentifier(rawSchema.toLowerCase(Locale.ROOT), "视图 Schema");
        String viewName = IdentifierValidator.requireSafeIdentifier(rawViewName.toLowerCase(Locale.ROOT), "数据库视图名");
        String fullViewName = schemaName + "." + viewName;

        String objectType = queryService.normalizeObjectType(view);
        String format = queryService.normalizeFormat(view, objectType);
        SubscriptionQueryService.ResolvedVersion rv = queryService.resolveVersion(view);
        ModelDetailDto model = modelingService.getModelDetail(view.getModelKey());
        String safeVerId = escapeSqlLiteral(rv.versionId());

        String selectSql;
        List<String> sampleCols = new ArrayList<>();

        if ("COLLECTION".equals(objectType)) {
            if ("COLLECTION_ATTRS".equals(format)) {
                selectSql = "SELECT\n" +
                        "  code AS \"Code\",\n" +
                        "  name AS \"Name\",\n" +
                        "  entity_key AS \"EntityKey\",\n" +
                        "  COALESCE(description, '-') AS \"Description\",\n" +
                        "  COALESCE(owner, 'system') AS \"Owner\"\n" +
                        "FROM public.mdm_collection\n" +
                        "WHERE model_key = '" + escapeSqlLiteral(view.getModelKey()) + "'" +
                        (view.getEntityKey() != null && !view.getEntityKey().isBlank()
                                ? "\n  AND entity_key = '" + escapeSqlLiteral(view.getEntityKey()) + "'" : "");
                sampleCols.addAll(List.of("\"Code\"", "\"Name\"", "\"EntityKey\"", "\"Owner\""));
            } else {
                String colFilter = (view.getCollectionCode() != null && !view.getCollectionCode().isBlank() && !"ALL".equalsIgnoreCase(view.getCollectionCode()))
                        ? "\n  AND c.code = '" + escapeSqlLiteral(view.getCollectionCode()) + "'" : "";
                selectSql = "SELECT\n" +
                        "  c.code AS \"ParentCode\",\n" +
                        "  c.name AS \"ParentName\",\n" +
                        "  m.member_code AS \"ChildCode\",\n" +
                        "  m.member_name AS \"ChildName\",\n" +
                        "  CASE WHEN m.child_type = 3 THEN 'Collection' ELSE 'Leaf' END AS \"ChildType\",\n" +
                        "  m.weight AS \"Weight\",\n" +
                        "  m.sort_order AS \"SortOrder\"\n" +
                        "FROM public.mdm_collection c\n" +
                        "JOIN public.mdm_collection_member m ON m.collection_id = c.id\n" +
                        "WHERE c.model_key = '" + escapeSqlLiteral(view.getModelKey()) + "'" +
                        (view.getEntityKey() != null && !view.getEntityKey().isBlank()
                                ? "\n  AND c.entity_key = '" + escapeSqlLiteral(view.getEntityKey()) + "'" : "") +
                        colFilter;
                sampleCols.addAll(List.of("\"ParentCode\"", "\"ParentName\"", "\"ChildCode\"", "\"ChildName\"", "\"Weight\""));
            }
        } else if ("HIERARCHY".equals(objectType)) {
            ModelDetailDto.DerivedHierarchyDto dh = findHierarchy(model, view.getHierarchyId());
            if (dh != null && dh.getLevels() != null && !dh.getLevels().isEmpty()) {
                List<MdmDerivedHierarchyLevel> levels = new ArrayList<>(dh.getLevels());
                levels.sort(Comparator.comparingInt(l -> l.getLevelNo() != null ? l.getLevelNo() : 0));
                if ("DERIVED_PARENT_CHILD".equals(format)) {
                    List<String> unions = new ArrayList<>();
                    MdmDerivedHierarchyLevel top = levels.get(0);
                    EntityDetailDto topEnt = findEntity(model, top.getEntityKey());
                    String topTbl = IdentifierValidator.requireSafeIdentifier(topEnt.getTableName(), "物理表");
                    unions.add("SELECT 'ROOT'::varchar AS \"ParentCode\", '" + escapeSqlLiteral(dh.getName() + " (根节点)") + "'::varchar AS \"ParentName\", " +
                            "code AS \"ChildCode\", name AS \"ChildName\", 1 AS \"LevelNo\", '" + escapeSqlLiteral(top.getDisplayName() != null ? top.getDisplayName() : top.getEntityKey()) + "'::varchar AS \"ChildEntity\" " +
                            "FROM public." + topTbl + " WHERE version_id = '" + safeVerId + "' AND is_deleted = FALSE");
                    for (int i = 1; i < levels.size(); i++) {
                        MdmDerivedHierarchyLevel lv = levels.get(i);
                        MdmDerivedHierarchyLevel pLv = levels.get(i - 1);
                        EntityDetailDto ent = findEntity(model, lv.getEntityKey());
                        EntityDetailDto pEnt = findEntity(model, pLv.getEntityKey());
                        String tbl = IdentifierValidator.requireSafeIdentifier(ent.getTableName(), "物理表");
                        String pTbl = IdentifierValidator.requireSafeIdentifier(pEnt.getTableName(), "物理表");
                        String fkCol = resolveAttrColumn(ent, lv.getForeignKeyAttr());
                        String fkExpr = "COALESCE(NULLIF(SPLIT_PART(c." + fkCol + ", ' {', 1), ''), 'UNASSIGNED')";
                        unions.add("SELECT " + fkExpr + " AS \"ParentCode\", COALESCE(p.name, '未归类节点') AS \"ParentName\", " +
                                "c.code AS \"ChildCode\", c.name AS \"ChildName\", " + lv.getLevelNo() + " AS \"LevelNo\", '" +
                                escapeSqlLiteral(lv.getDisplayName() != null ? lv.getDisplayName() : lv.getEntityKey()) + "'::varchar AS \"ChildEntity\" " +
                                "FROM public." + tbl + " c LEFT JOIN public." + pTbl + " p ON p.version_id = '" + safeVerId + "' AND p.is_deleted = FALSE AND p.code = " + fkExpr +
                                " WHERE c.version_id = '" + safeVerId + "' AND c.is_deleted = FALSE");
                    }
                    selectSql = String.join("\nUNION ALL\n", unions);
                    sampleCols.addAll(List.of("\"ParentCode\"", "\"ParentName\"", "\"ChildCode\"", "\"ChildName\"", "\"LevelNo\""));
                } else {
                    // DERIVED_LEVELS 横向宽表
                    int n = levels.size();
                    List<String> cols = new ArrayList<>();
                    StringBuilder joins = new StringBuilder();
                    for (int i = 0; i < n; i++) {
                        MdmDerivedHierarchyLevel lv = levels.get(i);
                        String alias = "t" + i;
                        cols.add("  COALESCE(" + alias + ".code, 'UNASSIGNED') AS \"L" + lv.getLevelNo() + "_Code\"");
                        cols.add("  COALESCE(" + alias + ".name, '未归类') AS \"L" + lv.getLevelNo() + "_Name\"");
                        sampleCols.add("\"L" + lv.getLevelNo() + "_Code\"");
                        sampleCols.add("\"L" + lv.getLevelNo() + "_Name\"");
                    }
                    EntityDetailDto bottomEnt = findEntity(model, levels.get(n - 1).getEntityKey());
                    String bottomTbl = IdentifierValidator.requireSafeIdentifier(bottomEnt.getTableName(), "物理表");
                    joins.append("FROM public.").append(bottomTbl).append(" t").append(n - 1);
                    for (int i = n - 2; i >= 0; i--) {
                        EntityDetailDto parentEnt = findEntity(model, levels.get(i).getEntityKey());
                        EntityDetailDto childEnt = findEntity(model, levels.get(i + 1).getEntityKey());
                        String parentTbl = IdentifierValidator.requireSafeIdentifier(parentEnt.getTableName(), "物理表");
                        String fkCol = resolveAttrColumn(childEnt, levels.get(i + 1).getForeignKeyAttr());
                        joins.append("\nLEFT JOIN public.").append(parentTbl).append(" t").append(i)
                                .append(" ON t").append(i).append(".version_id = '").append(safeVerId).append("' AND t").append(i).append(".is_deleted = FALSE")
                                .append(" AND t").append(i).append(".code = SPLIT_PART(t").append(i + 1).append(".").append(fkCol).append(", ' {', 1)");
                    }
                    selectSql = "SELECT\n" + String.join(",\n", cols) + "\n" + joins +
                            "\nWHERE t" + (n - 1) + ".version_id = '" + safeVerId + "' AND t" + (n - 1) + ".is_deleted = FALSE";
                }
            } else {
                selectSql = "SELECT NULL::varchar AS \"Code\", NULL::varchar AS \"Name\" WHERE FALSE";
                sampleCols.addAll(List.of("\"Code\"", "\"Name\""));
            }
        } else {
            // ENTITY: LEAF_CURRENT / LEAF_HISTORY / LEAF_SCD2
            EntityDetailDto entity = findEntity(model, view.getEntityKey());
            String baseTable = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
            if ("LEAF_HISTORY".equals(format)) {
                String trTable = IdentifierValidator.requireSafeIdentifier(baseTable + "_tr", "事务表");
                selectSql = "SELECT\n" +
                        "  member_code AS \"Code\",\n" +
                        "  member_name AS \"Name\",\n" +
                        "  action AS \"ChangeAction\",\n" +
                        "  timestamp AS \"ChangedAt\",\n" +
                        "  operator AS \"Operator\",\n" +
                        "  revision_id AS \"RevisionId\",\n" +
                        "  diffs::text AS \"ChangeDiffs\"\n" +
                        "FROM public." + trTable + "\n" +
                        "WHERE version_id = '" + safeVerId + "'";
                sampleCols.addAll(List.of("\"Code\"", "\"Name\"", "\"ChangeAction\"", "\"ChangedAt\"", "\"Operator\""));
            } else if ("LEAF_SCD2".equals(format)) {
                String trTable = IdentifierValidator.requireSafeIdentifier(baseTable + "_tr", "事务表");
                selectSql = "SELECT\n" +
                        "  member_code AS \"Code\",\n" +
                        "  member_name AS \"Name\",\n" +
                        "  ROW_NUMBER() OVER (PARTITION BY member_code ORDER BY timestamp ASC, id ASC) AS \"ScdVersion\",\n" +
                        "  timestamp AS \"ValidFrom\",\n" +
                        "  LEAD(timestamp) OVER (PARTITION BY member_code ORDER BY timestamp ASC, id ASC) AS \"ValidTo\",\n" +
                        "  (LEAD(timestamp) OVER (PARTITION BY member_code ORDER BY timestamp ASC, id ASC) IS NULL AND action <> 'SOFT_DELETE') AS \"IsCurrent\"\n" +
                        "FROM public." + trTable + "\n" +
                        "WHERE version_id = '" + safeVerId + "'";
                sampleCols.addAll(List.of("\"Code\"", "\"Name\"", "\"ScdVersion\"", "\"ValidFrom\"", "\"ValidTo\"", "\"IsCurrent\""));
            } else {
                // LEAF_CURRENT
                List<String> selectedFields = queryService.parseJsonStringList(view.getFields());
                Set<String> maskedSet = new HashSet<>(queryService.parseJsonStringList(view.getMaskedFields()));
                Map<String, MdmAttribute> attrByName = entity.getAttributes().stream()
                        .collect(Collectors.toMap(MdmAttribute::getName, a -> a, (a, b) -> a));
                List<String> fields = selectedFields.isEmpty()
                        ? entity.getAttributes().stream().map(MdmAttribute::getName).toList()
                        : selectedFields;
                List<String> colExprs = new ArrayList<>();
                for (String f : fields) {
                    String colName = resolveAttrColumn(entity, f);
                    MdmAttribute attr = attrByName.get(f);
                    boolean mask = maskedSet.contains(f) || (attr != null && "CONFIDENTIAL".equalsIgnoreCase(attr.getSecurityLevel()));
                    String safeAlias = f.replace("\"", "");
                    if (mask) {
                        colExprs.add("  CASE WHEN t." + colName + " IS NULL THEN NULL ELSE '***MASKED***' END AS \"" + safeAlias + "\"");
                    } else {
                        colExprs.add("  t." + colName + " AS \"" + safeAlias + "\"");
                    }
                    if (sampleCols.size() < 6) sampleCols.add("\"" + safeAlias + "\"");
                }
                if (colExprs.isEmpty()) {
                    colExprs.add("  t.code AS \"Code\"");
                    colExprs.add("  t.name AS \"Name\"");
                    sampleCols.addAll(List.of("\"Code\"", "\"Name\""));
                }
                StringBuilder where = new StringBuilder();
                where.append("WHERE t.version_id = '").append(safeVerId).append("'\n  AND t.is_deleted = FALSE");
                if (view.getRowFilter() != null && view.getRowFilter().contains("验证成功")) {
                    where.append("\n  AND t.validation_status = '验证成功'");
                }
                selectSql = "SELECT\n" + String.join(",\n", colExprs) + "\nFROM public." + baseTable + " t\n" + where;
            }
        }

        String ddlSql = "-- 订阅服务: " + view.getName() + " (" + view.getViewCode() + ")\n" +
                "-- 数据格式: " + format + " | 版本基准: " + rv.bindLabel() + "\n" +
                "-- 实时普通视图：查询时直接读取主数据表，保证强实时性\n" +
                "CREATE OR REPLACE VIEW " + fullViewName + " AS\n" +
                selectSql + ";";

        List<String> roles = extractRoles(cfg);
        String roleCsv = String.join(", ", roles);
        String grantSql = "GRANT USAGE ON SCHEMA " + schemaName + " TO " + roleCsv + ";\n" +
                "GRANT SELECT ON " + fullViewName + " TO " + roleCsv + ";";
        String sampleQuerySql = "SELECT " + (sampleCols.isEmpty() ? "*" : String.join(", ", sampleCols.subList(0, Math.min(6, sampleCols.size())))) +
                "\nFROM " + fullViewName + "\nLIMIT 100;";

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("schemaName", schemaName);
        result.put("viewName", viewName);
        result.put("fullViewName", fullViewName);
        result.put("resolvedVersionId", rv.versionId());
        result.put("resolvedVersionName", rv.versionName());
        result.put("resolvedBindLabel", rv.bindLabel());
        result.put("ddlSql", ddlSql);
        result.put("grantSql", grantSql);
        result.put("sampleQuerySql", sampleQuerySql);
        result.put("grantedDbRoles", roles);
        result.put("lastBuiltAt", cfg.get("lastBuiltAt"));
        result.put("lastBuildStatus", cfg.get("lastBuildStatus"));
        return result;
    }

    /**
     * 在 PostgreSQL 中真实执行 CREATE OR REPLACE VIEW，并更新订阅的 dbViewConfig 构建状态
     */
    public Map<String, Object> rebuildDbView(MdmSubscriptionView view) {
        Map<String, Object> info = generateDdlInfo(view);
        String schemaName = String.valueOf(info.get("schemaName"));
        String fullViewName = String.valueOf(info.get("fullViewName"));
        String ddlSql = String.valueOf(info.get("ddlSql"));

        jdbcTemplate.execute("CREATE SCHEMA IF NOT EXISTS " + schemaName);
        // PostgreSQL CREATE OR REPLACE VIEW 不允许变更已有列类型或减少列，变更字段/格式时需先重建
        jdbcTemplate.execute("DROP VIEW IF EXISTS " + fullViewName);
        jdbcTemplate.execute(ddlSql);

        // 尝试授予只读角色权限（先查 pg_roles，避免在 PostgreSQL 事务中执行失败导致整个事务进入 25P02 aborted 状态）
        @SuppressWarnings("unchecked")
        List<String> roles = (List<String>) info.getOrDefault("grantedDbRoles", List.of());
        List<String> grantWarnings = new ArrayList<>();
        for (String r : roles) {
            try {
                String safeRole = IdentifierValidator.requireSafeIdentifier(r, "数据库角色");
                Integer exists = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM pg_roles WHERE rolname = ?", Integer.class, safeRole);
                if (exists != null && exists > 0) {
                    jdbcTemplate.execute("GRANT USAGE ON SCHEMA " + schemaName + " TO " + safeRole);
                    jdbcTemplate.execute("GRANT SELECT ON " + fullViewName + " TO " + safeRole);
                } else {
                    grantWarnings.add("角色 " + r + " 未在当前库创建，已跳过自动授权");
                }
            } catch (Exception ex) {
                grantWarnings.add("角色 " + r + " 授权跳过: " + ex.getMessage());
            }
        }

        String builtAt = LocalDateTime.now().format(TS_FMT);
        Map<String, Object> cfg = queryService.parseJsonMap(view.getDbViewConfig());
        cfg.put("schemaName", schemaName);
        cfg.put("viewName", info.get("viewName"));
        cfg.put("grantedDbRoles", roles);
        cfg.put("lastBuiltAt", builtAt);
        cfg.put("lastBuildStatus", "OK");
        if (!cfg.containsKey("autoRebuildOnFlagSwitch")) {
            cfg.put("autoRebuildOnFlagSwitch", true);
        }
        try {
            view.setDbViewConfig(objectMapper.writeValueAsString(cfg));
            subViewMapper.updateById(view);
        } catch (Exception ignored) {}

        info.put("lastBuiltAt", builtAt);
        info.put("lastBuildStatus", "OK");
        info.put("grantWarnings", grantWarnings);
        return info;
    }

    public void syncDbViewForSubscription(MdmSubscriptionView view) {
        List<String> protocols = queryService.parseJsonStringList(view.getProtocols());
        boolean hasDbView = protocols.stream().anyMatch(p -> "DB_VIEW".equalsIgnoreCase(p));
        if (hasDbView && "Active".equalsIgnoreCase(view.getStatus())) {
            try {
                rebuildDbView(view);
            } catch (Exception e) {
                log.warn("自动构建实时视图失败 [{}]: {}", view.getViewCode(), e.getMessage());
            }
        } else {
            dropDbViewIfExists(view);
        }
    }

    public void dropDbViewIfExists(MdmSubscriptionView view) {
        if (view == null || view.getDbViewConfig() == null || view.getDbViewConfig().isBlank()) {
            return;
        }
        try {
            Map<String, Object> cfg = queryService.parseJsonMap(view.getDbViewConfig());
            String schemaName = IdentifierValidator.requireSafeIdentifier(
                    stringOrDefault(cfg.get("schemaName"), "mdm_sub").toLowerCase(Locale.ROOT), "视图 Schema");
            String viewName = IdentifierValidator.requireSafeIdentifier(
                    stringOrDefault(cfg.get("viewName"), "vw_" + IdentifierValidator.toSnakeIdentifier(view.getViewCode())).toLowerCase(Locale.ROOT), "数据库视图名");
            jdbcTemplate.execute("DROP VIEW IF EXISTS " + schemaName + "." + viewName);
        } catch (Exception e) {
            log.debug("清理 DB View 跳过: {}", e.getMessage());
        }
    }

    @EventListener
    public void onVersionFlagChanged(VersionLifecycleEvent event) {
        if (event.getType() != VersionLifecycleEvent.Type.FLAG_CHANGED) {
            return;
        }
        List<MdmSubscriptionView> views = subViewMapper.selectList(new LambdaQueryWrapper<MdmSubscriptionView>()
                .eq(MdmSubscriptionView::getModelKey, event.getModelKey())
                .eq(MdmSubscriptionView::getVersionFlag, event.getFlagName())
                .eq(MdmSubscriptionView::getStatus, "Active"));
        for (MdmSubscriptionView v : views) {
            List<String> protocols = queryService.parseJsonStringList(v.getProtocols());
            if (protocols.stream().noneMatch(p -> "DB_VIEW".equalsIgnoreCase(p))) {
                continue;
            }
            if ("VERSION".equalsIgnoreCase(v.getVersionBindMode())) {
                continue;
            }
            Map<String, Object> cfg = queryService.parseJsonMap(v.getDbViewConfig());
            if (Boolean.FALSE.equals(cfg.get("autoRebuildOnFlagSwitch"))) {
                continue;
            }
            try {
                rebuildDbView(v);
                log.info("版本旗标 [{}.{}] 切换至 {}，已自动重建实时视图 {}", event.getModelKey(), event.getFlagName(), event.getVersionId(), v.getViewCode());
            } catch (Exception e) {
                log.warn("版本旗标切换重建视图 [{}] 失败: {}", v.getViewCode(), e.getMessage());
            }
        }
    }

    private List<String> extractRoles(Map<String, Object> cfg) {
        Object raw = cfg.get("grantedDbRoles");
        List<String> out = new ArrayList<>();
        if (raw instanceof Collection<?> col) {
            for (Object item : col) {
                if (item != null && !String.valueOf(item).isBlank()) {
                    out.add(String.valueOf(item).trim());
                }
            }
        }
        return out.isEmpty() ? List.of("etl_dw_reader") : out;
    }

    private String resolveAttrColumn(EntityDetailDto entity, String attrName) {
        if ("Code".equalsIgnoreCase(attrName)) return "code";
        if ("Name".equalsIgnoreCase(attrName)) return "name";
        if (entity != null && entity.getAttributes() != null) {
            for (MdmAttribute a : entity.getAttributes()) {
                if (a.getName().equals(attrName)) {
                    return ddlService.resolveColumnName(a);
                }
            }
        }
        return IdentifierValidator.toSnakeIdentifier(attrName);
    }

    private ModelDetailDto.DerivedHierarchyDto findHierarchy(ModelDetailDto model, String hierarchyId) {
        if (model == null || model.getDerivedHierarchies() == null || model.getDerivedHierarchies().isEmpty()) return null;
        if (hierarchyId != null && !hierarchyId.isBlank()) {
            for (ModelDetailDto.DerivedHierarchyDto h : model.getDerivedHierarchies()) {
                if (hierarchyId.equals(h.getId())) return h;
            }
        }
        return model.getDerivedHierarchies().get(0);
    }

    private EntityDetailDto findEntity(ModelDetailDto model, String entityKey) {
        if (model == null || model.getEntities() == null || model.getEntities().isEmpty()) return null;
        if (entityKey != null && !entityKey.isBlank()) {
            for (EntityDetailDto e : model.getEntities()) {
                if (entityKey.equals(e.getEntityKey())) return e;
            }
        }
        return model.getEntities().get(0);
    }

    private String stringOrDefault(Object v, String def) {
        if (v == null) return def;
        String s = String.valueOf(v).trim();
        return s.isEmpty() ? def : s;
    }

    private String escapeSqlLiteral(String s) {
        return s == null ? "" : s.replace("'", "''");
    }
}
