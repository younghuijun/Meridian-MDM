package com.enterprise.mdm.integration.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("mdm_sub_api_audit_log")
public class MdmSubApiAuditLog {
    @TableId
    private String id;
    private String subscriptionId;
    private String viewCode;
    private String apiKeyId;
    private String callerName;
    private String keyPrefix;
    private Integer httpStatus;
    private Integer recordCount;
    private Integer latencyMs;
    private String clientIp;
    private String message;
    private String source;
    private LocalDateTime calledAt;
}
