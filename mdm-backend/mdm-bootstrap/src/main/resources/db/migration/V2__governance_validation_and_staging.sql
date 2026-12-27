-- =========================================================
-- V2: active_status 语义分离 + 全量校验作业与版本门禁 + 双通道暂存导入扩展
-- =========================================================

-- 1. 实体元数据新增 stg_* 暂存表名
ALTER TABLE mdm_entity ADD COLUMN IF NOT EXISTS staging_table_name VARCHAR(64);

UPDATE mdm_entity
SET staging_table_name =
    CASE
        WHEN table_name LIKE 'stg_%' THEN table_name
        WHEN table_name LIKE 'mdm_%' THEN 'stg_' || SUBSTRING(table_name FROM 5)
        ELSE 'stg_' || table_name
    END
WHERE staging_table_name IS NULL OR staging_table_name = '';

-- 2. 为现有所有动态实体物理表补齐 active_status 业务启停列
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN SELECT table_name FROM mdm_entity LOOP
        IF to_regclass(format('%I', r.table_name)) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS active_status BOOLEAN NOT NULL DEFAULT TRUE', r.table_name);
        END IF;
    END LOOP;
END $$;

-- 3. 版本表扩展全模型校验状态与封版门禁字段
ALTER TABLE mdm_model_version ADD COLUMN IF NOT EXISTS validation_status VARCHAR(32) NOT NULL DEFAULT 'New';
ALTER TABLE mdm_model_version ADD COLUMN IF NOT EXISTS allow_commit BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mdm_model_version ADD COLUMN IF NOT EXISTS last_validated_at VARCHAR(32);
ALTER TABLE mdm_model_version ADD COLUMN IF NOT EXISTS last_validation_summary JSONB;

UPDATE mdm_model_version
SET validation_status = 'Succeeded',
    allow_commit = TRUE
WHERE status = 'Committed' AND validation_status = 'New';

-- 4. 新增全量校验作业与报告持久化表
CREATE TABLE IF NOT EXISTS mdm_validation_job (
    id                          VARCHAR(64) PRIMARY KEY,
    model_key                   VARCHAR(64) NOT NULL,
    model_name                  VARCHAR(128),
    version_id                  VARCHAR(64) NOT NULL,
    version_name                VARCHAR(128),
    version_status              VARCHAR(32),
    scope_type                  VARCHAR(16) NOT NULL, -- MODEL / ENTITY / MEMBERS
    target_entity_key           VARCHAR(64),
    target_entity_name          VARCHAR(128),
    target_member_count         INT,
    trigger_source              VARCHAR(32) NOT NULL,
    executed_at                 VARCHAR(32) NOT NULL,
    duration_ms                 BIGINT NOT NULL DEFAULT 0,
    include_l1                  BOOLEAN NOT NULL DEFAULT TRUE,
    apply_auto_fill             BOOLEAN NOT NULL DEFAULT FALSE,
    read_only_dry_run           BOOLEAN NOT NULL DEFAULT FALSE,
    status                      VARCHAR(32) NOT NULL DEFAULT 'COMPLETED',
    total_members               INT NOT NULL DEFAULT 0,
    succeeded_count             INT NOT NULL DEFAULT 0,
    warned_count                INT NOT NULL DEFAULT 0,
    failed_count                INT NOT NULL DEFAULT 0,
    auto_cleaned_count          INT NOT NULL DEFAULT 0,
    auto_fill_suggestion_count  INT NOT NULL DEFAULT 0,
    entity_summaries            JSONB,
    rule_summaries              JSONB,
    hit_members                 JSONB,
    created_by                  VARCHAR(128),
    created_at                  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mdm_val_job_model_ver
    ON mdm_validation_job (model_key, version_id, created_at DESC);

-- 5. 扩展导入批次表与暂存行表以支持双通道 (FILE / ETL) 与 MDS 4 种 ImportType
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS version_name VARCHAR(128);
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS import_method VARCHAR(16) NOT NULL DEFAULT 'FILE';
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS staging_table_name VARCHAR(64);
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS file_name VARCHAR(256);
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS warning_count INT NOT NULL DEFAULT 0;
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS skipped_count INT NOT NULL DEFAULT 0;
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS merged_count INT NOT NULL DEFAULT 0;
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS create_count INT NOT NULL DEFAULT 0;
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS update_count INT NOT NULL DEFAULT 0;
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS delete_count INT NOT NULL DEFAULT 0;
ALTER TABLE mdm_import_batch ADD COLUMN IF NOT EXISTS merged_at VARCHAR(32);

ALTER TABLE mdm_staging_row ADD COLUMN IF NOT EXISTS import_type INT NOT NULL DEFAULT 0;
ALTER TABLE mdm_staging_row ADD COLUMN IF NOT EXISTS cleaned_payload JSONB;
ALTER TABLE mdm_staging_row ADD COLUMN IF NOT EXISTS auto_fill_changes JSONB;
ALTER TABLE mdm_staging_row ADD COLUMN IF NOT EXISTS resolved_action VARCHAR(32);
ALTER TABLE mdm_staging_row ADD COLUMN IF NOT EXISTS diff_preview JSONB;
ALTER TABLE mdm_staging_row ADD COLUMN IF NOT EXISTS manual_skipped BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mdm_staging_row ADD COLUMN IF NOT EXISTS warning_messages JSONB;
