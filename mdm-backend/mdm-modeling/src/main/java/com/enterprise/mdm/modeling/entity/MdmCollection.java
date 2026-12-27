package com.enterprise.mdm.modeling.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("mdm_collection")
public class MdmCollection {
    @TableId
    private String id;
    private String modelKey;
    private String entityKey;
    private String code;
    private String name;
    private String description;
    private String owner;
}
