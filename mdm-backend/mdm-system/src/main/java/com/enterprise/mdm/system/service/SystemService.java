package com.enterprise.mdm.system.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.system.entity.SysAuditLog;
import com.enterprise.mdm.system.entity.SysOrg;
import com.enterprise.mdm.system.entity.SysRole;
import com.enterprise.mdm.system.entity.SysUser;
import com.enterprise.mdm.system.mapper.SysAuditLogMapper;
import com.enterprise.mdm.system.mapper.SysOrgMapper;
import com.enterprise.mdm.system.mapper.SysRoleMapper;
import com.enterprise.mdm.system.mapper.SysUserMapper;
import com.enterprise.mdm.system.security.JwtUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Service
@RequiredArgsConstructor
public class SystemService {

    private final SysOrgMapper orgMapper;
    private final SysRoleMapper roleMapper;
    private final SysUserMapper userMapper;
    private final SysAuditLogMapper auditLogMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;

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
        return auditLogMapper.selectList(new LambdaQueryWrapper<SysAuditLog>().orderByDesc(SysAuditLog::getId).last("LIMIT 100"));
    }

    public void recordAudit(String username, String action, String resource, String detail) {
        SysAuditLog log = new SysAuditLog();
        log.setUsername(username != null ? username : "system");
        log.setAction(action);
        log.setResource(resource);
        log.setDetail(detail);
        log.setCreatedAt(LocalDateTime.now());
        auditLogMapper.insert(log);
    }
}
