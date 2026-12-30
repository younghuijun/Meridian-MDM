package com.enterprise.mdm.integration.controller;

import com.enterprise.mdm.common.api.ApiResponse;
import com.enterprise.mdm.integration.entity.MdmImportBatch;
import com.enterprise.mdm.integration.entity.MdmMqConnector;
import com.enterprise.mdm.integration.entity.MdmPushTarget;
import com.enterprise.mdm.integration.entity.MdmStagingRow;
import com.enterprise.mdm.integration.entity.MdmSubApiAuditLog;
import com.enterprise.mdm.integration.entity.MdmSubOutbox;
import com.enterprise.mdm.integration.entity.MdmSubscriptionApiKey;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.integration.service.IntegrationService;
import com.enterprise.mdm.integration.service.SubscriptionDbViewService;
import com.enterprise.mdm.integration.service.SubscriptionMqService;
import com.enterprise.mdm.integration.service.SubscriptionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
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
    private final SubscriptionService subscriptionService;
    private final SubscriptionDbViewService dbViewService;
    private final SubscriptionMqService mqService;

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
        return ApiResponse.ok(subscriptionService.listSubscriptions(modelKey));
    }

    @Operation(summary = "新建或保存订阅服务定义（含五步级联、多协议与 API Key 绑定同步）")
    @PostMapping("/subscription-views")
    public ApiResponse<MdmSubscriptionView> saveView(@RequestBody SaveSubscriptionReq req) {
        return ApiResponse.ok(subscriptionService.saveSubscription(req.toEntity(), req.getBoundApiKeyIds()));
    }

    @Operation(summary = "更新订阅服务定义")
    @PutMapping("/subscription-views/{id}")
    public ApiResponse<MdmSubscriptionView> updateView(
            @PathVariable String id,
            @RequestBody SaveSubscriptionReq req) {
        MdmSubscriptionView entity = req.toEntity();
        entity.setId(id);
        return ApiResponse.ok(subscriptionService.saveSubscription(entity, req.getBoundApiKeyIds()));
    }

    @Operation(summary = "切换订阅服务启停状态")
    @PatchMapping("/subscription-views/{id}/status")
    public ApiResponse<MdmSubscriptionView> toggleViewStatus(
            @PathVariable String id,
            @RequestBody(required = false) Map<String, String> body) {
        String status = body != null ? body.get("status") : null;
        return ApiResponse.ok(subscriptionService.toggleSubscriptionStatus(id, status));
    }

    @Operation(summary = "删除订阅服务（自动解绑 API Key 并清理 DB View）")
    @DeleteMapping("/subscription-views/{id}")
    public ApiResponse<Void> deleteView(@PathVariable String id) {
        subscriptionService.deleteSubscription(id);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "预览订阅服务实时输出数据（7种 MDS 格式）")
    @GetMapping("/subscription-views/{id}/preview")
    public ApiResponse<Map<String, Object>> previewView(@PathVariable String id) {
        return ApiResponse.ok(subscriptionService.previewSubscription(id));
    }

    @Operation(summary = "查询订阅服务的 Web API 调用审计日志")
    @GetMapping("/subscription-views/{id}/audit-logs")
    public ApiResponse<List<MdmSubApiAuditLog>> listViewAuditLogs(
            @PathVariable String id,
            @RequestParam(required = false) String statusFilter) {
        return ApiResponse.ok(subscriptionService.listAuditLogs(id, statusFilter));
    }

    @Operation(summary = "Web API 鉴权沙箱在线调试（实时写入调用审计日志）")
    @PostMapping("/subscription-views/{id}/sandbox-test")
    public ApiResponse<Map<String, Object>> sandboxTestView(
            @PathVariable String id,
            @RequestBody(required = false) SandboxTestReq req,
            HttpServletRequest httpReq) {
        String apiKey = req != null ? req.getApiKey() : null;
        int page = req != null && req.getPage() != null ? req.getPage() : 1;
        int pageSize = req != null && req.getPageSize() != null ? req.getPageSize() : 10;
        String ip = httpReq != null ? httpReq.getRemoteAddr() : "127.0.0.1";
        return ApiResponse.ok(subscriptionService.sandboxTest(id, apiKey, page, pageSize, ip));
    }

    @Operation(summary = "获取订阅服务对应的 PostgreSQL 实时普通视图 DDL / GRANT / ETL 查询 SQL")
    @GetMapping("/subscription-views/{id}/db-view/ddl")
    public ApiResponse<Map<String, Object>> getDbViewDdl(@PathVariable String id) {
        return ApiResponse.ok(dbViewService.generateDdlInfo(subscriptionService.requireSubscription(id)));
    }

    @Operation(summary = "立即在 PostgreSQL mdm_sub Schema 下执行 CREATE OR REPLACE VIEW 重建实时视图")
    @PostMapping("/subscription-views/{id}/db-view/rebuild")
    public ApiResponse<Map<String, Object>> rebuildDbView(@PathVariable String id) {
        return ApiResponse.ok(dbViewService.rebuildDbView(subscriptionService.requireSubscription(id)));
    }

    @Operation(summary = "查询订阅服务的 MQ 投递日志（Outbox）")
    @GetMapping("/subscription-views/{id}/mq-logs")
    public ApiResponse<List<MdmSubOutbox>> listViewMqLogs(@PathVariable String id) {
        return ApiResponse.ok(mqService.listOutboxLogs(id));
    }

    @Operation(summary = "触发一次 MQ 事件推送或手工全量补推（写入 Outbox）")
    @PostMapping("/subscription-views/{id}/mq-publish")
    public ApiResponse<MdmSubOutbox> publishViewMq(
            @PathVariable String id,
            @RequestBody(required = false) Map<String, String> body) {
        String eventType = body != null ? body.get("eventType") : "MANUAL_REPLAY";
        return ApiResponse.ok(mqService.publishForSubscription(id, eventType));
    }

    @Operation(summary = "对死信/失败的 MQ 投递日志执行一键重投")
    @PostMapping("/mq-logs/{logId}/retry")
    public ApiResponse<MdmSubOutbox> retryMqLog(@PathVariable String logId) {
        return ApiResponse.ok(mqService.retryOutboxLog(logId));
    }

    @Operation(summary = "查询 MQ 连接器列表")
    @GetMapping("/mq-connectors")
    public ApiResponse<List<MdmMqConnector>> listMqConnectors() {
        return ApiResponse.ok(mqService.listConnectors());
    }

    @Operation(summary = "新建 MQ 连接器（本期支持 Apache Kafka，密钥 AES-256-GCM 加密存储）")
    @PostMapping("/mq-connectors")
    public ApiResponse<MdmMqConnector> createMqConnector(@RequestBody MdmMqConnector req) {
        return ApiResponse.ok(mqService.saveConnector(req));
    }

    @Operation(summary = "更新 MQ 连接器")
    @PutMapping("/mq-connectors/{id}")
    public ApiResponse<MdmMqConnector> updateMqConnector(
            @PathVariable String id,
            @RequestBody MdmMqConnector req) {
        req.setId(id);
        return ApiResponse.ok(mqService.saveConnector(req));
    }

    @Operation(summary = "切换 MQ 连接器启停状态")
    @PatchMapping("/mq-connectors/{id}/status")
    public ApiResponse<MdmMqConnector> toggleMqConnectorStatus(
            @PathVariable String id,
            @RequestBody(required = false) Map<String, String> body) {
        String status = body != null ? body.get("status") : null;
        return ApiResponse.ok(mqService.toggleConnectorStatus(id, status));
    }

    @Operation(summary = "删除 MQ 连接器")
    @DeleteMapping("/mq-connectors/{id}")
    public ApiResponse<Void> deleteMqConnector(@PathVariable String id) {
        mqService.deleteConnector(id);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "探测 MQ 连接器 Broker 连通性")
    @PostMapping("/mq-connectors/{id}/test")
    public ApiResponse<Map<String, Object>> testMqConnector(@PathVariable String id) {
        return ApiResponse.ok(mqService.testConnector(id));
    }

    @Operation(summary = "下游消费订阅视图数据（兼容旧路径，支持 X-API-Key / X-Mdm-Api-Key 鉴权并写入审计日志）")
    @GetMapping("/open/views/{viewCode}")
    public ApiResponse<Map<String, Object>> consumeView(
            @PathVariable String viewCode,
            @RequestHeader(value = "X-API-Key", required = false) String apiKey,
            @RequestHeader(value = "X-Mdm-Api-Key", required = false) String legacyApiKey,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "200") int pageSize,
            HttpServletRequest httpReq) {
        String effectiveKey = (apiKey != null && !apiKey.isBlank()) ? apiKey : legacyApiKey;
        if (effectiveKey == null || effectiveKey.isBlank()) {
            return ApiResponse.ok(integrationService.querySubscriptionViewData(viewCode, null));
        }
        String ip = httpReq != null ? httpReq.getRemoteAddr() : "127.0.0.1";
        return ApiResponse.ok(subscriptionService.consumeOpenSubscription(viewCode, effectiveKey, page, pageSize, ip, "OPEN_API"));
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
        return ApiResponse.ok(subscriptionService.listApiKeys());
    }

    @Operation(summary = "生成订阅消费端 API Key（仅创建时返回一次完整明文，落库仅存 SHA-256 哈希）")
    @PostMapping("/api-keys")
    public ApiResponse<Map<String, Object>> createApiKey(@RequestBody CreateApiKeyReq req) {
        return ApiResponse.ok(subscriptionService.createApiKey(
                req.getConsumerName(),
                req.getConsumerSystem(),
                req.getBoundSubscriptionIds(),
                req.getAllowedViews(),
                req.getRateLimitQps(),
                req.getDescription(),
                req.getStatus()
        ));
    }

    @Operation(summary = "更新订阅消费端 API Key 元数据与授权绑定")
    @PutMapping("/api-keys/{id}")
    public ApiResponse<MdmSubscriptionApiKey> updateApiKey(
            @PathVariable String id,
            @RequestBody CreateApiKeyReq req) {
        return ApiResponse.ok(subscriptionService.updateApiKey(
                id,
                req.getConsumerName(),
                req.getConsumerSystem(),
                req.getBoundSubscriptionIds(),
                req.getAllowedViews(),
                req.getRateLimitQps(),
                req.getDescription(),
                req.getStatus()
        ));
    }

    @Operation(summary = "切换 API Key 启停状态")
    @PatchMapping("/api-keys/{id}/status")
    public ApiResponse<MdmSubscriptionApiKey> toggleApiKeyStatus(
            @PathVariable String id,
            @RequestBody(required = false) Map<String, String> body) {
        String status = body != null ? body.get("status") : null;
        return ApiResponse.ok(subscriptionService.toggleApiKeyStatus(id, status));
    }

    @Operation(summary = "重置 API Key 密钥（仅返回一次新明文，旧密钥立即失效）")
    @PostMapping("/api-keys/{id}/reset")
    public ApiResponse<Map<String, Object>> resetApiKey(@PathVariable String id) {
        return ApiResponse.ok(subscriptionService.resetApiKey(id));
    }

    @Operation(summary = "删除订阅消费端 API Key")
    @DeleteMapping("/api-keys/{id}")
    public ApiResponse<Void> deleteApiKey(@PathVariable String id) {
        subscriptionService.deleteApiKey(id);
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
        private String consumerSystem;
        private List<String> boundSubscriptionIds;
        private List<String> allowedViews;
        private Integer rateLimitQps;
        private String description;
        private String status;
    }

    @Data
    public static class SandboxTestReq {
        private String apiKey;
        private Integer page;
        private Integer pageSize;
    }

    @Data
    public static class SaveSubscriptionReq extends MdmSubscriptionView {
        private List<String> boundApiKeyIds;

        public MdmSubscriptionView toEntity() {
            MdmSubscriptionView v = new MdmSubscriptionView();
            v.setId(getId());
            v.setName(getName());
            v.setViewCode(getViewCode());
            v.setDescription(getDescription());
            v.setModelKey(getModelKey());
            v.setVersionBindMode(getVersionBindMode());
            v.setVersionFlag(getVersionFlag());
            v.setVersionId(getVersionId());
            v.setObjectType(getObjectType());
            v.setEntityKey(getEntityKey());
            v.setHierarchyId(getHierarchyId());
            v.setCollectionCode(getCollectionCode());
            v.setFormat(getFormat());
            v.setFields(getFields());
            v.setFilterLogic(getFilterLogic());
            v.setFilterConditions(getFilterConditions());
            v.setRowFilter(getRowFilter());
            v.setMaskedFields(getMaskedFields());
            v.setProtocols(getProtocols());
            v.setMqConfig(getMqConfig());
            v.setDbViewConfig(getDbViewConfig());
            v.setSubscribers(getSubscribers());
            v.setStatus(getStatus());
            v.setCreatedBy(getCreatedBy());
            v.setUpdatedAt(getUpdatedAt());
            return v;
        }
    }
}
