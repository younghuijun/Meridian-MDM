-- =========================================================
-- V4: 治理合规不变量 — 全实体强制开启软删除与全量审计日志
-- =========================================================

UPDATE mdm_entity
SET soft_delete = TRUE,
    audit_log = TRUE,
    updated_at = CURRENT_TIMESTAMP
WHERE soft_delete IS DISTINCT FROM TRUE
   OR audit_log IS DISTINCT FROM TRUE;

ALTER TABLE mdm_entity
    ALTER COLUMN soft_delete SET DEFAULT TRUE,
    ALTER COLUMN audit_log SET DEFAULT TRUE;
