package com.enterprise.mdm.integration.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.enterprise.mdm.common.util.PgJsonbStringTypeHandler;
import lombok.Data;

@Data
@TableName(value = "mdm_subscription_view", autoResultMap = true)
public class MdmSubscriptionView {
    @TableId
    private String id;
    private String name;
    private String viewCode;
    private String modelKey;
    private String entityKey;
    private String versionFlag;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    private String fields;

    private String rowFilter;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    private String maskedFields;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    private String subscribers;

    private String status;
    private String updatedAt;
}
