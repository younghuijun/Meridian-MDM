package com.enterprise.mdm.rule.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AutoFillChangeDto {
    private String ruleId;
    private String ruleName;
    private String field;
    private Object oldValue;
    private Object newValue;
    private String strategy;
}
