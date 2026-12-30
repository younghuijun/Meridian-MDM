package com.enterprise.mdm.integration.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

@Data
@TableName("mdm_push_target")
public class MdmPushTarget {
    @TableId
    private String id;
    private String name;
    private String systemType;
    private String protocol;
    private String endpoint;
    private String viewCode;
    private String frequency;
    private String lastStatus;
    private String lastPushTime;
    private Integer lastCount;
    /**
     * 鉴权类型：NONE / BEARER / API_KEY / HMAC
     */
    private String authType;
    /**
     * AES-256-GCM 密文凭证，不向前端返回
     */
    @JsonIgnore
    private String authSecretCipher;
    /**
     * 保存时前端传入的明文凭证（不落库）
     */
    @TableField(exist = false)
    private String authSecret;
    /**
     * 回显给前端的掩码凭证（如 sk-****abcd）
     */
    @TableField(exist = false)
    private String authSecretMasked;
}
