-- Enable PostgreSQL trigram extension for fuzzy uniqueness / search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- =========================================================
-- 1. 建模与元数据管理域 (Modeling)
-- =========================================================
CREATE TABLE mdm_model (
    id                  BIGSERIAL PRIMARY KEY,
    model_key           VARCHAR(64) NOT NULL UNIQUE,
    name                VARCHAR(128) NOT NULL,
    cn_name             VARCHAR(128) NOT NULL,
    description         TEXT,
    log_retention_days  INT NOT NULL DEFAULT 90,
    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE mdm_entity (
    id                  BIGSERIAL PRIMARY KEY,
    model_key           VARCHAR(64) NOT NULL REFERENCES mdm_model(model_key) ON DELETE CASCADE,
    entity_key          VARCHAR(64) NOT NULL,
    name                VARCHAR(128) NOT NULL,
    cn_name             VARCHAR(128) NOT NULL,
    table_name          VARCHAR(64) NOT NULL UNIQUE,
    entity_type         VARCHAR(32) NOT NULL DEFAULT 'Main', -- Main / Extend / Domain
    soft_delete         BOOLEAN NOT NULL DEFAULT TRUE,
    audit_log           BOOLEAN NOT NULL DEFAULT TRUE,
    require_approval    BOOLEAN NOT NULL DEFAULT FALSE,
    description         TEXT,
    code_seed           BIGINT NOT NULL DEFAULT 1000,
    largest_code_value  BIGINT NOT NULL DEFAULT 1000,
    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (model_key, entity_key)
);

CREATE TABLE mdm_attribute (
    id                  BIGSERIAL PRIMARY KEY,
    entity_id           BIGINT NOT NULL REFERENCES mdm_entity(id) ON DELETE CASCADE,
    name                VARCHAR(64) NOT NULL,
    label               VARCHAR(128) NOT NULL,
    column_name         VARCHAR(64) NOT NULL,
    kind                VARCHAR(32) NOT NULL DEFAULT 'free', -- free / domain / file
    data_type           VARCHAR(32) NOT NULL DEFAULT 'String', -- String / Number / Date / DateTime / DomainRef / File / Link
    domain_model        VARCHAR(64),
    domain_entity       VARCHAR(64),
    length              INT DEFAULT 255,
    precision_val       INT DEFAULT 4,
    number_mask         VARCHAR(64),
    date_format         VARCHAR(64),
    display_width       INT,
    default_value       VARCHAR(255),
    mask_rule           VARCHAR(32) DEFAULT 'none',
    attr_group          VARCHAR(64) DEFAULT '基本信息',
    is_primary_key      BOOLEAN NOT NULL DEFAULT FALSE,
    is_unique           BOOLEAN NOT NULL DEFAULT FALSE,
    required            BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order          INT NOT NULL DEFAULT 0,
    UNIQUE (entity_id, name)
);

CREATE TABLE mdm_derived_hierarchy (
    id                      VARCHAR(64) PRIMARY KEY,
    model_key               VARCHAR(64) NOT NULL REFERENCES mdm_model(model_key) ON DELETE CASCADE,
    code                    VARCHAR(64) NOT NULL,
    name                    VARCHAR(128) NOT NULL,
    description             TEXT,
    anchor_null_recursions  BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (model_key, code)
);

CREATE TABLE mdm_derived_hierarchy_level (
    id                  BIGSERIAL PRIMARY KEY,
    hierarchy_id        VARCHAR(64) NOT NULL REFERENCES mdm_derived_hierarchy(id) ON DELETE CASCADE,
    level_no            INT NOT NULL,
    entity_key          VARCHAR(64) NOT NULL,
    foreign_key_attr    VARCHAR(64),
    display_name        VARCHAR(128)
);

CREATE TABLE mdm_collection (
    id                  VARCHAR(64) PRIMARY KEY,
    model_key           VARCHAR(64) NOT NULL,
    entity_key          VARCHAR(64) NOT NULL,
    code                VARCHAR(64) NOT NULL,
    name                VARCHAR(128) NOT NULL,
    description         TEXT,
    owner               VARCHAR(128),
    UNIQUE (model_key, entity_key, code)
);

CREATE TABLE mdm_collection_member (
    id                  BIGSERIAL PRIMARY KEY,
    collection_id       VARCHAR(64) NOT NULL REFERENCES mdm_collection(id) ON DELETE CASCADE,
    member_code         VARCHAR(128) NOT NULL,
    member_name         VARCHAR(256) NOT NULL,
    child_type          INT NOT NULL DEFAULT 1, -- 1 = Leaf, 3 = Collection
    weight              NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    sort_order          INT NOT NULL DEFAULT 0
);

-- =========================================================
-- 2. 版本生命周期与旗标域 (Version)
-- =========================================================
CREATE TABLE mdm_model_version (
    id                  VARCHAR(64) PRIMARY KEY,
    model_key           VARCHAR(64) NOT NULL REFERENCES mdm_model(model_key) ON DELETE CASCADE,
    name                VARCHAR(128) NOT NULL,
    description         TEXT,
    status              VARCHAR(32) NOT NULL DEFAULT 'Open', -- Open / Locked / Committed
    base_version        VARCHAR(128),
    record_count        BIGINT NOT NULL DEFAULT 0,
    created_at          VARCHAR(32) NOT NULL,
    created_by          VARCHAR(128) NOT NULL,
    UNIQUE (model_key, name)
);

CREATE TABLE mdm_version_flag (
    id                  VARCHAR(64) PRIMARY KEY,
    model_key           VARCHAR(64) NOT NULL REFERENCES mdm_model(model_key) ON DELETE CASCADE,
    flag_name           VARCHAR(64) NOT NULL,
    description         TEXT,
    version_id          VARCHAR(64) NOT NULL REFERENCES mdm_model_version(id),
    updated_at          VARCHAR(32) NOT NULL,
    updated_by          VARCHAR(128) NOT NULL,
    UNIQUE (model_key, flag_name)
);

-- =========================================================
-- 3. 动态业务规则域 (Rule Engine)
-- =========================================================
CREATE TABLE mdm_business_rule (
    id                      VARCHAR(64) PRIMARY KEY,
    model_key               VARCHAR(64) NOT NULL,
    entity_key              VARCHAR(64) NOT NULL,
    name                    VARCHAR(256) NOT NULL,
    priority                INT NOT NULL DEFAULT 10,
    trigger_timing          VARCHAR(32) NOT NULL DEFAULT 'BEFORE_SAVE', -- ON_INPUT / BEFORE_SAVE
    dimension               VARCHAR(32), -- uniqueness / completeness / validity / accuracy / auto_fill
    pattern                 VARCHAR(32), -- UNIQUENESS_CHECK / VALUE_ASSERTION / CONDITIONAL_LOGIC / AUTO_FILL
    granularity             VARCHAR(32), -- single-attribute / cross-attribute / cross-entity
    condition_field         VARCHAR(128),
    condition_op            VARCHAR(32),
    condition_value         TEXT,
    condition_tree          JSONB,
    json_logic_ast          JSONB,
    aviator_expr            TEXT,
    action_type             VARCHAR(32) NOT NULL DEFAULT 'BLOCK', -- REQUIRE / ASSERT / SET_DEFAULT / WARN / BLOCK
    action_field            VARCHAR(128),
    action_fields           JSONB,
    action_message          TEXT,
    uniqueness_config       JSONB,
    assertion_config        JSONB,
    conditional_assertion   JSONB,
    auto_fill_config        JSONB,
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
    status                  VARCHAR(32) NOT NULL DEFAULT 'Published', -- Published / Draft / Disabled
    violation_count         INT NOT NULL DEFAULT 0,
    rule_version            INT NOT NULL DEFAULT 1,
    is_deleted              BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at              TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_mdm_rule_entity ON mdm_business_rule (model_key, entity_key) WHERE is_deleted = FALSE;

CREATE TABLE mdm_rule_set_version (
    model_key           VARCHAR(64) NOT NULL,
    entity_key          VARCHAR(64) NOT NULL,
    version_no          BIGINT NOT NULL DEFAULT 1,
    updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (model_key, entity_key)
);

-- =========================================================
-- 4. 数据集成与下游订阅域 (Integration)
-- =========================================================
CREATE TABLE mdm_import_batch (
    id                  VARCHAR(64) PRIMARY KEY,
    batch_no            VARCHAR(64) NOT NULL UNIQUE,
    model_key           VARCHAR(64) NOT NULL,
    version_id          VARCHAR(64),
    source_system       VARCHAR(64) NOT NULL,
    target_entity       VARCHAR(64) NOT NULL,
    total_count         INT NOT NULL DEFAULT 0,
    success_count       INT NOT NULL DEFAULT 0,
    error_count         INT NOT NULL DEFAULT 0,
    status              VARCHAR(32) NOT NULL DEFAULT 'PENDING', -- PENDING / VALIDATING / HAS_ERRORS / MERGED
    created_by          VARCHAR(128) NOT NULL,
    created_at          VARCHAR(32) NOT NULL
);

CREATE TABLE mdm_staging_row (
    id                  BIGSERIAL PRIMARY KEY,
    batch_id            VARCHAR(64) NOT NULL REFERENCES mdm_import_batch(id) ON DELETE CASCADE,
    row_no              INT NOT NULL,
    member_code         VARCHAR(128),
    member_name         VARCHAR(256),
    raw_payload         JSONB NOT NULL,
    import_status       VARCHAR(32) NOT NULL DEFAULT 'PENDING', -- PENDING / VALID / ERROR / MERGED
    error_messages      JSONB
);

CREATE INDEX idx_mdm_staging_batch ON mdm_staging_row (batch_id, import_status);

CREATE TABLE mdm_subscription_view (
    id                  VARCHAR(64) PRIMARY KEY,
    name                VARCHAR(128) NOT NULL,
    view_code           VARCHAR(64) NOT NULL UNIQUE,
    model_key           VARCHAR(64) NOT NULL,
    entity_key          VARCHAR(64) NOT NULL,
    version_flag        VARCHAR(64) NOT NULL DEFAULT 'Current',
    fields              JSONB NOT NULL,
    row_filter          TEXT,
    masked_fields       JSONB,
    subscribers         JSONB,
    status              VARCHAR(32) NOT NULL DEFAULT 'Active',
    updated_at          VARCHAR(32) NOT NULL
);

CREATE TABLE mdm_push_target (
    id                  VARCHAR(64) PRIMARY KEY,
    name                VARCHAR(128) NOT NULL,
    system_type         VARCHAR(32) NOT NULL,
    protocol            VARCHAR(32) NOT NULL,
    endpoint            VARCHAR(512) NOT NULL,
    view_code           VARCHAR(64) NOT NULL,
    frequency           VARCHAR(32) NOT NULL,
    last_status         VARCHAR(32) NOT NULL DEFAULT 'SUCCESS',
    last_push_time      VARCHAR(32),
    last_count          INT NOT NULL DEFAULT 0
);

CREATE TABLE mdm_api_client (
    id                  VARCHAR(64) PRIMARY KEY,
    client_id           VARCHAR(64) NOT NULL UNIQUE,
    client_name         VARCHAR(128) NOT NULL,
    client_secret       VARCHAR(128) NOT NULL,
    token_ttl_seconds   INT NOT NULL DEFAULT 7200,
    allowed_view_codes  JSONB,
    status              VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- =========================================================
-- 5. 系统管理与三层 RBAC 安全域 (System)
-- =========================================================
CREATE TABLE sys_org (
    key                 VARCHAR(64) PRIMARY KEY,
    parent_key          VARCHAR(64),
    title               VARCHAR(128) NOT NULL,
    code                VARCHAR(64) NOT NULL UNIQUE,
    org_type            VARCHAR(32) NOT NULL,
    leader              VARCHAR(64),
    member_count        INT NOT NULL DEFAULT 0,
    sort_order          INT NOT NULL DEFAULT 0
);

CREATE TABLE sys_role (
    id                  VARCHAR(64) PRIMARY KEY,
    name                VARCHAR(128) NOT NULL,
    code                VARCHAR(64) NOT NULL UNIQUE,
    description         TEXT,
    menu_perms          JSONB NOT NULL,
    button_perms        JSONB NOT NULL,
    entity_perms        JSONB NOT NULL,
    row_filter_rule     TEXT
);

CREATE TABLE sys_user (
    id                  VARCHAR(64) PRIMARY KEY,
    username            VARCHAR(64) NOT NULL UNIQUE,
    password_hash       VARCHAR(256) NOT NULL,
    display_name        VARCHAR(128) NOT NULL,
    email               VARCHAR(128),
    org_key             VARCHAR(64),
    role_ids            JSONB NOT NULL,
    status              VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    last_login          VARCHAR(32)
);

CREATE TABLE sys_audit_log (
    id                  BIGSERIAL PRIMARY KEY,
    username            VARCHAR(64) NOT NULL,
    action              VARCHAR(64) NOT NULL,
    resource            VARCHAR(128) NOT NULL,
    detail              TEXT,
    ip                  VARCHAR(64),
    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
