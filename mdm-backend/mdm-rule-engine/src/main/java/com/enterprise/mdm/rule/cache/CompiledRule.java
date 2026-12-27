package com.enterprise.mdm.rule.cache;

import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.fasterxml.jackson.databind.JsonNode;
import com.googlecode.aviator.Expression;
import lombok.Data;

import java.util.List;

@Data
public class CompiledRule {
    private MdmBusinessRule rule;
    private String resolvedPattern;
    private String resolvedDimension;
    private JsonNode conditionTreeNode;
    private JsonNode uniquenessConfigNode;
    private JsonNode assertionConfigNode;
    private JsonNode conditionalAssertionNode;
    private JsonNode autoFillConfigNode;
    private List<String> actionFieldList;
    private Expression compiledAviatorExpr;
}
