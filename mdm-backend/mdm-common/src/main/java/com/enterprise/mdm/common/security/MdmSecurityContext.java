package com.enterprise.mdm.common.security;

import lombok.Builder;
import lombok.Data;

import java.util.Collections;
import java.util.Map;
import java.util.Set;

/**
 * 当前请求的安全上下文（包含用户、角色、按钮特权及实体级列脱敏配置）
 */
@Data
@Builder
public class MdmSecurityContext {

    private String userId;
    private String username;
    private String displayName;
    private String roleId;
    private String roleCode;
    private String roleName;
    @Builder.Default
    private Set<String> buttonPerms = Collections.emptySet();
    /**
     * entityKey -> access (READ_WRITE / READ_ONLY / HIDDEN)
     */
    @Builder.Default
    private Map<String, String> entityAccessMap = Collections.emptyMap();
    /**
     * entityKey -> 显式强制脱敏的属性名集合
     */
    @Builder.Default
    private Map<String, Set<String>> entityMaskedAttrs = Collections.emptyMap();

    public static MdmSecurityContext defaultSuperAdmin() {
        return MdmSecurityContext.builder()
                .userId("u1")
                .username("zhangmy")
                .displayName("张明远")
                .roleId("role-admin")
                .roleCode("ROLE_SUPER_ADMIN")
                .roleName("超级管理员 (MDM Admin)")
                .buttonPerms(Set.of("create", "edit", "delete", "approve", "export", "commit_version", "unmask_view", "unmask_all"))
                .entityAccessMap(Collections.emptyMap())
                .entityMaskedAttrs(Collections.emptyMap())
                .build();
    }

    public boolean isSuperAdmin() {
        return "ROLE_SUPER_ADMIN".equalsIgnoreCase(roleCode);
    }

    public boolean hasButtonPerm(String perm) {
        return isSuperAdmin() || (buttonPerms != null && buttonPerms.contains(perm));
    }

    public boolean canRevealSensitive() {
        return isSuperAdmin() || hasButtonPerm("unmask_view") || hasButtonPerm("unmask_all");
    }

    /**
     * 判断当前角色访问指定实体属性时是否需要动态脱敏
     */
    public boolean shouldMask(String entityKey, String attrName, String securityLevel) {
        if (attrName == null || "Code".equalsIgnoreCase(attrName) || "Name".equalsIgnoreCase(attrName)) {
            return false;
        }
        Set<String> explicit = entityMaskedAttrs != null ? entityMaskedAttrs.get(entityKey) : null;
        if (explicit != null && explicit.contains(attrName)) {
            return true;
        }
        if (isSuperAdmin() || hasButtonPerm("unmask_all")) {
            return false;
        }
        return "SENSITIVE".equalsIgnoreCase(securityLevel) || "CONFIDENTIAL".equalsIgnoreCase(securityLevel);
    }
}
