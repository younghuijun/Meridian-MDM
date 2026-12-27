package com.enterprise.mdm.rule.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ValidationIssueDto {
    private String ruleId;
    private String ruleName;
    private String dimension;
    private String pattern;
    private String granularity;
    private String severity; // BLOCK / WARN
    private String field;
    private Object currentValue;
    private String message;
    private String testedAt;
}
