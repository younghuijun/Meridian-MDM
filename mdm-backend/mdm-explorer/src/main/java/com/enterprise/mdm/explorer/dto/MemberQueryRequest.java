package com.enterprise.mdm.explorer.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

@Data
public class MemberQueryRequest {
    private String versionId;
    private String versionFlag;
    private String keyword;
    private String validationStatus;
    private Boolean activeStatus;
    private Boolean includeDeleted = false;
    private Boolean onlyDeleted = false;
    private String advFilterLogic = "AND";
    private List<AdvCondition> advConditions = new ArrayList<>();
    private String sortField;
    private String sortOrder;
    private List<String> codes;
    private List<String> muids;
    private long page = 1;
    private long size = 20;

    @Data
    public static class AdvCondition {
        private String field;
        private String op;
        private String value;
    }
}
