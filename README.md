# Meridian（子午线）

Meridian（子午线）是一款面向企业级场景的新一代主数据管理（MDM）平台，致力于为组织构建统一、可信的数据基准与坐标系。

平台采用**静态元数据 + 动态物理表**双层存储架构，深度融合 **LiteFlow + Aviator** 动态规则引擎，提供可视化数据建模、实时校验与自动填充、版本快照与封版门禁、事务级 Diff 审计回滚，以及 Excel/CSV 暂存导入与下游订阅推送的完整数据治理闭环。

---

## 核心特性

- **可视化建模与动态 DDL**：支持模型、实体、属性、派生层级与集合的元数据管理；创建或变更实体/属性时自动执行物理表 DDL，并支持数据字典导出与代码生成（DDL SQL、Java Entity、TypeScript Interface、OpenAPI YAML）。
- **双层存储架构**：静态元数据表与动态物理表族协同工作。每个实体自动生成主成员表、事务审计表（JSONB 存储字段级 Diff 与回滚快照）及批注表，按 `version_id` 逻辑分区并建立 `(version_id, code)` 唯一约束。
- **动态业务规则引擎**：基于 LiteFlow 流水线（自动填充 → 动态规则评估 → 状态计算）与 Aviator 沙箱表达式，支持唯一性（`Uniqueness`）、值断言（`ValueAssertion`）、条件逻辑（`ConditionalLogic`）与自动填充（`AutoFill`）四类规则模式；规则经 Caffeine 本地缓存并通过 Redis Pub/Sub 实现多节点热更新。
- **数据浏览器与治理闭环**：支持成员分页、高级条件筛选、排序、派生层级树查询、单条/批量软删除与恢复、CSV 导出、成员批注，以及事务级变更历史对比与一键回滚。
- **版本生命周期与封版门禁**：支持版本 `Open` / `Locked` / `Committed` 状态流转、版本快照复制、校验门禁控制以及版本旗标（如 `Current`）动态切换。
- **数据集成与下游分发**：提供 Excel/CSV 暂存批次导入、暂存明细修正与合并、订阅视图定义（含敏感字段脱敏裁剪与 API Key 鉴权）及下游推送目标管理。
- **细粒度数据安全与动态脱敏**：支持属性级敏感分级、动态掩码脱敏、三层 RBAC 角色权限控制与操作安全审计（UI 原型 `mdm-prototype/` 已扩展验证 AES-256-GCM + 盲索引、防回写保护与特权单次揭秘审计闭环）。

---

## 技术栈

| 层级 | 技术选型 |
| --- | --- |
| 后端框架 | Java 17、Spring Boot 3.4.3、MyBatis-Plus、Flyway |
| 规则引擎 | LiteFlow、Aviator、Caffeine |
| 存储与缓存 | PostgreSQL 17（含 JSONB）、Redis 7 |
| 前端生产应用 | React 18、TypeScript、Ant Design 5、TailwindCSS、Vite |
| 数据导入 | EasyExcel |

---

## 项目结构

```text
Meridian-MDM/
├── mdm-backend/          # Java 17 + Spring Boot Maven 多模块后端
│   ├── mdm-common/       # 公共响应信封、异常处理、标识符校验、脱敏与 JSONB 处理器
│   ├── mdm-modeling/     # 模型/实体/属性/派生层级/集合元数据管理与动态 DDL
│   ├── mdm-version/      # 版本生命周期、快照复制与版本旗标
│   ├── mdm-rule-engine/  # LiteFlow + Aviator 动态规则引擎、缓存与热更新
│   ├── mdm-explorer/     # 成员查询、校验保存、软删除/恢复、批注与事务回滚
│   ├── mdm-integration/  # 暂存批次导入合并、订阅视图与下游推送
│   ├── mdm-system/       # 组织架构、RBAC 权限、审计日志与安全配置
│   └── mdm-bootstrap/    # 启动入口、Flyway 迁移脚本与示例数据初始化
├── mdm-frontend/         # 对接后端的生产前端（React + Ant Design）
└── mdm-prototype/        # 独立 Mock 数据 UI 原型（用于新功能交互验证）
```

---

## 快速开始

### 环境要求

- JDK 17+
- Maven 3.9+
- Node.js 18+ 与 npm
- Docker 与 Docker Compose（用于启动 PostgreSQL 17 和 Redis 7）

### 1. 启动基础设施

在 `mdm-backend/` 目录下启动 PostgreSQL（端口 `5432`）和 Redis（端口 `6379`）：

```bash
cd mdm-backend
docker compose up -d
```

### 2. 启动后端服务

在 `mdm-backend/` 目录下打包并启动（默认端口 `8080`，启动时会自动执行 Flyway 迁移并幂等初始化 `Product` 与 `Accounts` 示例模型及数据）：

```bash
cd mdm-backend
mvn clean package -DskipTests
java -jar mdm-bootstrap/target/mdm-bootstrap-1.0.0-SNAPSHOT.jar
```

启动后可访问：

- Swagger UI：`http://localhost:8080/swagger-ui.html`
- 健康检查：`http://localhost:8080/actuator/health`

### 3. 启动前端应用

```bash
cd mdm-frontend
npm install
npm run dev
```

默认开发服务器运行在 `http://localhost:5173`，并将 `/api` 与 `/actuator` 请求自动代理至 `http://localhost:8080`。

如需单独体验 UI 原型（不依赖后端）：

```bash
cd mdm-prototype
npm install
npm run dev
```

---

## 测试与构建

### 后端测试

集成测试需先确保 PostgreSQL 和 Redis 已启动：

```bash
cd mdm-backend

# 运行全部集成测试
mvn clean test

# 运行端到端生命周期测试
mvn -pl mdm-bootstrap -am test -Dtest=MdmEndToEndIntegrationTest
```

### 前端检查与构建

```bash
cd mdm-frontend
npx tsc --noEmit
npm run build
```

---

## API 概览

后端 REST 接口统一挂载在 `/api/v1` 路径下，所有 JSON 响应均采用 `{ code, message, data, timestamp }` 标准信封格式：

- `/api/v1/modeling` — 模型、实体、属性、派生层级、集合及代码生成
- `/api/v1/versions` — 版本管理、快照复制、封版门禁与旗标切换
- `/api/v1/rules` — 业务规则管理、试运行与批量校验任务
- `/api/v1/explorer` — 成员查询、保存、软删除/恢复、导出、批注与历史回滚
- `/api/v1/integration` — 暂存批次导入、明细修正合并、订阅视图与下游推送
