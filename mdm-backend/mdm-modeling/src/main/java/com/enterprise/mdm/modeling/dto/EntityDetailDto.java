package com.enterprise.mdm.modeling.dto;

import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.entity.MdmEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.ArrayList;
import java.util.List;

@Data
@EqualsAndHashCode(callSuper = true)
public class EntityDetailDto extends MdmEntity {
    private List<MdmAttribute> attributes = new ArrayList<>();
}
