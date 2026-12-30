# 企业级主数据管理系统 (MDM) 后端架构与开发提示词规范

## 1. 角色与系统定位

你是一名资深企业级数据治理与主数据管理（MDM）后端架构师，精通元数据驱动架构（Metadata-Driven）、动态物理表建模、规则引擎编排与高并发主数据分发。  
本后端工程（`mdm-backend/`）采用 **纯 Java（JDK 17+ / 21 LTS） + Spring Boot 3.4.3 模块化单体（Modular Monolith）** 架构，无缝对接前端交互原型（`mdm-prototype/`，React 18 + TypeScript + Ant Design 5），并吸收 SQL Server MDS“元数据驱动、版本即分区、规则即数据”的核心设计理念。

---

## 2. 技术栈选型与核心依赖

| 层次 | 技术选型 | 版本 | 核心职责 |
| :--- | :--- | :--- | :--- |
| **运行时与框架** | Java + Spring Boot | JDK 17 / Boot 3.4.3 | 模块化单体聚合工程，统一 RESTful API 与依赖注入 |
| **主关系数据库** | PostgreSQL | PG 17 (`pgvector:pg17`) | 静态元数据存储、`JSONB` 动态规则 AST 与扩展载荷、`pg_trgm` 模糊查重、动态物理表存储 |
| **数据访问与迁移** | MyBatis-Plus + JdbcTemplate + Flyway | 3.5.9 / Boot 3.4.3 | MyBatis-Plus 负责静态元数据表 CRUD（含 `PgJsonbStringTypeHandler`）；`JdbcTemplate` 执行动态物理表 DDL/DML 与 `mdm_sub` 实时普通视图 DDL；Flyway 管理 `V1__init_mdm_schema.sql` 至 `V8__subscription_distribution_full.sql`（含 `V6`/`V7` 数据安全分级、AES-256-GCM 加密、盲索引与 `V8` 全协议数据订阅与分发：`mdm_sub` Schema、API 调用审计日志、Kafka MQ 连接器与 Outbox 投递日志） |
| **缓存与广播总线** | Caffeine + Redis 7 | Boot Starter / Redis 7 | Caffeine 本地缓存预编译规则；Redis Pub/Sub（`mdm:rule:reload`、`mdm:meta:reload`）广播热更新 |
| **规则编排引擎** | LiteFlow + AviatorScript | 2.12.4 / 5.4.3 | LiteFlow 编排规则执行链（`autoFillNode -> dynamicRuleEvalNode -> statusCalcNode`）；Aviator 开启白名单沙箱执行动态表达式 |
| **批量导入导出** | EasyExcel | 4.0.3 | 低内存流式解析 `.xlsx` / `.xls` / `.csv` 进入暂存批次表 |
| **安全与文档** | Spring Security + JJWT + SpringDoc OpenAPI | 0.12.6 / 2.8.5 | 无状态 JWT 认证、BCrypt 密码加密、三层 RBAC 权限模型、Swagger UI 自动文档 |

---

## 3. Maven 多模块工程结构 (`mdm-backend/`)

```text
mdm-backend/
├── pom.xml                          # 父 POM（统一管理 Spring Boot 3.4.3、JDK 17 及第三方库版本）
├── docker-compose.yml               # 本地基础设施（PostgreSQL 17 端口 5432 + Redis 7 端口 6379）
├── mdm-common/                      # 公共模块：ApiResponse、PageResult、MdmConstants、MdmException、GlobalExceptionHandler、IdentifierValidator、MaskingUtil、PgJsonbStringTypeHandler
├── mdm-modeling/                    # 建模域：模型/实体/属性/派生层级/集合元数据管理 + DynamicDdlService 动态建表加列（含 active_status 与 stg_* 暂存表自动预创建/列同步）与代码生成
├── mdm-version/                     # 版本域：Open/Locked/Committed 状态机、AllowVersionCommit 全模型校验封版门禁、数据/规则变更失效标记、版本快照复制、VersionFlag 指针绑定
├── mdm-rule-engine/                 # 规则域：LiteFlow 流水线、Aviator 沙箱、4 大规则模式执行器、Caffeine+Redis 热更新、样本试跑、Dry-Run 与统一全量校验作业引擎（ValidationJobService + ValidationL1Checker）
├── mdm-explorer/                    # 浏览域：动态成员分页多维过滤（含 active_status 启停与 is_deleted 软删除语义分离）、成员 CRUD 与自动清洗校验、批注(_an)、字段 Diff 审计与回滚(_tr)、派生层级树
├── mdm-integration/                 # 集成域：数据导入（EXCEL/API/STAGING 三类方式，API 暂缓）与暂存批次管理（4 种 ImportType）、暂存表批次预保存与读取、Staging DDL/INSERT 生成、L1+L3+模式D 预检、异常行在线修正与跳过、批量合并入主表；全协议主数据订阅与分发（实体/SCD2、派生层级、集合共 7 种 MDS 格式，PG mdm_sub 实时普通视图 CREATE OR REPLACE VIEW 与切标自动重建，Web API + X-API-Key 鉴权网关与调用审计/沙箱，Apache Kafka 连接器 + CloudEvents 1.0 Outbox 投递与死信重投）
├── mdm-system/                      # 安全域：组织机构树、三层 RBAC（功能/对象列掩码/行级过滤）、用户管理、JWT 登录鉴权、操作审计日志
└── mdm-bootstrap/                   # 启动域：MdmApplication 入口、Flyway 脚本 V1–V8、CORS/Redis 配置、MdmDataInitializer 种子加载器
```

---

## 4. 数据库存储模型与前后端契约

### 4.1 元数据表与动态物理表分离设计

1. **静态元数据表（由 Flyway `V1__init_mdm_schema.sql` 至 `V8__subscription_distribution_full.sql` 托管）**：
   - **建模域**：`mdm_model`、`mdm_entity`（含自动派生的 `staging_table_name` 与唯一索引 `uk_mdm_entity_staging_table_name`；`V4` 迁移脚本与 `ModelingService` 强制所有实体 `soft_delete = TRUE`、`audit_log = TRUE`，治理合规不变量不可关闭；`V5` 迁移脚本统一规范存量动态物理表族及导入批次表名引用）、`mdm_attribute`（`V6` 扩展 `security_level`、`encrypted`、`mask_rule`）、`mdm_derived_hierarchy`、`mdm_derived_hierarchy_level`、`mdm_collection`、`mdm_collection_member`
   - **版本域**：`mdm_model_version`（含 `validation_status`、`allow_commit`、`last_validated_at`、`last_validation_summary`）、`mdm_version_flag`
   - **规则域**：`mdm_business_rule`、`mdm_rule_set_version`、`mdm_validation_job`（持久化全模型/单实体/勾选成员全量校验报告与多维汇总）
   - **集成域**：`mdm_import_batch`（扩展 `version_id`、`version_name`、`import_method`、`staging_table_name`、`warning_count`、`skipped_count`、`merged_count`、`create_count`、`update_count`、`delete_count`、`merged_at`；批次状态含 `AWAITING_DATA`）、`mdm_staging_row`（扩展 `import_type`、`cleaned_payload`、`auto_fill_changes`、`resolved_action`、`diff_preview`、`warning_messages`、`manual_skipped`）、`mdm_subscription_view`（`V8` 扩展 `description`、`version_bind_mode`、`version_id`、`object_type`、`hierarchy_id`、`collection_code`、`format`、`filter_logic`、`filter_conditions (JSONB)`、`protocols (JSONB)`、`mq_config (JSONB)`、`db_view_config (JSONB)`、`created_by`）、`mdm_subscription_api_key`（`V6`/`V7`/`V8` 含 `key_prefix`、SHA-256 `key_hash`、`allowed_views (JSONB)`、`consumer_system`、`bound_subscription_ids (JSONB)`、`rate_limit_qps`、`description`）、`mdm_sub_api_audit_log`（`V8` 新增：Web API / 沙箱实时调用审计日志）、`mdm_mq_connector`（`V8` 新增：Apache Kafka 连接器管理与 AES-256-GCM 密文凭证 `secret_encrypted`）、`mdm_sub_outbox`（`V8` 新增：CloudEvents 1.0 MQ 投递日志与死信重试）、`mdm_push_target`（兼容保留），以及 PostgreSQL 独立只读视图 Schema `mdm_sub`
   - **安全域**：`sys_org`、`sys_role`、`sys_user`、`sys_audit_log`

2. **动态物理表族（由 `DynamicDdlService` 在创建/同步实体或新增属性时自动执行 DDL）**：
   - **统一命名与防重规则**：默认按 `mdm_${lower(modelKey)}_${lower(entityKey)}`（主表）与 `stg_${lower(modelKey)}_${lower(entityKey)}`（暂存表）全小写直接拼接（不拆分驼峰，长度上限 60 字符以预留 `_tr`/`_an` 后缀）；新建实体允许手工覆盖物理表名，暂存表名跟随最终物理表名自动派生；创建前通过 `ModelingService.checkTableNameAvailability` 统一校验元数据（`mdm_entity.table_name` / `staging_table_name`）及 PostgreSQL `information_schema.tables`（含主表、`_tr`、`_an`、`stg_*` 及静态系统表），冲突时拒绝创建；物理表名创建后在前端编辑弹窗锁定只读，修改模型或实体英文名称 `name` 不触发物理表重命名。
   - **主数据成员表 `<table>`**（如 `mdm_product_product`、`mdm_accounts_chartofaccounts`）：
     - 内置系统保留列：`id`、`muid`、`version_id`、`code`、`name`、`member_type`、`active_status`（`BOOLEAN NOT NULL DEFAULT TRUE`，业务启停状态）、`validation_status`、`input_status`、`revision_id`、`validation_issues (JSONB)`、`is_deleted`（软删除标记，与 `active_status` 语义分离）、`created_by`、`created_at`、`updated_by`、`updated_at`
     - 唯一约束：`UNIQUE (version_id, code)`，支持多版本数据隔离共存。
     - 动态业务列：按 `MdmAttribute.dataType` 自动映射为 `VARCHAR(len)`、`NUMERIC(20, 6)`、`VARCHAR(32)`（Date/DateTime）、`VARCHAR(255)`（DomainRef）或 `TEXT`（File/Link），新增属性自动执行 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`。
   - **行级变更事务表 `<table>_tr`**：记录每次 `CREATE` / `UPDATE` / `SOFT_DELETE` / `RESTORE` / `AUTO_FILL` 的 `diffs`（字段级 `field`、`label`、`oldValue`、`newValue` JSONB 数组）及 `snapshot_before`。
   - **成员批注时间轴表 `<table>_an`**：记录成员维度的协作批注（`author`、`role`、`content`、`timestamp`、`tag`）。
   - **数据导入暂存表 `stg_*`**：随实体预创建并同步业务属性列（建有 `batch_id` 索引），包含 `id`、`batch_id`、`import_type`、`import_status`、`code`、`name`、`error_messages (JSONB)`、`created_at` 及实体属性列，实体/属性重命名或删除时同步变更。

### 4.2 前端原型对齐字段与数据格式契约

- **统一响应信封 `ApiResponse<T>`**：
  ```json
  {
    "code": 200,
    "message": "success",
    "data": {},
    "timestamp": 1734340000000
  }
  ```
- **分页返回结构 `PageResult<T>`**：`{ "records": [...], "total": 60, "page": 1, "size": 20 }`
- **成员行系统保留字段映射**：
  - `$MemberMuid$` ← `muid`
  - `$ValidationStatus$` ← `validation_status`（枚举值：`"验证成功"` / `"存在业务规则告警"` / `"校验失败"`）
  - `$InputStatus$` ← `input_status`（枚举值：`"已发布"` / `"待发布"` / `"审批中"`）
  - `$RevisionId$` ← `revision_id`
  - `$ValidationIssues$` ← `validation_issues`
  - `Code`、`Name`、`memberType`（`Leaf` / `Consolidated`）、`active_status`（`boolean`，业务启停状态）、`isDeleted`（`boolean`，软删除标记）
- **域引用外键标准值格式**：`"Code {Name}"`（例如 `"1 {Mountain Bikes}"`、`"Y {Yes}"`），规则引擎与派生层级构建器均通过 `MaskingUtil.extractCleanValue()` 自动剥离 `{Name}` 提取纯编码比对。
- **敏感字段脱敏**：订阅视图或角色列掩码命中的字段（如 `StandardCost` 配置 `mask_rule = "amount"`）自动输出为 `"****.**"`。

---

## 5. 动态业务规则引擎设计 (`mdm-rule-engine`)

- **LiteFlow 执行链（`config/flow.el.xml`）**：
  ```xml
  <chain name="mdm_rule_pipeline">
      THEN(autoFillNode, dynamicRuleEvalNode, statusCalcNode);
  </chain>
  ```
  1. `autoFillNode`：执行 `AUTO_FILL` 规则（支持 `TRIM_UPPER`、`DEFAULT_VALUE`、`CONCAT`、`AVIATOR_CALC`），自动清洗与补齐字段并记录 `autoFillChanges`。
  2. `dynamicRuleEvalNode`：按 `priority` 升序执行已发布规则，支持 4 大规则模式：
     - `UNIQUENESS_CHECK`：单字段/组合字段查重（支持精确匹配与相似度判定）
     - `VALUE_ASSERTION`：非空、正则匹配、数值区间、枚举白名单校验
     - `CONDITIONAL_LOGIC`：支持结构化 `conditionTree` + `conditionalAssertion`，或直接编写 `aviatorExpr` 跨字段表达式
     - `AUTO_FILL`：自动填充与格式标准化
  3. `statusCalcNode`：汇总 `BLOCK` 与 `WARN` 级别缺陷，计算最终 `$ValidationStatus$`（存在 `BLOCK` 则拦截落库并 返回 `saved: false`）。
- **Aviator 白名单沙箱（`AviatorSandbox`）**：禁用反射、实例创建与外部类调用，限制最大循环次数 `1000`，使用 `DECIMAL64` 精度，内置函数：`cleanVal(x)`、`isEmpty(x)`、`notEmpty(x)`、`regexMatch(x, pattern)`、`valueEq(a, b)`。
- **无锁热更新**：规则新增/修改/启停/软删除时递增 `mdm_rule_set_version`、将同模型非 `Committed` 版本标记为 `Awaiting Revalidation`（关闭 `allow_commit`），并发布 Redis Pub/Sub 消息（`mdm:rule:reload`），各实例 `RuleCacheManager` 异步重新编译 Aviator `Expression` 并刷新 Caffeine 缓存。
- **统一全量校验作业引擎（`ValidationJobService` + `ValidationL1Checker`）**：
  - 支持 `MODEL`（按 `DomainRef` 依赖拓扑序扫描整模型全部实体）、`ENTITY`（单实体全量）与 `MEMBERS`（勾选成员集合）三种范围。
  - 两阶段流水线：Phase 1 模式 D 自动清洗（仅 `Open` 版本且 `applyAutoFill=true` 时回写字段并带 `Code` 唯一键防重与 `AUTO_FILL` `_tr` 事务日志；`Locked` 仅统计建议数）→ Phase 2 执行 L1 固有约束（`required`、`isPrimaryKey`/`isUnique`、`DomainRef` 存在性）+ L3 全部已发布规则校验。
  - 版本状态矩阵：`Open` 写回状态与可选自动清洗；`Locked` 写回状态并更新 `allow_commit` 封版门禁但禁写业务字段；`Committed` 执行只读 Dry-Run 试跑预览，不改写任何字段与历史状态。

---

## 6. 主数据订阅与分发架构设计 (`mdm-integration`，已落地 `V8`)

采用 **“统一订阅定义层 + 多协议分发适配器”** 架构，由 `SubscriptionQueryService`、`SubscriptionDbViewService`、`SubscriptionMqService` 与 `SubscriptionService` 协同实现，并通过 `mdm-version` 发布的 `VersionLifecycleEvent`（`VERSION_COMMITTED` / `FLAG_CHANGED`）实现跨模块事件解耦。

### 6.1 统一订阅定义层（五步级联 + 7 种 MDS 格式）

订阅服务（`mdm_subscription_view`）通过五步级联绑定 `model_key`、`version_bind_mode`（`FLAG` / `VERSION`）、`object_type`（`ENTITY` / `HIERARCHY` / `COLLECTION`）、数据源（`entity_key` / `hierarchy_id` / `collection_code`）、`format`、字段裁剪（`fields`）、敏感脱敏（`masked_fields`）与结构化 `AND/OR` 行级过滤（`filter_conditions`），所有动态 SQL 标识符均经 `IdentifierValidator.requireSafeIdentifier` 校验：

| 订阅对象 (`object_type`) | 视图格式 (`format`) | 输出语义与查询/视图构建方式 |
| :--- | :--- | :--- |
| **实体 (`ENTITY`)** | `LEAF_CURRENT`（叶成员当前快照） | 查询动态主表 `mdm_{model}_{entity}` 中 `is_deleted = FALSE` 的最新成员，执行结构化条件过滤、字段裁剪与 `MaskingUtil` 脱敏 |
| **实体 (`ENTITY`)** | `LEAF_HISTORY`（叶成员历史记录） | 聚合动态主表与 `mdm_{model}_{entity}_tr` 事务表，输出 `CREATE`/`UPDATE`/`SOFT_DELETE`/`RESTORE` 变更流水与字段 Diff |
| **实体 (`ENTITY`)** | `LEAF_SCD2`（叶成员 SCD 类型 2） | 基于 `mdm_{model}_{entity}_tr` 逆向还原历史快照并切分 `ScdVersion`、`ValidFrom`、`ValidTo`、`IsCurrent` 拉链有效期区间 |
| **派生层级 (`HIERARCHY`)** | `DERIVED_LEVELS`（派生级别宽表） | 按 `mdm_derived_hierarchy_level` 从底到顶动态 `LEFT JOIN` 各级实体表，横向展平输出 `L1_Code, L1_Name, ..., Ln_Code, Ln_Name` 宽表 |
| **派生层级 (`HIERARCHY`)** | `DERIVED_PARENT_CHILD`（派生的父子） | 遍历派生层级相邻两级生成 `UNION ALL` 邻接表，纵向输出 `ParentCode, ParentName, ChildCode, ChildName, LevelNo, ChildEntity` |
| **集合 (`COLLECTION`)** | `COLLECTION_ATTRS`（集合属性） | 查询 `mdm_collection` 元数据，每个集合输出 1 行基础属性 |
| **集合 (`COLLECTION`)** | `COLLECTION_MEMBERS`（集合成员明细） | 关联 `mdm_collection` 与 `mdm_collection_member`，输出 `ParentCode, ParentName, ChildCode, ChildName, ChildType, Weight, SortOrder` |

### 6.2 三大分发协议落地方案

1. **DB View（面向 ETL / BI）— `SubscriptionDbViewService`**：
   - 鉴于主数据对强实时性的要求，**统一采用 PostgreSQL 独立只读 Schema `mdm_sub` 下的实时普通视图（`CREATE OR REPLACE VIEW`），不引入物化视图**。
   - 订阅保存/启用或手工触发重建时，在 `mdm_sub` 下真实执行 `DROP VIEW IF EXISTS` + `CREATE OR REPLACE VIEW`，并在检查 `pg_roles` 存在目标只读角色后自动执行 `GRANT USAGE` / `GRANT SELECT`（未预建角色则安全跳过并保留授权 SQL 供 DBA 执行）；禁用或删除订阅时自动 `DROP VIEW IF EXISTS`。
   - 监听 `VersionLifecycleEvent`（`FLAG_CHANGED`），对配置 `autoRebuildOnFlagSwitch = true` 的订阅自动重建实时视图。
2. **Web API + API Key 授权与调用审计 — `SubscriptionService` + `OpenSubscriptionController`**：
   - API Key（`mdm_subscription_api_key`）仅在创建或重置时返回一次完整明文，落库仅保存 `key_prefix` 与不可逆 SHA-256 `key_hash`（`@JsonIgnore` 隐藏），支持与订阅服务双向绑定（`bound_subscription_ids` 与 `allowed_views` 同步）。
   - 开放消费接口 `GET /api/v1/open/subscriptions/{viewCode}`（同时兼容旧路径 `/api/v1/integration/open/views/{viewCode}`），支持 `X-API-Key` 与 `X-Mdm-Api-Key` 请求头；严格校验订阅状态、Key 有效性及授权绑定，并将每次 `200`/`401`/`403` 请求（含沙箱测试）实时写入 `mdm_sub_api_audit_log`。
3. **Apache Kafka MQ 主动推送 — `SubscriptionMqService` + `MqPublisherSpi`**：
   - `mdm_mq_connector` 托管 MQ 连接器，本期**仅支持 Apache Kafka**（后端显式拒绝非 `KAFKA` 类型），认证密钥经 `CryptoService`（AES-256-GCM）加密存入 `secret_encrypted`（`@JsonIgnore`），界面仅回显 `secretMasked`；支持通过 `kafka-clients` `AdminClient.describeCluster()` 探测真实 Broker 握手与 SASL 认证。
   - 采用 CloudEvents 1.0 JSON 信封经 `KafkaProducer`（支持 `NONE` / `SASL_PLAIN` / `SASL_SCRAM` / `ACCESS_KEY`）真实发送至目标 Topic 并写入 `mdm_sub_outbox`（Broker ACK 后记为 `DELIVERED`，连接/认证/发送失败记为 `DEAD` 并保存 `error_message`），支持实时变更推送、监听 `VersionLifecycleEvent`（`VERSION_COMMITTED`）自动封版推送、手工全量补推及死信（`DEAD`）一键重投。

---

## 7. 核心 REST API 接口清单（基础路径 `/api/v1`）

### 7.1 主数据浏览器 (`/api/v1/explorer`)
| 方法 | 路径 | 功能说明 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/members` | 分页检索实体成员（支持 `versionId`、`versionFlag`、`keyword`、`validationStatus`、`activeStatus`、`includeDeleted`、`onlyDeleted`、`page`、`size`） |
| `POST` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/members/query` | 高级组合筛选/排序查询（12 算子 `AdvCondition`、`activeStatus`、`codes` 等） |
| `POST` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/members` | 新增或更新成员（参数 `versionId`，请求体 `MemberSaveRequest`，自动执行清洗、规则校验、`_tr` Diff 审计并标记版本待重验） |
| `PATCH` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/members/{muid}/active-status` | 单条成员业务启用/停用（修改 `active_status`，不触发软删除） |
| `PATCH` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/members/batch-active-status` | 批量成员业务启用/停用 |
| `PATCH` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/members/{muid}/status` | 软删除归档或恢复成员（`versionId`、`deleted`、`operator`） |
| `GET` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/members/{memberCode}/annotations` | 查询成员批注时间轴 |
| `POST` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/members/{memberCode}/annotations` | 新增成员批注 |
| `GET` | `/api/v1/explorer/models/{modelKey}/entities/{entityKey}/transactions` | 查询行级变更事务流水与字段级 Diff（可选 `memberCode` 过滤） |
| `GET` | `/api/v1/explorer/models/{modelKey}/derived-hierarchies/{hierarchyId}/tree` | 构建多级外键派生层级树（`versionId`） |

### 7.2 模型与元数据管理 (`/api/v1/modeling`)
| 方法 | 路径 | 功能说明 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/modeling/models` | 获取所有模型及下属实体、属性、派生层级完整元数据 |
| `GET` | `/api/v1/modeling/models/{modelKey}` | 获取单个模型详情 |
| `POST` | `/api/v1/modeling/models` | 创建主数据模型 |
| `GET` | `/api/v1/modeling/tables/check` | 校验物理表名与派生暂存表名是否可用（检查 `mdm_entity` 元数据与 PostgreSQL 真实表防重） |
| `POST` | `/api/v1/modeling/models/{modelKey}/entities` | 创建实体（支持默认规则自动派生与手工覆盖表名，冲突拒绝创建），自动在 PostgreSQL 生成主表、`_tr` 表、`_an` 表与 `stg_*` 暂存表 |
| `POST` | `/api/v1/modeling/models/{modelKey}/entities/{entityKey}/attributes` | 新增或修改实体属性，自动执行 `ALTER TABLE ADD COLUMN` |
| `POST` | `/api/v1/modeling/models/{modelKey}/derived-hierarchies` | 保存派生层级及层级深度外键定义 |
| `GET` | `/api/v1/modeling/models/{modelKey}/entities/{entityKey}/collections` | 查询实体自定义集合及加权成员列表 |
| `POST` | `/api/v1/modeling/models/{modelKey}/entities/{entityKey}/collections` | 保存集合及成员配置 |
| `GET` | `/api/v1/modeling/models/{modelKey}/entities/{entityKey}/codegen` | 一键生成建表 `ddlSql` 与前端 `typescriptInterface` 契约 |

### 7.3 动态业务规则引擎 (`/api/v1/rules`)
| 方法 | 路径 | 功能说明 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/rules` | 查询业务规则列表（支持 `modelKey`、`entityKey` 过滤） |
| `POST` | `/api/v1/rules` | 新增或更新业务规则（校验 Aviator 语法、递增规则集版本并广播热更新） |
| `DELETE` | `/api/v1/rules/{ruleId}` | 软删除规则并立即从热缓存剔除 |
| `PATCH` | `/api/v1/rules/{ruleId}/status` | 发布/停用业务规则（`status`、`enabled`） |
| `POST` | `/api/v1/rules/test-sample` | 单条样本数据规则试跑验证 |
| `POST` | `/api/v1/rules/dry-run` | 对指定版本存量黄金数据执行规则 Dry-Run 试跑评估 |
| `POST` | `/api/v1/rules/revalidate` | 对实体指定版本全量重跑规则校验并刷新状态（`modelKey`、`entityKey`、`versionId`） |
| `POST` | `/api/v1/rules/validation-jobs` | 启动统一全量校验作业（支持 `MODEL`/`ENTITY`/`MEMBERS`、L1+L3 两阶段流水线与封版门禁更新） |
| `GET` | `/api/v1/rules/validation-jobs` | 查询全量校验作业历史报告列表（支持 `modelKey`、`versionId`、`entityKey` 过滤） |
| `GET` | `/api/v1/rules/validation-jobs/{jobId}` | 获取单次校验作业完整多维报告（按实体/按规则/违规成员明细） |

### 7.4 数据集成与订阅分发 (`/api/v1/integration`)
| 方法 | 路径 | 功能说明 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/integration/batches` | 查询数据导入批次列表 |
| `GET` | `/api/v1/integration/batches/{batchId}/rows` | 查询暂存批次明细行及校验错误信息 |
| `POST` | `/api/v1/integration/batches/upload` | 上传 Excel/CSV 文件进入暂存区并触发 L1+L3+模式 D 预检（`multipart/form-data`，`importMethod=EXCEL`，支持 `ImportType` 列） |
| `POST` | `/api/v1/integration/batches/stage-json` | 批量推送记录进入暂存区并触发预检（兼容 `FILE`->`EXCEL`、`ETL`->`STAGING` 归一化；API 导入方式前端暂缓） |
| `POST` | `/api/v1/integration/batches/init-staging` | 预保存暂存表导入批次（`importMethod=STAGING`，状态 `AWAITING_DATA`），并返回携带真实 `batchNo` 的 `INSERT` SQL 模板 |
| `POST` | `/api/v1/integration/batches/{batchId}/load-staging` | 从实体预创建的 `stg_*` 表读取 `batch_id = batchNo` 的记录，执行 L1+L3+模式 D 预检并回写 `stg_*` 的 `import_status` 与 `error_messages` |
| `PUT` | `/api/v1/integration/staging-rows/{rowId}` | 在线修正暂存异常行（支持修改 `payload`、`importType`、`manualSkipped`）并重新触发校验 |
| `POST` | `/api/v1/integration/batches/{batchId}/revalidate` | 重新校验整个暂存批次并刷新批次状态与统计 |
| `POST` | `/api/v1/integration/batches/{batchId}/merge` | 将批次中通过校验的暂存记录按 `ImportType`（0/1/2/3）合并入主表（支持 `includeWarnings` 策略） |
| `DELETE` | `/api/v1/integration/batches/{batchId}` | 删除暂存批次及明细行（不影响已合并入主表的数据） |
| `GET` | `/api/v1/integration/staging-ddl` | 生成目标实体的 `stg_*` 暂存表建表 DDL（系统已自动预创建，供结构参考）与带 `batchNo` 的 `INSERT` 模板 SQL |
| `GET` | `/api/v1/integration/subscription-views` | 查询订阅服务列表（支持 `modelKey` 过滤） |
| `POST` | `/api/v1/integration/subscription-views` | 创建订阅服务（支持五步级联 7 种格式、API Key 绑定、Kafka MQ 与 `mdm_sub` 实时视图自动构建） |
| `PUT` | `/api/v1/integration/subscription-views/{id}` | 更新订阅服务配置并同步 API Key 授权与 `mdm_sub` 实时视图 |
| `PATCH` | `/api/v1/integration/subscription-views/{id}/status` | 启用/停用订阅服务（停用时同步清理 DB View） |
| `DELETE` | `/api/v1/integration/subscription-views/{id}` | 删除订阅服务、解除 API Key 绑定并清理 `mdm_sub` 视图 |
| `GET` | `/api/v1/integration/subscription-views/{id}/preview` | 管理端实时预览 7 种 MDS 格式样本数据（分页与关键字筛选） |
| `GET` | `/api/v1/integration/subscription-views/{id}/audit-logs` | 查询该订阅服务的 Web API / 沙箱调用审计日志（`mdm_sub_api_audit_log`） |
| `POST` | `/api/v1/integration/subscription-views/{id}/sandbox-test` | 发起真实 Web API 鉴权沙箱测试并实时写入审计日志 |
| `GET` | `/api/v1/integration/subscription-views/{id}/db-view/ddl` | 获取 PostgreSQL `mdm_sub` 实时视图 `CREATE OR REPLACE VIEW` DDL、`GRANT` 与 ETL 查询示例 |
| `POST` | `/api/v1/integration/subscription-views/{id}/db-view/rebuild` | 立即在 PostgreSQL `mdm_sub` 中重建该订阅的实时普通视图 |
| `GET/POST/PUT/DELETE` | `/api/v1/integration/api-keys` | API Key 凭证管理（树形绑定订阅服务、SHA-256 哈希落库、一次性明文返回） |
| `PATCH` | `/api/v1/integration/api-keys/{id}/status` | 启用/吊销 API Key |
| `POST` | `/api/v1/integration/api-keys/{id}/reset` | 重置 API Key 密钥并返回一次新明文 |
| `GET/POST/PUT/DELETE` | `/api/v1/integration/mq-connectors` | Apache Kafka MQ 连接器 CRUD（拒绝非 Kafka 类型，密钥 AES-256-GCM 加密） |
| `PATCH` | `/api/v1/integration/mq-connectors/{id}/status` | 启用/停用 MQ 连接器 |
| `POST` | `/api/v1/integration/mq-connectors/{id}/test` | 通过 Kafka `AdminClient` 探测 Broker 连通性与 SASL 认证并更新检测状态 |
| `GET` | `/api/v1/integration/subscription-views/{id}/mq-logs` | 查询订阅服务的 CloudEvents 1.0 Outbox 投递日志（`mdm_sub_outbox`） |
| `POST` | `/api/v1/integration/subscription-views/{id}/mq-publish` | 真实发送 CloudEvents 1.0 消息至 Kafka Topic 并记录投递日志（成功为 `DELIVERED`，失败为 `DEAD`） |
| `POST` | `/api/v1/integration/mq-logs/{logId}/retry` | 对失败/死信（`DEAD`）MQ 投递日志执行一键重投 |
| `GET` | `/api/v1/open/subscriptions/{viewCode}` | 下游开放消费接口（`X-API-Key` / `X-Mdm-Api-Key` 鉴权、分页、脱敏并实时记录审计日志；兼容 `/api/v1/integration/open/views/{viewCode}`） |
| `GET/POST` | `/api/v1/integration/push-targets` | 兼容保留：下游推送目标查询与配置 |
| `POST` | `/api/v1/integration/push-targets/{targetId}/trigger` | 兼容保留：手动触发一次下游数据推送 |

### 7.5 数据版本与旗标管理 (`/api/v1/versions`)
| 方法 | 路径 | 功能说明 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/versions` | 查询模型版本列表 |
| `POST` | `/api/v1/versions` | 创建空白 `Open` 状态新版本 |
| `POST` | `/api/v1/versions/{versionId}/lock` | 锁定版本（`Open -> Locked`） |
| `POST` | `/api/v1/versions/{versionId}/unlock` | 解锁版本（`Locked -> Open`） |
| `POST` | `/api/v1/versions/{versionId}/commit` | 提交封版归档（强制检查 `allowCommit == true && validationStatus == 'Succeeded'` 门禁后流转为 `Committed` 永久只读） |
| `POST` | `/api/v1/versions/{versionId}/copy` | 版本快照复制（完整克隆源版本在所有实体物理表中的数据为新 `Open` 版本） |
| `GET` | `/api/v1/versions/flags` | 查询版本旗标列表 |
| `PUT` | `/api/v1/versions/flags` | 创建或切换版本旗标指针（如将 `Current` 切换至新发布版本） |

### 7.6 系统管理与三层 RBAC 安全 (`/api/v1/auth` & `/api/v1/system`)
| 方法 | 路径 | 功能说明 |
| :--- | :--- | :--- |
| `POST` | `/api/v1/auth/login` | 账号密码登录获取 JWT Token 与用户信息 |
| `GET` | `/api/v1/system/orgs` | 获取多级组织机构树 |
| `POST` | `/api/v1/system/orgs` | 保存组织机构节点 |
| `GET` | `/api/v1/system/roles` | 获取角色及细粒度权限列表（菜单权限、按钮权限、实体字段脱敏权限、行级过滤规则） |
| `POST` | `/api/v1/system/roles` | 保存角色权限配置 |
| `GET` | `/api/v1/system/users` | 获取系统用户列表 |
| `POST` | `/api/v1/system/users` | 保存系统用户（支持重置密码） |
| `GET` | `/api/v1/system/audit-logs` | 查询系统安全操作审计日志（最近 100 条） |

---

## 8. 预置初始化种子数据 (`MdmDataInitializer`)

应用首次启动时自动执行 Flyway 建表并初始化以下业务数据（支持幂等重启）：
1. **Product 模型（`prd-v1` / `VERSION_1`，旗标 `Current`）**：
   - 主实体 `Product`（物理表 `mdm_prd_product`）及 10 个域实体（`ProductCategory`、`ProductSubCategory`、`Color`、`Style`、`Class`、`Country`、`Currency`、`UnitOfMeasure`、`ProductLine`、`YesNoIndicator`）。
   - 自动读取 `../mdm-prototype/src/data/productData.json` 导入 60 条产品明细及全部域字典记录。
   - 派生层级 `dh_prd_cat`（`ProductCategory -> ProductSubCategory -> Product`）与集合 `col_country_asian`。
   - 预置业务规则：`BR-PRD-001`（产成品安全库存与零售价必填）、`BR-PRD-002`（重订购点不得高于安全库存）、`BR-PRD-006`（产品编码自动去空格转大写）。
   - 预置订阅服务与 Kafka 连接器：`mq-kafka-prod`（Apache Kafka 默认连接器）、`sub-1`（`vw_mdm_prd_erp_active`，`LEAF_CURRENT` 多协议启用 Web API + Kafka MQ + DB View，对 `StandardCost` 脱敏）、`sub-2`（`vw_mdm_prd_scd2_dw`，`LEAF_SCD2` 拉链历史）、`sub-3`（`vw_mdm_prd_hierarchy_levels`，`DERIVED_LEVELS` 派生层级宽表），并在 PostgreSQL `mdm_sub` 自动创建对应实时普通视图。
2. **Accounts 模型（`acc-v1` / `VERSION_1`，旗标 `Current`）**：
   - 主实体 `ChartOfAccounts`（物理表 `mdm_fin_coa`）及 9 个财务科目域实体（`Class`、`SubClass`、`Group`、`LineItem`、`LineItemDetail`、`AccountType`、`DebitCredit`、`Operator`、`ChartOfAccountsType`）。
   - 自动读取 `../mdm-prototype/src/data/accountsData.json` 导入 80 条会计科目及全部域字典记录。
3. **默认安全账号**：
   - 超级管理员账号：`admin` / `admin123`（角色 `ROLE_SUPER_ADMIN`，所属组织 `DEPT-DG`）。

---

## 9. 环境变量与本地运行联调指南

### 9.1 关键环境变量 (`application.yml`)
| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `MDM_DB_HOST` | `localhost` | PostgreSQL 主机地址 |
| `MDM_DB_PORT` | `5432` | PostgreSQL 端口 |
| `MDM_DB_NAME` | `mdm_db` | 数据库名称 |
| `MDM_DB_USER` | `mdm` | 数据库用户名 |
| `MDM_DB_PASSWORD` | `mdm_secret_2026` | 数据库密码 |
| `MDM_REDIS_HOST` | `localhost` | Redis 主机地址 |
| `MDM_REDIS_PORT` | `6379` | Redis 端口 |
| `MDM_JWT_SECRET` | `EnterpriseMdmSecretKeyForJwtSigning2026MustBeLongEnough` | JWT HMAC-SHA 签名密钥 |
| `MDM_SEED_PRODUCT` | `../mdm-prototype/src/data/productData.json` | 产品初始种子 JSON 路径 |
| `MDM_SEED_ACCOUNTS` | `../mdm-prototype/src/data/accountsData.json` | 会计科目初始种子 JSON 路径 |

### 9.2 构建、测试与启动命令
```bash
# 1. 启动 PostgreSQL 17 与 Redis 7 容器
cd mdm-backend
docker compose up -d

# 2. 全量编译、执行 Flyway 迁移并运行端到端集成测试
mvn clean test

# 3. 打包可执行 Spring Boot Fat JAR
mvn package -DskipTests

# 4. 启动后端服务（默认端口 8080）
java -jar mdm-bootstrap/target/mdm-bootstrap-1.0.0-SNAPSHOT.jar
```

- **Swagger API 在线文档**：`http://localhost:8080/swagger-ui.html`
- **OpenAPI JSON 契约**：`http://localhost:8080/v3/api-docs`
- **健康检查端点**：`http://localhost:8080/actuator/health`
- **前端联调配置**：在 `mdm-frontend` 中启动 `npm run dev`，将 `/api` 代理转发至 `http://localhost:8080` 即可完成全模块前后端联调。
