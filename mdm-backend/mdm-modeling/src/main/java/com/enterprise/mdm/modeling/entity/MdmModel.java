package com.enterprise.mdm.modeling.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("mdm_model")
public class MdmModel {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String modelKey;
    private String name;
    private String cnName;
    private String description;
    private Integer logRetentionDays;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
