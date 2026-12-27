package com.enterprise.mdm.modeling.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("mdm_derived_hierarchy_level")
public class MdmDerivedHierarchyLevel {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String hierarchyId;
    private Integer levelNo;
    private String entityKey;
    private String foreignKeyAttr;
    private String displayName;
}
