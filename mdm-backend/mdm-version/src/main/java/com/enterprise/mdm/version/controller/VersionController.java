package com.enterprise.mdm.version.controller;

import com.enterprise.mdm.common.api.ApiResponse;
import com.enterprise.mdm.version.entity.MdmModelVersion;
import com.enterprise.mdm.version.entity.MdmVersionFlag;
import com.enterprise.mdm.version.service.VersionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@Tag(name = "4. 数据版本生命周期与旗标管理 (Version)")
@RestController
@RequestMapping("/api/v1/versions")
@RequiredArgsConstructor
public class VersionController {

    private final VersionService versionService;

    @Operation(summary = "查询模型版本列表")
    @GetMapping
    public ApiResponse<List<MdmModelVersion>> listVersions(@RequestParam(required = false) String modelKey) {
        return ApiResponse.ok(versionService.listVersions(modelKey));
    }

    @Operation(summary = "创建空白新版本 (Open)")
    @PostMapping
    public ApiResponse<MdmModelVersion> createVersion(@RequestBody MdmModelVersion req) {
        return ApiResponse.ok(versionService.createVersion(req));
    }

    @Operation(summary = "锁定版本 (Open -> Locked)")
    @PostMapping("/{versionId}/lock")
    public ApiResponse<MdmModelVersion> lock(@PathVariable String versionId) {
        return ApiResponse.ok(versionService.lockVersion(versionId));
    }

    @Operation(summary = "解锁版本 (Locked -> Open)")
    @PostMapping("/{versionId}/unlock")
    public ApiResponse<MdmModelVersion> unlock(@PathVariable String versionId) {
        return ApiResponse.ok(versionService.unlockVersion(versionId));
    }

    @Operation(summary = "提交封版归档 (校验门禁 -> Committed)")
    @PostMapping("/{versionId}/commit")
    public ApiResponse<MdmModelVersion> commit(@PathVariable String versionId) {
        return ApiResponse.ok(versionService.commitVersion(versionId));
    }

    @Operation(summary = "复制版本快照 (udpVersionCopy)")
    @PostMapping("/{versionId}/copy")
    public ApiResponse<MdmModelVersion> copy(@PathVariable String versionId, @RequestBody CopyVersionReq req) {
        return ApiResponse.ok(versionService.copyVersion(versionId, req.getNewName(), req.getDescription(), req.getOperator()));
    }

    @Operation(summary = "查询版本旗标列表")
    @GetMapping("/flags")
    public ApiResponse<List<MdmVersionFlag>> listFlags(@RequestParam(required = false) String modelKey) {
        return ApiResponse.ok(versionService.listFlags(modelKey));
    }

    @Operation(summary = "创建或切换版本旗标指针")
    @PutMapping("/flags")
    public ApiResponse<MdmVersionFlag> bindFlag(@RequestBody BindFlagReq req) {
        return ApiResponse.ok(versionService.bindFlag(req.getModelKey(), req.getFlagName(), req.getVersionId(), req.getDescription(), req.getOperator()));
    }

    @Data
    public static class CopyVersionReq {
        private String newName;
        private String description;
        private String operator;
    }

    @Data
    public static class BindFlagReq {
        private String modelKey;
        private String flagName;
        private String versionId;
        private String description;
        private String operator;
    }
}
