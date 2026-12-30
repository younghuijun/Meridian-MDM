package com.enterprise.mdm.modeling.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.*;
import com.enterprise.mdm.modeling.mapper.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ModelingService {

    private static final DateTimeFormatter VER_TS_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final MdmModelMapper modelMapper;
    private final MdmEntityMapper entityMapper;
    private final MdmAttributeMapper attributeMapper;
    private final MdmDerivedHierarchyMapper hierarchyMapper;
    private final MdmDerivedHierarchyLevelMapper hierarchyLevelMapper;
    private final MdmCollectionMapper collectionMapper;
    private final MdmCollectionMemberMapper collectionMemberMapper;
    private final DynamicDdlService dynamicDdlService;
    private final JdbcTemplate jdbcTemplate;

    public List<ModelDetailDto> listAllModelsWithDetails() {
        List<MdmModel> models = modelMapper.selectList(new LambdaQueryWrapper<MdmModel>().orderByAsc(MdmModel::getId));
        return models.stream().map(m -> getModelDetail(m.getModelKey())).collect(Collectors.toList());
    }

    public ModelDetailDto getModelDetail(String modelKey) {
        MdmModel model = modelMapper.selectOne(new LambdaQueryWrapper<MdmModel>().eq(MdmModel::getModelKey, modelKey));
        if (model == null) {
            throw new MdmException(404, "模型不存在: " + modelKey);
        }
        ModelDetailDto dto = new ModelDetailDto();
        BeanUtils.copyProperties(model, dto);

        List<MdmEntity> entities = entityMapper.selectList(
                new LambdaQueryWrapper<MdmEntity>().eq(MdmEntity::getModelKey, modelKey).orderByAsc(MdmEntity::getId)
        );
        List<EntityDetailDto> entityDtos = entities.stream().map(e -> {
            EntityDetailDto ed = new EntityDetailDto();
            BeanUtils.copyProperties(e, ed);
            List<MdmAttribute> attrs = attributeMapper.selectList(
                    new LambdaQueryWrapper<MdmAttribute>()
                            .eq(MdmAttribute::getEntityId, e.getId())
                            .orderByAsc(MdmAttribute::getSortOrder)
                            .orderByAsc(MdmAttribute::getId)
            );
            ed.setAttributes(attrs);
            return ed;
        }).collect(Collectors.toList());
        dto.setEntities(entityDtos);

        List<MdmDerivedHierarchy> hierarchies = hierarchyMapper.selectList(
                new LambdaQueryWrapper<MdmDerivedHierarchy>().eq(MdmDerivedHierarchy::getModelKey, modelKey)
        );
        List<ModelDetailDto.DerivedHierarchyDto> hDtos = hierarchies.stream().map(h -> {
            ModelDetailDto.DerivedHierarchyDto hd = new ModelDetailDto.DerivedHierarchyDto();
            BeanUtils.copyProperties(h, hd);
            List<MdmDerivedHierarchyLevel> levels = hierarchyLevelMapper.selectList(
                    new LambdaQueryWrapper<MdmDerivedHierarchyLevel>()
                            .eq(MdmDerivedHierarchyLevel::getHierarchyId, h.getId())
                            .orderByAsc(MdmDerivedHierarchyLevel::getLevelNo)
            );
            hd.setLevels(levels);
            return hd;
        }).collect(Collectors.toList());
        dto.setDerivedHierarchies(hDtos);

        return dto;
    }

    public EntityDetailDto getEntityDetail(String modelKey, String entityKey) {
        MdmEntity entity = requireEntity(modelKey, entityKey);
        EntityDetailDto dto = new EntityDetailDto();
        BeanUtils.copyProperties(entity, dto);
        dto.setAttributes(attributeMapper.selectList(
                new LambdaQueryWrapper<MdmAttribute>()
                        .eq(MdmAttribute::getEntityId, entity.getId())
                        .orderByAsc(MdmAttribute::getSortOrder)
                        .orderByAsc(MdmAttribute::getId)
        ));
        return dto;
    }

    public MdmEntity requireEntity(String modelKey, String entityKey) {
        MdmEntity entity = entityMapper.selectOne(new LambdaQueryWrapper<MdmEntity>()
                .eq(MdmEntity::getModelKey, modelKey)
                .eq(MdmEntity::getEntityKey, entityKey));
        if (entity == null) {
            throw new MdmException(404, "实体不存在: " + modelKey + "." + entityKey);
        }
        return entity;
    }

    @Transactional
    public MdmModel createModel(MdmModel req) {
        if (req.getModelKey() == null || req.getModelKey().isBlank()) {
            req.setModelKey(req.getName());
        }
        IdentifierValidator.requireSafeIdentifier(req.getModelKey(), "模型");
        Long exists = modelMapper.selectCount(new LambdaQueryWrapper<MdmModel>().eq(MdmModel::getModelKey, req.getModelKey()));
        if (exists > 0) {
            throw new MdmException(400, "模型标识已存在: " + req.getModelKey());
        }
        if (req.getName() == null || req.getName().isBlank()) req.setName(req.getModelKey());
        if (req.getCnName() == null || req.getCnName().isBlank()) req.setCnName(req.getName());
        if (req.getLogRetentionDays() == null) req.setLogRetentionDays(90);
        req.setCreatedAt(LocalDateTime.now());
        req.setUpdatedAt(LocalDateTime.now());
        modelMapper.insert(req);
        return req;
    }

    /**
     * 创建新主数据模型并自动初始化默认核心主实体、物理表族、初始 VERSION_1 (Open) 与 Current 旗标
     */
    @Transactional
    public ModelDetailDto createModelWithDefaults(MdmModel req, String operator) {
        MdmModel saved = createModel(req);
        String key = saved.getModelKey();

        EntityDetailDto mainEntity = new EntityDetailDto();
        mainEntity.setEntityKey(key);
        mainEntity.setName(saved.getName());
        mainEntity.setCnName(saved.getName() + "主实体 (" + key + ")");
        mainEntity.setTableName(buildUniqueTableName(dynamicDdlService.derivePhysicalTableName(key, key)));
        mainEntity.setEntityType("Main");
        mainEntity.setSoftDelete(true);
        mainEntity.setAuditLog(true);
        mainEntity.setDescription("核心" + saved.getName() + "主数据对象");

        MdmAttribute codeAttr = new MdmAttribute();
        codeAttr.setName("Code");
        codeAttr.setLabel(saved.getName() + "编码");
        codeAttr.setKind("free");
        codeAttr.setDataType("String");
        codeAttr.setIsPrimaryKey(true);
        codeAttr.setIsUnique(true);
        codeAttr.setRequired(true);
        codeAttr.setAttrGroup("基本信息");
        codeAttr.setSortOrder(1);

        MdmAttribute nameAttr = new MdmAttribute();
        nameAttr.setName("Name");
        nameAttr.setLabel(saved.getName() + "名称");
        nameAttr.setKind("free");
        nameAttr.setDataType("String");
        nameAttr.setRequired(true);
        nameAttr.setAttrGroup("基本信息");
        nameAttr.setSortOrder(2);

        MdmAttribute statusAttr = new MdmAttribute();
        statusAttr.setName("Status");
        statusAttr.setLabel("生效状态");
        statusAttr.setKind("free");
        statusAttr.setDataType("String");
        statusAttr.setDefaultValue("Active");
        statusAttr.setAttrGroup("基本信息");
        statusAttr.setSortOrder(3);

        mainEntity.setAttributes(List.of(codeAttr, nameAttr, statusAttr));
        createOrSyncEntity(key, mainEntity);

        initDefaultVersionAndFlag(key, operator);
        return getModelDetail(key);
    }

    @Transactional
    public ModelDetailDto updateModel(String modelKey, MdmModel req) {
        MdmModel existing = modelMapper.selectOne(new LambdaQueryWrapper<MdmModel>().eq(MdmModel::getModelKey, modelKey));
        if (existing == null) {
            throw new MdmException(404, "模型不存在: " + modelKey);
        }
        if (req.getName() != null && !req.getName().isBlank()) {
            existing.setName(req.getName().trim());
        }
        if (req.getCnName() != null && !req.getCnName().isBlank()) {
            existing.setCnName(req.getCnName().trim());
        }
        if (req.getDescription() != null) {
            existing.setDescription(req.getDescription().trim());
        }
        if (req.getLogRetentionDays() != null) {
            existing.setLogRetentionDays(req.getLogRetentionDays());
        }
        existing.setUpdatedAt(LocalDateTime.now());
        modelMapper.updateById(existing);
        return getModelDetail(modelKey);
    }

    @Transactional
    public ModelDetailDto cloneModel(String sourceModelKey, String targetModelKey, String name, String cnName, String description, String operator) {
        ModelDetailDto source = getModelDetail(sourceModelKey);
        String cloneKey = (targetModelKey != null && !targetModelKey.isBlank())
                ? targetModelKey.trim()
                : sourceModelKey + "_CLONE";
        IdentifierValidator.requireSafeIdentifier(cloneKey, "克隆模型");

        Long exists = modelMapper.selectCount(new LambdaQueryWrapper<MdmModel>().eq(MdmModel::getModelKey, cloneKey));
        if (exists > 0) {
            throw new MdmException(400, "模型标识已存在: " + cloneKey);
        }

        MdmModel newModel = new MdmModel();
        newModel.setModelKey(cloneKey);
        newModel.setName((name != null && !name.isBlank()) ? name.trim() : source.getName() + "_CLONE");
        newModel.setCnName((cnName != null && !cnName.isBlank()) ? cnName.trim() : source.getCnName() + " (副本)");
        newModel.setDescription((description != null && !description.isBlank())
                ? description.trim()
                : "从 " + source.getCnName() + " 复制创建的主数据模型副本");
        newModel.setLogRetentionDays(source.getLogRetentionDays() != null ? source.getLogRetentionDays() : 90);
        createModel(newModel);

        for (EntityDetailDto srcEnt : source.getEntities()) {
            EntityDetailDto clonedEnt = new EntityDetailDto();
            clonedEnt.setEntityKey(srcEnt.getEntityKey());
            clonedEnt.setName(srcEnt.getName());
            clonedEnt.setCnName(srcEnt.getCnName());
            clonedEnt.setTableName(buildUniqueTableName(dynamicDdlService.derivePhysicalTableName(cloneKey, srcEnt.getEntityKey())));
            clonedEnt.setEntityType(srcEnt.getEntityType());
            clonedEnt.setSoftDelete(Boolean.TRUE);
            clonedEnt.setAuditLog(Boolean.TRUE);
            clonedEnt.setRequireApproval(srcEnt.getRequireApproval());
            clonedEnt.setDescription(srcEnt.getDescription());

            List<MdmAttribute> clonedAttrs = new ArrayList<>();
            for (MdmAttribute a : srcEnt.getAttributes()) {
                MdmAttribute ca = new MdmAttribute();
                BeanUtils.copyProperties(a, ca);
                ca.setId(null);
                ca.setEntityId(null);
                if (sourceModelKey.equals(ca.getDomainModel())) {
                    ca.setDomainModel(cloneKey);
                }
                clonedAttrs.add(ca);
            }
            clonedEnt.setAttributes(clonedAttrs);
            createOrSyncEntity(cloneKey, clonedEnt);
        }

        // 复制派生层级
        for (ModelDetailDto.DerivedHierarchyDto dh : source.getDerivedHierarchies()) {
            ModelDetailDto.DerivedHierarchyDto clonedDh = new ModelDetailDto.DerivedHierarchyDto();
            clonedDh.setId("dh_" + UUID.randomUUID().toString().substring(0, 8));
            clonedDh.setModelKey(cloneKey);
            clonedDh.setCode(dh.getCode());
            clonedDh.setName(dh.getName());
            clonedDh.setDescription(dh.getDescription());
            clonedDh.setAnchorNullRecursions(dh.getAnchorNullRecursions());
            List<MdmDerivedHierarchyLevel> clonedLevels = new ArrayList<>();
            for (MdmDerivedHierarchyLevel lvl : dh.getLevels()) {
                MdmDerivedHierarchyLevel cl = new MdmDerivedHierarchyLevel();
                cl.setLevelNo(lvl.getLevelNo());
                cl.setEntityKey(lvl.getEntityKey());
                cl.setForeignKeyAttr(lvl.getForeignKeyAttr());
                cl.setDisplayName(lvl.getDisplayName());
                clonedLevels.add(cl);
            }
            clonedDh.setLevels(clonedLevels);
            saveDerivedHierarchy(cloneKey, clonedDh);
        }

        initDefaultVersionAndFlag(cloneKey, operator);
        return getModelDetail(cloneKey);
    }

    @Transactional
    public void deleteModel(String modelKey) {
        MdmModel model = modelMapper.selectOne(new LambdaQueryWrapper<MdmModel>().eq(MdmModel::getModelKey, modelKey));
        if (model == null) {
            throw new MdmException(404, "模型不存在: " + modelKey);
        }
        Long totalModels = modelMapper.selectCount(new LambdaQueryWrapper<>());
        if (totalModels != null && totalModels <= 1) {
            throw new MdmException(400, "系统中至少需要保留一个主数据模型，不可删除");
        }

        List<MdmEntity> entities = entityMapper.selectList(
                new LambdaQueryWrapper<MdmEntity>().eq(MdmEntity::getModelKey, modelKey)
        );

        // 按外键依赖顺序清理关联元数据
        jdbcTemplate.update("DELETE FROM mdm_version_flag WHERE model_key = ?", modelKey);
        jdbcTemplate.update("DELETE FROM mdm_model_version WHERE model_key = ?", modelKey);
        jdbcTemplate.update("DELETE FROM mdm_business_rule WHERE model_key = ?", modelKey);
        jdbcTemplate.update("DELETE FROM mdm_rule_set_version WHERE model_key = ?", modelKey);
        jdbcTemplate.update("DELETE FROM mdm_collection WHERE model_key = ?", modelKey);

        for (MdmEntity entity : entities) {
            dynamicDdlService.dropEntityPhysicalTables(entity.getTableName(), entity.getStagingTableName());
        }

        modelMapper.deleteById(model.getId());
    }

    public Map<String, Object> checkTableNameAvailability(String tableName, String stagingTableName, Long excludeEntityId) {
        Map<String, Object> res = new LinkedHashMap<>();
        if (tableName == null || tableName.isBlank()) {
            res.put("available", false);
            res.put("message", "物理存储表名不能为空");
            return res;
        }
        String normalizedTable = tableName.trim().toLowerCase(Locale.ROOT);
        String normalizedStaging;
        try {
            IdentifierValidator.requireSafeIdentifier(normalizedTable, "物理表");
            if (normalizedTable.length() > 60) {
                res.put("available", false);
                res.put("tableName", normalizedTable);
                res.put("message", "物理存储表名长度不能超过 60 个字符（需预留 _tr/_an 后缀）");
                return res;
            }
            normalizedStaging = (stagingTableName != null && !stagingTableName.isBlank())
                    ? IdentifierValidator.requireSafeIdentifier(stagingTableName.trim().toLowerCase(Locale.ROOT), "暂存表")
                    : dynamicDdlService.deriveStagingTableName(normalizedTable, null, null);
        } catch (MdmException e) {
            res.put("available", false);
            res.put("tableName", normalizedTable);
            res.put("message", e.getMessage());
            return res;
        }
        res.put("tableName", normalizedTable);
        res.put("stagingTableName", normalizedStaging);

        if (normalizedTable.equals(normalizedStaging)) {
            res.put("available", false);
            res.put("message", "物理存储表名与暂存表名不能相同: " + normalizedTable);
            return res;
        }

        MdmEntity excludeEntity = excludeEntityId != null ? entityMapper.selectById(excludeEntityId) : null;
        Set<String> ownTables = new HashSet<>();
        if (excludeEntity != null) {
            if (excludeEntity.getTableName() != null && !excludeEntity.getTableName().isBlank()) {
                String ownTbl = excludeEntity.getTableName().trim().toLowerCase(Locale.ROOT);
                ownTables.add(ownTbl);
                ownTables.add(ownTbl + "_tr");
                ownTables.add(ownTbl + "_an");
            }
            if (excludeEntity.getStagingTableName() != null && !excludeEntity.getStagingTableName().isBlank()) {
                ownTables.add(excludeEntity.getStagingTableName().trim().toLowerCase(Locale.ROOT));
            }
        }

        // 1. 检查 mdm_entity 元数据冲突（主表与暂存表交叉查重）
        LambdaQueryWrapper<MdmEntity> tableDupQ = new LambdaQueryWrapper<MdmEntity>()
                .and(w -> w.eq(MdmEntity::getTableName, normalizedTable)
                        .or().eq(MdmEntity::getStagingTableName, normalizedTable));
        if (excludeEntityId != null) {
            tableDupQ.ne(MdmEntity::getId, excludeEntityId);
        }
        if (entityMapper.selectCount(tableDupQ) > 0) {
            res.put("available", false);
            res.put("conflictField", "tableName");
            res.put("conflictTable", normalizedTable);
            res.put("message", "物理存储表名已存在，不可重复创建: " + normalizedTable);
            return res;
        }

        LambdaQueryWrapper<MdmEntity> stgDupQ = new LambdaQueryWrapper<MdmEntity>()
                .and(w -> w.eq(MdmEntity::getTableName, normalizedStaging)
                        .or().eq(MdmEntity::getStagingTableName, normalizedStaging));
        if (excludeEntityId != null) {
            stgDupQ.ne(MdmEntity::getId, excludeEntityId);
        }
        if (entityMapper.selectCount(stgDupQ) > 0) {
            res.put("available", false);
            res.put("conflictField", "stagingTableName");
            res.put("conflictTable", normalizedStaging);
            res.put("message", "暂存表名已被其他实体占用，不可重复创建: " + normalizedStaging);
            return res;
        }

        // 2. 检查 PostgreSQL 数据库真实表（覆盖静态元数据表、系统表及关联 _tr/_an 表）
        List<String> candidates = List.of(
                normalizedTable,
                normalizedTable + "_tr",
                normalizedTable + "_an",
                normalizedStaging
        );
        for (String tbl : candidates) {
            if (ownTables.contains(tbl)) {
                continue;
            }
            Integer exists = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?",
                    Integer.class, tbl
            );
            if (exists != null && exists > 0) {
                boolean isStg = tbl.equals(normalizedStaging);
                res.put("available", false);
                res.put("conflictField", isStg ? "stagingTableName" : "tableName");
                res.put("conflictTable", tbl);
                res.put("message", (isStg ? "数据库中已存在同名暂存表: " : "数据库中已存在同名物理表: ") + tbl);
                return res;
            }
        }

        res.put("available", true);
        res.put("message", "表名可用");
        return res;
    }

    private void assertTableNamesAvailable(String tableName, String stagingTableName, Long excludeEntityId) {
        Map<String, Object> check = checkTableNameAvailability(tableName, stagingTableName, excludeEntityId);
        if (!Boolean.TRUE.equals(check.get("available"))) {
            throw new MdmException(400, String.valueOf(check.get("message")));
        }
    }

    @Transactional
    public EntityDetailDto createEntityStrict(String modelKey, EntityDetailDto req) {
        MdmModel model = modelMapper.selectOne(new LambdaQueryWrapper<MdmModel>().eq(MdmModel::getModelKey, modelKey));
        if (model == null) {
            throw new MdmException(404, "模型不存在: " + modelKey);
        }
        String entityKey = req.getEntityKey() != null && !req.getEntityKey().isBlank() ? req.getEntityKey().trim() : req.getName();
        IdentifierValidator.requireSafeIdentifier(entityKey, "实体");

        Long dup = entityMapper.selectCount(new LambdaQueryWrapper<MdmEntity>()
                .eq(MdmEntity::getModelKey, modelKey)
                .eq(MdmEntity::getEntityKey, entityKey));
        if (dup != null && dup > 0) {
            throw new MdmException(400, "实体标识 " + entityKey + " 在当前模型中已存在");
        }

        String entityType = req.getEntityType() != null ? req.getEntityType() : "Extend";
        if ("Main".equalsIgnoreCase(entityType)) {
            Long mainCount = entityMapper.selectCount(new LambdaQueryWrapper<MdmEntity>()
                    .eq(MdmEntity::getModelKey, modelKey)
                    .eq(MdmEntity::getEntityType, "Main"));
            if (mainCount != null && mainCount > 0) {
                throw new MdmException(400, "当前模型已存在核心主实体，一个模型只允许有一个核心主实体");
            }
        }

        String resolvedTableName = (req.getTableName() != null && !req.getTableName().isBlank())
                ? req.getTableName().trim().toLowerCase(Locale.ROOT)
                : dynamicDdlService.derivePhysicalTableName(modelKey, entityKey);
        String resolvedStagingName = dynamicDdlService.deriveStagingTableName(resolvedTableName, modelKey, entityKey);
        assertTableNamesAvailable(resolvedTableName, resolvedStagingName, null);

        req.setEntityKey(entityKey);
        req.setEntityType(entityType);
        req.setTableName(resolvedTableName);
        req.setStagingTableName(resolvedStagingName);
        return createOrSyncEntity(modelKey, req);
    }

    @Transactional
    public EntityDetailDto updateEntity(String modelKey, String entityKey, EntityDetailDto req) {
        MdmEntity existing = requireEntity(modelKey, entityKey);

        String targetType = req.getEntityType() != null && !req.getEntityType().isBlank()
                ? req.getEntityType() : existing.getEntityType();

        List<MdmEntity> modelEntities = entityMapper.selectList(
                new LambdaQueryWrapper<MdmEntity>().eq(MdmEntity::getModelKey, modelKey)
        );
        boolean otherHasMain = modelEntities.stream()
                .anyMatch(e -> !e.getEntityKey().equals(entityKey) && "Main".equalsIgnoreCase(e.getEntityType()));

        if ("Main".equalsIgnoreCase(targetType) && otherHasMain) {
            throw new MdmException(400, "当前模型已存在核心主实体，一个模型只允许有一个核心主实体");
        }
        if ("Main".equalsIgnoreCase(existing.getEntityType()) && !"Main".equalsIgnoreCase(targetType) && !otherHasMain) {
            throw new MdmException(400, "每个模型必须保留一个核心主实体，不可修改其分类");
        }

        String oldTableName = existing.getTableName();
        String oldStagingTableName = existing.getStagingTableName();
        String newTableName = (req.getTableName() != null && !req.getTableName().isBlank())
                ? IdentifierValidator.requireSafeIdentifier(req.getTableName().trim().toLowerCase(Locale.ROOT), "物理表")
                : oldTableName;

        if (!newTableName.equals(oldTableName)) {
            String derivedStg = dynamicDdlService.deriveStagingTableName(newTableName, modelKey, entityKey);
            assertTableNamesAvailable(newTableName, derivedStg, existing.getId());
            dynamicDdlService.renameEntityPhysicalTables(oldTableName, newTableName);
            existing.setTableName(newTableName);
            existing.setStagingTableName(derivedStg);
        }
        if (req.getStagingTableName() != null && !req.getStagingTableName().isBlank()) {
            String reqStg = IdentifierValidator.requireSafeIdentifier(req.getStagingTableName().trim().toLowerCase(Locale.ROOT), "暂存表");
            if (!reqStg.equals(existing.getStagingTableName())) {
                assertTableNamesAvailable(existing.getTableName(), reqStg, existing.getId());
                existing.setStagingTableName(reqStg);
            }
        } else if (existing.getStagingTableName() == null || existing.getStagingTableName().isBlank()) {
            existing.setStagingTableName(dynamicDdlService.deriveStagingTableName(existing.getTableName(), modelKey, entityKey));
        }
        if (oldStagingTableName != null && !oldStagingTableName.isBlank() && !oldStagingTableName.equals(existing.getStagingTableName())) {
            dynamicDdlService.renameStagingTable(oldStagingTableName, existing.getStagingTableName());
        }

        if (req.getName() != null && !req.getName().isBlank()) existing.setName(req.getName().trim());
        if (req.getCnName() != null && !req.getCnName().isBlank()) existing.setCnName(req.getCnName().trim());
        existing.setEntityType(targetType);
        existing.setSoftDelete(Boolean.TRUE);
        existing.setAuditLog(Boolean.TRUE);
        if (req.getRequireApproval() != null) existing.setRequireApproval(req.getRequireApproval());
        if (req.getDescription() != null) existing.setDescription(req.getDescription().trim());
        existing.setUpdatedAt(LocalDateTime.now());
        entityMapper.updateById(existing);

        List<MdmAttribute> attrs = attributeMapper.selectList(
                new LambdaQueryWrapper<MdmAttribute>().eq(MdmAttribute::getEntityId, existing.getId()).orderByAsc(MdmAttribute::getSortOrder)
        );
        dynamicDdlService.syncStagingTable(existing, attrs);

        return getEntityDetail(modelKey, entityKey);
    }

    @Transactional
    public void deleteEntity(String modelKey, String entityKey) {
        MdmEntity existing = requireEntity(modelKey, entityKey);
        Long entityCount = entityMapper.selectCount(new LambdaQueryWrapper<MdmEntity>()
                .eq(MdmEntity::getModelKey, modelKey));
        if (entityCount != null && entityCount <= 1) {
            throw new MdmException(400, "当前模型下至少需保留一个实体，不可删除");
        }
        if ("Main".equalsIgnoreCase(existing.getEntityType())) {
            throw new MdmException(400, "核心主实体是模型的核心业务对象，不可删除");
        }

        jdbcTemplate.update("DELETE FROM mdm_business_rule WHERE model_key = ? AND entity_key = ?", modelKey, entityKey);
        jdbcTemplate.update("DELETE FROM mdm_rule_set_version WHERE model_key = ? AND entity_key = ?", modelKey, entityKey);
        jdbcTemplate.update("DELETE FROM mdm_collection WHERE model_key = ? AND entity_key = ?", modelKey, entityKey);
        jdbcTemplate.update(
                "DELETE FROM mdm_derived_hierarchy_level WHERE entity_key = ? AND hierarchy_id IN (SELECT id FROM mdm_derived_hierarchy WHERE model_key = ?)",
                entityKey, modelKey
        );

        dynamicDdlService.dropEntityPhysicalTables(existing.getTableName(), existing.getStagingTableName());
        entityMapper.deleteById(existing.getId());
    }

    @Transactional
    public EntityDetailDto createOrSyncEntity(String modelKey, EntityDetailDto req) {
        MdmModel model = modelMapper.selectOne(new LambdaQueryWrapper<MdmModel>().eq(MdmModel::getModelKey, modelKey));
        if (model == null) {
            throw new MdmException(404, "模型不存在: " + modelKey);
        }
        String entityKey = req.getEntityKey() != null ? req.getEntityKey() : req.getName();
        IdentifierValidator.requireSafeIdentifier(entityKey, "实体");

        MdmEntity existing = entityMapper.selectOne(new LambdaQueryWrapper<MdmEntity>()
                .eq(MdmEntity::getModelKey, modelKey)
                .eq(MdmEntity::getEntityKey, entityKey));

        MdmEntity entity = existing != null ? existing : new MdmEntity();
        entity.setModelKey(modelKey);
        entity.setEntityKey(entityKey);
        entity.setName(req.getName() != null ? req.getName() : entityKey);
        entity.setCnName(req.getCnName() != null ? req.getCnName() : entity.getName());
        String tableName = req.getTableName() != null && !req.getTableName().isBlank()
                ? IdentifierValidator.requireSafeIdentifier(req.getTableName().toLowerCase(Locale.ROOT), "物理表")
                : IdentifierValidator.requireSafeIdentifier(dynamicDdlService.derivePhysicalTableName(modelKey, entityKey), "物理表");
        entity.setTableName(tableName);
        String stagingTableName = (req.getStagingTableName() != null && !req.getStagingTableName().isBlank())
                ? IdentifierValidator.requireSafeIdentifier(req.getStagingTableName().trim().toLowerCase(Locale.ROOT), "暂存表")
                : dynamicDdlService.deriveStagingTableName(tableName, modelKey, entityKey);
        entity.setStagingTableName(stagingTableName);
        entity.setEntityType(req.getEntityType() != null ? req.getEntityType() : "Main");
        entity.setSoftDelete(Boolean.TRUE);
        entity.setAuditLog(Boolean.TRUE);
        entity.setRequireApproval(req.getRequireApproval() != null ? req.getRequireApproval() : Boolean.FALSE);
        entity.setDescription(req.getDescription());
        if (entity.getCodeSeed() == null) entity.setCodeSeed(1000L);
        if (entity.getLargestCodeValue() == null) entity.setLargestCodeValue(1000L);
        entity.setUpdatedAt(LocalDateTime.now());

        if (existing == null) {
            entity.setCreatedAt(LocalDateTime.now());
            entityMapper.insert(entity);
        } else {
            entityMapper.updateById(entity);
        }

        // 确保默认包含 Code 与 Name 系统业务属性
        List<MdmAttribute> attrs = req.getAttributes() != null ? new ArrayList<>(req.getAttributes()) : new ArrayList<>();
        ensureDefaultAttr(attrs, "Code", "编码", true, 1);
        ensureDefaultAttr(attrs, "Name", "名称", false, 2);

        int order = 1;
        for (MdmAttribute attr : attrs) {
            saveAttributeInternal(entity, attr, order++);
        }

        List<MdmAttribute> savedAttrs = attributeMapper.selectList(
                new LambdaQueryWrapper<MdmAttribute>().eq(MdmAttribute::getEntityId, entity.getId()).orderByAsc(MdmAttribute::getSortOrder)
        );
        dynamicDdlService.syncEntityPhysicalTables(entity, savedAttrs);
        return getEntityDetail(modelKey, entityKey);
    }

    private void ensureDefaultAttr(List<MdmAttribute> attrs, String name, String label, boolean pk, int order) {
        boolean found = attrs.stream().anyMatch(a -> name.equalsIgnoreCase(a.getName()));
        if (!found) {
            MdmAttribute a = new MdmAttribute();
            a.setName(name);
            a.setLabel(label);
            a.setKind("free");
            a.setDataType("String");
            a.setIsPrimaryKey(pk);
            a.setIsUnique(pk);
            a.setRequired(true);
            a.setAttrGroup("基本信息");
            a.setSortOrder(order);
            attrs.add(0, a);
        }
    }

    @Transactional
    public MdmAttribute createAttributeStrict(String modelKey, String entityKey, MdmAttribute req) {
        MdmEntity entity = requireEntity(modelKey, entityKey);
        if (req.getName() == null || req.getName().isBlank()) {
            throw new MdmException(400, "属性物理标识不能为空");
        }
        String name = req.getName().trim();
        IdentifierValidator.requireSafeIdentifier(name, "属性");
        Long dup = attributeMapper.selectCount(new LambdaQueryWrapper<MdmAttribute>()
                .eq(MdmAttribute::getEntityId, entity.getId())
                .eq(MdmAttribute::getName, name));
        if (dup != null && dup > 0) {
            throw new MdmException(400, "属性物理标识 " + name + " 已存在，不可重复");
        }
        req.setName(name);
        return addOrUpdateAttribute(modelKey, entityKey, req);
    }

    @Transactional
    public MdmAttribute addOrUpdateAttribute(String modelKey, String entityKey, MdmAttribute req) {
        MdmEntity entity = requireEntity(modelKey, entityKey);
        int nextOrder = nextAttributeSortOrder(entity.getId());
        MdmAttribute saved = saveAttributeInternal(entity, req, req.getSortOrder() != null ? req.getSortOrder() : nextOrder);
        dynamicDdlService.addAttributeColumn(entity.getTableName(), saved);
        dynamicDdlService.addStagingAttributeColumn(dynamicDdlService.resolveStagingTableName(entity), saved);
        if (Boolean.TRUE.equals(saved.getEncrypted())) {
            dynamicDdlService.backfillEncryptedColumn(entity.getTableName(), saved);
        }
        return saved;
    }

    @Transactional
    public MdmAttribute updateAttribute(String modelKey, String entityKey, String attrName, MdmAttribute req) {
        MdmEntity entity = requireEntity(modelKey, entityKey);
        MdmAttribute existing = attributeMapper.selectOne(new LambdaQueryWrapper<MdmAttribute>()
                .eq(MdmAttribute::getEntityId, entity.getId())
                .eq(MdmAttribute::getName, attrName));
        if (existing == null) {
            throw new MdmException(404, "属性不存在: " + attrName);
        }

        String newName = (req.getName() != null && !req.getName().isBlank()) ? req.getName().trim() : attrName;
        IdentifierValidator.requireSafeIdentifier(newName, "属性");

        boolean isCore = "Code".equals(attrName) || "Name".equals(attrName);
        if (isCore && !newName.equals(attrName)) {
            throw new MdmException(400, "「" + attrName + "」是实体的核心基准属性，物理标识不允许修改");
        }

        if (!newName.equals(attrName)) {
            Long dup = attributeMapper.selectCount(new LambdaQueryWrapper<MdmAttribute>()
                    .eq(MdmAttribute::getEntityId, entity.getId())
                    .eq(MdmAttribute::getName, newName));
            if (dup != null && dup > 0) {
                throw new MdmException(400, "属性物理标识 " + newName + " 已被其他属性占用");
            }
            String oldCol = dynamicDdlService.resolveColumnName(existing);
            String newCol = (req.getColumnName() != null && !req.getColumnName().isBlank())
                    ? IdentifierValidator.requireSafeIdentifier(req.getColumnName().toLowerCase(Locale.ROOT), "物理列")
                    : IdentifierValidator.toSnakeIdentifier(newName);
            dynamicDdlService.renameAttributeColumn(entity.getTableName(), oldCol, newCol);
            dynamicDdlService.renameStagingAttributeColumn(dynamicDdlService.resolveStagingTableName(entity), oldCol, newCol);
            existing.setName(newName);
            existing.setColumnName(newCol);
        }

        if (req.getLabel() != null && !req.getLabel().isBlank()) existing.setLabel(req.getLabel().trim());
        if (req.getKind() != null) existing.setKind(req.getKind());
        if (req.getDataType() != null) existing.setDataType(req.getDataType());
        if ("domain".equals(existing.getKind())) {
            existing.setDataType("DomainRef");
            existing.setDomainModel(req.getDomainModel() != null ? req.getDomainModel() : modelKey);
            existing.setDomainEntity(req.getDomainEntity());
        } else if ("file".equals(existing.getKind())) {
            existing.setDataType("File");
            existing.setDomainModel(null);
            existing.setDomainEntity(null);
        } else {
            existing.setDomainModel(null);
            existing.setDomainEntity(null);
        }
        if (req.getLength() != null) existing.setLength(req.getLength());
        if (req.getPrecisionVal() != null) existing.setPrecisionVal(req.getPrecisionVal());
        existing.setNumberMask(req.getNumberMask());
        existing.setDateFormat(req.getDateFormat());
        if (req.getDisplayWidth() != null) existing.setDisplayWidth(req.getDisplayWidth());
        if (req.getDefaultValue() != null) existing.setDefaultValue(req.getDefaultValue());
        if (!isCore) {
            if (req.getSecurityLevel() != null && !req.getSecurityLevel().isBlank()) {
                existing.setSecurityLevel(req.getSecurityLevel().trim().toUpperCase(Locale.ROOT));
            }
            if ("CONFIDENTIAL".equalsIgnoreCase(existing.getSecurityLevel())) {
                existing.setEncrypted(true);
            } else if (req.getEncrypted() != null) {
                existing.setEncrypted(req.getEncrypted());
            }
            if (req.getMaskRule() != null) existing.setMaskRule(req.getMaskRule());
        } else {
            existing.setSecurityLevel("PUBLIC");
            existing.setEncrypted(false);
            existing.setMaskRule("none");
        }
        if (req.getAttrGroup() != null) existing.setAttrGroup(req.getAttrGroup());

        if ("Code".equals(attrName)) {
            existing.setIsPrimaryKey(true);
            existing.setIsUnique(true);
            existing.setRequired(true);
        } else if ("Name".equals(attrName)) {
            existing.setRequired(true);
            if (req.getIsUnique() != null) existing.setIsUnique(req.getIsUnique());
        } else {
            if (req.getRequired() != null) existing.setRequired(req.getRequired());
            if (req.getIsUnique() != null) existing.setIsUnique(req.getIsUnique());
        }
        if (req.getSortOrder() != null) existing.setSortOrder(req.getSortOrder());

        attributeMapper.updateById(existing);
        dynamicDdlService.addAttributeColumn(entity.getTableName(), existing);
        dynamicDdlService.addStagingAttributeColumn(dynamicDdlService.resolveStagingTableName(entity), existing);
        if (Boolean.TRUE.equals(existing.getEncrypted())) {
            dynamicDdlService.backfillEncryptedColumn(entity.getTableName(), existing);
        }
        return existing;
    }

    @Transactional
    public void deleteAttribute(String modelKey, String entityKey, String attrName) {
        if ("Code".equalsIgnoreCase(attrName) || "Name".equalsIgnoreCase(attrName)) {
            throw new MdmException(400, "「" + attrName + "」是实体的核心基准属性，不允许删除");
        }
        MdmEntity entity = requireEntity(modelKey, entityKey);
        Long count = attributeMapper.selectCount(new LambdaQueryWrapper<MdmAttribute>()
                .eq(MdmAttribute::getEntityId, entity.getId()));
        if (count != null && count <= 1) {
            throw new MdmException(400, "实体至少需保留一个属性字段，不可删除");
        }
        MdmAttribute attr = attributeMapper.selectOne(new LambdaQueryWrapper<MdmAttribute>()
                .eq(MdmAttribute::getEntityId, entity.getId())
                .eq(MdmAttribute::getName, attrName));
        if (attr == null) {
            throw new MdmException(404, "属性不存在: " + attrName);
        }
        String col = dynamicDdlService.resolveColumnName(attr);
        attributeMapper.deleteById(attr.getId());
        dynamicDdlService.dropAttributeColumn(entity.getTableName(), col);
        dynamicDdlService.dropStagingAttributeColumn(dynamicDdlService.resolveStagingTableName(entity), col);
    }

    @Transactional
    public List<MdmAttribute> reorderAttributes(String modelKey, String entityKey, List<String> attributeNames) {
        MdmEntity entity = requireEntity(modelKey, entityKey);
        if (attributeNames == null || attributeNames.isEmpty()) {
            throw new MdmException(400, "排序属性列表不能为空");
        }
        List<MdmAttribute> attrs = attributeMapper.selectList(new LambdaQueryWrapper<MdmAttribute>()
                .eq(MdmAttribute::getEntityId, entity.getId()));
        Map<String, MdmAttribute> byName = attrs.stream()
                .collect(Collectors.toMap(MdmAttribute::getName, a -> a));

        int order = 1;
        Set<String> seen = new HashSet<>();
        for (String name : attributeNames) {
            MdmAttribute attr = byName.get(name);
            if (attr != null && seen.add(name)) {
                attr.setSortOrder(order++);
                attributeMapper.updateById(attr);
            }
        }
        for (MdmAttribute a : attrs) {
            if (!seen.contains(a.getName())) {
                a.setSortOrder(order++);
                attributeMapper.updateById(a);
            }
        }
        return attributeMapper.selectList(new LambdaQueryWrapper<MdmAttribute>()
                .eq(MdmAttribute::getEntityId, entity.getId())
                .orderByAsc(MdmAttribute::getSortOrder)
                .orderByAsc(MdmAttribute::getId));
    }

    private int nextAttributeSortOrder(Long entityId) {
        Integer max = jdbcTemplate.queryForObject(
                "SELECT COALESCE(MAX(sort_order), 0) FROM mdm_attribute WHERE entity_id = ?",
                Integer.class, entityId
        );
        return (max != null ? max : 0) + 1;
    }

    private MdmAttribute saveAttributeInternal(MdmEntity entity, MdmAttribute req, int defaultOrder) {
        IdentifierValidator.requireSafeIdentifier(req.getName(), "属性");
        MdmAttribute existing = attributeMapper.selectOne(new LambdaQueryWrapper<MdmAttribute>()
                .eq(MdmAttribute::getEntityId, entity.getId())
                .eq(MdmAttribute::getName, req.getName()));
        MdmAttribute attr = existing != null ? existing : new MdmAttribute();
        attr.setEntityId(entity.getId());
        attr.setName(req.getName());
        attr.setLabel(req.getLabel() != null ? req.getLabel() : req.getName());
        attr.setColumnName(req.getColumnName() != null && !req.getColumnName().isBlank()
                ? IdentifierValidator.requireSafeIdentifier(req.getColumnName().toLowerCase(Locale.ROOT), "物理列")
                : IdentifierValidator.toSnakeIdentifier(req.getName()));
        attr.setKind(req.getKind() != null ? req.getKind() : "free");
        attr.setDataType(req.getDataType() != null ? req.getDataType() : "String");
        attr.setDomainModel(req.getDomainModel());
        attr.setDomainEntity(req.getDomainEntity());
        attr.setLength(req.getLength() != null ? req.getLength() : 255);
        attr.setPrecisionVal(req.getPrecisionVal() != null ? req.getPrecisionVal() : 2);
        attr.setNumberMask(req.getNumberMask());
        attr.setDateFormat(req.getDateFormat());
        attr.setDisplayWidth(req.getDisplayWidth() != null ? req.getDisplayWidth() : 50);
        attr.setDefaultValue(req.getDefaultValue());
        boolean isCoreAttr = "Code".equalsIgnoreCase(req.getName()) || "Name".equalsIgnoreCase(req.getName());
        String secLevel = isCoreAttr ? "PUBLIC" : (req.getSecurityLevel() != null && !req.getSecurityLevel().isBlank()
                ? req.getSecurityLevel().trim().toUpperCase(Locale.ROOT) : "PUBLIC");
        boolean enc = !isCoreAttr && ("CONFIDENTIAL".equalsIgnoreCase(secLevel) || Boolean.TRUE.equals(req.getEncrypted()));
        attr.setSecurityLevel(secLevel);
        attr.setEncrypted(enc);
        attr.setMaskRule(isCoreAttr ? "none" : (req.getMaskRule() != null ? req.getMaskRule() : "none"));
        attr.setAttrGroup(req.getAttrGroup() != null ? req.getAttrGroup() : "基本信息");
        attr.setIsPrimaryKey(Boolean.TRUE.equals(req.getIsPrimaryKey()));
        attr.setIsUnique(Boolean.TRUE.equals(req.getIsUnique()));
        attr.setRequired(Boolean.TRUE.equals(req.getRequired()));
        attr.setSortOrder(req.getSortOrder() != null ? req.getSortOrder() : defaultOrder);

        if (existing == null) {
            attributeMapper.insert(attr);
        } else {
            attributeMapper.updateById(attr);
        }
        return attr;
    }

    @Transactional
    public ModelDetailDto.DerivedHierarchyDto saveDerivedHierarchy(String modelKey, ModelDetailDto.DerivedHierarchyDto req) {
        if (req.getLevels() == null || req.getLevels().size() < 2) {
            throw new MdmException(400, "派生层级至少需配置 2 个级别（顶层分类实体 + 底层实体）");
        }
        if (req.getId() == null || req.getId().isBlank()) {
            req.setId("dh_" + UUID.randomUUID().toString().substring(0, 8));
        }
        req.setModelKey(modelKey);
        if (req.getAnchorNullRecursions() == null) req.setAnchorNullRecursions(false);

        MdmDerivedHierarchy existing = hierarchyMapper.selectById(req.getId());
        if (existing == null) {
            hierarchyMapper.insert(req);
        } else {
            hierarchyMapper.updateById(req);
        }

        hierarchyLevelMapper.delete(new LambdaQueryWrapper<MdmDerivedHierarchyLevel>()
                .eq(MdmDerivedHierarchyLevel::getHierarchyId, req.getId()));
        for (int i = 0; i < req.getLevels().size(); i++) {
            MdmDerivedHierarchyLevel lvl = req.getLevels().get(i);
            lvl.setId(null);
            lvl.setHierarchyId(req.getId());
            lvl.setLevelNo(i + 1);
            if (i == 0) {
                lvl.setForeignKeyAttr(null);
            }
            hierarchyLevelMapper.insert(lvl);
        }
        return req;
    }

    @Transactional
    public void deleteDerivedHierarchy(String modelKey, String hierarchyId) {
        MdmDerivedHierarchy existing = hierarchyMapper.selectOne(new LambdaQueryWrapper<MdmDerivedHierarchy>()
                .eq(MdmDerivedHierarchy::getModelKey, modelKey)
                .eq(MdmDerivedHierarchy::getId, hierarchyId));
        if (existing == null) {
            throw new MdmException(404, "派生层级不存在: " + hierarchyId);
        }
        hierarchyLevelMapper.delete(new LambdaQueryWrapper<MdmDerivedHierarchyLevel>()
                .eq(MdmDerivedHierarchyLevel::getHierarchyId, hierarchyId));
        hierarchyMapper.deleteById(hierarchyId);
    }

    // ===================== MDS 集合 (_CN / _CM) 管理 =====================

    public List<Map<String, Object>> listCollections(String modelKey, String entityKey) {
        List<MdmCollection> cols = collectionMapper.selectList(new LambdaQueryWrapper<MdmCollection>()
                .eq(MdmCollection::getModelKey, modelKey)
                .eq(MdmCollection::getEntityKey, entityKey)
                .orderByAsc(MdmCollection::getCode));
        return cols.stream().map(this::buildCollectionMap).collect(Collectors.toList());
    }

    @Transactional
    public Map<String, Object> saveCollection(MdmCollection col, List<MdmCollectionMember> members) {
        if (col.getCode() == null || col.getCode().isBlank()) {
            throw new MdmException(400, "集合代码 (code) 不能为空");
        }
        if (col.getName() == null || col.getName().isBlank()) {
            throw new MdmException(400, "集合名称 (name) 不能为空");
        }
        col.setCode(col.getCode().trim());
        col.setName(col.getName().trim());

        boolean isNew = col.getId() == null || col.getId().isBlank() || collectionMapper.selectById(col.getId()) == null;
        if (isNew) {
            if (col.getId() == null || col.getId().isBlank()) {
                col.setId("col_" + UUID.randomUUID().toString().substring(0, 8));
            }
            Long dup = collectionMapper.selectCount(new LambdaQueryWrapper<MdmCollection>()
                    .eq(MdmCollection::getModelKey, col.getModelKey())
                    .eq(MdmCollection::getEntityKey, col.getEntityKey())
                    .eq(MdmCollection::getCode, col.getCode()));
            if (dup != null && dup > 0) {
                throw new MdmException(400, "集合代码 " + col.getCode() + " 在当前实体中已存在");
            }
            collectionMapper.insert(col);
        } else {
            MdmCollection oldCol = collectionMapper.selectById(col.getId());
            Long dup = collectionMapper.selectCount(new LambdaQueryWrapper<MdmCollection>()
                    .eq(MdmCollection::getModelKey, col.getModelKey())
                    .eq(MdmCollection::getEntityKey, col.getEntityKey())
                    .eq(MdmCollection::getCode, col.getCode())
                    .ne(MdmCollection::getId, col.getId()));
            if (dup != null && dup > 0) {
                throw new MdmException(400, "集合代码 " + col.getCode() + " 已被其他集合占用");
            }
            collectionMapper.updateById(col);
            // 若集合 code 发生变化，同步更新其他集合中指向该子集合的引用
            if (oldCol != null && !oldCol.getCode().equals(col.getCode())) {
                jdbcTemplate.update(
                        "UPDATE mdm_collection_member SET member_code = ?, member_name = ? WHERE child_type = 3 AND member_code = ? AND collection_id IN (SELECT id FROM mdm_collection WHERE model_key = ? AND entity_key = ?)",
                        col.getCode(), col.getName() + " 集合", oldCol.getCode(), col.getModelKey(), col.getEntityKey()
                );
            }
        }

        // 仅当调用方显式传入 members 时才重写成员表；编辑基本信息传 null 时保留原有成员
        if (members != null) {
            replaceCollectionMembersInternal(col, members);
        }
        return buildCollectionMap(collectionMapper.selectById(col.getId()));
    }

    @Transactional
    public void deleteCollection(String modelKey, String entityKey, String collectionId) {
        MdmCollection col = requireCollection(modelKey, entityKey, collectionId);
        // 清理同实体其他集合中嵌套引用该集合的记录
        jdbcTemplate.update(
                "DELETE FROM mdm_collection_member WHERE child_type = 3 AND member_code = ? AND collection_id IN (SELECT id FROM mdm_collection WHERE model_key = ? AND entity_key = ?)",
                col.getCode(), modelKey, entityKey
        );
        collectionMemberMapper.delete(new LambdaQueryWrapper<MdmCollectionMember>()
                .eq(MdmCollectionMember::getCollectionId, collectionId));
        collectionMapper.deleteById(collectionId);
    }

    @Transactional
    public Map<String, Object> updateCollectionMembers(
            String modelKey,
            String entityKey,
            String collectionId,
            List<MdmCollectionMember> members) {
        MdmCollection col = requireCollection(modelKey, entityKey, collectionId);
        replaceCollectionMembersInternal(col, members != null ? members : List.of());
        return buildCollectionMap(col);
    }

    @Transactional
    public MdmCollectionMember updateCollectionMemberWeight(
            String modelKey,
            String entityKey,
            String collectionId,
            String memberCode,
            BigDecimal weight) {
        requireCollection(modelKey, entityKey, collectionId);
        validateWeight(weight);
        MdmCollectionMember member = collectionMemberMapper.selectOne(new LambdaQueryWrapper<MdmCollectionMember>()
                .eq(MdmCollectionMember::getCollectionId, collectionId)
                .eq(MdmCollectionMember::getMemberCode, memberCode));
        if (member == null) {
            throw new MdmException(404, "集合中未找到成员: " + memberCode);
        }
        member.setWeight(weight != null ? weight : BigDecimal.ZERO);
        collectionMemberMapper.updateById(member);
        return member;
    }

    @Transactional
    public void removeCollectionMember(String modelKey, String entityKey, String collectionId, String memberCode) {
        requireCollection(modelKey, entityKey, collectionId);
        int deleted = collectionMemberMapper.delete(new LambdaQueryWrapper<MdmCollectionMember>()
                .eq(MdmCollectionMember::getCollectionId, collectionId)
                .eq(MdmCollectionMember::getMemberCode, memberCode));
        if (deleted == 0) {
            throw new MdmException(404, "集合中未找到成员: " + memberCode);
        }
    }

    public String exportCollectionsCsv(String modelKey, String entityKey) {
        List<Map<String, Object>> cols = listCollections(modelKey, entityKey);
        StringBuilder sb = new StringBuilder();
        sb.append('﻿');
        sb.append("集合代码 (Code),集合名称 (Name),描述说明 (Description),负责人 (Owner),成员数量 (Count)\n");
        for (Map<String, Object> c : cols) {
            @SuppressWarnings("unchecked")
            List<MdmCollectionMember> members = (List<MdmCollectionMember>) c.get("members");
            sb.append(csvEscape(c.get("code"))).append(',')
              .append(csvEscape(c.get("name"))).append(',')
              .append(csvEscape(c.get("description"))).append(',')
              .append(csvEscape(c.get("owner"))).append(',')
              .append(members != null ? members.size() : 0)
              .append('\n');
        }
        return sb.toString();
    }

    private void replaceCollectionMembersInternal(MdmCollection col, List<MdmCollectionMember> members) {
        // 校验权重范围与嵌套集合防环
        List<Map<String, Object>> allEntityCols = listCollections(col.getModelKey(), col.getEntityKey());
        for (MdmCollectionMember m : members) {
            validateWeight(m.getWeight());
            if (Integer.valueOf(3).equals(m.getChildType())) {
                if (wouldCreateCollectionCycle(col.getCode(), m.getMemberCode(), allEntityCols)) {
                    throw new MdmException(400, "集合嵌套防环拦截：将子集合 [" + m.getMemberCode() + "] 加入 [" + col.getCode() + "] 会形成闭环");
                }
            }
        }

        collectionMemberMapper.delete(new LambdaQueryWrapper<MdmCollectionMember>()
                .eq(MdmCollectionMember::getCollectionId, col.getId()));
        int idx = 1;
        for (MdmCollectionMember m : members) {
            m.setId(null);
            m.setCollectionId(col.getId());
            if (m.getChildType() == null) m.setChildType(1);
            if (m.getWeight() == null) m.setWeight(BigDecimal.ZERO);
            if (m.getSortOrder() == null) m.setSortOrder(idx);
            idx++;
            collectionMemberMapper.insert(m);
        }
    }

    @SuppressWarnings("unchecked")
    private boolean wouldCreateCollectionCycle(String sourceColCode, String candidateColCode, List<Map<String, Object>> allCols) {
        if (Objects.equals(sourceColCode, candidateColCode)) return true;
        Map<String, List<MdmCollectionMember>> graph = new HashMap<>();
        for (Map<String, Object> c : allCols) {
            graph.put(String.valueOf(c.get("code")), (List<MdmCollectionMember>) c.getOrDefault("members", List.of()));
        }
        Set<String> visited = new HashSet<>();
        Deque<String> queue = new ArrayDeque<>();
        queue.add(candidateColCode);
        while (!queue.isEmpty()) {
            String cur = queue.poll();
            if (!visited.add(cur)) continue;
            for (MdmCollectionMember m : graph.getOrDefault(cur, List.of())) {
                if (Integer.valueOf(3).equals(m.getChildType())) {
                    if (Objects.equals(m.getMemberCode(), sourceColCode)) return true;
                    queue.add(m.getMemberCode());
                }
            }
        }
        return false;
    }

    private void validateWeight(BigDecimal weight) {
        if (weight == null) return;
        if (weight.compareTo(BigDecimal.ZERO) < 0 || weight.compareTo(BigDecimal.ONE) > 0) {
            throw new MdmException(400, "集合成员权重必须在 [0.00, 1.00] 区间内，当前值: " + weight);
        }
    }

    private MdmCollection requireCollection(String modelKey, String entityKey, String collectionId) {
        MdmCollection col = collectionMapper.selectOne(new LambdaQueryWrapper<MdmCollection>()
                .eq(MdmCollection::getId, collectionId)
                .eq(MdmCollection::getModelKey, modelKey)
                .eq(MdmCollection::getEntityKey, entityKey));
        if (col == null) {
            throw new MdmException(404, "集合不存在: " + collectionId);
        }
        return col;
    }

    private Map<String, Object> buildCollectionMap(MdmCollection c) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", c.getId());
        map.put("code", c.getCode());
        map.put("name", c.getName());
        map.put("description", c.getDescription());
        map.put("owner", c.getOwner());
        map.put("modelKey", c.getModelKey());
        map.put("entityKey", c.getEntityKey());
        List<MdmCollectionMember> members = collectionMemberMapper.selectList(
                new LambdaQueryWrapper<MdmCollectionMember>()
                        .eq(MdmCollectionMember::getCollectionId, c.getId())
                        .orderByAsc(MdmCollectionMember::getSortOrder)
                        .orderByAsc(MdmCollectionMember::getId)
        );
        map.put("members", members);
        return map;
    }

    // ===================== 代码生成 (DDL / TS / Java / OpenAPI) =====================

    public Map<String, String> generateCodeArtifacts(String modelKey, String entityKey) {
        MdmModel model = modelMapper.selectOne(new LambdaQueryWrapper<MdmModel>().eq(MdmModel::getModelKey, modelKey));
        if (model == null) {
            throw new MdmException(404, "模型不存在: " + modelKey);
        }
        EntityDetailDto entity = getEntityDetail(modelKey, entityKey);
        String ddl = dynamicDdlService.generateDdlPreview(model, entity, entity.getAttributes());

        StringBuilder ts = new StringBuilder();
        ts.append("export interface ").append(entity.getEntityKey()).append("Member {\n")
          .append("  $MemberMuid$: string;\n")
          .append("  $ValidationStatus$: '验证成功' | '存在业务规则告警' | '校验失败';\n")
          .append("  $RevisionId$: number;\n")
          .append("  active_status?: boolean;\n")
          .append("  isDeleted?: boolean;\n");
        for (MdmAttribute a : entity.getAttributes()) {
            String tsType = "Number".equals(a.getDataType()) ? "number" : "string";
            String opt = Boolean.TRUE.equals(a.getRequired()) ? "" : "?";
            ts.append("  ").append(a.getName()).append(opt).append(": ").append(tsType)
              .append("; // ").append(a.getLabel()).append("\n");
        }
        ts.append("}");

        StringBuilder java = new StringBuilder();
        java.append("import jakarta.persistence.*;\n")
            .append("import java.math.BigDecimal;\n")
            .append("import java.time.LocalDateTime;\n")
            .append("import java.util.UUID;\n\n")
            .append("@Entity\n")
            .append("@Table(name = \"").append(entity.getTableName()).append("\")\n")
            .append("public class ").append(entity.getEntityKey()).append(" {\n")
            .append("    @Id\n")
            .append("    private UUID memberMuid;\n")
            .append("    private Boolean activeStatus = Boolean.TRUE;\n")
            .append("    private Boolean isDeleted = Boolean.FALSE;\n");
        for (MdmAttribute a : entity.getAttributes()) {
            String jType = "Number".equalsIgnoreCase(a.getDataType())
                    ? "BigDecimal"
                    : ("DateTime".equalsIgnoreCase(a.getDataType()) || "Date".equalsIgnoreCase(a.getDataType()))
                            ? "LocalDateTime"
                            : "String";
            String fieldName = Character.toLowerCase(a.getName().charAt(0)) + a.getName().substring(1);
            java.append("    private ").append(jType).append(" ").append(fieldName)
                .append("; // ").append(a.getLabel()).append("\n");
        }
        java.append("}");

        StringBuilder openApi = new StringBuilder();
        openApi.append("openapi: 3.0.3\n")
               .append("info:\n")
               .append("  title: MDM ").append(model.getName()).append(" - ").append(entity.getName()).append(" API\n")
               .append("  version: 1.0.0\n")
               .append("paths:\n")
               .append("  /api/v1/explorer/models/").append(model.getModelKey())
               .append("/entities/").append(entity.getEntityKey()).append("/members:\n")
               .append("    get:\n")
               .append("      summary: 查询 ").append(entity.getCnName()).append(" 主数据成员\n")
               .append("      parameters:\n")
               .append("        - name: versionFlag\n")
               .append("          in: query\n")
               .append("          schema: { type: string, default: Current }\n")
               .append("    post:\n")
               .append("      summary: 写入或更新 ").append(entity.getName()).append(" 成员并执行业务规则校验\n")
               .append("  /api/v1/explorer/models/").append(model.getModelKey())
               .append("/entities/").append(entity.getEntityKey()).append("/members/query:\n")
               .append("    post:\n")
               .append("      summary: 多条件高级组合筛选与分页检索 ").append(entity.getCnName()).append("\n");

        Map<String, String> res = new LinkedHashMap<>();
        res.put("ddlSql", ddl);
        res.put("typescriptInterface", ts.toString());
        res.put("javaEntity", java.toString());
        res.put("openApiYaml", openApi.toString());
        return res;
    }

    public Map<String, Object> exportModelDictionary(String modelKey) {
        ModelDetailDto detail = getModelDetail(modelKey);
        Map<String, Object> dict = new LinkedHashMap<>();
        dict.put("exportedAt", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        dict.put("modelKey", detail.getModelKey());
        dict.put("name", detail.getName());
        dict.put("cnName", detail.getCnName());
        dict.put("description", detail.getDescription());
        dict.put("entityCount", detail.getEntities().size());
        dict.put("entities", detail.getEntities());
        dict.put("derivedHierarchies", detail.getDerivedHierarchies());
        return dict;
    }

    private void initDefaultVersionAndFlag(String modelKey, String operator) {
        String op = (operator != null && !operator.isBlank()) ? operator : "admin";
        String now = LocalDateTime.now().format(VER_TS_FMT);
        String verId = modelKey.toLowerCase(Locale.ROOT) + "-v1";
        Integer verExists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM mdm_model_version WHERE id = ?", Integer.class, verId
        );
        if (verExists != null && verExists > 0) {
            verId = "ver-" + UUID.randomUUID().toString().substring(0, 8);
        }
        jdbcTemplate.update(
                "INSERT INTO mdm_model_version (id, model_key, name, description, status, record_count, created_at, created_by) VALUES (?, ?, 'VERSION_1', '初始版本快照', 'Open', 0, ?, ?)",
                verId, modelKey, now, op
        );
        String flagId = "flag-" + UUID.randomUUID().toString().substring(0, 8);
        jdbcTemplate.update(
                "INSERT INTO mdm_version_flag (id, model_key, flag_name, description, version_id, updated_at, updated_by) VALUES (?, ?, 'Current', '默认生产消费版本', ?, ?, ?)",
                flagId, modelKey, verId, now, op
        );
    }

    private String buildUniqueTableName(String base) {
        String clean = IdentifierValidator.toSnakeIdentifier(base);
        if (clean.length() > 54) {
            clean = clean.substring(0, 54);
        }
        String candidate = clean;
        int attempt = 1;
        while (true) {
            Long cnt = entityMapper.selectCount(new LambdaQueryWrapper<MdmEntity>().eq(MdmEntity::getTableName, candidate));
            if (cnt == null || cnt == 0) {
                return candidate;
            }
            String suffix = "_" + (attempt++);
            candidate = (clean.length() + suffix.length() > 58 ? clean.substring(0, 58 - suffix.length()) : clean) + suffix;
        }
    }

    private String csvEscape(Object val) {
        String s = val == null ? "" : String.valueOf(val);
        return "\"" + s.replace("\"", "\"\"") + "\"";
    }
}
