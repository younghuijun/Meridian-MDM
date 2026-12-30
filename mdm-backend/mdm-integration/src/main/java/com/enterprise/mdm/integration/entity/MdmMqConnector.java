package com.enterprise.mdm.integration.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("mdm_mq_connector")
public class MdmMqConnector {
    @TableId
    private String id;
    private String name;
    private String brokerType;
    private String endpoints;
    private String vhostOrNamespace;
    private String authType;
    private String username;

    @JsonIgnore
    private String secretEncrypted;

    @TableField(exist = false)
    private String secret;

    private String secretMasked;
    private String status;
    private String lastTestStatus;
    private LocalDateTime lastTestAt;
    private String description;
    private LocalDateTime createdAt;
}
