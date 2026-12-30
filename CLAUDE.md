# CLAUDE.md

本文件为 Claude Code（claude.ai/code）在此仓库中工作时提供指引。

## 语言约定

本仓库默认使用中文进行回复、说明与文档编写；代码标识符、命令行指令、文件路径、API 路径、配置键及元数据字段名保持原文。

## 仓库布局与开发工作流

本仓库包含一个基于 SQL Server MDS 概念设计的主数据管理（MDM）平台（参考规范位于 `mssql-mds-docs/`，示例表格位于 `mdm示例数据/`）：

- `mdm-backend/` — Java 17 + Spring Boot 3.4.3 Maven 多模块单体后端，依赖 PostgreSQL 17 和 Redis 7。**后端文档同步**：每次修改 `mdm-backend/` 的架构、数据库表/迁移脚本、API 接口、业务规则引擎或核心功能后，必须自动同步更新仓库根目录的 `mdm.be.prompt.md`，无需再次提醒。
- `mdm-frontend/` — 对接 `mdm-backend/` 的生产前端（React 18 + TypeScript + Ant Design 5 + TailwindCSS + Vite）。
- `mdm-prototype/` — 独立的 Mock 数据 UI 原型。**保持 `mdm-prototype/` 与后端解耦**：新的 UI 功能或需求先在 `mdm-prototype/` 中做原型验证，再同步到 `mdm-frontend/`。**原型文档同步**：每次修改 `mdm-prototype/` 的页面结构、交互流程或功能后，必须自动同步更新仓库根目录的 `mdm.prototype.prompt.md`，无需再次提醒。

## 常用命令

### 基础设施（PostgreSQL 17 端口 `:5432`，Redis 7 端口 `:6379`）
```bash
cd mdm-backend
docker compose up -d
```

### 后端（`mdm-backend/`）
集成测试与种子数据加载需要 PostgreSQL 和 Redis 处于运行状态，且命令应在 `mdm-backend/` 目录下执行（`application.yml` 中的默认种子 JSON 路径相对于 `mdm-backend/` 解析为 `../mdm-prototype/src/data/*.json`）。

```bash
cd mdm-backend

# 运行全部测试（针对真实 Postgres/Redis 的 Spring Boot 集成测试）
mvn clean test

# 运行单个测试类或单个测试方法
mvn -pl mdm-bootstrap -am test -Dtest=MdmEndToEndIntegrationTest
mvn -pl mdm-bootstrap -am test -Dtest=MdmEndToEndIntegrationTest#testFullMdmLifecycle

# 打包可执行 JAR
mvn clean package -DskipTests

# 启动后端服务（端口 8080；Swagger UI 位于 /swagger-ui.html，健康检查位于 /actuator/health）
java -jar mdm-bootstrap/target/mdm-bootstrap-1.0.0-SNAPSHOT.jar
```

### 前端（`mdm-frontend/`）与原型（`mdm-prototype/`）
```bash
cd mdm-frontend   # 或 mdm-prototype
npm install
npm run dev       # Vite 开发服务器（端口 :5173；mdm-frontend 将 /api 与 /actuator 代理到 http://localhost:8080）
npx tsc --noEmit  # TypeScript 类型检查
npm run build     # 执行 tsc && vite build
```

## 架构说明

### 后端模块化单体（`mdm-backend/`）
共 8 个 Maven 模块，按层依赖：

- `mdm-common` — 公共 `ApiResponse<T>` / `PageResult<T>` 响应信封、`MdmException` + `GlobalExceptionHandler`、`MdmConstants`、SQL 标识符校验（`IdentifierValidator`）、脱敏工具类，以及 PostgreSQL JSONB 的 MyBatis/Jackson 处理器。
- `mdm-modeling`（`mdm-common`）— 模型、实体、属性、派生层级、集合的元数据 CRUD，数据字典导出与代码生成（`ddlSql`、`javaEntity`、`typescriptInterface`、`openApiYaml`）。创建或更新实体/属性时，`DynamicDdlService` 会通过 `JdbcTemplate` 执行 DDL。
- `mdm-version`（`mdm-common`、`mdm-modeling`）— 版本生命周期（`Open` / `Locked` / `Committed`）、版本快照复制与 `VersionFlag` 指针（如 `Current`）。
- `mdm-rule-engine`（`mdm-common`、`mdm-modeling`）— 由 LiteFlow 编排的动态规则执行流水线（`mdm-rule-engine/src/main/resources/config/flow.el.xml`：`mdm_rule_pipeline` = `autoFillNode` -> `dynamicRuleEvalNode` -> `statusCalcNode`）。通过 `RuleExecutor` SPI 支持四类规则模式（`Uniqueness`、`ValueAssertion`、`ConditionalLogic`、`AutoFill`），并包含 `AviatorSandbox` 表达式求值、`ConditionTreeEvaluator` 与 `CrossEntityFieldResolver`。编译后的规则缓存在 Caffeine（`RuleCacheManager`）中，并通过 Redis Pub/Sub（`mdm:rule:reload`）在多节点间热更新。
- `mdm-explorer`（`mdm-common`、`mdm-modeling`、`mdm-version`、`mdm-rule-engine`）— 成员分页/筛选/排序、带规则校验的保存、单条/批量软删除与恢复、CSV 导出、批注、事务 Diff 历史与回滚，以及派生层级树查询。
- `mdm-integration`（`mdm-common`、`mdm-modeling`、`mdm-version`、`mdm-explorer`、`mdm-rule-engine`、`easyexcel`）— Excel/CSV 暂存批次导入与合并、订阅视图与推送目标。
- `mdm-system` — 组织架构、RBAC 角色/用户、审计日志、JWT 工具类与 `SecurityConfig`（当前免鉴权放行 `/api/v1/**`、`/swagger-ui/**`、`/v3/api-docs/**`、`/actuator/**`）。
- `mdm-bootstrap` — Spring Boot 启动入口（`MdmApplication`）、Flyway 脚本（`V1__init_mdm_schema.sql`、`V2__governance_validation_and_staging.sql`）、Redis Pub/Sub 装配（`WebAndRedisConfig`）以及 `MdmDataInitializer`（启动时幂等初始化 `Product` 和 `Accounts` 模型、版本、规则及示例记录）。

REST 控制器挂载在 `/api/v1/{modeling,versions,rules,explorer,integration}` 以及 `/api/v1`（系统管理）下。

### 双层存储模型（静态元数据 + 动态物理表）
- **静态元数据表**（由 Flyway + MyBatis-Plus 管理）：`mdm_model`、`mdm_entity`（含自动派生的 `staging_table_name`）、`mdm_attribute`、`mdm_derived_hierarchy*`、`mdm_collection*`、`mdm_model_version`（含 `validation_status`、`allow_commit` 封版门禁）、`mdm_version_flag`、`mdm_business_rule`、`mdm_validation_job`、`mdm_import_batch`、`mdm_staging_row`、`mdm_subscription_view`、`mdm_push_target`、`sys_*`。
- **动态物理表族**（由 `DynamicDdlService` + `JdbcTemplate` 管理）：每个实体会自动创建主成员表（如 `mdm_prd_product` 或 `dyn_{model}_{entity}`）、事务审计表（`<table>_tr`，以 JSONB 存储字段 Diff 和回滚快照）以及批注表（`<table>_an`）。数据按 `version_id` 逻辑分区，并建立 `(version_id, code)` 唯一约束。

### API 与元数据契约（`mdm-backend` <-> `mdm-frontend`）
- **响应信封**：所有 JSON 接口返回 `ApiResponse<T>`（`{ code, message, data, timestamp }`）；`mdm-frontend/src/api/client.ts` 解包 `data`，并在 `code !== 200` 时抛错。
- **元数据字段命名**：`mdm-frontend/` 使用后端元数据字段名（`modelKey`、`entityKey`、`precisionVal`、`attrGroup`、`levelNo`、`triggerTiming`、`ruleVersion`、`isDeleted`），而 `mdm-prototype/` 保留早期原型字段名（`key`、`precision`、`group`、`trigger`）。从 `mdm-prototype/` 向 `mdm-frontend/` 同步功能时需转换字段名。
- **成员保留字段**（`MdmConstants.java`）：`$MemberMuid$`、`$ValidationStatus$`（`验证成功` / `存在业务规则告警` / `校验失败`）、`$ValidationIssues$`、`$AnnotationCount$`、`$InputStatus$`、`$RevisionId$`、`Code`、`Name`、`memberType`（`Leaf` / `Consolidated`）、`active_status`（业务启停状态）、`isDeleted`（软删除标记）。域外键值统一使用 `"Code {Name}"` 格式。
- **浏览器查询与保存细节**：
  - `AdvCondition.op` 要求 snake_case（`eq`、`neq`、`contains`、`not_contains`、`starts_with`、`ends_with`、`gt`、`gte`、`lt`、`lte`、`is_empty`、`not_empty`）。
  - 成员查询传入空的 `codes` 数组时会忽略 `IN` 过滤而不是返回零行；调用方必须在客户端对空的层级叶子集合做短路处理。
  - 触发 `BLOCK` 规则时，成员保存仍返回 HTTP 200，并在响应体中返回 `saved: false`（同时携带 `issues` 与 `autoFillChanges`）。

### 前端对接状态（`mdm-frontend/`）
- **已全量对接后端 API**（`src/api/{modelingApi,ruleApi,explorerApi,versionApi,integrationApi,systemApi}.ts`）：`App.tsx` 启动加载与右上角用户/角色切换器（通过 `X-Mdm-Role-Id` / `X-Mdm-Username` / `Authorization` 驱动后端 RBAC 动态脱敏）、`ExplorerModule.tsx`（网格、启停状态、派生层级树、集合、抽屉 CRUD/重验/批注/历史回滚、基于 `$MaskedFields$` 的脱敏徽标与小眼睛单次揭秘审计、抽屉防回写保护）、`ModelingModule.tsx`（含 S1 数据安全分级、AES-256-GCM 密文落库 + 盲索引开关与 8 类 `maskRule` 配置）、`components/rules/{RuleStudioPanel,RuleDesignerDrawer}.tsx`、`components/validation/ValidationRunnerDrawer.tsx`、`VersionModule.tsx`（含封版门禁与旗标切换）、`IntegrationModule.tsx`（双通道导入向导、暂存明细修正合并、订阅视图与下游推送），以及 `SystemModule.tsx`（组织树、RBAC 角色权限矩阵与 `unmask_view`/`unmask_all`、用户管理与视角切换、安全与脱敏审计日志实时检索）。
- **原型先行验证完成、待继续同步的能力**（已落地于 `mdm-prototype/`）：数据订阅的 MQ 连接器与投递日志管理。
