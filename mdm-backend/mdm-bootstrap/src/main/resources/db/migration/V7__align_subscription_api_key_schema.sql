-- =========================================================
-- V7: 对齐 mdm_subscription_api_key 表结构与实体定义
-- =========================================================

ALTER TABLE mdm_subscription_api_key
    ADD COLUMN IF NOT EXISTS consumer_name VARCHAR(128),
    ADD COLUMN IF NOT EXISTS allowed_views JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(64);

ALTER TABLE mdm_subscription_api_key
    ALTER COLUMN name DROP NOT NULL;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'mdm_subscription_api_key'
          AND column_name = 'created_at'
          AND data_type <> 'timestamp without time zone'
    ) THEN
        ALTER TABLE mdm_subscription_api_key
            ALTER COLUMN created_at TYPE TIMESTAMP USING NULLIF(created_at, '')::timestamp,
            ALTER COLUMN created_at DROP NOT NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'mdm_subscription_api_key'
          AND column_name = 'last_used_at'
          AND data_type <> 'timestamp without time zone'
    ) THEN
        ALTER TABLE mdm_subscription_api_key
            ALTER COLUMN last_used_at TYPE TIMESTAMP USING NULLIF(last_used_at, '')::timestamp;
    END IF;
END $$;
