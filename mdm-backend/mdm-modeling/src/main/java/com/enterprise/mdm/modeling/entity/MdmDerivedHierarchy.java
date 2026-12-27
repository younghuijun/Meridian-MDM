package com.enterprise.mdm.modeling.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("mdm_derived_hierarchy")
public class MdmDerivedHierarchy {
    @TableId
    private String id;
    private String modelKey;
    private String code;
    private String name;
    private String description;
    private Boolean anchorNullRecursions;
}
