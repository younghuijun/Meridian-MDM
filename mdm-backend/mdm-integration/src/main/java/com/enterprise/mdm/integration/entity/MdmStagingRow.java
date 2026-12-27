package com.enterprise.mdm.integration.entity;

import com.baomidou.mybatisplus.annotation.IdType;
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
@TableName(value = "mdm_staging_row", autoResultMap = true)
public class MdmStagingRow {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String batchId;
    private Integer rowNo;
    private Integer importType; // 0=UPSERT, 1=CREATE, 2=UPDATE, 3=SOFT_DELETE
    private String memberCode;
    private String memberName;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String rawPayload;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String cleanedPayload;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String autoFillChanges;

    private String resolvedAction; // CREATE / UPDATE / SOFT_DELETE / NOOP_DELETE

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String diffPreview;

    private String importStatus; // PENDING / VALID / WARN / ERROR / MERGED / SKIPPED
    private Boolean manualSkipped;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String errorMessages;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String warningMessages;
}
