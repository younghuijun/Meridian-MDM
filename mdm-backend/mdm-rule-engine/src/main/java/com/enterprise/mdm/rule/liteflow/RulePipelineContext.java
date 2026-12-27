package com.enterprise.mdm.rule.liteflow;

import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.dto.AutoFillChangeDto;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Data
public class RulePipelineContext {
    private String modelKey;
    private String entityKey;
    private String versionId;
    private Map<String, Object> record;
    private List<Map<String, Object>> peerRecords;
    private List<CompiledRule> rules;

    private List<AutoFillChangeDto> autoFillChanges = new ArrayList<>();
    private List<ValidationIssueDto> issues = new ArrayList<>();
    private String validationStatus;
    private int blockCount;
    private int warnCount;
}
