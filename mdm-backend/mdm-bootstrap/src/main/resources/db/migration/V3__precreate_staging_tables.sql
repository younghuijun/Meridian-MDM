-- =========================================================
-- V3: 数据导入方式归一化 + 预先创建并同步全部实体 stg_* 暂存表
-- =========================================================

-- 1. 归一化导入方式命名：FILE -> EXCEL, ETL -> STAGING
UPDATE mdm_import_batch SET import_method = 'EXCEL' WHERE UPPER(import_method) = 'FILE';
UPDATE mdm_import_batch SET import_method = 'STAGING' WHERE UPPER(import_method) = 'ETL';
ALTER TABLE mdm_import_batch ALTER COLUMN import_method SET DEFAULT 'EXCEL';

-- 2. 确保全部实体都已派生 staging_table_name
UPDATE mdm_entity
SET staging_table_name =
    CASE
        WHEN table_name LIKE 'stg_%' THEN table_name
        WHEN table_name LIKE 'mdm_%' THEN 'stg_' || SUBSTRING(table_name FROM 5)
        ELSE 'stg_' || table_name
    END
WHERE staging_table_name IS NULL OR staging_table_name = '';

-- 3. 预先创建所有实体的 stg_* 暂存表，并补齐业务属性列与 batch_id 索引
DO $$
DECLARE
    ent RECORD;
    attr RECORD;
    stg_tbl TEXT;
    col_name TEXT;
    pg_type TEXT;
BEGIN
    FOR ent IN SELECT id, table_name, entity_key, staging_table_name FROM mdm_entity LOOP
        stg_tbl := LOWER(TRIM(COALESCE(NULLIF(ent.staging_table_name, ''),
            CASE
                WHEN ent.table_name LIKE 'stg_%' THEN ent.table_name
                WHEN ent.table_name LIKE 'mdm_%' THEN 'stg_' || SUBSTRING(ent.table_name FROM 5)
                ELSE 'stg_' || ent.table_name
            END)));

        EXECUTE format(
            'CREATE TABLE IF NOT EXISTS %I (
                id              BIGSERIAL PRIMARY KEY,
                batch_id        VARCHAR(64) NOT NULL,
                import_type     INT NOT NULL DEFAULT 0,
                import_status   VARCHAR(32) NOT NULL DEFAULT ''PENDING'',
                code            VARCHAR(128) NOT NULL,
                name            VARCHAR(256),
                error_messages  JSONB,
                created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )',
            stg_tbl
        );

        EXECUTE format(
            'CREATE INDEX IF NOT EXISTS %I ON %I (batch_id)',
            LEFT('idx_' || stg_tbl || '_batch_id', 63),
            stg_tbl
        );

        FOR attr IN
            SELECT name, column_name, data_type, length
            FROM mdm_attribute
            WHERE entity_id = ent.id
            ORDER BY sort_order, id
        LOOP
            col_name := LOWER(TRIM(COALESCE(NULLIF(attr.column_name, ''), REGEXP_REPLACE(attr.name, '[^a-zA-Z0-9_]', '_', 'g'))));
            IF col_name IN (
                'id', 'batch_id', 'import_type', 'import_status', 'code', 'name', 'error_messages', 'created_at',
                'muid', 'version_id', 'member_type', 'validation_status', 'input_status', 'revision_id',
                'validation_issues', 'active_status', 'is_deleted', 'created_by', 'updated_by', 'updated_at'
            ) THEN
                CONTINUE;
            END IF;

            pg_type := CASE attr.data_type
                WHEN 'Number' THEN 'NUMERIC(20, 6)'
                WHEN 'Date' THEN 'VARCHAR(32)'
                WHEN 'DateTime' THEN 'VARCHAR(32)'
                WHEN 'DomainRef' THEN 'VARCHAR(255)'
                WHEN 'File' THEN 'TEXT'
                WHEN 'Link' THEN 'TEXT'
                ELSE
                    CASE
                        WHEN COALESCE(NULLIF(attr.length, 0), 255) > 4000 THEN 'TEXT'
                        ELSE 'VARCHAR(' || COALESCE(NULLIF(attr.length, 0), 255) || ')'
                    END
            END;

            EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS %I %s', stg_tbl, col_name, pg_type);
        END LOOP;
    END LOOP;
END $$;
