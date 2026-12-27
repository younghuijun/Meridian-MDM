package com.enterprise.mdm.rule.liteflow;

import com.enterprise.mdm.rule.dto.AutoFillChangeDto;
import com.enterprise.mdm.rule.spi.AutoFillRuleProcessor;
import com.yomahub.liteflow.core.NodeComponent;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.List;

@Component("autoFillNode")
@RequiredArgsConstructor
public class AutoFillNode extends NodeComponent {

    private final AutoFillRuleProcessor autoFillProcessor;

    @Override
    public void process() {
        RulePipelineContext ctx = this.getFirstContextBean();
        List<AutoFillChangeDto> changes = autoFillProcessor.applyAutoFill(
                ctx.getRules(), ctx.getRecord(), ctx.getModelKey(), ctx.getEntityKey(), ctx.getVersionId()
        );
        ctx.getAutoFillChanges().addAll(changes);
    }
}
