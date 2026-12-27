package com.enterprise.mdm.rule.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.enterprise.mdm.common.util.JsonbRawDeserializer;
import com.enterprise.mdm.common.util.JsonbRawSerializer;
import com.enterprise.mdm.common.util.PgJsonbStringTypeHandler;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName(value = "mdm_validation_job", autoResultMap = true)
public class MdmValidationJob {
    @TableId
    private String id;
    private String modelKey;
    private String modelName;
    private String versionId;
    private String versionName;
    private String versionStatus;
    private String scopeType; // MODEL / ENTITY / MEMBERS
    private String targetEntityKey;
    private String targetEntityName;
    private Integer targetMemberCount;
    private String triggerSource;
    private String executedAt;
    private Long durationMs;
    private Boolean includeL1;
    private Boolean applyAutoFill;
    private Boolean readOnlyDryRun;
    private String status; // COMPLETED / FAILED
    private Integer totalMembers;
    private Integer succeededCount;
    private Integer warnedCount;
    private Integer failedCount;
    private Integer autoCleanedCount;
    private Integer autoFillSuggestionCount;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String entitySummaries;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String ruleSummaries;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String hitMembers;

    private String createdBy;
    private LocalDateTime createdAt;
}
