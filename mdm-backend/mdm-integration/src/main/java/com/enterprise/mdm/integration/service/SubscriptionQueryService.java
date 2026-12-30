package com.enterprise.mdm.integration.service;

import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.util.CryptoService;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.entity.MdmCollectionMember;
import com.enterprise.mdm.modeling.entity.MdmDerivedHierarchyLevel;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.service.RuleEngineService;
import com.enterprise.mdm.version.entity.MdmModelVersion;
import com.enterprise.mdm.version.service.VersionService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.*;
import java.util.stream.Collectors;

/**
 * 主数据订阅实时查询引擎：支持 3 类对象 × 7 种 MDS 风格输出格式、结构化过滤、字段裁剪与脱敏
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SubscriptionQueryService {

    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final VersionService versionService;
    private final RuleEngineService ruleEngineService;
    private final CryptoService cryptoService;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public record ResolvedVersion(String versionId, String versionName, String versionStatus, String createdAt, String bindLabel) {}

    public ResolvedVersion resolveVersion(MdmSubscriptionView view) {
        String mode = view.getVersionBindMode() != null && !view.getVersionBindMode().isBlank()
                ? view.getVersionBindMode().toUpperCase(Locale.ROOT)
                : (view.getVersionId() != null && !view.getVersionId().isBlank() && (view.getVersionFlag() == null || view.getVersionFlag().isBlank())
                        ? "VERSION" : "FLAG");

        if ("VERSION".equals(mode) && view.getVersionId() != null && !view.getVersionId().isBlank()) {
            MdmModelVersion ver = versionService.requireVersion(view.getVersionId());
            return new ResolvedVersion(
                    ver.getId(), ver.getName(), ver.getStatus(), ver.getCreatedAt(),
                    ver.getName() + " [" + ver.getStatus() + "]"
            );
        }

        String flagName = (view.getVersionFlag() != null && !view.getVersionFlag().isBlank())
                ? view.getVersionFlag() : "Current";
        try {
            String verId = versionService.resolveVersionIdByFlag(view.getModelKey(), flagName);
            MdmModelVersion ver = versionService.requireVersion(verId);
            return new ResolvedVersion(
                    ver.getId(), ver.getName(), ver.getStatus(), ver.getCreatedAt(),
                    "标记 " + flagName + " ➔ " + ver.getName()
            );
        } catch (MdmException e) {
            List<MdmModelVersion> vers = versionService.listVersions(view.getModelKey());
            if (vers.isEmpty()) {
                throw e;
            }
            MdmModelVersion fallback = vers.get(0);
            return new ResolvedVersion(
                    fallback.getId(), fallback.getName(), fallback.getStatus(), fallback.getCreatedAt(),
                    "标记 " + flagName + " ➔ " + fallback.getName()
            );
        }
    }

    public Map<String, Object> executeQuery(MdmSubscriptionView view) {
        String objectType = normalizeObjectType(view);
        String format = normalizeFormat(view, objectType);
        ResolvedVersion rv = resolveVersion(view);
        ModelDetailDto model = modelingService.getModelDetail(view.getModelKey());
        List<Map<String, Object>> conditions = parseJsonMapList(view.getFilterConditions());
        String filterLogic = "OR".equalsIgnoreCase(view.getFilterLogic()) ? "OR" : "AND";

        List<Map<String, Object>> columns;
        List<Map<String, Object>> records;
        String sourceLabel;

        if ("HIERARCHY".equals(objectType)) {
            ModelDetailDto.DerivedHierarchyDto dh = findHierarchy(model, view.getHierarchyId());
            sourceLabel = dh != null ? dh.getName() : (view.getHierarchyId() != null ? view.getHierarchyId() : "未指定层级");
            if ("DERIVED_PARENT_CHILD".equals(format)) {
                var built = buildDerivedParentChild(dh, model, rv.versionId());
                columns = built.columns();
                records = applyConditions(built.rows(), conditions, filterLogic, view.getRowFilter());
            } else {
                var built = buildDerivedLevels(dh, model, rv.versionId());
                columns = built.columns();
                records = applyConditions(built.rows(), conditions, filterLogic, view.getRowFilter());
            }
        } else if ("COLLECTION".equals(objectType)) {
            EntityDetailDto entity = findEntity(model, view.getEntityKey());
            String entityKey = entity != null ? entity.getEntityKey() : view.getEntityKey();
            String entityLabel = entity != null && entity.getCnName() != null ? entity.getCnName() : entityKey;
            List<Map<String, Object>> entityCols = entityKey != null
                    ? modelingService.listCollections(view.getModelKey(), entityKey)
                    : List.of();
            if ("COLLECTION_ATTRS".equals(format)) {
                sourceLabel = entityLabel + " · 全部集合";
                columns = List.of(
                        col("Code", "集合编码 (Code)", false, false),
                        col("Name", "集合名称 (Name)", false, false),
                        col("EntityKey", "所属实体 (EntityKey)", false, false),
                        col("Description", "集合描述 (Description)", false, false),
                        col("Owner", "负责人 (Owner)", false, false),
                        col("MemberCount", "成员数量 (MemberCount)", false, false),
                        col("ValidationStatus", "校验状态 (ValidationStatus)", false, false),
                        col("CreatedAt", "创建时间 (CreatedAt)", false, false),
                        col("UpdatedAt", "修改时间 (UpdatedAt)", false, false)
                );
                List<Map<String, Object>> rows = new ArrayList<>();
                for (Map<String, Object> c : entityCols) {
                    @SuppressWarnings("unchecked")
                    List<MdmCollectionMember> members = (List<MdmCollectionMember>) c.get("members");
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("Code", c.get("code"));
                    row.put("Name", c.get("name"));
                    row.put("EntityKey", c.get("entityKey"));
                    row.put("Description", c.get("description") != null ? c.get("description") : "-");
                    row.put("Owner", c.get("owner") != null ? c.get("owner") : "system");
                    row.put("MemberCount", members != null ? members.size() : 0);
                    row.put("ValidationStatus", MdmConstants.VAL_SUCCEEDED);
                    row.put("CreatedAt", rv.createdAt() != null ? rv.createdAt() : "");
                    row.put("UpdatedAt", view.getUpdatedAt() != null ? view.getUpdatedAt() : "");
                    rows.add(row);
                }
                records = applyConditions(rows, conditions, filterLogic, view.getRowFilter());
            } else {
                String colCode = view.getCollectionCode();
                boolean filterSingle = colCode != null && !colCode.isBlank() && !"ALL".equalsIgnoreCase(colCode);
                List<Map<String, Object>> targetCols = filterSingle
                        ? entityCols.stream().filter(c -> colCode.equals(String.valueOf(c.get("code")))).toList()
                        : entityCols;
                if (filterSingle && !targetCols.isEmpty()) {
                    sourceLabel = entityLabel + " · " + targetCols.get(0).get("name") + " (" + colCode + ")";
                } else if (filterSingle) {
                    sourceLabel = entityLabel + " · " + colCode;
                } else {
                    sourceLabel = entityLabel + " · 全部集合";
                }
                columns = List.of(
                        col("ParentCode", "集合编码 (ParentCode)", false, false),
                        col("ParentName", "集合名称 (ParentName)", false, false),
                        col("ChildCode", "成员编码 (ChildCode)", false, false),
                        col("ChildName", "成员名称 (ChildName)", false, false),
                        col("ChildType", "成员类型 (ChildType)", false, false),
                        col("Weight", "权重 (Weight)", false, false),
                        col("SortOrder", "排序号 (SortOrder)", false, false)
                );
                List<Map<String, Object>> rows = new ArrayList<>();
                for (Map<String, Object> c : targetCols) {
                    @SuppressWarnings("unchecked")
                    List<MdmCollectionMember> members = (List<MdmCollectionMember>) c.get("members");
                    if (members == null) continue;
                    for (MdmCollectionMember m : members) {
                        Map<String, Object> row = new LinkedHashMap<>();
                        row.put("ParentCode", c.get("code"));
                        row.put("ParentName", c.get("name"));
                        row.put("ChildCode", m.getMemberCode());
                        row.put("ChildName", m.getMemberName());
                        row.put("ChildType", Integer.valueOf(3).equals(m.getChildType()) ? "Collection (嵌套集合)" : "Leaf (叶成员)");
                        row.put("Weight", m.getWeight() != null ? m.getWeight() : BigDecimal.ONE);
                        row.put("SortOrder", m.getSortOrder() != null ? m.getSortOrder() : 0);
                        rows.add(row);
                    }
                }
                records = applyConditions(rows, conditions, filterLogic, view.getRowFilter());
            }
        } else {
            // ENTITY: LEAF_CURRENT / LEAF_HISTORY / LEAF_SCD2
            EntityDetailDto entity = findEntity(model, view.getEntityKey());
            if (entity == null) {
                throw new MdmException(404, "未找到订阅实体: " + view.getModelKey() + "." + view.getEntityKey());
            }
            sourceLabel = entity.getCnName() != null ? entity.getCnName() : entity.getEntityKey();
            List<String> selectedFields = parseJsonStringList(view.getFields());
            Set<String> maskedSet = new HashSet<>(parseJsonStringList(view.getMaskedFields()));
            Map<String, MdmAttribute> attrByName = entity.getAttributes().stream()
                    .collect(Collectors.toMap(MdmAttribute::getName, a -> a, (a, b) -> a));

            List<String> fields = selectedFields.isEmpty()
                    ? entity.getAttributes().stream().map(MdmAttribute::getName).toList()
                    : selectedFields;

            List<Map<String, Object>> baseColumns = new ArrayList<>();
            for (String f : fields) {
                MdmAttribute attr = attrByName.get(f);
                boolean isMasked = maskedSet.contains(f) || (attr != null && "CONFIDENTIAL".equalsIgnoreCase(attr.getSecurityLevel()));
                String title = attr != null && attr.getLabel() != null ? attr.getLabel() + " (" + f + ")" : f;
                baseColumns.add(col(f, title, false, isMasked));
            }

            if ("LEAF_CURRENT".equals(format)) {
                List<Map<String, Object>> allRows = ruleEngineService.loadActiveMembers(entity, rv.versionId());
                List<Map<String, Object>> filtered = applyConditions(allRows, conditions, filterLogic, view.getRowFilter());
                List<Map<String, Object>> projected = new ArrayList<>(filtered.size());
                for (Map<String, Object> row : filtered) {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put(MdmConstants.FIELD_MEMBER_MUID, row.get(MdmConstants.FIELD_MEMBER_MUID));
                    for (String f : fields) {
                        item.put(f, projectField(row, f, maskedSet, attrByName));
                    }
                    projected.add(item);
                }
                columns = baseColumns;
                records = projected;
            } else {
                List<Map<String, Object>> allMembers = loadAllMembersIncludingDeleted(entity, rv.versionId());
                List<Map<String, Object>> txs = loadEntityTransactions(entity, rv.versionId(), attrByName);
                List<TimelineEntry> timelines = reconstructTimelines(allMembers, txs, rv.createdAt());

                if ("LEAF_HISTORY".equals(format)) {
                    columns = new ArrayList<>();
                    int prefixCount = Math.min(2, baseColumns.size());
                    columns.addAll(baseColumns.subList(0, prefixCount));
                    columns.add(col("ChangeAction", "变更动作 (Action)", true, false));
                    columns.add(col("ChangedAt", "变更时间 (ChangedAt)", true, false));
                    columns.add(col("Operator", "操作人 (Operator)", true, false));
                    columns.add(col("RevisionId", "修订号 (RevisionId)", true, false));
                    columns.add(col("ChangeSummary", "变更摘要 (ChangeSummary)", true, false));
                    if (prefixCount < baseColumns.size()) {
                        columns.addAll(baseColumns.subList(prefixCount, baseColumns.size()));
                    }

                    List<Map<String, Object>> rows = new ArrayList<>();
                    for (TimelineEntry tl : timelines) {
                        for (TimelineEvent ev : tl.events()) {
                            Map<String, Object> row = new LinkedHashMap<>();
                            for (String f : fields) {
                                row.put(f, projectField(ev.snapshot(), f, maskedSet, attrByName));
                            }
                            row.put("ChangeAction", ev.action());
                            row.put("ChangedAt", ev.timestamp());
                            row.put("Operator", ev.operator());
                            row.put("RevisionId", ev.revisionId());
                            row.put("ChangeSummary", ev.summary());
                            rows.add(row);
                        }
                    }
                    records = applyConditions(rows, conditions, filterLogic, view.getRowFilter());
                } else {
                    // LEAF_SCD2
                    columns = new ArrayList<>();
                    int prefixCount = Math.min(2, baseColumns.size());
                    columns.addAll(baseColumns.subList(0, prefixCount));
                    columns.add(col("ScdVersion", "拉链版本 (ScdVer)", true, false));
                    columns.add(col("ValidFrom", "生效时间 (ValidFrom)", true, false));
                    columns.add(col("ValidTo", "失效时间 (ValidTo)", true, false));
                    columns.add(col("IsCurrent", "当前有效 (IsCurrent)", true, false));
                    if (prefixCount < baseColumns.size()) {
                        columns.addAll(baseColumns.subList(prefixCount, baseColumns.size()));
                    }

                    List<Map<String, Object>> rows = new ArrayList<>();
                    for (TimelineEntry tl : timelines) {
                        List<TimelineEvent> evs = tl.events();
                        int scdVer = 0;
                        for (int i = 0; i < evs.size(); i++) {
                            TimelineEvent ev = evs.get(i);
                            if ("SOFT_DELETE".equalsIgnoreCase(ev.action())) {
                                continue;
                            }
                            scdVer++;
                            TimelineEvent nextEv = (i + 1 < evs.size()) ? evs.get(i + 1) : null;
                            String validFrom = ev.timestamp();
                            String validTo = nextEv != null ? nextEv.timestamp() : null;
                            boolean isDeleted = Boolean.TRUE.equals(ev.snapshot().get(MdmConstants.FIELD_IS_DELETED));
                            boolean isCurrent = validTo == null && !isDeleted;

                            Map<String, Object> row = new LinkedHashMap<>();
                            for (String f : fields) {
                                row.put(f, projectField(ev.snapshot(), f, maskedSet, attrByName));
                            }
                            row.put("ScdVersion", scdVer);
                            row.put("ValidFrom", validFrom);
                            row.put("ValidTo", validTo);
                            row.put("IsCurrent", isCurrent);
                            rows.add(row);
                        }
                    }
                    records = applyConditions(rows, conditions, filterLogic, view.getRowFilter());
                }
            }
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("viewCode", view.getViewCode());
        res.put("viewName", view.getName());
        res.put("modelKey", view.getModelKey());
        res.put("objectType", objectType);
        res.put("format", format);
        res.put("versionFlag", view.getVersionFlag());
        res.put("resolvedVersionId", rv.versionId());
        res.put("resolvedVersionName", rv.versionName());
        res.put("resolvedBindLabel", rv.bindLabel());
        res.put("sourceLabel", sourceLabel);
        res.put("columns", columns);
        res.put("total", records.size());
        res.put("records", records);
        return res;
    }

    public String normalizeObjectType(MdmSubscriptionView view) {
        if (view.getObjectType() != null && !view.getObjectType().isBlank()) {
            return view.getObjectType().toUpperCase(Locale.ROOT);
        }
        return "ENTITY";
    }

    public String normalizeFormat(MdmSubscriptionView view, String objectType) {
        if (view.getFormat() != null && !view.getFormat().isBlank()) {
            return view.getFormat().toUpperCase(Locale.ROOT);
        }
        return switch (objectType) {
            case "HIERARCHY" -> "DERIVED_LEVELS";
            case "COLLECTION" -> "COLLECTION_MEMBERS";
            default -> "LEAF_CURRENT";
        };
    }

    private record BuiltTable(List<Map<String, Object>> columns, List<Map<String, Object>> rows) {}

    private BuiltTable buildDerivedLevels(ModelDetailDto.DerivedHierarchyDto dh, ModelDetailDto model, String versionId) {
        if (dh == null || dh.getLevels() == null || dh.getLevels().isEmpty()) {
            return new BuiltTable(List.of(), List.of());
        }
        List<MdmDerivedHierarchyLevel> levels = new ArrayList<>(dh.getLevels());
        levels.sort(Comparator.comparingInt(l -> l.getLevelNo() != null ? l.getLevelNo() : 0));

        List<Map<String, Object>> columns = new ArrayList<>();
        Map<String, Map<String, Map<String, Object>>> indexByEntity = new HashMap<>();
        Map<String, List<Map<String, Object>>> rowsByEntity = new HashMap<>();

        for (MdmDerivedHierarchyLevel lv : levels) {
            String label = lv.getDisplayName() != null && !lv.getDisplayName().isBlank()
                    ? lv.getDisplayName() : lv.getEntityKey();
            columns.add(col("L" + lv.getLevelNo() + "_Code", "L" + lv.getLevelNo() + " " + label + "编码", false, false));
            columns.add(col("L" + lv.getLevelNo() + "_Name", "L" + lv.getLevelNo() + " " + label + "名称", false, false));

            EntityDetailDto ent = findEntity(model, lv.getEntityKey());
            List<Map<String, Object>> members = ent != null ? ruleEngineService.loadActiveMembers(ent, versionId) : List.of();
            rowsByEntity.put(lv.getEntityKey(), members);
            Map<String, Map<String, Object>> codeMap = new HashMap<>();
            for (Map<String, Object> m : members) {
                Object code = m.get(MdmConstants.FIELD_CODE);
                if (code != null) codeMap.put(String.valueOf(code), m);
            }
            indexByEntity.put(lv.getEntityKey(), codeMap);
        }

        MdmDerivedHierarchyLevel bottom = levels.get(levels.size() - 1);
        List<Map<String, Object>> leafRecords = rowsByEntity.getOrDefault(bottom.getEntityKey(), List.of());
        List<Map<String, Object>> rows = new ArrayList<>(leafRecords.size());

        for (Map<String, Object> leaf : leafRecords) {
            @SuppressWarnings("unchecked")
            Map<String, Object>[] chain = new Map[levels.size()];
            chain[levels.size() - 1] = leaf;
            for (int i = levels.size() - 1; i > 0; i--) {
                Map<String, Object> curr = chain[i];
                String fkAttr = levels.get(i).getForeignKeyAttr();
                String parentEntityKey = levels.get(i - 1).getEntityKey();
                if (curr != null && fkAttr != null && !fkAttr.isBlank()) {
                    String parentCode = extractDomainCode(curr.get(fkAttr));
                    Map<String, Map<String, Object>> parentIndex = indexByEntity.get(parentEntityKey);
                    if (parentIndex != null) {
                        chain[i - 1] = parentIndex.get(parentCode);
                    }
                }
            }
            Map<String, Object> row = new LinkedHashMap<>();
            for (int i = 0; i < levels.size(); i++) {
                MdmDerivedHierarchyLevel lv = levels.get(i);
                Map<String, Object> node = chain[i];
                Object fallbackRaw = null;
                if (node == null && i < levels.size() - 1 && chain[i + 1] != null) {
                    String nextFk = levels.get(i + 1).getForeignKeyAttr();
                    if (nextFk != null) fallbackRaw = chain[i + 1].get(nextFk);
                }
                String codeVal = node != null
                        ? String.valueOf(node.getOrDefault(MdmConstants.FIELD_CODE, ""))
                        : (fallbackRaw != null && !extractDomainCode(fallbackRaw).isEmpty() ? extractDomainCode(fallbackRaw) : "UNASSIGNED");
                String nameVal = node != null
                        ? String.valueOf(node.getOrDefault(MdmConstants.FIELD_NAME, ""))
                        : (fallbackRaw != null && !extractDomainName(fallbackRaw).isEmpty() ? extractDomainName(fallbackRaw) : "未归类");
                row.put("L" + lv.getLevelNo() + "_Code", codeVal);
                row.put("L" + lv.getLevelNo() + "_Name", nameVal);
            }
            rows.add(row);
        }
        return new BuiltTable(columns, rows);
    }

    private BuiltTable buildDerivedParentChild(ModelDetailDto.DerivedHierarchyDto dh, ModelDetailDto model, String versionId) {
        List<Map<String, Object>> columns = List.of(
                col("ParentCode", "父节点编码 (ParentCode)", false, false),
                col("ParentName", "父节点名称 (ParentName)", false, false),
                col("ChildCode", "子节点编码 (ChildCode)", false, false),
                col("ChildName", "子节点名称 (ChildName)", false, false),
                col("LevelNo", "层级深度 (LevelNo)", false, false),
                col("ChildEntity", "所属实体 (ChildEntity)", false, false)
        );
        if (dh == null || dh.getLevels() == null || dh.getLevels().isEmpty()) {
            return new BuiltTable(columns, List.of());
        }
        List<MdmDerivedHierarchyLevel> levels = new ArrayList<>(dh.getLevels());
        levels.sort(Comparator.comparingInt(l -> l.getLevelNo() != null ? l.getLevelNo() : 0));

        Map<String, Map<String, Map<String, Object>>> indexByEntity = new HashMap<>();
        Map<String, List<Map<String, Object>>> rowsByEntity = new HashMap<>();
        for (MdmDerivedHierarchyLevel lv : levels) {
            EntityDetailDto ent = findEntity(model, lv.getEntityKey());
            List<Map<String, Object>> members = ent != null ? ruleEngineService.loadActiveMembers(ent, versionId) : List.of();
            rowsByEntity.put(lv.getEntityKey(), members);
            Map<String, Map<String, Object>> codeMap = new HashMap<>();
            for (Map<String, Object> m : members) {
                Object code = m.get(MdmConstants.FIELD_CODE);
                if (code != null) codeMap.put(String.valueOf(code), m);
            }
            indexByEntity.put(lv.getEntityKey(), codeMap);
        }

        List<Map<String, Object>> rows = new ArrayList<>();
        MdmDerivedHierarchyLevel top = levels.get(0);
        for (Map<String, Object> r : rowsByEntity.getOrDefault(top.getEntityKey(), List.of())) {
            Map<String, Object> edge = new LinkedHashMap<>();
            edge.put("ParentCode", "ROOT");
            edge.put("ParentName", dh.getName() + " (根节点)");
            edge.put("ChildCode", r.get(MdmConstants.FIELD_CODE));
            edge.put("ChildName", r.get(MdmConstants.FIELD_NAME));
            edge.put("LevelNo", 1);
            edge.put("ChildEntity", top.getDisplayName() != null ? top.getDisplayName() : top.getEntityKey());
            rows.add(edge);
        }

        for (int i = 1; i < levels.size(); i++) {
            MdmDerivedHierarchyLevel lv = levels.get(i);
            MdmDerivedHierarchyLevel parentLv = levels.get(i - 1);
            Map<String, Map<String, Object>> parentMap = indexByEntity.getOrDefault(parentLv.getEntityKey(), Map.of());
            for (Map<String, Object> r : rowsByEntity.getOrDefault(lv.getEntityKey(), List.of())) {
                Object rawFk = lv.getForeignKeyAttr() != null ? r.get(lv.getForeignKeyAttr()) : null;
                String parentCode = extractDomainCode(rawFk);
                if (parentCode.isEmpty()) parentCode = "UNASSIGNED";
                Map<String, Object> parentRec = parentMap.get(parentCode);
                String parentName = parentRec != null
                        ? String.valueOf(parentRec.getOrDefault(MdmConstants.FIELD_NAME, parentCode))
                        : (!extractDomainName(rawFk).isEmpty() ? extractDomainName(rawFk)
                                : ("UNASSIGNED".equals(parentCode) ? "未归类节点" : parentCode));
                Map<String, Object> edge = new LinkedHashMap<>();
                edge.put("ParentCode", parentCode);
                edge.put("ParentName", parentName);
                edge.put("ChildCode", r.get(MdmConstants.FIELD_CODE));
                edge.put("ChildName", r.get(MdmConstants.FIELD_NAME));
                edge.put("LevelNo", lv.getLevelNo());
                edge.put("ChildEntity", lv.getDisplayName() != null ? lv.getDisplayName() : lv.getEntityKey());
                rows.add(edge);
            }
        }
        return new BuiltTable(columns, rows);
    }

    private List<Map<String, Object>> loadAllMembersIncludingDeleted(EntityDetailDto entity, String versionId) {
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        List<Map<String, Object>> dbRows = jdbcTemplate.queryForList(
                "SELECT * FROM " + table + " WHERE version_id = ? ORDER BY id ASC",
                versionId
        );
        Map<String, MdmAttribute> colToAttr = new HashMap<>();
        for (MdmAttribute a : entity.getAttributes()) {
            colToAttr.put(ddlService.resolveColumnName(a), a);
        }
        List<Map<String, Object>> result = new ArrayList<>(dbRows.size());
        for (Map<String, Object> r : dbRows) {
            Map<String, Object> mapped = new LinkedHashMap<>();
            mapped.put(MdmConstants.FIELD_MEMBER_MUID, r.get("muid"));
            mapped.put(MdmConstants.FIELD_VALIDATION_STATUS, r.get("validation_status"));
            mapped.put(MdmConstants.FIELD_INPUT_STATUS, r.get("input_status"));
            mapped.put(MdmConstants.FIELD_REVISION_ID, r.get("revision_id"));
            mapped.put(MdmConstants.FIELD_CODE, r.get("code"));
            mapped.put(MdmConstants.FIELD_NAME, r.get("name"));
            mapped.put(MdmConstants.FIELD_MEMBER_TYPE, r.get("member_type"));
            mapped.put(MdmConstants.FIELD_ACTIVE_STATUS, r.get("active_status") == null ? Boolean.TRUE : r.get("active_status"));
            mapped.put(MdmConstants.FIELD_IS_DELETED, Boolean.TRUE.equals(r.get("is_deleted")));
            for (Map.Entry<String, Object> e : r.entrySet()) {
                MdmAttribute attr = colToAttr.get(e.getKey().toLowerCase(Locale.ROOT));
                if (attr != null && !mapped.containsKey(attr.getName())) {
                    Object val = e.getValue();
                    if (Boolean.TRUE.equals(attr.getEncrypted()) && val != null) {
                        val = cryptoService.decrypt(String.valueOf(val));
                    }
                    mapped.put(attr.getName(), val);
                }
            }
            result.add(mapped);
        }
        return result;
    }

    private List<Map<String, Object>> loadEntityTransactions(
            EntityDetailDto entity, String versionId, Map<String, MdmAttribute> attrByName) {
        String trTable = IdentifierValidator.requireSafeIdentifier(entity.getTableName() + "_tr", "事务表");
        try {
            List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                    "SELECT id, member_code AS \"memberCode\", member_name AS \"memberName\", action, operator, timestamp, " +
                            "revision_id AS \"revisionId\", diffs::text AS diffs FROM " + trTable +
                            " WHERE version_id = ? ORDER BY timestamp ASC, id ASC LIMIT 2000",
                    versionId
            );
            for (Map<String, Object> r : rows) {
                Object d = r.get("diffs");
                List<Map<String, Object>> parsedDiffs = new ArrayList<>();
                if (d instanceof String s && !s.isBlank()) {
                    try {
                        List<Map<String, Object>> rawList = objectMapper.readValue(s, new TypeReference<>() {});
                        for (Map<String, Object> dm : rawList) {
                            Map<String, Object> copy = new LinkedHashMap<>(dm);
                            String field = copy.get("field") != null ? String.valueOf(copy.get("field")) : null;
                            MdmAttribute attr = field != null ? attrByName.get(field) : null;
                            if (attr != null && Boolean.TRUE.equals(attr.getEncrypted())) {
                                if (copy.get("oldValue") != null) {
                                    copy.put("oldValue", cryptoService.decrypt(String.valueOf(copy.get("oldValue"))));
                                }
                                if (copy.get("newValue") != null) {
                                    copy.put("newValue", cryptoService.decrypt(String.valueOf(copy.get("newValue"))));
                                }
                            }
                            parsedDiffs.add(copy);
                        }
                    } catch (Exception ignored) {}
                }
                r.put("diffs", parsedDiffs);
            }
            return rows;
        } catch (Exception e) {
            log.warn("读取事务表 {} 失败: {}", trTable, e.getMessage());
            return List.of();
        }
    }

    private record TimelineEvent(
            String action, String timestamp, String operator, long revisionId, String summary, Map<String, Object> snapshot) {}

    private record TimelineEntry(Map<String, Object> member, List<TimelineEvent> events) {}

    @SuppressWarnings("unchecked")
    private List<TimelineEntry> reconstructTimelines(
            List<Map<String, Object>> members, List<Map<String, Object>> txs, String versionCreatedAt) {
        String baseTime = (versionCreatedAt != null && versionCreatedAt.length() >= 10)
                ? versionCreatedAt.substring(0, 10) + " 09:00:00"
                : "2026-01-01 09:00:00";

        Map<String, List<Map<String, Object>>> txByCode = new HashMap<>();
        for (Map<String, Object> tx : txs) {
            String code = String.valueOf(tx.getOrDefault("memberCode", ""));
            txByCode.computeIfAbsent(code, k -> new ArrayList<>()).add(tx);
        }

        List<Map<String, Object>> sorted = new ArrayList<>(members);
        sorted.sort((a, b) -> {
            int ca = txByCode.getOrDefault(String.valueOf(a.get(MdmConstants.FIELD_CODE)), List.of()).size();
            int cb = txByCode.getOrDefault(String.valueOf(b.get(MdmConstants.FIELD_CODE)), List.of()).size();
            if (cb != ca) return Integer.compare(cb, ca);
            return String.valueOf(a.get(MdmConstants.FIELD_CODE)).compareTo(String.valueOf(b.get(MdmConstants.FIELD_CODE)));
        });

        List<TimelineEntry> result = new ArrayList<>(sorted.size());
        for (Map<String, Object> member : sorted) {
            String code = String.valueOf(member.getOrDefault(MdmConstants.FIELD_CODE, ""));
            List<Map<String, Object>> memberTxs = new ArrayList<>(txByCode.getOrDefault(code, List.of()));
            memberTxs.sort(Comparator.comparing(t -> String.valueOf(t.getOrDefault("timestamp", ""))));

            if (memberTxs.isEmpty()) {
                long rev = member.get(MdmConstants.FIELD_REVISION_ID) instanceof Number n ? n.longValue() : 1L;
                result.add(new TimelineEntry(member, List.of(
                        new TimelineEvent("CREATE", baseTime, "系统初始化", rev, "初始建档入库", new LinkedHashMap<>(member))
                )));
                continue;
            }

            List<Map<String, Object>> snapshotsAfter = new ArrayList<>(Collections.nCopies(memberTxs.size(), null));
            Map<String, Object> cursor = new LinkedHashMap<>(member);
            for (int i = memberTxs.size() - 1; i >= 0; i--) {
                snapshotsAfter.set(i, new LinkedHashMap<>(cursor));
                Map<String, Object> tx = memberTxs.get(i);
                Map<String, Object> before = new LinkedHashMap<>(cursor);
                List<Map<String, Object>> diffs = (List<Map<String, Object>>) tx.get("diffs");
                if (diffs != null) {
                    for (Map<String, Object> d : diffs) {
                        Object field = d.get("field");
                        if (field != null) {
                            before.put(String.valueOf(field), d.get("oldValue"));
                        }
                    }
                }
                if ("SOFT_DELETE".equalsIgnoreCase(String.valueOf(tx.get("action")))) {
                    before.put(MdmConstants.FIELD_IS_DELETED, false);
                }
                cursor = before;
            }

            List<TimelineEvent> events = new ArrayList<>();
            boolean hasExplicitCreate = "CREATE".equalsIgnoreCase(String.valueOf(memberTxs.get(0).get("action")));
            if (!hasExplicitCreate) {
                long firstRev = memberTxs.get(0).get("revisionId") instanceof Number n ? n.longValue() : 2L;
                events.add(new TimelineEvent("CREATE", baseTime, "系统初始化", Math.max(1L, firstRev - 1L), "初始建档入库", new LinkedHashMap<>(cursor)));
            }

            for (int i = 0; i < memberTxs.size(); i++) {
                Map<String, Object> tx = memberTxs.get(i);
                String action = String.valueOf(tx.getOrDefault("action", "UPDATE"));
                List<Map<String, Object>> diffs = (List<Map<String, Object>>) tx.get("diffs");
                String summary;
                if (diffs != null && !diffs.isEmpty()) {
                    summary = diffs.stream()
                            .map(d -> (d.get("label") != null ? d.get("label") : d.get("field")) + ": " + d.get("oldValue") + " → " + d.get("newValue"))
                            .collect(Collectors.joining("；"));
                } else if ("SOFT_DELETE".equalsIgnoreCase(action)) {
                    summary = "成员归档软删除";
                } else if ("RESTORE".equalsIgnoreCase(action)) {
                    summary = "成员恢复生效";
                } else if ("CREATE".equalsIgnoreCase(action)) {
                    summary = "新建成员入库";
                } else {
                    summary = "成员属性变更";
                }
                long rev = tx.get("revisionId") instanceof Number n ? n.longValue() : (i + 1L);
                events.add(new TimelineEvent(
                        action,
                        String.valueOf(tx.getOrDefault("timestamp", baseTime)),
                        String.valueOf(tx.getOrDefault("operator", "system")),
                        rev,
                        summary,
                        snapshotsAfter.get(i)
                ));
            }
            result.add(new TimelineEntry(member, events));
        }
        return result;
    }

    private Object projectField(Map<String, Object> row, String field, Set<String> maskedSet, Map<String, MdmAttribute> attrByName) {
        Object val = row.get(field);
        MdmAttribute attr = attrByName.get(field);
        boolean confidentialDefaultMask = attr != null && "CONFIDENTIAL".equalsIgnoreCase(attr.getSecurityLevel());
        if (maskedSet.contains(field) || confidentialDefaultMask) {
            String rule = attr != null
                    ? MaskingUtil.resolveEffectiveMaskRule(attr.getMaskRule(), attr.getDataType(), attr.getName())
                    : "amount";
            return MaskingUtil.maskValue(val, rule);
        }
        return val;
    }

    private List<Map<String, Object>> applyConditions(
            List<Map<String, Object>> rows,
            List<Map<String, Object>> conditions,
            String logic,
            String legacyRowFilter) {
        List<Map<String, Object>> active = new ArrayList<>();
        if (conditions != null) {
            for (Map<String, Object> c : conditions) {
                String field = c.get("field") != null ? String.valueOf(c.get("field")).trim() : "";
                String op = c.get("operator") != null ? String.valueOf(c.get("operator")).trim() : "";
                String val = c.get("value") != null ? String.valueOf(c.get("value")).trim() : "";
                if (!field.isEmpty() && ("isEmpty".equals(op) || "isNotEmpty".equals(op) || "is_empty".equals(op) || "not_empty".equals(op) || !val.isEmpty())) {
                    active.add(c);
                }
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            if (!active.isEmpty()) {
                boolean match;
                if ("OR".equalsIgnoreCase(logic)) {
                    match = active.stream().anyMatch(c -> matchCondition(row, c));
                } else {
                    match = active.stream().allMatch(c -> matchCondition(row, c));
                }
                if (match) out.add(row);
            } else {
                if (legacyRowFilter != null && legacyRowFilter.contains("验证成功")) {
                    Object vs = row.get(MdmConstants.FIELD_VALIDATION_STATUS);
                    if (vs != null && !MdmConstants.VAL_SUCCEEDED.equals(String.valueOf(vs))) {
                        continue;
                    }
                }
                out.add(row);
            }
        }
        return out;
    }

    private boolean matchCondition(Map<String, Object> row, Map<String, Object> cond) {
        String field = String.valueOf(cond.get("field"));
        String op = String.valueOf(cond.get("operator"));
        Object raw = row.get(field);
        boolean isEmpty = raw == null || String.valueOf(raw).trim().isEmpty();
        if ("isEmpty".equals(op) || "is_empty".equals(op)) return isEmpty;
        if ("isNotEmpty".equals(op) || "not_empty".equals(op)) return !isEmpty;

        String target = cond.get("value") != null ? String.valueOf(cond.get("value")).trim() : "";
        if (target.isEmpty()) return true;
        if (isEmpty) return "neq".equals(op) || "notContains".equals(op) || "not_contains".equals(op);

        String rawStr = String.valueOf(raw);
        String rawLower = rawStr.toLowerCase(Locale.ROOT);
        String targetLower = target.toLowerCase(Locale.ROOT);
        String cleanCode = extractDomainCode(rawStr).toLowerCase(Locale.ROOT);

        return switch (op) {
            case "eq" -> rawLower.equals(targetLower) || cleanCode.equals(targetLower);
            case "neq" -> !rawLower.equals(targetLower) && !cleanCode.equals(targetLower);
            case "contains" -> rawLower.contains(targetLower);
            case "notContains", "not_contains" -> !rawLower.contains(targetLower);
            case "startsWith", "starts_with" -> rawLower.startsWith(targetLower);
            case "gt", "gte", "lt", "lte" -> compareValues(rawStr, target, op);
            default -> true;
        };
    }

    private boolean compareValues(String rawStr, String target, String op) {
        try {
            BigDecimal n1 = new BigDecimal(rawStr.replace(",", "").trim());
            BigDecimal n2 = new BigDecimal(target.replace(",", "").trim());
            int cmp = n1.compareTo(n2);
            return switch (op) {
                case "gt" -> cmp > 0;
                case "gte" -> cmp >= 0;
                case "lt" -> cmp < 0;
                case "lte" -> cmp <= 0;
                default -> true;
            };
        } catch (NumberFormatException e) {
            int cmp = rawStr.compareTo(target);
            return switch (op) {
                case "gt" -> cmp > 0;
                case "gte" -> cmp >= 0;
                case "lt" -> cmp < 0;
                case "lte" -> cmp <= 0;
                default -> true;
            };
        }
    }

    private ModelDetailDto.DerivedHierarchyDto findHierarchy(ModelDetailDto model, String hierarchyId) {
        if (model == null || model.getDerivedHierarchies() == null || model.getDerivedHierarchies().isEmpty()) {
            return null;
        }
        if (hierarchyId != null && !hierarchyId.isBlank()) {
            for (ModelDetailDto.DerivedHierarchyDto h : model.getDerivedHierarchies()) {
                if (hierarchyId.equals(h.getId())) return h;
            }
        }
        return model.getDerivedHierarchies().get(0);
    }

    private EntityDetailDto findEntity(ModelDetailDto model, String entityKey) {
        if (model == null || model.getEntities() == null || model.getEntities().isEmpty()) {
            return null;
        }
        if (entityKey != null && !entityKey.isBlank()) {
            for (EntityDetailDto e : model.getEntities()) {
                if (entityKey.equals(e.getEntityKey())) return e;
            }
        }
        return model.getEntities().get(0);
    }

    private Map<String, Object> col(String key, String title, boolean isSystem, boolean isMasked) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("key", key);
        m.put("title", title);
        m.put("isSystem", isSystem);
        m.put("isMasked", isMasked);
        return m;
    }

    public static String extractDomainCode(Object val) {
        if (val == null) return "";
        String str = String.valueOf(val).trim();
        int idx = str.indexOf(" {");
        return idx > -1 ? str.substring(0, idx).trim() : str;
    }

    public static String extractDomainName(Object val) {
        if (val == null) return "";
        String str = String.valueOf(val).trim();
        int s = str.indexOf('{');
        int e = str.lastIndexOf('}');
        return (s >= 0 && e > s) ? str.substring(s + 1, e).trim() : "";
    }

    public List<String> parseJsonStringList(String json) {
        if (json == null || json.isBlank()) return new ArrayList<>();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return new ArrayList<>();
        }
    }

    public List<Map<String, Object>> parseJsonMapList(String json) {
        if (json == null || json.isBlank()) return new ArrayList<>();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return new ArrayList<>();
        }
    }

    public Map<String, Object> parseJsonMap(String json) {
        if (json == null || json.isBlank()) return new LinkedHashMap<>();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }
}
