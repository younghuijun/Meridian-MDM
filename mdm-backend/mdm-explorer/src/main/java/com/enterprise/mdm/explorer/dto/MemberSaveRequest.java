package com.enterprise.mdm.explorer.dto;

import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

@Data
public class MemberSaveRequest {
    private String mode; // CREATE / UPDATE (optional)
    private String muid;
    private String code;
    private String name;
    private String memberType;
    private String inputStatus;
    private Boolean activeStatus;
    private String operator;
    private Boolean forceSaveWithWarnings = true;
    private Map<String, Object> attributes = new LinkedHashMap<>();
}
