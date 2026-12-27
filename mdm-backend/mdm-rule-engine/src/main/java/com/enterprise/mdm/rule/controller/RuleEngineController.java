package com.enterprise.mdm.rule.controller;

import com.enterprise.mdm.common.api.ApiResponse;
import com.enterprise.mdm.rule.dto.DryRunReportDto;
import com.enterprise.mdm.rule.dto.ValidationJobRequest;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.enterprise.mdm.rule.entity.MdmValidationJob;
import com.enterprise.mdm.rule.service.RuleCompilerService;
import com.enterprise.mdm.rule.service.RuleEngineService;
import com.enterprise.mdm.rule.service.ValidationJobService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@Tag(name = "2.2 动态业务规则与数据质量引擎 (Rule Engine)")
@RestController
@RequestMapping("/api/v1/rules")
@RequiredArgsConstructor
public class RuleEngineController {

    private final RuleEngineService ruleEngineService;
    private final RuleCompilerService ruleCompilerService;
    private final ValidationJobService validationJobService;

    @Operation(summary = "查询业务规则列表（支持模型/实体/质量维度/状态/颗粒度多维筛选）")
    @GetMapping
    public ApiResponse<List<MdmBusinessRule>> listRules(
            @RequestParam(required = false) String modelKey,
            @RequestParam(required = false) String entityKey,
            @RequestParam(required = false) String dimension,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String granularity) {
        return ApiResponse.ok(ruleEngineService.listRules(modelKey, entityKey, dimension, status, granularity));
    }

    @Operation(summary = "新增或修改业务规则（自动递增版本并广播热更新）")
    @PostMapping
    public ApiResponse<MdmBusinessRule> saveRule(@RequestBody MdmBusinessRule rule) {
        return ApiResponse.ok(ruleEngineService.saveRule(rule));
    }

    @Operation(summary = "复制规则为草稿")
    @PostMapping("/{ruleId}/clone")
    public ApiResponse<MdmBusinessRule> cloneRule(@PathVariable String ruleId) {
        return ApiResponse.ok(ruleEngineService.cloneRule(ruleId));
    }

    @Operation(summary = "软删除业务规则并从热缓存立即剔除")
    @DeleteMapping("/{ruleId}")
    public ApiResponse<Void> deleteRule(@PathVariable String ruleId) {
        ruleEngineService.softDeleteRule(ruleId);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "启用/停用/发布业务规则（可同步回写存量违规数）")
    @PatchMapping("/{ruleId}/status")
    public ApiResponse<MdmBusinessRule> toggleStatus(@PathVariable String ruleId, @RequestBody StatusReq req) {
        return ApiResponse.ok(ruleEngineService.toggleRuleStatus(
                ruleId, req.getStatus(), req.getEnabled(), req.getViolationCount()
        ));
    }

    @Operation(summary = "单条测试样本试跑验证（支持全部已发布规则或单条未保存草稿规则）")
    @PostMapping("/test-sample")
    public ApiResponse<Map<String, Object>> testSample(@RequestBody SampleTestReq req) {
        return ApiResponse.ok(ruleEngineService.testSample(
                req.getModelKey(), req.getEntityKey(), req.getVersionId(), req.getRecord(), req.getDraftRule()
        ));
    }

    @Operation(summary = "对存量黄金数据执行规则试跑 (Dry-Run，兼容模式 A/B/C/D)")
    @PostMapping("/dry-run")
    public ApiResponse<DryRunReportDto> dryRun(@RequestBody DryRunReq req) {
        return ApiResponse.ok(ruleEngineService.dryRunRule(req.getRule(), req.getVersionId()));
    }

    @Operation(summary = "全实体存量规则扫描（自动清洗回写 + 状态更新 + 回写各规则违规数）")
    @PostMapping("/revalidate")
    public ApiResponse<Map<String, Object>> revalidate(
            @RequestParam String modelKey,
            @RequestParam String entityKey,
            @RequestParam(required = false) String versionId) {
        return ApiResponse.ok(ruleEngineService.revalidateEntityVersion(modelKey, entityKey, versionId));
    }

    @Operation(summary = "发起统一全量业务规则校验作业（支持 MODEL / ENTITY / MEMBERS、L1+L3 与版本状态矩阵）")
    @PostMapping("/validation-jobs")
    public ApiResponse<MdmValidationJob> runValidationJob(@RequestBody ValidationJobRequest req) {
        return ApiResponse.ok(validationJobService.executeJob(req));
    }

    @Operation(summary = "查询全量校验历史作业报告列表")
    @GetMapping("/validation-jobs")
    public ApiResponse<List<MdmValidationJob>> listValidationJobs(
            @RequestParam(required = false) String modelKey,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) String entityKey) {
        return ApiResponse.ok(validationJobService.listJobs(modelKey, versionId, entityKey));
    }

    @Operation(summary = "查询单个全量校验作业报告详情")
    @GetMapping("/validation-jobs/{jobId}")
    public ApiResponse<MdmValidationJob> getValidationJob(@PathVariable String jobId) {
        return ApiResponse.ok(validationJobService.getJob(jobId));
    }

    @Operation(summary = "AI 自然语言解析：中文业务规则编译为四模式结构化规则与伴生测试样本")
    @PostMapping("/ai-parse")
    public ApiResponse<Map<String, Object>> aiParse(@RequestBody AiParseReq req) {
        return ApiResponse.ok(ruleCompilerService.parseNaturalLanguageRule(
                req.getModelKey(), req.getEntityKey(), req.getPrompt()
        ));
    }

    @Operation(summary = "同源双通道规则预览（编译 JSON Logic AST、PostgreSQL 下推 SQL 与语义摘要）")
    @PostMapping("/preview")
    public ApiResponse<Map<String, Object>> previewRule(@RequestBody MdmBusinessRule rule) {
        return ApiResponse.ok(ruleCompilerService.previewRule(rule));
    }

    @Data
    public static class StatusReq {
        private String status;
        private Boolean enabled;
        private Integer violationCount;
    }

    @Data
    public static class SampleTestReq {
        private String modelKey;
        private String entityKey;
        private String versionId;
        private Map<String, Object> record;
        private MdmBusinessRule draftRule;
    }

    @Data
    public static class DryRunReq {
        private String versionId;
        private MdmBusinessRule rule;
    }

    @Data
    public static class AiParseReq {
        private String modelKey;
        private String entityKey;
        private String prompt;
    }
}
