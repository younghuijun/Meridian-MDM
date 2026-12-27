package com.enterprise.mdm.version.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.enterprise.mdm.common.util.JsonbRawDeserializer;
import com.enterprise.mdm.common.util.JsonbRawSerializer;
import com.enterprise.mdm.common.util.PgJsonbStringTypeHandler;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import lombok.Data;

@Data
@TableName(value = "mdm_model_version", autoResultMap = true)
public class MdmModelVersion {
    @TableId
    private String id;
    private String modelKey;
    private String name;
    private String description;
    private String status; // Open / Locked / Committed
    private String baseVersion;
    private Long recordCount;
    private String createdAt;
    private String createdBy;

    private String validationStatus; // New / Succeeded / Failed / Awaiting Revalidation
    private Boolean allowCommit;
    private String lastValidatedAt;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String lastValidationSummary;
}
