package com.enterprise.mdm.integration.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.enterprise.mdm.common.util.PgJsonbStringTypeHandler;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName(value = "mdm_subscription_api_key", autoResultMap = true)
public class MdmSubscriptionApiKey {
    @TableId
    private String id;
    private String consumerName;
    private String keyPrefix;

    @JsonIgnore
    private String keyHash;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    private String allowedViews;

    private String status;
    private String createdBy;
    private LocalDateTime createdAt;
    private LocalDateTime lastUsedAt;
}
