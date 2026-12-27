package com.enterprise.mdm.version.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("mdm_version_flag")
public class MdmVersionFlag {
    @TableId
    private String id;
    private String modelKey;
    private String flagName;
    private String description;
    private String versionId;
    private String updatedAt;
    private String updatedBy;
}
