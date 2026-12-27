package com.enterprise.mdm.system.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.enterprise.mdm.common.util.PgJsonbStringTypeHandler;
import lombok.Data;

@Data
@TableName(value = "sys_role", autoResultMap = true)
public class SysRole {
    @TableId
    private String id;
    private String name;
    private String code;
    private String description;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    private String menuPerms;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    private String buttonPerms;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    private String entityPerms;

    private String rowFilterRule;
}
