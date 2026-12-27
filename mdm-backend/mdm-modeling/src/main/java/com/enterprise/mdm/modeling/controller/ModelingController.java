package com.enterprise.mdm.modeling.controller;

import com.enterprise.mdm.common.api.ApiResponse;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.entity.MdmCollection;
import com.enterprise.mdm.modeling.entity.MdmCollectionMember;
import com.enterprise.mdm.modeling.entity.MdmModel;
import com.enterprise.mdm.modeling.service.ModelingService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

@Tag(name = "2. 主数据模型与元数据管理 (Modeling)")
@RestController
@RequestMapping("/api/v1/modeling")
@RequiredArgsConstructor
public class ModelingController {

    private final ModelingService modelingService;

    // ===================== 模型管理 =====================

    @Operation(summary = "获取所有模型及完整实体/属性/派生层级元数据")
    @GetMapping("/models")
    public ApiResponse<List<ModelDetailDto>> listModels() {
        return ApiResponse.ok(modelingService.listAllModelsWithDetails());
    }

    @Operation(summary = "获取单个模型详情")
    @GetMapping("/models/{modelKey}")
    public ApiResponse<ModelDetailDto> getModel(@PathVariable String modelKey) {
        return ApiResponse.ok(modelingService.getModelDetail(modelKey));
    }

    @Operation(summary = "创建新主数据模型（自动创建默认主实体、物理表族及初始 Open 版本）")
    @PostMapping("/models")
    public ApiResponse<ModelDetailDto> createModel(
            @RequestBody MdmModel req,
            @RequestParam(required = false, defaultValue = "admin") String operator) {
        return ApiResponse.ok(modelingService.createModelWithDefaults(req, operator));
    }

    @Operation(summary = "编辑主数据模型元信息")
    @PutMapping("/models/{modelKey}")
    public ApiResponse<ModelDetailDto> updateModel(
            @PathVariable String modelKey,
            @RequestBody MdmModel req) {
        return ApiResponse.ok(modelingService.updateModel(modelKey, req));
    }

    @Operation(summary = "克隆主数据模型（含全部实体、属性、派生层级、物理表与初始版本）")
    @PostMapping("/models/{modelKey}/clone")
    public ApiResponse<ModelDetailDto> cloneModel(
            @PathVariable String modelKey,
            @RequestBody(required = false) CloneModelReq req) {
        CloneModelReq body = req != null ? req : new CloneModelReq();
        return ApiResponse.ok(modelingService.cloneModel(
                modelKey, body.getTargetModelKey(), body.getName(), body.getCnName(), body.getDescription(), body.getOperator()
        ));
    }

    @Operation(summary = "删除主数据模型及关联元数据与物理表")
    @DeleteMapping("/models/{modelKey}")
    public ApiResponse<Void> deleteModel(@PathVariable String modelKey) {
        modelingService.deleteModel(modelKey);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "导出模型元数据字典 JSON")
    @GetMapping("/models/{modelKey}/export-dictionary")
    public ApiResponse<Map<String, Object>> exportDictionary(@PathVariable String modelKey) {
        return ApiResponse.ok(modelingService.exportModelDictionary(modelKey));
    }

    // ===================== 实体管理 =====================

    @Operation(summary = "校验物理表名与暂存表名是否可用（含元数据与数据库真实表防重）")
    @GetMapping("/tables/check")
    public ApiResponse<Map<String, Object>> checkTableAvailability(
            @RequestParam String tableName,
            @RequestParam(required = false) String stagingTableName,
            @RequestParam(required = false) Long excludeEntityId) {
        return ApiResponse.ok(modelingService.checkTableNameAvailability(tableName, stagingTableName, excludeEntityId));
    }

    @Operation(summary = "创建新实体并自动生成物理表族")
    @PostMapping("/models/{modelKey}/entities")
    public ApiResponse<EntityDetailDto> createEntity(
            @PathVariable String modelKey,
            @RequestBody EntityDetailDto req) {
        return ApiResponse.ok(modelingService.createEntityStrict(modelKey, req));
    }

    @Operation(summary = "编辑实体元属性")
    @PutMapping("/models/{modelKey}/entities/{entityKey}")
    public ApiResponse<EntityDetailDto> updateEntity(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestBody EntityDetailDto req) {
        return ApiResponse.ok(modelingService.updateEntity(modelKey, entityKey, req));
    }

    @Operation(summary = "删除实体及物理表")
    @DeleteMapping("/models/{modelKey}/entities/{entityKey}")
    public ApiResponse<Void> deleteEntity(
            @PathVariable String modelKey,
            @PathVariable String entityKey) {
        modelingService.deleteEntity(modelKey, entityKey);
        return ApiResponse.ok(null);
    }

    // ===================== 属性管理 =====================

    @Operation(summary = "新增实体属性并自动执行 DDL 加列")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/attributes")
    public ApiResponse<MdmAttribute> saveAttribute(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestBody MdmAttribute req) {
        return ApiResponse.ok(modelingService.createAttributeStrict(modelKey, entityKey, req));
    }

    @Operation(summary = "编辑实体属性定义（支持重命名列与更新 L1 约束）")
    @PutMapping("/models/{modelKey}/entities/{entityKey}/attributes/{attrName}")
    public ApiResponse<MdmAttribute> updateAttribute(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String attrName,
            @RequestBody MdmAttribute req) {
        return ApiResponse.ok(modelingService.updateAttribute(modelKey, entityKey, attrName, req));
    }

    @Operation(summary = "删除实体属性并清理物理列")
    @DeleteMapping("/models/{modelKey}/entities/{entityKey}/attributes/{attrName}")
    public ApiResponse<Void> deleteAttribute(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String attrName) {
        modelingService.deleteAttribute(modelKey, entityKey, attrName);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "持久化实体属性展示顺序（上移/下移）")
    @PutMapping("/models/{modelKey}/entities/{entityKey}/attributes/reorder")
    public ApiResponse<List<MdmAttribute>> reorderAttributes(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestBody ReorderAttributesReq req) {
        return ApiResponse.ok(modelingService.reorderAttributes(modelKey, entityKey, req.getAttributeNames()));
    }

    // ===================== 派生层级定义 =====================

    @Operation(summary = "新建或编辑派生层级定义")
    @PostMapping("/models/{modelKey}/derived-hierarchies")
    public ApiResponse<ModelDetailDto.DerivedHierarchyDto> saveDerivedHierarchy(
            @PathVariable String modelKey,
            @RequestBody ModelDetailDto.DerivedHierarchyDto req) {
        return ApiResponse.ok(modelingService.saveDerivedHierarchy(modelKey, req));
    }

    @Operation(summary = "删除派生层级定义")
    @DeleteMapping("/models/{modelKey}/derived-hierarchies/{hierarchyId}")
    public ApiResponse<Void> deleteDerivedHierarchy(
            @PathVariable String modelKey,
            @PathVariable String hierarchyId) {
        modelingService.deleteDerivedHierarchy(modelKey, hierarchyId);
        return ApiResponse.ok(null);
    }

    // ===================== MDS 集合 (_CN / _CM) =====================

    @Operation(summary = "查询实体集合与成员权重")
    @GetMapping("/models/{modelKey}/entities/{entityKey}/collections")
    public ApiResponse<List<Map<String, Object>>> listCollections(
            @PathVariable String modelKey,
            @PathVariable String entityKey) {
        return ApiResponse.ok(modelingService.listCollections(modelKey, entityKey));
    }

    @Operation(summary = "新建或编辑集合基本信息（可选附带成员配置）")
    @PostMapping("/models/{modelKey}/entities/{entityKey}/collections")
    public ApiResponse<Map<String, Object>> saveCollection(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @RequestBody CollectionSaveReq req) {
        MdmCollection col = new MdmCollection();
        col.setId(req.getId());
        col.setModelKey(modelKey);
        col.setEntityKey(entityKey);
        col.setCode(req.getCode());
        col.setName(req.getName());
        col.setDescription(req.getDescription());
        col.setOwner(req.getOwner());
        return ApiResponse.ok(modelingService.saveCollection(col, req.getMembers()));
    }

    @Operation(summary = "删除集合及关联成员与嵌套引用")
    @DeleteMapping("/models/{modelKey}/entities/{entityKey}/collections/{collectionId}")
    public ApiResponse<Void> deleteCollection(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String collectionId) {
        modelingService.deleteCollection(modelKey, entityKey, collectionId);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "更新集合成员清单（支持叶子成员与嵌套子集合，带服务端防环校验）")
    @PutMapping("/models/{modelKey}/entities/{entityKey}/collections/{collectionId}/members")
    public ApiResponse<Map<String, Object>> updateCollectionMembers(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String collectionId,
            @RequestBody CollectionMembersReq req) {
        return ApiResponse.ok(modelingService.updateCollectionMembers(modelKey, entityKey, collectionId, req.getMembers()));
    }

    @Operation(summary = "行内更新单个集合成员权重（[0.00, 1.00]）")
    @PatchMapping("/models/{modelKey}/entities/{entityKey}/collections/{collectionId}/members/{memberCode}/weight")
    public ApiResponse<MdmCollectionMember> updateCollectionMemberWeight(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String collectionId,
            @PathVariable String memberCode,
            @RequestBody WeightReq req) {
        return ApiResponse.ok(modelingService.updateCollectionMemberWeight(
                modelKey, entityKey, collectionId, memberCode, req.getWeight()
        ));
    }

    @Operation(summary = "从集合中移出单个成员")
    @DeleteMapping("/models/{modelKey}/entities/{entityKey}/collections/{collectionId}/members/{memberCode}")
    public ApiResponse<Void> removeCollectionMember(
            @PathVariable String modelKey,
            @PathVariable String entityKey,
            @PathVariable String collectionId,
            @PathVariable String memberCode) {
        modelingService.removeCollectionMember(modelKey, entityKey, collectionId, memberCode);
        return ApiResponse.ok(null);
    }

    @Operation(summary = "导出实体集合清单 CSV")
    @GetMapping("/models/{modelKey}/entities/{entityKey}/collections/export")
    public ResponseEntity<byte[]> exportCollections(
            @PathVariable String modelKey,
            @PathVariable String entityKey) {
        String csv = modelingService.exportCollectionsCsv(modelKey, entityKey);
        String filename = "MDS_" + modelKey + "_" + entityKey + "_Collections.csv";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .contentType(MediaType.parseMediaType("text/csv;charset=UTF-8"))
                .body(csv.getBytes(StandardCharsets.UTF_8));
    }

    // ===================== 代码生成 =====================

    @Operation(summary = "一键生成实体 DDL SQL / TypeScript / Java Entity / OpenAPI 契约")
    @GetMapping("/models/{modelKey}/entities/{entityKey}/codegen")
    public ApiResponse<Map<String, String>> codegen(
            @PathVariable String modelKey,
            @PathVariable String entityKey) {
        return ApiResponse.ok(modelingService.generateCodeArtifacts(modelKey, entityKey));
    }

    @Data
    public static class CloneModelReq {
        private String targetModelKey;
        private String name;
        private String cnName;
        private String description;
        private String operator;
    }

    @Data
    public static class ReorderAttributesReq {
        private List<String> attributeNames;
    }

    @Data
    public static class CollectionSaveReq {
        private String id;
        private String code;
        private String name;
        private String description;
        private String owner;
        private List<MdmCollectionMember> members;
    }

    @Data
    public static class CollectionMembersReq {
        private List<MdmCollectionMember> members;
    }

    @Data
    public static class WeightReq {
        private BigDecimal weight;
    }
}
