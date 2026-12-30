package com.enterprise.mdm.version.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.entity.MdmEntity;
import com.enterprise.mdm.modeling.mapper.MdmAttributeMapper;
import com.enterprise.mdm.modeling.mapper.MdmEntityMapper;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.version.entity.MdmModelVersion;
import com.enterprise.mdm.version.entity.MdmVersionFlag;
import com.enterprise.mdm.version.enums.VersionStatus;
import com.enterprise.mdm.version.event.VersionLifecycleEvent;
import com.enterprise.mdm.version.mapper.MdmModelVersionMapper;
import com.enterprise.mdm.version.mapper.MdmVersionFlagMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class VersionService {

    private static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final MdmModelVersionMapper versionMapper;
    private final MdmVersionFlagMapper flagMapper;
    private final MdmEntityMapper entityMapper;
    private final MdmAttributeMapper attributeMapper;
    private final DynamicDdlService dynamicDdlService;
    private final JdbcTemplate jdbcTemplate;
    private final ApplicationEventPublisher eventPublisher;

    public List<MdmModelVersion> listVersions(String modelKey) {
        LambdaQueryWrapper<MdmModelVersion> qw = new LambdaQueryWrapper<>();
        if (modelKey != null && !modelKey.isBlank()) {
            qw.eq(MdmModelVersion::getModelKey, modelKey);
        }
        qw.orderByDesc(MdmModelVersion::getCreatedAt);
        return versionMapper.selectList(qw);
    }

    public MdmModelVersion requireVersion(String versionId) {
        MdmModelVersion ver = versionMapper.selectById(versionId);
        if (ver == null) {
            throw new MdmException(404, "版本不存在: " + versionId);
        }
        return ver;
    }

    public void assertVersionWritable(String versionId) {
        MdmModelVersion ver = requireVersion(versionId);
        if (!VersionStatus.Open.name().equals(ver.getStatus())) {
            throw new MdmException(409, "当前版本 [" + ver.getName() + "] 状态为 " + ver.getStatus() + "，禁止修改成员数据");
        }
    }

    @Transactional
    public MdmModelVersion createVersion(MdmModelVersion req) {
        if (req.getId() == null || req.getId().isBlank()) {
            req.setId("ver-" + UUID.randomUUID().toString().substring(0, 8));
        }
        req.setStatus(VersionStatus.Open.name());
        if (req.getCreatedAt() == null) req.setCreatedAt(LocalDateTime.now().format(FMT));
        if (req.getCreatedBy() == null) req.setCreatedBy("system");
        if (req.getRecordCount() == null) req.setRecordCount(0L);
        if (req.getValidationStatus() == null || req.getValidationStatus().isBlank()) req.setValidationStatus("New");
        if (req.getAllowCommit() == null) req.setAllowCommit(false);
        versionMapper.insert(req);
        return req;
    }

    @Transactional
    public MdmModelVersion lockVersion(String versionId) {
        MdmModelVersion ver = requireVersion(versionId);
        if (!VersionStatus.Open.name().equals(ver.getStatus())) {
            throw new MdmException(400, "仅 Open 状态的版本可执行锁定操作");
        }
        ver.setStatus(VersionStatus.Locked.name());
        versionMapper.updateById(ver);
        return ver;
    }

    @Transactional
    public MdmModelVersion unlockVersion(String versionId) {
        MdmModelVersion ver = requireVersion(versionId);
        if (!VersionStatus.Locked.name().equals(ver.getStatus())) {
            throw new MdmException(400, "仅 Locked 状态的版本可执行解锁操作");
        }
        ver.setStatus(VersionStatus.Open.name());
        versionMapper.updateById(ver);
        return ver;
    }

    @Transactional
    public MdmModelVersion commitVersion(String versionId) {
        MdmModelVersion ver = requireVersion(versionId);
        if (VersionStatus.Committed.name().equals(ver.getStatus())) {
            throw new MdmException(400, "版本已是 Committed 归档状态");
        }
        if (!Boolean.TRUE.equals(ver.getAllowCommit()) || !"Succeeded".equalsIgnoreCase(ver.getValidationStatus())) {
            String reason = "Failed".equalsIgnoreCase(ver.getValidationStatus())
                    ? "最近一次全模型校验存在阻断失败记录，请先修正并重新校验通过"
                    : "Awaiting Revalidation".equalsIgnoreCase(ver.getValidationStatus())
                    ? "该版本在最近一次校验后发生了数据或规则变更，当前处于「待重验」状态，请重新执行全模型校验"
                    : "该版本尚未完成全模型校验，请先执行全模型校验并通过后再提交封版";
            throw new MdmException(400, "无法提交封版：" + reason);
        }

        // 兜底检查该模型下所有实体是否存在「校验失败」的有效记录（MDS AllowVersionCommit 校验门禁）
        List<MdmEntity> entities = entityMapper.selectList(
                new LambdaQueryWrapper<MdmEntity>().eq(MdmEntity::getModelKey, ver.getModelKey())
        );
        long totalErrors = 0;
        for (MdmEntity entity : entities) {
            String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
            Long cnt = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM " + table + " WHERE version_id = ? AND is_deleted = FALSE AND validation_status = ?",
                    Long.class, versionId, MdmConstants.VAL_FAILED
            );
            if (cnt != null) totalErrors += cnt;
        }
        if (totalErrors > 0) {
            throw new MdmException(400, "无法提交版本：仍存在 " + totalErrors + " 条校验失败的主数据记录，请先修正并通过校验");
        }

        ver.setStatus(VersionStatus.Committed.name());
        versionMapper.updateById(ver);
        eventPublisher.publishEvent(new VersionLifecycleEvent(
                this, VersionLifecycleEvent.Type.VERSION_COMMITTED,
                ver.getModelKey(), ver.getId(), null, ver.getCreatedBy()
        ));
        return ver;
    }

    /**
     * 当成员数据或业务规则发生变更时，将指定版本标记为「待重验」并关闭封版门禁
     */
    public void markVersionAwaitingRevalidation(String versionId) {
        if (versionId == null || versionId.isBlank()) return;
        jdbcTemplate.update(
                "UPDATE mdm_model_version SET validation_status = 'Awaiting Revalidation', allow_commit = FALSE " +
                        "WHERE id = ? AND status <> 'Committed' AND validation_status IN ('Succeeded', 'Failed')",
                versionId
        );
    }

    /**
     * 将某模型下所有非 Committed 版本标记为「待重验」
     */
    public void markModelVersionsAwaitingRevalidation(String modelKey) {
        if (modelKey == null || modelKey.isBlank()) return;
        jdbcTemplate.update(
                "UPDATE mdm_model_version SET validation_status = 'Awaiting Revalidation', allow_commit = FALSE " +
                        "WHERE model_key = ? AND status <> 'Committed' AND validation_status IN ('Succeeded', 'Failed')",
                modelKey
        );
    }

    /**
     * 版本快照复制（对应 udpVersionCopy）：将源版本在所有实体物理表中的数据完整克隆为新 Open 版本
     */
    @Transactional
    public MdmModelVersion copyVersion(String sourceVersionId, String newName, String description, String operator) {
        MdmModelVersion src = requireVersion(sourceVersionId);
        MdmModelVersion target = new MdmModelVersion();
        target.setId("ver-" + UUID.randomUUID().toString().substring(0, 8));
        target.setModelKey(src.getModelKey());
        target.setName(newName);
        target.setDescription(description != null ? description : "从 " + src.getName() + " 复制创建");
        target.setStatus(VersionStatus.Open.name());
        target.setBaseVersion(src.getName());
        target.setRecordCount(src.getRecordCount());
        target.setValidationStatus("New");
        target.setAllowCommit(false);
        target.setCreatedAt(LocalDateTime.now().format(FMT));
        target.setCreatedBy(operator != null ? operator : "system");
        versionMapper.insert(target);

        List<MdmEntity> entities = entityMapper.selectList(
                new LambdaQueryWrapper<MdmEntity>().eq(MdmEntity::getModelKey, src.getModelKey())
        );
        for (MdmEntity entity : entities) {
            String table = IdentifierValidator.requireSafeIdentifier(entity.getTableName(), "物理表");
            List<MdmAttribute> attrs = attributeMapper.selectList(
                    new LambdaQueryWrapper<MdmAttribute>().eq(MdmAttribute::getEntityId, entity.getId())
            );
            List<String> extraCols = new ArrayList<>();
            for (MdmAttribute a : attrs) {
                String col = dynamicDdlService.resolveColumnName(a);
                if (!dynamicDdlService.isSystemReservedColumn(col)) {
                    extraCols.add(col);
                }
            }
            String extraColStr = extraCols.isEmpty() ? "" : ", " + String.join(", ", extraCols);
            String sql = "INSERT INTO " + table +
                    " (muid, version_id, code, name, member_type, validation_status, input_status, revision_id, validation_issues, active_status, is_deleted, created_by, updated_by" + extraColStr + ") " +
                    "SELECT muid, ?, code, name, member_type, validation_status, input_status, revision_id, validation_issues, active_status, is_deleted, ?, ? " + extraColStr +
                    " FROM " + table + " WHERE version_id = ?";
            jdbcTemplate.update(sql, target.getId(), target.getCreatedBy(), target.getCreatedBy(), sourceVersionId);
        }

        return target;
    }

    public List<MdmVersionFlag> listFlags(String modelKey) {
        LambdaQueryWrapper<MdmVersionFlag> qw = new LambdaQueryWrapper<>();
        if (modelKey != null && !modelKey.isBlank()) {
            qw.eq(MdmVersionFlag::getModelKey, modelKey);
        }
        return flagMapper.selectList(qw);
    }

    @Transactional
    public MdmVersionFlag bindFlag(String modelKey, String flagName, String versionId, String description, String operator) {
        MdmModelVersion ver = requireVersion(versionId);
        if (!ver.getModelKey().equals(modelKey)) {
            throw new MdmException(400, "版本与模型不匹配");
        }
        MdmVersionFlag existing = flagMapper.selectOne(new LambdaQueryWrapper<MdmVersionFlag>()
                .eq(MdmVersionFlag::getModelKey, modelKey)
                .eq(MdmVersionFlag::getFlagName, flagName));
        if (existing == null) {
            MdmVersionFlag flag = new MdmVersionFlag();
            flag.setId("flag-" + UUID.randomUUID().toString().substring(0, 8));
            flag.setModelKey(modelKey);
            flag.setFlagName(flagName);
            flag.setDescription(description);
            flag.setVersionId(versionId);
            flag.setUpdatedAt(LocalDateTime.now().format(FMT));
            flag.setUpdatedBy(operator != null ? operator : "system");
            flagMapper.insert(flag);
            eventPublisher.publishEvent(new VersionLifecycleEvent(
                    this, VersionLifecycleEvent.Type.FLAG_CHANGED,
                    modelKey, versionId, flagName, flag.getUpdatedBy()
            ));
            return flag;
        }
        existing.setVersionId(versionId);
        if (description != null) existing.setDescription(description);
        existing.setUpdatedAt(LocalDateTime.now().format(FMT));
        existing.setUpdatedBy(operator != null ? operator : "system");
        flagMapper.updateById(existing);
        eventPublisher.publishEvent(new VersionLifecycleEvent(
                this, VersionLifecycleEvent.Type.FLAG_CHANGED,
                modelKey, versionId, flagName, existing.getUpdatedBy()
        ));
        return existing;
    }

    public String resolveVersionIdByFlag(String modelKey, String flagName) {
        MdmVersionFlag flag = flagMapper.selectOne(new LambdaQueryWrapper<MdmVersionFlag>()
                .eq(MdmVersionFlag::getModelKey, modelKey)
                .eq(MdmVersionFlag::getFlagName, flagName));
        if (flag == null) {
            throw new MdmException(404, "未找到版本旗标: " + modelKey + "." + flagName);
        }
        return flag.getVersionId();
    }
}
