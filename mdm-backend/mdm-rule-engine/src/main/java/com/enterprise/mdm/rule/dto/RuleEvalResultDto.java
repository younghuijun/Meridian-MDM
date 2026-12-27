package com.enterprise.mdm.rule.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Data
public class RuleEvalResultDto {
    private String validationStatus; // 验证成功 / 存在业务规则告警 / 校验失败
    private int blockCount;
    private int warnCount;
    private Map<String, Object> record;
    private List<ValidationIssueDto> issues = new ArrayList<>();
    private List<AutoFillChangeDto> autoFillChanges = new ArrayList<>();
}
