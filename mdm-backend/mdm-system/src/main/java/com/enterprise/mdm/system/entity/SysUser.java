package com.enterprise.mdm.system.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.enterprise.mdm.common.util.PgJsonbStringTypeHandler;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

@Data
@TableName(value = "sys_user", autoResultMap = true)
public class SysUser {
    @TableId
    private String id;
    private String username;

    @JsonIgnore
    private String passwordHash;

    private String displayName;
    private String email;
    private String orgKey;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    private String roleIds;

    private String status;
    private String lastLogin;
}
