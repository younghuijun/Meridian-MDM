package com.enterprise.mdm.modeling.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;

@Data
@TableName("mdm_collection_member")
public class MdmCollectionMember {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String collectionId;
    private String memberCode;
    private String memberName;
    private Integer childType;
    private BigDecimal weight;
    private Integer sortOrder;
}
