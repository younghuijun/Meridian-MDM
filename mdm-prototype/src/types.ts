export type ThemeKey = 'tech' | 'gov' | 'soe' | 'private';

export type ModelKey = string;

export interface DerivedHierarchyLevel {
  level: number;
  entityKey: string;
  foreignKeyAttr?: string;
  displayName?: string;
}

export interface DerivedHierarchyDef {
  id: string;
  code: string;
  name: string;
  description?: string;
  anchorNullRecursions?: boolean;
  levels: DerivedHierarchyLevel[];
}

export interface ModelMeta {
  key: ModelKey;
  name: string;
  cnName: string;
  description: string;
  entities: EntityMeta[];
  derivedHierarchies?: DerivedHierarchyDef[];
}

export type VersionStatus = 'Open' | 'Locked' | 'Committed';
export const VERSION_STATUS_LABELS: Record<VersionStatus, string> = {
  Open: '可编辑',
  Locked: '已锁定',
  Committed: '已封版',
};

export type VersionValidationStatus = 'New' | 'Succeeded' | 'Failed' | 'Awaiting Revalidation';

export interface MdmVersion {
  id: string;
  modelKey: ModelKey;
  name: string;
  description: string;
  status: VersionStatus;
  createdAt: string;
  createdBy: string;
  recordCount: number;
  baseVersion?: string;
  validationStatus?: VersionValidationStatus;
  lastValidatedAt?: string;
  lastValidationSummary?: {
    total: number;
    succeeded: number;
    warned: number;
    failed: number;
  };
}

export interface VersionFlag {
  id: string;
  modelKey: ModelKey;
  flagName: string;
  description: string;
  versionId: string;
  updatedAt: string;
  updatedBy: string;
}

export type AttributeKind = 'free' | 'domain' | 'file';

export type AttributeDataType =
  | 'Text'
  | 'Number'
  | 'DateTime'
  | 'Link'
  | 'DomainRef'
  | 'File'
  | 'String'
  | 'Date';

export type SecurityLevel = 'PUBLIC' | 'INTERNAL' | 'SENSITIVE' | 'CONFIDENTIAL';

export type MaskRuleType =
  | 'none'
  | 'phone'
  | 'idcard'
  | 'amount'
  | 'bankcard'
  | 'email'
  | 'cn_name'
  | 'address';

export interface AttributeDef {
  name: string;
  label: string;
  kind: AttributeKind;
  dataType: AttributeDataType;
  domainModel?: string;
  domainEntity?: string;
  length?: number;
  precision?: number;
  numberMask?: string;
  dateFormat?: string;
  displayWidth?: number;
  defaultValue?: string;
  securityLevel?: SecurityLevel;
  encrypted?: boolean;
  maskRule?: MaskRuleType;
  group?: '基本信息' | '业务属性' | '扩展属性' | string;
  isPrimaryKey?: boolean;
  isUnique?: boolean;
  required?: boolean;
}

export interface EntityMeta {
  key: string;
  name: string;
  cnName: string;
  tableName: string;
  /** 随实体自动生成的暂存表名，例如 mdm_prd_product -> stg_prd_product */
  stagingTableName?: string;
  entityType: 'Main' | 'Extend' | 'Domain';
  softDelete: boolean;
  auditLog: boolean;
  description: string;
  attributes: AttributeDef[];
}

export interface MemberRecord {
  $MemberMuid$: string;
  $ValidationStatus$: string;
  $InputStatus$: string;
  $RevisionId$: number;
  $ValidationIssues$?: any[];
  Code: string;
  Name: string;
  memberType?: 'Leaf' | 'Consolidated';
  /** 启停状态：默认 true 启用，false 停用 */
  active_status?: boolean;
  /** 软删除系统字段：默认 false 未删除，true 已软删除 */
  isDeleted?: boolean;
  [key: string]: any;
}

export interface AnnotationItem {
  id: string;
  memberCode: string;
  author: string;
  role: string;
  content: string;
  timestamp: string;
  tag?: string;
}

export interface DiffField {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

/**
 * 对应 MDS tbl_{M}_{E}_CM (Collection Members 集合成员表)
 */
export interface MdsCollectionMember {
  memberCode: string;
  memberName: string;
  childType: 1 | 3; // 1 = Leaf 叶子成员, 3 = Collection 嵌套集合
  weight: number; // 权重，精确到小数 (默认 0.00)
  sortOrder: number;
}

/**
 * 对应 MDS tbl_{M}_{E}_CN (Collection 集合表)
 */
export interface MdsCollectionDef {
  id: string;
  code: string;
  name: string;
  description?: string;
  owner?: string;
  modelKey: ModelKey;
  entityKey: string;
  members: MdsCollectionMember[];
}

export interface TransactionRecord {
  id: string;
  memberCode: string;
  memberName: string;
  action: 'CREATE' | 'UPDATE' | 'SOFT_DELETE' | 'RESTORE' | 'AUTO_FILL';
  operator: string;
  timestamp: string;
  revisionId: number;
  diffs: DiffField[];
}

export type RuleQualityDimension =
  | 'uniqueness'
  | 'completeness'
  | 'validity'
  | 'accuracy'
  | 'auto_fill';

export type RulePattern =
  | 'UNIQUENESS_CHECK'
  | 'VALUE_ASSERTION'
  | 'CONDITIONAL_LOGIC'
  | 'AUTO_FILL';

export type RuleOperator =
  | '=='
  | '!='
  | '>'
  | '<'
  | '>='
  | '<='
  | 'IS_EMPTY'
  | 'NOT_EMPTY'
  | 'CONTAINS'
  | 'REGEX'
  | 'IN_LIST'
  | 'BETWEEN'
  | 'NOT_PLACEHOLDER'
  | 'NO_ILLEGAL_CHARS';

export interface UniquenessConfig {
  fields: string[];
  normalization: 'exact' | 'case_trim' | 'strip_symbols' | 'fuzzy';
  similarityThreshold?: number; // 0~100, used when normalization === 'fuzzy'
  reservedWords?: string[];
}

export interface ValueAssertionConfig {
  targetField: string;
  assertionType: 'REGEX' | 'IN_LIST' | 'BETWEEN' | 'NOT_PLACEHOLDER' | 'NO_ILLEGAL_CHARS';
  regexPattern?: string;
  allowedValues?: string[];
  minValue?: string;
  maxValue?: string;
  placeholders?: string[];
  illegalChars?: string;
}

export interface ConditionalAssertionExpr {
  leftField: string;
  operator: '==' | '!=' | '>' | '<' | '>=' | '<=' | 'CONTAINS' | 'IN_LIST';
  rightSource: 'literal' | 'field';
  rightValue: string;
}

export interface AutoFillConfig {
  targetField: string;
  strategy: 'WHEN_EMPTY' | 'OVERWRITE' | 'TRIM_UPPER';
  fillValue?: string;
}

export interface BusinessRule {
  id: string;
  modelKey: ModelKey;
  entityKey: string;
  name: string;
  priority: number;
  trigger: 'ON_INPUT' | 'BEFORE_SAVE';
  dimension?: RuleQualityDimension;
  pattern?: RulePattern;
  granularity?: 'single-attribute' | 'cross-attribute' | 'cross-entity';
  conditionField: string;
  conditionOp: RuleOperator;
  conditionValue: string;
  conditionTree?: any;
  jsonLogicAst?: any;
  actionType: 'REQUIRE' | 'ASSERT' | 'SET_DEFAULT' | 'WARN' | 'BLOCK';
  actionField: string;
  actionFields?: string[];
  actionMessage: string;
  uniquenessConfig?: UniquenessConfig;
  assertionConfig?: ValueAssertionConfig;
  conditionalAssertion?: ConditionalAssertionExpr;
  autoFillConfig?: AutoFillConfig;
  enabled: boolean;
  status: 'Published' | 'Draft' | 'Disabled';
  violationCount?: number;
}

export type ImportMethod = 'FILE' | 'ETL';

/**
 * 0 = 新增或更新 (UPSERT)
 * 1 = 新增 (CREATE)
 * 2 = 修改 (UPDATE)
 * 3 = 软删除 (SOFT_DELETE)
 */
export type ImportType = 0 | 1 | 2 | 3;

export type StagingRowStatus = 'PENDING' | 'VALID' | 'WARN' | 'ERROR' | 'MERGED' | 'SKIPPED';

export type ResolvedImportAction = 'CREATE' | 'UPDATE' | 'SOFT_DELETE' | 'NOOP_DELETE';

export interface StagingRow {
  id: string;
  batchId: string;
  rowNo: number;
  importType: ImportType;
  code: string;
  name: string;
  payload: Record<string, any>;
  /** 经模式 D 自动清洗后的记录 */
  cleanedPayload?: Record<string, any>;
  autoFillChanges?: {
    ruleId: string;
    ruleName: string;
    field: string;
    oldValue: any;
    newValue: any;
  }[];
  /** 预校验判定的实际执行动作 */
  resolvedAction?: ResolvedImportAction;
  /** 修改/UPSERT(命中) 时的字段变更 Diff 预览 */
  diffPreview?: DiffField[];
  importStatus: StagingRowStatus;
  /** 人工勾选跳过（不参与本次正式导入） */
  manualSkipped?: boolean;
  errorMessages: string[];
  warningMessages: string[];
}

export interface EtlPendingBatch {
  batchId: string;
  modelKey: ModelKey;
  entityKey: string;
  stagingTableName: string;
  sourceSystem: string;
  writtenAt: string;
  writtenBy: string;
  rows: StagingRow[];
}

export type ImportBatchStatus = 'STAGED' | 'VALIDATED' | 'HAS_ERRORS' | 'PARTIAL_MERGED' | 'MERGED';

export interface ImportBatch {
  id: string;
  batchNo: string;
  modelKey: ModelKey;
  versionId?: string;
  versionName?: string;
  importMethod: ImportMethod;
  sourceSystem: 'SAP' | 'CRM' | 'OA' | 'ERP' | 'Excel附件导入' | 'ETL工具' | 'Excel手动导入' | string;
  targetEntity: string;
  stagingTableName: string;
  fileName?: string;
  totalCount: number;
  successCount: number;
  warningCount?: number;
  errorCount: number;
  skippedCount?: number;
  mergedCount?: number;
  createCount?: number;
  updateCount?: number;
  deleteCount?: number;
  status: ImportBatchStatus;
  createdBy: string;
  createdAt: string;
  mergedAt?: string;
  stagingRows?: StagingRow[];
}

export type SubscriptionObjectType = 'ENTITY' | 'HIERARCHY' | 'COLLECTION';

export type SubscriptionFormat =
  | 'LEAF_CURRENT'
  | 'LEAF_HISTORY'
  | 'LEAF_SCD2'
  | 'DERIVED_LEVELS'
  | 'DERIVED_PARENT_CHILD'
  | 'COLLECTION_ATTRS'
  | 'COLLECTION_MEMBERS';

export type SubFilterOperator =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'notContains'
  | 'startsWith'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'isEmpty'
  | 'isNotEmpty';

export interface SubFilterCondition {
  id: string;
  field: string;
  operator: SubFilterOperator;
  value?: string;
}

export interface SubscriptionView {
  id: string;
  name: string;
  viewCode: string;
  description?: string;
  // Step 1: 主数据模型
  modelKey: ModelKey;
  // Step 2: 模型版本或版本标记
  versionBindMode?: 'FLAG' | 'VERSION';
  versionFlag?: string;
  versionId?: string;
  // Step 3: 数据对象
  objectType?: SubscriptionObjectType;
  // Step 4: 数据源
  entityKey?: string;
  hierarchyId?: string;
  collectionCode?: string; // 'ALL' 或具体集合 code
  // Step 5: 数据源格式
  format?: SubscriptionFormat;
  // 输出裁剪、脱敏与行过滤
  fields: string[];
  maskedFields: string[];
  filterLogic?: 'AND' | 'OR';
  filterConditions?: SubFilterCondition[];
  rowFilter: string;
  // 协议与状态
  protocols?: ('WEB_API' | 'MQ' | 'DB_VIEW')[];
  mqConfig?: SubscriptionMqConfig;
  dbViewConfig?: SubscriptionDbViewConfig;
  subscribers?: string[];
  status: 'Active' | 'Disabled' | 'Paused';
  createdBy?: string;
  updatedAt: string;
}

export type MqBrokerType = 'KAFKA' | 'RABBITMQ' | 'ROCKETMQ';

export type MqTriggerType = 'REALTIME_CHANGE' | 'VERSION_COMMIT' | 'MANUAL_REPLAY';

export type MqKeyStrategy = 'ENTITY_CODE' | 'SUBSCRIPTION_CODE' | 'NONE';

export interface MqConnector {
  id: string;
  name: string;
  brokerType: MqBrokerType;
  endpoints: string;
  vhostOrNamespace?: string;
  authType: 'NONE' | 'SASL_PLAIN' | 'SASL_SCRAM' | 'ACCESS_KEY';
  username?: string;
  secretMasked?: string;
  status: 'Active' | 'Disabled';
  lastTestStatus?: 'OK' | 'FAIL';
  lastTestAt?: string;
  description?: string;
  createdAt: string;
}

export interface SubscriptionMqConfig {
  enabled: boolean;
  connectorId: string;
  topic: string;
  routingKeyOrTag?: string;
  triggers: MqTriggerType[];
  keyStrategy: MqKeyStrategy;
  maxRetries: number;
}

export interface SubscriptionDbViewConfig {
  enabled: boolean;
  schemaName: string;
  viewName: string;
  autoRebuildOnFlagSwitch: boolean;
  grantedDbRoles: string[];
}

export interface MqDeliveryLog {
  id: string;
  subscriptionId: string;
  connectorName: string;
  brokerType: MqBrokerType;
  topic: string;
  eventId: string;
  eventType: 'CREATED' | 'UPDATED' | 'DELETED' | 'VERSION_COMMIT' | 'MANUAL_REPLAY';
  messageKey: string;
  recordCount: number;
  status: 'DELIVERED' | 'RETRYING' | 'DEAD';
  retryCount: number;
  latencyMs: number;
  sentAt: string;
  errorMessage?: string;
  payloadPreview: Record<string, any>;
}

export interface SubscriptionApiKey {
  id: string;
  name: string;
  consumerSystem?: string;
  apiKey: string;
  keyPrefix: string;
  boundSubscriptionIds: string[];
  status: 'Active' | 'Disabled';
  rateLimitQps: number;
  description?: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface PushTarget {
  id: string;
  name: string;
  systemType: 'ERP' | 'BI' | 'CRM' | 'WMS' | '财务系统';
  protocol: 'Webhook API' | 'Kafka MQ' | 'DB View';
  endpoint: string;
  viewCode: string;
  frequency: '实时推送' | '每小时' | '每日 02:00';
  authType?: 'NONE' | 'BEARER_TOKEN' | 'HMAC_SIGNATURE' | 'SASL_SCRAM';
  authSecretMasked?: string;
  lastStatus: 'SUCCESS' | 'DELAYED' | 'FAILED';
  lastPushTime: string;
  lastCount: number;
}

export interface AuditLogItem {
  id: string;
  username: string;
  displayName?: string;
  roleName?: string;
  action: 'LOGIN' | 'UNMASK_VIEW' | 'ROLE_PERM_UPDATE' | 'KEY_ROTATE' | 'EXPORT_MASKED' | string;
  resource: string;
  detail: string;
  createdAt: string;
}

export interface OrgNode {
  key: string;
  title: string;
  code: string;
  type: '集团' | '事业部' | '子公司' | '部门';
  leader: string;
  memberCount: number;
  children?: OrgNode[];
}

export interface RoleItem {
  id: string;
  name: string;
  code: string;
  description: string;
  menuPerms: string[];
  buttonPerms: string[];
  entityPerms: Record<string, { access: 'READ_WRITE' | 'READ_ONLY' | 'HIDDEN'; maskedAttrs: string[] }>;
  rowFilterRule: string;
}

export interface UserItem {
  id: string;
  username: string;
  displayName: string;
  email: string;
  orgKey: string;
  orgName: string;
  roleIds: string[];
  status: 'ACTIVE' | 'LOCKED' | 'PENDING';
  lastLogin: string;
}

export type ValidationScope = 'MODEL' | 'ENTITY' | 'MEMBERS';

export type ValidationTriggerSource =
  | 'EXPLORER_ENTITY'
  | 'EXPLORER_BATCH'
  | 'RULE_STUDIO'
  | 'VERSION_MODEL';

export interface ValidationEntitySummary {
  entityKey: string;
  entityName: string;
  orderIndex: number;
  totalMembers: number;
  succeededCount: number;
  warnedCount: number;
  failedCount: number;
  autoCleanedCount: number;
  autoFillSuggestionCount: number;
  activeRuleCount: number;
}

export interface ValidationRuleSummary {
  ruleId: string;
  ruleName: string;
  layer: 'L1' | 'L3';
  entityKey: string;
  entityName: string;
  dimension: RuleQualityDimension;
  severity: 'BLOCK' | 'WARN';
  hitCount: number;
  affectedMemberCount: number;
}

export interface ValidationHitMember {
  muid: string;
  code: string;
  name: string;
  entityKey: string;
  entityName: string;
  validationStatus: '校验失败' | '存在业务规则告警';
  blockCount: number;
  warnCount: number;
  issues: any[];
  autoFillChanges?: any[];
}

export interface ValidationRunReport {
  id: string;
  modelKey: ModelKey;
  modelName: string;
  versionId: string;
  versionName: string;
  versionStatus: VersionStatus;
  scope: ValidationScope;
  targetEntityKey?: string;
  targetEntityName?: string;
  targetMemberCount?: number;
  triggerSource: ValidationTriggerSource;
  executedAt: string;
  durationMs: number;
  includeL1: boolean;
  applyAutoFill: boolean;
  readOnlyDryRun: boolean;
  totalMembers: number;
  succeededCount: number;
  warnedCount: number;
  failedCount: number;
  autoCleanedCount: number;
  autoFillSuggestionCount: number;
  entitySummaries: ValidationEntitySummary[];
  ruleSummaries: ValidationRuleSummary[];
  hitMembers: ValidationHitMember[];
}

export interface ValidationLaunchRequest {
  scope: ValidationScope;
  modelKey: ModelKey;
  version: MdmVersion;
  entityKey?: string;
  memberMuids?: string[];
  triggerSource: ValidationTriggerSource;
  initialReportId?: string;
}
