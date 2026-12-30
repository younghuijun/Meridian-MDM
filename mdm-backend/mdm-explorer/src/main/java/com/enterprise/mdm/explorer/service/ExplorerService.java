package com.enterprise.mdm.explorer.service;

import com.enterprise.mdm.common.api.PageResult;
import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.security.MdmSecurityContext;
import com.enterprise.mdm.common.security.MdmSecurityContextHolder;
import com.enterprise.mdm.common.security.SecurityAuditRecorder;
import com.enterprise.mdm.common.util.CryptoService;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.explorer.dto.MemberQueryRequest;
import com.enterprise.mdm.explorer.dto.MemberSaveRequest;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.entity.MdmDerivedHierarchyLevel;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.dto.AutoFillChangeDto;
import com.enterprise.mdm.rule.dto.RuleEvalResultDto;
import com.enterprise.mdm.rule.service.RuleEngineService;
import com.enterprise.mdm.version.entity.MdmModelVersion;
import com.enterprise.mdm.version.enums.VersionStatus;
import com.enterprise.mdm.version.service.VersionService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class ExplorerService {

    private static final DateTimeFormatter TS_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final VersionService versionService;
    private final RuleEngineService ruleEngineService;
    private final CryptoService cryptoService;
    private final ObjectProvider<SecurityAuditRecorder> auditRecorderProvider;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public PageResult<Map<String, Object>> queryMembers(
            String modelKey,
            String entityKey,
            String versionId,
            String versionFlag,
            String keyword,
            String validationStatus,
            Boolean includeDeleted,
            long page,
            long size) {
        return queryMembers(modelKey, entityKey, versionId, versionFlag, keyword, validationStatus, includeDeleted, false, page, size);
    }

    public PageResult<Map<String, Object>> queryMembers(
            String modelKey,
            String entityKey,
            String versionId,
            String versionFlag,
            String keyword,
            String validationStatus,
            Boolean includeDeleted,
            Boolean onlyDeleted,
            long page,
            long size) {
        MemberQueryRequest req = new MemberQueryRequest();
        req.setVersionId(versionId);
        req.setVersionFlag(versionFlag);
        req.setKeyword(keyword);
        req.setValidationStatus(validationStatus);
        req.setIncludeDeleted(includeDeleted);
        req.setOnlyDeleted(onlyDeleted);
        req.setPage(page);
        req.setSize(size);
        return queryMembers(modelKey, entityKey, req);
    }

    public PageResult<Map<String, Object>> queryMembers(
            String modelKey,
            String entityKey,
            MemberQueryRequest req) {
        String resolvedVersionId = resolveVersion(modelKey, req.getVersionId(), req.getVersionFlag());
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");

        Map<String, MdmAttribute> attrByName = buildAttrByName(entity);
        boolean inMemAdv = needsInMemoryAdvFilter(req, attrByName);
        boolean inMemSort = needsInMemorySort(req.getSortField(), attrByName);
        List<Object> params = new ArrayList<>();
        String whereSql = buildWhereClause(entity, attrByName, resolvedVersionId, req, params, !inMemAdv);
        String orderSql = inMemSort ? "" : buildOrderClause(attrByName, req.getSortField(), req.getSortOrder());

        long safePage = Math.max(1, req.getPage());
        long safeSize = Math.min(500, Math.max(1, req.getSize()));
        long offset = (safePage - 1) * safeSize;

        if (inMemAdv || inMemSort) {
            List<Map<String, Object>> allRows = jdbcTemplate.queryForList(
                    "SELECT * FROM " + table + whereSql + orderSql,
                    params.toArray()
            );
            Map<String, String> colToAttr = buildColToAttrMap(entity);
            List<Map<String, Object>> decrypted = new ArrayList<>(allRows.size());
            for (Map<String, Object> r : allRows) {
                Map<String, Object> mapped = mapRowToFrontend(r, colToAttr);
                decryptRecordInPlace(mapped, entity);
                if (!inMemAdv || matchesAdvConditionsInMemory(mapped, req, attrByName)) {
                    decrypted.add(mapped);
                }
            }
            if (inMemSort) {
                sortRecordsInMemory(decrypted, req.getSortField(), req.getSortOrder(), attrByName);
            }
            long total = decrypted.size();
            int fromIdx = (int) Math.min(offset, total);
            int toIdx = (int) Math.min(offset + safeSize, total);
            List<Map<String, Object>> pageSlice = decrypted.subList(fromIdx, toIdx);
            Map<String, Long> annotationCounts = loadAnnotationCounts(table + "_an", resolvedVersionId, pageSlice);
            List<Map<String, Object>> records = new ArrayList<>(pageSlice.size());
            for (Map<String, Object> mapped : pageSlice) {
                applyMaskingForResponse(mapped, entity);
                String code = String.valueOf(mapped.getOrDefault(MdmConstants.FIELD_CODE, ""));
                mapped.put(MdmConstants.FIELD_ANNOTATION_COUNT, annotationCounts.getOrDefault(code, 0L));
                records.add(mapped);
            }
            return new PageResult<>(records, total, safePage, safeSize);
        }

        Long total = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + table + whereSql, Long.class, params.toArray());

        List<Object> pageParams = new ArrayList<>(params);
        pageParams.add(safeSize);
        pageParams.add(offset);

        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT * FROM " + table + whereSql + orderSql + " LIMIT ? OFFSET ?",
                pageParams.toArray()
        );

        Map<String, String> colToAttr = buildColToAttrMap(entity);
        Map<String, Long> annotationCounts = loadAnnotationCounts(table + "_an", resolvedVersionId, rows);
        List<Map<String, Object>> records = rows.stream()
                .map(r -> {
                    Map<String, Object> mapped = mapRowToFrontend(r, colToAttr);
                    decryptRecordInPlace(mapped, entity);
                    applyMaskingForResponse(mapped, entity);
                    String code = String.valueOf(r.getOrDefault("code", ""));
                    mapped.put(MdmConstants.FIELD_ANNOTATION_COUNT, annotationCounts.getOrDefault(code, 0L));
                    return mapped;
                })
                .toList();
        return new PageResult<>(records, total != null ? total : 0L, safePage, safeSize);
    }

    public List<String> queryMemberMuids(String modelKey, String entityKey, MemberQueryRequest req) {
        String resolvedVersionId = resolveVersion(modelKey, req.getVersionId(), req.getVersionFlag());
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");

        Map<String, MdmAttribute> attrByName = buildAttrByName(entity);
        boolean inMemAdv = needsInMemoryAdvFilter(req, attrByName);
        boolean inMemSort = needsInMemorySort(req.getSortField(), attrByName);
        List<Object> params = new ArrayList<>();
        String whereSql = buildWhereClause(entity, attrByName, resolvedVersionId, req, params, !inMemAdv);
        String orderSql = inMemSort ? "" : buildOrderClause(attrByName, req.getSortField(), req.getSortOrder());
        if (inMemAdv || inMemSort) {
            List<Map<String, Object>> allRows = jdbcTemplate.queryForList(
                    "SELECT * FROM " + table + whereSql + orderSql,
                    params.toArray()
            );
            Map<String, String> colToAttr = buildColToAttrMap(entity);
            List<Map<String, Object>> decrypted = new ArrayList<>(allRows.size());
            for (Map<String, Object> r : allRows) {
                Map<String, Object> mapped = mapRowToFrontend(r, colToAttr);
                decryptRecordInPlace(mapped, entity);
                if (!inMemAdv || matchesAdvConditionsInMemory(mapped, req, attrByName)) {
                    decrypted.add(mapped);
                }
            }
            if (inMemSort) {
                sortRecordsInMemory(decrypted, req.getSortField(), req.getSortOrder(), attrByName);
            }
            return decrypted.stream()
                    .map(m -> String.valueOf(m.getOrDefault(MdmConstants.FIELD_MEMBER_MUID, "")))
                    .toList();
        }
        return jdbcTemplate.queryForList(
                "SELECT muid FROM " + table + whereSql + orderSql,
                String.class,
                params.toArray()
        );
    }

    /**
     * 轻量域外键下拉候选列表（自动解析目标模型 Current 版本，支持跨模型引用）
     */
    public List<Map<String, Object>> listMemberOptions(
            String modelKey,
            String entityKey,
            String versionId,
            String versionFlag,
            String keyword) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, versionFlag);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");

        StringBuilder sql = new StringBuilder(
                "SELECT muid, code, name, validation_status FROM " + table +
                        " WHERE version_id = ? AND is_deleted = FALSE"
        );
        List<Object> params = new ArrayList<>();
        params.add(resolvedVersionId);
        if (keyword != null && !keyword.isBlank()) {
            sql.append(" AND (code ILIKE ? OR name ILIKE ?)");
            String like = "%" + keyword.trim() + "%";
            params.add(like);
            params.add(like);
        }
        sql.append(" ORDER BY code ASC LIMIT 1000");

        List<Map<String, Object>> rows = jdbcTemplate.queryForList(sql.toString(), params.toArray());
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        for (Map<String, Object> r : rows) {
            String code = String.valueOf(r.getOrDefault("code", ""));
            String name = String.valueOf(r.getOrDefault("name", ""));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("muid", r.get("muid"));
            item.put("code", code);
            item.put("name", name);
            item.put("label", code + " {" + name + "}");
            item.put("validationStatus", r.get("validation_status"));
            out.add(item);
        }
        return out;
    }

    /**
     * 导出符合查询条件或勾选 muid 集合的实体成员 CSV（UTF-8 BOM）
     */
    public String exportMembersCsv(String modelKey, String entityKey, MemberQueryRequest req) {
        String resolvedVersionId = resolveVersion(modelKey, req.getVersionId(), req.getVersionFlag());
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");

        Map<String, MdmAttribute> attrByName = buildAttrByName(entity);
        boolean inMemAdv = needsInMemoryAdvFilter(req, attrByName);
        boolean inMemSort = needsInMemorySort(req.getSortField(), attrByName);
        List<Object> params = new ArrayList<>();
        String whereSql = buildWhereClause(entity, attrByName, resolvedVersionId, req, params, !inMemAdv);
        String orderSql = inMemSort ? "" : buildOrderClause(attrByName, req.getSortField(), req.getSortOrder());

        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT * FROM " + table + whereSql + orderSql + " LIMIT 50000",
                params.toArray()
        );
        Map<String, String> colToAttr = buildColToAttrMap(entity);

        List<MdmAttribute> exportAttrs = new ArrayList<>();
        for (MdmAttribute a : entity.getAttributes()) {
            if (!MdmConstants.FIELD_CODE.equals(a.getName()) && !MdmConstants.FIELD_NAME.equals(a.getName())) {
                exportAttrs.add(a);
            }
        }

        StringBuilder sb = new StringBuilder("﻿");
        List<String> headers = new ArrayList<>(List.of("编码(Code)", "名称(Name)", "成员类型", "校验状态", "启停状态"));
        for (MdmAttribute a : exportAttrs) {
            headers.add((a.getLabel() != null && !a.getLabel().isBlank() ? a.getLabel() : a.getName()) + "(" + a.getName() + ")");
        }
        sb.append(String.join(",", headers.stream().map(this::csvEsc).toList())).append("\n");

        List<Map<String, Object>> mappedRows = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            Map<String, Object> mapped = mapRowToFrontend(row, colToAttr);
            decryptRecordInPlace(mapped, entity);
            if (!inMemAdv || matchesAdvConditionsInMemory(mapped, req, attrByName)) {
                mappedRows.add(mapped);
            }
        }
        if (inMemSort) {
            sortRecordsInMemory(mappedRows, req.getSortField(), req.getSortOrder(), attrByName);
        }
        for (Map<String, Object> mapped : mappedRows) {
            applyMaskingForResponse(mapped, entity);
            List<String> cells = new ArrayList<>();
            cells.add(csvEsc(mapped.get(MdmConstants.FIELD_CODE)));
            cells.add(csvEsc(mapped.get(MdmConstants.FIELD_NAME)));
            cells.add(csvEsc(mapped.get(MdmConstants.FIELD_MEMBER_TYPE)));
            cells.add(csvEsc(mapped.get(MdmConstants.FIELD_VALIDATION_STATUS)));
            boolean isAct = !Boolean.FALSE.equals(mapped.get(MdmConstants.FIELD_ACTIVE_STATUS));
            cells.add(csvEsc(isAct ? "已启用" : "已停用"));
            for (MdmAttribute a : exportAttrs) {
                cells.add(csvEsc(mapped.get(a.getName())));
            }
            sb.append(String.join(",", cells)).append("\n");
        }
        return sb.toString();
    }

    @Transactional
    public Map<String, Object> saveMember(String modelKey, String entityKey, String versionId, MemberSaveRequest req) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        versionService.assertVersionWritable(resolvedVersionId);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");

        Map<String, Object> payload = new LinkedHashMap<>();
        if (req.getAttributes() != null) {
            payload.putAll(req.getAttributes());
        }
        if (req.getCode() != null) payload.put(MdmConstants.FIELD_CODE, req.getCode());
        if (req.getName() != null) payload.put(MdmConstants.FIELD_NAME, req.getName());
        if (req.getMuid() != null) payload.put(MdmConstants.FIELD_MEMBER_MUID, req.getMuid());
        if (req.getActiveStatus() != null) payload.put(MdmConstants.FIELD_ACTIVE_STATUS, req.getActiveStatus());

        String code = String.valueOf(payload.getOrDefault(MdmConstants.FIELD_CODE, "")).trim();
        String name = String.valueOf(payload.getOrDefault(MdmConstants.FIELD_NAME, "")).trim();
        if (code.isEmpty() || name.isEmpty()) {
            throw new MdmException(400, "成员编码(Code)与名称(Name)不能为空");
        }

        boolean isCreateMode = "CREATE".equalsIgnoreCase(req.getMode());

        // 查找现有记录（按 muid 或 code）
        Map<String, Object> existingDb = findMemberRow(table, resolvedVersionId, req.getMuid(), code);
        if (isCreateMode && existingDb != null) {
            throw new MdmException(400, "成员编码 [" + code + "] 已存在，不可重复新增");
        }

        Map<String, String> colToAttr = buildColToAttrMap(entity);
        Map<String, Object> beforeMap = existingDb != null ? mapRowToFrontend(existingDb, colToAttr) : null;
        if (beforeMap != null) {
            decryptRecordInPlace(beforeMap, entity);
            // 防回写覆盖保护 (Masked Write-Back Guard)：防止脱敏掩码串覆盖真实明文/密文
            applyMaskedWriteBackGuard(payload, beforeMap, entity);
            Map<String, Object> merged = new LinkedHashMap<>(beforeMap);
            merged.putAll(payload);
            payload = merged;
        }

        // 执行 LiteFlow + Aviator 动态规则校验与自动清洗补齐
        List<Map<String, Object>> peers = ruleEngineService.loadActiveMembers(entity, resolvedVersionId);
        RuleEvalResultDto eval = ruleEngineService.evaluateRecord(modelKey, entityKey, resolvedVersionId, payload, peers);

        if (eval.getBlockCount() > 0) {
            return Map.of(
                    "saved", false,
                    "validationStatus", eval.getValidationStatus(),
                    "issues", eval.getIssues(),
                    "autoFillChanges", eval.getAutoFillChanges()
            );
        }

        Map<String, Object> finalData = new LinkedHashMap<>(eval.getRecord());
        String finalCode = String.valueOf(finalData.get(MdmConstants.FIELD_CODE)).trim();
        String finalName = String.valueOf(finalData.get(MdmConstants.FIELD_NAME)).trim();
        if (existingDb == null && !finalCode.equals(code)) {
            Map<String, Object> byFinalCode = findMemberRow(table, resolvedVersionId, null, finalCode);
            if (byFinalCode != null) {
                if (isCreateMode) {
                    throw new MdmException(400, "自动补齐后的成员编码 [" + finalCode + "] 已存在，不可重复新增");
                }
                existingDb = byFinalCode;
                beforeMap = mapRowToFrontend(existingDb, colToAttr);
                Map<String, Object> merged = new LinkedHashMap<>(beforeMap);
                merged.putAll(finalData);
                finalData = merged;
            }
        }
        String operator = (req.getOperator() != null && !req.getOperator().isBlank()) ? req.getOperator() : "admin";
        String inputStatus = req.getInputStatus() != null ? req.getInputStatus() : MdmConstants.INPUT_PUBLISHED;
        boolean activeStatus = !Boolean.FALSE.equals(finalData.get(MdmConstants.FIELD_ACTIVE_STATUS));
        String issuesJson = writeJson(eval.getIssues());

        if (existingDb == null) {
            String muid = UUID.randomUUID().toString();
            long revId = System.currentTimeMillis() % 1000000L;

            List<String> cols = new ArrayList<>(List.of(
                    "muid", "version_id", "code", "name", "member_type",
                    "validation_status", "input_status", "revision_id",
                    "validation_issues", "active_status", "is_deleted", "created_by", "updated_by"
            ));
            List<String> placeholders = new ArrayList<>(List.of(
                    "?", "?", "?", "?", "?", "?", "?", "?", "?::jsonb", "?", "FALSE", "?", "?"
            ));
            List<Object> values = new ArrayList<>(List.of(
                    muid, resolvedVersionId, finalCode, finalName,
                    req.getMemberType() != null ? req.getMemberType() : "Leaf",
                    eval.getValidationStatus(), inputStatus, revId,
                    issuesJson, activeStatus, operator, operator
            ));

            for (MdmAttribute attr : entity.getAttributes()) {
                String col = ddlService.resolveColumnName(attr);
                if (ddlService.isSystemReservedColumn(col)) continue;
                if (finalData.containsKey(attr.getName())) {
                    Object rawVal = finalData.get(attr.getName());
                    if (Boolean.TRUE.equals(attr.getEncrypted())) {
                        String plainStr = rawVal == null ? null : String.valueOf(rawVal);
                        cols.add(col);
                        placeholders.add("?");
                        values.add(plainStr == null || plainStr.isBlank() ? null : cryptoService.encrypt(plainStr));
                        cols.add(ddlService.resolveBlindIndexColumnName(attr));
                        placeholders.add("?");
                        values.add(plainStr == null || plainStr.isBlank() ? null : cryptoService.blindIndex(plainStr));
                    } else {
                        cols.add(col);
                        placeholders.add("?");
                        values.add(convertPgValue(rawVal, attr));
                    }
                }
            }

            String sql = "INSERT INTO " + table + " (" + String.join(", ", cols) + ") VALUES (" + String.join(", ", placeholders) + ")";
            jdbcTemplate.update(sql, values.toArray());

            if (Boolean.TRUE.equals(entity.getAuditLog())) {
                recordTransaction(table + "_tr", resolvedVersionId, finalCode, finalName, "CREATE", operator, revId,
                        List.of(Map.of("field", "Code", "label", "成员编码", "oldValue", "", "newValue", finalCode)),
                        null);
            }
            refreshVersionRecordCount(modelKey, resolvedVersionId);
            versionService.markVersionAwaitingRevalidation(resolvedVersionId);

            Map<String, Object> savedRow = mapRowToFrontend(findMemberRow(table, resolvedVersionId, muid, finalCode), colToAttr);
            decryptRecordInPlace(savedRow, entity);
            applyMaskingForResponse(savedRow, entity);
            savedRow.put(MdmConstants.FIELD_ANNOTATION_COUNT, 0L);
            return Map.of(
                    "saved", true,
                    "record", savedRow,
                    "validationStatus", eval.getValidationStatus(),
                    "issues", eval.getIssues(),
                    "autoFillChanges", eval.getAutoFillChanges()
            );
        } else {
            String muid = String.valueOf(existingDb.get("muid"));
            long nextRev = ((Number) existingDb.getOrDefault("revision_id", 1L)).longValue() + 1;
            String memberType = req.getMemberType() != null
                    ? req.getMemberType()
                    : String.valueOf(existingDb.getOrDefault("member_type", "Leaf"));

            List<String> setClauses = new ArrayList<>(List.of(
                    "code = ?", "name = ?", "member_type = ?", "validation_status = ?", "input_status = ?",
                    "active_status = ?", "revision_id = ?", "validation_issues = ?::jsonb", "updated_by = ?", "updated_at = CURRENT_TIMESTAMP"
            ));
            List<Object> values = new ArrayList<>(List.of(
                    finalCode, finalName, memberType, eval.getValidationStatus(), inputStatus, activeStatus, nextRev, issuesJson, operator
            ));

            for (MdmAttribute attr : entity.getAttributes()) {
                String col = ddlService.resolveColumnName(attr);
                if (ddlService.isSystemReservedColumn(col)) continue;
                if (finalData.containsKey(attr.getName())) {
                    Object rawVal = finalData.get(attr.getName());
                    if (Boolean.TRUE.equals(attr.getEncrypted())) {
                        String plainStr = rawVal == null ? null : String.valueOf(rawVal);
                        setClauses.add(col + " = ?");
                        values.add(plainStr == null || plainStr.isBlank() ? null : cryptoService.encrypt(plainStr));
                        setClauses.add(ddlService.resolveBlindIndexColumnName(attr) + " = ?");
                        values.add(plainStr == null || plainStr.isBlank() ? null : cryptoService.blindIndex(plainStr));
                    } else {
                        setClauses.add(col + " = ?");
                        values.add(convertPgValue(rawVal, attr));
                    }
                }
            }
            values.add(resolvedVersionId);
            values.add(muid);

            jdbcTemplate.update(
                    "UPDATE " + table + " SET " + String.join(", ", setClauses) + " WHERE version_id = ? AND muid = ?",
                    values.toArray()
            );

            if (Boolean.TRUE.equals(entity.getAuditLog()) && beforeMap != null) {
                var diffs = computeDiffs(entity, beforeMap, finalData);
                if (!diffs.isEmpty()) {
                    recordTransaction(table + "_tr", resolvedVersionId, finalCode, finalName, "UPDATE", operator, nextRev,
                            encryptDiffsForStorage(entity, diffs), encryptSnapshotForStorage(entity, beforeMap));
                }
            }
            versionService.markVersionAwaitingRevalidation(resolvedVersionId);

            Map<String, Object> dbAfter = findMemberRow(table, resolvedVersionId, muid, finalCode);
            Map<String, Object> savedRow = mapRowToFrontend(dbAfter, colToAttr);
            decryptRecordInPlace(savedRow, entity);
            applyMaskingForResponse(savedRow, entity);
            Map<String, Long> annCnt = loadAnnotationCounts(table + "_an", resolvedVersionId, List.of(dbAfter));
            savedRow.put(MdmConstants.FIELD_ANNOTATION_COUNT, annCnt.getOrDefault(finalCode, 0L));
            return Map.of(
                    "saved", true,
                    "record", savedRow,
                    "validationStatus", eval.getValidationStatus(),
                    "issues", eval.getIssues(),
                    "autoFillChanges", eval.getAutoFillChanges()
            );
        }
    }

    /**
     * 单条成员实时重算规则校验（用于成员抽屉“立即重算校验”按钮）
     */
    @Transactional
    public Map<String, Object> revalidateSingleMember(
            String modelKey,
            String entityKey,
            String versionId,
            String muid,
            String operator) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        MdmModelVersion ver = versionService.requireVersion(resolvedVersionId);
        if (VersionStatus.Committed.name().equals(ver.getStatus())) {
            throw new MdmException(409, "版本 [" + ver.getName() + "] 已永久冻结(Committed)，不可重新校验改写状态");
        }
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        Map<String, Object> dbRow = findMemberRow(table, resolvedVersionId, muid, null);
        if (dbRow == null) {
            throw new MdmException(404, "未找到指定成员: " + muid);
        }

        Map<String, String> colToAttr = buildColToAttrMap(entity);
        Map<String, MdmAttribute> attrByName = buildAttrByName(entity);
        Map<String, Object> record = mapRowToFrontend(dbRow, colToAttr);
        decryptRecordInPlace(record, entity);
        var peers = ruleEngineService.loadActiveMembers(entity, resolvedVersionId);

        RuleEvalResultDto eval = ruleEngineService.evaluateRecord(modelKey, entityKey, resolvedVersionId, record, peers);
        List<String> setClauses = new ArrayList<>();
        List<Object> params = new ArrayList<>();
        setClauses.add("validation_status = ?");
        params.add(eval.getValidationStatus());
        setClauses.add("validation_issues = ?::jsonb");
        params.add(writeJson(eval.getIssues()));
        setClauses.add("updated_by = ?");
        params.add((operator != null && !operator.isBlank()) ? operator : "admin");
        setClauses.add("updated_at = CURRENT_TIMESTAMP");

        // Open 状态下允许将模式 D 自动清洗值同步写回物理表
        if (VersionStatus.Open.name().equals(ver.getStatus())
                && eval.getAutoFillChanges() != null && !eval.getAutoFillChanges().isEmpty()) {
            Set<String> updatedCols = new HashSet<>();
            for (AutoFillChangeDto chg : eval.getAutoFillChanges()) {
                String f = chg.getField();
                Object nv = eval.getRecord().get(f);
                if (MdmConstants.FIELD_CODE.equals(f) && updatedCols.add("code")) {
                    setClauses.add("code = ?");
                    params.add(nv == null ? "" : String.valueOf(nv));
                } else if (MdmConstants.FIELD_NAME.equals(f) && updatedCols.add("name")) {
                    setClauses.add("name = ?");
                    params.add(nv == null ? "" : String.valueOf(nv));
                } else {
                    MdmAttribute attr = attrByName.get(f);
                    if (attr != null) {
                        String col = ddlService.resolveColumnName(attr);
                        if (!ddlService.isSystemReservedColumn(col) && updatedCols.add(col)) {
                            if (Boolean.TRUE.equals(attr.getEncrypted())) {
                                String plainStr = nv == null ? null : String.valueOf(nv);
                                setClauses.add(col + " = ?");
                                params.add(plainStr == null || plainStr.isBlank() ? null : cryptoService.encrypt(plainStr));
                                setClauses.add(ddlService.resolveBlindIndexColumnName(attr) + " = ?");
                                params.add(plainStr == null || plainStr.isBlank() ? null : cryptoService.blindIndex(plainStr));
                            } else {
                                setClauses.add(col + " = ?");
                                params.add(convertPgValue(nv, attr));
                            }
                        }
                    }
                }
            }
        }

        params.add(resolvedVersionId);
        params.add(muid);
        jdbcTemplate.update(
                "UPDATE " + table + " SET " + String.join(", ", setClauses) + " WHERE version_id = ? AND muid = ?",
                params.toArray()
        );

        Map<String, Object> updatedDb = findMemberRow(table, resolvedVersionId, muid, null);
        Map<String, Object> updatedRow = mapRowToFrontend(updatedDb, colToAttr);
        decryptRecordInPlace(updatedRow, entity);
        applyMaskingForResponse(updatedRow, entity);
        Map<String, Long> annCnt = loadAnnotationCounts(table + "_an", resolvedVersionId, List.of(updatedDb));
        updatedRow.put(MdmConstants.FIELD_ANNOTATION_COUNT, annCnt.getOrDefault(String.valueOf(updatedDb.get("code")), 0L));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("record", updatedRow);
        out.put("validationStatus", eval.getValidationStatus());
        out.put("issues", eval.getIssues());
        out.put("autoFillChanges", eval.getAutoFillChanges());
        return out;
    }

    @Transactional
    public void setMemberDeleted(String modelKey, String entityKey, String versionId, String muid, boolean deleted, String operator) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        versionService.assertVersionWritable(resolvedVersionId);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        Map<String, Object> row = findMemberRow(table, resolvedVersionId, muid, null);
        if (row == null) {
            throw new MdmException(404, "未找到指定成员: " + muid);
        }
        String op = (operator != null && !operator.isBlank()) ? operator : "admin";
        long nextRev = ((Number) row.getOrDefault("revision_id", 1L)).longValue() + 1;
        jdbcTemplate.update(
                "UPDATE " + table + " SET is_deleted = ?, revision_id = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE version_id = ? AND muid = ?",
                deleted, nextRev, op, resolvedVersionId, muid
        );
        if (Boolean.TRUE.equals(entity.getAuditLog())) {
            String code = String.valueOf(row.get("code"));
            String name = String.valueOf(row.get("name"));
            recordTransaction(table + "_tr", resolvedVersionId, code, name,
                    deleted ? "SOFT_DELETE" : "RESTORE", op, nextRev,
                    List.of(Map.of("field", "isDeleted", "label", "删除状态",
                            "oldValue", String.valueOf(!deleted), "newValue", String.valueOf(deleted))),
                    null);
        }
        refreshVersionRecordCount(modelKey, resolvedVersionId);
        versionService.markVersionAwaitingRevalidation(resolvedVersionId);
    }

    @Transactional
    public Map<String, Object> batchSetMemberDeleted(
            String modelKey,
            String entityKey,
            String versionId,
            List<String> muids,
            boolean deleted,
            String operator) {
        if (muids == null || muids.isEmpty()) {
            throw new MdmException(400, "请选择至少一条成员记录");
        }
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        versionService.assertVersionWritable(resolvedVersionId);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        String op = (operator != null && !operator.isBlank()) ? operator : "admin";

        int updated = 0;
        for (String muid : muids) {
            if (muid == null || muid.isBlank()) continue;
            Map<String, Object> row = findMemberRow(table, resolvedVersionId, muid, null);
            if (row == null) continue;
            long nextRev = ((Number) row.getOrDefault("revision_id", 1L)).longValue() + 1;
            jdbcTemplate.update(
                    "UPDATE " + table + " SET is_deleted = ?, revision_id = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE version_id = ? AND muid = ?",
                    deleted, nextRev, op, resolvedVersionId, muid
            );
            if (Boolean.TRUE.equals(entity.getAuditLog())) {
                recordTransaction(table + "_tr", resolvedVersionId,
                        String.valueOf(row.get("code")), String.valueOf(row.get("name")),
                        deleted ? "SOFT_DELETE" : "RESTORE", op, nextRev,
                        List.of(Map.of("field", "isDeleted", "label", "删除状态",
                                "oldValue", String.valueOf(!deleted), "newValue", String.valueOf(deleted))),
                        null);
            }
            updated++;
        }
        refreshVersionRecordCount(modelKey, resolvedVersionId);
        versionService.markVersionAwaitingRevalidation(resolvedVersionId);
        return Map.of("updatedCount", updated, "deleted", deleted);
    }

    @Transactional
    public void setMemberActiveStatus(String modelKey, String entityKey, String versionId, String muid, boolean active, String operator) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        versionService.assertVersionWritable(resolvedVersionId);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        Map<String, Object> row = findMemberRow(table, resolvedVersionId, muid, null);
        if (row == null) {
            throw new MdmException(404, "未找到指定成员: " + muid);
        }
        boolean oldActive = !Boolean.FALSE.equals(row.get("active_status"));
        if (oldActive == active) return;
        String op = (operator != null && !operator.isBlank()) ? operator : "admin";
        long nextRev = ((Number) row.getOrDefault("revision_id", 1L)).longValue() + 1;
        jdbcTemplate.update(
                "UPDATE " + table + " SET active_status = ?, revision_id = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE version_id = ? AND muid = ?",
                active, nextRev, op, resolvedVersionId, muid
        );
        if (Boolean.TRUE.equals(entity.getAuditLog())) {
            recordTransaction(table + "_tr", resolvedVersionId,
                    String.valueOf(row.get("code")), String.valueOf(row.get("name")),
                    "UPDATE", op, nextRev,
                    List.of(Map.of("field", MdmConstants.FIELD_ACTIVE_STATUS, "label", "启停状态",
                            "oldValue", oldActive ? "已启用" : "已停用",
                            "newValue", active ? "已启用" : "已停用")),
                    null);
        }
        versionService.markVersionAwaitingRevalidation(resolvedVersionId);
    }

    @Transactional
    public Map<String, Object> batchSetMemberActiveStatus(
            String modelKey,
            String entityKey,
            String versionId,
            List<String> muids,
            boolean active,
            String operator) {
        if (muids == null || muids.isEmpty()) {
            throw new MdmException(400, "请选择至少一条成员记录");
        }
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        versionService.assertVersionWritable(resolvedVersionId);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        String op = (operator != null && !operator.isBlank()) ? operator : "admin";
        int updated = 0;
        for (String muid : muids) {
            if (muid == null || muid.isBlank()) continue;
            Map<String, Object> row = findMemberRow(table, resolvedVersionId, muid, null);
            if (row == null) continue;
            boolean oldActive = !Boolean.FALSE.equals(row.get("active_status"));
            if (oldActive == active) continue;
            long nextRev = ((Number) row.getOrDefault("revision_id", 1L)).longValue() + 1;
            jdbcTemplate.update(
                    "UPDATE " + table + " SET active_status = ?, revision_id = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE version_id = ? AND muid = ?",
                    active, nextRev, op, resolvedVersionId, muid
            );
            if (Boolean.TRUE.equals(entity.getAuditLog())) {
                recordTransaction(table + "_tr", resolvedVersionId,
                        String.valueOf(row.get("code")), String.valueOf(row.get("name")),
                        "UPDATE", op, nextRev,
                        List.of(Map.of("field", MdmConstants.FIELD_ACTIVE_STATUS, "label", "启停状态",
                                "oldValue", oldActive ? "已启用" : "已停用",
                                "newValue", active ? "已启用" : "已停用")),
                        null);
            }
            updated++;
        }
        versionService.markVersionAwaitingRevalidation(resolvedVersionId);
        return Map.of("updatedCount", updated, "active", active);
    }

    public List<Map<String, Object>> listAnnotations(String modelKey, String entityKey, String versionId, String memberCode) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String anTable = IdentifierValidator.requireSafeIdentifier(entity.getTableName() + "_an", "批注表");
        return jdbcTemplate.queryForList(
                "SELECT id, member_code AS \"memberCode\", author, role, content, timestamp, tag FROM " + anTable +
                        " WHERE version_id = ? AND member_code = ? ORDER BY timestamp DESC",
                resolvedVersionId, memberCode
        );
    }

    @Transactional
    public Map<String, Object> addAnnotation(String modelKey, String entityKey, String versionId, Map<String, String> body) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String anTable = IdentifierValidator.requireSafeIdentifier(entity.getTableName() + "_an", "批注表");
        String id = "ann-" + UUID.randomUUID().toString().substring(0, 8);
        String memberCode = body.get("memberCode");
        String author = body.getOrDefault("author", "admin");
        String role = body.getOrDefault("role", "数据管理员");
        String content = body.get("content");
        if (content == null || content.isBlank()) {
            throw new MdmException(400, "批注内容不能为空");
        }
        String tag = body.getOrDefault("tag", "业务备注");
        String ts = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));

        jdbcTemplate.update(
                "INSERT INTO " + anTable + " (id, version_id, member_code, author, role, content, timestamp, tag) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                id, resolvedVersionId, memberCode, author, role, content, ts, tag
        );
        return Map.of("id", id, "memberCode", memberCode, "author", author, "role", role, "content", content, "timestamp", ts, "tag", tag);
    }

    public List<Map<String, Object>> listTransactions(String modelKey, String entityKey, String versionId, String memberCode) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String trTable = IdentifierValidator.requireSafeIdentifier(entity.getTableName() + "_tr", "事务表");
        String sql = "SELECT id, member_code AS \"memberCode\", member_name AS \"memberName\", action, operator, timestamp, " +
                "revision_id AS \"revisionId\", diffs::text AS diffs, (snapshot_before IS NOT NULL) AS \"canRollback\" FROM " + trTable +
                " WHERE version_id = ?" + (memberCode != null && !memberCode.isBlank() ? " AND member_code = ?" : "") +
                " ORDER BY timestamp DESC LIMIT 200";
        List<Map<String, Object>> rows = (memberCode != null && !memberCode.isBlank())
                ? jdbcTemplate.queryForList(sql, resolvedVersionId, memberCode)
                : jdbcTemplate.queryForList(sql, resolvedVersionId);
        Map<String, MdmAttribute> attrByName = buildAttrByName(entity);
        MdmSecurityContext secCtx = MdmSecurityContextHolder.get();
        for (Map<String, Object> r : rows) {
            Object d = r.get("diffs");
            if (d instanceof String s) {
                try {
                    List<?> parsed = objectMapper.readValue(s, List.class);
                    List<Object> maskedDiffs = new ArrayList<>();
                    for (Object item : parsed) {
                        if (item instanceof Map<?, ?> rawMap) {
                            Map<String, Object> dm = new LinkedHashMap<>();
                            for (Map.Entry<?, ?> e : rawMap.entrySet()) {
                                dm.put(String.valueOf(e.getKey()), e.getValue());
                            }
                            String field = dm.get("field") != null ? String.valueOf(dm.get("field")) : null;
                            MdmAttribute attr = field != null ? attrByName.get(field) : null;
                            if (attr != null) {
                                String oldV = dm.get("oldValue") != null ? String.valueOf(dm.get("oldValue")) : "";
                                String newV = dm.get("newValue") != null ? String.valueOf(dm.get("newValue")) : "";
                                if (Boolean.TRUE.equals(attr.getEncrypted())) {
                                    oldV = cryptoService.decrypt(oldV);
                                    newV = cryptoService.decrypt(newV);
                                }
                                if (secCtx.shouldMask(entityKey, attr.getName(), attr.getSecurityLevel())) {
                                    String rule = MaskingUtil.resolveEffectiveMaskRule(attr.getMaskRule(), attr.getDataType(), attr.getName());
                                    oldV = oldV.isEmpty() ? "" : String.valueOf(MaskingUtil.maskValue(oldV, rule));
                                    newV = newV.isEmpty() ? "" : String.valueOf(MaskingUtil.maskValue(newV, rule));
                                }
                                dm.put("oldValue", oldV);
                                dm.put("newValue", newV);
                            }
                            maskedDiffs.add(dm);
                        }
                    }
                    r.put("diffs", maskedDiffs);
                } catch (Exception ignored) {}
            }
        }
        return rows;
    }

    /**
     * 单条成员事务一键撤销回滚（基于 _tr.snapshot_before 恢复变更前快照并记入 ROLLBACK 审计日志）
     */
    @Transactional
    public Map<String, Object> rollbackTransaction(
            String modelKey,
            String entityKey,
            String versionId,
            String txId,
            String operator) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        versionService.assertVersionWritable(resolvedVersionId);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        String trTable = IdentifierValidator.requireSafeIdentifier(table + "_tr", "事务表");

        List<Map<String, Object>> txList = jdbcTemplate.queryForList(
                "SELECT id, member_code, member_name, action, snapshot_before::text AS snapshot_before FROM " + trTable +
                        " WHERE id = ? AND version_id = ?",
                txId, resolvedVersionId
        );
        if (txList.isEmpty()) {
            throw new MdmException(404, "事务记录不存在: " + txId);
        }
        Map<String, Object> tx = txList.get(0);
        Object snapRaw = tx.get("snapshot_before");
        if (snapRaw == null || String.valueOf(snapRaw).isBlank()) {
            throw new MdmException(400, "该事务 (" + tx.get("action") + ") 不包含变更前快照，不支持回滚");
        }

        Map<String, Object> snapshot;
        try {
            snapshot = objectMapper.readValue(String.valueOf(snapRaw), new TypeReference<>() {});
        } catch (Exception e) {
            throw new MdmException(500, "解析事务快照失败: " + e.getMessage());
        }

        String muid = snapshot.get(MdmConstants.FIELD_MEMBER_MUID) != null
                ? String.valueOf(snapshot.get(MdmConstants.FIELD_MEMBER_MUID)) : null;
        String snapCode = String.valueOf(snapshot.getOrDefault(MdmConstants.FIELD_CODE, tx.get("member_code")));
        Map<String, Object> currentDb = findMemberRow(table, resolvedVersionId, muid, snapCode);
        if (currentDb == null) {
            throw new MdmException(404, "目标成员已不存在，无法回滚: " + snapCode);
        }

        Map<String, String> colToAttr = buildColToAttrMap(entity);
        Map<String, Object> currentFrontend = mapRowToFrontend(currentDb, colToAttr);
        decryptRecordInPlace(currentFrontend, entity);
        decryptRecordInPlace(snapshot, entity);

        String op = (operator != null && !operator.isBlank()) ? operator : "admin";
        long nextRev = ((Number) currentDb.getOrDefault("revision_id", 1L)).longValue() + 1;
        String restoredCode = String.valueOf(snapshot.getOrDefault(MdmConstants.FIELD_CODE, currentDb.get("code")));
        String restoredName = String.valueOf(snapshot.getOrDefault(MdmConstants.FIELD_NAME, currentDb.get("name")));
        String restoredType = String.valueOf(snapshot.getOrDefault(MdmConstants.FIELD_MEMBER_TYPE, currentDb.get("member_type")));
        String restoredInput = String.valueOf(snapshot.getOrDefault(MdmConstants.FIELD_INPUT_STATUS, currentDb.get("input_status")));

        var peers = ruleEngineService.loadActiveMembers(entity, resolvedVersionId);
        RuleEvalResultDto eval = ruleEngineService.evaluateRecord(modelKey, entityKey, resolvedVersionId, snapshot, peers);

        List<String> setClauses = new ArrayList<>(List.of(
                "code = ?", "name = ?", "member_type = ?", "input_status = ?",
                "validation_status = ?", "validation_issues = ?::jsonb",
                "revision_id = ?", "updated_by = ?", "updated_at = CURRENT_TIMESTAMP"
        ));
        List<Object> params = new ArrayList<>(List.of(
                restoredCode, restoredName, restoredType, restoredInput,
                eval.getValidationStatus(), writeJson(eval.getIssues()), nextRev, op
        ));

        for (MdmAttribute attr : entity.getAttributes()) {
            String col = ddlService.resolveColumnName(attr);
            if (ddlService.isSystemReservedColumn(col)) continue;
            if (snapshot.containsKey(attr.getName())) {
                Object snapVal = snapshot.get(attr.getName());
                if (Boolean.TRUE.equals(attr.getEncrypted())) {
                    String plainStr = snapVal == null ? null : cryptoService.decrypt(String.valueOf(snapVal));
                    setClauses.add(col + " = ?");
                    params.add(plainStr == null || plainStr.isBlank() ? null : cryptoService.encrypt(plainStr));
                    setClauses.add(ddlService.resolveBlindIndexColumnName(attr) + " = ?");
                    params.add(plainStr == null || plainStr.isBlank() ? null : cryptoService.blindIndex(plainStr));
                } else {
                    setClauses.add(col + " = ?");
                    params.add(convertPgValue(snapVal, attr));
                }
            }
        }
        String targetMuid = String.valueOf(currentDb.get("muid"));
        params.add(resolvedVersionId);
        params.add(targetMuid);

        jdbcTemplate.update(
                "UPDATE " + table + " SET " + String.join(", ", setClauses) + " WHERE version_id = ? AND muid = ?",
                params.toArray()
        );

        var diffs = computeDiffs(entity, currentFrontend, snapshot);
        recordTransaction(trTable, resolvedVersionId, restoredCode, restoredName, "ROLLBACK", op, nextRev,
                encryptDiffsForStorage(entity, diffs), encryptSnapshotForStorage(entity, currentFrontend));
        versionService.markVersionAwaitingRevalidation(resolvedVersionId);

        Map<String, Object> restoredRow = mapRowToFrontend(findMemberRow(table, resolvedVersionId, targetMuid, restoredCode), colToAttr);
        decryptRecordInPlace(restoredRow, entity);
        applyMaskingForResponse(restoredRow, entity);
        return Map.of(
                "rolledBack", true,
                "sourceTxId", txId,
                "record", restoredRow,
                "validationStatus", eval.getValidationStatus(),
                "diffs", maskDiffsForResponse(entity, diffs)
        );
    }

    public List<Map<String, Object>> buildDerivedHierarchyTree(String modelKey, String hierarchyId, String versionId) {
        return buildDerivedHierarchyTree(modelKey, hierarchyId, versionId, null);
    }

    /**
     * 构建模型派生层级树（支持任意多级的外键派生链、leafCodes 聚合、displayName、isLeaf 与未分类兜底组）
     */
    public List<Map<String, Object>> buildDerivedHierarchyTree(
            String modelKey,
            String hierarchyId,
            String versionId,
            Integer limit) {
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        ModelDetailDto model = modelingService.getModelDetail(modelKey);
        ModelDetailDto.DerivedHierarchyDto hierarchy = model.getDerivedHierarchies().stream()
                .filter(h -> hierarchyId.equals(h.getId()) || hierarchyId.equals(h.getCode()))
                .findFirst()
                .orElseThrow(() -> new MdmException(404, "派生层级不存在: " + hierarchyId));

        List<MdmDerivedHierarchyLevel> levels = hierarchy.getLevels();
        if (levels == null || levels.isEmpty()) {
            return List.of();
        }

        // 加载每一层的活跃成员
        Map<String, List<Map<String, Object>>> entityRecords = new HashMap<>();
        for (MdmDerivedHierarchyLevel lvl : levels) {
            EntityDetailDto ent = modelingService.getEntityDetail(modelKey, lvl.getEntityKey());
            entityRecords.put(lvl.getEntityKey(), ruleEngineService.loadActiveMembers(ent, resolvedVersionId));
        }

        Set<String> matchedLeafCodes = new HashSet<>();
        List<Map<String, Object>> tree = buildTreeRecursive(levels, 0, null, entityRecords, matchedLeafCodes, limit);

        // 若启用空引用兜底分组（anchorNullRecursions），将未匹配到任何父节点的末级叶成员归入“未分类”虚拟节点
        if (Boolean.TRUE.equals(hierarchy.getAnchorNullRecursions()) && levels.size() >= 2) {
            MdmDerivedHierarchyLevel leafLevel = levels.get(levels.size() - 1);
            List<Map<String, Object>> leafRows = entityRecords.getOrDefault(leafLevel.getEntityKey(), List.of());
            List<Map<String, Object>> orphanNodes = new ArrayList<>();
            List<String> orphanCodes = new ArrayList<>();
            for (Map<String, Object> row : leafRows) {
                String code = String.valueOf(row.get(MdmConstants.FIELD_CODE));
                if (!matchedLeafCodes.contains(code)) {
                    orphanCodes.add(code);
                    if (limit == null || limit <= 0 || orphanNodes.size() < limit) {
                        String name = String.valueOf(row.get(MdmConstants.FIELD_NAME));
                        Map<String, Object> leaf = new LinkedHashMap<>();
                        leaf.put("key", leafLevel.getEntityKey() + ":" + code);
                        leaf.put("code", code);
                        leaf.put("name", name);
                        leaf.put("displayName", code + " {" + name + "}");
                        leaf.put("title", code + " - " + name);
                        leaf.put("entityKey", leafLevel.getEntityKey());
                        leaf.put("level", leafLevel.getLevelNo());
                        leaf.put("muid", row.get(MdmConstants.FIELD_MEMBER_MUID));
                        leaf.put("isLeaf", true);
                        leaf.put("leafCodes", List.of(code));
                        orphanNodes.add(leaf);
                    }
                }
            }
            if (!orphanCodes.isEmpty()) {
                Map<String, Object> uncat = new LinkedHashMap<>();
                uncat.put("key", "__UNCLASSIFIED__");
                uncat.put("code", "__UNCLASSIFIED__");
                uncat.put("name", "未分类成员");
                uncat.put("displayName", "未分类 (" + orphanCodes.size() + ")");
                uncat.put("title", "未分类 (" + orphanCodes.size() + ")");
                uncat.put("entityKey", levels.get(0).getEntityKey());
                uncat.put("level", 1);
                uncat.put("isLeaf", false);
                uncat.put("leafCodes", orphanCodes);
                uncat.put("children", orphanNodes);
                tree.add(uncat);
            }
        }
        return tree;
    }

    private List<Map<String, Object>> buildTreeRecursive(
            List<MdmDerivedHierarchyLevel> levels,
            int levelIdx,
            String parentCode,
            Map<String, List<Map<String, Object>>> entityRecords,
            Set<String> matchedLeafCodes,
            Integer limit) {
        if (levelIdx >= levels.size()) return List.of();
        MdmDerivedHierarchyLevel cur = levels.get(levelIdx);
        boolean isLastLevel = (levelIdx == levels.size() - 1);
        List<Map<String, Object>> rows = entityRecords.getOrDefault(cur.getEntityKey(), List.of());

        List<Map<String, Object>> nodes = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            if (levelIdx > 0 && cur.getForeignKeyAttr() != null) {
                String fkClean = MaskingUtil.extractCleanValue(row.get(cur.getForeignKeyAttr()));
                if (!Objects.equals(fkClean, parentCode)) {
                    continue;
                }
            }
            String code = String.valueOf(row.get(MdmConstants.FIELD_CODE));
            String name = String.valueOf(row.get(MdmConstants.FIELD_NAME));
            if (isLastLevel) {
                matchedLeafCodes.add(code);
            }
            if (isLastLevel && limit != null && limit > 0 && nodes.size() >= limit) {
                continue;
            }

            Map<String, Object> node = new LinkedHashMap<>();
            node.put("key", cur.getEntityKey() + ":" + code);
            node.put("code", code);
            node.put("name", name);
            node.put("displayName", code + " {" + name + "}");
            node.put("title", code + " - " + name);
            node.put("entityKey", cur.getEntityKey());
            node.put("level", cur.getLevelNo());
            node.put("muid", row.get(MdmConstants.FIELD_MEMBER_MUID));
            node.put("isLeaf", isLastLevel);

            if (isLastLevel) {
                node.put("leafCodes", List.of(code));
            } else {
                List<Map<String, Object>> children = buildTreeRecursive(
                        levels, levelIdx + 1, code, entityRecords, matchedLeafCodes, limit
                );
                List<String> aggLeafCodes = new ArrayList<>();
                for (Map<String, Object> ch : children) {
                    Object lc = ch.get("leafCodes");
                    if (lc instanceof List<?> list) {
                        for (Object item : list) aggLeafCodes.add(String.valueOf(item));
                    }
                }
                node.put("leafCodes", aggLeafCodes);
                if (!children.isEmpty()) {
                    node.put("children", children);
                }
            }
            nodes.add(node);
        }
        return nodes;
    }

    private boolean needsInMemoryAdvFilter(MemberQueryRequest req, Map<String, MdmAttribute> attrByName) {
        if (req.getAdvConditions() == null || req.getAdvConditions().isEmpty()) return false;
        for (MemberQueryRequest.AdvCondition c : req.getAdvConditions()) {
            if (c == null || c.getField() == null || c.getOp() == null) continue;
            MdmAttribute attr = attrByName.get(c.getField());
            if (attr != null && Boolean.TRUE.equals(attr.getEncrypted())) {
                String op = c.getOp().toLowerCase(Locale.ROOT);
                if (!"eq".equals(op) && !"neq".equals(op) && !"is_empty".equals(op) && !"not_empty".equals(op)) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean needsInMemorySort(String sortField, Map<String, MdmAttribute> attrByName) {
        if (sortField == null || sortField.isBlank()) return false;
        MdmAttribute attr = attrByName.get(sortField);
        return attr != null && Boolean.TRUE.equals(attr.getEncrypted());
    }

    private Object resolveFrontendFieldValue(Map<String, Object> record, String field) {
        return switch (field) {
            case MdmConstants.FIELD_CODE, "code" -> record.get(MdmConstants.FIELD_CODE);
            case MdmConstants.FIELD_NAME, "name" -> record.get(MdmConstants.FIELD_NAME);
            case MdmConstants.FIELD_MEMBER_MUID, "muid" -> record.get(MdmConstants.FIELD_MEMBER_MUID);
            case MdmConstants.FIELD_VALIDATION_STATUS, "validation_status" -> record.get(MdmConstants.FIELD_VALIDATION_STATUS);
            case MdmConstants.FIELD_INPUT_STATUS, "input_status" -> record.get(MdmConstants.FIELD_INPUT_STATUS);
            case MdmConstants.FIELD_REVISION_ID, "revision_id" -> record.get(MdmConstants.FIELD_REVISION_ID);
            case MdmConstants.FIELD_VERSION_ID, "version_id" -> record.get(MdmConstants.FIELD_VERSION_ID);
            case MdmConstants.FIELD_MEMBER_TYPE, "member_type" -> record.get(MdmConstants.FIELD_MEMBER_TYPE);
            case MdmConstants.FIELD_ACTIVE_STATUS -> record.get(MdmConstants.FIELD_ACTIVE_STATUS);
            case MdmConstants.FIELD_IS_DELETED, "is_deleted" -> record.get(MdmConstants.FIELD_IS_DELETED);
            case MdmConstants.FIELD_CREATED_BY, "created_by" -> record.get(MdmConstants.FIELD_CREATED_BY);
            case MdmConstants.FIELD_CREATED_AT, "created_at" -> record.get(MdmConstants.FIELD_CREATED_AT);
            case MdmConstants.FIELD_UPDATED_BY, "updated_by" -> record.get(MdmConstants.FIELD_UPDATED_BY);
            case MdmConstants.FIELD_UPDATED_AT, "updated_at" -> record.get(MdmConstants.FIELD_UPDATED_AT);
            default -> record.get(field);
        };
    }

    private boolean matchesAdvConditionsInMemory(
            Map<String, Object> record,
            MemberQueryRequest req,
            Map<String, MdmAttribute> attrByName) {
        if (req.getAdvConditions() == null || req.getAdvConditions().isEmpty()) return true;
        boolean isOr = "OR".equalsIgnoreCase(req.getAdvFilterLogic());
        boolean evaluatedAny = false;
        for (MemberQueryRequest.AdvCondition c : req.getAdvConditions()) {
            if (c == null || c.getField() == null || c.getField().isBlank() || c.getOp() == null) continue;
            evaluatedAny = true;
            boolean matched = evalSingleAdvCondition(record, c, attrByName);
            if (isOr && matched) return true;
            if (!isOr && !matched) return false;
        }
        return !evaluatedAny || !isOr;
    }

    private boolean evalSingleAdvCondition(
            Map<String, Object> record,
            MemberQueryRequest.AdvCondition c,
            Map<String, MdmAttribute> attrByName) {
        Object rawVal = resolveFrontendFieldValue(record, c.getField());
        MdmAttribute attr = attrByName.get(c.getField());
        boolean isNumeric = attr != null && "Number".equalsIgnoreCase(attr.getDataType());
        String op = c.getOp().toLowerCase(Locale.ROOT);
        String val = c.getValue() == null ? "" : c.getValue();

        if (MdmConstants.FIELD_ACTIVE_STATUS.equals(c.getField())) {
            boolean targetBool = !("false".equalsIgnoreCase(val) || "已停用".equals(val) || "INACTIVE".equalsIgnoreCase(val) || "0".equals(val));
            boolean actualBool = !Boolean.FALSE.equals(rawVal);
            if ("eq".equals(op)) return actualBool == targetBool;
            if ("neq".equals(op)) return actualBool != targetBool;
        }

        String strVal = rawVal == null ? "" : String.valueOf(rawVal);
        return switch (op) {
            case "is_empty" -> rawVal == null || strVal.trim().isEmpty();
            case "not_empty" -> rawVal != null && !strVal.trim().isEmpty();
            case "eq" -> {
                if (isNumeric) {
                    BigDecimal a = tryParseDecimal(strVal);
                    BigDecimal b = tryParseDecimal(val);
                    yield (a != null && b != null) ? a.compareTo(b) == 0 : strVal.equals(val);
                }
                if (attr != null && "Domain".equalsIgnoreCase(attr.getDataType())) {
                    String cleanTarget = MaskingUtil.extractCleanValue(val);
                    yield strVal.equals(val) || MaskingUtil.extractCleanValue(strVal).equals(cleanTarget);
                }
                yield strVal.equals(val);
            }
            case "neq" -> {
                if (rawVal == null) yield true;
                if (isNumeric) {
                    BigDecimal a = tryParseDecimal(strVal);
                    BigDecimal b = tryParseDecimal(val);
                    yield (a != null && b != null) ? a.compareTo(b) != 0 : !strVal.equals(val);
                }
                if (attr != null && "Domain".equalsIgnoreCase(attr.getDataType())) {
                    String cleanTarget = MaskingUtil.extractCleanValue(val);
                    yield !strVal.equals(val) && !MaskingUtil.extractCleanValue(strVal).equals(cleanTarget);
                }
                yield !strVal.equals(val);
            }
            case "contains" -> rawVal != null && strVal.toLowerCase(Locale.ROOT).contains(val.toLowerCase(Locale.ROOT));
            case "not_contains" -> rawVal == null || !strVal.toLowerCase(Locale.ROOT).contains(val.toLowerCase(Locale.ROOT));
            case "starts_with" -> rawVal != null && strVal.toLowerCase(Locale.ROOT).startsWith(val.toLowerCase(Locale.ROOT));
            case "ends_with" -> rawVal != null && strVal.toLowerCase(Locale.ROOT).endsWith(val.toLowerCase(Locale.ROOT));
            case "gt", "gte", "lt", "lte" -> {
                if (rawVal == null || strVal.isBlank()) yield false;
                int cmp;
                BigDecimal a = isNumeric ? tryParseDecimal(strVal) : null;
                BigDecimal b = isNumeric ? tryParseDecimal(val) : null;
                if (a != null && b != null) {
                    cmp = a.compareTo(b);
                } else {
                    cmp = strVal.compareTo(val);
                }
                yield switch (op) {
                    case "gt" -> cmp > 0;
                    case "gte" -> cmp >= 0;
                    case "lt" -> cmp < 0;
                    default -> cmp <= 0;
                };
            }
            default -> true;
        };
    }

    private void sortRecordsInMemory(
            List<Map<String, Object>> records,
            String sortField,
            String sortOrder,
            Map<String, MdmAttribute> attrByName) {
        if (sortField == null || sortField.isBlank() || records.size() <= 1) return;
        boolean desc = "desc".equalsIgnoreCase(sortOrder) || "descend".equalsIgnoreCase(sortOrder);
        MdmAttribute attr = attrByName.get(sortField);
        boolean isNumeric = attr != null && "Number".equalsIgnoreCase(attr.getDataType());
        records.sort((m1, m2) -> {
            Object v1 = resolveFrontendFieldValue(m1, sortField);
            Object v2 = resolveFrontendFieldValue(m2, sortField);
            if (v1 == null && v2 == null) return 0;
            if (v1 == null) return 1;
            if (v2 == null) return -1;
            int cmp;
            if (isNumeric) {
                BigDecimal b1 = tryParseDecimal(String.valueOf(v1));
                BigDecimal b2 = tryParseDecimal(String.valueOf(v2));
                cmp = (b1 != null && b2 != null) ? b1.compareTo(b2) : String.valueOf(v1).compareTo(String.valueOf(v2));
            } else {
                cmp = String.valueOf(v1).compareTo(String.valueOf(v2));
            }
            return desc ? -cmp : cmp;
        });
    }

    private String buildWhereClause(
            EntityDetailDto entity,
            Map<String, MdmAttribute> attrByName,
            String resolvedVersionId,
            MemberQueryRequest req,
            List<Object> params,
            boolean includeAdvConditions) {
        StringBuilder where = new StringBuilder(" WHERE version_id = ?");
        params.add(resolvedVersionId);

        if (Boolean.TRUE.equals(req.getOnlyDeleted())) {
            where.append(" AND is_deleted = TRUE");
        } else if (!Boolean.TRUE.equals(req.getIncludeDeleted())) {
            where.append(" AND is_deleted = FALSE");
        }

        if (req.getValidationStatus() != null && !req.getValidationStatus().isBlank()
                && !"ALL".equalsIgnoreCase(req.getValidationStatus())) {
            where.append(" AND validation_status = ?");
            params.add(req.getValidationStatus());
        }

        if (req.getActiveStatus() != null) {
            where.append(" AND active_status = ?");
            params.add(req.getActiveStatus());
        }

        if (req.getCodes() != null && !req.getCodes().isEmpty()) {
            String placeholders = String.join(", ", Collections.nCopies(req.getCodes().size(), "?"));
            where.append(" AND code IN (").append(placeholders).append(")");
            params.addAll(req.getCodes());
        }

        if (req.getMuids() != null && !req.getMuids().isEmpty()) {
            String placeholders = String.join(", ", Collections.nCopies(req.getMuids().size(), "?"));
            where.append(" AND muid IN (").append(placeholders).append(")");
            params.addAll(req.getMuids());
        }

        if (req.getKeyword() != null && !req.getKeyword().isBlank()) {
            String trimmedKw = req.getKeyword().trim();
            String like = "%" + trimmedKw + "%";
            List<String> kwClauses = new ArrayList<>();
            kwClauses.add("code ILIKE ?");
            params.add(like);
            kwClauses.add("name ILIKE ?");
            params.add(like);
            for (MdmAttribute a : entity.getAttributes()) {
                String col = ddlService.resolveColumnName(a);
                if (!ddlService.isSystemReservedColumn(col)) {
                    if (Boolean.TRUE.equals(a.getEncrypted())) {
                        kwClauses.add(ddlService.resolveBlindIndexColumnName(a) + " = ?");
                        params.add(cryptoService.blindIndex(trimmedKw));
                    } else {
                        kwClauses.add("CAST(" + col + " AS TEXT) ILIKE ?");
                        params.add(like);
                    }
                }
            }
            where.append(" AND (").append(String.join(" OR ", kwClauses)).append(")");
        }

        if (includeAdvConditions && req.getAdvConditions() != null && !req.getAdvConditions().isEmpty()) {
            String joiner = "OR".equalsIgnoreCase(req.getAdvFilterLogic()) ? " OR " : " AND ";
            List<String> condSqls = new ArrayList<>();
            for (MemberQueryRequest.AdvCondition c : req.getAdvConditions()) {
                if (c == null || c.getField() == null || c.getField().isBlank() || c.getOp() == null) continue;
                String col = resolveQueryColumn(c.getField(), attrByName);
                if (col == null) continue;
                MdmAttribute attr = attrByName.get(c.getField());
                boolean isNumeric = attr != null && "Number".equalsIgnoreCase(attr.getDataType());
                boolean isActiveStatusField = MdmConstants.FIELD_ACTIVE_STATUS.equals(c.getField());
                String op = c.getOp().toLowerCase(Locale.ROOT);
                String val = c.getValue() == null ? "" : c.getValue();

                if (isActiveStatusField) {
                    boolean targetBool = !("false".equalsIgnoreCase(val) || "已停用".equals(val) || "INACTIVE".equalsIgnoreCase(val) || "0".equals(val));
                    if ("eq".equals(op)) {
                        condSqls.add("active_status = ?");
                        params.add(targetBool);
                        continue;
                    } else if ("neq".equals(op)) {
                        condSqls.add("active_status <> ?");
                        params.add(targetBool);
                        continue;
                    }
                }

                switch (op) {
                    case "is_empty" -> condSqls.add("(" + col + " IS NULL OR TRIM(CAST(" + col + " AS TEXT)) = '')");
                    case "not_empty" -> condSqls.add("(" + col + " IS NOT NULL AND TRIM(CAST(" + col + " AS TEXT)) <> '')");
                    case "eq" -> {
                        if (attr != null && Boolean.TRUE.equals(attr.getEncrypted())) {
                            String bidxCol = ddlService.resolveBlindIndexColumnName(attr);
                            condSqls.add(bidxCol + " = ?");
                            params.add(cryptoService.blindIndex(val));
                        } else if (isNumeric) {
                            BigDecimal bd = tryParseDecimal(val);
                            if (bd != null) {
                                condSqls.add(col + " = ?");
                                params.add(bd);
                            } else {
                                condSqls.add("CAST(" + col + " AS TEXT) = ?");
                                params.add(val);
                            }
                        } else if (attr != null && "Domain".equalsIgnoreCase(attr.getDataType())) {
                            String clean = MaskingUtil.extractCleanValue(val);
                            condSqls.add("(CAST(" + col + " AS TEXT) = ? OR SPLIT_PART(CAST(" + col + " AS TEXT), ' {', 1) = ?)");
                            params.add(val);
                            params.add(clean);
                        } else {
                            condSqls.add("CAST(" + col + " AS TEXT) = ?");
                            params.add(val);
                        }
                    }
                    case "neq" -> {
                        if (attr != null && Boolean.TRUE.equals(attr.getEncrypted())) {
                            String bidxCol = ddlService.resolveBlindIndexColumnName(attr);
                            condSqls.add("(" + bidxCol + " IS NULL OR " + bidxCol + " <> ?)");
                            params.add(cryptoService.blindIndex(val));
                        } else if (isNumeric) {
                            BigDecimal bd = tryParseDecimal(val);
                            if (bd != null) {
                                condSqls.add("(" + col + " IS NULL OR " + col + " <> ?)");
                                params.add(bd);
                            } else {
                                condSqls.add("(" + col + " IS NULL OR CAST(" + col + " AS TEXT) <> ?)");
                                params.add(val);
                            }
                        } else if (attr != null && "Domain".equalsIgnoreCase(attr.getDataType())) {
                            String clean = MaskingUtil.extractCleanValue(val);
                            condSqls.add("(" + col + " IS NULL OR (CAST(" + col + " AS TEXT) <> ? AND SPLIT_PART(CAST(" + col + " AS TEXT), ' {', 1) <> ?))");
                            params.add(val);
                            params.add(clean);
                        } else {
                            condSqls.add("(" + col + " IS NULL OR CAST(" + col + " AS TEXT) <> ?)");
                            params.add(val);
                        }
                    }
                    case "contains" -> {
                        condSqls.add("CAST(" + col + " AS TEXT) ILIKE ?");
                        params.add("%" + val + "%");
                    }
                    case "not_contains" -> {
                        condSqls.add("(" + col + " IS NULL OR CAST(" + col + " AS TEXT) NOT ILIKE ?)");
                        params.add("%" + val + "%");
                    }
                    case "starts_with" -> {
                        condSqls.add("CAST(" + col + " AS TEXT) ILIKE ?");
                        params.add(val + "%");
                    }
                    case "ends_with" -> {
                        condSqls.add("CAST(" + col + " AS TEXT) ILIKE ?");
                        params.add("%" + val);
                    }
                    case "gt", "gte", "lt", "lte" -> {
                        String sqlOp = switch (op) {
                            case "gt" -> ">";
                            case "gte" -> ">=";
                            case "lt" -> "<";
                            default -> "<=";
                        };
                        BigDecimal bd = isNumeric ? tryParseDecimal(val) : null;
                        if (bd != null) {
                            condSqls.add(col + " " + sqlOp + " ?");
                            params.add(bd);
                        } else {
                            condSqls.add("CAST(" + col + " AS TEXT) " + sqlOp + " ?");
                            params.add(val);
                        }
                    }
                    default -> {}
                }
            }
            if (!condSqls.isEmpty()) {
                where.append(" AND (").append(String.join(joiner, condSqls)).append(")");
            }
        }
        return where.toString();
    }

    private String buildOrderClause(Map<String, MdmAttribute> attrByName, String sortField, String sortOrder) {
        if (sortField == null || sortField.isBlank()) {
            return " ORDER BY id ASC";
        }
        String col = resolveQueryColumn(sortField, attrByName);
        if (col == null) {
            return " ORDER BY id ASC";
        }
        String dir = "desc".equalsIgnoreCase(sortOrder) || "descend".equalsIgnoreCase(sortOrder) ? "DESC" : "ASC";
        return " ORDER BY " + col + " " + dir + " NULLS LAST, id ASC";
    }

    private String resolveQueryColumn(String field, Map<String, MdmAttribute> attrByName) {
        return switch (field) {
            case MdmConstants.FIELD_CODE, "code" -> "code";
            case MdmConstants.FIELD_NAME, "name" -> "name";
            case MdmConstants.FIELD_MEMBER_MUID, "muid" -> "muid";
            case MdmConstants.FIELD_VALIDATION_STATUS, "validation_status" -> "validation_status";
            case MdmConstants.FIELD_INPUT_STATUS, "input_status" -> "input_status";
            case MdmConstants.FIELD_REVISION_ID, "revision_id" -> "revision_id";
            case MdmConstants.FIELD_VERSION_ID, "version_id" -> "version_id";
            case MdmConstants.FIELD_MEMBER_TYPE, "member_type" -> "member_type";
            case MdmConstants.FIELD_ACTIVE_STATUS -> "active_status";
            case MdmConstants.FIELD_IS_DELETED, "is_deleted" -> "is_deleted";
            case MdmConstants.FIELD_CREATED_BY, "created_by" -> "created_by";
            case MdmConstants.FIELD_CREATED_AT, "created_at" -> "created_at";
            case MdmConstants.FIELD_UPDATED_BY, "updated_by" -> "updated_by";
            case MdmConstants.FIELD_UPDATED_AT, "updated_at" -> "updated_at";
            default -> {
                MdmAttribute attr = attrByName.get(field);
                yield attr != null ? ddlService.resolveColumnName(attr) : null;
            }
        };
    }

    private Map<String, Long> loadAnnotationCounts(String anTableRaw, String versionId, List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty()) return Map.of();
        List<String> codes = rows.stream()
                .map(r -> r.get("code") != null ? r.get("code") : r.get(MdmConstants.FIELD_CODE))
                .filter(Objects::nonNull)
                .map(String::valueOf)
                .distinct()
                .toList();
        if (codes.isEmpty()) return Map.of();
        String anTable = IdentifierValidator.requireSafeIdentifier(anTableRaw, "批注表");
        String placeholders = String.join(", ", Collections.nCopies(codes.size(), "?"));
        List<Object> params = new ArrayList<>();
        params.add(versionId);
        params.addAll(codes);
        List<Map<String, Object>> counts = jdbcTemplate.queryForList(
                "SELECT member_code, COUNT(*) AS cnt FROM " + anTable +
                        " WHERE version_id = ? AND member_code IN (" + placeholders + ") GROUP BY member_code",
                params.toArray()
        );
        Map<String, Long> map = new HashMap<>();
        for (Map<String, Object> c : counts) {
            map.put(String.valueOf(c.get("member_code")), ((Number) c.get("cnt")).longValue());
        }
        return map;
    }

    private String resolveVersion(String modelKey, String versionId, String versionFlag) {
        if (versionId != null && !versionId.isBlank()) return versionId;
        String flag = (versionFlag != null && !versionFlag.isBlank()) ? versionFlag : "Current";
        try {
            return versionService.resolveVersionIdByFlag(modelKey, flag);
        } catch (MdmException e) {
            List<MdmModelVersion> vers = versionService.listVersions(modelKey);
            if (!vers.isEmpty()) return vers.get(0).getId();
            throw e;
        }
    }

    private Map<String, Object> findMemberRow(String table, String versionId, String muid, String code) {
        if (muid != null && !muid.isBlank()) {
            List<Map<String, Object>> list = jdbcTemplate.queryForList(
                    "SELECT * FROM " + table + " WHERE version_id = ? AND muid = ?", versionId, muid
            );
            if (!list.isEmpty()) return list.get(0);
        }
        if (code != null && !code.isBlank()) {
            List<Map<String, Object>> list = jdbcTemplate.queryForList(
                    "SELECT * FROM " + table + " WHERE version_id = ? AND code = ?", versionId, code
            );
            if (!list.isEmpty()) return list.get(0);
        }
        return null;
    }

    private Map<String, MdmAttribute> buildAttrByName(EntityDetailDto entity) {
        Map<String, MdmAttribute> map = new LinkedHashMap<>();
        for (MdmAttribute a : entity.getAttributes()) {
            map.put(a.getName(), a);
        }
        return map;
    }

    private Map<String, String> buildColToAttrMap(EntityDetailDto entity) {
        Map<String, String> map = new HashMap<>();
        for (MdmAttribute a : entity.getAttributes()) {
            map.put(ddlService.resolveColumnName(a), a.getName());
        }
        return map;
    }

    public Map<String, Object> mapRowToFrontend(Map<String, Object> dbRow, Map<String, String> colToAttr) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put(MdmConstants.FIELD_MEMBER_MUID, dbRow.get("muid"));
        out.put(MdmConstants.FIELD_VERSION_ID, dbRow.get("version_id"));
        out.put(MdmConstants.FIELD_VALIDATION_STATUS, dbRow.get("validation_status"));
        out.put(MdmConstants.FIELD_INPUT_STATUS, dbRow.get("input_status"));
        out.put(MdmConstants.FIELD_REVISION_ID, dbRow.get("revision_id"));
        out.put(MdmConstants.FIELD_CODE, dbRow.get("code"));
        out.put(MdmConstants.FIELD_NAME, dbRow.get("name"));
        out.put(MdmConstants.FIELD_MEMBER_TYPE, dbRow.get("member_type"));
        out.put(MdmConstants.FIELD_ACTIVE_STATUS, dbRow.get("active_status") == null ? Boolean.TRUE : dbRow.get("active_status"));
        out.put(MdmConstants.FIELD_IS_DELETED, dbRow.get("is_deleted"));
        out.put(MdmConstants.FIELD_CREATED_BY, dbRow.get("created_by"));
        out.put(MdmConstants.FIELD_CREATED_AT, formatSystemTimestamp(dbRow.get("created_at")));
        out.put(MdmConstants.FIELD_UPDATED_BY, dbRow.get("updated_by"));
        out.put(MdmConstants.FIELD_UPDATED_AT, formatSystemTimestamp(dbRow.get("updated_at")));

        Object issuesRaw = dbRow.get("validation_issues");
        List<?> parsedIssues = List.of();
        if (issuesRaw != null) {
            try {
                parsedIssues = objectMapper.readValue(String.valueOf(issuesRaw), List.class);
            } catch (Exception ignored) {}
        }
        out.put(MdmConstants.FIELD_VALIDATION_ISSUES, parsedIssues);

        for (Map.Entry<String, Object> e : dbRow.entrySet()) {
            String attr = colToAttr.get(e.getKey().toLowerCase(Locale.ROOT));
            if (attr != null && !out.containsKey(attr)) {
                out.put(attr, e.getValue());
            }
        }
        return out;
    }

    /**
     * 特权单次揭秘查看敏感明文（强制校验 unmask_view 权限并写入 UNMASK_VIEW 审计日志）
     */
    public Map<String, Object> revealMemberField(
            String modelKey,
            String entityKey,
            String versionId,
            String code,
            String fieldName,
            String reason) {
        MdmSecurityContext ctx = MdmSecurityContextHolder.get();
        if (!ctx.canRevealSensitive()) {
            throw new MdmException(403, "当前角色 [" + ctx.getRoleName() + "] 未授予单次揭秘权限 (unmask_view)");
        }
        if (fieldName == null || fieldName.isBlank()) {
            throw new MdmException(400, "必须指定需要揭秘的字段名 (fieldName)");
        }
        String resolvedVersionId = resolveVersion(modelKey, versionId, null);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        MdmAttribute targetAttr = entity.getAttributes().stream()
                .filter(a -> fieldName.equals(a.getName()))
                .findFirst()
                .orElseThrow(() -> new MdmException(404, "属性不存在: " + fieldName));

        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        Map<String, Object> dbRow = findMemberRow(table, resolvedVersionId, null, code);
        if (dbRow == null) {
            dbRow = findMemberRow(table, resolvedVersionId, code, null);
        }
        if (dbRow == null) {
            throw new MdmException(404, "未找到成员: " + code);
        }
        String col = ddlService.resolveColumnName(targetAttr);
        Object rawVal = dbRow.get(col);
        if (rawVal == null) {
            rawVal = dbRow.get(col.toLowerCase(Locale.ROOT));
        }
        Object plainVal = rawVal;
        if (Boolean.TRUE.equals(targetAttr.getEncrypted()) && rawVal != null) {
            plainVal = cryptoService.decrypt(String.valueOf(rawVal));
        }

        SecurityAuditRecorder recorder = auditRecorderProvider.getIfAvailable();
        if (recorder != null) {
            String detail = "查看敏感字段明文: " + fieldName
                    + (reason != null && !reason.isBlank() ? "（原因: " + reason.trim() + "）" : "");
            recorder.recordAudit(
                    ctx.getUsername(),
                    "UNMASK_VIEW",
                    modelKey + ":" + entityKey + ":" + code,
                    detail
            );
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("code", code);
        res.put("fieldName", fieldName);
        res.put("plainValue", plainVal);
        res.put("audited", true);
        res.put("operator", ctx.getUsername());
        return res;
    }

    private void decryptRecordInPlace(Map<String, Object> record, EntityDetailDto entity) {
        if (record == null || entity == null || entity.getAttributes() == null) return;
        for (MdmAttribute attr : entity.getAttributes()) {
            if (Boolean.TRUE.equals(attr.getEncrypted())) {
                Object val = record.get(attr.getName());
                if (val != null) {
                    String plain = cryptoService.decrypt(String.valueOf(val));
                    if ("Number".equalsIgnoreCase(attr.getDataType()) && plain != null && !plain.isBlank()) {
                        try {
                            record.put(attr.getName(), new java.math.BigDecimal(plain.trim()));
                            continue;
                        } catch (NumberFormatException ignored) {
                        }
                    }
                    record.put(attr.getName(), plain);
                }
            }
        }
    }

    private void applyMaskingForResponse(Map<String, Object> record, EntityDetailDto entity) {
        if (record == null || entity == null || entity.getAttributes() == null) return;
        MdmSecurityContext ctx = MdmSecurityContextHolder.get();
        List<String> maskedFields = new ArrayList<>();
        for (MdmAttribute attr : entity.getAttributes()) {
            if (ctx.shouldMask(entity.getEntityKey(), attr.getName(), attr.getSecurityLevel())) {
                maskedFields.add(attr.getName());
                Object val = record.get(attr.getName());
                if (val != null && !String.valueOf(val).isBlank()) {
                    String rule = MaskingUtil.resolveEffectiveMaskRule(attr.getMaskRule(), attr.getDataType(), attr.getName());
                    record.put(attr.getName(), MaskingUtil.maskValue(val, rule));
                }
            }
        }
        if (!maskedFields.isEmpty()) {
            record.put(MdmConstants.FIELD_MASKED_FIELDS, maskedFields);
        }
    }

    private void applyMaskedWriteBackGuard(Map<String, Object> payload, Map<String, Object> beforeMap, EntityDetailDto entity) {
        if (payload == null || beforeMap == null || entity == null || entity.getAttributes() == null) return;
        MdmSecurityContext ctx = MdmSecurityContextHolder.get();
        for (MdmAttribute attr : entity.getAttributes()) {
            String key = attr.getName();
            if (!payload.containsKey(key)) continue;
            boolean maskedForRole = ctx.shouldMask(entity.getEntityKey(), key, attr.getSecurityLevel());
            Object incoming = payload.get(key);
            Object original = beforeMap.get(key);
            if (maskedForRole) {
                payload.put(key, original);
                continue;
            }
            if (incoming != null && original != null) {
                String rule = MaskingUtil.resolveEffectiveMaskRule(attr.getMaskRule(), attr.getDataType(), key);
                String expectedMask = String.valueOf(MaskingUtil.maskValue(original, rule));
                if (expectedMask != null && expectedMask.equals(String.valueOf(incoming))) {
                    payload.put(key, original);
                }
            }
        }
    }

    private Object convertPgValue(Object val, MdmAttribute attr) {
        if (val == null) return null;
        if ("Number".equalsIgnoreCase(attr.getDataType())) {
            String s = String.valueOf(val).trim();
            if (s.isEmpty()) return null;
            return new BigDecimal(s);
        }
        return String.valueOf(val);
    }

    private String formatSystemTimestamp(Object val) {
        if (val == null) return null;
        if (val instanceof java.sql.Timestamp ts) {
            return ts.toLocalDateTime().format(TS_FMT);
        }
        if (val instanceof LocalDateTime ldt) {
            return ldt.format(TS_FMT);
        }
        if (val instanceof java.time.OffsetDateTime odt) {
            return odt.toLocalDateTime().format(TS_FMT);
        }
        if (val instanceof java.util.Date d) {
            return new java.sql.Timestamp(d.getTime()).toLocalDateTime().format(TS_FMT);
        }
        String s = String.valueOf(val).trim().replace('T', ' ');
        return s.length() > 19 && s.matches("\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}.*") ? s.substring(0, 19) : s;
    }

    private BigDecimal tryParseDecimal(String s) {
        try {
            return new BigDecimal(s.trim());
        } catch (Exception e) {
            return null;
        }
    }

    private String csvEsc(Object val) {
        if (val == null) return "\"\"";
        String s = String.valueOf(val).replace("\"", "\"\"");
        return "\"" + s + "\"";
    }

    private List<Map<String, Object>> computeDiffs(EntityDetailDto entity, Map<String, Object> before, Map<String, Object> after) {
        List<Map<String, Object>> diffs = new ArrayList<>();
        for (MdmAttribute attr : entity.getAttributes()) {
            String key = attr.getName();
            String oldStr = before.get(key) == null ? "" : String.valueOf(before.get(key));
            String newStr = after.get(key) == null ? "" : String.valueOf(after.get(key));
            if (!Objects.equals(oldStr, newStr)) {
                diffs.add(Map.of(
                        "field", key,
                        "label", attr.getLabel() != null ? attr.getLabel() : key,
                        "oldValue", oldStr,
                        "newValue", newStr
                ));
            }
        }
        boolean oldAct = !Boolean.FALSE.equals(before.get(MdmConstants.FIELD_ACTIVE_STATUS));
        boolean newAct = !Boolean.FALSE.equals(after.get(MdmConstants.FIELD_ACTIVE_STATUS));
        if (oldAct != newAct) {
            diffs.add(Map.of(
                    "field", MdmConstants.FIELD_ACTIVE_STATUS,
                    "label", "启停状态",
                    "oldValue", oldAct ? "已启用" : "已停用",
                    "newValue", newAct ? "已启用" : "已停用"
            ));
        }
        return diffs;
    }

    private List<java.util.Map<String, Object>> encryptDiffsForStorage(
            EntityDetailDto entity, List<java.util.Map<String, Object>> diffs) {
        Map<String, MdmAttribute> attrByName = buildAttrByName(entity);
        List<java.util.Map<String, Object>> out = new ArrayList<>(diffs.size());
        for (Map<String, Object> d : diffs) {
            Map<String, Object> copy = new LinkedHashMap<>(d);
            String field = copy.get("field") != null ? String.valueOf(copy.get("field")) : null;
            MdmAttribute attr = field != null ? attrByName.get(field) : null;
            if (attr != null && Boolean.TRUE.equals(attr.getEncrypted())) {
                String oldV = copy.get("oldValue") != null ? String.valueOf(copy.get("oldValue")) : "";
                String newV = copy.get("newValue") != null ? String.valueOf(copy.get("newValue")) : "";
                copy.put("oldValue", oldV.isBlank() ? "" : cryptoService.encrypt(oldV));
                copy.put("newValue", newV.isBlank() ? "" : cryptoService.encrypt(newV));
            }
            out.add(copy);
        }
        return out;
    }

    private Map<String, Object> encryptSnapshotForStorage(EntityDetailDto entity, Map<String, Object> snapshot) {
        if (snapshot == null) return null;
        Map<String, Object> copy = new LinkedHashMap<>(snapshot);
        for (MdmAttribute attr : entity.getAttributes()) {
            if (Boolean.TRUE.equals(attr.getEncrypted()) && copy.containsKey(attr.getName())) {
                Object val = copy.get(attr.getName());
                if (val != null && !String.valueOf(val).isBlank()) {
                    copy.put(attr.getName(), cryptoService.encrypt(String.valueOf(val)));
                }
            }
        }
        return copy;
    }

    private List<java.util.Map<String, Object>> maskDiffsForResponse(
            EntityDetailDto entity, List<java.util.Map<String, Object>> diffs) {
        Map<String, MdmAttribute> attrByName = buildAttrByName(entity);
        MdmSecurityContext secCtx = MdmSecurityContextHolder.get();
        List<java.util.Map<String, Object>> out = new ArrayList<>(diffs.size());
        for (Map<String, Object> d : diffs) {
            Map<String, Object> copy = new LinkedHashMap<>(d);
            String field = copy.get("field") != null ? String.valueOf(copy.get("field")) : null;
            MdmAttribute attr = field != null ? attrByName.get(field) : null;
            if (attr != null && secCtx.shouldMask(entity.getEntityKey(), attr.getName(), attr.getSecurityLevel())) {
                String rule = MaskingUtil.resolveEffectiveMaskRule(attr.getMaskRule(), attr.getDataType(), attr.getName());
                String oldV = copy.get("oldValue") != null ? String.valueOf(copy.get("oldValue")) : "";
                String newV = copy.get("newValue") != null ? String.valueOf(copy.get("newValue")) : "";
                copy.put("oldValue", oldV.isEmpty() ? "" : String.valueOf(MaskingUtil.maskValue(oldV, rule)));
                copy.put("newValue", newV.isEmpty() ? "" : String.valueOf(MaskingUtil.maskValue(newV, rule)));
            }
            out.add(copy);
        }
        return out;
    }

    private void recordTransaction(
            String trTable, String versionId, String code, String name,
            String action, String operator, long revId, Object diffs, Object snapshotBefore) {
        String safeTr = IdentifierValidator.requireSafeIdentifier(trTable, "事务表");
        jdbcTemplate.update(
                "INSERT INTO " + safeTr + " (id, version_id, member_code, member_name, action, operator, timestamp, revision_id, diffs, snapshot_before) " +
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb)",
                "tx-" + UUID.randomUUID().toString().substring(0, 8),
                versionId, code, name, action, operator,
                LocalDateTime.now().format(TS_FMT), revId,
                writeJson(diffs), snapshotBefore != null ? writeJson(snapshotBefore) : null
        );
    }

    public void refreshVersionRecordCount(String modelKey, String versionId) {
        ModelDetailDto model = modelingService.getModelDetail(modelKey);
        EntityDetailDto mainEntity = model.getEntities().stream()
                .filter(e -> "Main".equalsIgnoreCase(e.getEntityType()))
                .findFirst()
                .orElse(model.getEntities().isEmpty() ? null : model.getEntities().get(0));
        if (mainEntity != null) {
            String table = IdentifierValidator.requireSafeIdentifier(mainEntity.getTableName(), "物理表");
            Long count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM " + table + " WHERE version_id = ? AND is_deleted = FALSE",
                    Long.class, versionId
            );
            jdbcTemplate.update("UPDATE mdm_model_version SET record_count = ? WHERE id = ?", count != null ? count : 0L, versionId);
        }
    }

    private String writeJson(Object obj) {
        try {
            return objectMapper.writeValueAsString(obj);
        } catch (Exception e) {
            return "[]";
        }
    }
}
