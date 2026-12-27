package com.enterprise.mdm.rule.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("mdm_rule_set_version")
public class MdmRuleSetVersion {
    private String modelKey;
    private String entityKey;
    private Long versionNo;
    private LocalDateTime updatedAt;
}
