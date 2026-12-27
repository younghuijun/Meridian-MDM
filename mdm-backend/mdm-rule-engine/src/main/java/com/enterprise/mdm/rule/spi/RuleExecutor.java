package com.enterprise.mdm.rule.spi;

import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;

import java.util.List;
import java.util.Map;

public interface RuleExecutor {
    String supportPattern();

    List<ValidationIssueDto> execute(
            CompiledRule compiled,
            Map<String, Object> record,
            String modelKey,
            String entityKey,
            String versionId,
            List<Map<String, Object>> peerRecords
    );
}
