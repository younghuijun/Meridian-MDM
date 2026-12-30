package com.enterprise.mdm.integration.entity;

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
@TableName(value = "mdm_sub_outbox", autoResultMap = true)
public class MdmSubOutbox {
    @TableId
    private String id;
    private String subscriptionId;
    private String connectorId;
    private String connectorName;
    private String brokerType;
    private String topic;
    private String eventId;
    private String eventType;
    private String messageKey;
    private Integer recordCount;
    private String status;
    private Integer retryCount;
    private Integer latencyMs;
    private String errorMessage;

    @TableField(typeHandler = PgJsonbStringTypeHandler.class)
    @JsonSerialize(using = JsonbRawSerializer.class)
    @JsonDeserialize(using = JsonbRawDeserializer.class)
    private String payloadJson;

    private LocalDateTime sentAt;
}
