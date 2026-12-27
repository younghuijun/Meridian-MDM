package com.enterprise.mdm.rule.spi;

import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;

/**
 * 解析点分跨实体字段路径（例如 ProductSubCategory.Name）
 */
@Component
@RequiredArgsConstructor
public class CrossEntityFieldResolver {

    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final JdbcTemplate jdbcTemplate;

    public Object resolveField(
            String fieldPath,
            Map<String, Object> record,
            String modelKey,
            String entityKey,
            String versionId) {
        if (fieldPath == null || record == null) return null;
        if (!fieldPath.contains(".")) {
            return record.get(fieldPath);
        }

        String[] parts = fieldPath.split("\\.");
        ModelDetailDto model = modelingService.getModelDetail(modelKey);
        EntityDetailDto curEntity = findEntity(model, entityKey);
        if (curEntity == null) return null;

        Object curVal = record.get(parts[0]);
        for (int i = 0; i < parts.length - 1; i++) {
            String seg = parts[i];
            MdmAttribute attr = curEntity.getAttributes().stream()
                    .filter(a -> seg.equals(a.getName()) || seg.equals(a.getDomainEntity()))
                    .findFirst().orElse(null);

            Object fkRaw = (i == 0) ? (attr != null ? record.get(attr.getName()) : curVal) : curVal;
            String cleanCode = MaskingUtil.extractCleanValue(fkRaw);
            if (cleanCode.isEmpty()) return null;

            String targetEntityKey = (attr != null && attr.getDomainEntity() != null) ? attr.getDomainEntity() : seg;
            String targetModelKey = (attr != null && attr.getDomainModel() != null) ? attr.getDomainModel() : modelKey;
            ModelDetailDto targetModel = targetModelKey.equals(modelKey) ? model : modelingService.getModelDetail(targetModelKey);
            EntityDetailDto targetEntity = findEntity(targetModel, targetEntityKey);
            if (targetEntity == null) return null;

            String targetVersionId = targetModelKey.equals(modelKey) ? versionId : resolveModelCurrentVersion(targetModelKey, versionId);
            String targetField = parts[i + 1];
            if (i + 1 == parts.length - 1) {
                return queryTargetColumn(targetEntity, targetVersionId, cleanCode, targetField);
            } else {
                curVal = queryTargetColumn(targetEntity, targetVersionId, cleanCode, targetField);
                curEntity = targetEntity;
                model = targetModel;
                modelKey = targetModelKey;
                versionId = targetVersionId;
            }
        }
        return null;
    }

    private String resolveModelCurrentVersion(String targetModelKey, String fallbackVersionId) {
        List<String> ids = jdbcTemplate.queryForList(
                "SELECT version_id FROM mdm_version_flag WHERE model_key = ? AND flag_name = 'Current' LIMIT 1",
                String.class, targetModelKey
        );
        if (!ids.isEmpty()) return ids.get(0);
        List<String> anyVer = jdbcTemplate.queryForList(
                "SELECT id FROM mdm_model_version WHERE model_key = ? ORDER BY created_at DESC LIMIT 1",
                String.class, targetModelKey
        );
        return anyVer.isEmpty() ? fallbackVersionId : anyVer.get(0);
    }

    private Object queryTargetColumn(EntityDetailDto targetEntity, String versionId, String code, String attrName) {
        String table = IdentifierValidator.requireSafeIdentifier(targetEntity.getTableName(), "物理表");
        String col;
        if ("Code".equalsIgnoreCase(attrName)) col = "code";
        else if ("Name".equalsIgnoreCase(attrName)) col = "name";
        else {
            MdmAttribute attr = targetEntity.getAttributes().stream()
                    .filter(a -> attrName.equalsIgnoreCase(a.getName()))
                    .findFirst().orElse(null);
            col = attr != null ? ddlService.resolveColumnName(attr) : IdentifierValidator.toSnakeIdentifier(attrName);
        }
        List<Object> rows = jdbcTemplate.queryForList(
                "SELECT " + col + " FROM " + table + " WHERE version_id = ? AND is_deleted = FALSE AND (code = ? OR name = ?) LIMIT 1",
                Object.class, versionId, code, code
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    private EntityDetailDto findEntity(ModelDetailDto model, String entityKey) {
        return model.getEntities().stream()
                .filter(e -> entityKey.equalsIgnoreCase(e.getEntityKey()))
                .findFirst().orElse(null);
    }
}
