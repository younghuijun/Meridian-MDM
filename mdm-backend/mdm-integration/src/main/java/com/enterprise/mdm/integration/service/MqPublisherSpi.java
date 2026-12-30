package com.enterprise.mdm.integration.service;

import com.enterprise.mdm.integration.entity.MdmMqConnector;

/**
 * MQ 消息投递 SPI 抽象接口（本期默认实现为 Apache Kafka / Outbox 投递器，后续可扩展 RabbitMQ / RocketMQ）
 */
public interface MqPublisherSpi {

    record PublishResult(boolean success, int latencyMs, String errorMessage) {}

    boolean supports(String brokerType);

    PublishResult publish(MdmMqConnector connector, String topic, String messageKey, String payloadJson);
}
