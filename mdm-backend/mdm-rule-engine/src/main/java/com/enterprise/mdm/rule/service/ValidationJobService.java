package com.enterprise.mdm.rule.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.cache.RuleCacheManager;
import com.enterprise.mdm.rule.dto.AutoFillChangeDto;
import com.enterprise.mdm.rule.dto.RuleEvalResultDto;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import com.enterprise.mdm.rule.dto.ValidationJobRequest;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.enterprise.mdm.rule.entity.MdmValidationJob;
import com.enterprise.mdm.rule.mapper.MdmBusinessRuleMapper;
import com.enterprise.mdm.rule.mapper.MdmValidationJobMapper;
import com.enterprise.mdm.rule.spi.AutoFillRuleProcessor;
import com.enterprise.mdm.rule.spi.ValidationL1Checker;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * 统一全量业务规则校验作业服务：支持 MODEL（按域引用依赖拓扑序）/ ENTITY / MEMBERS 三种粒度，
 * 严格遵循版本状态矩阵（Open / Locked / Committed）与两阶段流水线（Phase 1 模式 D 清洗 + _tr 审计 -> Phase 2 L1+L3 全量校验）
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ValidationJobService {

    private static final DateTimeFormatter TS_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final RuleEngineService ruleEngineService;
    private final RuleCacheManager ruleCacheManager;
    private final AutoFillRuleProcessor autoFillRuleProcessor;
    private final ValidationL1Checker l1Checker;
    private final MdmBusinessRuleMapper ruleMapper;
    private final MdmValidationJobMapper jobMapper;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public List<MdmValidationJob> listJobs(String modelKey, String versionId, String entityKey) {
        LambdaQueryWrapper<MdmValidationJob> qw = new LambdaQueryWrapper<>();
        if (modelKey != null && !modelKey.isBlank()) {
            qw.eq(MdmValidationJob::getModelKey, modelKey);
        }
        if (versionId != null && !versionId.isBlank()) {
            qw.eq(MdmValidationJob::getVersionId, versionId);
        }
        if (entityKey != null && !entityKey.isBlank()) {
            qw.eq(MdmValidationJob::getTargetEntityKey, entityKey);
        }
        qw.orderByDesc(MdmValidationJob::getCreatedAt).last("LIMIT 50");
        return jobMapper.selectList(qw);
    }

    public MdmValidationJob getJob(String jobId) {
        MdmValidationJob job = jobMapper.selectById(jobId);
        if (job == null) {
            throw new MdmException(404, "校验作业不存在: " + jobId);
        }
        return job;
    }

    @Transactional
    public MdmValidationJob executeJob(ValidationJobRequest req) {
        long startNs = System.nanoTime();
        String modelKey = req.getModelKey();
        if (modelKey == null || modelKey.isBlank()) {
            throw new MdmException(400, "modelKey 不能为空");
        }
        String scope = (req.getScope() == null || req.getScope().isBlank())
                ? "ENTITY" : req.getScope().trim().toUpperCase(Locale.ROOT);
        boolean includeL1 = !Boolean.FALSE.equals(req.getIncludeL1());
        boolean requestedAutoFill = Boolean.TRUE.equals(req.getApplyAutoFill());
        String operator = (req.getOperator() != null && !req.getOperator().isBlank()) ? req.getOperator() : "张明远";

        ModelDetailDto model = modelingService.getModelDetail(modelKey);
        String resolvedVerId = ruleEngineService.resolveVersionId(modelKey, req.getVersionId());
        Map<String, Object> versionRow = loadVersionRow(resolvedVerId);
        String versionName = String.valueOf(versionRow.getOrDefault("name", resolvedVerId));
        String versionStatus = String.valueOf(versionRow.getOrDefault("status", "Open"));

        boolean readOnlyDryRun = "Committed".equalsIgnoreCase(versionStatus);
        boolean effectiveApplyAutoFill = "Open".equalsIgnoreCase(versionStatus) && requestedAutoFill;
        Set<String> targetMuidSet = (req.getMemberMuids() != null && !req.getMemberMuids().isEmpty())
                ? new HashSet<>(req.getMemberMuids()) : null;

        // 1. 确定目标实体执行序列
        List<EntityDetailDto> targetEntities;
        if ("MODEL".equals(scope)) {
            targetEntities = sortEntitiesByDependency(model.getEntities());
        } else {
            String ek = req.getEntityKey();
            EntityDetailDto ent = (ek != null && !ek.isBlank())
                    ? modelingService.getEntityDetail(modelKey, ek)
                    : model.getEntities().get(0);
            targetEntities = List.of(ent);
        }

        String currentFlagVersionId = resolveCurrentFlagVersionId(modelKey);
        boolean isCurrentVersion = currentFlagVersionId == null || currentFlagVersionId.equals(resolvedVerId);

        List<Map<String, Object>> entitySummaries = new ArrayList<>();
        Map<String, Map<String, Object>> ruleSummaryMap = new LinkedHashMap<>();
        Map<String, Set<String>> ruleAffectedMembers = new HashMap<>();
        List<Map<String, Object>> hitMembers = new ArrayList<>();

        int totalMembers = 0;
        int totalSucceeded = 0;
        int totalWarned = 0;
        int totalFailed = 0;
        int totalAutoCleaned = 0;
        int totalAutoFillSuggestions = 0;
        String executedAt = LocalDateTime.now().format(TS_FMT);

        for (int idx = 0; idx < targetEntities.size(); idx++) {
            EntityDetailDto entity = targetEntities.get(idx);
            String entityKey = entity.getEntityKey();
            String entityCnShort = entity.getCnName() != null ? entity.getCnName().split(" \\(")[0] : entityKey;
            String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
            String trTable = IdentifierValidator.requireSafeIdentifier(table + "_tr", "事务表");

            List<Map<String, Object>> allRows = ruleEngineService.loadActiveMembers(entity, resolvedVerId);
            List<CompiledRule> activeRules = ruleCacheManager.getActiveRules(modelKey, entityKey);
            List<CompiledRule> validationOnlyRules = activeRules.stream()
                    .filter(cr -> !"AUTO_FILL".equalsIgnoreCase(cr.getResolvedPattern()))
                    .toList();

            Map<String, MdmAttribute> attrByName = new LinkedHashMap<>();
            for (MdmAttribute a : entity.getAttributes()) {
                attrByName.put(a.getName(), a);
            }

            // 预收集同版本有效 Code 集合，防模式 D 清洗撞唯一键
            Set<String> existingCodes = new HashSet<>();
            for (Map<String, Object> r : allRows) {
                existingCodes.add(String.valueOf(r.getOrDefault(MdmConstants.FIELD_CODE, "")).trim().toUpperCase(Locale.ROOT));
            }

            // =================== Phase 1: 模式 D 自动补齐与清洗 ===================
            Map<String, List<AutoFillChangeDto>> memberAutoFillMap = new HashMap<>();
            Map<String, String> codeCollisionMap = new HashMap<>();
            int entityAutoCleaned = 0;
            int entityAutoFillSuggestions = 0;

            for (Map<String, Object> row : allRows) {
                String muid = String.valueOf(row.get(MdmConstants.FIELD_MEMBER_MUID));
                if ("MEMBERS".equals(scope) && targetMuidSet != null && !targetMuidSet.contains(muid)) {
                    continue;
                }
                Map<String, Object> snapshotBefore = new LinkedHashMap<>(row);
                Map<String, Object> workingCopy = new LinkedHashMap<>(row);
                List<AutoFillChangeDto> changes = autoFillRuleProcessor.applyAutoFill(
                        activeRules, workingCopy, modelKey, entityKey, resolvedVerId
                );
                if (changes.isEmpty()) continue;

                memberAutoFillMap.put(muid, changes);
                if (!effectiveApplyAutoFill) {
                    entityAutoFillSuggestions++;
                    continue;
                }

                String oldCodeKey = String.valueOf(row.getOrDefault(MdmConstants.FIELD_CODE, "")).trim().toUpperCase(Locale.ROOT);
                String newCodeKey = String.valueOf(workingCopy.getOrDefault(MdmConstants.FIELD_CODE, "")).trim().toUpperCase(Locale.ROOT);
                if (!newCodeKey.equals(oldCodeKey) && existingCodes.contains(newCodeKey)) {
                    codeCollisionMap.put(muid, "模式 D 自动清洗拟将编码改为「" + workingCopy.get(MdmConstants.FIELD_CODE) + "」，但与同版本已有编码冲突，已跳过自动改写");
                    continue;
                }
                if (!newCodeKey.equals(oldCodeKey)) {
                    existingCodes.remove(oldCodeKey);
                    existingCodes.add(newCodeKey);
                }

                // 持久化清洗字段 + 递增 revision_id + 记录 AUTO_FILL 事务日志
                long nextRev = ((Number) row.getOrDefault(MdmConstants.FIELD_REVISION_ID, 1L)).longValue() + 1;
                List<String> setClauses = new ArrayList<>();
                List<Object> params = new ArrayList<>();
                Set<String> updatedCols = new HashSet<>();
                List<Map<String, Object>> diffs = new ArrayList<>();

                for (AutoFillChangeDto chg : changes) {
                    String f = chg.getField();
                    Object newVal = workingCopy.get(f);
                    MdmAttribute attr = attrByName.get(f);
                    diffs.add(Map.of(
                            "field", f,
                            "label", (attr != null && attr.getLabel() != null) ? attr.getLabel() : f,
                            "oldValue", chg.getOldValue() == null ? "" : String.valueOf(chg.getOldValue()),
                            "newValue", newVal == null ? "" : String.valueOf(newVal)
                    ));
                    if (MdmConstants.FIELD_CODE.equals(f) && updatedCols.add("code")) {
                        setClauses.add("code = ?");
                        params.add(newVal == null ? "" : String.valueOf(newVal));
                    } else if (MdmConstants.FIELD_NAME.equals(f) && updatedCols.add("name")) {
                        setClauses.add("name = ?");
                        params.add(newVal == null ? "" : String.valueOf(newVal));
                    } else if (attr != null) {
                        String col = ddlService.resolveColumnName(attr);
                        if (!ddlService.isSystemReservedColumn(col) && updatedCols.add(col)) {
                            setClauses.add(col + " = ?");
                            params.add(convertVal(newVal, attr));
                        }
                    }
                }

                if (!setClauses.isEmpty()) {
                    setClauses.add("revision_id = ?");
                    params.add(nextRev);
                    setClauses.add("updated_by = ?");
                    params.add(operator);
                    setClauses.add("updated_at = CURRENT_TIMESTAMP");
                    params.add(resolvedVerId);
                    params.add(muid);
                    jdbcTemplate.update(
                            "UPDATE " + table + " SET " + String.join(", ", setClauses) + " WHERE version_id = ? AND muid = ?",
                            params.toArray()
                    );
                    if (Boolean.TRUE.equals(entity.getAuditLog())) {
                        jdbcTemplate.update(
                                "INSERT INTO " + trTable + " (id, version_id, member_code, member_name, action, operator, timestamp, revision_id, diffs, snapshot_before) " +
                                        "VALUES (?, ?, ?, ?, 'AUTO_FILL', ?, ?, ?, ?::jsonb, ?::jsonb)",
                                "tx-af-" + UUID.randomUUID().toString().substring(0, 8),
                                resolvedVerId,
                                String.valueOf(workingCopy.getOrDefault(MdmConstants.FIELD_CODE, "")),
                                String.valueOf(workingCopy.getOrDefault(MdmConstants.FIELD_NAME, "")),
                                operator,
                                executedAt,
                                nextRev,
                                writeJson(diffs),
                                writeJson(snapshotBefore)
                        );
                    }
                    // 同步回内存快照，确保 Phase 2 基于最新数据运行
                    row.putAll(workingCopy);
                    row.put(MdmConstants.FIELD_REVISION_ID, nextRev);
                    entityAutoCleaned++;
                }
            }

            // =================== Phase 2: L1 基线 + L3 全量规则校验 ===================
            Map<String, Set<String>> domainCache = includeL1
                    ? l1Checker.prefetchDomainValues(model, entity, resolvedVerId)
                    : Collections.emptyMap();
            Map<String, Map<String, List<String>>> uniqueIndex = includeL1
                    ? l1Checker.buildUniqueIndex(entity, allRows)
                    : Collections.emptyMap();

            Map<String, Integer> entityRuleHitCounts = new HashMap<>();
            int entityTotal = 0;
            int entitySucceeded = 0;
            int entityWarned = 0;
            int entityFailed = 0;
            String nowTimeStr = LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss"));

            for (Map<String, Object> row : allRows) {
                String muid = String.valueOf(row.get(MdmConstants.FIELD_MEMBER_MUID));
                if ("MEMBERS".equals(scope) && targetMuidSet != null && !targetMuidSet.contains(muid)) {
                    continue;
                }
                entityTotal++;

                List<ValidationIssueDto> allIssues = new ArrayList<>();
                if (includeL1) {
                    allIssues.addAll(l1Checker.evaluate(row, model, entity, uniqueIndex, domainCache));
                }
                if (codeCollisionMap.containsKey(muid)) {
                    allIssues.add(ValidationIssueDto.builder()
                            .ruleId("AUTO_FILL_COLLISION-" + entityKey)
                            .ruleName("[模式 D 清洗冲突保护]")
                            .dimension("uniqueness")
                            .pattern("UNIQUENESS_CHECK")
                            .granularity("single-attribute")
                            .severity("BLOCK")
                            .field("Code")
                            .currentValue(row.get(MdmConstants.FIELD_CODE))
                            .message(codeCollisionMap.get(muid))
                            .testedAt(nowTimeStr)
                            .build());
                }

                RuleEvalResultDto l3Res = ruleEngineService.executePipeline(
                        modelKey, entityKey, resolvedVerId, row, allRows, validationOnlyRules
                );
                if (l3Res.getIssues() != null) {
                    allIssues.addAll(l3Res.getIssues());
                }

                int blockCnt = 0;
                int warnCnt = 0;
                for (ValidationIssueDto iss : allIssues) {
                    if ("BLOCK".equalsIgnoreCase(iss.getSeverity())) blockCnt++;
                    else warnCnt++;

                    boolean isL1 = iss.getRuleId() != null && iss.getRuleId().startsWith("L1-");
                    if (!isL1 && iss.getRuleId() != null) {
                        entityRuleHitCounts.merge(iss.getRuleId(), 1, Integer::sum);
                    }
                    String statKey = entityKey + "::" + iss.getRuleId();
                    Map<String, Object> stat = ruleSummaryMap.get(statKey);
                    if (stat != null) {
                        stat.put("hitCount", ((Number) stat.get("hitCount")).intValue() + 1);
                    } else {
                        Map<String, Object> newStat = new LinkedHashMap<>();
                        newStat.put("ruleId", iss.getRuleId());
                        newStat.put("ruleName", iss.getRuleName());
                        newStat.put("layer", isL1 ? "L1" : "L3");
                        newStat.put("entityKey", entityKey);
                        newStat.put("entityName", entityCnShort);
                        newStat.put("dimension", iss.getDimension() != null ? iss.getDimension() : "validity");
                        newStat.put("severity", iss.getSeverity() != null ? iss.getSeverity() : "BLOCK");
                        newStat.put("hitCount", 1);
                        newStat.put("affectedMemberCount", 0);
                        ruleSummaryMap.put(statKey, newStat);
                        ruleAffectedMembers.put(statKey, new HashSet<>());
                    }
                    ruleAffectedMembers.get(statKey).add(muid);
                }

                String statusStr;
                if (blockCnt > 0) {
                    statusStr = MdmConstants.VAL_FAILED;
                    entityFailed++;
                } else if (warnCnt > 0) {
                    statusStr = MdmConstants.VAL_WARN;
                    entityWarned++;
                } else {
                    statusStr = MdmConstants.VAL_SUCCEEDED;
                    entitySucceeded++;
                }

                if (!MdmConstants.VAL_SUCCEEDED.equals(statusStr)) {
                    Map<String, Object> hit = new LinkedHashMap<>();
                    hit.put("muid", muid);
                    hit.put("code", row.get(MdmConstants.FIELD_CODE));
                    hit.put("name", row.get(MdmConstants.FIELD_NAME));
                    hit.put("entityKey", entityKey);
                    hit.put("entityName", entityCnShort);
                    hit.put("validationStatus", statusStr);
                    hit.put("blockCount", blockCnt);
                    hit.put("warnCount", warnCnt);
                    hit.put("issues", allIssues);
                    if (memberAutoFillMap.containsKey(muid)) {
                        hit.put("autoFillChanges", memberAutoFillMap.get(muid));
                    }
                    hitMembers.add(hit);
                }

                if (!readOnlyDryRun) {
                    jdbcTemplate.update(
                            "UPDATE " + table + " SET validation_status = ?, validation_issues = ?::jsonb WHERE version_id = ? AND muid = ?",
                            statusStr, writeJson(allIssues), resolvedVerId, muid
                    );
                }
            }

            // 仅在非只读、全实体/全模型且目标版本为 Current 时回写规则存量违规数
            if (!readOnlyDryRun && !"MEMBERS".equals(scope) && isCurrentVersion) {
                List<MdmBusinessRule> entityRules = ruleEngineService.listRules(modelKey, entityKey);
                for (MdmBusinessRule r : entityRules) {
                    int cnt = entityRuleHitCounts.getOrDefault(r.getId(), 0);
                    if (!Objects.equals(r.getViolationCount(), cnt)) {
                        r.setViolationCount(cnt);
                        ruleMapper.updateById(r);
                    }
                }
            }

            Map<String, Object> entSum = new LinkedHashMap<>();
            entSum.put("entityKey", entityKey);
            entSum.put("entityName", entityCnShort);
            entSum.put("orderIndex", idx + 1);
            entSum.put("totalMembers", entityTotal);
            entSum.put("succeededCount", entitySucceeded);
            entSum.put("warnedCount", entityWarned);
            entSum.put("failedCount", entityFailed);
            entSum.put("autoCleanedCount", entityAutoCleaned);
            entSum.put("autoFillSuggestionCount", entityAutoFillSuggestions);
            entSum.put("activeRuleCount", activeRules.size());
            entitySummaries.add(entSum);

            totalMembers += entityTotal;
            totalSucceeded += entitySucceeded;
            totalWarned += entityWarned;
            totalFailed += entityFailed;
            totalAutoCleaned += entityAutoCleaned;
            totalAutoFillSuggestions += entityAutoFillSuggestions;
        }

        // 回填规则影响去重成员数并按严重度排序
        List<Map<String, Object>> ruleSummaries = new ArrayList<>();
        for (Map.Entry<String, Map<String, Object>> e : ruleSummaryMap.entrySet()) {
            Map<String, Object> stat = e.getValue();
            stat.put("affectedMemberCount", ruleAffectedMembers.getOrDefault(e.getKey(), Set.of()).size());
            ruleSummaries.add(stat);
        }
        ruleSummaries.sort((a, b) -> {
            String sa = String.valueOf(a.get("severity"));
            String sb = String.valueOf(b.get("severity"));
            if (!sa.equals(sb)) return "BLOCK".equals(sa) ? -1 : 1;
            return Integer.compare(((Number) b.get("hitCount")).intValue(), ((Number) a.get("hitCount")).intValue());
        });

        hitMembers.sort((a, b) -> {
            String sa = String.valueOf(a.get("validationStatus"));
            String sb = String.valueOf(b.get("validationStatus"));
            if (!sa.equals(sb)) return MdmConstants.VAL_FAILED.equals(sa) ? -1 : 1;
            return Integer.compare(((Number) b.get("blockCount")).intValue(), ((Number) a.get("blockCount")).intValue());
        });

        // 全模型校验更新版本校验状态与封版门禁 (AllowVersionCommit)
        if (!readOnlyDryRun && "MODEL".equals(scope)) {
            String nextValStatus = totalFailed == 0 ? "Succeeded" : "Failed";
            boolean allowCommit = totalFailed == 0;
            Map<String, Object> sumObj = Map.of(
                    "total", totalMembers,
                    "succeeded", totalSucceeded,
                    "warned", totalWarned,
                    "failed", totalFailed
            );
            jdbcTemplate.update(
                    "UPDATE mdm_model_version SET validation_status = ?, allow_commit = ?, last_validated_at = ?, last_validation_summary = ?::jsonb WHERE id = ?",
                    nextValStatus, allowCommit, executedAt, writeJson(sumObj), resolvedVerId
            );
        }

        long durationMs = Math.max(1L, (System.nanoTime() - startNs) / 1_000_000L);
        EntityDetailDto singleEnt = targetEntities.size() == 1 ? targetEntities.get(0) : null;

        MdmValidationJob job = new MdmValidationJob();
        job.setId("val-" + UUID.randomUUID().toString().substring(0, 8));
        job.setModelKey(modelKey);
        job.setModelName(model.getCnName());
        job.setVersionId(resolvedVerId);
        job.setVersionName(versionName);
        job.setVersionStatus(versionStatus);
        job.setScopeType(scope);
        job.setTargetEntityKey(singleEnt != null ? singleEnt.getEntityKey() : null);
        job.setTargetEntityName(singleEnt != null && singleEnt.getCnName() != null
                ? singleEnt.getCnName().split(" \\(")[0] : null);
        job.setTargetMemberCount("MEMBERS".equals(scope) && targetMuidSet != null ? targetMuidSet.size() : null);
        job.setTriggerSource(req.getTriggerSource() != null ? req.getTriggerSource() : "EXPLORER_ENTITY");
        job.setExecutedAt(executedAt);
        job.setDurationMs(durationMs);
        job.setIncludeL1(includeL1);
        job.setApplyAutoFill(effectiveApplyAutoFill);
        job.setReadOnlyDryRun(readOnlyDryRun);
        job.setStatus("COMPLETED");
        job.setTotalMembers(totalMembers);
        job.setSucceededCount(totalSucceeded);
        job.setWarnedCount(totalWarned);
        job.setFailedCount(totalFailed);
        job.setAutoCleanedCount(totalAutoCleaned);
        job.setAutoFillSuggestionCount(totalAutoFillSuggestions);
        job.setEntitySummaries(writeJson(entitySummaries));
        job.setRuleSummaries(writeJson(ruleSummaries));
        job.setHitMembers(writeJson(hitMembers));
        job.setCreatedBy(operator);
        job.setCreatedAt(LocalDateTime.now());
        jobMapper.insert(job);
        return job;
    }

    /**
     * 按域引用外键依赖进行拓扑排序（被引用的域实体排在前面，主实体排在后面）
     */
    public List<EntityDetailDto> sortEntitiesByDependency(List<EntityDetailDto> entities) {
        if (entities == null || entities.size() <= 1) return entities == null ? List.of() : entities;
        Map<String, EntityDetailDto> map = new LinkedHashMap<>();
        Map<String, Integer> inDegree = new HashMap<>();
        Map<String, List<String>> dependents = new HashMap<>();
        for (EntityDetailDto e : entities) {
            map.put(e.getEntityKey(), e);
            inDegree.put(e.getEntityKey(), 0);
            dependents.put(e.getEntityKey(), new ArrayList<>());
        }
        for (EntityDetailDto e : entities) {
            Set<String> deps = new HashSet<>();
            for (MdmAttribute a : e.getAttributes()) {
                if ("domain".equalsIgnoreCase(a.getKind())
                        && a.getDomainEntity() != null
                        && !a.getDomainEntity().equals(e.getEntityKey())
                        && map.containsKey(a.getDomainEntity())) {
                    deps.add(a.getDomainEntity());
                }
            }
            inDegree.put(e.getEntityKey(), deps.size());
            for (String dep : deps) {
                dependents.get(dep).add(e.getEntityKey());
            }
        }
        Deque<String> queue = new ArrayDeque<>();
        for (EntityDetailDto e : entities) {
            if (inDegree.getOrDefault(e.getEntityKey(), 0) == 0) {
                queue.add(e.getEntityKey());
            }
        }
        List<EntityDetailDto> ordered = new ArrayList<>();
        Set<String> visited = new HashSet<>();
        while (!queue.isEmpty()) {
            String cur = queue.poll();
            if (!visited.add(cur)) continue;
            ordered.add(map.get(cur));
            for (String next : dependents.getOrDefault(cur, List.of())) {
                int deg = inDegree.getOrDefault(next, 1) - 1;
                inDegree.put(next, deg);
                if (deg <= 0 && !visited.contains(next)) {
                    queue.add(next);
                }
            }
        }
        for (EntityDetailDto e : entities) {
            if (!visited.contains(e.getEntityKey())) {
                ordered.add(e);
            }
        }
        return ordered;
    }

    private Map<String, Object> loadVersionRow(String versionId) {
        List<Map<String, Object>> list = jdbcTemplate.queryForList(
                "SELECT id, name, status FROM mdm_model_version WHERE id = ?", versionId
        );
        if (list.isEmpty()) {
            throw new MdmException(404, "版本不存在: " + versionId);
        }
        return list.get(0);
    }

    private String resolveCurrentFlagVersionId(String modelKey) {
        List<String> ids = jdbcTemplate.queryForList(
                "SELECT version_id FROM mdm_version_flag WHERE model_key = ? AND flag_name = 'Current' LIMIT 1",
                String.class, modelKey
        );
        return ids.isEmpty() ? null : ids.get(0);
    }

    private Object convertVal(Object val, MdmAttribute attr) {
        if (val == null) return null;
        if ("Number".equalsIgnoreCase(attr.getDataType())) {
            String s = String.valueOf(val).trim();
            return s.isEmpty() ? null : new BigDecimal(s);
        }
        return String.valueOf(val);
    }

    private String writeJson(Object obj) {
        try {
            return objectMapper.writeValueAsString(obj);
        } catch (Exception e) {
            return "[]";
        }
    }
}
