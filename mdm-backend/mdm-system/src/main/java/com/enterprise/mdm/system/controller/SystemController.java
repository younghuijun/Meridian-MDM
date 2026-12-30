package com.enterprise.mdm.system.controller;

import com.enterprise.mdm.common.api.ApiResponse;
import com.enterprise.mdm.common.security.MdmSecurityContext;
import com.enterprise.mdm.common.security.MdmSecurityContextHolder;
import com.enterprise.mdm.system.entity.SysAuditLog;
import com.enterprise.mdm.system.entity.SysOrg;
import com.enterprise.mdm.system.entity.SysRole;
import com.enterprise.mdm.system.entity.SysUser;
import com.enterprise.mdm.system.service.SystemService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@Tag(name = "5. 系统管理、组织架构与三层 RBAC 安全 (System)")
@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
public class SystemController {

    private final SystemService systemService;

    @Operation(summary = "用户登录获取 JWT Token")
    @PostMapping("/auth/login")
    public ApiResponse<Map<String, Object>> login(@RequestBody LoginReq req) {
        return ApiResponse.ok(systemService.login(req.getUsername(), req.getPassword()));
    }

    @Operation(summary = "获取组织机构树")
    @GetMapping("/system/orgs")
    public ApiResponse<List<SysOrg>> getOrgs() {
        return ApiResponse.ok(systemService.getOrgTree());
    }

    @Operation(summary = "保存组织节点")
    @PostMapping("/system/orgs")
    public ApiResponse<SysOrg> saveOrg(@RequestBody SysOrg org) {
        return ApiResponse.ok(systemService.saveOrg(org));
    }

    @Operation(summary = "获取角色及细粒度权限列表")
    @GetMapping("/system/roles")
    public ApiResponse<List<SysRole>> getRoles() {
        return ApiResponse.ok(systemService.listRoles());
    }

    @Operation(summary = "保存角色及权限配置")
    @PostMapping("/system/roles")
    public ApiResponse<SysRole> saveRole(@RequestBody SysRole role) {
        return ApiResponse.ok(systemService.saveRole(role));
    }

    @Operation(summary = "获取用户列表")
    @GetMapping("/system/users")
    public ApiResponse<List<SysUser>> getUsers() {
        return ApiResponse.ok(systemService.listUsers());
    }

    @Operation(summary = "保存用户")
    @PostMapping("/system/users")
    public ApiResponse<SysUser> saveUser(@RequestBody SysUser user, @RequestParam(required = false) String password) {
        return ApiResponse.ok(systemService.saveUser(user, password));
    }

    @Operation(summary = "获取当前请求的安全上下文与角色权限")
    @GetMapping("/system/me")
    public ApiResponse<MdmSecurityContext> getCurrentContext() {
        return ApiResponse.ok(MdmSecurityContextHolder.get());
    }

    @Operation(summary = "查询系统操作审计日志（支持按 action 与 keyword 筛选）")
    @GetMapping("/system/audit-logs")
    public ApiResponse<List<SysAuditLog>> getAuditLogs(
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String keyword) {
        return ApiResponse.ok(systemService.listAuditLogs(action, keyword));
    }

    @Data
    public static class LoginReq {
        private String username;
        private String password;
    }
}
