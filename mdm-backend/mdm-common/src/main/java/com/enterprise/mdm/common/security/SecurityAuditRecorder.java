package com.enterprise.mdm.common.security;

/**
 * 跨模块安全审计记录 SPI（由 mdm-system 实现，供 mdm-explorer / mdm-integration 调用）
 */
public interface SecurityAuditRecorder {
    void recordAudit(String username, String action, String resource, String detail);
}
