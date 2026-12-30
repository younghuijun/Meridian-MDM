package com.enterprise.mdm.rule.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.util.CryptoService;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.cache.AviatorSandbox;
import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.cache.RuleCacheManager;
import com.enterprise.mdm.rule.dto.AutoFillChangeDto;
import com.enterprise.mdm.rule.dto.DryRunReportDto;
import com.enterprise.mdm.rule.dto.RuleEvalResultDto;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.enterprise.mdm.rule.liteflow.RulePipelineContext;
import com.enterprise.mdm.rule.mapper.MdmBusinessRuleMapper;
import com.enterprise.mdm.rule.mapper.MdmRuleSetVersionMapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.yomahub.liteflow.core.FlowExecutor;
import com.yomahub.liteflow.flow.LiteflowResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class RuleEngineService {

    private final MdmBusinessRuleMapper ruleMapper;
    private final MdmRuleSetVersionMapper ruleSetVersionMapper;
    private final RuleCacheManager ruleCacheManager;
    private final RuleCompilerService ruleCompilerService;
    private final AviatorSandbox aviatorSandbox;
    private final FlowExecutor flowExecutor;
    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final CryptoService cryptoService;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public List<MdmBusinessRule> listRules(String modelKey, String entityKey) {
        return listRules(modelKey, entityKey, null, null, null);
    }

    public List<MdmBusinessRule> listRules(
            String modelKey,
            String entityKey,
            String dimension,
            String status,
            String granularity) {
        LambdaQueryWrapper<MdmBusinessRule> qw = new LambdaQueryWrapper<MdmBusinessRule>()
                .eq(MdmBusinessRule::getIsDeleted, false);
        if (modelKey != null && !modelKey.isBlank()) {
            qw.eq(MdmBusinessRule::getModelKey, modelKey);
        }
        if (entityKey != null && !entityKey.isBlank()) {
            qw.eq(MdmBusinessRule::getEntityKey, entityKey);
        }
        if (dimension != null && !dimension.isBlank() && !"all".equalsIgnoreCase(dimension)) {
            qw.eq(MdmBusinessRule::getDimension, dimension);
        }
        if (status != null && !status.isBlank() && !"all".equalsIgnoreCase(status)) {
            qw.eq(MdmBusinessRule::getStatus, status);
        }
        if (granularity != null && !granularity.isBlank() && !"all".equalsIgnoreCase(granularity)) {
            qw.eq(MdmBusinessRule::getGranularity, granularity);
        }
        qw.orderByAsc(MdmBusinessRule::getPriority).orderByAsc(MdmBusinessRule::getId);
        return ruleMapper.selectList(qw);
    }

    @Transactional
    public MdmBusinessRule saveRule(MdmBusinessRule req) {
        if (req.getAviatorExpr() != null && !req.getAviatorExpr().isBlank()) {
            try {
                aviatorSandbox.validateSyntax(req.getAviatorExpr());
            } catch (Exception e) {
                throw new MdmException(400, "Aviator 表达式语法错误: " + e.getMessage());
            }
        }

        // 自动补全推导元数据（pattern / dimension / granularity / jsonLogicAst）
        req.setPattern(ruleCompilerService.detectPattern(req));
        req.setDimension(ruleCompilerService.detectDimension(req));
        req.setGranularity(ruleCompilerService.detectGranularity(req));
        if (req.getJsonLogicAst() == null || req.getJsonLogicAst().isBlank()) {
            try {
                req.setJsonLogicAst(objectMapper.writeValueAsString(ruleCompilerService.compileJsonLogicAst(req)));
            } catch (Exception ignored) {}
        }

        MdmBusinessRule existing = (req.getId() != null && !req.getId().isBlank())
                ? ruleMapper.selectById(req.getId()) : null;

        if (existing == null) {
            if (req.getId() == null || req.getId().isBlank()) {
                String prefix = req.getModelKey() != null && req.getModelKey().length() >= 3
                        ? req.getModelKey().substring(0, 3).toUpperCase(Locale.ROOT)
                        : "MDM";
                req.setId("BR-" + prefix + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT));
            }
            if (req.getPriority() == null) req.setPriority(10);
            if (req.getTriggerTiming() == null) req.setTriggerTiming("BEFORE_SAVE");
            if (req.getActionType() == null) req.setActionType("BLOCK");
            if (req.getEnabled() == null) req.setEnabled(true);
            if (req.getStatus() == null) req.setStatus("Published");
            if (req.getViolationCount() == null) req.setViolationCount(0);
            req.setRuleVersion(1);
            req.setIsDeleted(false);
            req.setUpdatedAt(LocalDateTime.now());
            ruleMapper.insert(req);
            bumpAndReload(req.getModelKey(), req.getEntityKey());
            return req;
        } else {
            req.setRuleVersion((existing.getRuleVersion() != null ? existing.getRuleVersion() : 1) + 1);
            req.setIsDeleted(false);
            req.setUpdatedAt(LocalDateTime.now());
            ruleMapper.updateById(req);
            bumpAndReload(req.getModelKey(), req.getEntityKey());
            return ruleMapper.selectById(req.getId());
        }
    }

    @Transactional
    public MdmBusinessRule cloneRule(String ruleId) {
        MdmBusinessRule src = ruleMapper.selectById(ruleId);
        if (src == null || Boolean.TRUE.equals(src.getIsDeleted())) {
            throw new MdmException(404, "规则不存在: " + ruleId);
        }
        MdmBusinessRule copy = new MdmBusinessRule();
        copy.setId(null);
        copy.setModelKey(src.getModelKey());
        copy.setEntityKey(src.getEntityKey());
        copy.setName(src.getName() + " (副本)");
        copy.setPriority((src.getPriority() != null ? src.getPriority() : 1) + 1);
        copy.setTriggerTiming(src.getTriggerTiming());
        copy.setDimension(src.getDimension());
        copy.setPattern(src.getPattern());
        copy.setGranularity(src.getGranularity());
        copy.setConditionField(src.getConditionField());
        copy.setConditionOp(src.getConditionOp());
        copy.setConditionValue(src.getConditionValue());
        copy.setConditionTree(src.getConditionTree());
        copy.setJsonLogicAst(src.getJsonLogicAst());
        copy.setAviatorExpr(src.getAviatorExpr());
        copy.setActionType(src.getActionType());
        copy.setActionField(src.getActionField());
        copy.setActionFields(src.getActionFields());
        copy.setActionMessage(src.getActionMessage());
        copy.setUniquenessConfig(src.getUniquenessConfig());
        copy.setAssertionConfig(src.getAssertionConfig());
        copy.setConditionalAssertion(src.getConditionalAssertion());
        copy.setAutoFillConfig(src.getAutoFillConfig());
        copy.setEnabled(false);
        copy.setStatus("Draft");
        copy.setViolationCount(0);
        return saveRule(copy);
    }

    @Transactional
    public void softDeleteRule(String ruleId) {
        MdmBusinessRule rule = ruleMapper.selectById(ruleId);
        if (rule == null) {
            throw new MdmException(404, "规则不存在: " + ruleId);
        }
        rule.setIsDeleted(true);
        rule.setEnabled(false);
        rule.setStatus("Disabled");
        rule.setUpdatedAt(LocalDateTime.now());
        ruleMapper.updateById(rule);
        bumpAndReload(rule.getModelKey(), rule.getEntityKey());
    }

    @Transactional
    public MdmBusinessRule toggleRuleStatus(String ruleId, String status, Boolean enabled) {
        return toggleRuleStatus(ruleId, status, enabled, null);
    }

    @Transactional
    public MdmBusinessRule toggleRuleStatus(String ruleId, String status, Boolean enabled, Integer violationCount) {
        MdmBusinessRule rule = ruleMapper.selectById(ruleId);
        if (rule == null || Boolean.TRUE.equals(rule.getIsDeleted())) {
            throw new MdmException(404, "规则不存在: " + ruleId);
        }
        if (status != null) rule.setStatus(status);
        if (enabled != null) rule.setEnabled(enabled);
        if (violationCount != null) rule.setViolationCount(violationCount);
        rule.setUpdatedAt(LocalDateTime.now());
        ruleMapper.updateById(rule);
        bumpAndReload(rule.getModelKey(), rule.getEntityKey());
        return rule;
    }

    public void bumpAndReload(String modelKey, String entityKey) {
        if (modelKey != null && entityKey != null) {
            ruleSetVersionMapper.bumpVersion(modelKey, entityKey);
            jdbcTemplate.update(
                    "UPDATE mdm_model_version SET validation_status = 'Awaiting Revalidation', allow_commit = FALSE " +
                            "WHERE model_key = ? AND status <> 'Committed' AND validation_status IN ('Succeeded', 'Failed')",
                    modelKey
            );
            if (TransactionSynchronizationManager.isActualTransactionActive()) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCommit() {
                        ruleCacheManager.broadcastReload(modelKey, entityKey);
                    }
                });
            } else {
                ruleCacheManager.broadcastReload(modelKey, entityKey);
            }
        }
    }

    /**
     * 使用 LiteFlow 管道对单条记录执行自动补齐 + 动态业务规则校验
     */
    public RuleEvalResultDto evaluateRecord(
            String modelKey,
            String entityKey,
            String versionId,
            Map<String, Object> record,
            List<Map<String, Object>> peerRecords) {
        List<CompiledRule> rules = ruleCacheManager.getActiveRules(modelKey, entityKey);
        return executePipeline(modelKey, entityKey, versionId, record, peerRecords, rules);
    }

    /**
     * 单条样本试跑（支持沙箱测试全部已发布规则，或针对未保存的草稿规则/伴生用例单独试跑）
     */
    public Map<String, Object> testSample(
            String modelKey,
            String entityKey,
            String versionId,
            Map<String, Object> record,
            MdmBusinessRule draftRule) {
        String resolvedVer = resolveVersionId(modelKey, versionId);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        List<Map<String, Object>> peers = loadActiveMembers(entity, resolvedVer);

        List<CompiledRule> targetRules;
        if (draftRule != null) {
            if (draftRule.getModelKey() == null) draftRule.setModelKey(modelKey);
            if (draftRule.getEntityKey() == null) draftRule.setEntityKey(entityKey);
            targetRules = List.of(ruleCacheManager.compileSingle(draftRule));
        } else {
            targetRules = ruleCacheManager.getActiveRules(modelKey, entityKey);
        }

        RuleEvalResultDto eval = executePipeline(modelKey, entityKey, resolvedVer, record, peers, targetRules);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("evaluatedCount", targetRules.size());
        out.put("validationStatus", eval.getValidationStatus());
        out.put("blockCount", eval.getBlockCount());
        out.put("warnCount", eval.getWarnCount());
        out.put("record", eval.getRecord());
        out.put("issues", eval.getIssues());
        out.put("autoFillChanges", eval.getAutoFillChanges());
        return out;
    }

    public RuleEvalResultDto executePipeline(
            String modelKey,
            String entityKey,
            String versionId,
            Map<String, Object> record,
            List<Map<String, Object>> peerRecords,
            List<CompiledRule> rules) {
        Map<String, Object> working = new LinkedHashMap<>(record);
        RulePipelineContext ctx = new RulePipelineContext();
        ctx.setModelKey(modelKey);
        ctx.setEntityKey(entityKey);
        ctx.setVersionId(versionId);
        ctx.setRecord(working);
        ctx.setPeerRecords(peerRecords);
        ctx.setRules(rules);

        LiteflowResponse response = flowExecutor.execute2Resp("mdm_rule_pipeline", null, ctx);
        if (!response.isSuccess()) {
            log.error("LiteFlow rule pipeline failed", response.getCause());
            throw new MdmException(500, "规则编排执行异常: " + (response.getCause() != null ? response.getCause().getMessage() : "unknown"));
        }

        RuleEvalResultDto result = new RuleEvalResultDto();
        result.setRecord(working);
        result.setIssues(ctx.getIssues());
        result.setAutoFillChanges(ctx.getAutoFillChanges());
        result.setBlockCount(ctx.getBlockCount());
        result.setWarnCount(ctx.getWarnCount());
        result.setValidationStatus(ctx.getValidationStatus());
        return result;
    }

    /**
     * 对存量黄金数据执行单条规则试跑 (Dry-Run)：兼容模式 A/B/C 违规检测与模式 D 自动补齐影响面测算
     */
    public DryRunReportDto dryRunRule(MdmBusinessRule draftRule, String versionId) {
        if (draftRule.getAviatorExpr() != null && !draftRule.getAviatorExpr().isBlank()) {
            aviatorSandbox.validateSyntax(draftRule.getAviatorExpr());
        }
        String resolvedVer = resolveVersionId(draftRule.getModelKey(), versionId);
        CompiledRule compiled = ruleCacheManager.compileSingle(draftRule);
        EntityDetailDto entity = modelingService.getEntityDetail(draftRule.getModelKey(), draftRule.getEntityKey());
        List<Map<String, Object>> allRows = loadActiveMembers(entity, resolvedVer);

        boolean isAutoFill = "AUTO_FILL".equalsIgnoreCase(compiled.getResolvedPattern());

        DryRunReportDto report = new DryRunReportDto();
        report.setRuleId(draftRule.getId());
        report.setRuleName(draftRule.getName());
        report.setPattern(compiled.getResolvedPattern());
        report.setAutoFill(isAutoFill);
        report.setTotalScanned(allRows.size());

        Set<String> affectedMuids = new LinkedHashSet<>();
        for (Map<String, Object> row : allRows) {
            RuleEvalResultDto res = executePipeline(
                    draftRule.getModelKey(), draftRule.getEntityKey(), resolvedVer, row, allRows, List.of(compiled)
            );
            String muid = String.valueOf(row.get(MdmConstants.FIELD_MEMBER_MUID));
            String code = String.valueOf(row.get(MdmConstants.FIELD_CODE));
            String name = String.valueOf(row.get(MdmConstants.FIELD_NAME));

            if (isAutoFill) {
                for (AutoFillChangeDto chg : res.getAutoFillChanges()) {
                    affectedMuids.add(muid);
                    DryRunReportDto.HitRow hit = new DryRunReportDto.HitRow();
                    hit.setMuid(muid);
                    hit.setCode(code);
                    hit.setName(name);
                    hit.setSeverity("AUTO_FILL");
                    hit.setField(chg.getField());
                    hit.setCurrentValue(chg.getOldValue());
                    hit.setNewValue(chg.getNewValue());
                    hit.setMessage(draftRule.getActionMessage() != null ? draftRule.getActionMessage() : "将自动补齐/清洗字段 " + chg.getField());
                    report.getHits().add(hit);
                }
            } else {
                for (ValidationIssueDto issue : res.getIssues()) {
                    affectedMuids.add(muid);
                    DryRunReportDto.HitRow hit = new DryRunReportDto.HitRow();
                    hit.setMuid(muid);
                    hit.setCode(code);
                    hit.setName(name);
                    hit.setSeverity(issue.getSeverity());
                    hit.setField(issue.getField());
                    hit.setCurrentValue(issue.getCurrentValue());
                    hit.setMessage(issue.getMessage());
                    report.getHits().add(hit);
                }
            }
        }
        report.setHitCount(report.getHits().size());
        report.setAffectedMemberCount(affectedMuids.size());
        return report;
    }

    /**
     * 对指定实体版本的全部有效成员重新执行全量规则扫描（模式 D 自动清洗回写 + 模式 A/B/C 校验 + 回写各规则存量违规计数）
     */
    @Transactional
    public Map<String, Object> revalidateEntityVersion(String modelKey, String entityKey, String versionId) {
        String resolvedVer = resolveVersionId(modelKey, versionId);
        EntityDetailDto entity = modelingService.getEntityDetail(modelKey, entityKey);
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        List<Map<String, Object>> allRows = loadActiveMembers(entity, resolvedVer);
        List<CompiledRule> rules = ruleCacheManager.getActiveRules(modelKey, entityKey);

        Map<String, MdmAttribute> attrByName = new HashMap<>();
        for (MdmAttribute a : entity.getAttributes()) {
            attrByName.put(a.getName(), a);
        }

        Map<String, Integer> ruleHitCounts = new LinkedHashMap<>();
        int succeeded = 0, warned = 0, failed = 0, autoCleanedCount = 0;

        for (Map<String, Object> row : allRows) {
            RuleEvalResultDto res = executePipeline(modelKey, entityKey, resolvedVer, row, allRows, rules);
            String status = res.getValidationStatus();
            if (MdmConstants.VAL_SUCCEEDED.equals(status)) succeeded++;
            else if (MdmConstants.VAL_WARN.equals(status)) warned++;
            else failed++;

            for (ValidationIssueDto iss : res.getIssues()) {
                if (iss.getRuleId() != null) {
                    ruleHitCounts.merge(iss.getRuleId(), 1, Integer::sum);
                }
            }

            List<String> setClauses = new ArrayList<>();
            List<Object> params = new ArrayList<>();
            setClauses.add("validation_status = ?");
            params.add(status);
            setClauses.add("validation_issues = ?::jsonb");
            try {
                params.add(objectMapper.writeValueAsString(res.getIssues()));
            } catch (Exception e) {
                throw new MdmException(500, "序列化校验结果失败: " + e.getMessage());
            }

            // 回写模式 D 自动清洗/补齐字段到物理表
            if (res.getAutoFillChanges() != null && !res.getAutoFillChanges().isEmpty()) {
                autoCleanedCount++;
                Set<String> updatedCols = new HashSet<>();
                for (AutoFillChangeDto chg : res.getAutoFillChanges()) {
                    String f = chg.getField();
                    Object newVal = res.getRecord().get(f);
                    if (MdmConstants.FIELD_CODE.equals(f) && updatedCols.add("code")) {
                        setClauses.add("code = ?");
                        params.add(newVal == null ? "" : String.valueOf(newVal));
                    } else if (MdmConstants.FIELD_NAME.equals(f) && updatedCols.add("name")) {
                        setClauses.add("name = ?");
                        params.add(newVal == null ? "" : String.valueOf(newVal));
                    } else {
                        MdmAttribute attr = attrByName.get(f);
                        if (attr != null) {
                            String col = ddlService.resolveColumnName(attr);
                            if (!ddlService.isSystemReservedColumn(col) && updatedCols.add(col)) {
                                setClauses.add(col + " = ?");
                                params.add(convertVal(newVal, attr));
                            }
                        }
                    }
                }
            }

            params.add(resolvedVer);
            params.add(row.get(MdmConstants.FIELD_MEMBER_MUID));
            jdbcTemplate.update(
                    "UPDATE " + table + " SET " + String.join(", ", setClauses) + " WHERE version_id = ? AND muid = ?",
                    params.toArray()
            );
        }

        // 同步回写每条规则的存量违规计数
        List<MdmBusinessRule> entityRules = listRules(modelKey, entityKey);
        for (MdmBusinessRule r : entityRules) {
            int cnt = ruleHitCounts.getOrDefault(r.getId(), 0);
            if (!Objects.equals(r.getViolationCount(), cnt)) {
                r.setViolationCount(cnt);
                ruleMapper.updateById(r);
            }
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("versionId", resolvedVer);
        summary.put("activeRuleCount", rules.size());
        summary.put("total", allRows.size());
        summary.put("succeeded", succeeded);
        summary.put("warned", warned);
        summary.put("failed", failed);
        summary.put("autoCleanedCount", autoCleanedCount);
        summary.put("ruleHitCounts", ruleHitCounts);
        return summary;
    }

    public String resolveVersionId(String modelKey, String versionId) {
        if (versionId != null && !versionId.isBlank()) return versionId;
        List<String> ids = jdbcTemplate.queryForList(
                "SELECT version_id FROM mdm_version_flag WHERE model_key = ? AND flag_name = 'Current' LIMIT 1",
                String.class, modelKey
        );
        if (!ids.isEmpty()) return ids.get(0);
        List<String> anyVer = jdbcTemplate.queryForList(
                "SELECT id FROM mdm_model_version WHERE model_key = ? ORDER BY created_at DESC LIMIT 1",
                String.class, modelKey
        );
        if (!anyVer.isEmpty()) return anyVer.get(0);
        throw new MdmException(404, "模型 [" + modelKey + "] 暂无可用版本");
    }

    public List<Map<String, Object>> loadActiveMembers(EntityDetailDto entity, String versionId) {
        String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
        List<Map<String, Object>> dbRows = jdbcTemplate.queryForList(
                "SELECT * FROM " + table + " WHERE version_id = ? AND is_deleted = FALSE ORDER BY id ASC",
                versionId
        );
        Map<String, MdmAttribute> colToAttrObj = new HashMap<>();
        for (MdmAttribute a : entity.getAttributes()) {
            colToAttrObj.put(ddlService.resolveColumnName(a), a);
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
            mapped.put(MdmConstants.FIELD_IS_DELETED, r.get("is_deleted"));
            for (Map.Entry<String, Object> entry : r.entrySet()) {
                MdmAttribute attr = colToAttrObj.get(entry.getKey().toLowerCase(Locale.ROOT));
                if (attr != null && !mapped.containsKey(attr.getName())) {
                    Object val = entry.getValue();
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

    private Object convertVal(Object val, MdmAttribute attr) {
        if (val == null) return null;
        if ("Number".equalsIgnoreCase(attr.getDataType())) {
            String s = String.valueOf(val).trim();
            return s.isEmpty() ? null : new BigDecimal(s);
        }
        return String.valueOf(val);
    }
}
