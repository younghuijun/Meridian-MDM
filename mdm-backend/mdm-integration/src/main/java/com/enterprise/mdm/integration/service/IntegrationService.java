package com.enterprise.mdm.integration.service;

import com.alibaba.excel.EasyExcel;
import com.alibaba.excel.context.AnalysisContext;
import com.alibaba.excel.event.AnalysisEventListener;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.security.MdmSecurityContext;
import com.enterprise.mdm.common.security.MdmSecurityContextHolder;
import com.enterprise.mdm.common.security.SecurityAuditRecorder;
import com.enterprise.mdm.common.util.CryptoService;
import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.explorer.dto.MemberSaveRequest;
import com.enterprise.mdm.explorer.service.ExplorerService;
import com.enterprise.mdm.integration.entity.MdmImportBatch;
import com.enterprise.mdm.integration.entity.MdmPushTarget;
import com.enterprise.mdm.integration.entity.MdmStagingRow;
import com.enterprise.mdm.integration.entity.MdmSubscriptionApiKey;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.integration.mapper.MdmImportBatchMapper;
import com.enterprise.mdm.integration.mapper.MdmPushTargetMapper;
import com.enterprise.mdm.integration.mapper.MdmStagingRowMapper;
import com.enterprise.mdm.integration.mapper.MdmSubscriptionApiKeyMapper;
import com.enterprise.mdm.integration.mapper.MdmSubscriptionViewMapper;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.dto.RuleEvalResultDto;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import com.enterprise.mdm.rule.service.RuleEngineService;
import com.enterprise.mdm.rule.spi.ValidationL1Checker;
import com.enterprise.mdm.version.entity.MdmModelVersion;
import com.enterprise.mdm.version.service.VersionService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class IntegrationService {

    private static final DateTimeFormatter TS_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final MdmImportBatchMapper batchMapper;
    private final MdmStagingRowMapper stagingRowMapper;
    private final MdmSubscriptionViewMapper subViewMapper;
    private final MdmSubscriptionApiKeyMapper apiKeyMapper;
    private final MdmPushTargetMapper pushTargetMapper;
    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final VersionService versionService;
    private final RuleEngineService ruleEngineService;
    private final ValidationL1Checker l1Checker;
    private final ExplorerService explorerService;
    private final CryptoService cryptoService;
    private final ObjectProvider<SecurityAuditRecorder> auditRecorderProvider;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public List<MdmImportBatch> listBatches(String modelKey) {
        return listBatches(modelKey, null, null, null, null, null, null, null, null);
    }

    public List<MdmImportBatch> listBatches(
            String modelKey,
            String targetEntity,
            String importMethod,
            String status,
            String keyword,
            String createdBy,
            String sourceSystem,
            String startTime,
            String endTime) {
        LambdaQueryWrapper<MdmImportBatch> qw = new LambdaQueryWrapper<>();
        if (modelKey != null && !modelKey.isBlank()) {
            qw.eq(MdmImportBatch::getModelKey, modelKey.trim());
        }
        if (targetEntity != null && !targetEntity.isBlank()) {
            qw.eq(MdmImportBatch::getTargetEntity, targetEntity.trim());
        }
        if (importMethod != null && !importMethod.isBlank()) {
            qw.eq(MdmImportBatch::getImportMethod, normalizeImportMethod(importMethod));
        }
        if (status != null && !status.isBlank()) {
            qw.eq(MdmImportBatch::getStatus, status.trim().toUpperCase(Locale.ROOT));
        }
        if (sourceSystem != null && !sourceSystem.isBlank()) {
            qw.apply("COALESCE(source_system, '') ILIKE {0}", "%" + sourceSystem.trim() + "%");
        }
        if (createdBy != null && !createdBy.isBlank()) {
            qw.apply("COALESCE(created_by, '') ILIKE {0}", "%" + createdBy.trim() + "%");
        }
        if (keyword != null && !keyword.isBlank()) {
            String like = "%" + keyword.trim() + "%";
            qw.and(w -> w.apply("batch_no ILIKE {0}", like)
                    .or().apply("COALESCE(source_system, '') ILIKE {0}", like)
                    .or().apply("COALESCE(file_name, '') ILIKE {0}", like)
                    .or().apply("COALESCE(created_by, '') ILIKE {0}", like));
        }
        String normStart = normalizeBatchTimeBound(startTime, false);
        if (normStart != null) {
            qw.ge(MdmImportBatch::getCreatedAt, normStart);
        }
        String normEnd = normalizeBatchTimeBound(endTime, true);
        if (normEnd != null) {
            qw.le(MdmImportBatch::getCreatedAt, normEnd);
        }
        qw.orderByDesc(MdmImportBatch::getCreatedAt);
        return batchMapper.selectList(qw);
    }

    private String normalizeBatchTimeBound(String raw, boolean endOfDay) {
        if (raw == null || raw.isBlank()) return null;
        String normalized = raw.trim().replace('T', ' ');
        if (normalized.length() == 10 && normalized.matches("\\d{4}-\\d{2}-\\d{2}")) {
            return normalized + (endOfDay ? " 23:59:59" : " 00:00:00");
        }
        return normalized;
    }

    public List<MdmStagingRow> listStagingRows(String batchId) {
        return stagingRowMapper.selectList(new LambdaQueryWrapper<MdmStagingRow>()
                .eq(MdmStagingRow::getBatchId, batchId)
                .orderByAsc(MdmStagingRow::getRowNo));
    }

    @Transactional
    public MdmImportBatch uploadAndStage(
            MultipartFile file,
            String modelKey,
            String targetEntity,
            String versionId,
            String sourceSystem,
            String operator) {
        String resolvedVersion = (versionId != null && !versionId.isBlank())
                ? versionId : versionService.resolveVersionIdByFlag(modelKey, "Current");
        versionService.assertVersionWritable(resolvedVersion);
        List<Map<String, Object>> parsedRows = parseExcelRows(file);
        String fileName = file != null ? file.getOriginalFilename() : null;
        return stageRecords(parsedRows, modelKey, targetEntity, resolvedVersion, sourceSystem, operator, "EXCEL", fileName, 0);
    }

    @Transactional
    public MdmImportBatch stageRecords(
            List<Map<String, Object>> records,
            String modelKey,
            String targetEntity,
            String versionId,
            String sourceSystem,
            String operator) {
        return stageRecords(records, modelKey, targetEntity, versionId, sourceSystem, operator, "EXCEL", null, 0);
    }

    @Transactional
    public MdmImportBatch stageRecords(
            List<Map<String, Object>> records,
            String modelKey,
            String targetEntity,
            String versionId,
            String sourceSystem,
            String operator,
            String importMethod,
            String fileName,
            Integer defaultImportType) {
        String resolvedVersion = (versionId != null && !versionId.isBlank())
                ? versionId : versionService.resolveVersionIdByFlag(modelKey, "Current");
        versionService.assertVersionWritable(resolvedVersion);
        MdmModelVersion ver = versionService.requireVersion(resolvedVersion);
        ModelDetailDto model = modelingService.getModelDetail(modelKey);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, targetEntity);
        List<Map<String, Object>> peers = ruleEngineService.loadActiveMembers(entity, resolvedVersion);
        String method = normalizeImportMethod(importMethod);
        String stgTable = ddlService.resolveStagingTableName(entity);
        ddlService.syncStagingTable(entity, entity.getAttributes());

        String batchId = "b-" + UUID.randomUUID().toString().substring(0, 8);
        String batchNo = generateUniqueBatchNo();

        MdmImportBatch batch = new MdmImportBatch();
        batch.setId(batchId);
        batch.setBatchNo(batchNo);
        batch.setModelKey(modelKey);
        batch.setVersionId(resolvedVersion);
        batch.setVersionName(ver.getName());
        batch.setImportMethod(method);
        batch.setSourceSystem(sourceSystem != null && !sourceSystem.isBlank() ? sourceSystem : defaultSourceLabel(method));
        batch.setTargetEntity(targetEntity);
        batch.setStagingTableName(stgTable);
        batch.setFileName(fileName);
        batch.setTotalCount(records != null ? records.size() : 0);
        batch.setSuccessCount(0);
        batch.setWarningCount(0);
        batch.setErrorCount(0);
        batch.setSkippedCount(0);
        batch.setMergedCount(0);
        batch.setCreateCount(0);
        batch.setUpdateCount(0);
        batch.setDeleteCount(0);
        batch.setStatus("STAGED");
        batch.setCreatedBy(operator != null && !operator.isBlank() ? operator : "admin");
        batch.setCreatedAt(LocalDateTime.now().format(TS_FMT));
        batchMapper.insert(batch);

        Map<String, Set<String>> domainCache = l1Checker.prefetchDomainValues(model, entity, resolvedVersion);
        Map<String, Map<String, Object>> existingByCode = indexByCode(peers);

        int rowNo = 1;
        Set<String> seenBatchCodes = new HashSet<>();
        for (Map<String, Object> raw : (records != null ? records : List.<Map<String, Object>>of())) {
            int impType = parseImportType(raw, defaultImportType != null ? defaultImportType : 0);
            Map<String, Object> payload = stripControlFields(raw);
            MdmStagingRow sr = new MdmStagingRow();
            sr.setBatchId(batchId);
            sr.setRowNo(rowNo++);
            sr.setImportType(impType);
            sr.setManualSkipped(false);
            evaluateAndPopulateRow(sr, payload, model, entity, resolvedVersion, peers, existingByCode, domainCache, seenBatchCodes);
            stagingRowMapper.insert(sr);
        }

        recalcBatchStats(batch);
        return batchMapper.selectById(batchId);
    }

    /**
     * 预保存暂存表导入批次，返回携带真实 batchNo 的 INSERT SQL 供用户写入 stg_* 表
     */
    @Transactional
    public Map<String, Object> initStagingBatch(
            String modelKey,
            String targetEntity,
            String versionId,
            String operator) {
        String resolvedVersion = (versionId != null && !versionId.isBlank())
                ? versionId : versionService.resolveVersionIdByFlag(modelKey, "Current");
        versionService.assertVersionWritable(resolvedVersion);
        MdmModelVersion ver = versionService.requireVersion(resolvedVersion);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, targetEntity);
        ddlService.syncStagingTable(entity, entity.getAttributes());
        String stgTable = ddlService.resolveStagingTableName(entity);

        String batchId = "b-" + UUID.randomUUID().toString().substring(0, 8);
        String batchNo = generateUniqueBatchNo();

        MdmImportBatch batch = new MdmImportBatch();
        batch.setId(batchId);
        batch.setBatchNo(batchNo);
        batch.setModelKey(modelKey);
        batch.setVersionId(resolvedVersion);
        batch.setVersionName(ver.getName());
        batch.setImportMethod("STAGING");
        batch.setSourceSystem(defaultSourceLabel("STAGING"));
        batch.setTargetEntity(targetEntity);
        batch.setStagingTableName(stgTable);
        batch.setTotalCount(0);
        batch.setSuccessCount(0);
        batch.setWarningCount(0);
        batch.setErrorCount(0);
        batch.setSkippedCount(0);
        batch.setMergedCount(0);
        batch.setCreateCount(0);
        batch.setUpdateCount(0);
        batch.setDeleteCount(0);
        batch.setStatus("AWAITING_DATA");
        batch.setCreatedBy(operator != null && !operator.isBlank() ? operator : "admin");
        batch.setCreatedAt(LocalDateTime.now().format(TS_FMT));
        batchMapper.insert(batch);

        Map<String, String> sqlInfo = generateStagingDdlAndSql(modelKey, targetEntity, batchNo);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("batch", batchMapper.selectById(batchId));
        result.put("stagingTableName", sqlInfo.get("stagingTableName"));
        result.put("ddlSql", sqlInfo.get("ddlSql"));
        result.put("insertSql", sqlInfo.get("insertSql"));
        return result;
    }

    /**
     * 从实体 stg_* 暂存表读取指定批次数据并执行 L1+L3+模式 D 预校验
     */
    @Transactional
    public MdmImportBatch loadFromStagingTable(String batchId) {
        MdmImportBatch batch = batchMapper.selectById(batchId);
        if (batch == null) {
            throw new MdmException(404, "导入批次不存在: " + batchId);
        }
        if (batch.getMergedCount() != null && batch.getMergedCount() > 0) {
            throw new MdmException(400, "当前批次已有合并入库记录，不支持重新从暂存表读取");
        }
        versionService.assertVersionWritable(batch.getVersionId());
        ModelDetailDto model = modelingService.getModelDetail(batch.getModelKey());
        EntityDetailDto entity = modelingService.getEntityDetail(batch.getModelKey(), batch.getTargetEntity());
        ddlService.syncStagingTable(entity, entity.getAttributes());
        String stgTable = ddlService.resolveStagingTableName(entity);
        batch.setStagingTableName(stgTable);

        List<Map<String, Object>> stgRows = jdbcTemplate.queryForList(
                "SELECT * FROM " + stgTable + " WHERE batch_id = ? ORDER BY id ASC",
                batch.getBatchNo()
        );
        if (stgRows.isEmpty()) {
            throw new MdmException(400, "暂存表 " + stgTable + " 中未找到 batch_id = '" + batch.getBatchNo() + "' 的数据，请先执行 INSERT SQL 后再读取");
        }

        stagingRowMapper.delete(new LambdaQueryWrapper<MdmStagingRow>().eq(MdmStagingRow::getBatchId, batchId));

        Map<String, String> colToAttr = new HashMap<>();
        for (MdmAttribute a : entity.getAttributes()) {
            String col = ddlService.resolveColumnName(a);
            if (!ddlService.isStagingReservedColumn(col)) {
                colToAttr.put(col, a.getName());
            }
        }

        List<Map<String, Object>> peers = ruleEngineService.loadActiveMembers(entity, batch.getVersionId());
        Map<String, Set<String>> domainCache = l1Checker.prefetchDomainValues(model, entity, batch.getVersionId());
        Map<String, Map<String, Object>> existingByCode = indexByCode(peers);

        int rowNo = 1;
        Set<String> seenBatchCodes = new HashSet<>();
        for (Map<String, Object> rawStg : stgRows) {
            Long stgRowId = rawStg.get("id") instanceof Number n ? n.longValue() : null;
            int impType = parseImportType(rawStg, 0);
            Map<String, Object> payload = new LinkedHashMap<>();
            Object rawCode = rawStg.get("code");
            Object rawName = rawStg.get("name");
            payload.put(MdmConstants.FIELD_CODE, rawCode == null ? "" : String.valueOf(rawCode));
            payload.put(MdmConstants.FIELD_NAME, rawName == null ? "" : String.valueOf(rawName));
            for (Map.Entry<String, Object> entry : rawStg.entrySet()) {
                String attrName = colToAttr.get(entry.getKey().toLowerCase(Locale.ROOT));
                Object val = entry.getValue();
                if (attrName != null && val != null) {
                    if (val instanceof BigDecimal bd) {
                        payload.put(attrName, bd.stripTrailingZeros().toPlainString());
                    } else {
                        payload.put(attrName, val);
                    }
                }
            }

            MdmStagingRow sr = new MdmStagingRow();
            sr.setBatchId(batchId);
            sr.setRowNo(rowNo++);
            sr.setImportType(impType);
            sr.setManualSkipped(false);
            evaluateAndPopulateRow(sr, payload, model, entity, batch.getVersionId(), peers, existingByCode, domainCache, seenBatchCodes);
            stagingRowMapper.insert(sr);

            if (stgRowId != null) {
                jdbcTemplate.update(
                        "UPDATE " + stgTable + " SET import_status = ?, error_messages = ?::jsonb WHERE id = ?",
                        sr.getImportStatus(), sr.getErrorMessages(), stgRowId
                );
            }
        }

        recalcBatchStats(batch);
        return batchMapper.selectById(batchId);
    }

    /**
     * 暂存异常行在线修正并重新校验（兼容旧签名）
     */
    @Transactional
    public MdmStagingRow fixAndRevalidateRow(Long rowId, Map<String, Object> updatedPayload) {
        return fixAndRevalidateRow(rowId, updatedPayload, null, null);
    }

    @Transactional
    public MdmStagingRow fixAndRevalidateRow(
            Long rowId,
            Map<String, Object> updatedPayload,
            Integer importType,
            Boolean manualSkipped) {
        MdmStagingRow sr = stagingRowMapper.selectById(rowId);
        if (sr == null) {
            throw new MdmException(404, "暂存行不存在: " + rowId);
        }
        MdmImportBatch batch = batchMapper.selectById(sr.getBatchId());
        if (importType != null) sr.setImportType(importType);
        if (manualSkipped != null) sr.setManualSkipped(manualSkipped);

        Map<String, Object> payload = updatedPayload != null ? stripControlFields(updatedPayload) : readJsonMap(sr.getRawPayload());
        ModelDetailDto model = modelingService.getModelDetail(batch.getModelKey());
        EntityDetailDto entity = modelingService.getEntityDetail(batch.getModelKey(), batch.getTargetEntity());
        List<Map<String, Object>> peers = ruleEngineService.loadActiveMembers(entity, batch.getVersionId());
        Map<String, Set<String>> domainCache = l1Checker.prefetchDomainValues(model, entity, batch.getVersionId());
        Map<String, Map<String, Object>> existingByCode = indexByCode(peers);

        evaluateAndPopulateRow(sr, payload, model, entity, batch.getVersionId(), peers, existingByCode, domainCache, new HashSet<>());
        stagingRowMapper.updateById(sr);
        recalcBatchStats(batch);
        return stagingRowMapper.selectById(rowId);
    }

    /**
     * 对整批未合并的暂存行重新执行 L1+L3+模式 D 预校验
     */
    @Transactional
    public MdmImportBatch revalidateBatch(String batchId) {
        MdmImportBatch batch = batchMapper.selectById(batchId);
        if (batch == null) {
            throw new MdmException(404, "导入批次不存在: " + batchId);
        }
        ModelDetailDto model = modelingService.getModelDetail(batch.getModelKey());
        EntityDetailDto entity = modelingService.getEntityDetail(batch.getModelKey(), batch.getTargetEntity());
        List<Map<String, Object>> peers = ruleEngineService.loadActiveMembers(entity, batch.getVersionId());
        Map<String, Set<String>> domainCache = l1Checker.prefetchDomainValues(model, entity, batch.getVersionId());
        Map<String, Map<String, Object>> existingByCode = indexByCode(peers);

        List<MdmStagingRow> rows = listStagingRows(batchId);
        Set<String> seenBatchCodes = new HashSet<>();
        for (MdmStagingRow sr : rows) {
            if ("MERGED".equals(sr.getImportStatus())) continue;
            Map<String, Object> payload = readJsonMap(sr.getRawPayload());
            evaluateAndPopulateRow(sr, payload, model, entity, batch.getVersionId(), peers, existingByCode, domainCache, seenBatchCodes);
            stagingRowMapper.updateById(sr);
        }
        recalcBatchStats(batch);
        return batchMapper.selectById(batchId);
    }

    /**
     * 将暂存批次中校验通过（VALID / 可选 WARN）的记录批量合并入主数据正式表
     */
    @Transactional
    public MdmImportBatch mergeBatchToMaster(String batchId, String operator) {
        return mergeBatchToMaster(batchId, operator, true);
    }

    @Transactional
    public MdmImportBatch mergeBatchToMaster(String batchId, String operator, boolean includeWarnings) {
        MdmImportBatch batch = batchMapper.selectById(batchId);
        if (batch == null) {
            throw new MdmException(404, "导入批次不存在: " + batchId);
        }
        versionService.assertVersionWritable(batch.getVersionId());
        EntityDetailDto entity = modelingService.getEntityDetail(batch.getModelKey(), batch.getTargetEntity());
        Map<String, Map<String, Object>> existingByCode = indexByCode(ruleEngineService.loadActiveMembers(entity, batch.getVersionId()));

        List<MdmStagingRow> rows = listStagingRows(batchId);
        String op = (operator != null && !operator.isBlank()) ? operator : batch.getCreatedBy();
        boolean anyMerged = false;

        for (MdmStagingRow sr : rows) {
            if (Boolean.TRUE.equals(sr.getManualSkipped()) || "SKIPPED".equals(sr.getImportStatus()) || "MERGED".equals(sr.getImportStatus())) {
                continue;
            }
            boolean eligible = "VALID".equals(sr.getImportStatus()) || (includeWarnings && "WARN".equals(sr.getImportStatus()));
            if (!eligible) continue;

            String action = sr.getResolvedAction() != null ? sr.getResolvedAction() : "CREATE";
            if ("NOOP_DELETE".equals(action)) {
                sr.setImportStatus("SKIPPED");
                stagingRowMapper.updateById(sr);
                continue;
            }
            if ("SOFT_DELETE".equals(action)) {
                Map<String, Object> target = existingByCode.get(normCode(sr.getMemberCode()));
                if (target != null && target.get(MdmConstants.FIELD_MEMBER_MUID) != null) {
                    explorerService.setMemberDeleted(
                            batch.getModelKey(), batch.getTargetEntity(), batch.getVersionId(),
                            String.valueOf(target.get(MdmConstants.FIELD_MEMBER_MUID)), true, op
                    );
                    sr.setImportStatus("MERGED");
                    stagingRowMapper.updateById(sr);
                    anyMerged = true;
                }
                continue;
            }

            Map<String, Object> payload = readJsonMap(sr.getCleanedPayload() != null ? sr.getCleanedPayload() : sr.getRawPayload());
            MemberSaveRequest saveReq = new MemberSaveRequest();
            saveReq.setMode("CREATE".equals(action) ? "CREATE" : "UPDATE");
            saveReq.setCode(sr.getMemberCode());
            saveReq.setName(sr.getMemberName());
            saveReq.setOperator(op);
            saveReq.setAttributes(payload);
            Map<String, Object> existing = existingByCode.get(normCode(sr.getMemberCode()));
            if (existing != null && existing.get(MdmConstants.FIELD_MEMBER_MUID) != null) {
                saveReq.setMuid(String.valueOf(existing.get(MdmConstants.FIELD_MEMBER_MUID)));
            }
            Map<String, Object> res = explorerService.saveMember(
                    batch.getModelKey(), batch.getTargetEntity(), batch.getVersionId(), saveReq
            );
            if (Boolean.TRUE.equals(res.get("saved"))) {
                sr.setImportStatus("MERGED");
                stagingRowMapper.updateById(sr);
                anyMerged = true;
            }
        }

        if (anyMerged) {
            batch.setMergedAt(LocalDateTime.now().format(TS_FMT));
        }
        recalcBatchStats(batch);
        return batchMapper.selectById(batchId);
    }

    @Transactional
    public void deleteBatch(String batchId) {
        MdmImportBatch batch = batchMapper.selectById(batchId);
        if (batch == null) {
            throw new MdmException(404, "导入批次不存在: " + batchId);
        }
        stagingRowMapper.delete(new LambdaQueryWrapper<MdmStagingRow>().eq(MdmStagingRow::getBatchId, batchId));
        batchMapper.deleteById(batchId);
    }

    public Map<String, String> generateStagingDdlAndSql(String modelKey, String entityKey, String batchNo) {
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        ddlService.syncStagingTable(entity, entity.getAttributes());
        String stgTable = ddlService.resolveStagingTableName(entity);
        StringBuilder ddl = new StringBuilder();
        ddl.append("-- 实体暂存表 DDL (PostgreSQL 17，系统已自动预创建)\n")
                .append("CREATE TABLE IF NOT EXISTS ").append(stgTable).append(" (\n")
                .append("    id              BIGSERIAL PRIMARY KEY,\n")
                .append("    batch_id        VARCHAR(64) NOT NULL,\n")
                .append("    import_type     INT NOT NULL DEFAULT 0, -- 0:UPSERT 1:CREATE 2:UPDATE 3:DELETE\n")
                .append("    import_status   VARCHAR(32) NOT NULL DEFAULT 'PENDING',\n")
                .append("    code            VARCHAR(128) NOT NULL,\n")
                .append("    name            VARCHAR(256),\n");
        List<String> cols = new ArrayList<>(List.of("batch_id", "import_type", "code", "name"));
        for (MdmAttribute a : entity.getAttributes()) {
            String col = ddlService.resolveColumnName(a);
            if (ddlService.isStagingReservedColumn(col)) continue;
            ddl.append("    ").append(col).append(" ").append(ddlService.mapPgType(a)).append(", -- ").append(a.getLabel()).append("\n");
            cols.add(col);
        }
        String batchIdxName = "idx_" + stgTable + "_batch_id";
        if (batchIdxName.length() > 63) {
            batchIdxName = batchIdxName.substring(0, 63);
        }
        ddl.append("    error_messages  JSONB,\n    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n);\n")
                .append("CREATE INDEX IF NOT EXISTS ").append(batchIdxName).append(" ON ").append(stgTable).append(" (batch_id);");

        String sampleBatch = (batchNo != null && !batchNo.isBlank()) ? batchNo.replace("'", "''") : "IMP-20261225-001";
        String insertSql = "-- import_type: 0=新增或更新 1=仅新增 2=仅更新 3=软删除\n" + "INSERT INTO " + stgTable + " (" + String.join(", ", cols) + ")\nVALUES ('"
                + sampleBatch + "', 0, 'SAMPLE-001', '示例成员'" + ", NULL".repeat(Math.max(0, cols.size() - 4)) + ");";
        return Map.of("stagingTableName", stgTable, "ddlSql", ddl.toString(), "insertSql", insertSql);
    }

    private void evaluateAndPopulateRow(
            MdmStagingRow sr,
            Map<String, Object> payload,
            ModelDetailDto model,
            EntityDetailDto entity,
            String versionId,
            List<Map<String, Object>> peers,
            Map<String, Map<String, Object>> existingByCode,
            Map<String, Set<String>> domainCache,
            Set<String> seenBatchCodes) {
        int impType = sr.getImportType() != null ? sr.getImportType() : 0;
        if (Boolean.TRUE.equals(sr.getManualSkipped())) {
            sr.setRawPayload(writeJson(payload));
            sr.setImportStatus("SKIPPED");
            sr.setErrorMessages("[]");
            sr.setWarningMessages("[]");
            return;
        }

        RuleEvalResultDto eval = ruleEngineService.evaluateRecord(model.getModelKey(), entity.getEntityKey(), versionId, payload, peers);
        Map<String, Object> cleaned = eval.getRecord();
        String code = String.valueOf(cleaned.getOrDefault(MdmConstants.FIELD_CODE, "")).trim();
        String name = String.valueOf(cleaned.getOrDefault(MdmConstants.FIELD_NAME, "")).trim();
        String norm = normCode(code);
        Map<String, Object> existing = existingByCode.get(norm);

        List<String> errMsgs = new ArrayList<>();
        List<String> warnMsgs = new ArrayList<>();
        List<Map<String, Object>> diffPreview = new ArrayList<>();

        if (code.isEmpty()) errMsgs.add("编码(Code)不能为空");
        if (!norm.isEmpty() && !seenBatchCodes.add(norm)) {
            errMsgs.add("批次内编码重复: " + code);
        }

        String resolvedAction;
        if (impType == 3) {
            if (existing == null) {
                resolvedAction = "NOOP_DELETE";
                warnMsgs.add("目标版本中未找到编码 [" + code + "]，合并时将跳过删除");
            } else {
                resolvedAction = "SOFT_DELETE";
                if (name.isEmpty()) name = String.valueOf(existing.getOrDefault(MdmConstants.FIELD_NAME, ""));
            }
        } else {
            if (impType == 1 && existing != null) {
                resolvedAction = "CREATE";
                errMsgs.add("ImportType=1 (仅新增)：目标版本已存在编码 [" + code + "]");
            } else if (impType == 2 && existing == null) {
                resolvedAction = "UPDATE";
                errMsgs.add("ImportType=2 (仅修改)：目标版本不存在编码 [" + code + "]");
            } else {
                resolvedAction = (existing != null) ? "UPDATE" : "CREATE";
            }
            if (name.isEmpty() && existing == null) {
                errMsgs.add("名称(Name)不能为空");
            }
            if (existing != null) {
                if (name.isEmpty()) {
                    name = String.valueOf(existing.getOrDefault(MdmConstants.FIELD_NAME, ""));
                    cleaned.put(MdmConstants.FIELD_NAME, name);
                }
                for (MdmAttribute a : entity.getAttributes()) {
                    if (cleaned.containsKey(a.getName())) {
                        String ov = existing.get(a.getName()) == null ? "" : String.valueOf(existing.get(a.getName()));
                        String nv = cleaned.get(a.getName()) == null ? "" : String.valueOf(cleaned.get(a.getName()));
                        if (!Objects.equals(ov, nv)) {
                            diffPreview.add(Map.of(
                                    "field", a.getName(),
                                    "label", a.getLabel() != null ? a.getLabel() : a.getName(),
                                    "oldValue", ov,
                                    "newValue", nv
                            ));
                        }
                    }
                }
            }

            // L1 校验（域引用存在性 + 必填）
            Map<String, Object> effectiveRow = existing != null ? mergeMaps(existing, cleaned) : cleaned;
            List<ValidationIssueDto> l1Issues = l1Checker.evaluate(effectiveRow, model, entity, Collections.emptyMap(), domainCache);
            for (ValidationIssueDto iss : l1Issues) {
                if (!errMsgs.contains(iss.getMessage())) errMsgs.add(iss.getMessage());
            }
            // L3 校验
            if (eval.getIssues() != null) {
                for (ValidationIssueDto iss : eval.getIssues()) {
                    if ("BLOCK".equalsIgnoreCase(iss.getSeverity())) {
                        if (!errMsgs.contains(iss.getMessage())) errMsgs.add(iss.getMessage());
                    } else {
                        if (!warnMsgs.contains(iss.getMessage())) warnMsgs.add(iss.getMessage());
                    }
                }
            }
        }

        sr.setMemberCode(code);
        sr.setMemberName(name);
        sr.setRawPayload(writeJson(payload));
        sr.setCleanedPayload(writeJson(cleaned));
        sr.setAutoFillChanges(writeJson(eval.getAutoFillChanges() != null ? eval.getAutoFillChanges() : List.of()));
        sr.setResolvedAction(resolvedAction);
        sr.setDiffPreview(writeJson(diffPreview));
        sr.setErrorMessages(writeJson(errMsgs));
        sr.setWarningMessages(writeJson(warnMsgs));
        if (!errMsgs.isEmpty()) {
            sr.setImportStatus("ERROR");
        } else if (!warnMsgs.isEmpty()) {
            sr.setImportStatus("WARN");
        } else {
            sr.setImportStatus("VALID");
        }
    }

    private void recalcBatchStats(MdmImportBatch batch) {
        List<MdmStagingRow> all = listStagingRows(batch.getId());
        int valid = 0, warn = 0, err = 0, skipped = 0, merged = 0;
        int creates = 0, updates = 0, deletes = 0;
        for (MdmStagingRow r : all) {
            String st = r.getImportStatus();
            if ("ERROR".equals(st)) err++;
            else if ("WARN".equals(st)) warn++;
            else if ("SKIPPED".equals(st)) skipped++;
            else if ("MERGED".equals(st)) merged++;
            else valid++;

            if ("CREATE".equals(r.getResolvedAction())) creates++;
            else if ("UPDATE".equals(r.getResolvedAction())) updates++;
            else if ("SOFT_DELETE".equals(r.getResolvedAction())) deletes++;
        }
        batch.setTotalCount(all.size());
        batch.setSuccessCount(valid + warn + merged);
        batch.setWarningCount(warn);
        batch.setErrorCount(err);
        batch.setSkippedCount(skipped);
        batch.setMergedCount(merged);
        batch.setCreateCount(creates);
        batch.setUpdateCount(updates);
        batch.setDeleteCount(deletes);

        if (all.isEmpty() && "AWAITING_DATA".equals(batch.getStatus())) {
            batchMapper.updateById(batch);
            return;
        }
        if (merged > 0 && merged + skipped >= all.size() && err == 0) {
            batch.setStatus("MERGED");
        } else if (merged > 0) {
            batch.setStatus("PARTIAL_MERGED");
        } else if (err > 0) {
            batch.setStatus("HAS_ERRORS");
        } else {
            batch.setStatus("VALIDATED");
        }
        batchMapper.updateById(batch);
    }

    // ==================== 订阅视图与下游消费 ====================

    public List<MdmSubscriptionView> listSubscriptionViews(String modelKey) {
        LambdaQueryWrapper<MdmSubscriptionView> qw = new LambdaQueryWrapper<>();
        if (modelKey != null && !modelKey.isBlank()) {
            qw.eq(MdmSubscriptionView::getModelKey, modelKey);
        }
        return subViewMapper.selectList(qw);
    }

    @Transactional
    public MdmSubscriptionView saveSubscriptionView(MdmSubscriptionView view) {
        if (view.getId() == null || view.getId().isBlank()) {
            view.setId("sub-" + UUID.randomUUID().toString().substring(0, 8));
        }
        view.setUpdatedAt(LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
        if (subViewMapper.selectById(view.getId()) == null) {
            subViewMapper.insert(view);
        } else {
            subViewMapper.updateById(view);
        }
        return view;
    }

    public Map<String, Object> querySubscriptionViewData(String viewCode) {
        return querySubscriptionViewData(viewCode, null);
    }

    public Map<String, Object> querySubscriptionViewData(String viewCode, String apiKey) {
        if (apiKey != null && !apiKey.isBlank()) {
            validateApiKey(apiKey, viewCode);
        }
        MdmSubscriptionView view = subViewMapper.selectOne(new LambdaQueryWrapper<MdmSubscriptionView>()
                .eq(MdmSubscriptionView::getViewCode, viewCode));
        if (view == null) {
            throw new MdmException(404, "订阅视图不存在: " + viewCode);
        }
        String resolvedVersionId = versionService.resolveVersionIdByFlag(view.getModelKey(), view.getVersionFlag());
        EntityDetailDto entity = modelingService.getEntityDetail(view.getModelKey(), view.getEntityKey());
        var allRows = ruleEngineService.loadActiveMembers(entity, resolvedVersionId);

        List<String> selectedFields = readJsonList(view.getFields());
        Set<String> maskedSet = new HashSet<>(readJsonList(view.getMaskedFields()));
        Map<String, MdmAttribute> attrByName = entity.getAttributes().stream()
                .collect(Collectors.toMap(MdmAttribute::getName, a -> a, (a, b) -> a));

        List<Object> projected = new ArrayList<>();
        for (Map<String, Object> row : allRows) {
            if (view.getRowFilter() != null && view.getRowFilter().contains("验证成功")) {
                if (!MdmConstants.VAL_SUCCEEDED.equals(row.get(MdmConstants.FIELD_VALIDATION_STATUS))) {
                    continue;
                }
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put(MdmConstants.FIELD_MEMBER_MUID, row.get(MdmConstants.FIELD_MEMBER_MUID));
            List<String> cols = selectedFields.isEmpty() ? new ArrayList<>(row.keySet()) : selectedFields;
            for (String f : cols) {
                Object val = row.get(f);
                MdmAttribute attr = attrByName.get(f);
                boolean confidentialDefaultMask = attr != null && "CONFIDENTIAL".equalsIgnoreCase(attr.getSecurityLevel());
                if (maskedSet.contains(f) || confidentialDefaultMask) {
                    String rule = attr != null
                            ? MaskingUtil.resolveEffectiveMaskRule(attr.getMaskRule(), attr.getDataType(), attr.getName())
                            : "amount";
                    val = MaskingUtil.maskValue(val, rule);
                }
                item.put(f, val);
            }
            projected.add(item);
        }

        return Map.of(
                "viewCode", view.getViewCode(),
                "viewName", view.getName(),
                "versionFlag", view.getVersionFlag(),
                "resolvedVersionId", resolvedVersionId,
                "total", projected.size(),
                "records", projected
        );
    }

    public List<MdmPushTarget> listPushTargets() {
        List<MdmPushTarget> list = pushTargetMapper.selectList(null);
        for (MdmPushTarget t : list) {
            populateMaskedSecret(t);
        }
        return list;
    }

    @Transactional
    public MdmPushTarget savePushTarget(MdmPushTarget target) {
        if (target.getId() == null || target.getId().isBlank()) {
            target.setId("push-" + UUID.randomUUID().toString().substring(0, 8));
        }
        if (target.getAuthType() == null || target.getAuthType().isBlank()) {
            target.setAuthType("NONE");
        }
        MdmPushTarget existing = pushTargetMapper.selectById(target.getId());
        if (target.getAuthSecret() != null && !target.getAuthSecret().isBlank()) {
            target.setAuthSecretCipher(cryptoService.encrypt(target.getAuthSecret().trim()));
        } else if (existing != null) {
            target.setAuthSecretCipher(existing.getAuthSecretCipher());
        }
        if (existing == null) {
            pushTargetMapper.insert(target);
        } else {
            pushTargetMapper.updateById(target);
        }
        populateMaskedSecret(target);
        target.setAuthSecret(null);
        return target;
    }

    @Transactional
    public MdmPushTarget triggerPush(String targetId) {
        MdmPushTarget target = pushTargetMapper.selectById(targetId);
        if (target == null) {
            throw new MdmException(404, "下游推送目标不存在: " + targetId);
        }
        if (target.getAuthSecretCipher() != null && !target.getAuthSecretCipher().isBlank()) {
            String decryptedSecret = cryptoService.decrypt(target.getAuthSecretCipher());
            log.debug("Push target [{}] decrypted auth secret (len={}) for protocol {}",
                    target.getName(), decryptedSecret != null ? decryptedSecret.length() : 0, target.getProtocol());
        }
        Map<String, Object> data = querySubscriptionViewData(target.getViewCode());
        int count = ((Number) data.getOrDefault("total", 0)).intValue();
        target.setLastStatus("SUCCESS");
        target.setLastPushTime(LocalDateTime.now().format(TS_FMT));
        target.setLastCount(count);
        pushTargetMapper.updateById(target);
        populateMaskedSecret(target);
        return target;
    }

    private void populateMaskedSecret(MdmPushTarget target) {
        if (target == null) return;
        if (target.getAuthSecretCipher() != null && !target.getAuthSecretCipher().isBlank()) {
            String plain = cryptoService.decrypt(target.getAuthSecretCipher());
            target.setAuthSecretMasked(MaskingUtil.maskSecret(plain));
        } else {
            target.setAuthSecretMasked(null);
        }
    }

    public List<MdmSubscriptionApiKey> listApiKeys() {
        return apiKeyMapper.selectList(new LambdaQueryWrapper<MdmSubscriptionApiKey>()
                .orderByDesc(MdmSubscriptionApiKey::getCreatedAt));
    }

    @Transactional
    public Map<String, Object> createApiKey(String consumerName, List<String> allowedViews) {
        if (consumerName == null || consumerName.isBlank()) {
            throw new MdmException(400, "消费方名称不能为空");
        }
        String randomPart = UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        String rawKey = "mdm_ak_live_" + randomPart;
        String prefix = rawKey.substring(0, 18) + "...";
        String hash = cryptoService.sha256Hex(rawKey);

        MdmSecurityContext ctx = MdmSecurityContextHolder.get();
        MdmSubscriptionApiKey entity = new MdmSubscriptionApiKey();
        entity.setId("ak-" + UUID.randomUUID().toString().substring(0, 8));
        entity.setConsumerName(consumerName.trim());
        entity.setKeyPrefix(prefix);
        entity.setKeyHash(hash);
        try {
            entity.setAllowedViews(objectMapper.writeValueAsString(allowedViews != null ? allowedViews : List.of()));
        } catch (Exception e) {
            entity.setAllowedViews("[]");
        }
        entity.setStatus("ACTIVE");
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
    public void revokeApiKey(String id) {
        MdmSubscriptionApiKey key = apiKeyMapper.selectById(id);
        if (key == null) {
            throw new MdmException(404, "API Key 不存在: " + id);
        }
        key.setStatus("REVOKED");
        apiKeyMapper.updateById(key);
        SecurityAuditRecorder recorder = auditRecorderProvider.getIfAvailable();
        if (recorder != null) {
            recorder.recordAudit(MdmSecurityContextHolder.get().getUsername(), "API_KEY_REVOKE", id,
                    "吊销消费方 [" + key.getConsumerName() + "] 的订阅 API Key");
        }
    }

    public MdmSubscriptionApiKey validateApiKey(String rawKey, String viewCode) {
        if (rawKey == null || rawKey.isBlank()) {
            throw new MdmException(401, "缺少有效的订阅 API Key");
        }
        String hash = cryptoService.sha256Hex(rawKey.trim());
        MdmSubscriptionApiKey key = apiKeyMapper.selectOne(new LambdaQueryWrapper<MdmSubscriptionApiKey>()
                .eq(MdmSubscriptionApiKey::getKeyHash, hash));
        if (key == null || !"ACTIVE".equalsIgnoreCase(key.getStatus())) {
            throw new MdmException(401, "无效或已吊销的订阅 API Key");
        }
        List<String> allowed = readJsonList(key.getAllowedViews());
        if (!allowed.isEmpty() && viewCode != null && !allowed.contains(viewCode)) {
            throw new MdmException(403, "该 API Key 无权访问订阅视图: " + viewCode);
        }
        key.setLastUsedAt(LocalDateTime.now());
        apiKeyMapper.updateById(key);
        return key;
    }

    private List<Map<String, Object>> parseExcelRows(MultipartFile file) {
        List<Map<String, Object>> result = new ArrayList<>();
        try {
            EasyExcel.read(file.getInputStream(), new AnalysisEventListener<Map<Integer, String>>() {
                private Map<Integer, String> headers = new HashMap<>();

                @Override
                public void invokeHeadMap(Map<Integer, String> headMap, AnalysisContext context) {
                    this.headers = headMap;
                }

                @Override
                public void invoke(Map<Integer, String> data, AnalysisContext context) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    data.forEach((colIdx, val) -> {
                        String key = headers.getOrDefault(colIdx, "col_" + colIdx);
                        if (key != null && !key.isBlank()) {
                            row.put(key.trim(), val);
                        }
                    });
                    result.add(row);
                }

                @Override
                public void doAfterAllAnalysed(AnalysisContext context) {}
            }).sheet().doRead();
        } catch (IOException e) {
            throw new MdmException(400, "解析导入文件失败: " + e.getMessage());
        }
        return result;
    }

    private Map<String, Map<String, Object>> indexByCode(List<Map<String, Object>> rows) {
        Map<String, Map<String, Object>> map = new HashMap<>();
        for (Map<String, Object> r : rows) {
            String k = normCode(String.valueOf(r.getOrDefault(MdmConstants.FIELD_CODE, "")));
            if (!k.isEmpty()) map.put(k, r);
        }
        return map;
    }

    private String normalizeImportMethod(String importMethod) {
        if (importMethod == null || importMethod.isBlank()) {
            return "EXCEL";
        }
        String upper = importMethod.trim().toUpperCase(Locale.ROOT);
        return switch (upper) {
            case "FILE", "EXCEL" -> "EXCEL";
            case "ETL", "STAGING" -> "STAGING";
            case "API" -> "API";
            default -> upper;
        };
    }

    private String defaultSourceLabel(String method) {
        return switch (method) {
            case "STAGING" -> "暂存表导入";
            case "API" -> "API JSON导入";
            default -> "Excel文件导入";
        };
    }

    private String generateUniqueBatchNo() {
        String datePart = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        Random rnd = new Random();
        for (int i = 0; i < 20; i++) {
            String candidate = "IMP-" + datePart + "-" + String.format("%04d", rnd.nextInt(9000) + 1000);
            Long exists = batchMapper.selectCount(new LambdaQueryWrapper<MdmImportBatch>().eq(MdmImportBatch::getBatchNo, candidate));
            if (exists == null || exists == 0) {
                return candidate;
            }
        }
        return "IMP-" + datePart + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
    }

    private String normCode(String code) {
        return code == null ? "" : code.trim().toUpperCase(Locale.ROOT);
    }

    private int parseImportType(Map<String, Object> raw, int fallback) {
        Object v = raw.getOrDefault("importType", raw.get("import_type"));
        if (v == null) return fallback;
        try {
            int n = Integer.parseInt(String.valueOf(v).trim());
            return (n >= 0 && n <= 3) ? n : fallback;
        } catch (Exception e) {
            return fallback;
        }
    }

    private Map<String, Object> stripControlFields(Map<String, Object> raw) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (raw == null) return out;
        for (Map.Entry<String, Object> e : raw.entrySet()) {
            if (!"importType".equals(e.getKey()) && !"import_type".equals(e.getKey())) {
                out.put(e.getKey(), e.getValue());
            }
        }
        return out;
    }

    private Map<String, Object> mergeMaps(Map<String, Object> base, Map<String, Object> override) {
        Map<String, Object> merged = new LinkedHashMap<>(base);
        merged.putAll(override);
        return merged;
    }

    private String writeJson(Object obj) {
        try {
            return objectMapper.writeValueAsString(obj);
        } catch (Exception e) {
            return "[]";
        }
    }

    private Map<String, Object> readJsonMap(String json) {
        if (json == null || json.isBlank()) return new LinkedHashMap<>();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }

    private List<String> readJsonList(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }
}
