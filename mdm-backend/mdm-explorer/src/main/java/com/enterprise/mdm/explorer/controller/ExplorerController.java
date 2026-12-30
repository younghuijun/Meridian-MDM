package com.enterprise.mdm.explorer.controller;

import com.enterprise.mdm.common.api.ApiResponse;
import com.enterprise.mdm.common.api.PageResult;
import com.enterprise.mdm.explorer.dto.MemberQueryRequest;
import com.enterprise.mdm.explorer.dto.MemberSaveRequest;
import com.enterprise.mdm.explorer.service.ExplorerService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

@Tag(name = "1. 主数据浏览器与成员治理 (Explorer)")
@RestController
@RequestMapping("/api/v1/explorer")
@RequiredArgsConstructor
public class ExplorerController {

    private final ExplorerService explorerService;

    @Operation(summary = "分页查询实体成员列表（支持关键字、回收站与版本旗标）")
    @GetMapping("/models/{modelKey}/entities/{entityKey}/members")
    public ApiResponse<PageResult<Map<String, Object>>> listMembers(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) String versionFlag,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String validationStatus,
            @RequestParam(required = false, defaultValue = "false") Boolean includeDeleted,
            @RequestParam(required = false, defaultValue = "false") Boolean onlyDeleted,
            @RequestParam(defaultValue = "1") long page,
            @RequestParam(defaultValue = "20") long size) {
        return ApiResponse.ok(explorerService.queryMembers(
                modelKey, entityKey, versionId, versionFlag, keyword, validationStatus, includeDeleted, onlyDeleted, page, size
        ));
    }

    @Operation(summary = "高级组合检索实体成员（支持全属性搜索、12 种高阶过滤算子、动态排序与层级叶节点过滤）")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/members/query")
    public ApiResponse<PageResult<Map<String, Object>>> queryMembersAdvanced(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestBody(required = false) MemberQueryRequest req) {
        return ApiResponse.ok(explorerService.queryMembers(
                modelKey, entityKey, req != null ? req : new MemberQueryRequest()
        ));
    }

    @Operation(summary = "查询符合条件的全部成员 MUID 列表（用于跨页全选）")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/members/muids")
    public ApiResponse<List<String>> queryMemberMuids(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestBody(required = false) MemberQueryRequest req) {
        return ApiResponse.ok(explorerService.queryMemberMuids(
                modelKey, entityKey, req != null ? req : new MemberQueryRequest()
        ));
    }

    @Operation(summary = "查询域外键轻量下拉候选列表（支持跨模型自动解析 Current 版本）")
    @GetMapping("/models/{modelKey}/entities/{entityKey}/options")
    public ApiResponse<List<Map<String, Object>>> listOptions(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) String versionFlag,
            @RequestParam(required = false) String keyword) {
        return ApiResponse.ok(explorerService.listMemberOptions(modelKey, entityKey, versionId, versionFlag, keyword));
    }

    @Operation(summary = "导出实体成员 CSV（支持全部筛选条件或勾选 muid 集合）")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/members/export")
    public ResponseEntity<byte[]> exportMembers(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestBody(required = false) MemberQueryRequest req) {
        String csv = explorerService.exportMembersCsv(
                modelKey, entityKey, req != null ? req : new MemberQueryRequest()
        );
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + entityKey + "_members.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(csv.getBytes(StandardCharsets.UTF_8));
    }

    @Operation(summary = "新增或更新实体成员（支持 CREATE 查重门禁、自动清洗、动态规则校验与 Diff 审计）")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/members")
    public ApiResponse<Map<String, Object>> saveMember(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestParam(required = false) String versionId,
            @RequestBody MemberSaveRequest req) {
        return ApiResponse.ok(explorerService.saveMember(modelKey, entityKey, versionId, req));
    }

    @Operation(summary = "单次揭秘查看敏感字段明文（校验 unmask_view 权限并强制写入 UNMASK_VIEW 审计日志）")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/members/{code}/reveal")
    public ApiResponse<java.util.Map<String, Object>> revealField(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String code,
            @RequestBody RevealFieldReq req) {
        return ApiResponse.ok(explorerService.revealMemberField(
                modelKey, entityKey, req.getVersionId(), code, req.getFieldName(), req.getReason()
        ));
    }

    @Operation(summary = "单条成员立即重算业务规则校验")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/members/{muid}/revalidate")
    public ApiResponse<Map<String, Object>> revalidateSingle(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String muid,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) String operator) {
        return ApiResponse.ok(explorerService.revalidateSingleMember(modelKey, entityKey, versionId, muid, operator));
    }

    @Operation(summary = "单条软删除/归档或恢复成员")
    @PatchMapping("/models/{modelKey}/entities/{entityKey}/members/{muid}/status")
    public ApiResponse<Void> toggleDelete(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String muid,
            @RequestParam(required = false) String versionId,
            @RequestParam boolean deleted,
            @RequestParam(required = false) String operator) {
        explorerService.setMemberDeleted(modelKey, entityKey, versionId, muid, deleted, operator);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "批量软删除或恢复成员")
    @PatchMapping("/models/{modelKey}/entities/{entityKey}/members/batch-status")
    public ApiResponse<Map<String, Object>> batchToggleDelete(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestParam(required = false) String versionId,
            @RequestBody BatchStatusReq req) {
        return ApiResponse.ok(explorerService.batchSetMemberDeleted(
                modelKey, entityKey, versionId, req.getMuids(), req.isDeleted(), req.getOperator()
        ));
    }

    @Operation(summary = "单条切换成员业务启停状态 (active_status)")
    @PatchMapping("/models/{modelKey}/entities/{entityKey}/members/{muid}/active-status")
    public ApiResponse<Void> toggleActiveStatus(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String muid,
            @RequestParam(required = false) String versionId,
            @RequestParam boolean active,
            @RequestParam(required = false) String operator) {
        explorerService.setMemberActiveStatus(modelKey, entityKey, versionId, muid, active, operator);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "批量启用或停用成员 (active_status)")
    @PatchMapping("/models/{modelKey}/entities/{entityKey}/members/batch-active-status")
    public ApiResponse<Map<String, Object>> batchToggleActiveStatus(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestParam(required = false) String versionId,
            @RequestBody BatchActiveStatusReq req) {
        return ApiResponse.ok(explorerService.batchSetMemberActiveStatus(
                modelKey, entityKey, versionId, req.getMuids(), req.isActive(), req.getOperator()
        ));
    }

    @Operation(summary = "查询成员批注时间轴")
    @GetMapping("/models/{modelKey}/entities/{entityKey}/members/{memberCode}/annotations")
    public ApiResponse<List<Map<String, Object>>> listAnnotations(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String memberCode,
            @RequestParam(required = false) String versionId) {
        return ApiResponse.ok(explorerService.listAnnotations(modelKey, entityKey, versionId, memberCode));
    }

    @Operation(summary = "新增成员批注")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/members/{memberCode}/annotations")
    public ApiResponse<Map<String, Object>> addAnnotation(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String memberCode,
            @RequestParam(required = false) String versionId,
            @RequestBody Map<String, String> body) {
        body.put("memberCode", memberCode);
        return ApiResponse.ok(explorerService.addAnnotation(modelKey, entityKey, versionId, body));
    }

    @Operation(summary = "查询行级变更事务历史与字段 Diff")
    @GetMapping("/models/{modelKey}/entities/{entityKey}/transactions")
    public ApiResponse<List<Map<String, Object>>> listTransactions(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) String memberCode) {
        return ApiResponse.ok(explorerService.listTransactions(modelKey, entityKey, versionId, memberCode));
    }

    @Operation(summary = "按事务 ID 一键撤销回滚到变更前快照")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/transactions/{txId}/rollback")
    public ApiResponse<Map<String, Object>> rollbackTransaction(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String txId,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) String operator) {
        return ApiResponse.ok(explorerService.rollbackTransaction(modelKey, entityKey, versionId, txId, operator));
    }

    @Operation(summary = "获取派生层级树结构（含 leafCodes、displayName、isLeaf 与未分类兜底组）")
    @GetMapping("/models/{modelKey}/derived-hierarchies/{hierarchyId}/tree")
    public ApiResponse<List<Map<String, Object>>> getDerivedTree(
            @PathVariable String modelKey,
            @PathVariable String hierarchyId,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) Integer limit) {
        return ApiResponse.ok(explorerService.buildDerivedHierarchyTree(modelKey, hierarchyId, versionId, limit));
    }

    @Data
    public static class BatchStatusReq {
        private List<String> muids;
        private boolean deleted;
        private String operator;
    }

    @Data
    public static class BatchActiveStatusReq {
        private List<String> muids;
        private boolean active;
        private String operator;
    }

    @Data
    public static class RevealFieldReq {
        private String versionId;
        private String fieldName;
        private String reason;
    }
}
