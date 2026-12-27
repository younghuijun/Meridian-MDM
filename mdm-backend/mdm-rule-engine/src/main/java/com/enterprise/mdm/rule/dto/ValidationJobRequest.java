package com.enterprise.mdm.rule.dto;

import lombok.Data;

import java.util.List;

@Data
public class ValidationJobRequest {
    private String scope = "ENTITY"; // MODEL / ENTITY / MEMBERS
    private String modelKey;
    private String versionId;
    private String entityKey;
    private List<String> memberMuids;
    private Boolean includeL1 = true;
    private Boolean applyAutoFill = false;
    private String triggerSource = "EXPLORER_ENTITY";
    private String operator = "张明远";
}
