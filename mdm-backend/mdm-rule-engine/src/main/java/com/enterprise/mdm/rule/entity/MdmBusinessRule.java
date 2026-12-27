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
@TableName(value = "mdm_business_rule", autoResultMap = true)
public class MdmBusinessRule {
    @TableId
    private String id;
    private String modelKey;
    private String entityKey;
    private String name;
    private Integer priority;
    private String triggerTiming; // ON_INPUT / BEFORE_SAVE
    private String dimension;     // uniqueness / completeness / validity / accuracy / auto_fill
    private String pattern;       // UNIQUENESS_CHECK / VALUE_ASSERTION / CONDITIONAL_LOGIC / AUTO_FILL
    private String granularity;   // single-attribute / cross-attribute / cross-entity
    private String conditionField;
    private String conditionOp;
    private String conditionValue;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String conditionTree;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String jsonLogicAst;

    private String aviatorExpr;
    private String actionType;    // REQUIRE / ASSERT / SET_DEFAULT / WARN / BLOCK
    private String actionField;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String actionFields;

    private String actionMessage;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String uniquenessConfig;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String assertionConfig;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String conditionalAssertion;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String autoFillConfig;

    private Boolean enabled;
    private String status;        // Published / Draft / Disabled
    private Integer violationCount;
    private Integer ruleVersion;
    private Boolean isDeleted;
    private LocalDateTime updatedAt;
}
