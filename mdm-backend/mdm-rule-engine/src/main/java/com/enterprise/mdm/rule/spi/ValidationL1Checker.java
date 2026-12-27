package com.enterprise.mdm.rule.spi;

import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * L1 元数据固有约束校验器（静态必填 required / 单列唯一 isPrimaryKey & isUnique / 域引用存在性 DomainRef）
 */
@Component
@RequiredArgsConstructor
public class ValidationL1Checker {

    private final ModelingService modelingService;
    private final JdbcTemplate jdbcTemplate;

    /**
     * 预加载实体所有域引用目标表的有效 Code/Name 集合，避免逐行 N+1 查询
     */
    public Map<String, Set<String>> prefetchDomainValues(
            ModelDetailDto model,
            EntityDetailDto entity,
            String versionId) {
        Map<String, Set<String>> cache = new HashMap<>();
        for (MdmAttribute attr : entity.getAttributes()) {
            if (!"domain".equalsIgnoreCase(attr.getKind()) || attr.getDomainEntity() == null || attr.getDomainEntity().isBlank()) {
                continue;
            }
            String targetModelKey = (attr.getDomainModel() != null && !attr.getDomainModel().isBlank())
                    ? attr.getDomainModel() : model.getModelKey();
            String targetEntityKey = attr.getDomainEntity();
            String cacheKey = targetModelKey + "::" + targetEntityKey;
            if (cache.containsKey(cacheKey)) continue;

            try {
                EntityDetailDto targetEntity = modelingService.getEntityDetail(targetModelKey, targetEntityKey);
                String targetVersionId = targetModelKey.equals(model.getModelKey())
                        ? versionId
                        : resolveModelCurrentVersion(targetModelKey, versionId);
                String table = IdentifierValidator.requireSafeIdentifier(targetEntity.getTableName(), "物理表");
                List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                        "SELECT code, name FROM " + table + " WHERE version_id = ? AND is_deleted = FALSE",
                        targetVersionId
                );
                Set<String> validTokens = new HashSet<>();
                for (Map<String, Object> r : rows) {
                    if (r.get("code") != null) {
                        validTokens.add(String.valueOf(r.get("code")).trim().toLowerCase(Locale.ROOT));
                    }
                    if (r.get("name") != null) {
                        validTokens.add(String.valueOf(r.get("name")).trim().toLowerCase(Locale.ROOT));
                    }
                }
                cache.put(cacheKey, validTokens);
            } catch (Exception ignored) {
                cache.put(cacheKey, Collections.emptySet());
            }
        }
        return cache;
    }

    /**
     * 预构建当前实体所有主键/唯一属性的值索引，将 O(N^2) 降为 O(N)
     */
    public Map<String, Map<String, List<String>>> buildUniqueIndex(
            EntityDetailDto entity,
            List<Map<String, Object>> activePeers) {
        Map<String, Map<String, List<String>>> index = new HashMap<>();
        for (MdmAttribute attr : entity.getAttributes()) {
            if (!Boolean.TRUE.equals(attr.getIsPrimaryKey()) && !Boolean.TRUE.equals(attr.getIsUnique())) {
                continue;
            }
            Map<String, List<String>> valToCodes = new HashMap<>();
            for (Map<String, Object> peer : activePeers) {
                String clean = MaskingUtil.extractCleanValue(peer.get(attr.getName())).trim().toLowerCase(Locale.ROOT);
                if (clean.isEmpty()) continue;
                String peerCode = String.valueOf(peer.getOrDefault(MdmConstants.FIELD_CODE, ""));
                valToCodes.computeIfAbsent(clean, k -> new ArrayList<>()).add(peerCode);
            }
            index.put(attr.getName(), valToCodes);
        }
        return index;
    }

    public List<ValidationIssueDto> evaluate(
            Map<String, Object> member,
            ModelDetailDto model,
            EntityDetailDto entity,
            Map<String, Map<String, List<String>>> uniqueIndex,
            Map<String, Set<String>> domainCache) {
        List<ValidationIssueDto> issues = new ArrayList<>();
        String nowStr = LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss"));
        String curCode = String.valueOf(member.getOrDefault(MdmConstants.FIELD_CODE, ""));

        for (MdmAttribute attr : entity.getAttributes()) {
            Object rawVal = member.get(attr.getName());
            String cleanVal = MaskingUtil.extractCleanValue(rawVal).trim();
            String label = (attr.getLabel() != null && !attr.getLabel().isBlank()) ? attr.getLabel() : attr.getName();

            // 1. 静态必填检查
            if (Boolean.TRUE.equals(attr.getRequired()) || Boolean.TRUE.equals(attr.getIsPrimaryKey())) {
                if (rawVal == null || cleanVal.isEmpty()) {
                    issues.add(ValidationIssueDto.builder()
                            .ruleId("L1-REQ-" + entity.getEntityKey() + "-" + attr.getName())
                            .ruleName("[L1 固有必填] " + label + " (" + attr.getName() + ")")
                            .dimension("completeness")
                            .pattern("VALUE_ASSERTION")
                            .granularity("single-attribute")
                            .severity("BLOCK")
                            .field(attr.getName())
                            .currentValue(rawVal)
                            .message("属性「" + label + " (" + attr.getName() + ")」为元数据固有必填字段，不能为空")
                            .testedAt(nowStr)
                            .build());
                    continue;
                }
            }

            if (cleanVal.isEmpty()) continue;

            // 2. 单列主键 / 唯一性检查
            if (Boolean.TRUE.equals(attr.getIsPrimaryKey()) || Boolean.TRUE.equals(attr.getIsUnique())) {
                Map<String, List<String>> valMap = uniqueIndex.get(attr.getName());
                if (valMap != null) {
                    List<String> holders = valMap.get(cleanVal.toLowerCase(Locale.ROOT));
                    if (holders != null && holders.size() > 1) {
                        String conflictCode = holders.stream()
                                .filter(c -> !c.equals(curCode))
                                .findFirst()
                                .orElse(holders.get(0));
                        issues.add(ValidationIssueDto.builder()
                                .ruleId("L1-UNIQ-" + entity.getEntityKey() + "-" + attr.getName())
                                .ruleName("[L1 固有唯一] " + label + " (" + attr.getName() + ")")
                                .dimension("uniqueness")
                                .pattern("UNIQUENESS_CHECK")
                                .granularity("single-attribute")
                                .severity("BLOCK")
                                .field(attr.getName())
                                .currentValue(rawVal)
                                .message("属性「" + label + " (" + attr.getName() + ")」存在重复值「" + cleanVal + "」（与成员 " + conflictCode + " 冲突）")
                                .testedAt(nowStr)
                                .build());
                    }
                }
            }

            // 3. 域引用外键存在性检查
            if ("domain".equalsIgnoreCase(attr.getKind()) && attr.getDomainEntity() != null && !attr.getDomainEntity().isBlank()) {
                String targetModelKey = (attr.getDomainModel() != null && !attr.getDomainModel().isBlank())
                        ? attr.getDomainModel() : model.getModelKey();
                String cacheKey = targetModelKey + "::" + attr.getDomainEntity();
                Set<String> validTokens = domainCache.get(cacheKey);
                if (validTokens != null && !validTokens.isEmpty()) {
                    if (!validTokens.contains(cleanVal.toLowerCase(Locale.ROOT))) {
                        issues.add(ValidationIssueDto.builder()
                                .ruleId("L1-REF-" + entity.getEntityKey() + "-" + attr.getName())
                                .ruleName("[L1 域引用有效] " + label + " → " + attr.getDomainEntity())
                                .dimension("validity")
                                .pattern("VALUE_ASSERTION")
                                .granularity("cross-entity")
                                .severity("BLOCK")
                                .field(attr.getName())
                                .currentValue(rawVal)
                                .message("域引用「" + label + "」的值「" + rawVal + "」在目标域实体 " + attr.getDomainEntity() + " 有效成员中不存在（可能已被停用或删除）")
                                .testedAt(nowStr)
                                .build());
                    }
                }
            }
        }
        return issues;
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
}
