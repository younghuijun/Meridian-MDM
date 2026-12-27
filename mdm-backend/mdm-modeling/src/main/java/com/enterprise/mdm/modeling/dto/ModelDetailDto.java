package com.enterprise.mdm.modeling.dto;

import com.enterprise.mdm.modeling.entity.MdmDerivedHierarchy;
import com.enterprise.mdm.modeling.entity.MdmDerivedHierarchyLevel;
import com.enterprise.mdm.modeling.entity.MdmModel;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.ArrayList;
import java.util.List;

@Data
@EqualsAndHashCode(callSuper = true)
public class ModelDetailDto extends MdmModel {
    private List<EntityDetailDto> entities = new ArrayList<>();
    private List<DerivedHierarchyDto> derivedHierarchies = new ArrayList<>();

    @Data
    @EqualsAndHashCode(callSuper = true)
    public static class DerivedHierarchyDto extends MdmDerivedHierarchy {
        private List<MdmDerivedHierarchyLevel> levels = new ArrayList<>();
    }
}
