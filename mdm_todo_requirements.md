### 1. 主数据浏览，成员列表中看不到系统字段。
   - **登记日期**：2026-12-25
   - **解决方案**：把系统字段作为配置项，勾选后可以显示。
   - **是否解决**：已解决
   - **处理时间**：2026-12-25 23:47
   - **处理描述**：后端 MdmConstants/ExplorerService 补齐 $VersionId$、$CreatedBy$、$CreatedAt$、$UpdatedBy$、$UpdatedAt$ 输出及排序映射；前端 types.ts/ExplorerModule.tsx 在列配置中增加 11 个系统字段勾选分组（默认显示 $RevisionId$）及全部业务属性并支持恢复默认。已通过后端接口与前端构建验证（未做浏览器点击实测）。

### 2. 成员列表中的字段没有点击标题排序功能。
   - **登记日期**：2026-12-25
   - **解决方案**：增加标题点击排序功能。
   - **是否解决**：已解决
   - **处理时间**：2026-12-25 23:47
   - **处理描述**：后端 resolveQueryColumn 补齐系统字段与 isDeleted 排序白名单；前端 ExplorerModule.tsx 为成员列表与层级视图的编码、名称、校验状态、启停状态、业务属性及可排序系统列接入受控 sorter，并在切换排序时重置到第 1 页。已通过 $RevisionId$/$ValidationStatus$/active_status/StandardCost/$UpdatedAt$/$CreatedBy$ 排序接口与前端构建验证（未做浏览器点击实测）。

### 3. 全选框只能选择当前页的成员
   - **登记日期**：2026-12-25
   - **解决方案**：全选框点击后增加2个选项：选择当前页，选择全部页。
   - **是否解决**：已解决
   - **处理时间**：2026-12-25 23:47
   - **处理描述**：后端新增 POST /api/v1/explorer/models/{modelKey}/entities/{entityKey}/members/muids 返回当前筛选条件下的全部成员 MUID；前端 explorerApi.ts 对接该接口，ExplorerModule.tsx 开启 preserveSelectedRowKeys 并为表头全选框增加下拉菜单（选择当前页 / 选择全部页 / 清空选择），筛选条件变更时自动清空勾选。已通过接口（全量 61 条、关键字 BK- 52 条）与前端构建验证（未做浏览器点击实测）。

### 4. 数据集成管理，导入批次列表没有筛选
   - **登记日期**：2026-12-25
   - **解决方案**：增加时间范围、模型、实体等和其它合理筛选条件。
   - **是否解决**：已解决
   - **处理时间**：2026-12-25 23:47
   - **处理描述**：后端 GET /api/v1/integration/batches 扩展 9 个筛选参数（modelKey、targetEntity、importMethod、status、keyword、sourceSystem、createdBy、startTime、endTime）并归一化日期边界；前端 integrationApi.ts/IntegrationModule.tsx 增加筛选栏（关键字、模型、实体级联、通道、状态、创建日期范围及快捷预设、源系统、创建人、查询/重置）。已通过临时批次正反用例筛选接口（已清理）与前端构建验证（未做浏览器点击实测）。

### 5. 主数据模型管理中，创建实体时，没有显示stg表
- 登记日期：2026-12-26
- 解决方案：显示stg表名称，只读，不能修改。
- **是否解决**：已解决
- **处理时间**：2026-12-26 18:18
- **处理描述**：在生产前端 mdm-frontend/src/components/ModelingModule.tsx 与原型 mdm-prototype/src/components/ModelingModule.tsx 的新建/编辑实体弹窗中，新增只读禁用的「暂存表名 (Staging / 只读)」字段，对齐后端 DynamicDdlService.deriveStagingTableName 规则随物理存储表名（tableName，未填时回退至 entityKey/key）实时自动派生预览；编辑已有实体且未改物理表名时直接显示其 stagingTableName；同步更新 mdm.prototype.prompt.md。已通过两端 npx tsc --noEmit 类型检查及 mdm-frontend 浏览器弹窗实测（新建模式联动派生 stg_suppliercontact / stg_spl_contact / stg_custom_vendor / stg_existing，编辑模式只读显示 stg_prd_product，无控制台报错；vite build 受 Windows 下 esbuild 临时文件 Access is denied 环境问题影响未完成打包）。

### 6. 关于动态数据库表名称生成逻辑
- 登记日期：2026-12-26
- 解决方案：mdm_模型英文名称_实体英文名称，stg_模型英文名称_实体英文名称


### 7. 数据订阅与分发
支持创建、修改、删除、启用、禁用等功能。

#### 7.1 创建流程
先选择模型 - 模型版本 - 数据对象 - 
- 成员对象
- 层级
- 集合
1. **选择主数据模型**
例如产品模型

2. **选择模型版本**
例如Version_1

3. **选择数据对象**
3种：实体成员、层级视图、集合视图。

4. **选择数据源**
选择具体的实体、或层级、或集合。

5. **选择数据源格式**
- 若选择实体成员，格式支持：
  - `当前快照（Leaf Current members）`：只输出指定版本（或版本标志）下当前最新、有效的成员数据，每个 Code 只保留 1 行（自动过滤已软删除的记录）。
  - `变更流水(Leaf Member history)`：输出成员在指定版本下的全部变更流水记录。同一个 Code 每次新增、修改、删除都会产生一行，记录当时的字段值、变更时间、操作人等。
  - `带有效期的拉链历史（Leaf Member SCD Type 2）`：同样保留同一 Code 的历史多版本行，但系统会自动按时间轴切分出每条记录的有效期区间（如生效时间 ValidFrom、失效时间 ValidTo），相邻版本首尾衔接、互不重叠，当前最新版本的失效时间通常为 NULL（或远期时间）。
- 若选择层级，支持格式：
  - `派生级别（Derived levels）`, 横向展平的宽表。
  - `派生的父子（Derived parent-child）`, 纵向关联的邻接表。
- 若选择集合，支持格式：
  - `集合属性`：输出实体下每个集合本身的元数据属性，每个集合占 1 行。包含内容：集合的 Code、Name、Description、负责人（Owner）、校验状态、创建时间/修改时间等基础信息。
  - `集合成员`: 输出集合与成员之间的归属关系明细（展开集合里的每一个元素），类似于父子关系表。

#### 7.2 支持的协议
- Web API
和 API Key 绑定之后才有权限访问数据。

- MQ
暂时搁置，后续再支持。

- ETL（DB View）
暂时搁置，后续再支持。