package com.enterprise.mdm.modeling.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("mdm_entity")
public class MdmEntity {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String modelKey;
    private String entityKey;
    private String name;
    private String cnName;
    private String tableName;
    private String stagingTableName;
    private String entityType;
    private Boolean softDelete;
    private Boolean auditLog;
    private Boolean requireApproval;
    private String description;
    private Long codeSeed;
    private Long largestCodeValue;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
