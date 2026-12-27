-- =========================================================
-- V5: 统一动态物理表族与暂存表命名规则
--     主表: mdm_<lower(model_key)>_<lower(entity_key)>
--     暂存表: stg_<lower(model_key)>_<lower(entity_key)>
--     同步重命名 _tr / _an 表、主键约束、序列、索引及导入批次引用
-- =========================================================

DO $$
DECLARE
    ent RECORD;
    old_tbl TEXT;
    new_tbl TEXT;
    old_stg TEXT;
    new_stg TEXT;
    old_tr TEXT;
    new_tr TEXT;
    old_an TEXT;
    new_an TEXT;
    old_stg_idx TEXT;
    new_stg_idx TEXT;
    dup_count INT;
BEGIN
    -- 1. 预检：确认全部目标表名长度合规且无互相冲突
    SELECT COUNT(*) INTO dup_count
    FROM (
        SELECT 'mdm_' || LOWER(model_key) || '_' || LOWER(entity_key) AS target_tbl
        FROM mdm_entity
        GROUP BY 1
        HAVING COUNT(*) > 1
    ) t;
    IF dup_count > 0 THEN
        RAISE EXCEPTION 'V5 migration aborted: duplicate target physical table names detected';
    END IF;

    FOR ent IN
        SELECT id, model_key, entity_key, table_name, staging_table_name
        FROM mdm_entity
        ORDER BY id
    LOOP
        old_tbl := LOWER(TRIM(ent.table_name));
        new_tbl := 'mdm_' || LOWER(TRIM(ent.model_key)) || '_' || LOWER(TRIM(ent.entity_key));
        old_stg := LOWER(TRIM(COALESCE(NULLIF(ent.staging_table_name, ''),
            CASE
                WHEN old_tbl LIKE 'stg_%' THEN old_tbl
                WHEN old_tbl LIKE 'mdm_%' THEN 'stg_' || SUBSTRING(old_tbl FROM 5)
                ELSE 'stg_' || old_tbl
            END)));
        new_stg := 'stg_' || LOWER(TRIM(ent.model_key)) || '_' || LOWER(TRIM(ent.entity_key));

        IF LENGTH(new_tbl) > 60 THEN
            RAISE EXCEPTION 'V5 migration aborted: target table name % exceeds 60 chars', new_tbl;
        END IF;

        old_tr := old_tbl || '_tr';
        new_tr := new_tbl || '_tr';
        old_an := old_tbl || '_an';
        new_an := new_tbl || '_an';

        -- 2. 重命名主表及其主键、序列、索引
        IF old_tbl <> new_tbl THEN
            IF to_regclass(format('%I', new_tbl)) IS NOT NULL THEN
                RAISE EXCEPTION 'V5 migration aborted: target table % already exists', new_tbl;
            END IF;

            IF to_regclass(format('%I', old_tbl)) IS NOT NULL THEN
                EXECUTE format('ALTER TABLE %I RENAME TO %I', old_tbl, new_tbl);
            END IF;
            IF to_regclass(format('%I', old_tbl || '_id_seq')) IS NOT NULL
               AND to_regclass(format('%I', new_tbl || '_id_seq')) IS NULL THEN
                EXECUTE format('ALTER SEQUENCE %I RENAME TO %I', old_tbl || '_id_seq', new_tbl || '_id_seq');
            END IF;
            IF to_regclass(format('%I', old_tbl || '_pkey')) IS NOT NULL
               AND to_regclass(format('%I', new_tbl || '_pkey')) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', old_tbl || '_pkey', new_tbl || '_pkey');
            END IF;
            IF to_regclass(format('%I', 'uk_' || old_tbl || '_ver_code')) IS NOT NULL
               AND to_regclass(format('%I', 'uk_' || new_tbl || '_ver_code')) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', 'uk_' || old_tbl || '_ver_code', 'uk_' || new_tbl || '_ver_code');
            END IF;
            IF to_regclass(format('%I', 'idx_' || old_tbl || '_ver_del')) IS NOT NULL
               AND to_regclass(format('%I', 'idx_' || new_tbl || '_ver_del')) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', 'idx_' || old_tbl || '_ver_del', 'idx_' || new_tbl || '_ver_del');
            END IF;

            -- 3. 重命名事务审计表 (_tr) 及其主键、索引
            IF to_regclass(format('%I', old_tr)) IS NOT NULL
               AND to_regclass(format('%I', new_tr)) IS NULL THEN
                EXECUTE format('ALTER TABLE %I RENAME TO %I', old_tr, new_tr);
            END IF;
            IF to_regclass(format('%I', old_tr || '_pkey')) IS NOT NULL
               AND to_regclass(format('%I', new_tr || '_pkey')) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', old_tr || '_pkey', new_tr || '_pkey');
            END IF;
            IF to_regclass(format('%I', 'idx_' || old_tr || '_code')) IS NOT NULL
               AND to_regclass(format('%I', 'idx_' || new_tr || '_code')) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', 'idx_' || old_tr || '_code', 'idx_' || new_tr || '_code');
            END IF;

            -- 4. 重命名批注表 (_an) 及其主键、索引
            IF to_regclass(format('%I', old_an)) IS NOT NULL
               AND to_regclass(format('%I', new_an)) IS NULL THEN
                EXECUTE format('ALTER TABLE %I RENAME TO %I', old_an, new_an);
            END IF;
            IF to_regclass(format('%I', old_an || '_pkey')) IS NOT NULL
               AND to_regclass(format('%I', new_an || '_pkey')) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', old_an || '_pkey', new_an || '_pkey');
            END IF;
            IF to_regclass(format('%I', 'idx_' || old_an || '_code')) IS NOT NULL
               AND to_regclass(format('%I', 'idx_' || new_an || '_code')) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', 'idx_' || old_an || '_code', 'idx_' || new_an || '_code');
            END IF;
        END IF;

        -- 5. 重命名暂存表 (stg_*) 及其主键、序列、索引
        IF old_stg <> new_stg THEN
            IF to_regclass(format('%I', new_stg)) IS NOT NULL THEN
                RAISE EXCEPTION 'V5 migration aborted: target staging table % already exists', new_stg;
            END IF;

            IF to_regclass(format('%I', old_stg)) IS NOT NULL THEN
                EXECUTE format('ALTER TABLE %I RENAME TO %I', old_stg, new_stg);
            END IF;
            IF to_regclass(format('%I', old_stg || '_id_seq')) IS NOT NULL
               AND to_regclass(format('%I', new_stg || '_id_seq')) IS NULL THEN
                EXECUTE format('ALTER SEQUENCE %I RENAME TO %I', old_stg || '_id_seq', new_stg || '_id_seq');
            END IF;
            IF to_regclass(format('%I', old_stg || '_pkey')) IS NOT NULL
               AND to_regclass(format('%I', new_stg || '_pkey')) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', old_stg || '_pkey', new_stg || '_pkey');
            END IF;

            old_stg_idx := LEFT('idx_' || old_stg || '_batch_id', 63);
            new_stg_idx := LEFT('idx_' || new_stg || '_batch_id', 63);
            IF old_stg_idx <> new_stg_idx
               AND to_regclass(format('%I', old_stg_idx)) IS NOT NULL
               AND to_regclass(format('%I', new_stg_idx)) IS NULL THEN
                EXECUTE format('ALTER INDEX %I RENAME TO %I', old_stg_idx, new_stg_idx);
            END IF;

            -- 6. 同步更新导入批次中的暂存表名引用
            UPDATE mdm_import_batch
            SET staging_table_name = new_stg
            WHERE LOWER(TRIM(staging_table_name)) = old_stg;
        END IF;

        -- 7. 更新实体元数据表名与暂存表名
        UPDATE mdm_entity
        SET table_name = new_tbl,
            staging_table_name = new_stg,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ent.id;
    END LOOP;
END $$;

-- 8. 为 staging_table_name 增加全局唯一索引
CREATE UNIQUE INDEX IF NOT EXISTS uk_mdm_entity_staging_table_name
    ON mdm_entity (staging_table_name)
    WHERE staging_table_name IS NOT NULL AND staging_table_name <> '';
