export type ThemeKey = 'tech' | 'gov' | 'soe' | 'private';

export type ModelKey = string;

export interface DerivedHierarchyLevel {
  id?: number;
  hierarchyId?: string;
  levelNo: number;
  entityKey: string;
  foreignKeyAttr?: string;
  displayName?: string;
}

export interface DerivedHierarchyDef {
  id: string;
  modelKey?: ModelKey;
  code: string;
  name: string;
  description?: string;
  anchorNullRecursions?: boolean;
  levels: DerivedHierarchyLevel[];
}

export interface ModelMeta {
  id?: number;
  modelKey: ModelKey;
  name: string;
  cnName: string;
  description: string;
  logRetentionDays?: number;
  createdAt?: string;
  updatedAt?: string;
  entities: EntityMeta[];
  derivedHierarchies?: DerivedHierarchyDef[];
}

export type VersionStatus = 'Open' | 'Locked' | 'Committed';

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
  allowCommit?: boolean;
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
  | 'amount'
  | 'idcard'
  | 'bankcard'
  | 'email'
  | 'cn_name'
  | 'address';

export interface AttributeDef {
  id?: number;
  entityId?: number;
  name: string;
  label: string;
  columnName?: string;
  kind: AttributeKind;
  dataType: AttributeDataType;
  domainModel?: string;
  domainEntity?: string;
  length?: number;
  precisionVal?: number;
  numberMask?: string;
  dateFormat?: string;
  displayWidth?: number;
  defaultValue?: string;
  securityLevel?: SecurityLevel;
  encrypted?: boolean;
  maskRule?: MaskRuleType;
  attrGroup?: '基本信息' | '业务属性' | '扩展属性' | string;
  isPrimaryKey?: boolean;
  isUnique?: boolean;
  required?: boolean;
  sortOrder?: number;
}

export interface EntityMeta {
  id?: number;
  modelKey?: ModelKey;
  entityKey: string;
  name: string;
  cnName: string;
  tableName: string;
  stagingTableName?: string;
  entityType: 'Main' | 'Extend' | 'Domain';
  softDelete: boolean;
  auditLog: boolean;
  requireApproval?: boolean;
  description: string;
  codeSeed?: number;
  largestCodeValue?: number;
  attributes: AttributeDef[];
}

export interface MemberRecord {
  $MemberMuid$: string;
  $VersionId$?: string;
  $ValidationStatus$: string;
  $InputStatus$?: string;
  $RevisionId$: number;
  $ValidationIssues$?: any[];
  $AnnotationCount$?: number;
  $CreatedBy$?: string;
  $CreatedAt$?: string;
  $UpdatedBy$?: string;
  $UpdatedAt$?: string;
  $MaskedFields$?: string[];
  Code: string;
  Name: string;
  memberType?: 'Leaf' | 'Consolidated';
  active_status?: boolean;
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
  id?: number;
  collectionId?: string;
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
  action: 'CREATE' | 'UPDATE' | 'SOFT_DELETE' | 'RESTORE' | 'ROLLBACK' | 'AUTO_FILL';
  operator: string;
  timestamp: string;
  revisionId: number;
  canRollback?: boolean;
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
  similarityThreshold?: number;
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
  triggerTiming: 'ON_INPUT' | 'BEFORE_SAVE';
  dimension?: RuleQualityDimension;
  pattern?: RulePattern;
  granularity?: 'single-attribute' | 'cross-attribute' | 'cross-entity';
  conditionField?: string;
  conditionOp?: RuleOperator;
  conditionValue?: string;
  conditionTree?: any;
  jsonLogicAst?: any;
  aviatorExpr?: string;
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
  ruleVersion?: number;
  isDeleted?: boolean;
  updatedAt?: string;
}

export type ImportMethod = 'EXCEL' | 'API' | 'STAGING';

export type ImportType = 0 | 1 | 2 | 3;

export type StagingRowStatus = 'PENDING' | 'VALID' | 'WARN' | 'ERROR' | 'MERGED' | 'SKIPPED';

export type ResolvedImportAction = 'CREATE' | 'UPDATE' | 'SOFT_DELETE' | 'NOOP_DELETE';

export interface StagingRow {
  id: number | string;
  batchId: string;
  rowNo: number;
  importType: ImportType;
  memberCode: string;
  memberName: string;
  rawPayload: Record<string, any>;
  cleanedPayload?: Record<string, any>;
  autoFillChanges?: {
    ruleId: string;
    ruleName: string;
    field: string;
    oldValue: any;
    newValue: any;
  }[];
  resolvedAction?: ResolvedImportAction;
  diffPreview?: DiffField[];
  importStatus: StagingRowStatus;
  manualSkipped?: boolean;
  errorMessages: string[];
  warningMessages: string[];
}

export type ImportBatchStatus = 'PENDING' | 'AWAITING_DATA' | 'VALIDATING' | 'STAGED' | 'VALIDATED' | 'HAS_ERRORS' | 'PARTIAL_MERGED' | 'MERGED';

export interface ImportBatch {
  id: string;
  batchNo: string;
  modelKey: ModelKey;
  versionId?: string;
  versionName?: string;
  importMethod?: ImportMethod;
  sourceSystem: string;
  targetEntity: string;
  stagingTableName?: string;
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
  secret?: string;
  secretMasked?: string;
  status: 'Active' | 'Disabled';
  lastTestStatus?: 'OK' | 'FAIL';
  lastTestAt?: string;
  description?: string;
  createdAt?: string;
}

export interface SubscriptionMqConfig {
  enabled?: boolean;
  connectorId: string;
  topic: string;
  routingKeyOrTag?: string;
  triggers: MqTriggerType[];
  keyStrategy: MqKeyStrategy;
  maxRetries: number;
}

export interface SubscriptionDbViewConfig {
  enabled?: boolean;
  schemaName: string;
  viewName: string;
  autoRebuildOnFlagSwitch: boolean;
  grantedDbRoles: string[];
  lastBuiltAt?: string;
  lastBuildStatus?: string;
}

export interface MqDeliveryLog {
  id: string;
  subscriptionId: string;
  connectorId?: string;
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
  payloadJson?: Record<string, any>;
}

export interface ApiAuditLogItem {
  id: string;
  subscriptionId: string;
  viewCode: string;
  apiKeyId?: string;
  callerName: string;
  keyPrefix?: string;
  httpStatus: number;
  recordCount: number;
  latencyMs: number;
  clientIp?: string;
  message?: string;
  source: 'OPEN_API' | 'SANDBOX' | string;
  calledAt: string;
}

export interface SubscriptionView {
  id: string;
  name: string;
  viewCode: string;
  description?: string;
  modelKey: ModelKey;
  versionBindMode?: 'FLAG' | 'VERSION';
  versionFlag?: string;
  versionId?: string;
  objectType?: SubscriptionObjectType;
  entityKey?: string;
  hierarchyId?: string;
  collectionCode?: string;
  format?: SubscriptionFormat;
  fields: string[];
  filterLogic?: 'AND' | 'OR';
  filterConditions?: SubFilterCondition[];
  rowFilter?: string;
  maskedFields: string[];
  protocols?: ('WEB_API' | 'MQ' | 'DB_VIEW')[];
  mqConfig?: SubscriptionMqConfig;
  dbViewConfig?: SubscriptionDbViewConfig;
  subscribers?: string[];
  status: 'Active' | 'Disabled' | 'Paused';
  createdBy?: string;
  updatedAt?: string;
}

export interface PushTarget {
  id: string;
  name: string;
  systemType: 'ERP' | 'BI' | 'CRM' | 'WMS' | '财务系统';
  protocol: 'Webhook API' | 'Kafka MQ' | 'DB View';
  endpoint: string;
  viewCode: string;
  frequency: '实时推送' | '每小时' | '每日 02:00';
  authType?: 'NONE' | 'BEARER' | 'API_KEY' | 'BASIC' | string;
  authSecret?: string;
  authSecretMasked?: string;
  lastStatus: 'SUCCESS' | 'DELAYED' | 'FAILED';
  lastPushTime: string;
  lastCount: number;
}

export interface SubscriptionApiKey {
  id: string;
  consumerName: string;
  consumerSystem?: string;
  keyPrefix: string;
  allowedViews: string[];
  boundSubscriptionIds?: string[];
  rateLimitQps?: number;
  description?: string;
  status: 'ACTIVE' | 'REVOKED' | 'Active' | 'Disabled';
  createdAt?: string;
  lastUsedAt?: string;
}

export interface AuditLogItem {
  id: number | string;
  username: string;
  action: string;
  resource: string;
  detail: string;
  ip?: string;
  createdAt: string;
}

export interface MdmSecurityContextDto {
  userId?: string;
  username: string;
  displayName?: string;
  roleIds?: string[];
  roleCodes?: string[];
  superAdmin?: boolean;
  buttonPerms?: string[];
  entityMaskedAttrs?: Record<string, string[]>;
}

export interface OrgNode {
  key: string;
  parentKey?: string;
  title: string;
  code: string;
  type?: '集团' | '事业部' | '子公司' | '部门' | string;
  orgType?: string;
  leader: string;
  memberCount: number;
  sortOrder?: number;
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
  scopeType: ValidationScope;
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
