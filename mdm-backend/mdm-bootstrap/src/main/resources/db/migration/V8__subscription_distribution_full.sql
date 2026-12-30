-- =========================================================
-- V8: 数据订阅与分发全栈升级（7种格式 + API Key 审计 + Kafka MQ + mdm_sub 实时视图）
-- =========================================================

-- 1. 独立只读视图 Schema（承载所有订阅实时普通视图 CREATE OR REPLACE VIEW）
CREATE SCHEMA IF NOT EXISTS mdm_sub;

-- 2. 扩展 mdm_subscription_view 表
ALTER TABLE mdm_subscription_view
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS version_bind_mode VARCHAR(16) NOT NULL DEFAULT 'FLAG',
    ADD COLUMN IF NOT EXISTS version_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS object_type VARCHAR(24) NOT NULL DEFAULT 'ENTITY',
    ADD COLUMN IF NOT EXISTS hierarchy_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS collection_code VARCHAR(128),
    ADD COLUMN IF NOT EXISTS format VARCHAR(32) NOT NULL DEFAULT 'LEAF_CURRENT',
    ADD COLUMN IF NOT EXISTS filter_logic VARCHAR(8) NOT NULL DEFAULT 'AND',
    ADD COLUMN IF NOT EXISTS filter_conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS protocols JSONB NOT NULL DEFAULT '["WEB_API"]'::jsonb,
    ADD COLUMN IF NOT EXISTS mq_config JSONB,
    ADD COLUMN IF NOT EXISTS db_view_config JSONB,
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(64);

-- 3. 扩展 mdm_subscription_api_key 表
ALTER TABLE mdm_subscription_api_key
    ADD COLUMN IF NOT EXISTS consumer_system VARCHAR(128),
    ADD COLUMN IF NOT EXISTS rate_limit_qps INTEGER NOT NULL DEFAULT 200,
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS bound_subscription_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 4. 新建 Web API 调用审计日志表
CREATE TABLE IF NOT EXISTS mdm_sub_api_audit_log (
    id VARCHAR(64) PRIMARY KEY,
    subscription_id VARCHAR(64) NOT NULL,
    view_code VARCHAR(128) NOT NULL,
    api_key_id VARCHAR(64),
    caller_name VARCHAR(128) NOT NULL,
    key_prefix VARCHAR(64),
    http_status INTEGER NOT NULL,
    record_count INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    client_ip VARCHAR(64),
    message TEXT,
    source VARCHAR(24) NOT NULL DEFAULT 'OPEN_API',
    called_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sub_api_audit_sub_time
    ON mdm_sub_api_audit_log (subscription_id, called_at DESC);

-- 5. 新建 MQ 连接器管理表（本期支持 KAFKA）
CREATE TABLE IF NOT EXISTS mdm_mq_connector (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    broker_type VARCHAR(24) NOT NULL DEFAULT 'KAFKA',
    endpoints VARCHAR(512) NOT NULL,
    vhost_or_namespace VARCHAR(128),
    auth_type VARCHAR(32) NOT NULL DEFAULT 'NONE',
    username VARCHAR(128),
    secret_encrypted TEXT,
    secret_masked VARCHAR(64),
    status VARCHAR(24) NOT NULL DEFAULT 'Active',
    last_test_status VARCHAR(16),
    last_test_at TIMESTAMP,
    description TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 6. 新建 MQ 投递日志 / Outbox 与死信重试表
CREATE TABLE IF NOT EXISTS mdm_sub_outbox (
    id VARCHAR(64) PRIMARY KEY,
    subscription_id VARCHAR(64) NOT NULL,
    connector_id VARCHAR(64),
    connector_name VARCHAR(128),
    broker_type VARCHAR(24) NOT NULL DEFAULT 'KAFKA',
    topic VARCHAR(256) NOT NULL,
    event_id VARCHAR(128) NOT NULL,
    event_type VARCHAR(32) NOT NULL,
    message_key VARCHAR(256),
    record_count INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'DELIVERED',
    retry_count INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    payload_json JSONB,
    sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sub_outbox_sub_time
    ON mdm_sub_outbox (subscription_id, sent_at DESC);
