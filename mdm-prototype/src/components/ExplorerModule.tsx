import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Divider,
  Drawer,
  Dropdown,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Popconfirm,
  Popover,
  Radio,
  Segmented,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Timeline,
  Tooltip,
  Transfer,
  Tree,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { DataNode } from 'antd/es/tree';
import {
  BranchesOutlined,
  CheckCircleOutlined,
  CloseOutlined,
  CommentOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FilterOutlined,
  FolderOutlined,
  HistoryOutlined,
  LockOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  PlusOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  TableOutlined,
  TagsOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { INITIAL_COLLECTIONS, MODEL_META } from '../data/mdmStore';
import type {
  AnnotationItem,
  AttributeDef,
  AuditLogItem,
  BusinessRule,
  DerivedHierarchyDef,
  MdsCollectionDef,
  MdsCollectionMember,
  MemberRecord,
  ModelKey,
  ModelMeta,
  MdmVersion,
  RoleItem,
  TransactionRecord,
  UserItem,
  ValidationLaunchRequest,
} from '../types';
import {
  SECURITY_LEVEL_META,
  canRoleRevealField,
  maskValueByRule,
  resolveEffectiveMaskRule,
  shouldMaskAttributeForRole,
  simulateAesCipherPreview,
} from '../utils/securityMask';
import {
  AutoFillChange,
  DIMENSION_META,
  PATTERN_META,
  ValidationIssue,
  applyAutoFillRules,
  deriveMemberValidationStatus,
  evaluateMemberRules,
} from '../utils/ruleEngine';

const { Text } = Typography;

interface ExplorerModuleProps {
  models?: Record<string, ModelMeta>;
  modelKey: ModelKey;
  currentVersion: MdmVersion;
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
  onUpdateEntityData: (modelKey: ModelKey, entityKey: string, records: MemberRecord[]) => void;
  annotations: AnnotationItem[];
  onAddAnnotation: (item: AnnotationItem) => void;
  transactions: TransactionRecord[];
  onAddTransaction: (tx: TransactionRecord) => void;
  collections?: MdsCollectionDef[];
  onUpdateCollections?: React.Dispatch<React.SetStateAction<MdsCollectionDef[]>>;
  rules?: BusinessRule[];
  currentRole?: RoleItem | null;
  currentUser?: UserItem | null;
  onAddAuditLog?: (log: AuditLogItem) => void;
  onOpenValidation?: (req: ValidationLaunchRequest) => void;
  explorerFocusRequest?: {
    id: number;
    entityKey: string;
    validationFilter?: string;
    memberCode?: string;
  } | null;
  onConsumeFocusRequest?: () => void;
}

const extractCodePrefix = (val: any): string => {
  if (val === null || val === undefined) return '';
  const s = String(val);
  const idx = s.indexOf(' {');
  return idx > -1 ? s.slice(0, idx).trim() : s.trim();
};

/**
 * 格式化数值：支持精度、千分位、负数形式（负号或括号）
 */
function formatNumberValue(val: any, precision: number = 2, maskFormat?: string): string {
  const num = Number(val);
  if (isNaN(num)) return String(val);

  const isNegative = num < 0;
  const absNum = Math.abs(num);
  const fixedStr = absNum.toFixed(precision);
  const [intPart, decPart] = fixedStr.split('.');

  // 掩码格式：是否启用千分位
  const useComma = maskFormat
    ? maskFormat.includes('#,###') || maskFormat.includes('###,###')
    : true;

  const formattedInt = useComma
    ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    : intPart;

  const resultBody = precision > 0 && decPart ? `${formattedInt}.${decPart}` : formattedInt;

  // 负数样式：括号包裹如 (#,###,##) 或 (####,##)
  const useParentheses = maskFormat && maskFormat.startsWith('(') && maskFormat.endsWith(')');

  if (isNegative) {
    return useParentheses ? `(${resultBody})` : `-${resultBody}`;
  }
  return resultBody;
}

/**
 * 格式化日期/时间：支持 6 种标准格式：
 * yyyy/mm/dd, yyyy-mm-dd, yyyy/mm/dd HH24:MI:ss, yyyy-mm-dd HH24:MI:ss, HH24:MI:ss, HH24:MI:ss.sss
 */
function formatDateValue(val: any, pattern: string = 'yyyy-mm-dd'): string {
  if (!val) return '';
  const d = new Date(val);
  let yyyy: string;
  let mm: string;
  let dd: string;
  let hh: string;
  let mi: string;
  let ss: string;
  let sss: string;

  if (isNaN(d.getTime())) {
    const s = String(val).trim();
    const m = s.match(
      /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?)?/
    );
    if (m) {
      yyyy = m[1];
      mm = m[2].padStart(2, '0');
      dd = m[3].padStart(2, '0');
      hh = (m[4] || '00').padStart(2, '0');
      mi = (m[5] || '00').padStart(2, '0');
      ss = (m[6] || '00').padStart(2, '0');
      sss = (m[7] || '000').padEnd(3, '0');
    } else {
      return String(val);
    }
  } else {
    yyyy = String(d.getFullYear());
    mm = String(d.getMonth() + 1).padStart(2, '0');
    dd = String(d.getDate()).padStart(2, '0');
    hh = String(d.getHours()).padStart(2, '0');
    mi = String(d.getMinutes()).padStart(2, '0');
    ss = String(d.getSeconds()).padStart(2, '0');
    sss = String(d.getMilliseconds()).padStart(3, '0');
  }

  const p = pattern.trim();
  if (p === 'yyyy/mm/dd') return `${yyyy}/${mm}/${dd}`;
  if (p === 'yyyy-mm-dd') return `${yyyy}-${mm}-${dd}`;
  if (p === 'yyyy/mm/dd HH24:MI:ss') return `${yyyy}/${mm}/${dd} ${hh}:${mi}:${ss}`;
  if (p === 'yyyy-mm-dd HH24:MI:ss') return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
  if (p === 'HH24:MI:ss') return `${hh}:${mi}:${ss}`;
  if (p === 'HH24:MI:ss.sss') return `${hh}:${mi}:${ss}.${sss}`;

  if (p.includes('/')) return `${yyyy}/${mm}/${dd}`;
  return `${yyyy}-${mm}-${dd}`;
}

type AdvFilterFieldType = 'text' | 'number' | 'date' | 'domain' | 'enum';

type AdvFilterOperator =
  | 'contains'
  | 'notContains'
  | 'eq'
  | 'neq'
  | 'startsWith'
  | 'endsWith'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'isEmpty'
  | 'isNotEmpty';

interface AdvFilterCondition {
  id: string;
  field: string;
  operator: AdvFilterOperator;
  value?: string | number | null;
}

interface FilterFieldMeta {
  name: string;
  label: string;
  fieldType: AdvFilterFieldType;
  encrypted?: boolean;
  domainModel?: string;
  domainEntity?: string;
  enumOptions?: string[];
}

const ADV_OP_LABELS: Record<AdvFilterOperator, string> = {
  contains: '包含',
  notContains: '不包含',
  eq: '等于',
  neq: '不等于',
  startsWith: '开头是',
  endsWith: '结尾是',
  gt: '大于',
  gte: '大于等于',
  lt: '小于',
  lte: '小于等于',
  isEmpty: '为空',
  isNotEmpty: '不为空',
};

const getAdvOperatorLabel = (
  op: AdvFilterOperator,
  fieldType?: AdvFilterFieldType
): string => {
  if (fieldType === 'number') {
    if (op === 'gt') return '大于';
    if (op === 'gte') return '大于等于';
    if (op === 'lt') return '小于';
    if (op === 'lte') return '小于等于';
  }
  if (fieldType === 'date') {
    if (op === 'gt') return '晚于';
    if (op === 'gte') return '不早于';
    if (op === 'lt') return '早于';
    if (op === 'lte') return '不晚于';
  }
  return ADV_OP_LABELS[op] || op;
};

const getOperatorsForFieldType = (
  fieldType: AdvFilterFieldType,
  encrypted?: boolean
): { label: string; value: AdvFilterOperator }[] => {
  if (encrypted) {
    return [
      { label: '等于 (盲索引精确匹配)', value: 'eq' },
      { label: '不等于 (盲索引排除)', value: 'neq' },
      { label: '为空', value: 'isEmpty' },
      { label: '不为空', value: 'isNotEmpty' },
    ];
  }
  if (fieldType === 'number') {
    return [
      { label: '等于 (=)', value: 'eq' },
      { label: '不等于 (≠)', value: 'neq' },
      { label: '大于 (>)', value: 'gt' },
      { label: '大于等于 (≥)', value: 'gte' },
      { label: '小于 (<)', value: 'lt' },
      { label: '小于等于 (≤)', value: 'lte' },
      { label: '为空', value: 'isEmpty' },
      { label: '不为空', value: 'isNotEmpty' },
    ];
  }
  if (fieldType === 'date') {
    return [
      { label: '等于', value: 'eq' },
      { label: '晚于 (>)', value: 'gt' },
      { label: '不早于 (≥)', value: 'gte' },
      { label: '早于 (<)', value: 'lt' },
      { label: '不晚于 (≤)', value: 'lte' },
      { label: '为空', value: 'isEmpty' },
      { label: '不为空', value: 'isNotEmpty' },
    ];
  }
  if (fieldType === 'domain') {
    return [
      { label: '等于', value: 'eq' },
      { label: '不等于', value: 'neq' },
      { label: '包含文本', value: 'contains' },
      { label: '为空', value: 'isEmpty' },
      { label: '不为空', value: 'isNotEmpty' },
    ];
  }
  if (fieldType === 'enum') {
    return [
      { label: '等于', value: 'eq' },
      { label: '不等于', value: 'neq' },
      { label: '为空', value: 'isEmpty' },
      { label: '不为空', value: 'isNotEmpty' },
    ];
  }
  return [
    { label: '包含', value: 'contains' },
    { label: '不包含', value: 'notContains' },
    { label: '等于', value: 'eq' },
    { label: '不等于', value: 'neq' },
    { label: '开头是', value: 'startsWith' },
    { label: '结尾是', value: 'endsWith' },
    { label: '为空', value: 'isEmpty' },
    { label: '不为空', value: 'isNotEmpty' },
  ];
};

const getDefaultOperatorForType = (
  fieldType: AdvFilterFieldType,
  encrypted?: boolean
): AdvFilterOperator => {
  if (encrypted) return 'eq';
  if (fieldType === 'text') return 'contains';
  return 'eq';
};

const parseComparableDateMs = (val: any): number | null => {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const m = s.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?)?/
  );
  if (m) {
    return new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4] || 0),
      Number(m[5] || 0),
      Number(m[6] || 0),
      Number(m[7] || 0)
    ).getTime();
  }
  const t = new Date(s).getTime();
  return isNaN(t) ? null : t;
};

const isConditionActive = (cond: AdvFilterCondition): boolean => {
  if (!cond.field) return false;
  if (cond.operator === 'isEmpty' || cond.operator === 'isNotEmpty') return true;
  if (cond.value === null || cond.value === undefined) return false;
  return String(cond.value).trim() !== '';
};

const matchAdvCondition = (
  rec: MemberRecord,
  cond: AdvFilterCondition,
  fieldMeta?: FilterFieldMeta
): boolean => {
  if (!isConditionActive(cond)) return true;
  const raw =
    cond.field === 'active_status'
      ? rec.active_status === false
        ? '停用'
        : '启用'
      : rec[cond.field];
  const isEmpty = raw === null || raw === undefined || String(raw).trim() === '';

  if (cond.operator === 'isEmpty') return isEmpty;
  if (cond.operator === 'isNotEmpty') return !isEmpty;
  if (isEmpty) return cond.operator === 'notContains' || cond.operator === 'neq';

  const fieldType = fieldMeta?.fieldType || 'text';

  if (fieldType === 'number') {
    const recNum = Number(raw);
    const targetNum = Number(cond.value);
    if (isNaN(recNum) || isNaN(targetNum)) return false;
    switch (cond.operator) {
      case 'eq':
        return recNum === targetNum;
      case 'neq':
        return recNum !== targetNum;
      case 'gt':
        return recNum > targetNum;
      case 'gte':
        return recNum >= targetNum;
      case 'lt':
        return recNum < targetNum;
      case 'lte':
        return recNum <= targetNum;
      default:
        return true;
    }
  }

  if (fieldType === 'date') {
    const recMs = parseComparableDateMs(raw);
    const targetMs = parseComparableDateMs(cond.value);
    if (recMs !== null && targetMs !== null) {
      // 若输入仅为日期（无时间部分），按日比较更符合直觉
      const hasTime = /\d{1,2}:\d{2}/.test(String(cond.value));
      const recCmp = hasTime ? recMs : new Date(new Date(recMs).toDateString()).getTime();
      const tgtCmp = hasTime ? targetMs : new Date(new Date(targetMs).toDateString()).getTime();
      switch (cond.operator) {
        case 'eq':
          return recCmp === tgtCmp;
        case 'gt':
          return recCmp > tgtCmp;
        case 'gte':
          return recCmp >= tgtCmp;
        case 'lt':
          return recCmp < tgtCmp;
        case 'lte':
          return recCmp <= tgtCmp;
        default:
          return true;
      }
    }
  }

  const rawStr = String(raw).trim();
  const valStr = String(cond.value ?? '').trim();

  if (fieldType === 'domain' && (cond.operator === 'eq' || cond.operator === 'neq')) {
    const rawCode = extractCodePrefix(rawStr).toLowerCase();
    const valCode = extractCodePrefix(valStr).toLowerCase();
    const isMatch =
      rawStr.toLowerCase() === valStr.toLowerCase() || (rawCode !== '' && rawCode === valCode);
    return cond.operator === 'eq' ? isMatch : !isMatch;
  }

  const rawLower = rawStr.toLowerCase();
  const valLower = valStr.toLowerCase();
  switch (cond.operator) {
    case 'contains':
      return rawLower.includes(valLower);
    case 'notContains':
      return !rawLower.includes(valLower);
    case 'eq':
      return rawLower === valLower;
    case 'neq':
      return rawLower !== valLower;
    case 'startsWith':
      return rawLower.startsWith(valLower);
    case 'endsWith':
      return rawLower.endsWith(valLower);
    default:
      return true;
  }
};

export const ExplorerModule: React.FC<ExplorerModuleProps> = ({
  models,
  modelKey,
  currentVersion,
  dataMap,
  onUpdateEntityData,
  annotations,
  onAddAnnotation,
  transactions,
  onAddTransaction,
  collections: propCollections,
  onUpdateCollections,
  rules = [],
  currentRole,
  currentUser,
  onAddAuditLog,
  onOpenValidation,
  explorerFocusRequest,
  onConsumeFocusRequest,
}) => {
  const modelMeta = (models && models[modelKey]) || MODEL_META[modelKey] || (models && Object.values(models)[0]) || MODEL_META.Product;
  const defaultEntity = modelMeta?.entities?.[0]?.key || 'Product';
  const [selectedEntityKey, setSelectedEntityKey] = useState<string>(defaultEntity);
  const activeEntityKey = modelMeta.entities.some((e) => e.key === selectedEntityKey)
    ? selectedEntityKey
    : defaultEntity;
  const activeEntity = modelMeta.entities.find((e) => e.key === activeEntityKey) || modelMeta.entities[0];

  const roleEntityAccess = currentRole?.entityPerms?.[activeEntity.key]?.access;
  const roleIsReadOnly = Boolean(
    currentRole &&
      currentRole.code !== 'ROLE_SUPER_ADMIN' &&
      (roleEntityAccess === 'READ_ONLY' || !currentRole.buttonPerms.includes('edit'))
  );
  const isReadOnly = currentVersion.status !== 'Open' || roleIsReadOnly;
  const readOnlyReason =
    currentVersion.status === 'Locked'
      ? '当前版本已锁定 (Locked)，仅允许查看与审计'
      : currentVersion.status === 'Committed'
        ? '当前版本已封版归档 (Committed)，永久只读不可修改'
        : `当前角色「${currentRole?.name || '只读角色'}」对该实体仅具只读权限`;

  // 记录单次明文揭秘状态: key = `${entityKey}:${memberCode}:${attrName}`
  const [revealedCells, setRevealedCells] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setRevealedCells({});
  }, [currentRole?.id, modelKey, activeEntity.key]);

  const canRevealPlain = canRoleRevealField(currentRole);

  const handleToggleRevealCell = (
    entKey: string,
    memberCode: string,
    attr: AttributeDef,
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    const cellKey = `${entKey}:${memberCode}:${attr.name}`;
    if (revealedCells[cellKey]) {
      setRevealedCells((prev) => {
        const next = { ...prev };
        delete next[cellKey];
        return next;
      });
      return;
    }
    if (!canRevealPlain) {
      message.warning(`当前角色「${currentRole?.name || '访客'}」未授予单次揭秘查看权限 (unmask_view)`);
      return;
    }
    setRevealedCells((prev) => ({ ...prev, [cellKey]: true }));
    onAddAuditLog?.({
      id: `aud-${Date.now()}`,
      username: currentUser?.username || 'zhangmy',
      displayName: currentUser?.displayName || '张明远',
      roleName: currentRole?.name,
      action: 'UNMASK_VIEW',
      resource: `${modelKey}:${entKey}:${memberCode}`,
      detail: `单次揭秘查看${attr.encrypted ? '高敏加密' : '敏感'}字段 [${attr.name} (${attr.label})] 明文${attr.encrypted ? '（AES-256-GCM 实时解密）' : ''}`,
      createdAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
    });
    message.info(`已单次揭秘「${memberCode}.${attr.label}」，访问行为已记入安全审计日志`);
  };

  const [viewMode, setViewMode] = useState<'grid' | 'derived' | 'collection'>('grid');
  const [siderCollapsed, setSiderCollapsed] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [validationFilter, setValidationFilter] = useState<string>('ALL');
  const [activeStatusFilter, setActiveStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [showDeleted, setShowDeleted] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [hiddenCols, setHiddenCols] = useState<string[]>(['$MemberMuid$']);
  const [refreshing, setRefreshing] = useState(false);

  // 派生层级交互状态
  const availableHierarchies = modelMeta.derivedHierarchies || [];
  const [selectedDhId, setSelectedDhId] = useState<string>(
    availableHierarchies[0]?.id || ''
  );
  const [selectedDhNode, setSelectedDhNode] = useState<{
    key: string;
    level?: number;
    code?: string;
    name?: string;
    entityKey?: string;
    isLeaf?: boolean;
    leafCodes?: string[];
  } | null>(null);

  // MDS 集合管理状态
  const [localCollections, setLocalCollections] = useState<MdsCollectionDef[]>(INITIAL_COLLECTIONS);
  const currentCollections = propCollections || localCollections;
  const updateCollectionsState = (action: React.SetStateAction<MdsCollectionDef[]>) => {
    if (onUpdateCollections) {
      onUpdateCollections(action);
    } else {
      setLocalCollections(action);
    }
  };

  const currentEntityCollections = useMemo(() => {
    return currentCollections.filter(
      (c) => c.modelKey === modelKey && c.entityKey === activeEntity.key
    );
  }, [currentCollections, modelKey, activeEntity.key]);

  const [selectedColId, setSelectedColId] = useState<string>('');
  const activeCollection =
    currentEntityCollections.find((c) => c.id === selectedColId) ||
    currentEntityCollections[0] ||
    null;

  const [colModalOpen, setColModalOpen] = useState(false);
  const [colModalMode, setColModalMode] = useState<'add' | 'edit'>('add');
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [colForm] = Form.useForm();

  const [colMemberModalOpen, setColMemberModalOpen] = useState(false);
  const [targetMemberKeys, setTargetMemberKeys] = useState<string[]>([]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit' | 'view'>('edit');
  const [drawerTab, setDrawerTab] = useState<'form' | 'issues' | 'annotations' | 'history'>('form');
  const [editingRecord, setEditingRecord] = useState<MemberRecord | null>(null);
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[] | null>(null);
  const [lastAutoFillChanges, setLastAutoFillChanges] = useState<AutoFillChange[]>([]);
  const [newAnnotationText, setNewAnnotationText] = useState('');
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const [collectionFilter, setCollectionFilter] = useState<string>('ALL');

  // 高级筛选状态
  const [advFilterOpen, setAdvFilterOpen] = useState(false);

  // 响应外部校验报告的下钻定位请求（切换实体 / 过滤失败状态 / 打开指定成员问题明细）
  useEffect(() => {
    if (!explorerFocusRequest) return;
    if (explorerFocusRequest.entityKey) {
      setSelectedEntityKey(explorerFocusRequest.entityKey);
    }
    setViewMode('grid');
    setShowDeleted(false);
    setSelectedRowKeys([]);
    if (explorerFocusRequest.validationFilter) {
      setValidationFilter(explorerFocusRequest.validationFilter);
    }
    if (explorerFocusRequest.memberCode) {
      setSearchText(explorerFocusRequest.memberCode);
      const targetList = dataMap[modelKey]?.[explorerFocusRequest.entityKey] || [];
      const found = targetList.find((m) => m.Code === explorerFocusRequest.memberCode);
      if (found) {
        setDrawerMode(isReadOnly ? 'view' : 'edit');
        setDrawerTab('issues');
        setPendingIssues(null);
        setLastAutoFillChanges([]);
        setEditingRecord(found);
        form.setFieldsValue(found);
        setDrawerOpen(true);
      }
    } else {
      setSearchText('');
    }
    onConsumeFocusRequest?.();
  }, [explorerFocusRequest]);
  const [advFilterLogic, setAdvFilterLogic] = useState<'AND' | 'OR'>('AND');
  const [advConditions, setAdvConditions] = useState<AdvFilterCondition[]>([]);

  const allRecords = dataMap[modelKey]?.[activeEntity.key] || [];

  // 当前选中视图所对应的目标实体（成员列表为当前实体，层级视图为末级实体）
  const activeDh =
    availableHierarchies.find((h) => h.id === selectedDhId) ||
    availableHierarchies[0] ||
    null;

  const dhLeafEntityKey =
    activeDh?.levels?.[activeDh.levels.length - 1]?.entityKey || activeEntity.key;
  const dhLeafEntity =
    modelMeta.entities.find((e) => e.key === dhLeafEntityKey) || activeEntity;
  const dhLeafAllRecords = dataMap[modelKey]?.[dhLeafEntityKey] || [];

  const filterTargetEntity = viewMode === 'derived' ? dhLeafEntity : activeEntity;

  const filterFieldMetas: FilterFieldMeta[] = useMemo(() => {
    const attrFields: FilterFieldMeta[] = (filterTargetEntity.attributes || []).map((a) => {
      let fieldType: AdvFilterFieldType = 'text';
      if (a.kind === 'domain') fieldType = 'domain';
      else if (a.dataType === 'Number') fieldType = 'number';
      else if (a.dataType === 'DateTime' || a.dataType === 'Date') fieldType = 'date';
      return {
        name: a.name,
        label: a.label,
        fieldType,
        encrypted: !!a.encrypted,
        domainModel: a.domainModel,
        domainEntity: a.domainEntity,
      };
    });
    const sysFields: FilterFieldMeta[] = [
      {
        name: '$ValidationStatus$',
        label: '校验状态',
        fieldType: 'enum',
        enumOptions: ['验证成功', '存在业务规则告警', '校验失败'],
      },
      {
        name: 'active_status',
        label: '启停状态',
        fieldType: 'enum',
        enumOptions: ['启用', '停用'],
      },
      {
        name: '$RevisionId$',
        label: '修订号',
        fieldType: 'number',
      },
    ];
    return [...attrFields, ...sysFields];
  }, [filterTargetEntity]);

  const filterFieldMetaMap = useMemo(() => {
    const map: Record<string, FilterFieldMeta> = {};
    filterFieldMetas.forEach((f) => {
      map[f.name] = f;
    });
    return map;
  }, [filterFieldMetas]);

  useEffect(() => {
    setAdvConditions([]);
  }, [modelKey, filterTargetEntity.key]);

  const activeAdvConditions = useMemo(
    () => advConditions.filter((c) => isConditionActive(c)),
    [advConditions]
  );

  const createDefaultCondition = (): AdvFilterCondition => {
    const firstField = filterFieldMetas[0];
    const fieldType = firstField?.fieldType || 'text';
    return {
      id: `adv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      field: firstField?.name || 'Code',
      operator: getDefaultOperatorForType(fieldType, firstField?.encrypted),
      value: undefined,
    };
  };

  const handleToggleAdvFilter = () => {
    setAdvFilterOpen((prev) => {
      const next = !prev;
      if (next && advConditions.length === 0) {
        setAdvConditions([createDefaultCondition()]);
      }
      return next;
    });
  };

  const handleAddAdvCondition = () => {
    setAdvConditions((prev) => [...prev, createDefaultCondition()]);
  };

  const handleUpdateAdvCondition = (id: string, patch: Partial<AdvFilterCondition>) => {
    setAdvConditions((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        if (patch.field && patch.field !== c.field) {
          const meta = filterFieldMetaMap[patch.field];
          const nextType = meta?.fieldType || 'text';
          return {
            ...c,
            field: patch.field,
            operator: getDefaultOperatorForType(nextType, meta?.encrypted),
            value: undefined,
          };
        }
        return { ...c, ...patch };
      })
    );
  };

  const handleRemoveAdvCondition = (id: string) => {
    setAdvConditions((prev) => prev.filter((c) => c.id !== id));
  };

  const filteredRecords = useMemo(() => {
    return allRecords.filter((rec) => {
      if (showDeleted ? !rec.isDeleted : rec.isDeleted) return false;
      if (validationFilter !== 'ALL' && rec.$ValidationStatus$ !== validationFilter) return false;
      if (activeStatusFilter === 'ACTIVE' && rec.active_status === false) return false;
      if (activeStatusFilter === 'INACTIVE' && rec.active_status !== false) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        const match = Object.values(rec).some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q));
        if (!match) return false;
      }
      if (activeAdvConditions.length > 0) {
        const advMatch =
          advFilterLogic === 'AND'
            ? activeAdvConditions.every((c) => matchAdvCondition(rec, c, filterFieldMetaMap[c.field]))
            : activeAdvConditions.some((c) => matchAdvCondition(rec, c, filterFieldMetaMap[c.field]));
        if (!advMatch) return false;
      }
      return true;
    });
  }, [
    allRecords,
    showDeleted,
    validationFilter,
    activeStatusFilter,
    searchText,
    activeAdvConditions,
    advFilterLogic,
    filterFieldMetaMap,
  ]);

  const entityTreeData: DataNode[] = useMemo(() => {
    const mainEntities = modelMeta.entities.filter((e) => e.entityType === 'Main');
    const extendEntities = modelMeta.entities.filter((e) => e.entityType === 'Extend');
    const domainEntities = modelMeta.entities.filter((e) => e.entityType === 'Domain');

    const treeGroups: DataNode[] = [
      {
        key: 'group-main',
        title: (
          <span className="font-semibold text-xs uppercase tracking-wider text-gray-500">
            核心主实体 ({mainEntities.length})
          </span>
        ),
        selectable: false,
        children: mainEntities.map((e) => ({
          key: e.key,
          title: (
            <div className="flex items-center justify-between pr-1">
              <span className="truncate">{e.cnName.split(' (')[0]}</span>
              <Tag className="m-0 text-[10px] px-1 py-0 leading-[16px]" color="blue">
                主要
              </Tag>
            </div>
          ),
          icon: <DatabaseOutlined />,
        })),
      },
    ];

    if (extendEntities.length > 0) {
      treeGroups.push({
        key: 'group-extend',
        title: (
          <span className="font-semibold text-xs uppercase tracking-wider text-gray-500">
            扩展实体 ({extendEntities.length})
          </span>
        ),
        selectable: false,
        children: extendEntities.map((e) => ({
          key: e.key,
          title: (
            <div className="flex items-center justify-between pr-1">
              <span className="truncate">{e.cnName.split(' (')[0]}</span>
              <Tag className="m-0 text-[10px] px-1 py-0 leading-[16px]" color="purple">
                扩展
              </Tag>
            </div>
          ),
          icon: <BranchesOutlined />,
        })),
      });
    }

    treeGroups.push({
      key: 'group-domain',
      title: (
        <span className="font-semibold text-xs uppercase tracking-wider text-gray-500">
          域引用 ({domainEntities.length})
        </span>
      ),
      selectable: false,
      children: domainEntities.map((e) => ({
        key: e.key,
        title: (
          <div className="flex items-center justify-between pr-1">
            <span className="truncate">{e.cnName.split(' (')[0]}</span>
            <Tag className="m-0 text-[10px] px-1 py-0 leading-[16px]">
              字典
            </Tag>
          </div>
        ),
        icon: <TableOutlined />,
      })),
    });

    return treeGroups;
  }, [modelMeta, dataMap, modelKey]);

  // 通用多级派生层级树生成算法 (遵循 MDS 规范)
  const derivedTreeData: DataNode[] = useMemo(() => {
    if (!activeDh || !activeDh.levels || activeDh.levels.length < 2) return [];
    const modelData = dataMap[modelKey] || {};
    const levels = activeDh.levels;
    const rootLvl = levels[0];
    const rootRows = (modelData[rootLvl.entityKey] || []).filter((r) => !r.isDeleted);

    const buildSubTree = (
      parentCode: string,
      lvlIdx: number
    ): { nodes: DataNode[]; leafCodes: string[] } => {
      if (lvlIdx >= levels.length) return { nodes: [], leafCodes: [] };
      const curLvl = levels[lvlIdx];
      const isLeaf = lvlIdx === levels.length - 1;
      const curRows = (modelData[curLvl.entityKey] || []).filter((r) => !r.isDeleted);
      const fkAttr = curLvl.foreignKeyAttr || '';

      const matchedRows = curRows.filter((r) => {
        const fkVal = String(r[fkAttr] || '');
        const codePart = fkVal.includes(' {')
          ? fkVal.slice(0, fkVal.indexOf(' {')).trim()
          : fkVal.trim();
        return codePart === parentCode;
      });

      const allAccumulatedLeafCodes: string[] = [];

      const nodes: DataNode[] = matchedRows.map((r) => {
        if (isLeaf) {
          allAccumulatedLeafCodes.push(r.Code);
          return {
            key: `node-${curLvl.entityKey}-${r.Code}`,
            title: (
              <Space size={4}>
                <Tag color="purple" className="m-0 text-[10px] px-1 py-0">
                  {curLvl.displayName || curLvl.entityKey}
                </Tag>
                <span className="font-mono text-xs text-gray-500">{r.Code}</span>
                <span className="font-medium text-xs">{r.Name}</span>
              </Space>
            ),
            isLeaf: true,
            code: r.Code,
            name: r.Name,
            levelIndex: lvlIdx,
            entityKey: curLvl.entityKey,
            leafCodes: [r.Code],
          } as any;
        }

        const sub = buildSubTree(r.Code, lvlIdx + 1);
        allAccumulatedLeafCodes.push(...sub.leafCodes);

        return {
          key: `node-${curLvl.entityKey}-${r.Code}`,
          title: (
            <Space size={4}>
              <Tag color="cyan" className="m-0 text-[10px] px-1 py-0">
                {curLvl.displayName || curLvl.entityKey}
              </Tag>
              <span className="font-mono text-xs text-gray-500">{r.Code}</span>
              <span className="font-semibold text-xs text-gray-800">{r.Name}</span>
              <span className="text-[10px] text-gray-400">({sub.leafCodes.length})</span>
            </Space>
          ),
          children: sub.nodes,
          code: r.Code,
          name: r.Name,
          levelIndex: lvlIdx,
          entityKey: curLvl.entityKey,
          leafCodes: sub.leafCodes,
        } as any;
      });

      return { nodes, leafCodes: allAccumulatedLeafCodes };
    };

    const tree: DataNode[] = rootRows.map((rootRow) => {
      const sub = buildSubTree(rootRow.Code, 1);
      return {
        key: `node-${rootLvl.entityKey}-${rootRow.Code}`,
        title: (
          <Space size={4}>
            <Tag color="blue" className="m-0 text-[10px] px-1 py-0">
              {rootLvl.displayName || rootLvl.entityKey}
            </Tag>
            <span className="font-mono text-xs text-gray-500">{rootRow.Code}</span>
            <span className="font-semibold text-xs text-gray-900">{rootRow.Name}</span>
            <span className="text-[10px] text-gray-400">({sub.leafCodes.length} 成员)</span>
          </Space>
        ),
        children: sub.nodes,
        code: rootRow.Code,
        name: rootRow.Name,
        levelIndex: 0,
        entityKey: rootLvl.entityKey,
        leafCodes: sub.leafCodes,
      } as any;
    });

    return tree;
  }, [activeDh, dataMap, modelKey]);

  const openDrawer = (
    mode: 'create' | 'edit' | 'view',
    record?: MemberRecord,
    tab: 'form' | 'issues' | 'annotations' | 'history' = 'form'
  ) => {
    setDrawerMode(mode);
    setDrawerTab(tab);
    setPendingIssues(null);
    setLastAutoFillChanges([]);
    if (mode === 'create') {
      setEditingRecord(null);
      form.resetFields();
      const defaults: Record<string, any> = { memberType: 'Leaf', active_status: true };
      activeEntity.attributes.forEach((a) => {
        if (a.defaultValue !== undefined) {
          defaults[a.name] = a.dataType === 'Number' ? Number(a.defaultValue) : a.defaultValue;
        }
      });
      form.setFieldsValue(defaults);
    } else if (record) {
      setEditingRecord(record);
      const formInit: Record<string, any> = {
        ...record,
        active_status: record.active_status !== false,
      };
      // 对当前角色受脱敏约束且未单次揭秘的属性，在表单中仅放入掩码占位符，配合防回写保护避免暴露真实值
      activeEntity.attributes.forEach((attr) => {
        const isMasked = shouldMaskAttributeForRole(activeEntity.key, attr, currentRole);
        const isRevealed = Boolean(revealedCells[`${activeEntity.key}:${record.Code}:${attr.name}`]);
        if (isMasked && !isRevealed && record[attr.name] !== undefined && record[attr.name] !== null && record[attr.name] !== '') {
          formInit[attr.name] = maskValueByRule(record[attr.name], resolveEffectiveMaskRule(attr));
        }
      });
      form.setFieldsValue(formInit);
    }
    setDrawerOpen(true);
  };

  const handleSaveMember = async () => {
    try {
      const rawValues = await form.validateFields();
      // 防回写覆盖保护 (Masked Write-Back Guard)：若编辑态下某字段对当前角色处于脱敏未揭秘状态，强制保留底层原始明文/密文
      const values: any = { ...rawValues };
      if (drawerMode === 'edit' && editingRecord) {
        activeEntity.attributes.forEach((attr) => {
          const isMasked = shouldMaskAttributeForRole(activeEntity.key, attr, currentRole);
          const isRevealed = Boolean(revealedCells[`${activeEntity.key}:${editingRecord.Code}:${attr.name}`]);
          if (isMasked && !isRevealed) {
            values[attr.name] = editingRecord[attr.name];
          }
        });
      }
      setSaving(true);
      setTimeout(() => {
        const candidateRec: MemberRecord = {
          ...(editingRecord || {}),
          ...values,
          $MemberMuid$: editingRecord?.$MemberMuid$ || `muid-${Date.now()}`,
        };

        // 真实运行生效的业务规则（先执行模式 D 自动补齐与清洗，再执行模式 A/B/C 校验）
        const activeRules = rules.filter(
          (r) => r.modelKey === modelKey && r.entityKey === activeEntity.key && r.enabled && r.status !== 'Draft'
        );

        const { updatedRecord: cleanedRec, appliedChanges } = applyAutoFillRules(
          candidateRec,
          activeRules,
          activeEntity,
          dataMap,
          modelKey,
          modelMeta
        );

        if (appliedChanges.length > 0) {
          const patch: Record<string, any> = {};
          appliedChanges.forEach((chg) => {
            patch[chg.field] = chg.newValue;
          });
          form.setFieldsValue(patch);
          setLastAutoFillChanges(appliedChanges);
          message.info(
            `已触发自动清洗/补齐：${appliedChanges.map((c) => `${c.field} → ${c.newValue}`).join('，')}`
          );
        } else {
          setLastAutoFillChanges([]);
        }

        const issues = evaluateMemberRules(cleanedRec, activeRules, activeEntity, dataMap, modelKey, modelMeta);
        const statusSummary = deriveMemberValidationStatus(issues);

        // 如果存在阻断级别 (BLOCK / REQUIRE / ASSERT 违规)，将当次最新 issues 即时呈现在问题页签
        if (statusSummary.blockCount > 0) {
          setSaving(false);
          setPendingIssues(issues);
          const firstBlock = issues.find((i) => i.severity === 'BLOCK');
          message.error(`业务规则阻断拦截：${firstBlock?.message || '存在不满足的业务规则约束'}`);
          setDrawerTab('issues');
          return;
        }

        setPendingIssues(null);
        const mergedValues = { ...values };
        appliedChanges.forEach((chg) => {
          mergedValues[chg.field] = chg.newValue;
        });

        const currentList = [...allRecords];
        if (drawerMode === 'create') {
          const newRec: MemberRecord = {
            ...mergedValues,
            $MemberMuid$: cleanedRec.$MemberMuid$,
            $ValidationStatus$: statusSummary.status,
            $ValidationIssues$: issues,
            $InputStatus$: '已发布',
            $RevisionId$: 51000 + currentList.length,
            active_status: mergedValues.active_status !== false,
            isDeleted: false,
          };
          onUpdateEntityData(modelKey, activeEntity.key, [newRec, ...currentList]);
          onAddTransaction({
            id: `tx-${Date.now()}`,
            memberCode: newRec.Code,
            memberName: newRec.Name,
            action: 'CREATE',
            operator: '张明远 (当前用户)',
            timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
            revisionId: newRec.$RevisionId$,
            diffs: [{ field: 'Code', label: '编码', oldValue: '(空)', newValue: newRec.Code }],
          });
          message.success(
            statusSummary.warnCount > 0
              ? `已新增成员 ${newRec.Code} (存在 ${statusSummary.warnCount} 项业务告警)`
              : `已新增成员 ${newRec.Code}，校验全部通过`
          );
        } else if (editingRecord) {
          const diffs: TransactionRecord['diffs'] = [];
          activeEntity.attributes.forEach((attr) => {
            const oldV = editingRecord[attr.name];
            const newV = mergedValues[attr.name];
            if (String(oldV ?? '') !== String(newV ?? '')) {
              diffs.push({
                field: attr.name,
                label: attr.label,
                oldValue: String(oldV ?? '(空)'),
                newValue: String(newV ?? '(空)'),
              });
            }
          });
          const oldActive = editingRecord.active_status !== false;
          const newActive = mergedValues.active_status !== false;
          if (oldActive !== newActive) {
            diffs.push({
              field: 'active_status',
              label: '启停状态',
              oldValue: oldActive ? '启用' : '停用',
              newValue: newActive ? '启用' : '停用',
            });
          }
          const newRev = (editingRecord.$RevisionId$ || 50000) + 1;
          const updated = currentList.map((r) =>
            r.$MemberMuid$ === editingRecord.$MemberMuid$
              ? {
                  ...r,
                  ...mergedValues,
                  $RevisionId$: newRev,
                  $ValidationStatus$: statusSummary.status,
                  $ValidationIssues$: issues,
                }
              : r
          );
          onUpdateEntityData(modelKey, activeEntity.key, updated);
          if (diffs.length > 0) {
            onAddTransaction({
              id: `tx-${Date.now()}`,
              memberCode: mergedValues.Code,
              memberName: mergedValues.Name,
              action: 'UPDATE',
              operator: '张明远 (当前用户)',
              timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
              revisionId: newRev,
              diffs,
            });
          }
          message.success(
            statusSummary.warnCount > 0
              ? `成员 ${mergedValues.Code} 已更新 (已记录 ${statusSummary.warnCount} 项规则告警)`
              : `成员 ${mergedValues.Code} 保存成功并已通过全部业务规则校验`
          );
        }
        setSaving(false);
        setDrawerOpen(false);
      }, 280);
    } catch {
      message.warning('请检查必填字段与业务规则校验提示');
    }
  };

  const handleToggleActiveStatus = (record: MemberRecord, nextActive: boolean) => {
    const updated = allRecords.map((r) =>
      r.$MemberMuid$ === record.$MemberMuid$ ? { ...r, active_status: nextActive } : r
    );
    onUpdateEntityData(modelKey, activeEntity.key, updated);
    onAddTransaction({
      id: `tx-${Date.now()}`,
      memberCode: record.Code,
      memberName: record.Name,
      action: 'UPDATE',
      operator: '张明远 (当前用户)',
      timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
      revisionId: (record.$RevisionId$ || 50000) + 1,
      diffs: [
        {
          field: 'active_status',
          label: '启停状态',
          oldValue: nextActive ? '停用' : '启用',
          newValue: nextActive ? '启用' : '停用',
        },
      ],
    });
    message.success(nextActive ? `已启用成员 ${record.Code}` : `已停用成员 ${record.Code}`);
  };

  const handleBatchToggleActiveStatus = (nextActive: boolean) => {
    const updated = allRecords.map((r) =>
      selectedRowKeys.includes(r.$MemberMuid$) ? { ...r, active_status: nextActive } : r
    );
    onUpdateEntityData(modelKey, activeEntity.key, updated);
    message.success(`已批量${nextActive ? '启用' : '停用'} ${selectedRowKeys.length} 条记录`);
    setSelectedRowKeys([]);
  };

  const handleSoftDelete = (record: MemberRecord, restore = false) => {
    const updated = allRecords.map((r) =>
      r.$MemberMuid$ === record.$MemberMuid$ ? { ...r, isDeleted: !restore } : r
    );
    onUpdateEntityData(modelKey, activeEntity.key, updated);
    onAddTransaction({
      id: `tx-${Date.now()}`,
      memberCode: record.Code,
      memberName: record.Name,
      action: restore ? 'RESTORE' : 'SOFT_DELETE',
      operator: '张明远 (当前用户)',
      timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
      revisionId: (record.$RevisionId$ || 50000) + 1,
      diffs: [
        {
          field: 'isDeleted',
          label: '软删除状态',
          oldValue: restore ? '已软删除' : '未删除',
          newValue: restore ? '未删除' : '已软删除',
        },
      ],
    });
    message.success(restore ? `已恢复成员 ${record.Code}` : `已软删除成员 ${record.Code}`);
  };

  const handleBatchToggleDelete = (restore: boolean) => {
    const updated = allRecords.map((r) =>
      selectedRowKeys.includes(r.$MemberMuid$) ? { ...r, isDeleted: !restore } : r
    );
    onUpdateEntityData(modelKey, activeEntity.key, updated);
    message.success(`已批量${restore ? '恢复' : '软删除'} ${selectedRowKeys.length} 条记录`);
    setSelectedRowKeys([]);
  };

  const handleExportCsv = () => {
    const rowsToExport = selectedRowKeys.length > 0
      ? filteredRecords.filter((r) => selectedRowKeys.includes(r.$MemberMuid$))
      : filteredRecords;
    const maskedAttrSet = new Map<string, AttributeDef>();
    activeEntity.attributes.forEach((a) => {
      if (shouldMaskAttributeForRole(activeEntity.key, a, currentRole)) {
        maskedAttrSet.set(a.name, a);
      }
    });
    const headers = activeEntity.attributes.map((a) => a.name);
    const csv = [
      headers.join(','),
      ...rowsToExport.map((r) =>
        headers
          .map((h) => {
            const rawVal = r[h];
            const maskedAttr = maskedAttrSet.get(h);
            const outVal =
              maskedAttr && rawVal !== undefined && rawVal !== null && rawVal !== ''
                ? maskValueByRule(rawVal, resolveEffectiveMaskRule(maskedAttr))
                : rawVal ?? '';
            return `"${String(outVal).replace(/"/g, '""')}"`;
          })
          .join(',')
      ),
    ].join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${modelKey}_${activeEntity.key}_${currentVersion.name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    if (maskedAttrSet.size > 0) {
      onAddAuditLog?.({
        id: `aud-${Date.now()}`,
        username: currentUser?.username || 'zhangmy',
        displayName: currentUser?.displayName || '张明远',
        roleName: currentRole?.name,
        action: 'EXPORT_MASKED',
        resource: `${modelKey}:${activeEntity.key}:${currentVersion.name}`,
        detail: `导出 ${rowsToExport.length} 条记录 CSV（已对 [${Array.from(maskedAttrSet.keys()).join(', ')}] 执行 RBAC 强制脱敏掩码）`,
        createdAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
      });
      message.success(`已导出 ${rowsToExport.length} 条数据（${maskedAttrSet.size} 个敏感列已按当前角色自动脱敏）`);
    } else {
      message.success(`已导出 ${rowsToExport.length} 条 ${activeEntity.key} 数据`);
    }
  };

  // ===================== MDS 集合与集合成员管理 =====================

  const handleOpenAddCol = () => {
    setColModalMode('add');
    setEditingColId(null);
    colForm.resetFields();
    colForm.setFieldsValue({
      code: String(currentEntityCollections.length + 1),
      name: '',
      description: '',
      owner: '张明远 (数据专员)',
    });
    setColModalOpen(true);
  };

  const handleOpenEditCol = () => {
    if (!activeCollection) return;
    setColModalMode('edit');
    setEditingColId(activeCollection.id);
    colForm.setFieldsValue({
      code: activeCollection.code,
      name: activeCollection.name,
      description: activeCollection.description,
      owner: activeCollection.owner || '张明远 (数据专员)',
    });
    setColModalOpen(true);
  };

  const handleSaveCol = async () => {
    const vals = await colForm.validateFields();
    const code = vals.code.trim();

    if (colModalMode === 'add') {
      if (currentEntityCollections.some((c) => c.code === code)) {
        message.error(`集合代码 ${code} 在当前实体中已存在！`);
        return;
      }
      const newCol: MdsCollectionDef = {
        id: `col_${activeEntity.key}_${Date.now()}`,
        modelKey,
        entityKey: activeEntity.key,
        code,
        name: vals.name.trim(),
        description: vals.description?.trim() || '',
        owner: vals.owner?.trim() || '张明远 (数据专员)',
        members: [],
      };
      updateCollectionsState((prev) => [...prev, newCol]);
      setSelectedColId(newCol.id);
      message.success(`已添加集合「${newCol.name}」`);
    } else if (colModalMode === 'edit' && editingColId) {
      if (
        code !== activeCollection?.code &&
        currentEntityCollections.some((c) => c.id !== editingColId && c.code === code)
      ) {
        message.error(`集合代码 ${code} 已被其他集合占用！`);
        return;
      }
      updateCollectionsState((prev) =>
        prev.map((c) => {
          if (c.id === editingColId) {
            return {
              ...c,
              code,
              name: vals.name.trim(),
              description: vals.description?.trim() || '',
              owner: vals.owner?.trim() || '张明远 (数据专员)',
            };
          }
          return c;
        })
      );
      message.success(`集合「${vals.name}」信息已更新`);
    }
    setColModalOpen(false);
    colForm.resetFields();
  };

  const handleDeleteCol = (colId: string) => {
    const target = currentCollections.find((c) => c.id === colId);
    updateCollectionsState((prev) => prev.filter((c) => c.id !== colId));
    if (selectedColId === colId) {
      const remaining = currentEntityCollections.filter((c) => c.id !== colId);
      setSelectedColId(remaining[0]?.id || '');
    }
    message.success(`已删除集合「${target?.name || colId}」`);
  };

  // 检测将 candidateColCode 加入 sourceColCode 是否会导致环路 (Cycle Detection)
  const wouldCreateCycle = (
    sourceColCode: string,
    candidateColCode: string,
    allCols: MdsCollectionDef[]
  ): boolean => {
    if (sourceColCode === candidateColCode) return true;
    const visited = new Set<string>();
    const queue = [candidateColCode];
    while (queue.length > 0) {
      const curCode = queue.shift()!;
      if (visited.has(curCode)) continue;
      visited.add(curCode);
      const col = allCols.find((c) => c.code === curCode);
      if (!col) continue;
      for (const m of col.members) {
        if (m.childType === 3) {
          if (m.memberCode === sourceColCode) return true;
          queue.push(m.memberCode);
        }
      }
    }
    return false;
  };

  const handleOpenEditMembers = () => {
    if (!activeCollection) return;
    const keys = activeCollection.members.map((m) =>
      m.childType === 3 ? `col:${m.memberCode}` : `leaf:${m.memberCode}`
    );
    setTargetMemberKeys(keys);
    setColMemberModalOpen(true);
  };

  const handleSaveMembers = () => {
    if (!activeCollection) return;
    const existingMap = new Map(
      activeCollection.members.map((m) => [
        m.childType === 3 ? `col:${m.memberCode}` : `leaf:${m.memberCode}`,
        m,
      ])
    );

    const updatedMembers: MdsCollectionMember[] = targetMemberKeys.map((key, idx) => {
      const existing = existingMap.get(key);
      if (existing) {
        return { ...existing, sortOrder: idx + 1 };
      }

      if (key.startsWith('col:')) {
        const colCode = key.slice(4);
        const subCol = currentEntityCollections.find((c) => c.code === colCode);
        return {
          memberCode: colCode,
          memberName: subCol?.name ? `${subCol.name} 集合` : colCode,
          childType: 3, // Collection
          weight: 0.0,
          sortOrder: idx + 1,
        };
      }

      const leafCode = key.slice(5);
      const rec = allRecords.find((r) => r.Code === leafCode);
      return {
        memberCode: leafCode,
        memberName: rec?.Name || leafCode,
        childType: 1, // Leaf
        weight: 0.0,
        sortOrder: idx + 1,
      };
    });

    updateCollectionsState((prev) =>
      prev.map((c) => (c.id === activeCollection.id ? { ...c, members: updatedMembers } : c))
    );
    message.success(`已更新集合「${activeCollection.name}」成员清单`);
    setColMemberModalOpen(false);
  };

  const handleUpdateMemberWeight = (memberCode: string, weight: number) => {
    if (!activeCollection) return;
    const updatedMembers = activeCollection.members.map((m) =>
      m.memberCode === memberCode ? { ...m, weight } : m
    );
    updateCollectionsState((prev) =>
      prev.map((c) => (c.id === activeCollection.id ? { ...c, members: updatedMembers } : c))
    );
  };

  const handleRemoveMember = (memberCode: string) => {
    if (!activeCollection) return;
    const updatedMembers = activeCollection.members.filter((m) => m.memberCode !== memberCode);
    updateCollectionsState((prev) =>
      prev.map((c) => (c.id === activeCollection.id ? { ...c, members: updatedMembers } : c))
    );
    message.success(`已移出成员 ${memberCode}`);
  };

  const handleExportCollections = () => {
    if (currentEntityCollections.length === 0) {
      message.info('当前实体暂无集合可导出');
      return;
    }
    const headers = ['集合代码 (Code)', '集合名称 (Name)', '描述说明 (Description)', '负责人 (Owner)', '成员数量 (Count)'];
    const rows = currentEntityCollections.map((c) => [
      `"${c.code}"`,
      `"${c.name}"`,
      `"${c.description || ''}"`,
      `"${c.owner || ''}"`,
      c.members.length,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MDS_${activeEntity.key}_Collections.csv`;
    a.click();
    URL.revokeObjectURL(url);
    message.success('已导出集合列表');
  };

  const renderAttrCellValue = (entKey: string, attr: AttributeDef, val: any, rec: MemberRecord) => {
    if (val === null || val === undefined || val === '') return <Text type="secondary">-</Text>;
    const isMasked = shouldMaskAttributeForRole(entKey, attr, currentRole);
    const cellKey = `${entKey}:${rec.Code}:${attr.name}`;
    const isRevealed = Boolean(revealedCells[cellKey]);

    if (isMasked && !isRevealed) {
      const maskedText = maskValueByRule(val, resolveEffectiveMaskRule(attr));
      return (
        <Space size={4}>
          <Tooltip
            title={
              attr.encrypted
                ? `底层 AES-256-GCM 密文: ${simulateAesCipherPreview(val)}`
                : `当前角色对该字段受 RBAC 动态脱敏保护`
            }
          >
            <span className="font-mono text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-100 text-xs">
              {maskedText}
            </span>
          </Tooltip>
          <Tooltip
            title={
              canRevealPlain
                ? '点击单次解密查看明文（操作将写入安全审计日志）'
                : '当前角色无单次揭秘权限 (unmask_view)'
            }
          >
            <Button
              type="text"
              size="small"
              className="!w-5 !h-5 !p-0 text-purple-600"
              disabled={!canRevealPlain}
              icon={<EyeOutlined className="text-xs" />}
              onClick={(e) => handleToggleRevealCell(entKey, rec.Code, attr, e)}
            />
          </Tooltip>
        </Space>
      );
    }

    let plainNode: React.ReactNode;
    if (attr.kind === 'domain') {
      plainNode = <Tag className="m-0">{String(val)}</Tag>;
    } else if (attr.dataType === 'Number') {
      const formatted = formatNumberValue(val, attr.precision ?? 2, attr.numberMask);
      plainNode = <span className="font-mono">{formatted}</span>;
    } else if (attr.dataType === 'DateTime' || attr.dataType === 'Date') {
      const formatted = formatDateValue(val, attr.dateFormat || 'yyyy-mm-dd');
      plainNode = <span className="font-mono text-xs">{formatted}</span>;
    } else if (attr.dataType === 'Link') {
      plainNode = (
        <a href={String(val)} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
          {String(val)}
        </a>
      );
    } else {
      plainNode = <span className={attr.encrypted ? 'font-mono text-xs' : undefined}>{String(val)}</span>;
    }

    if (isMasked && isRevealed) {
      return (
        <Space size={4}>
          <span className="bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded text-amber-900">
            {plainNode}
          </span>
          <Tooltip title="隐藏明文并恢复脱敏掩码">
            <Button
              type="text"
              size="small"
              className="!w-5 !h-5 !p-0 text-amber-700"
              icon={<EyeInvisibleOutlined className="text-xs" />}
              onClick={(e) => handleToggleRevealCell(entKey, rec.Code, attr, e)}
            />
          </Tooltip>
        </Space>
      );
    }

    return plainNode;
  };

  const renderAttrTitle = (entKey: string, attr: AttributeDef) => {
    const isMasked = shouldMaskAttributeForRole(entKey, attr, currentRole);
    if (!attr.encrypted && !isMasked) return attr.label;
    return (
      <Space size={4}>
        <span>{attr.label}</span>
        {attr.encrypted && (
          <Tooltip title="AES-256-GCM 密文存储 + 盲索引列">
            <LockOutlined className="text-purple-600 text-[11px]" />
          </Tooltip>
        )}
        {isMasked && (
          <Tag color="magenta" className="m-0 text-[10px] px-1 leading-tight">
            脱敏
          </Tag>
        )}
      </Space>
    );
  };

  const columns: ColumnsType<MemberRecord> = useMemo(() => {
    const baseCols: ColumnsType<MemberRecord> = [
      {
        title: '编码 (Code)',
        dataIndex: 'Code',
        key: 'Code',
        width: 130,
        fixed: 'left',
        sorter: (a, b) => String(a.Code).localeCompare(String(b.Code)),
        render: (val, rec) => (
          <Tooltip title={`名称: ${rec.Name || '-'}`}>
            <Space size={4}>
              <a
                className="font-mono font-semibold"
                onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'form')}
              >
                {val}
              </a>
              {rec.memberType === 'Consolidated' && <Tag color="purple" className="m-0 text-[10px]">父</Tag>}
            </Space>
          </Tooltip>
        ),
      },
      {
        title: '名称 (Name)',
        dataIndex: 'Name',
        key: 'Name',
        width: 190,
        ellipsis: true,
        sorter: (a, b) => String(a.Name).localeCompare(String(b.Name)),
      },
      {
        title: '校验状态',
        dataIndex: '$ValidationStatus$',
        key: '$ValidationStatus$',
        width: 150,
        render: (val: string, rec: MemberRecord) => {
          const issues: ValidationIssue[] = rec.$ValidationIssues$ || [];
          if (val === '验证成功') {
            return (
              <Tag
                icon={<CheckCircleOutlined />}
                color="success"
                className="cursor-pointer"
                onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'issues')}
              >
                验证成功
              </Tag>
            );
          }
          const isFailed = val === '校验失败';
          const popoverContent = (
            <div className="max-w-xs text-xs">
              <div className="font-semibold mb-1 text-gray-800">
                {issues.length > 0
                  ? `未通过的业务规则 (${issues.length}条)：`
                  : '历史校验异常状态（点击立即重验获取最新明细）：'}
              </div>
              {issues.length > 0 && (
                <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                  {issues.map((iss, i) => (
                    <div key={i} className="p-1 rounded bg-slate-50 border border-slate-200">
                      <div className="flex items-center gap-1 font-medium">
                        <Tag
                          color={iss.severity === 'BLOCK' ? 'red' : 'warning'}
                          className="m-0 text-[10px] leading-3 px-1"
                        >
                          {iss.severity}
                        </Tag>
                        {iss.dimension && DIMENSION_META[iss.dimension] && (
                          <Tag
                            color={DIMENSION_META[iss.dimension].color}
                            className="m-0 text-[10px] leading-3 px-1"
                          >
                            {DIMENSION_META[iss.dimension].shortLabel}
                          </Tag>
                        )}
                        <span className="truncate">{iss.ruleName}</span>
                      </div>
                      <div className="text-[11px] text-gray-600 mt-0.5">{iss.message}</div>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-2 text-right">
                <Button
                  size="small"
                  type="link"
                  className="p-0 text-xs"
                  onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'issues')}
                >
                  查看问题明细与重验 &gt;
                </Button>
              </div>
            </div>
          );

          return (
            <Popover content={popoverContent} title={null} trigger="hover">
              <Tag
                icon={<ExclamationCircleOutlined />}
                color={isFailed ? 'error' : 'warning'}
                className="cursor-pointer font-medium"
                onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'issues')}
              >
                {isFailed
                  ? issues.length > 0
                    ? `校验失败 (${issues.length})`
                    : '校验失败'
                  : issues.length > 0
                    ? `规则告警 (${issues.length})`
                    : '存在业务规则告警'}
              </Tag>
            </Popover>
          );
        },
      },
      {
        title: '启停状态',
        dataIndex: 'active_status',
        key: 'active_status',
        width: 95,
        render: (val: boolean, rec: MemberRecord) => (
          <Switch
            size="small"
            checked={val !== false}
            checkedChildren="启用"
            unCheckedChildren="停用"
            disabled={isReadOnly || !!rec.isDeleted}
            onChange={(checked) => handleToggleActiveStatus(rec, checked)}
          />
        ),
      },
    ];

    const attrCols: ColumnsType<MemberRecord> = activeEntity.attributes
      .filter((a) => a.name !== 'Code' && a.name !== 'Name' && !hiddenCols.includes(a.name))
      .slice(0, 15)
      .map((attr) => ({
        title: renderAttrTitle(activeEntity.key, attr),
        dataIndex: attr.name,
        key: attr.name,
        width: attr.displayWidth ? (attr.displayWidth <= 100 ? attr.displayWidth * 2.5 : attr.displayWidth) : 165,
        ellipsis: true,
        render: (val, rec) => renderAttrCellValue(activeEntity.key, attr, val, rec),
      }));

    const sysCols: ColumnsType<MemberRecord> = [
      {
        title: '修订号',
        dataIndex: '$RevisionId$',
        key: '$RevisionId$',
        width: 90,
        render: (v) => <span className="font-mono text-xs text-gray-500">#{v}</span>,
      },
    ];

    if (!hiddenCols.includes('$MemberMuid$')) {
      sysCols.push({
        title: '$MemberMuid$',
        dataIndex: '$MemberMuid$',
        key: '$MemberMuid$',
        width: 180,
        ellipsis: true,
        render: (v) => <span className="font-mono text-xs text-gray-400">{v}</span>,
      });
    }

    const actionCol: ColumnsType<MemberRecord>[number] = {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 165,
      render: (_, rec) => {
        const annCount = annotations.filter((a) => a.memberCode === rec.Code).length;
        return (
          <Space size={4}>
            <Tooltip title={isReadOnly ? '查看详情' : '编辑成员'}>
              <Button
                type="text"
                size="small"
                icon={isReadOnly ? <EyeOutlined /> : <EditOutlined />}
                onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'form')}
              />
            </Tooltip>
            <Tooltip title="成员批注">
              <Badge count={annCount} size="small" offset={[-2, 2]}>
                <Button
                  type="text"
                  size="small"
                  icon={<CommentOutlined />}
                  onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'annotations')}
                />
              </Badge>
            </Tooltip>
            <Tooltip title="变更审计 Diff">
              <Button
                type="text"
                size="small"
                icon={<HistoryOutlined />}
                onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'history')}
              />
            </Tooltip>
            {!rec.isDeleted ? (
              <Tooltip title={isReadOnly ? readOnlyReason : '软删除 (归档)'}>
                <Button
                  type="text"
                  size="small"
                  danger
                  disabled={isReadOnly}
                  icon={<DeleteOutlined />}
                  onClick={() => handleSoftDelete(rec, false)}
                />
              </Tooltip>
            ) : (
              <Tooltip title={isReadOnly ? readOnlyReason : '恢复成员'}>
                <Button
                  type="text"
                  size="small"
                  disabled={isReadOnly}
                  icon={<UndoOutlined />}
                  onClick={() => handleSoftDelete(rec, true)}
                />
              </Tooltip>
            )}
          </Space>
        );
      },
    };

    return [...baseCols, ...attrCols, ...sysCols, actionCol];
  }, [activeEntity, hiddenCols, isReadOnly, annotations, allRecords, currentRole, revealedCells, canRevealPlain]);

  // 层级视图模式下：右侧表格记录与列定义 (绑定当前派生层级的末级实体 dhLeafEntity)
  const dhFilteredRecords = useMemo(() => {
    return dhLeafAllRecords.filter((rec) => {
      if (showDeleted ? !rec.isDeleted : rec.isDeleted) return false;
      if (validationFilter !== 'ALL' && rec.$ValidationStatus$ !== validationFilter) return false;
      if (activeStatusFilter === 'ACTIVE' && rec.active_status === false) return false;
      if (activeStatusFilter === 'INACTIVE' && rec.active_status !== false) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        const match = Object.values(rec).some(
          (v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q)
        );
        if (!match) return false;
      }
      if (activeAdvConditions.length > 0) {
        const advMatch =
          advFilterLogic === 'AND'
            ? activeAdvConditions.every((c) => matchAdvCondition(rec, c, filterFieldMetaMap[c.field]))
            : activeAdvConditions.some((c) => matchAdvCondition(rec, c, filterFieldMetaMap[c.field]));
        if (!advMatch) return false;
      }
      if (selectedDhNode) {
        if (selectedDhNode.isLeaf && selectedDhNode.code) {
          return rec.Code === selectedDhNode.code;
        }
        if (selectedDhNode.leafCodes && selectedDhNode.leafCodes.length > 0) {
          return selectedDhNode.leafCodes.includes(rec.Code);
        }
      }
      return true;
    });
  }, [
    dhLeafAllRecords,
    showDeleted,
    validationFilter,
    activeStatusFilter,
    searchText,
    activeAdvConditions,
    advFilterLogic,
    filterFieldMetaMap,
    selectedDhNode,
  ]);

  const dhColumns: ColumnsType<MemberRecord> = useMemo(() => {
    const baseCols: ColumnsType<MemberRecord> = [
      {
        title: '编码 (Code)',
        dataIndex: 'Code',
        key: 'Code',
        width: 130,
        fixed: 'left',
        sorter: (a, b) => String(a.Code).localeCompare(String(b.Code)),
        render: (val, rec) => (
          <Tooltip title={`名称: ${rec.Name || '-'}`}>
            <a
              className="font-mono font-semibold"
              onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'form')}
            >
              {val}
            </a>
          </Tooltip>
        ),
      },
      {
        title: '名称 (Name)',
        dataIndex: 'Name',
        key: 'Name',
        width: 190,
        ellipsis: true,
        sorter: (a, b) => String(a.Name).localeCompare(String(b.Name)),
      },
      {
        title: '校验状态',
        dataIndex: '$ValidationStatus$',
        key: '$ValidationStatus$',
        width: 110,
        render: (val: string) => {
          if (val === '验证成功')
            return (
              <Tag icon={<CheckCircleOutlined />} color="success">
                验证成功
              </Tag>
            );
          return (
            <Tag color="warning" icon={<ExclamationCircleOutlined />}>
              {val || '待校验'}
            </Tag>
          );
        },
      },
    ];

    const attrCols: ColumnsType<MemberRecord> = (dhLeafEntity.attributes || [])
      .filter((a) => a.name !== 'Code' && a.name !== 'Name')
      .slice(0, 10)
      .map((attr) => ({
        title: renderAttrTitle(dhLeafEntity.key, attr),
        dataIndex: attr.name,
        key: attr.name,
        width: attr.displayWidth
          ? attr.displayWidth <= 100
            ? attr.displayWidth * 2.5
            : attr.displayWidth
          : 160,
        ellipsis: true,
        render: (val, rec) => renderAttrCellValue(dhLeafEntity.key, attr, val, rec),
      }));

    const actionCol: ColumnsType<MemberRecord>[number] = {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 120,
      render: (_, rec) => (
        <Space size={4}>
          <Tooltip title={isReadOnly ? '查看详情' : '编辑成员'}>
            <Button
              type="text"
              size="small"
              icon={isReadOnly ? <EyeOutlined /> : <EditOutlined />}
              onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'form')}
            />
          </Tooltip>
          <Tooltip title="成员批注">
            <Button
              type="text"
              size="small"
              icon={<CommentOutlined />}
              onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'annotations')}
            />
          </Tooltip>
          <Tooltip title="变更审计">
            <Button
              type="text"
              size="small"
              icon={<HistoryOutlined />}
              onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'history')}
            />
          </Tooltip>
        </Space>
      ),
    };

    return [...baseCols, ...attrCols, actionCol];
  }, [dhLeafEntity, isReadOnly, currentRole, revealedCells, canRevealPlain]);

  const renderFormField = (attr: AttributeDef) => {
    const isMasked =
      drawerMode !== 'create' &&
      Boolean(editingRecord) &&
      shouldMaskAttributeForRole(activeEntity.key, attr, currentRole);
    const isRevealed =
      Boolean(editingRecord) &&
      Boolean(revealedCells[`${activeEntity.key}:${editingRecord!.Code}:${attr.name}`]);

    if (isMasked && !isRevealed && editingRecord) {
      const rawVal = editingRecord[attr.name];
      const maskedText =
        rawVal === undefined || rawVal === null || rawVal === ''
          ? ''
          : maskValueByRule(rawVal, resolveEffectiveMaskRule(attr));
      return (
        <Input
          disabled
          value={maskedText}
          placeholder="(空)"
          className="font-mono !text-purple-700 !bg-purple-50/70"
          suffix={
            <Tooltip
              title={
                canRevealPlain
                  ? '脱敏防回写锁定中：点击单次揭秘查看/解锁编辑（将记入安全审计日志）'
                  : '当前角色处于脱敏防回写保护态，无单次揭秘权限'
              }
            >
              <Button
                type="text"
                size="small"
                className="!h-5 !px-1 text-purple-600"
                disabled={!canRevealPlain}
                icon={<EyeOutlined />}
                onClick={(e) => {
                  handleToggleRevealCell(activeEntity.key, editingRecord.Code, attr, e);
                  form.setFieldValue(attr.name, editingRecord[attr.name]);
                }}
              />
            </Tooltip>
          }
        />
      );
    }

    const disabled = isReadOnly || drawerMode === 'view' || (drawerMode === 'edit' && attr.isPrimaryKey);
    if (attr.kind === 'domain' && attr.domainEntity) {
      const targetModelKey = attr.domainModel || modelKey;
      const refRows = dataMap[targetModelKey]?.[attr.domainEntity] || [];
      const options = refRows.map((r) => ({
        label: `${r.Code} {${r.Name}}`,
        value: `${r.Code} {${r.Name}}`,
      }));
      const modelTag =
        attr.domainModel && attr.domainModel !== modelKey ? ` (${attr.domainModel})` : '';
      return (
        <Select
          showSearch
          allowClear
          disabled={disabled}
          placeholder={`选择 ${attr.domainEntity}${modelTag}`}
          options={options}
        />
      );
    }
    if (attr.dataType === 'Number') {
      return (
        <InputNumber
          precision={attr.precision ?? 2}
          className="w-full"
          disabled={disabled}
          placeholder={`输入${attr.label}${attr.precision ? ` (保留${attr.precision}位小数)` : ''}`}
        />
      );
    }
    if (attr.dataType === 'DateTime' || attr.dataType === 'Date') {
      return (
        <Input
          disabled={disabled}
          placeholder={`格式: ${attr.dateFormat || 'yyyy-mm-dd'}`}
        />
      );
    }
    return <Input disabled={disabled} placeholder={`输入${attr.label}`} />;
  };

  const renderAdvValueControl = (cond: AdvFilterCondition) => {
    if (cond.operator === 'isEmpty' || cond.operator === 'isNotEmpty') {
      return (
        <Input
          size="small"
          disabled
          placeholder="无需输入值"
          className="flex-1 min-w-[160px]"
        />
      );
    }
    const meta = filterFieldMetaMap[cond.field];
    if (meta?.fieldType === 'number') {
      return (
        <InputNumber
          size="small"
          className="flex-1 min-w-[160px]"
          placeholder="输入数值..."
          value={typeof cond.value === 'number' ? cond.value : cond.value ? Number(cond.value) : null}
          onChange={(val) => handleUpdateAdvCondition(cond.id, { value: val })}
        />
      );
    }
    if (meta?.fieldType === 'enum' && meta.enumOptions) {
      return (
        <Select
          size="small"
          allowClear
          className="flex-1 min-w-[160px]"
          placeholder="选择状态值..."
          value={cond.value !== undefined && cond.value !== null ? String(cond.value) : undefined}
          onChange={(val) => handleUpdateAdvCondition(cond.id, { value: val })}
          options={meta.enumOptions.map((opt) => ({ label: opt, value: opt }))}
        />
      );
    }
    if (meta?.fieldType === 'domain' && meta.domainEntity && cond.operator !== 'contains') {
      const targetModelKey = meta.domainModel || modelKey;
      const refRows = (dataMap[targetModelKey]?.[meta.domainEntity] || []).filter((r) => !r.isDeleted);
      return (
        <Select
          size="small"
          showSearch
          allowClear
          className="flex-1 min-w-[160px]"
          placeholder={`选择 ${meta.label}...`}
          value={cond.value !== undefined && cond.value !== null ? String(cond.value) : undefined}
          onChange={(val) => handleUpdateAdvCondition(cond.id, { value: val })}
          options={refRows.map((r) => ({
            label: `${r.Code} {${r.Name}}`,
            value: `${r.Code} {${r.Name}}`,
          }))}
        />
      );
    }
    return (
      <Input
        size="small"
        allowClear
        className="flex-1 min-w-[160px]"
        placeholder={meta?.fieldType === 'date' ? '例如: 2001-07-01' : `输入 ${meta?.label || '筛选值'}...`}
        value={cond.value !== undefined && cond.value !== null ? String(cond.value) : ''}
        onChange={(e) => handleUpdateAdvCondition(cond.id, { value: e.target.value })}
      />
    );
  };

  const memberAnnotations = editingRecord
    ? annotations.filter((a) => a.memberCode === editingRecord.Code)
    : [];
  const memberTransactions = editingRecord
    ? transactions.filter((t) => t.memberCode === editingRecord.Code)
    : [];

  const collectionGroups = useMemo(() => {
    const recs = allRecords.filter((r) => !r.isDeleted);
    if (modelKey === 'Product') {
      return [
        { key: 'hot', name: '2026 核心备货目录 (安全库存 ≥ 500)', tag: '供应链重点', items: recs.filter((r) => Number(r.SafetyStockLevel) >= 500).slice(0, 12) },
        { key: 'warn', name: '待治理告警产品集合', tag: '质量治理', items: recs.filter((r) => r.$ValidationStatus$ !== '验证成功') },
      ];
    }
    return [
      { key: 'cash', name: '司库重点监控现金科目集合', tag: '财务合规', items: recs.filter((r) => String(r.ChartOfAccountsType).includes('Cash')).slice(0, 12) },
      { key: 'bs', name: '资产负债表核心科目集合', tag: '合并报表', items: recs.filter((r) => String(r.AccountType).includes('Balance Sheet')).slice(0, 12) },
    ];
  }, [allRecords, modelKey]);

  return (
    <div className="flex gap-3 h-full overflow-hidden">
      {/* 左侧实体目录树 (支持一键折叠/展开) */}
      <div
        className={`mdm-card transition-all duration-200 shrink-0 flex flex-col overflow-hidden ${
          siderCollapsed ? 'w-12 p-2 items-center' : 'w-64 p-3'
        }`}
      >
        <div
          className={`flex items-center ${
            siderCollapsed ? 'justify-center w-full mb-3 pb-2' : 'justify-between mb-2 pb-2'
          } border-b border-gray-100`}
        >
          {!siderCollapsed && (
            <div className="flex items-center gap-1.5 overflow-hidden">
              <span className="font-semibold text-sm truncate">实体目录</span>
              <Tag color={isReadOnly ? 'orange' : 'green'} className="m-0 text-[10px]">
                {currentVersion.status}
              </Tag>
            </div>
          )}
          <Tooltip title={siderCollapsed ? '展开实体目录' : '收起实体目录'}>
            <Button
              type="text"
              size="small"
              icon={siderCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setSiderCollapsed(!siderCollapsed)}
              className="text-gray-500 hover:text-gray-800"
            />
          </Tooltip>
        </div>

        {!siderCollapsed ? (
          <div className="overflow-y-auto flex-1">
            <Tree
              showIcon
              defaultExpandAll
              selectedKeys={[activeEntity.key]}
              treeData={entityTreeData}
              onSelect={(keys) => {
                if (keys.length > 0 && !String(keys[0]).startsWith('group-')) {
                  setSelectedEntityKey(String(keys[0]));
                  setSelectedRowKeys([]);
                }
              }}
            />
          </div>
        ) : (
          <div
            className="flex-1 flex flex-col items-center gap-3 py-2 cursor-pointer select-none"
            onClick={() => setSiderCollapsed(false)}
          >
            <Tooltip
              title={`当前实体: ${activeEntity.cnName.split(' (')[0]} (点击展开)`}
              placement="right"
            >
              <div className="w-8 h-8 rounded bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs hover:bg-blue-100 transition-colors shadow-xs">
                {activeEntity.cnName.charAt(0)}
              </div>
            </Tooltip>
            <div className="text-[11px] text-gray-400 font-medium [writing-mode:vertical-lr] tracking-widest hover:text-blue-600 transition-colors">
              {activeEntity.cnName.split(' (')[0]}
            </div>
          </div>
        )}
      </div>

      {/* 右侧主工作区 */}
      <div className="mdm-card flex-1 min-w-0 p-3 flex flex-col">
        {isReadOnly && (
          <Alert
            type="warning"
            showIcon
            icon={<LockOutlined />}
            className="mb-3"
            message={<span>版本 <b>{currentVersion.name}</b> 当前处于 <b>{currentVersion.status}</b> 状态 — {readOnlyReason}</span>}
          />
        )}

        {/* 顶部视图与操作栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <Space wrap>
            <Segmented
              value={viewMode}
              onChange={(v) => {
                setViewMode(v as any);
                setSelectedDhNode(null);
              }}
              options={[
                { label: '成员列表', value: 'grid', icon: <TableOutlined /> },
                { label: '层级视图', value: 'derived', icon: <BranchesOutlined /> },
                { label: '集合视图', value: 'collection', icon: <TagsOutlined /> },
              ]}
            />
            <Input
              allowClear
              prefix={<SearchOutlined className="text-gray-400" />}
              placeholder={`检索 ${filterTargetEntity.name} 编码/名称/属性...`}
              style={{ width: 220 }}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            <Select
              value={validationFilter}
              onChange={setValidationFilter}
              style={{ width: 130 }}
              options={[
                { label: '全部校验状态', value: 'ALL' },
                { label: '验证成功', value: '验证成功' },
                { label: '存在业务规则告警', value: '存在业务规则告警' },
                { label: '校验失败', value: '校验失败' },
              ]}
            />
            <Select
              value={activeStatusFilter}
              onChange={setActiveStatusFilter}
              style={{ width: 115 }}
              options={[
                { label: '全部启停状态', value: 'ALL' },
                { label: '已启用', value: 'ACTIVE' },
                { label: '已停用', value: 'INACTIVE' },
              ]}
            />
            <Checkbox checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)}>
              仅看已删除
            </Checkbox>
            {viewMode !== 'collection' && (
              <Button
                size="middle"
                type={advFilterOpen || activeAdvConditions.length > 0 ? 'primary' : 'default'}
                ghost={advFilterOpen || activeAdvConditions.length > 0}
                icon={<FilterOutlined />}
                onClick={handleToggleAdvFilter}
              >
                高级筛选
                {activeAdvConditions.length > 0 ? ` (${activeAdvConditions.length})` : ''}
              </Button>
            )}
          </Space>

          <Space>
            <Popover
              title="列展示配置"
              trigger="click"
              content={
                <div className="flex flex-col gap-1 max-h-60 overflow-y-auto">
                  <Checkbox
                    checked={!hiddenCols.includes('$MemberMuid$')}
                    onChange={(e) =>
                      setHiddenCols((prev) =>
                        e.target.checked ? prev.filter((c) => c !== '$MemberMuid$') : [...prev, '$MemberMuid$']
                      )
                    }
                  >
                    显示 $MemberMuid$
                  </Checkbox>
                  {activeEntity.attributes
                    .filter((a) => a.name !== 'Code' && a.name !== 'Name')
                    .slice(0, 7)
                    .map((a) => (
                      <Checkbox
                        key={a.name}
                        checked={!hiddenCols.includes(a.name)}
                        onChange={(e) =>
                          setHiddenCols((prev) =>
                            e.target.checked ? prev.filter((c) => c !== a.name) : [...prev, a.name]
                          )
                        }
                      >
                        {a.label} ({a.name})
                      </Checkbox>
                    ))}
                </div>
              }
            >
              <Button icon={<SettingOutlined />}>列配置</Button>
            </Popover>
            <Button
              icon={<ReloadOutlined spin={refreshing} />}
              onClick={() => {
                setRefreshing(true);
                setTimeout(() => {
                  setRefreshing(false);
                  message.success('已同步最新主数据快照');
                }, 350);
              }}
            />
            {onOpenValidation && (
              <Tooltip title="对当前实体全部有效成员运行 L1+L3 全量校验规则">
                <Button
                  icon={<SafetyCertificateOutlined />}
                  onClick={() =>
                    onOpenValidation({
                      scope: 'ENTITY',
                      modelKey,
                      version: currentVersion,
                      entityKey: activeEntity.key,
                      triggerSource: 'EXPLORER_ENTITY',
                    })
                  }
                >
                  全量校验
                </Button>
              </Tooltip>
            )}
            <Button icon={<DownloadOutlined />} onClick={handleExportCsv}>
              导出
            </Button>
            <Tooltip title={isReadOnly ? readOnlyReason : '新增实体成员'}>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                disabled={isReadOnly}
                onClick={() => openDrawer('create')}
              >
                新建成员
              </Button>
            </Tooltip>
          </Space>
        </div>

        {/* 高级筛选多条件面板 */}
        {viewMode !== 'collection' && advFilterOpen && (
          <div className="mb-2.5 p-2.5 bg-gray-50 border border-gray-200 rounded shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 pb-1.5 border-b border-gray-200">
              <Space size={10} wrap>
                <span className="text-xs font-semibold text-gray-700 flex items-center gap-1">
                  <FilterOutlined className="text-blue-600" />
                  自定义筛选条件 ({filterTargetEntity.cnName.split(' (')[0]})
                </span>
                <Radio.Group
                  size="small"
                  optionType="button"
                  value={advFilterLogic}
                  onChange={(e) => setAdvFilterLogic(e.target.value)}
                  options={[
                    { label: '满足全部 (且)', value: 'AND' },
                    { label: '满足任一 (或)', value: 'OR' },
                  ]}
                />
                <span className="text-[11px] text-gray-400">
                  已生效 {activeAdvConditions.length} 条，匹配 {viewMode === 'derived' ? dhFilteredRecords.length : filteredRecords.length} 条记录
                </span>
              </Space>
              <Space size={6}>
                <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={handleAddAdvCondition}>
                  添加条件
                </Button>
                {advConditions.length > 0 && (
                  <Button
                    size="small"
                    onClick={() => setAdvConditions([])}
                  >
                    清空条件
                  </Button>
                )}
                <Button size="small" type="text" onClick={() => setAdvFilterOpen(false)}>
                  收起
                </Button>
              </Space>
            </div>

            {advConditions.length === 0 ? (
              <div className="text-xs text-gray-400 py-1.5 flex items-center justify-between">
                <span>暂无自定义筛选条件，点击右上角「添加条件」开始组合筛选</span>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto pr-1">
                {advConditions.map((cond, idx) => {
                  const fMeta = filterFieldMetaMap[cond.field];
                  const opOptions = getOperatorsForFieldType(fMeta?.fieldType || 'text', fMeta?.encrypted);
                  return (
                    <div key={cond.id} className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-gray-400 w-10 text-right shrink-0 font-mono">
                        {idx === 0 ? '当' : advFilterLogic === 'AND' ? '且' : '或'}
                      </span>
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        style={{ width: 200 }}
                        value={cond.field}
                        onChange={(val) => handleUpdateAdvCondition(cond.id, { field: val })}
                        options={filterFieldMetas.map((f) => ({
                          label: `${f.label} (${f.name})`,
                          value: f.name,
                        }))}
                      />
                      <Select
                        size="small"
                        style={{ width: 155 }}
                        value={cond.operator}
                        onChange={(val) =>
                          handleUpdateAdvCondition(cond.id, {
                            operator: val as AdvFilterOperator,
                            value:
                              val === 'isEmpty' || val === 'isNotEmpty' ? undefined : cond.value,
                          })
                        }
                        options={opOptions}
                      />
                      {renderAdvValueControl(cond)}
                      <Button
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleRemoveAdvCondition(cond.id)}
                        title="删除此条件"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 收起后的已激活高级筛选摘要条 */}
        {viewMode !== 'collection' && !advFilterOpen && activeAdvConditions.length > 0 && (
          <div className="mb-2 px-2.5 py-1 bg-gray-50 border border-gray-200 rounded flex flex-wrap items-center justify-between gap-1.5 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-gray-500 flex items-center gap-1">
                <FilterOutlined />
                已筛选 ({advFilterLogic === 'AND' ? '且' : '或'}):
              </span>
              {activeAdvConditions.map((cond) => {
                const fMeta = filterFieldMetaMap[cond.field];
                const opLabel = getAdvOperatorLabel(cond.operator, fMeta?.fieldType);
                const valText =
                  cond.operator === 'isEmpty' || cond.operator === 'isNotEmpty'
                    ? ''
                    : ` "${String(cond.value)}"`;
                return (
                  <Tag
                    key={cond.id}
                    closable
                    closeIcon={<CloseOutlined />}
                    onClose={() => handleRemoveAdvCondition(cond.id)}
                    className="m-0 text-xs"
                  >
                    {fMeta?.label || cond.field} {opLabel}
                    {valText}
                  </Tag>
                );
              })}
            </div>
            <Space size={4}>
              <Button size="small" type="link" className="p-0 h-auto text-xs" onClick={() => setAdvFilterOpen(true)}>
                编辑条件
              </Button>
              <Button size="small" type="link" danger className="p-0 h-auto text-xs" onClick={() => setAdvConditions([])}>
                清空
              </Button>
            </Space>
          </div>
        )}

        {/* 多选批量操作栏 */}
        {selectedRowKeys.length > 0 && viewMode === 'grid' && (
          <div className="mb-2 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded flex items-center justify-between">
            <span className="text-xs text-blue-800">
              已选中 <b>{selectedRowKeys.length}</b> 条主数据记录
            </span>
            <Space size={8}>
              {onOpenValidation && !showDeleted && (
                <Button
                  size="small"
                  type="primary"
                  ghost
                  icon={<SafetyCertificateOutlined />}
                  onClick={() =>
                    onOpenValidation({
                      scope: 'MEMBERS',
                      modelKey,
                      version: currentVersion,
                      entityKey: activeEntity.key,
                      memberMuids: selectedRowKeys.map(String),
                      triggerSource: 'EXPLORER_BATCH',
                    })
                  }
                >
                  批量重验
                </Button>
              )}
              {!showDeleted ? (
                <>
                  <Button size="small" disabled={isReadOnly} onClick={() => handleBatchToggleActiveStatus(true)}>
                    批量启用
                  </Button>
                  <Button size="small" disabled={isReadOnly} onClick={() => handleBatchToggleActiveStatus(false)}>
                    批量停用
                  </Button>
                  <Button size="small" danger disabled={isReadOnly} onClick={() => handleBatchToggleDelete(false)}>
                    批量软删除
                  </Button>
                </>
              ) : (
                <Button size="small" disabled={isReadOnly} onClick={() => handleBatchToggleDelete(true)}>
                  批量恢复
                </Button>
              )}
              <Button size="small" onClick={handleExportCsv}>批量导出 CSV</Button>
              <Button size="small" type="link" onClick={() => setSelectedRowKeys([])}>取消选择</Button>
            </Space>
          </div>
        )}

        {/* 内容主区域 */}
        {viewMode === 'grid' && (
          <Table<MemberRecord>
            className="mdm-member-grid"
            rowKey="$MemberMuid$"
            size="small"
            columns={columns}
            dataSource={filteredRecords}
            scroll={{ x: 1100, y: '100%' }}
            rowSelection={{
              selectedRowKeys,
              onChange: setSelectedRowKeys,
            }}
            pagination={{
              defaultPageSize: 15,
              showSizeChanger: true,
              showTotal: (t) => `共 ${t} 条记录`,
            }}
          />
        )}

        {viewMode === 'derived' && (
          <div className="flex-1 min-h-0 flex gap-3 overflow-hidden">
            {/* 左侧子面板：派生层级多维树 */}
            <div className="w-80 shrink-0 border border-gray-200 rounded p-2.5 flex flex-col bg-gray-50/70 overflow-hidden">
              <div className="mb-2 pb-2 border-b border-gray-200">
                <div className="text-[11px] text-gray-500 mb-1 font-medium">选择派生层级 (MDS 规范):</div>
                <Select
                  size="small"
                  className="w-full"
                  value={activeDh?.id}
                  onChange={(id) => {
                    setSelectedDhId(id);
                    setSelectedDhNode(null);
                  }}
                  options={availableHierarchies.map((dh) => ({
                    label: dh.name,
                    value: dh.id,
                  }))}
                />
                {activeDh && (
                  <div className="text-[10px] text-gray-400 mt-1.5 line-clamp-1">
                    流动链条: {activeDh.levels.map((l) => l.displayName || l.entityKey).join(' ➔ ')}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between mb-1.5 px-0.5">
                <span className="font-semibold text-xs text-gray-700">层级多维分类树</span>
                {selectedDhNode && (
                  <Button
                    size="small"
                    type="link"
                    className="p-0 text-xs font-normal"
                    onClick={() => setSelectedDhNode(null)}
                  >
                    重置全部
                  </Button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto bg-white p-2 rounded border border-gray-100">
                {derivedTreeData.length > 0 ? (
                  <Tree
                    showLine
                    defaultExpandAll
                    selectedKeys={selectedDhNode ? [selectedDhNode.key] : []}
                    treeData={derivedTreeData}
                    onSelect={(keys, info) => {
                      if (keys.length === 0) {
                        setSelectedDhNode(null);
                        return;
                      }
                      const node = info.node as any;
                      setSelectedDhNode({
                        key: String(node.key),
                        level: node.levelIndex,
                        code: node.code,
                        name: node.name,
                        entityKey: node.entityKey,
                        isLeaf: !!node.isLeaf,
                        leafCodes: node.leafCodes || (node.code ? [node.code] : []),
                      });
                    }}
                  />
                ) : (
                  <div className="text-center py-8 text-gray-400 text-xs">
                    当前模型暂无已配置的派生层级，请在模型管理中创建
                  </div>
                )}
              </div>
            </div>

            {/* 右侧子面板：选定层级节点对应的成员记录表 */}
            <div className="flex-1 min-w-0 flex flex-col overflow-hidden border border-gray-200 rounded p-2.5 bg-white">
              <div className="flex items-center justify-between mb-2 pb-2 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500">当前层级下钻定位:</span>
                  {selectedDhNode ? (
                    <Space size={4}>
                      <Tag color={selectedDhNode.isLeaf ? 'purple' : 'blue'}>
                        {selectedDhNode.name} ({selectedDhNode.code})
                      </Tag>
                      <Tag color="default">
                        {selectedDhNode.isLeaf
                          ? '单条成员记录'
                          : `聚合下级 ${selectedDhNode.leafCodes?.length || 0} 个主数据成员`}
                      </Tag>
                    </Space>
                  ) : (
                    <Tag color="blue">当前层级全量主数据记录 ({dhLeafAllRecords.length})</Tag>
                  )}
                </div>
                <Tag color="cyan">末级主实体: {dhLeafEntity.cnName.split(' (')[0]}</Tag>
              </div>

              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <Table<MemberRecord>
                  className="mdm-member-grid"
                  rowKey="$MemberMuid$"
                  size="small"
                  columns={dhColumns}
                  dataSource={dhFilteredRecords}
                  scroll={{ x: 1000, y: '100%' }}
                  pagination={{
                    defaultPageSize: 15,
                    showSizeChanger: true,
                    showTotal: (t) => `当前层级筛选出 ${t} 条成员记录`,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {viewMode === 'collection' && (
          <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
            {/* 顶栏上下文 */}
            <div className="flex items-center justify-between pb-2 border-b border-gray-200 shrink-0">
              <div className="flex items-center gap-2">
                <TagsOutlined className="text-blue-600 text-base" />
                <span className="font-bold text-sm text-gray-800">
                  {activeEntity.cnName.split(' (')[0]} 实体 集合
                </span>
                <Tag color="blue">{currentEntityCollections.length} 个集合</Tag>
              </div>
              <div className="text-xs text-gray-400">
                遵循 SQL Server MDS 集合规范 (tbl_{activeEntity.key}_CN / tbl_{activeEntity.key}_CM)
              </div>
            </div>

            {/* 双栏工作台 */}
            <div className="flex-1 min-h-0 flex gap-3 overflow-hidden">
              {/* 左栏：集合列表大纲 (MDS _CN 集合管理) */}
              <div className="w-[420px] shrink-0 border border-gray-200 rounded p-2.5 flex flex-col bg-gray-50/70 overflow-hidden">
                {/* 顶部操作工具栏 (参考截图) */}
                <div className="flex items-center justify-between mb-2 pb-2 border-b border-gray-200">
                  <Space size={4}>
                    <Button
                      size="small"
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleOpenAddCol}
                    >
                      添加集合
                    </Button>
                    <Button
                      size="small"
                      disabled={!activeCollection}
                      icon={<EditOutlined />}
                      onClick={handleOpenEditCol}
                    >
                      编辑
                    </Button>
                    <Popconfirm
                      title="删除集合"
                      description={`确认删除集合「${activeCollection?.name}」吗？其成员关系也将同步移除。`}
                      okText="删除"
                      cancelText="取消"
                      disabled={!activeCollection}
                      okButtonProps={{ danger: true }}
                      onConfirm={() => activeCollection && handleDeleteCol(activeCollection.id)}
                    >
                      <Button
                        size="small"
                        danger
                        disabled={!activeCollection}
                        icon={<DeleteOutlined />}
                      >
                        删除集合
                      </Button>
                    </Popconfirm>
                  </Space>
                  <Button
                    size="small"
                    icon={<FileExcelOutlined className="text-green-600" />}
                    onClick={handleExportCollections}
                  >
                    Excel
                  </Button>
                </div>

                {/* 集合表格 */}
                <div className="flex-1 overflow-y-auto bg-white rounded border border-gray-100">
                  <Table<MdsCollectionDef>
                    size="small"
                    rowKey="id"
                    pagination={false}
                    dataSource={currentEntityCollections}
                    onRow={(rec) => ({
                      onClick: () => setSelectedColId(rec.id),
                      className: `cursor-pointer transition-colors ${
                        rec.id === activeCollection?.id
                          ? 'bg-blue-50 font-medium'
                          : 'hover:bg-gray-50'
                      }`,
                    })}
                    columns={[
                      {
                        title: 'Name',
                        dataIndex: 'name',
                        width: 140,
                        render: (v) => (
                          <span className="font-semibold text-gray-800">{v}</span>
                        ),
                      },
                      {
                        title: 'Code',
                        dataIndex: 'code',
                        width: 80,
                        render: (v) => (
                          <span className="font-mono text-blue-600 font-bold">{v}</span>
                        ),
                      },
                      {
                        title: '成员',
                        key: 'memberCount',
                        width: 65,
                        render: (_, r) => (
                          <Tag className="m-0 text-[10px]">{r.members.length}</Tag>
                        ),
                      },
                      {
                        title: '描述',
                        dataIndex: 'description',
                        ellipsis: true,
                        render: (v) => (
                          <span className="text-xs text-gray-400">{v || '-'}</span>
                        ),
                      },
                    ]}
                  />
                </div>
              </div>

              {/* 右栏：选定集合成员维护 (MDS _CM 成员管理) */}
              <div className="flex-1 min-w-0 flex flex-col overflow-hidden border border-gray-200 rounded p-3 bg-white">
                {activeCollection ? (
                  <>
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-gray-900">
                            {activeCollection.name} Members
                          </span>
                          <Tag color="cyan">Code: {activeCollection.code}</Tag>
                          <Tag color="blue">{activeCollection.members.length} 个成员</Tag>
                        </div>
                        {activeCollection.description && (
                          <div className="text-xs text-gray-400 mt-0.5">
                            {activeCollection.description}
                          </div>
                        )}
                      </div>
                      <Button
                        size="small"
                        type="primary"
                        ghost
                        icon={<EditOutlined />}
                        onClick={handleOpenEditMembers}
                      >
                        编辑成员
                      </Button>
                    </div>

                    <div className="flex-1 overflow-y-auto">
                      <Table<MdsCollectionMember>
                        size="small"
                        rowKey="memberCode"
                        pagination={false}
                        dataSource={activeCollection.members}
                        columns={[
                          {
                            title: '名称 (Name)',
                            dataIndex: 'memberName',
                            width: 220,
                            render: (v, rec) => {
                              if (rec.childType === 3) {
                                return (
                                  <Space size={6}>
                                    <FolderOutlined className="text-purple-600" />
                                    <a
                                      className="font-semibold text-purple-700 hover:underline"
                                      onClick={() => {
                                        const targetCol = currentEntityCollections.find(
                                          (c) =>
                                            c.code === rec.memberCode ||
                                            c.name === rec.memberName.replace(' 集合', '')
                                        );
                                        if (targetCol) {
                                          setSelectedColId(targetCol.id);
                                          message.info(`已下钻跳转至子集合「${targetCol.name}」`);
                                        }
                                      }}
                                      title="点击下钻查看子集合内部构成"
                                    >
                                      {v}
                                    </a>
                                    <Tag color="default" className="text-[10px] m-0">嵌套子集</Tag>
                                  </Space>
                                );
                              }
                              return (
                                <span className="font-semibold text-blue-700">{v}</span>
                              );
                            },
                          },
                          {
                            title: '代码 (Code)',
                            dataIndex: 'memberCode',
                            width: 140,
                            render: (v) => <span className="font-mono">{v}</span>,
                          },
                          {
                            title: '类型',
                            dataIndex: 'childType',
                            width: 80,
                            render: (t) => (
                              <Tag
                                color={t === 1 ? 'default' : 'purple'}
                                className="m-0 text-[10px]"
                              >
                                {t === 1 ? '叶' : '集合'}
                              </Tag>
                            ),
                          },
                          {
                            title: '权重 (Weight)',
                            dataIndex: 'weight',
                            width: 130,
                            render: (w, rec) => (
                              <InputNumber
                                size="small"
                                step={0.01}
                                precision={2}
                                value={w}
                                style={{ width: 90 }}
                                onChange={(newWeight) =>
                                  handleUpdateMemberWeight(
                                    rec.memberCode,
                                    newWeight ?? 0
                                  )
                                }
                              />
                            ),
                          },
                          {
                            title: '操作',
                            key: 'action',
                            width: 80,
                            render: (_, rec) => (
                              <Popconfirm
                                title="移出成员"
                                description={`确认将「${rec.memberName}」从集合中移出吗？`}
                                onConfirm={() => handleRemoveMember(rec.memberCode)}
                              >
                                <Button
                                  size="small"
                                  type="text"
                                  danger
                                  icon={<DeleteOutlined />}
                                />
                              </Popconfirm>
                            ),
                          },
                        ]}
                      />
                    </div>
                  </>
                ) : (
                  <div className="text-center py-16 text-gray-400 text-xs">
                    当前实体暂无选定集合，请在左侧点击“添加集合”创建
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 右侧成员详情 / 批注 / 变更审计抽屉 */}
      <Drawer
        width={640}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={
          drawerMode === 'create'
            ? `新建 ${activeEntity.name} 成员`
            : `${editingRecord?.Code} - ${editingRecord?.Name}`
        }
        extra={
          drawerTab === 'form' && drawerMode !== 'view' && !isReadOnly ? (
            <Space>
              <Button onClick={() => setDrawerOpen(false)}>取消</Button>
              <Button type="primary" loading={saving} onClick={handleSaveMember}>
                保存并校验
              </Button>
            </Space>
          ) : null
        }
      >
        <Tabs
          activeKey={drawerTab}
          onChange={(k) => setDrawerTab(k as any)}
          items={[
            {
              key: 'form',
              label: '成员属性',
              children: (
                <Form form={form} layout="vertical" size="small">
                  <div className="grid grid-cols-2 gap-x-3">
                    <Form.Item label="成员类型" name="memberType">
                      <Select
                        disabled={isReadOnly || drawerMode === 'view'}
                        options={[
                          { label: '叶成员 (Leaf)', value: 'Leaf' },
                          { label: '父级合并节点 (Consolidated)', value: 'Consolidated' },
                        ]}
                      />
                    </Form.Item>
                    <Form.Item label="启停状态 (active_status)" name="active_status" valuePropName="checked">
                      <Switch
                        checkedChildren="启用"
                        unCheckedChildren="停用"
                        disabled={isReadOnly || drawerMode === 'view'}
                      />
                    </Form.Item>
                    {editingRecord && (
                      <Form.Item label="系统 UUID ($MemberMuid$)" className="col-span-2">
                        <Input value={editingRecord.$MemberMuid$} disabled className="font-mono text-xs" />
                      </Form.Item>
                    )}
                  </div>
                  {(['基本信息', '业务属性', '扩展属性'] as const).map((grp) => {
                    const attrs = activeEntity.attributes.filter((a) => a.group === grp);
                    if (attrs.length === 0) return null;
                    return (
                      <div key={grp} className="mb-3">
                        <div className="text-xs font-semibold text-gray-500 border-b border-gray-100 pb-1 mb-2">
                          {grp}
                        </div>
                        <div className="grid grid-cols-2 gap-x-3">
                          {attrs.map((attr) => (
                            <Form.Item
                              key={attr.name}
                              name={attr.name}
                              label={
                                <Space size={4}>
                                  <span>{attr.label}</span>
                                  <span className="text-[11px] text-gray-400 font-mono">({attr.name})</span>
                                  {attr.encrypted && (
                                    <Tooltip title="AES-256-GCM 密文落库 + 盲索引列">
                                      <Tag color="purple" className="m-0 text-[10px] px-1 leading-tight">
                                        AES
                                      </Tag>
                                    </Tooltip>
                                  )}
                                  {attr.securityLevel && attr.securityLevel !== 'PUBLIC' && (
                                    <Tag
                                      color={SECURITY_LEVEL_META[attr.securityLevel].color}
                                      className="m-0 text-[10px] px-1 leading-tight"
                                    >
                                      {SECURITY_LEVEL_META[attr.securityLevel].shortLabel}
                                    </Tag>
                                  )}
                                </Space>
                              }
                              rules={attr.required ? [{ required: true, message: `请填写${attr.label}` }] : undefined}
                            >
                              {renderFormField(attr)}
                            </Form.Item>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </Form>
              ),
            },
            {
              key: 'issues',
              label: (() => {
                const liveIssues =
                  pendingIssues ?? ((editingRecord?.$ValidationIssues$ as ValidationIssue[]) || []);
                return (
                  <span>
                    校验问题明细
                    {liveIssues.length > 0 && (
                      <Badge
                        count={liveIssues.length}
                        overflowCount={99}
                        className="ml-1"
                        style={{
                          backgroundColor: liveIssues.some((i) => i.severity === 'BLOCK')
                            ? '#ff4d4f'
                            : '#faad14',
                        }}
                      />
                    )}
                  </span>
                );
              })(),
              disabled: drawerMode === 'create' && pendingIssues === null,
              children: (() => {
                const activeIssues =
                  pendingIssues ?? ((editingRecord?.$ValidationIssues$ as ValidationIssue[]) || []);
                const blockCnt = activeIssues.filter((i) => i.severity === 'BLOCK').length;
                const warnCnt = activeIssues.filter((i) => i.severity === 'WARN').length;

                return (
                  <div className="flex flex-col gap-3">
                    {pendingIssues !== null && blockCnt > 0 && (
                      <Alert
                        type="error"
                        showIcon
                        message={`当前保存触发 ${blockCnt} 项阻断错误，已阻止入库！`}
                        description="下方展示的是本次表单未通过的全部最新规则诊断，请点击「去修改属性」修复后重新点击保存。"
                      />
                    )}

                    {lastAutoFillChanges.length > 0 && (
                      <Alert
                        type="success"
                        showIcon
                        message="模式 D · 自动清洗与默认值补齐已回写表单"
                        description={lastAutoFillChanges
                          .map((c) => `${c.field}: "${String(c.oldValue ?? '(空)')}" → "${String(c.newValue)}"`)
                          .join('；')}
                      />
                    )}

                    {/* 问题概览与立即重验控制条 */}
                    <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded">
                      <div>
                        <div className="text-xs font-semibold text-gray-800 flex items-center gap-1.5">
                          <SafetyCertificateOutlined className="text-blue-600" />
                          <span>MDS 业务规则校验台账 (对齐 Validation Issue Ledger)</span>
                        </div>
                        <div className="text-[11px] text-gray-500 mt-0.5">
                          当前{pendingIssues !== null ? '待保存表单' : '成员'}存在{' '}
                          <strong className="text-rose-600">{blockCnt}</strong> 项阻断错误，
                          <strong className="text-amber-600">{warnCnt}</strong> 项规则建议
                        </div>
                      </div>
                      <Button
                        size="small"
                        type="primary"
                        icon={<ReloadOutlined />}
                        onClick={() => {
                          const currentFormVals = form.getFieldsValue();
                          const evalTarget: MemberRecord = {
                            ...(editingRecord || {}),
                            ...currentFormVals,
                            $MemberMuid$: editingRecord?.$MemberMuid$ || 'draft-eval',
                          };
                          const activeRules = rules.filter(
                            (r) =>
                              r.modelKey === modelKey &&
                              r.entityKey === activeEntity.key &&
                              r.enabled &&
                              r.status !== 'Draft'
                          );
                          const { updatedRecord, appliedChanges } = applyAutoFillRules(
                            evalTarget,
                            activeRules,
                            activeEntity,
                            dataMap,
                            modelKey,
                            modelMeta
                          );
                          if (appliedChanges.length > 0) {
                            const patch: Record<string, any> = {};
                            appliedChanges.forEach((c) => {
                              patch[c.field] = c.newValue;
                            });
                            form.setFieldsValue(patch);
                            setLastAutoFillChanges(appliedChanges);
                          }
                          const newIssues = evaluateMemberRules(
                            updatedRecord,
                            activeRules,
                            activeEntity,
                            dataMap,
                            modelKey,
                            modelMeta
                          );
                          const statusSummary = deriveMemberValidationStatus(newIssues);

                          if (pendingIssues !== null || drawerMode === 'create') {
                            setPendingIssues(newIssues);
                          } else if (editingRecord) {
                            const updatedList = allRecords.map((r) =>
                              r.$MemberMuid$ === editingRecord.$MemberMuid$
                                ? {
                                    ...r,
                                    $ValidationStatus$: statusSummary.status,
                                    $ValidationIssues$: newIssues,
                                  }
                                : r
                            );
                            onUpdateEntityData(modelKey, activeEntity.key, updatedList);
                            setEditingRecord((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    $ValidationStatus$: statusSummary.status,
                                    $ValidationIssues$: newIssues,
                                  }
                                : null
                            );
                          }
                          if (statusSummary.blockCount === 0 && statusSummary.warnCount === 0) {
                            message.success('重验完成：已符合全部规则规范，可安全保存！');
                          } else {
                            message.info(
                              `重验完成：仍存在 ${statusSummary.blockCount} 项阻断与 ${statusSummary.warnCount} 项告警`
                            );
                          }
                        }}
                      >
                        立即重验
                      </Button>
                    </div>

                    {/* 问题列表 */}
                    {activeIssues.length === 0 ? (
                      <Alert
                        type="success"
                        showIcon
                        message="该成员已通过所有已生效业务规则检验，无违规记录。"
                      />
                    ) : (
                      <div className="flex flex-col gap-2">
                        {activeIssues.map((iss, idx) => (
                          <Card
                            key={idx}
                            size="small"
                            className={
                              iss.severity === 'BLOCK'
                                ? 'border-rose-300 bg-rose-50/50'
                                : 'border-amber-300 bg-amber-50/50'
                            }
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <Tag
                                    color={iss.severity === 'BLOCK' ? 'red' : 'warning'}
                                    className="m-0 text-xs font-semibold"
                                  >
                                    {iss.severity === 'BLOCK' ? '阻断 (BLOCK)' : '告警 (WARN)'}
                                  </Tag>
                                  {iss.dimension && DIMENSION_META[iss.dimension] && (
                                    <Tag
                                      color={DIMENSION_META[iss.dimension].color}
                                      className="m-0 text-[10px]"
                                    >
                                      {DIMENSION_META[iss.dimension].shortLabel}
                                    </Tag>
                                  )}
                                  {iss.pattern && PATTERN_META[iss.pattern] && (
                                    <Tag className="m-0 text-[10px]">
                                      {PATTERN_META[iss.pattern].code}
                                    </Tag>
                                  )}
                                  <span className="font-bold text-xs text-gray-900">
                                    {iss.ruleName}
                                  </span>
                                  <Tag className="m-0 text-[10px] text-gray-500">
                                    {iss.granularity === 'cross-entity'
                                      ? '跨实体'
                                      : iss.granularity === 'cross-attribute'
                                        ? '跨属性'
                                        : '单属性'}
                                  </Tag>
                                </div>
                                <div className="text-xs text-rose-700 font-medium mt-1">
                                  {iss.message}
                                </div>
                              </div>
                              <Button
                                size="small"
                                type="link"
                                className="p-0 text-xs text-blue-600 shrink-0"
                                onClick={() => setDrawerTab('form')}
                              >
                                去修改属性 &gt;
                              </Button>
                            </div>

                            <Divider className="my-1.5" />

                            <div className="grid grid-cols-2 gap-2 text-[11px] text-gray-600">
                              <div>
                                关联校验字段：<code>{iss.field}</code>
                              </div>
                              <div>
                                当前记录值：
                                <span className="font-mono bg-white px-1 py-0.5 rounded border border-gray-200">
                                  {String(iss.currentValue ?? '(空值)')}
                                </span>
                              </div>
                              <div>
                                规则 ID：<span className="font-mono text-gray-400">{iss.ruleId}</span>
                              </div>
                              <div>
                                检测时机：<span>{iss.testedAt || '保存前拦截'}</span>
                              </div>
                            </div>
                          </Card>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })(),
            },
            {
              key: 'annotations',
              label: `成员批注 (${memberAnnotations.length})`,
              disabled: drawerMode === 'create',
              children: (
                <div className="flex flex-col gap-3">
                  <div className="flex gap-2">
                    <Input.TextArea
                      rows={2}
                      placeholder="输入业务备注、治理说明或审批批注..."
                      value={newAnnotationText}
                      onChange={(e) => setNewAnnotationText(e.target.value)}
                    />
                    <Button
                      type="primary"
                      onClick={() => {
                        if (!newAnnotationText.trim() || !editingRecord) return;
                        onAddAnnotation({
                          id: `ann-${Date.now()}`,
                          memberCode: editingRecord.Code,
                          author: '张明远',
                          role: '数据治理负责人',
                          content: newAnnotationText.trim(),
                          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
                          tag: '业务备注',
                        });
                        setNewAnnotationText('');
                        message.success('批注已记录');
                      }}
                    >
                      添加批注
                    </Button>
                  </div>
                  <Timeline
                    className="mt-2"
                    items={
                      memberAnnotations.length > 0
                        ? memberAnnotations.map((a) => ({
                            children: (
                              <div>
                                <div className="flex items-center gap-2 text-xs text-gray-500">
                                  <span className="font-semibold text-gray-800">{a.author}</span>
                                  <Tag className="m-0 text-[10px]">{a.role}</Tag>
                                  {a.tag && <Tag color="blue" className="m-0 text-[10px]">{a.tag}</Tag>}
                                  <span>{a.timestamp}</span>
                                </div>
                                <div className="mt-1 text-sm text-gray-700">{a.content}</div>
                              </div>
                            ),
                          }))
                        : [{ children: <Text type="secondary">暂无批注记录</Text> }]
                    }
                  />
                </div>
              ),
            },
            {
              key: 'history',
              label: `变更审计 (${memberTransactions.length})`,
              disabled: drawerMode === 'create',
              children: (
                <div className="flex flex-col gap-3">
                  {memberTransactions.length === 0 ? (
                    <Alert type="info" showIcon message="当前成员暂无历史变更流水" />
                  ) : (
                    memberTransactions.map((tx) => (
                      <Card
                        key={tx.id}
                        size="small"
                        title={
                          <Space>
                            <Tag color={tx.action === 'CREATE' ? 'green' : tx.action === 'SOFT_DELETE' ? 'red' : tx.action === 'AUTO_FILL' ? 'purple' : 'blue'}>
                              {tx.action}
                            </Tag>
                            <span className="text-xs font-mono">Rev #{tx.revisionId}</span>
                            <span className="text-xs text-gray-500">{tx.timestamp}</span>
                          </Space>
                        }
                        extra={
                          <Tooltip title="回滚需经数据治理委员会审批确认">
                            <Button
                              size="small"
                              icon={<RollbackOutlined />}
                              disabled={isReadOnly}
                              onClick={() =>
                                Modal.confirm({
                                  title: '敏感操作回滚确认',
                                  content: `确认将 ${tx.memberCode} 回滚至修订号 #${tx.revisionId} 之前的快照吗？该操作将生成新的审计流水。`,
                                  onOk: () => message.success(`已提交 ${tx.memberCode} 回滚工单`),
                                })
                              }
                            >
                              回滚
                            </Button>
                          </Tooltip>
                        }
                      >
                        <div className="text-xs text-gray-500 mb-2">操作人：{tx.operator}</div>
                        <Descriptions size="small" column={1} bordered>
                          {tx.diffs.map((d) => {
                            const diffAttr = activeEntity.attributes.find((a) => a.name === d.field);
                            const diffMasked =
                              diffAttr && shouldMaskAttributeForRole(activeEntity.key, diffAttr, currentRole);
                            const maskRule = diffAttr ? resolveEffectiveMaskRule(diffAttr) : 'amount';
                            const oldDisp =
                              diffMasked && d.oldValue !== '(空)'
                                ? maskValueByRule(d.oldValue, maskRule)
                                : d.oldValue;
                            const newDisp =
                              diffMasked && d.newValue !== '(空)'
                                ? maskValueByRule(d.newValue, maskRule)
                                : d.newValue;
                            return (
                              <Descriptions.Item
                                key={d.field}
                                label={
                                  <Space size={4}>
                                    <span>{`${d.label} (${d.field})`}</span>
                                    {diffMasked && (
                                      <Tag color="magenta" className="m-0 text-[10px]">
                                        已脱敏
                                      </Tag>
                                    )}
                                  </Space>
                                }
                              >
                                <Space>
                                  <span className="diff-old">{oldDisp}</span>
                                  <span>→</span>
                                  <span className="diff-new">{newDisp}</span>
                                </Space>
                              </Descriptions.Item>
                            );
                          })}
                        </Descriptions>
                      </Card>
                    ))
                  )}
                </div>
              ),
            },
          ]}
        />
      </Drawer>

      {/* ===================== 模态弹窗：新建 / 编辑集合 ===================== */}
      <Modal
        title={
          colModalMode === 'add'
            ? `向「${activeEntity.cnName.split(' (')[0]}」添加集合`
            : `编辑集合「${activeCollection?.name}」基本信息`
        }
        open={colModalOpen}
        onCancel={() => setColModalOpen(false)}
        onOk={handleSaveCol}
        okText={colModalMode === 'add' ? '立即创建' : '保存修改'}
        width={480}
      >
        <Form form={colForm} layout="vertical" size="small" className="mt-2">
          <Form.Item
            name="name"
            label="集合名称 (Name)"
            rules={[{ required: true, message: '请输入集合名称' }]}
          >
            <Input placeholder="例如: Asian, Europe, 核心备货目录" />
          </Form.Item>
          <Form.Item
            name="code"
            label="集合代码 (Code)"
            rules={[{ required: true, message: '请输入集合代码' }]}
          >
            <Input placeholder="例如: 1, 2, ASIAN" />
          </Form.Item>
          <Form.Item name="description" label="描述说明 (Description)">
            <Input.TextArea rows={2} placeholder="输入该业务集合的用途或说明..." />
          </Form.Item>
          <Form.Item name="owner" label="负责人 (Owner)">
            <Input placeholder="例如: 张明远" />
          </Form.Item>
        </Form>
      </Modal>

      {/* ===================== 模态弹窗：编辑集合成员 (穿梭选择) ===================== */}
      <Modal
        title={`编辑集合「${activeCollection?.name}」成员清单`}
        open={colMemberModalOpen}
        onCancel={() => setColMemberModalOpen(false)}
        onOk={handleSaveMembers}
        okText="保存成员清单"
        width={680}
      >
        <div className="py-2">
          <div className="text-xs text-gray-500 mb-2">
            从当前实体「{activeEntity.cnName.split(' (')[0]}」选择叶子成员或同实体其他集合（支持集合嵌套，已自动排除闭环）：
          </div>
          <Transfer
            dataSource={[
              // 1. 同实体的其他集合 (可作为嵌套子集合)
              ...currentEntityCollections
                .filter(
                  (c) =>
                    activeCollection &&
                    c.id !== activeCollection.id &&
                    !wouldCreateCycle(activeCollection.code, c.code, currentEntityCollections)
                )
                .map((c) => ({
                  key: `col:${c.code}`,
                  title: `【子集合】${c.name} (${c.code}) - 含 ${c.members.length} 成员`,
                  description: `集合 ${c.code}`,
                })),
              // 2. 当前实体的叶子主数据记录
              ...allRecords.map((r) => ({
                key: `leaf:${r.Code}`,
                title: `${r.Name} (${r.Code})`,
                description: r.Code,
              })),
            ]}
            titles={['待选记录 / 子集合', '集合已选构成']}
            targetKeys={targetMemberKeys}
            onChange={(nextKeys) => setTargetMemberKeys(nextKeys as string[])}
            render={(item) => (
              <Space size={4}>
                {item.key.startsWith('col:') ? (
                  <Tag color="purple" className="m-0 text-[10px]">集合</Tag>
                ) : (
                  <Tag color="default" className="m-0 text-[10px]">叶</Tag>
                )}
                <span className="text-xs">{item.title}</span>
              </Space>
            )}
            showSearch
            filterOption={(inputValue, item) =>
              (item.title || '').toLowerCase().includes(inputValue.toLowerCase())
            }
            listStyle={{ width: 300, height: 360 }}
          />
        </div>
      </Modal>
    </div>
  );
};
