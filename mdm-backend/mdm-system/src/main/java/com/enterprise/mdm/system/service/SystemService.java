package com.enterprise.mdm.system.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.common.security.MdmSecurityContext;
import com.enterprise.mdm.common.security.SecurityAuditRecorder;
import com.enterprise.mdm.system.entity.SysAuditLog;
import com.enterprise.mdm.system.entity.SysOrg;
import com.enterprise.mdm.system.entity.SysRole;
import com.enterprise.mdm.system.entity.SysUser;
import com.enterprise.mdm.system.mapper.SysAuditLogMapper;
import com.enterprise.mdm.system.mapper.SysOrgMapper;
import com.enterprise.mdm.system.mapper.SysRoleMapper;
import com.enterprise.mdm.system.mapper.SysUserMapper;
import com.enterprise.mdm.system.security.JwtUtil;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Service
@RequiredArgsConstructor
public class SystemService implements SecurityAuditRecorder {

    private final SysOrgMapper orgMapper;
    private final SysRoleMapper roleMapper;
    private final SysUserMapper userMapper;
    private final SysAuditLogMapper auditLogMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;
    private final ObjectMapper objectMapper;

    public Map<String, Object> login(String username, String password) {
        SysUser user = userMapper.selectOne(new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, username));
        if (user == null || !passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new MdmException(401, "用户名或密码错误");
        }
        if ("LOCKED".equalsIgnoreCase(user.getStatus())) {
            throw new MdmException(403, "账号已被锁定，请联系系统管理员");
        }
        user.setLastLogin(LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
        userMapper.updateById(user);
        recordAudit(username, "LOGIN", "AUTH", "用户登录成功");

        String token = jwtUtil.generateToken(username, Map.of("userId", user.getId(), "displayName", user.getDisplayName()));
        return Map.of("token", token, "user", user);
    }

    public List<SysOrg> getOrgTree() {
        List<SysOrg> all = orgMapper.selectList(new LambdaQueryWrapper<SysOrg>().orderByAsc(SysOrg::getSortOrder));
        Map<String, SysOrg> map = new LinkedHashMap<>();
        for (SysOrg o : all) {
            o.setChildren(new ArrayList<>());
            map.put(o.getKey(), o);
        }
        List<SysOrg> roots = new ArrayList<>();
        for (SysOrg o : all) {
            if (o.getParentKey() == null || o.getParentKey().isBlank() || !map.containsKey(o.getParentKey())) {
                roots.add(o);
            } else {
                map.get(o.getParentKey()).getChildren().add(o);
            }
        }
        return roots;
    }

    @Transactional
    public SysOrg saveOrg(SysOrg org) {
        if (org.getKey() == null || org.getKey().isBlank()) {
            org.setKey("org-" + UUID.randomUUID().toString().substring(0, 6));
        }
        if (orgMapper.selectById(org.getKey()) == null) {
            orgMapper.insert(org);
        } else {
            orgMapper.updateById(org);
        }
        return org;
    }

    public List<SysRole> listRoles() {
        return roleMapper.selectList(null);
    }

    @Transactional
    public SysRole saveRole(SysRole role) {
        if (role.getId() == null || role.getId().isBlank()) {
            role.setId("role-" + UUID.randomUUID().toString().substring(0, 6));
        }
        if (roleMapper.selectById(role.getId()) == null) {
            roleMapper.insert(role);
        } else {
            roleMapper.updateById(role);
        }
        return role;
    }

    public List<SysUser> listUsers() {
        return userMapper.selectList(null);
    }

    @Transactional
    public SysUser saveUser(SysUser user, String rawPassword) {
        if (user.getId() == null || user.getId().isBlank()) {
            user.setId("u-" + UUID.randomUUID().toString().substring(0, 6));
        }
        if (userMapper.selectById(user.getId()) == null) {
            user.setPasswordHash(passwordEncoder.encode(rawPassword != null && !rawPassword.isBlank() ? rawPassword : "Mdm@2026"));
            userMapper.insert(user);
        } else {
            if (rawPassword != null && !rawPassword.isBlank()) {
                user.setPasswordHash(passwordEncoder.encode(rawPassword));
            }
            userMapper.updateById(user);
        }
        return userMapper.selectById(user.getId());
    }

    public List<SysAuditLog> listAuditLogs() {
        return listAuditLogs(null, null);
    }

    public List<SysAuditLog> listAuditLogs(String action, String keyword) {
        LambdaQueryWrapper<SysAuditLog> qw = new LambdaQueryWrapper<SysAuditLog>()
                .orderByDesc(SysAuditLog::getId);
        if (action != null && !action.isBlank() && !"ALL".equalsIgnoreCase(action)) {
            qw.eq(SysAuditLog::getAction, action.trim());
        }
        if (keyword != null && !keyword.isBlank()) {
            String kw = keyword.trim();
            qw.and(w -> w.like(SysAuditLog::getUsername, kw)
                    .or().like(SysAuditLog::getResource, kw)
                    .or().like(SysAuditLog::getDetail, kw));
        }
        qw.last("LIMIT 200");
        return auditLogMapper.selectList(qw);
    }

    @Override
    public void recordAudit(String username, String action, String resource, String detail) {
        SysAuditLog log = new SysAuditLog();
        log.setUsername(username != null ? username : "system");
        log.setAction(action);
        log.setResource(resource);
        log.setDetail(detail);
        log.setCreatedAt(LocalDateTime.now());
        auditLogMapper.insert(log);
    }

    /**
     * 根据 JWT 用户名或演示切换头 X-Mdm-Role-Id 构建当前请求的安全上下文
     */
    public MdmSecurityContext resolveSecurityContext(String username, String roleIdOverride) {
        SysUser user = (username != null && !username.isBlank())
                ? userMapper.selectOne(new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, username))
                : null;

        List<SysRole> roles = new ArrayList<>();
        if (roleIdOverride != null && !roleIdOverride.isBlank()) {
            SysRole r = roleMapper.selectById(roleIdOverride.trim());
            if (r == null) {
                r = roleMapper.selectOne(new LambdaQueryWrapper<SysRole>().eq(SysRole::getCode, roleIdOverride.trim()));
            }
            if (r != null) {
                roles.add(r);
            }
        } else if (user != null && user.getRoleIds() != null && !user.getRoleIds().isBlank()) {
            try {
                List<String> roleIds = objectMapper.readValue(user.getRoleIds(), new TypeReference<List<String>>() {});
                for (String rid : roleIds) {
                    SysRole r = roleMapper.selectById(rid);
                    if (r != null) roles.add(r);
                }
            } catch (Exception ignored) {}
        }

        if (roles.isEmpty()) {
            return MdmSecurityContext.defaultSuperAdmin();
        }

        Set<String> buttonPerms = new LinkedHashSet<>();
        Map<String, String> entityAccess = new LinkedHashMap<>();
        Map<String, Set<String>> entityMasked = new LinkedHashMap<>();
        SysRole primary = roles.get(0);

        for (SysRole role : roles) {
            if (role.getButtonPerms() != null && !role.getButtonPerms().isBlank()) {
                try {
                    List<String> bp = objectMapper.readValue(role.getButtonPerms(), new TypeReference<List<String>>() {});
                    buttonPerms.addAll(bp);
                } catch (Exception ignored) {}
            }
            if (role.getEntityPerms() != null && !role.getEntityPerms().isBlank()) {
                try {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> ep = objectMapper.readValue(role.getEntityPerms(), Map.class);
                    for (Map.Entry<String, Object> entry : ep.entrySet()) {
                        String ek = entry.getKey();
                        if (!(entry.getValue() instanceof Map<?, ?> cfg)) continue;
                        Object acc = cfg.get("access");
                        if (acc != null) {
                            entityAccess.put(ek, String.valueOf(acc));
                        }
                        Object ma = cfg.get("maskedAttrs");
                        if (ma instanceof List<?> list) {
                            Set<String> set = entityMasked.computeIfAbsent(ek, k -> new LinkedHashSet<>());
                            for (Object item : list) {
                                if (item != null) set.add(String.valueOf(item));
                            }
                        }
                    }
                } catch (Exception ignored) {}
            }
        }

        return MdmSecurityContext.builder()
                .userId(user != null ? user.getId() : "ctx-" + primary.getId())
                .username(user != null ? user.getUsername() : (username != null && !username.isBlank() ? username : primary.getCode()))
                .displayName(user != null ? user.getDisplayName() : primary.getName())
                .roleId(primary.getId())
                .roleCode(primary.getCode())
                .roleName(primary.getName())
                .buttonPerms(buttonPerms)
                .entityAccessMap(entityAccess)
                .entityMaskedAttrs(entityMasked)
                .build();
    }
}
