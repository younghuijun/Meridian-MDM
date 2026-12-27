package com.enterprise.mdm.rule.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

@Data
public class DryRunReportDto {
    private String ruleId;
    private String ruleName;
    private String pattern;
    private boolean autoFill;
    private int totalScanned;
    private int hitCount;
    private int affectedMemberCount;
    private List<HitRow> hits = new ArrayList<>();

    @Data
    public static class HitRow {
        private String muid;
        private String code;
        private String name;
        private String severity;
        private String field;
        private Object currentValue;
        private Object newValue;
        private String message;
    }
}
