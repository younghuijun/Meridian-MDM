package com.enterprise.mdm.integration.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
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
}
