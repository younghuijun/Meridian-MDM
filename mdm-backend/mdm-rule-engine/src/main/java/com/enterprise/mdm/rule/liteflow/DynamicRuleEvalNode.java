package com.enterprise.mdm.rule.liteflow;

import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import com.enterprise.mdm.rule.spi.RuleExecutor;
import com.yomahub.liteflow.core.NodeComponent;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@Component("dynamicRuleEvalNode")
public class DynamicRuleEvalNode extends NodeComponent {

    private final Map<String, RuleExecutor> executorMap;

    public DynamicRuleEvalNode(List<RuleExecutor> executors) {
        this.executorMap = executors.stream()
                .collect(Collectors.toMap(RuleExecutor::supportPattern, Function.identity()));
    }

    @Override
    public void process() {
        RulePipelineContext ctx = this.getFirstContextBean();
        for (CompiledRule cr : ctx.getRules()) {
            if ("AUTO_FILL".equalsIgnoreCase(cr.getResolvedPattern())) {
                continue;
            }
            RuleExecutor executor = executorMap.get(cr.getResolvedPattern());
            if (executor == null) {
                executor = executorMap.get("CONDITIONAL_LOGIC");
            }
            if (executor != null) {
                List<ValidationIssueDto> found = executor.execute(
                        cr, ctx.getRecord(), ctx.getModelKey(), ctx.getEntityKey(), ctx.getVersionId(), ctx.getPeerRecords()
                );
                if (found != null && !found.isEmpty()) {
                    ctx.getIssues().addAll(found);
                }
            }
        }
    }
}
