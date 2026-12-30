-- =========================================================
-- V6: 数据安全分级、AES-256-GCM 落库加密与盲索引、订阅 API Key 哈希与推送凭证加密
-- =========================================================

-- 1. 属性元数据扩展安全分级与落库加密标记
ALTER TABLE mdm_attribute
    ADD COLUMN IF NOT EXISTS security_level VARCHAR(32) NOT NULL DEFAULT 'PUBLIC',
    ADD COLUMN IF NOT EXISTS encrypted BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. 推送目标扩展鉴权方式与 AES-256-GCM 加密凭证
ALTER TABLE mdm_push_target
    ADD COLUMN IF NOT EXISTS auth_type VARCHAR(32) DEFAULT 'NONE',
    ADD COLUMN IF NOT EXISTS auth_secret_cipher TEXT;

-- 3. 订阅消费端 API Key 授权表（仅持久化前缀索引与 SHA-256 哈希摘要）
CREATE TABLE IF NOT EXISTS mdm_subscription_api_key (
    id                      VARCHAR(64) PRIMARY KEY,
    name                    VARCHAR(128) NOT NULL,
    consumer_system         VARCHAR(128),
    key_prefix              VARCHAR(32) NOT NULL,
    key_hash                VARCHAR(128) NOT NULL UNIQUE,
    bound_subscription_ids  JSONB NOT NULL DEFAULT '[]'::jsonb,
    status                  VARCHAR(32) NOT NULL DEFAULT 'Active',
    rate_limit_qps          INT NOT NULL DEFAULT 200,
    description             TEXT,
    created_at              VARCHAR(32) NOT NULL,
    last_used_at            VARCHAR(32)
);

CREATE INDEX IF NOT EXISTS idx_mdm_sub_ak_prefix ON mdm_subscription_api_key (key_prefix);
