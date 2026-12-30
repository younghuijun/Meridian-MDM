package com.enterprise.mdm.modeling.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("mdm_attribute")
public class MdmAttribute {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long entityId;
    private String name;
    private String label;
    private String columnName;
    private String kind;
    private String dataType;
    private String domainModel;
    private String domainEntity;
    private Integer length;
    private Integer precisionVal;
    private String numberMask;
    private String dateFormat;
    private Integer displayWidth;
    private String defaultValue;
    private String securityLevel;
    private Boolean encrypted;
    private String maskRule;
    private String attrGroup;
    private Boolean isPrimaryKey;
    private Boolean isUnique;
    private Boolean required;
    private Integer sortOrder;
}
