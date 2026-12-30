package com.enterprise.mdm.integration.controller;

import com.enterprise.mdm.common.api.ApiResponse;
import com.enterprise.mdm.integration.entity.MdmImportBatch;
import com.enterprise.mdm.integration.entity.MdmPushTarget;
import com.enterprise.mdm.integration.entity.MdmStagingRow;
import com.enterprise.mdm.integration.entity.MdmSubscriptionApiKey;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.integration.service.IntegrationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

@Tag(name = "3. 数据集成、暂存导入与订阅分发 (Integration)")
@RestController
@RequestMapping("/api/v1/integration")
@RequiredArgsConstructor
public class IntegrationController {

    private final IntegrationService integrationService;

    @Operation(summary = "查询数据导入批次列表（支持模型/实体/导入方式/状态/关键字/创建人/时间范围筛选）")
    @GetMapping("/batches")
    public ApiResponse<List<MdmImportBatch>> listBatches(
            @RequestParam(required = false) String modelKey,
            @RequestParam(required = false) String targetEntity,
            @RequestParam(required = false) String importMethod,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String createdBy,
            @RequestParam(required = false) String sourceSystem,
            @RequestParam(required = false) String startTime,
            @RequestParam(required = false) String endTime) {
        return ApiResponse.ok(integrationService.listBatches(
                modelKey, targetEntity, importMethod, status, keyword, createdBy, sourceSystem, startTime, endTime
        ));
    }

    @Operation(summary = "查询导入批次暂存明细行")
    @GetMapping("/batches/{batchId}/rows")
    public ApiResponse<List<MdmStagingRow>> listBatchRows(@PathVariable String batchId) {
        return ApiResponse.ok(integrationService.listStagingRows(batchId));
    }

    @Operation(summary = "上传 Excel/CSV 文件进入暂存区并触发预校验")
    @PostMapping(value = "/batches/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<MdmImportBatch> uploadFile(
            @RequestPart("file") MultipartFile file,
            @RequestParam String modelKey,
            @RequestParam String targetEntity,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) String sourceSystem,
            @RequestParam(required = false, defaultValue = "admin") String operator) {
        return ApiResponse.ok(integrationService.uploadAndStage(file, modelKey, targetEntity, versionId, sourceSystem, operator));
    }

    @Operation(summary = "批量推送数据记录进入暂存区并触发预校验")
    @PostMapping("/batches/stage-json")
    public ApiResponse<MdmImportBatch> stageJson(@RequestBody StageJsonReq req) {
        return ApiResponse.ok(integrationService.stageRecords(
                req.getRecords(), req.getModelKey(), req.getTargetEntity(), req.getVersionId(),
                req.getSourceSystem(), req.getOperator(), req.getImportMethod(), req.getFileName(), req.getDefaultImportType()
        ));
    }

    @Operation(summary = "预保存暂存表导入批次并返回当前批次的 INSERT SQL")
    @PostMapping("/batches/init-staging")
    public ApiResponse<Map<String, Object>> initStagingBatch(@RequestBody InitStagingReq req) {
        return ApiResponse.ok(integrationService.initStagingBatch(
                req.getModelKey(), req.getTargetEntity(), req.getVersionId(), req.getOperator()
        ));
    }

    @Operation(summary = "从实体 stg_* 暂存表读取当前批次数据并执行预校验")
    @PostMapping("/batches/{batchId}/load-staging")
    public ApiResponse<MdmImportBatch> loadStagingBatch(@PathVariable String batchId) {
        return ApiResponse.ok(integrationService.loadFromStagingTable(batchId));
    }

    @Operation(summary = "在线修正暂存异常行（支持修改字段 / ImportType / 人工跳过）并重新校验")
    @PutMapping("/staging-rows/{rowId}")
    public ApiResponse<MdmStagingRow> fixStagingRow(@PathVariable Long rowId, @RequestBody Map<String, Object> body) {
        if (body != null && (body.containsKey("payload") || body.containsKey("importType") || body.containsKey("manualSkipped"))) {
            @SuppressWarnings("unchecked")
            Map<String, Object> payload = (Map<String, Object>) body.get("payload");
            Integer importType = body.get("importType") != null ? Integer.valueOf(String.valueOf(body.get("importType"))) : null;
            Boolean manualSkipped = body.get("manualSkipped") != null ? Boolean.valueOf(String.valueOf(body.get("manualSkipped"))) : null;
            return ApiResponse.ok(integrationService.fixAndRevalidateRow(rowId, payload, importType, manualSkipped));
        }
        return ApiResponse.ok(integrationService.fixAndRevalidateRow(rowId, body));
    }

    @Operation(summary = "对整批未合并暂存行重新执行预校验")
    @PostMapping("/batches/{batchId}/revalidate")
    public ApiResponse<MdmImportBatch> revalidateBatch(@PathVariable String batchId) {
        return ApiResponse.ok(integrationService.revalidateBatch(batchId));
    }

    @Operation(summary = "将校验通过的暂存记录合并入主数据正式表")
    @PostMapping("/batches/{batchId}/merge")
    public ApiResponse<MdmImportBatch> mergeBatch(
            @PathVariable String batchId,
            @RequestParam(required = false) String operator,
            @RequestParam(required = false, defaultValue = "true") boolean includeWarnings) {
        return ApiResponse.ok(integrationService.mergeBatchToMaster(batchId, operator, includeWarnings));
    }

    @Operation(summary = "删除导入批次及暂存行")
    @DeleteMapping("/batches/{batchId}")
    public ApiResponse<Void> deleteBatch(@PathVariable String batchId) {
        integrationService.deleteBatch(batchId);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "生成实体 stg_* 暂存表建表 DDL 与写入示例 SQL")
    @GetMapping("/staging-ddl")
    public ApiResponse<Map<String, String>> getStagingDdl(
            @RequestParam String modelKey,
            @RequestParam String entityKey,
            @RequestParam(required = false) String batchNo) {
        return ApiResponse.ok(integrationService.generateStagingDdlAndSql(modelKey, entityKey, batchNo));
    }

    @Operation(summary = "查询订阅视图列表")
    @GetMapping("/subscription-views")
    public ApiResponse<List<MdmSubscriptionView>> listViews(@RequestParam(required = false) String modelKey) {
        return ApiResponse.ok(integrationService.listSubscriptionViews(modelKey));
    }

    @Operation(summary = "保存订阅视图定义")
    @PostMapping("/subscription-views")
    public ApiResponse<MdmSubscriptionView> saveView(@RequestBody MdmSubscriptionView view) {
        return ApiResponse.ok(integrationService.saveSubscriptionView(view));
    }

    @Operation(summary = "下游消费订阅视图数据（支持 X-Mdm-Api-Key 鉴权、自动解析 VersionFlag + 脱敏）")
    @GetMapping("/open/views/{viewCode}")
    public ApiResponse<java.util.Map<String, Object>> consumeView(
            @PathVariable String viewCode,
            @RequestHeader(value = "X-Mdm-Api-Key", required = false) String apiKey) {
        return ApiResponse.ok(integrationService.querySubscriptionViewData(viewCode, apiKey));
    }

    @Operation(summary = "查询下游推送目标列表（凭证掩码回显）")
    @GetMapping("/push-targets")
    public ApiResponse<List<MdmPushTarget>> listPushTargets() {
        return ApiResponse.ok(integrationService.listPushTargets());
    }

    @Operation(summary = "保存下游推送目标（自动对 authSecret 执行 AES-256-GCM 加密存储）")
    @PostMapping("/push-targets")
    public ApiResponse<MdmPushTarget> savePushTarget(@RequestBody MdmPushTarget target) {
        return ApiResponse.ok(integrationService.savePushTarget(target));
    }

    @Operation(summary = "立即触发一次下游数据推送")
    @PostMapping("/push-targets/{targetId}/trigger")
    public ApiResponse<MdmPushTarget> triggerPush(@PathVariable String targetId) {
        return ApiResponse.ok(integrationService.triggerPush(targetId));
    }

    @Operation(summary = "查询订阅消费端 API Key 列表（仅展示前缀与状态，不暴露哈希/明文）")
    @GetMapping("/api-keys")
    public ApiResponse<List<MdmSubscriptionApiKey>> listApiKeys() {
        return ApiResponse.ok(integrationService.listApiKeys());
    }

    @Operation(summary = "生成订阅消费端 API Key（仅创建时返回一次完整明文，落库仅存 SHA-256 哈希）")
    @PostMapping("/api-keys")
    public ApiResponse<java.util.Map<String, Object>> createApiKey(@RequestBody CreateApiKeyReq req) {
        return ApiResponse.ok(integrationService.createApiKey(req.getConsumerName(), req.getAllowedViews()));
    }

    @Operation(summary = "吊销订阅消费端 API Key")
    @DeleteMapping("/api-keys/{id}")
    public ApiResponse<Void> revokeApiKey(@PathVariable String id) {
        integrationService.revokeApiKey(id);
        return ApiResponse.ok(null);
    }

    @Data
    public static class StageJsonReq {
        private String modelKey;
        private String targetEntity;
        private String versionId;
        private String sourceSystem;
        private String operator;
        private String importMethod = "EXCEL";
        private String fileName;
        private Integer defaultImportType = 0;
        private List<Map<String, Object>> records;
    }

    @Data
    public static class InitStagingReq {
        private String modelKey;
        private String targetEntity;
        private String versionId;
        private String operator;
    }

    @Data
    public static class CreateApiKeyReq {
        private String consumerName;
        private List<String> allowedViews;
    }
}
