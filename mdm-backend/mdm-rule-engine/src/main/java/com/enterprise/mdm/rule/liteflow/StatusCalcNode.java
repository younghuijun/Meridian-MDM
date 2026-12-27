package com.enterprise.mdm.rule.liteflow;

import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import com.yomahub.liteflow.core.NodeComponent;
import org.springframework.stereotype.Component;

@Component("statusCalcNode")
public class StatusCalcNode extends NodeComponent {

    @Override
    public void process() {
        RulePipelineContext ctx = this.getFirstContextBean();
        int block = 0;
        int warn = 0;
        for (ValidationIssueDto issue : ctx.getIssues()) {
            if ("BLOCK".equalsIgnoreCase(issue.getSeverity())) {
                block++;
            } else {
                warn++;
            }
        }
        ctx.setBlockCount(block);
        ctx.setWarnCount(warn);
        if (block > 0) {
            ctx.setValidationStatus(MdmConstants.VAL_FAILED);
        } else if (warn > 0) {
            ctx.setValidationStatus(MdmConstants.VAL_WARN);
        } else {
            ctx.setValidationStatus(MdmConstants.VAL_SUCCEEDED);
        }
    }
}
