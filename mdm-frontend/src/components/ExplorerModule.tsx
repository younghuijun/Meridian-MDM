import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  Spin,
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
import type { MenuProps } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { DataNode } from 'antd/es/tree';
import {
  BranchesOutlined,
  CheckCircleOutlined,
  CloseOutlined,
  CommentOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  DownOutlined,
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
import { MODEL_META } from '../data/mdmStore';
import type {
  AnnotationItem,
  AttributeDef,
  BusinessRule,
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
import { canRoleRevealField } from '../utils/securityMask';
import {
  AutoFillChange,
  DIMENSION_META,
  PATTERN_META,
  ValidationIssue,
} from '../utils/ruleEngine';
import {
  explorerApi,
  type AdvConditionDto,
  type DerivedTreeNode,
  type MemberOption,
  type MemberQueryRequest,
} from '../api/explorerApi';
import { modelingApi } from '../api/modelingApi';
import { ruleApi } from '../api/ruleApi';

const { Text } = Typography;

interface ExplorerModuleProps {
  models?: Record<string, ModelMeta>;
  modelKey: ModelKey;
  currentVersion: MdmVersion;
  dataMap?: Record<ModelKey, Record<string, MemberRecord[]>>;
  onUpdateEntityData?: (modelKey: ModelKey, entityKey: string, records: MemberRecord[]) => void;
  annotations?: AnnotationItem[];
  onAddAnnotation?: (item: AnnotationItem) => void;
  transactions?: TransactionRecord[];
  onAddTransaction?: (tx: TransactionRecord) => void;
  collections?: MdsCollectionDef[];
  onUpdateCollections?: React.Dispatch<React.SetStateAction<MdsCollectionDef[]>>;
  rules?: BusinessRule[];
  onOpenValidation?: (req: ValidationLaunchRequest) => void;
  onDataMutated?: () => void;
  explorerFocusRequest?: {
    id: number;
    entityKey: string;
    validationFilter?: string;
    memberCode?: string;
  } | null;
  onConsumeFocusRequest?: () => void;
  validationRefreshToken?: number;
  currentUser?: UserItem;
  currentRole?: RoleItem;
  securityContextToken?: number;
  onAuditLogged?: () => void;
}

function formatNumberValue(val: any, precision: number = 2, maskFormat?: string): string {
  const num = Number(val);
  if (isNaN(num)) return String(val);

  const isNegative = num < 0;
  const absNum = Math.abs(num);
  const fixedStr = absNum.toFixed(precision);
  const [intPart, decPart] = fixedStr.split('.');

  const useComma = maskFormat
    ? maskFormat.includes('#,###') || maskFormat.includes('###,###')
    : true;

  const formattedInt = useComma
    ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    : intPart;

  const resultBody = precision > 0 && decPart ? `${formattedInt}.${decPart}` : formattedInt;
  const useParentheses = maskFormat && maskFormat.startsWith('(') && maskFormat.endsWith(')');

  if (isNegative) {
    return useParentheses ? `(${resultBody})` : `-${resultBody}`;
  }
  return resultBody;
}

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

const ADV_OP_TO_BACKEND: Record<AdvFilterOperator, string> = {
  eq: 'eq',
  neq: 'neq',
  contains: 'contains',
  notContains: 'not_contains',
  startsWith: 'starts_with',
  endsWith: 'ends_with',
  gt: 'gt',
  gte: 'gte',
  lt: 'lt',
  lte: 'lte',
  isEmpty: 'is_empty',
  isNotEmpty: 'not_empty',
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
  fieldType: AdvFilterFieldType
): { label: string; value: AdvFilterOperator }[] => {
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

const getDefaultOperatorForType = (fieldType: AdvFilterFieldType): AdvFilterOperator => {
  if (fieldType === 'text') return 'contains';
  return 'eq';
};

const isConditionActive = (cond: AdvFilterCondition): boolean => {
  if (!cond.field) return false;
  if (cond.operator === 'isEmpty' || cond.operator === 'isNotEmpty') return true;
  if (cond.value === null || cond.value === undefined) return false;
  return String(cond.value).trim() !== '';
};

interface SystemColDef {
  key: string;
  label: string;
  title: string;
  width: number;
  defaultVisible?: boolean;
  sortable?: boolean;
}

const SYSTEM_COL_DEFS: SystemColDef[] = [
  { key: '$MemberMuid$', label: '成员 UUID ($MemberMuid$)', title: '$MemberMuid$', width: 190, sortable: true },
  { key: '$VersionId$', label: '版本 ID ($VersionId$)', title: '版本 ID', width: 130, sortable: true },
  { key: '$InputStatus$', label: '录入状态 ($InputStatus$)', title: '录入状态', width: 105, sortable: true },
  { key: '$RevisionId$', label: '修订号 ($RevisionId$)', title: '修订号', width: 96, defaultVisible: true, sortable: true },
  { key: 'memberType', label: '成员类型 (memberType)', title: '成员类型', width: 120, sortable: true },
  { key: 'isDeleted', label: '删除标记 (isDeleted)', title: '删除标记', width: 100, sortable: true },
  { key: '$CreatedBy$', label: '创建人 ($CreatedBy$)', title: '创建人', width: 110, sortable: true },
  { key: '$CreatedAt$', label: '创建时间 ($CreatedAt$)', title: '创建时间', width: 160, sortable: true },
  { key: '$UpdatedBy$', label: '更新人 ($UpdatedBy$)', title: '更新人', width: 110, sortable: true },
  { key: '$UpdatedAt$', label: '更新时间 ($UpdatedAt$)', title: '更新时间', width: 160, sortable: true },
  { key: '$AnnotationCount$', label: '批注数 ($AnnotationCount$)', title: '批注数', width: 92, sortable: false },
];

const DEFAULT_HIDDEN_SYS_COLS = SYSTEM_COL_DEFS.filter((c) => !c.defaultVisible).map((c) => c.key);

const buildSystemColumns = (
  hiddenCols: string[],
  sortField: string | undefined,
  sortOrder: string | undefined
): ColumnsType<MemberRecord> => {
  const cols: ColumnsType<MemberRecord> = [];
  SYSTEM_COL_DEFS.forEach((def) => {
    if (hiddenCols.includes(def.key)) return;
    const sortProps = def.sortable
      ? {
          sorter: true,
          sortOrder:
            sortField === def.key
              ? ((sortOrder === 'desc' ? 'descend' : 'ascend') as 'ascend' | 'descend')
              : null,
        }
      : {};
    if (def.key === '$RevisionId$') {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        ...sortProps,
        render: (v) => <span className="font-mono text-xs text-gray-500">#{v ?? '-'}</span>,
      });
    } else if (def.key === '$MemberMuid$') {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        ellipsis: true,
        ...sortProps,
        render: (v) => <span className="font-mono text-xs text-gray-400">{v || '-'}</span>,
      });
    } else if (def.key === '$VersionId$') {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        ellipsis: true,
        ...sortProps,
        render: (v) => <span className="font-mono text-xs text-gray-500">{v || '-'}</span>,
      });
    } else if (def.key === '$InputStatus$') {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        ...sortProps,
        render: (v) => (v ? <Tag className="m-0">{String(v)}</Tag> : <Text type="secondary">-</Text>),
      });
    } else if (def.key === 'memberType') {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        ...sortProps,
        render: (v) => (
          <Tag color={v === 'Consolidated' ? 'purple' : 'default'} className="m-0">
            {v === 'Consolidated' ? '父成员' : '叶成员'}
          </Tag>
        ),
      });
    } else if (def.key === 'isDeleted') {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        ...sortProps,
        render: (v) => (
          <Tag color={v ? 'red' : 'green'} className="m-0">
            {v ? '已删除' : '正常'}
          </Tag>
        ),
      });
    } else if (def.key === '$CreatedAt$' || def.key === '$UpdatedAt$') {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        ...sortProps,
        render: (v) => <span className="font-mono text-xs text-gray-500">{v || '-'}</span>,
      });
    } else if (def.key === '$AnnotationCount$') {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        align: 'right',
        render: (v) => <span className="font-mono text-xs text-gray-500">{v ?? 0}</span>,
      });
    } else {
      cols.push({
        title: def.title,
        dataIndex: def.key,
        key: def.key,
        width: def.width,
        ellipsis: true,
        ...sortProps,
        render: (v) => <span className="text-xs text-gray-600">{v || '-'}</span>,
      });
    }
  });
  return cols;
};

export const ExplorerModule: React.FC<ExplorerModuleProps> = ({
  models,
  modelKey,
  currentVersion,
  onOpenValidation,
  onDataMutated,
  explorerFocusRequest,
  onConsumeFocusRequest,
  validationRefreshToken,
  currentUser,
  currentRole,
  securityContextToken,
  onAuditLogged,
}) => {
  const canRevealSensitive = canRoleRevealField(currentRole);
  const [revealedMap, setRevealedMap] = useState<Record<string, string>>({});
  const [revealingKey, setRevealingKey] = useState<string | null>(null);

  const handleToggleReveal = async (
    targetEntityKey: string,
    record: MemberRecord,
    fieldName: string
  ) => {
    const cacheKey = `${targetEntityKey}:${record.Code}:${fieldName}`;
    if (revealedMap[cacheKey] !== undefined) {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[cacheKey];
        return next;
      });
      return;
    }
    setRevealingKey(cacheKey);
    try {
      const res = await explorerApi.revealField(modelKey, targetEntityKey, record.Code, {
        versionId: currentVersion.id,
        fieldName,
        reason: `用户 ${currentUser?.displayName || '当前用户'} 在主数据浏览器单次揭秘查看`,
      });
      setRevealedMap((prev) => ({
        ...prev,
        [cacheKey]: res.plainValue !== null && res.plainValue !== undefined ? String(res.plainValue) : '',
      }));
      message.success(`已单次揭秘 ${fieldName} 明文，并写入 UNMASK_VIEW 审计日志`);
      onAuditLogged?.();
    } catch (err: any) {
      message.error(`揭秘失败：${err?.message || '无权查看明文 (缺少 unmask_view 权限)'}`);
    } finally {
      setRevealingKey(null);
    }
  };
  const modelMeta =
    (models && models[modelKey]) ||
    MODEL_META[modelKey] ||
    (models && Object.values(models)[0]) ||
    MODEL_META.Product;
  const defaultEntity = modelMeta?.entities?.[0]?.entityKey || 'Product';
  const [selectedEntityKey, setSelectedEntityKey] = useState<string>(defaultEntity);
  const activeEntityKey = modelMeta.entities.some((e) => e.entityKey === selectedEntityKey)
    ? selectedEntityKey
    : defaultEntity;
  const activeEntity =
    modelMeta.entities.find((e) => e.entityKey === activeEntityKey) || modelMeta.entities[0];

  const isReadOnly = currentVersion.status !== 'Open';
  const readOnlyReason =
    currentVersion.status === 'Locked'
      ? '当前版本已锁定 (Locked)，仅允许查看与审计'
      : '当前版本已封版归档 (Committed)，永久只读不可修改';

  const [viewMode, setViewMode] = useState<'grid' | 'derived' | 'collection'>('grid');
  const [siderCollapsed, setSiderCollapsed] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [debouncedSearchText, setDebouncedSearchText] = useState('');
  const [validationFilter, setValidationFilter] = useState<string>('ALL');
  const [activeStatusFilter, setActiveStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [showDeleted, setShowDeleted] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [selectingAll, setSelectingAll] = useState(false);
  const [hiddenCols, setHiddenCols] = useState<string[]>(DEFAULT_HIDDEN_SYS_COLS);

  // 表格分页、排序、数据状态（成员列表模式）
  const [gridRecords, setGridRecords] = useState<MemberRecord[]>([]);
  const [gridTotal, setGridTotal] = useState(0);
  const [gridPage, setGridPage] = useState(1);
  const [gridPageSize, setGridPageSize] = useState(15);
  const [gridSortField, setGridSortField] = useState<string | undefined>(undefined);
  const [gridSortOrder, setGridSortOrder] = useState<string | undefined>(undefined);
  const [gridLoading, setGridLoading] = useState(false);

  // 派生层级状态
  const availableHierarchies = modelMeta.derivedHierarchies || [];
  const [selectedDhId, setSelectedDhId] = useState<string>(availableHierarchies[0]?.id || '');
  useEffect(() => {
    if (!availableHierarchies.some((h) => h.id === selectedDhId)) {
      setSelectedDhId(availableHierarchies[0]?.id || '');
      setSelectedDhNode(null);
    }
  }, [modelKey, availableHierarchies, selectedDhId]);

  const [selectedDhNode, setSelectedDhNode] = useState<{
    key: string;
    level?: number;
    code?: string;
    name?: string;
    entityKey?: string;
    isLeaf?: boolean;
    leafCodes?: string[];
  } | null>(null);
  const [dhTreeRawNodes, setDhTreeRawNodes] = useState<DerivedTreeNode[]>([]);
  const [dhTreeLoading, setDhTreeLoading] = useState(false);
  const [dhRecords, setDhRecords] = useState<MemberRecord[]>([]);
  const [dhTotal, setDhTotal] = useState(0);
  const [dhPage, setDhPage] = useState(1);
  const [dhPageSize, setDhPageSize] = useState(15);
  const [dhSortField, setDhSortField] = useState<string | undefined>(undefined);
  const [dhSortOrder, setDhSortOrder] = useState<string | undefined>(undefined);
  const [dhLoading, setDhLoading] = useState(false);

  // MDS 集合管理状态
  const [currentEntityCollections, setCurrentEntityCollections] = useState<MdsCollectionDef[]>([]);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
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
  const [colCandidateLeaves, setColCandidateLeaves] = useState<MemberOption[]>([]);

  // 成员详情 / 批注 / 事务抽屉
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit' | 'view'>('edit');
  const [drawerTab, setDrawerTab] = useState<'form' | 'issues' | 'annotations' | 'history'>('form');
  const [editingRecord, setEditingRecord] = useState<MemberRecord | null>(null);
  const [drawerEntityKey, setDrawerEntityKey] = useState<string>(activeEntity.entityKey);
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[] | null>(null);
  const [lastAutoFillChanges, setLastAutoFillChanges] = useState<AutoFillChange[]>([]);
  const [memberAnnotations, setMemberAnnotations] = useState<AnnotationItem[]>([]);
  const [memberTransactions, setMemberTransactions] = useState<TransactionRecord[]>([]);
  const [drawerMetaLoading, setDrawerMetaLoading] = useState(false);
  const [revalidating, setRevalidating] = useState(false);
  const [newAnnotationText, setNewAnnotationText] = useState('');
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  // 域外键下拉候选选项缓存 (`${modelKey}.${entityKey}` -> MemberOption[])
  const [domainOptionsCache, setDomainOptionsCache] = useState<Record<string, MemberOption[]>>({});

  // 高级筛选状态
  const [advFilterOpen, setAdvFilterOpen] = useState(false);
  const [advFilterLogic, setAdvFilterLogic] = useState<'AND' | 'OR'>('AND');
  const [advConditions, setAdvConditions] = useState<AdvFilterCondition[]>([]);

  const activeDh =
    availableHierarchies.find((h) => h.id === selectedDhId) || availableHierarchies[0] || null;
  const dhLeafEntityKey =
    activeDh?.levels?.[activeDh.levels.length - 1]?.entityKey || activeEntity.entityKey;
  const dhLeafEntity =
    modelMeta.entities.find((e) => e.entityKey === dhLeafEntityKey) || activeEntity;
  const filterTargetEntity = viewMode === 'derived' ? dhLeafEntity : activeEntity;
  const drawerTargetEntity =
    modelMeta.entities.find((e) => e.entityKey === drawerEntityKey) || activeEntity;

  // 搜索框防抖
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearchText(searchText);
      setGridPage(1);
      setDhPage(1);
    }, 260);
    return () => clearTimeout(t);
  }, [searchText]);

  // 切换实体/模型/版本时重置页码、排序与选择
  useEffect(() => {
    setGridPage(1);
    setGridSortField(undefined);
    setGridSortOrder(undefined);
    setDhSortField(undefined);
    setDhSortOrder(undefined);
    setSelectedRowKeys([]);
    setAdvConditions([]);
  }, [modelKey, activeEntity.entityKey, currentVersion.id]);

  // 预加载当前目标实体的域外键选项
  useEffect(() => {
    const targetEnt = drawerOpen ? drawerTargetEntity : filterTargetEntity;
    if (!targetEnt) return;
    const needed: { mKey: string; eKey: string; cacheKey: string }[] = [];
    (targetEnt.attributes || []).forEach((a) => {
      if (a.kind === 'domain' && a.domainEntity) {
        const tm = a.domainModel || modelKey;
        const ck = `${tm}.${a.domainEntity}.${tm === modelKey ? currentVersion.id : 'Current'}`;
        if (!domainOptionsCache[ck]) {
          needed.push({ mKey: tm, eKey: a.domainEntity, cacheKey: ck });
        }
      }
    });
    if (needed.length === 0) return;
    Promise.all(
      needed.map(async (item) => {
        try {
          const opts = await explorerApi.listOptions(item.mKey, item.eKey, {
            versionId: item.mKey === modelKey ? currentVersion.id : undefined,
            versionFlag: item.mKey === modelKey ? undefined : 'Current',
          });
          return [item.cacheKey, opts] as const;
        } catch {
          return [item.cacheKey, [] as MemberOption[]] as const;
        }
      })
    ).then((entries) => {
      setDomainOptionsCache((prev) => {
        const next = { ...prev };
        entries.forEach(([k, v]) => {
          next[k] = v;
        });
        return next;
      });
    });
  }, [filterTargetEntity, drawerTargetEntity, drawerOpen, modelKey, currentVersion.id]);

  const getDomainOptions = (attr: { domainModel?: string; domainEntity?: string }): MemberOption[] => {
    if (!attr.domainEntity) return [];
    const tm = attr.domainModel || modelKey;
    const ck = `${tm}.${attr.domainEntity}.${tm === modelKey ? currentVersion.id : 'Current'}`;
    return domainOptionsCache[ck] || [];
  };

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
        enumOptions: ['已启用', '已停用'],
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

  const activeAdvConditions = useMemo(
    () => advConditions.filter((c) => isConditionActive(c)),
    [advConditions]
  );

  // 筛选条件变化时清空跨页勾选，避免批量操作误作用于已筛选掉的成员
  useEffect(() => {
    setSelectedRowKeys([]);
  }, [debouncedSearchText, validationFilter, activeStatusFilter, showDeleted, advFilterLogic, activeAdvConditions]);

  const buildBackendAdvConditions = (): AdvConditionDto[] =>
    activeAdvConditions.map((c) => ({
      field: c.field,
      op: ADV_OP_TO_BACKEND[c.operator] || 'eq',
      value: c.value !== undefined && c.value !== null ? String(c.value) : '',
    }));

  // 1. 查询成员列表（成员列表视图）
  const fetchGridMembers = useCallback(async () => {
    if (!modelKey || !activeEntity?.entityKey || !currentVersion?.id) return;
    setGridLoading(true);
    try {
      const req: MemberQueryRequest = {
        versionId: currentVersion.id,
        keyword: debouncedSearchText.trim() || undefined,
        validationStatus: validationFilter !== 'ALL' ? validationFilter : undefined,
        activeStatus:
          activeStatusFilter === 'ACTIVE'
            ? true
            : activeStatusFilter === 'INACTIVE'
              ? false
              : undefined,
        includeDeleted: showDeleted,
        onlyDeleted: showDeleted,
        advFilterLogic,
        advConditions: buildBackendAdvConditions(),
        sortField: gridSortField,
        sortOrder: gridSortOrder,
        page: gridPage,
        size: gridPageSize,
      };
      const res = await explorerApi.queryMembers(modelKey, activeEntity.entityKey, req);
      setGridRecords(res.records || []);
      setGridTotal(res.total || 0);
    } catch (err: any) {
      message.error(`加载成员列表失败: ${err?.message}`);
    } finally {
      setGridLoading(false);
    }
  }, [
    modelKey,
    activeEntity?.entityKey,
    currentVersion?.id,
    debouncedSearchText,
    validationFilter,
    activeStatusFilter,
    showDeleted,
    advFilterLogic,
    activeAdvConditions,
    gridSortField,
    gridSortOrder,
    gridPage,
    gridPageSize,
  ]);

  useEffect(() => {
    setRevealedMap({});
  }, [securityContextToken, modelKey, activeEntity.entityKey, currentVersion.id]);

  useEffect(() => {
    if (viewMode === 'grid') {
      fetchGridMembers();
    }
  }, [viewMode, fetchGridMembers, validationRefreshToken, securityContextToken]);

  // 响应校验报告下钻定位请求（切换实体 / 过滤失败状态 / 打开目标成员问题明细抽屉）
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
      setDebouncedSearchText(explorerFocusRequest.memberCode);
      explorerApi
        .queryMembers(modelKey, explorerFocusRequest.entityKey || activeEntity.entityKey, {
          versionId: currentVersion.id,
          keyword: explorerFocusRequest.memberCode,
          page: 1,
          size: 20,
        })
        .then((res) => {
          const found = (res.records || []).find((m) => m.Code === explorerFocusRequest.memberCode);
          if (found) {
            openDrawer(
              isReadOnly ? 'view' : 'edit',
              found,
              'issues',
              explorerFocusRequest.entityKey || activeEntity.entityKey
            );
          }
        })
        .catch(() => {});
    } else {
      setSearchText('');
      setDebouncedSearchText('');
    }
    onConsumeFocusRequest?.();
  }, [explorerFocusRequest]);

  // 2. 查询派生层级树（层级视图）
  const fetchDerivedTree = useCallback(async () => {
    if (!activeDh?.id || !modelKey || !currentVersion?.id) {
      setDhTreeRawNodes([]);
      return;
    }
    setDhTreeLoading(true);
    try {
      const nodes = await explorerApi.getDerivedTree(modelKey, activeDh.id, currentVersion.id);
      setDhTreeRawNodes(nodes || []);
    } catch (err: any) {
      message.error(`加载派生层级树失败: ${err?.message}`);
    } finally {
      setDhTreeLoading(false);
    }
  }, [modelKey, activeDh?.id, currentVersion?.id]);

  useEffect(() => {
    if (viewMode === 'derived') {
      fetchDerivedTree();
    }
  }, [viewMode, fetchDerivedTree]);

  // 3. 查询派生层级右侧末级成员表
  const fetchDhLeafMembers = useCallback(async () => {
    if (!modelKey || !dhLeafEntity?.entityKey || !currentVersion?.id) return;
    if (selectedDhNode) {
      const targetCodes = selectedDhNode.isLeaf
        ? selectedDhNode.code
          ? [selectedDhNode.code]
          : []
        : selectedDhNode.leafCodes || [];
      if (targetCodes.length === 0) {
        setDhRecords([]);
        setDhTotal(0);
        return;
      }
    }
    setDhLoading(true);
    try {
      const targetCodes = selectedDhNode
        ? selectedDhNode.isLeaf
          ? selectedDhNode.code
            ? [selectedDhNode.code]
            : undefined
          : selectedDhNode.leafCodes
        : undefined;
      const res = await explorerApi.queryMembers(modelKey, dhLeafEntity.entityKey, {
        versionId: currentVersion.id,
        keyword: debouncedSearchText.trim() || undefined,
        validationStatus: validationFilter !== 'ALL' ? validationFilter : undefined,
        activeStatus:
          activeStatusFilter === 'ACTIVE'
            ? true
            : activeStatusFilter === 'INACTIVE'
              ? false
              : undefined,
        includeDeleted: showDeleted,
        onlyDeleted: showDeleted,
        advFilterLogic,
        advConditions: buildBackendAdvConditions(),
        sortField: dhSortField,
        sortOrder: dhSortOrder,
        codes: targetCodes,
        page: dhPage,
        size: dhPageSize,
      });
      setDhRecords(res.records || []);
      setDhTotal(res.total || 0);
    } catch (err: any) {
      message.error(`加载层级成员失败: ${err?.message}`);
    } finally {
      setDhLoading(false);
    }
  }, [
    modelKey,
    dhLeafEntity?.entityKey,
    currentVersion?.id,
    selectedDhNode,
    debouncedSearchText,
    validationFilter,
    activeStatusFilter,
    showDeleted,
    advFilterLogic,
    activeAdvConditions,
    dhSortField,
    dhSortOrder,
    dhPage,
    dhPageSize,
  ]);

  useEffect(() => {
    if (viewMode === 'derived') {
      fetchDhLeafMembers();
    }
  }, [viewMode, fetchDhLeafMembers, securityContextToken]);

  // 4. 加载 MDS 集合（集合视图）
  const fetchCollections = useCallback(async () => {
    if (!modelKey || !activeEntity?.entityKey) return;
    setCollectionsLoading(true);
    try {
      const cols = await modelingApi.listCollections(modelKey, activeEntity.entityKey);
      setCurrentEntityCollections(cols || []);
    } catch (err: any) {
      message.error(`加载实体集合失败: ${err?.message}`);
    } finally {
      setCollectionsLoading(false);
    }
  }, [modelKey, activeEntity?.entityKey]);

  useEffect(() => {
    if (viewMode === 'collection') {
      fetchCollections();
    }
  }, [viewMode, fetchCollections]);

  const createDefaultCondition = (): AdvFilterCondition => {
    const firstField = filterFieldMetas[0];
    const fieldType = firstField?.fieldType || 'text';
    return {
      id: `adv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      field: firstField?.name || 'Code',
      operator: getDefaultOperatorForType(fieldType),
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
    setGridPage(1);
    setDhPage(1);
    setAdvConditions((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        if (patch.field && patch.field !== c.field) {
          const meta = filterFieldMetaMap[patch.field];
          const nextType = meta?.fieldType || 'text';
          return {
            ...c,
            field: patch.field,
            operator: getDefaultOperatorForType(nextType),
            value: undefined,
          };
        }
        return { ...c, ...patch };
      })
    );
  };

  const handleRemoveAdvCondition = (id: string) => {
    setGridPage(1);
    setDhPage(1);
    setAdvConditions((prev) => prev.filter((c) => c.id !== id));
  };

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
          key: e.entityKey,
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
          key: e.entityKey,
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
        key: e.entityKey,
        title: (
          <div className="flex items-center justify-between pr-1">
            <span className="truncate">{e.cnName.split(' (')[0]}</span>
            <Tag className="m-0 text-[10px] px-1 py-0 leading-[16px]">字典</Tag>
          </div>
        ),
        icon: <TableOutlined />,
      })),
    });

    return treeGroups;
  }, [modelMeta]);

  const derivedTreeData: DataNode[] = useMemo(() => {
    const mapNodes = (nodes: DerivedTreeNode[]): DataNode[] =>
      nodes.map((n) => {
        const isUnclassified = n.code === '__UNCLASSIFIED__';
        const tagColor = isUnclassified
          ? 'orange'
          : n.level === 1
            ? 'blue'
            : n.isLeaf
              ? 'purple'
              : 'cyan';
        const levelDef = activeDh?.levels?.find((l) => l.levelNo === n.level);
        const levelLabel = isUnclassified
          ? '未分类'
          : levelDef?.displayName || n.entityKey;

        return {
          key: n.key,
          isLeaf: n.isLeaf,
          code: n.code,
          name: n.name,
          levelIndex: n.level,
          entityKey: n.entityKey,
          leafCodes: n.leafCodes || (n.code ? [n.code] : []),
          title: (
            <Space size={4}>
              <Tag color={tagColor} className="m-0 text-[10px] px-1 py-0">
                {levelLabel}
              </Tag>
              {!isUnclassified && (
                <span className="font-mono text-xs text-gray-500">{n.code}</span>
              )}
              <span className={n.isLeaf ? 'font-medium text-xs' : 'font-semibold text-xs text-gray-800'}>
                {n.name}
              </span>
              {!n.isLeaf && (
                <span className="text-[10px] text-gray-400">({n.leafCodes?.length || 0})</span>
              )}
            </Space>
          ),
          children: n.children ? mapNodes(n.children) : undefined,
        } as any;
      });
    return mapNodes(dhTreeRawNodes);
  }, [dhTreeRawNodes, activeDh]);

  const loadDrawerExtras = async (entKey: string, memberCode: string) => {
    setDrawerMetaLoading(true);
    try {
      const [anns, txs] = await Promise.all([
        explorerApi.listAnnotations(modelKey, entKey, memberCode, currentVersion.id),
        explorerApi.listTransactions(modelKey, entKey, currentVersion.id, memberCode),
      ]);
      setMemberAnnotations(anns || []);
      setMemberTransactions(txs || []);
    } catch {
      setMemberAnnotations([]);
      setMemberTransactions([]);
    } finally {
      setDrawerMetaLoading(false);
    }
  };

  const openDrawer = (
    mode: 'create' | 'edit' | 'view',
    record?: MemberRecord,
    tab: 'form' | 'issues' | 'annotations' | 'history' = 'form',
    targetEntKey?: string
  ) => {
    const entKey = targetEntKey || activeEntity.entityKey;
    const ent = modelMeta.entities.find((e) => e.entityKey === entKey) || activeEntity;
    setDrawerEntityKey(entKey);
    setDrawerMode(mode);
    setDrawerTab(tab);
    setPendingIssues(null);
    setLastAutoFillChanges([]);
    setMemberAnnotations([]);
    setMemberTransactions([]);

    if (mode === 'create') {
      setEditingRecord(null);
      form.resetFields();
      const defaults: Record<string, any> = { memberType: 'Leaf', active_status: true };
      ent.attributes.forEach((a) => {
        if (a.defaultValue !== undefined && a.defaultValue !== '') {
          defaults[a.name] = a.dataType === 'Number' ? Number(a.defaultValue) : a.defaultValue;
        }
      });
      form.setFieldsValue(defaults);
    } else if (record) {
      setEditingRecord(record);
      form.setFieldsValue({
        ...record,
        active_status: record.active_status !== false,
      });
      loadDrawerExtras(entKey, record.Code);
    }
    setDrawerOpen(true);
  };

  const refreshActiveView = () => {
    if (viewMode === 'grid') {
      fetchGridMembers();
    } else if (viewMode === 'derived') {
      fetchDerivedTree();
      fetchDhLeafMembers();
    }
  };

  const handleSaveMember = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const res = await explorerApi.saveMember(
        modelKey,
        drawerTargetEntity.entityKey,
        currentVersion.id,
        {
          mode: drawerMode === 'create' ? 'CREATE' : 'UPDATE',
          muid: editingRecord?.$MemberMuid$,
          code: String(values.Code || '').trim(),
          name: String(values.Name || '').trim(),
          memberType: values.memberType || 'Leaf',
          activeStatus: values.active_status !== false,
          operator: '张明远',
          forceSaveWithWarnings: true,
          attributes: values,
        }
      );

      if (res.autoFillChanges && res.autoFillChanges.length > 0) {
        const patch: Record<string, any> = {};
        res.autoFillChanges.forEach((chg: any) => {
          patch[chg.field] = chg.newValue;
        });
        form.setFieldsValue(patch);
        setLastAutoFillChanges(res.autoFillChanges);
        message.info(
          `已触发自动清洗/补齐：${res.autoFillChanges.map((c: any) => `${c.field} → ${c.newValue}`).join('，')}`
        );
      } else {
        setLastAutoFillChanges([]);
      }

      if (!res.saved) {
        setPendingIssues(res.issues || []);
        const firstBlock = (res.issues || []).find((i: any) => i.severity === 'BLOCK');
        message.error(`业务规则阻断拦截：${firstBlock?.message || '存在不满足的业务规则约束'}`);
        setDrawerTab('issues');
        return;
      }

      setPendingIssues(null);
      const savedCode = res.record?.Code || values.Code;
      const warnCnt = (res.issues || []).filter((i: any) => i.severity === 'WARN').length;
      if (drawerMode === 'create') {
        message.success(
          warnCnt > 0
            ? `已新增成员 ${savedCode} (存在 ${warnCnt} 项业务告警)`
            : `已新增成员 ${savedCode}，校验全部通过`
        );
      } else {
        message.success(
          warnCnt > 0
            ? `成员 ${savedCode} 已更新 (已记录 ${warnCnt} 项规则告警)`
            : `成员 ${savedCode} 保存成功并已通过全部业务规则校验`
        );
      }
      setDrawerOpen(false);
      refreshActiveView();
      onDataMutated?.();
    } catch (err: any) {
      if (err?.errorFields) {
        message.warning('请检查必填字段与输入格式');
      } else {
        message.error(`保存成员失败: ${err?.message}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSoftDelete = async (record: MemberRecord, restore = false) => {
    try {
      await explorerApi.toggleMemberDeleted(
        modelKey,
        activeEntity.entityKey,
        record.$MemberMuid$,
        !restore,
        currentVersion.id,
        '张明远'
      );
      message.success(restore ? `已恢复成员 ${record.Code}` : `已软删除（归档）成员 ${record.Code}`);
      refreshActiveView();
      onDataMutated?.();
    } catch (err: any) {
      message.error(`操作失败: ${err?.message}`);
    }
  };

  const handleBatchToggleDelete = async (restore: boolean) => {
    try {
      const muids = selectedRowKeys.map((k) => String(k));
      const res = await explorerApi.batchToggleMemberDeleted(
        modelKey,
        activeEntity.entityKey,
        { muids, deleted: !restore, operator: '张明远' },
        currentVersion.id
      );
      message.success(`已批量${restore ? '恢复' : '软删除'} ${res.updatedCount} 条记录`);
      setSelectedRowKeys([]);
      refreshActiveView();
      onDataMutated?.();
    } catch (err: any) {
      message.error(`批量操作失败: ${err?.message}`);
    }
  };

  const handleToggleActiveStatus = async (record: MemberRecord, nextActive: boolean) => {
    try {
      await explorerApi.toggleMemberActiveStatus(
        modelKey,
        activeEntity.entityKey,
        record.$MemberMuid$,
        nextActive,
        currentVersion.id,
        '张明远'
      );
      message.success(`成员 ${record.Code} 已${nextActive ? '启用' : '停用'}`);
      refreshActiveView();
      onDataMutated?.();
    } catch (err: any) {
      message.error(`切换启停状态失败: ${err?.message}`);
    }
  };

  const handleBatchToggleActiveStatus = async (nextActive: boolean) => {
    try {
      const muids = selectedRowKeys.map((k) => String(k));
      const res = await explorerApi.batchToggleMemberActiveStatus(
        modelKey,
        activeEntity.entityKey,
        { muids, active: nextActive, operator: '张明远' },
        currentVersion.id
      );
      message.success(`已批量${nextActive ? '启用' : '停用'} ${res.updatedCount} 条记录`);
      setSelectedRowKeys([]);
      refreshActiveView();
      onDataMutated?.();
    } catch (err: any) {
      message.error(`批量切换启停状态失败: ${err?.message}`);
    }
  };

  const handleExportCsv = async () => {
    const targetEnt = viewMode === 'derived' ? dhLeafEntity : activeEntity;
    try {
      const req: MemberQueryRequest =
        selectedRowKeys.length > 0 && viewMode === 'grid'
          ? {
              versionId: currentVersion.id,
              muids: selectedRowKeys.map((k) => String(k)),
              includeDeleted: showDeleted,
              onlyDeleted: showDeleted,
            }
          : {
              versionId: currentVersion.id,
              keyword: debouncedSearchText.trim() || undefined,
              validationStatus: validationFilter !== 'ALL' ? validationFilter : undefined,
              activeStatus:
                activeStatusFilter === 'ACTIVE'
                  ? true
                  : activeStatusFilter === 'INACTIVE'
                    ? false
                    : undefined,
              includeDeleted: showDeleted,
              onlyDeleted: showDeleted,
              advFilterLogic,
              advConditions: buildBackendAdvConditions(),
              sortField: gridSortField,
              sortOrder: gridSortOrder,
              codes:
                viewMode === 'derived' && selectedDhNode
                  ? selectedDhNode.isLeaf && selectedDhNode.code
                    ? [selectedDhNode.code]
                    : selectedDhNode.leafCodes
                  : undefined,
            };
      await explorerApi.exportMembersCsv(
        modelKey,
        targetEnt.entityKey,
        req,
        `${modelKey}_${targetEnt.entityKey}_${currentVersion.name}.csv`
      );
      message.success(`已导出 ${targetEnt.entityKey} 数据 CSV`);
    } catch (err: any) {
      message.error(`导出失败: ${err?.message}`);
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
    try {
      const vals = await colForm.validateFields();
      const code = vals.code.trim();
      const saved = await modelingApi.saveCollection(modelKey, activeEntity.entityKey, {
        id: colModalMode === 'edit' && editingColId ? editingColId : undefined,
        code,
        name: vals.name.trim(),
        description: vals.description?.trim() || '',
        owner: vals.owner?.trim() || '张明远 (数据专员)',
        members: colModalMode === 'add' ? [] : undefined,
      });
      await fetchCollections();
      if (colModalMode === 'add') {
        setSelectedColId(saved.id);
        message.success(`已添加集合「${saved.name}」`);
      } else {
        message.success(`集合「${saved.name}」信息已更新`);
      }
      setColModalOpen(false);
      colForm.resetFields();
    } catch (err: any) {
      if (!err?.errorFields) {
        message.error(`保存集合失败: ${err?.message}`);
      }
    }
  };

  const handleDeleteCol = async (colId: string) => {
    const target = currentEntityCollections.find((c) => c.id === colId);
    try {
      await modelingApi.deleteCollection(modelKey, activeEntity.entityKey, colId);
      const remaining = currentEntityCollections.filter((c) => c.id !== colId);
      if (selectedColId === colId) {
        setSelectedColId(remaining[0]?.id || '');
      }
      await fetchCollections();
      message.success(`已删除集合「${target?.name || colId}」`);
    } catch (err: any) {
      message.error(`删除集合失败: ${err?.message}`);
    }
  };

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

  const handleOpenEditMembers = async () => {
    if (!activeCollection) return;
    const keys = activeCollection.members.map((m) =>
      m.childType === 3 ? `col:${m.memberCode}` : `leaf:${m.memberCode}`
    );
    setTargetMemberKeys(keys);
    setColMemberModalOpen(true);
    try {
      const opts = await explorerApi.listOptions(modelKey, activeEntity.entityKey, {
        versionId: currentVersion.id,
      });
      setColCandidateLeaves(opts || []);
    } catch {
      setColCandidateLeaves([]);
    }
  };

  const handleSaveMembers = async () => {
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
          childType: 3,
          weight: 0.0,
          sortOrder: idx + 1,
        };
      }

      const leafCode = key.slice(5);
      const opt = colCandidateLeaves.find((o) => o.code === leafCode);
      return {
        memberCode: leafCode,
        memberName: opt?.name || leafCode,
        childType: 1,
        weight: 0.0,
        sortOrder: idx + 1,
      };
    });

    try {
      await modelingApi.updateCollectionMembers(
        modelKey,
        activeEntity.entityKey,
        activeCollection.id,
        updatedMembers
      );
      await fetchCollections();
      message.success(`已更新集合「${activeCollection.name}」成员清单`);
      setColMemberModalOpen(false);
    } catch (err: any) {
      message.error(`更新集合成员失败: ${err?.message}`);
    }
  };

  const handleUpdateMemberWeight = async (memberCode: string, weight: number) => {
    if (!activeCollection) return;
    try {
      await modelingApi.updateCollectionMemberWeight(
        modelKey,
        activeEntity.entityKey,
        activeCollection.id,
        memberCode,
        weight
      );
      setCurrentEntityCollections((prev) =>
        prev.map((c) =>
          c.id === activeCollection.id
            ? {
                ...c,
                members: c.members.map((m) =>
                  m.memberCode === memberCode ? { ...m, weight } : m
                ),
              }
            : c
        )
      );
    } catch (err: any) {
      message.error(`更新权重失败: ${err?.message}`);
    }
  };

  const handleRemoveMember = async (memberCode: string) => {
    if (!activeCollection) return;
    try {
      await modelingApi.removeCollectionMember(
        modelKey,
        activeEntity.entityKey,
        activeCollection.id,
        memberCode
      );
      await fetchCollections();
      message.success(`已移出成员 ${memberCode}`);
    } catch (err: any) {
      message.error(`移出成员失败: ${err?.message}`);
    }
  };

  const handleExportCollections = async () => {
    if (currentEntityCollections.length === 0) {
      message.info('当前实体暂无集合可导出');
      return;
    }
    try {
      await modelingApi.exportCollectionsCsv(modelKey, activeEntity.entityKey);
      message.success('已导出集合列表');
    } catch (err: any) {
      message.error(`导出集合失败: ${err?.message}`);
    }
  };

  const handleSelectCurrentPage = () => {
    const keys = gridRecords.map((r) => r.$MemberMuid$);
    setSelectedRowKeys(keys);
    message.success(`已选择当前页 ${keys.length} 条记录`);
  };

  const handleSelectAllPages = async () => {
    if (!modelKey || !activeEntity?.entityKey || !currentVersion?.id) return;
    setSelectingAll(true);
    try {
      const muids = await explorerApi.queryMemberMuids(modelKey, activeEntity.entityKey, {
        versionId: currentVersion.id,
        keyword: debouncedSearchText.trim() || undefined,
        validationStatus: validationFilter !== 'ALL' ? validationFilter : undefined,
        activeStatus:
          activeStatusFilter === 'ACTIVE'
            ? true
            : activeStatusFilter === 'INACTIVE'
              ? false
              : undefined,
        includeDeleted: showDeleted,
        onlyDeleted: showDeleted,
        advFilterLogic,
        advConditions: buildBackendAdvConditions(),
        sortField: gridSortField,
        sortOrder: gridSortOrder,
      });
      setSelectedRowKeys(muids || []);
      message.success(`已选择全部页共 ${(muids || []).length} 条记录`);
    } catch (err: any) {
      message.error(`全选全部页失败: ${err?.message || '未知错误'}`);
    } finally {
      setSelectingAll(false);
    }
  };

  const columns: ColumnsType<MemberRecord> = useMemo(() => {
    const getSortProps = (field: string) => ({
      sorter: true,
      sortOrder:
        gridSortField === field
          ? ((gridSortOrder === 'desc' ? 'descend' : 'ascend') as 'ascend' | 'descend')
          : null,
    });
    const baseCols: ColumnsType<MemberRecord> = [
      {
        title: '编码 (Code)',
        dataIndex: 'Code',
        key: 'Code',
        width: 130,
        fixed: 'left',
        ...getSortProps('Code'),
        render: (val, rec) => (
          <Tooltip title={`名称: ${rec.Name || '-'}`}>
            <Space size={4}>
              <a
                className="font-mono font-semibold"
                onClick={() => openDrawer(isReadOnly ? 'view' : 'edit', rec, 'form')}
              >
                {val}
              </a>
              {rec.memberType === 'Consolidated' && (
                <Tag color="purple" className="m-0 text-[10px]">
                  父
                </Tag>
              )}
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
        ...getSortProps('Name'),
      },
      {
        title: '校验状态',
        dataIndex: '$ValidationStatus$',
        key: '$ValidationStatus$',
        width: 150,
        ...getSortProps('$ValidationStatus$'),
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
        width: 100,
        ...getSortProps('active_status'),
        render: (val: boolean, rec: MemberRecord) => {
          const isActive = val !== false;
          return (
            <Switch
              size="small"
              checked={isActive}
              checkedChildren="启用"
              unCheckedChildren="停用"
              disabled={isReadOnly || !!rec.isDeleted}
              onChange={(checked) => handleToggleActiveStatus(rec, checked)}
            />
          );
        },
      },
    ];

    const attrCols: ColumnsType<MemberRecord> = activeEntity.attributes
      .filter((a) => a.name !== 'Code' && a.name !== 'Name' && !hiddenCols.includes(a.name))
      .map((attr) => ({
        title: attr.label,
        dataIndex: attr.name,
        key: attr.name,
        ...getSortProps(attr.name),
        width: attr.displayWidth
          ? attr.displayWidth <= 100
            ? attr.displayWidth * 2.5
            : attr.displayWidth
          : 150,
        ellipsis: true,
        render: (val, rec) => {
          if (val === null || val === undefined || val === '') return <Text type="secondary">-</Text>;

          const maskedFields: string[] = Array.isArray(rec.$MaskedFields$) ? rec.$MaskedFields$ : [];
          const isMasked = maskedFields.includes(attr.name);
          if (isMasked) {
            const cacheKey = `${activeEntity.entityKey}:${rec.Code}:${attr.name}`;
            const revealedVal = revealedMap[cacheKey];
            const isRevealed = revealedVal !== undefined;
            return (
              <Space size={4} className="items-center">
                <Tag color={isRevealed ? 'green' : 'purple'} className="m-0 font-mono text-xs">
                  {isRevealed ? revealedVal : String(val)}
                </Tag>
                <Tooltip
                  title={
                    isRevealed
                      ? '点击隐藏明文'
                      : canRevealSensitive
                        ? '单次揭秘查看明文（将写入 UNMASK_VIEW 审计日志）'
                        : '当前角色未授予 unmask_view 单次揭秘权限'
                  }
                >
                  <Button
                    type="text"
                    size="small"
                    loading={revealingKey === cacheKey}
                    className="p-0 h-auto text-purple-600"
                    icon={isRevealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleReveal(activeEntity.entityKey, rec, attr.name);
                    }}
                  />
                </Tooltip>
              </Space>
            );
          }

          if (attr.kind === 'domain') return <Tag className="m-0">{String(val)}</Tag>;

          if (attr.dataType === 'Number') {
            const formatted = formatNumberValue(val, attr.precisionVal ?? 2, attr.numberMask);
            return <span className="font-mono">{formatted}</span>;
          }

          if (attr.dataType === 'DateTime' || attr.dataType === 'Date') {
            const formatted = formatDateValue(val, attr.dateFormat || 'yyyy-mm-dd');
            return <span className="font-mono text-xs">{formatted}</span>;
          }

          if (attr.dataType === 'Link') {
            return (
              <a
                href={String(val)}
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 hover:underline"
              >
                {String(val)}
              </a>
            );
          }

          if (attr.maskRule === 'amount') {
            return <span className="font-mono">¥{Number(val).toLocaleString()}</span>;
          }
          return String(val);
        },
      }));

    const sysCols = buildSystemColumns(hiddenCols, gridSortField, gridSortOrder);

    const actionCol: ColumnsType<MemberRecord>[number] = {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 165,
      render: (_, rec) => {
        const annCount = Number(rec.$AnnotationCount$ ?? 0);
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
  }, [activeEntity, hiddenCols, isReadOnly, gridSortField, gridSortOrder, revealedMap, revealingKey, canRevealSensitive]);

  const dhColumns: ColumnsType<MemberRecord> = useMemo(() => {
    const getDhSortProps = (field: string) => ({
      sorter: true,
      sortOrder:
        dhSortField === field
          ? ((dhSortOrder === 'desc' ? 'descend' : 'ascend') as 'ascend' | 'descend')
          : null,
    });
    const baseCols: ColumnsType<MemberRecord> = [
      {
        title: '编码 (Code)',
        dataIndex: 'Code',
        key: 'Code',
        width: 130,
        fixed: 'left',
        ...getDhSortProps('Code'),
        render: (val, rec) => (
          <Tooltip title={`名称: ${rec.Name || '-'}`}>
            <a
              className="font-mono font-semibold"
              onClick={() =>
                openDrawer(isReadOnly ? 'view' : 'edit', rec, 'form', dhLeafEntity.entityKey)
              }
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
        ...getDhSortProps('Name'),
      },
      {
        title: '校验状态',
        dataIndex: '$ValidationStatus$',
        key: '$ValidationStatus$',
        width: 120,
        ...getDhSortProps('$ValidationStatus$'),
        render: (val: string) => {
          if (val === '验证成功') {
            return (
              <Tag icon={<CheckCircleOutlined />} color="success">
                验证成功
              </Tag>
            );
          }
          return (
            <Tag color="warning" icon={<ExclamationCircleOutlined />}>
              {val || '待校验'}
            </Tag>
          );
        },
      },
    ];

    const attrCols: ColumnsType<MemberRecord> = (dhLeafEntity.attributes || [])
      .filter((a) => a.name !== 'Code' && a.name !== 'Name' && !hiddenCols.includes(a.name))
      .map((attr) => ({
        title: attr.label,
        dataIndex: attr.name,
        key: attr.name,
        ...getDhSortProps(attr.name),
        width: attr.displayWidth
          ? attr.displayWidth <= 100
            ? attr.displayWidth * 2.5
            : attr.displayWidth
          : 140,
        ellipsis: true,
        render: (val, rec) => {
          if (val === null || val === undefined || val === '') return <Text type="secondary">-</Text>;

          const maskedFields: string[] = Array.isArray(rec.$MaskedFields$) ? rec.$MaskedFields$ : [];
          const isMasked = maskedFields.includes(attr.name);
          if (isMasked) {
            const cacheKey = `${dhLeafEntity.entityKey}:${rec.Code}:${attr.name}`;
            const revealedVal = revealedMap[cacheKey];
            const isRevealed = revealedVal !== undefined;
            return (
              <Space size={4} className="items-center">
                <Tag color={isRevealed ? 'green' : 'purple'} className="m-0 font-mono text-xs">
                  {isRevealed ? revealedVal : String(val)}
                </Tag>
                <Tooltip
                  title={
                    isRevealed
                      ? '点击隐藏明文'
                      : canRevealSensitive
                        ? '单次揭秘查看明文（将写入 UNMASK_VIEW 审计日志）'
                        : '当前角色未授予 unmask_view 单次揭秘权限'
                  }
                >
                  <Button
                    type="text"
                    size="small"
                    loading={revealingKey === cacheKey}
                    className="p-0 h-auto text-purple-600"
                    icon={isRevealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleReveal(dhLeafEntity.entityKey, rec, attr.name);
                    }}
                  />
                </Tooltip>
              </Space>
            );
          }

          if (attr.kind === 'domain') return <Tag className="m-0">{String(val)}</Tag>;
          if (attr.dataType === 'Number') {
            return (
              <span className="font-mono">
                {formatNumberValue(val, attr.precisionVal ?? 2, attr.numberMask)}
              </span>
            );
          }
          if (attr.dataType === 'DateTime' || attr.dataType === 'Date') {
            return (
              <span className="font-mono text-xs">
                {formatDateValue(val, attr.dateFormat || 'yyyy-mm-dd')}
              </span>
            );
          }
          if (attr.dataType === 'Link') {
            return (
              <a
                href={String(val)}
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 hover:underline"
              >
                {String(val)}
              </a>
            );
          }
          if (attr.maskRule === 'amount') {
            return <span className="font-mono">¥{Number(val).toLocaleString()}</span>;
          }
          return String(val);
        },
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
              onClick={() =>
                openDrawer(isReadOnly ? 'view' : 'edit', rec, 'form', dhLeafEntity.entityKey)
              }
            />
          </Tooltip>
          <Tooltip title="成员批注">
            <Button
              type="text"
              size="small"
              icon={<CommentOutlined />}
              onClick={() =>
                openDrawer(
                  isReadOnly ? 'view' : 'edit',
                  rec,
                  'annotations',
                  dhLeafEntity.entityKey
                )
              }
            />
          </Tooltip>
          <Tooltip title="变更审计">
            <Button
              type="text"
              size="small"
              icon={<HistoryOutlined />}
              onClick={() =>
                openDrawer(isReadOnly ? 'view' : 'edit', rec, 'history', dhLeafEntity.entityKey)
              }
            />
          </Tooltip>
        </Space>
      ),
    };

    const sysCols = buildSystemColumns(hiddenCols, dhSortField, dhSortOrder);

    return [...baseCols, ...attrCols, ...sysCols, actionCol];
  }, [dhLeafEntity, hiddenCols, isReadOnly, dhSortField, dhSortOrder, revealedMap, revealingKey, canRevealSensitive]);

  const renderFormField = (attr: AttributeDef) => {
    const isMaskedField =
      drawerMode !== 'create' &&
      Array.isArray(editingRecord?.$MaskedFields$) &&
      editingRecord.$MaskedFields$.includes(attr.name);
    const disabled =
      isReadOnly ||
      drawerMode === 'view' ||
      (drawerMode === 'edit' && attr.isPrimaryKey) ||
      isMaskedField;
    if (isMaskedField) {
      return (
        <Input
          disabled
          prefix={<LockOutlined className="text-purple-500" />}
          placeholder="受 RBAC 脱敏防回写保护"
        />
      );
    }
    if (attr.kind === 'domain' && attr.domainEntity) {
      const opts = getDomainOptions(attr);
      const modelTag =
        attr.domainModel && attr.domainModel !== modelKey ? ` (${attr.domainModel})` : '';
      return (
        <Select
          showSearch
          allowClear
          disabled={disabled}
          placeholder={`选择 ${attr.domainEntity}${modelTag}`}
          options={opts.map((o) => ({ label: o.label, value: o.label }))}
          filterOption={(input, opt) =>
            String(opt?.label ?? '').toLowerCase().includes(input.toLowerCase())
          }
        />
      );
    }
    if (attr.dataType === 'Number') {
      return (
        <InputNumber
          precision={attr.precisionVal ?? 2}
          className="w-full"
          disabled={disabled}
          placeholder={`输入${attr.label}${attr.precisionVal ? ` (保留${attr.precisionVal}位小数)` : ''}`}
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
      const opts = getDomainOptions(meta);
      return (
        <Select
          size="small"
          showSearch
          allowClear
          className="flex-1 min-w-[160px]"
          placeholder={`选择 ${meta.label}...`}
          value={cond.value !== undefined && cond.value !== null ? String(cond.value) : undefined}
          onChange={(val) => handleUpdateAdvCondition(cond.id, { value: val })}
          options={opts.map((o) => ({ label: o.label, value: o.label }))}
          filterOption={(input, opt) =>
            String(opt?.label ?? '').toLowerCase().includes(input.toLowerCase())
          }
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

  return (
    <div className="flex gap-3 h-full overflow-hidden">
      {/* 左侧实体目录树 */}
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
              selectedKeys={[activeEntity.entityKey]}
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
            message={
              <span>
                版本 <b>{currentVersion.name}</b> 当前处于 <b>{currentVersion.status}</b> 状态 —{' '}
                {readOnlyReason}
              </span>
            }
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
              onChange={(v) => {
                setValidationFilter(v);
                setGridPage(1);
                setDhPage(1);
              }}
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
              onChange={(v) => {
                setActiveStatusFilter(v);
                setGridPage(1);
                setDhPage(1);
              }}
              style={{ width: 120 }}
              options={[
                { label: '全部启停状态', value: 'ALL' },
                { label: '已启用', value: 'ACTIVE' },
                { label: '已停用', value: 'INACTIVE' },
              ]}
            />
            <Checkbox
              checked={showDeleted}
              onChange={(e) => {
                setShowDeleted(e.target.checked);
                setGridPage(1);
                setDhPage(1);
              }}
            >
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
              title={
                <div className="flex items-center justify-between gap-4">
                  <span>列展示配置</span>
                  <Button
                    type="link"
                    size="small"
                    className="p-0 h-auto text-xs font-normal"
                    onClick={() => setHiddenCols(DEFAULT_HIDDEN_SYS_COLS)}
                  >
                    恢复默认
                  </Button>
                </div>
              }
              trigger="click"
              content={
                <div className="flex flex-col gap-1 max-h-80 w-64 overflow-y-auto pr-1">
                  <div className="text-[11px] font-semibold text-gray-500 pt-0.5 pb-1 border-b border-gray-100">
                    系统字段 ({SYSTEM_COL_DEFS.filter((c) => !hiddenCols.includes(c.key)).length}/{SYSTEM_COL_DEFS.length})
                  </div>
                  {SYSTEM_COL_DEFS.map((def) => (
                    <Checkbox
                      key={def.key}
                      checked={!hiddenCols.includes(def.key)}
                      onChange={(e) =>
                        setHiddenCols((prev) =>
                          e.target.checked
                            ? prev.filter((c) => c !== def.key)
                            : prev.includes(def.key)
                              ? prev
                              : [...prev, def.key]
                        )
                      }
                    >
                      <span className="text-xs">{def.label}</span>
                    </Checkbox>
                  ))}
                  <div className="text-[11px] font-semibold text-gray-500 pt-2 pb-1 border-b border-gray-100">
                    业务属性
                  </div>
                  {activeEntity.attributes
                    .filter((a) => a.name !== 'Code' && a.name !== 'Name')
                    .map((a) => (
                      <Checkbox
                        key={a.name}
                        checked={!hiddenCols.includes(a.name)}
                        onChange={(e) =>
                          setHiddenCols((prev) =>
                            e.target.checked
                              ? prev.filter((c) => c !== a.name)
                              : prev.includes(a.name)
                                ? prev
                                : [...prev, a.name]
                          )
                        }
                      >
                        <span className="text-xs">
                          {a.label} ({a.name})
                        </span>
                      </Checkbox>
                    ))}
                </div>
              }
            >
              <Button icon={<SettingOutlined />}>列配置</Button>
            </Popover>
            <Button
              icon={<ReloadOutlined spin={gridLoading || dhLoading || collectionsLoading} />}
              onClick={() => {
                if (viewMode === 'grid') fetchGridMembers();
                else if (viewMode === 'derived') {
                  fetchDerivedTree();
                  fetchDhLeafMembers();
                } else {
                  fetchCollections();
                }
                message.success('已同步最新主数据快照');
              }}
            />
            {onOpenValidation && (
              <Tooltip title="对当前实体全部有效成员运行 L1+L3 全量业务规则校验">
                <Button
                  icon={<SafetyCertificateOutlined />}
                  onClick={() =>
                    onOpenValidation({
                      scope: 'ENTITY',
                      modelKey,
                      version: currentVersion,
                      entityKey: activeEntity.entityKey,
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
                  onChange={(e) => {
                    setAdvFilterLogic(e.target.value);
                    setGridPage(1);
                    setDhPage(1);
                  }}
                  options={[
                    { label: '满足全部 (且)', value: 'AND' },
                    { label: '满足任一 (或)', value: 'OR' },
                  ]}
                />
                <span className="text-[11px] text-gray-400">
                  已生效 {activeAdvConditions.length} 条，匹配{' '}
                  {viewMode === 'derived' ? dhTotal : gridTotal} 条记录
                </span>
              </Space>
              <Space size={6}>
                <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={handleAddAdvCondition}>
                  添加条件
                </Button>
                {advConditions.length > 0 && (
                  <Button size="small" onClick={() => setAdvConditions([])}>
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
                  const opOptions = getOperatorsForFieldType(fMeta?.fieldType || 'text');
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
              {gridTotal > 0 && selectedRowKeys.length >= gridTotal
                ? '（已选全部页）'
                : gridTotal > 0
                  ? ` / 共 ${gridTotal} 条`
                  : ''}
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
                      entityKey: activeEntity.entityKey,
                      memberMuids: selectedRowKeys.map(String),
                      triggerSource: 'EXPLORER_BATCH',
                    })
                  }
                >
                  批量重验
                </Button>
              )}
              {!showDeleted && (
                <>
                  <Button
                    size="small"
                    disabled={isReadOnly}
                    onClick={() => handleBatchToggleActiveStatus(true)}
                  >
                    批量启用
                  </Button>
                  <Button
                    size="small"
                    disabled={isReadOnly}
                    onClick={() => handleBatchToggleActiveStatus(false)}
                  >
                    批量停用
                  </Button>
                </>
              )}
              {!showDeleted ? (
                <Button size="small" danger disabled={isReadOnly} onClick={() => handleBatchToggleDelete(false)}>
                  批量软删除
                </Button>
              ) : (
                <Button size="small" disabled={isReadOnly} onClick={() => handleBatchToggleDelete(true)}>
                  批量恢复
                </Button>
              )}
              <Button size="small" onClick={handleExportCsv}>
                批量导出 CSV
              </Button>
              <Button size="small" type="link" onClick={() => setSelectedRowKeys([])}>
                取消选择
              </Button>
            </Space>
          </div>
        )}

        {/* 内容主区域 */}
        {viewMode === 'grid' && (
          <Table<MemberRecord>
            className="mdm-member-grid"
            rowKey="$MemberMuid$"
            size="small"
            loading={gridLoading}
            columns={columns}
            dataSource={gridRecords}
            scroll={{ x: 'max-content', y: '100%' }}
            rowSelection={{
              selectedRowKeys,
              preserveSelectedRowKeys: true,
              onChange: setSelectedRowKeys,
              columnWidth: 52,
              columnTitle: (() => {
                const curKeys = gridRecords.map((r) => r.$MemberMuid$);
                const selSet = new Set(selectedRowKeys.map(String));
                const allCurChecked = curKeys.length > 0 && curKeys.every((k) => selSet.has(k));
                const allPagesChecked = gridTotal > 0 && selectedRowKeys.length >= gridTotal;
                const menuItems: MenuProps['items'] = [
                  {
                    key: 'current_page',
                    label: `选择当前页 (${curKeys.length} 条)`,
                    disabled: curKeys.length === 0,
                  },
                  {
                    key: 'all_pages',
                    label: `选择全部页 (共 ${gridTotal} 条)`,
                    disabled: gridTotal === 0 || selectingAll,
                  },
                  ...(selectedRowKeys.length > 0
                    ? [
                        { type: 'divider' as const },
                        {
                          key: 'clear',
                          label: '清空选择',
                        },
                      ]
                    : []),
                ];
                return (
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: menuItems,
                      onClick: ({ key }) => {
                        if (key === 'current_page') handleSelectCurrentPage();
                        else if (key === 'all_pages') handleSelectAllPages();
                        else if (key === 'clear') setSelectedRowKeys([]);
                      },
                    }}
                  >
                    <span
                      className="inline-flex items-center gap-0.5 cursor-pointer select-none"
                      title="点击选择当前页或全部页"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {selectingAll ? (
                        <Spin size="small" />
                      ) : (
                        <Checkbox
                          checked={allPagesChecked || allCurChecked}
                          indeterminate={selectedRowKeys.length > 0 && !allPagesChecked && !allCurChecked}
                          onClick={(e) => e.preventDefault()}
                        />
                      )}
                      <DownOutlined className="text-[9px] text-gray-400" />
                    </span>
                  </Dropdown>
                );
              })(),
            }}
            onChange={(pagination, _filters, sorter) => {
              const s = Array.isArray(sorter) ? sorter[0] : sorter;
              const nextSortField = s && s.order && s.columnKey ? String(s.columnKey) : undefined;
              const nextSortOrder = s && s.order ? (s.order === 'descend' ? 'desc' : 'asc') : undefined;
              const sortChanged = nextSortField !== gridSortField || nextSortOrder !== gridSortOrder;
              setGridSortField(nextSortField);
              setGridSortOrder(nextSortOrder);
              if (sortChanged) {
                setGridPage(1);
              } else if (pagination.current) {
                setGridPage(pagination.current);
              }
              if (pagination.pageSize) setGridPageSize(pagination.pageSize);
            }}
            pagination={{
              current: gridPage,
              pageSize: gridPageSize,
              total: gridTotal,
              showSizeChanger: true,
              showTotal: (t) => `共 ${t} 条记录`,
            }}
          />
        )}

        {viewMode === 'derived' && (
          <div className="flex-1 min-h-0 flex gap-3 overflow-hidden">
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
                    setDhPage(1);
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
                    onClick={() => {
                      setSelectedDhNode(null);
                      setDhPage(1);
                    }}
                  >
                    重置全部
                  </Button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto bg-white p-2 rounded border border-gray-100">
                {dhTreeLoading ? (
                  <div className="text-center py-8">
                    <Spin size="small" />
                  </div>
                ) : derivedTreeData.length > 0 ? (
                  <Tree
                    showLine
                    defaultExpandAll
                    selectedKeys={selectedDhNode ? [selectedDhNode.key] : []}
                    treeData={derivedTreeData}
                    onSelect={(keys, info) => {
                      if (keys.length === 0) {
                        setSelectedDhNode(null);
                        setDhPage(1);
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
                      setDhPage(1);
                    }}
                  />
                ) : (
                  <div className="text-center py-8 text-gray-400 text-xs">
                    当前模型暂无已配置的派生层级，请在模型管理中创建
                  </div>
                )}
              </div>
            </div>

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
                    <Tag color="blue">当前层级全量主数据记录 ({dhTotal})</Tag>
                  )}
                </div>
                <Tag color="cyan">末级主实体: {dhLeafEntity.cnName.split(' (')[0]}</Tag>
              </div>

              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <Table<MemberRecord>
                  className="mdm-member-grid"
                  rowKey="$MemberMuid$"
                  size="small"
                  loading={dhLoading}
                  columns={dhColumns}
                  dataSource={dhRecords}
                  scroll={{ x: 'max-content', y: '100%' }}
                  onChange={(pagination, _filters, sorter) => {
                    const s = Array.isArray(sorter) ? sorter[0] : sorter;
                    const nextSortField = s && s.order && s.columnKey ? String(s.columnKey) : undefined;
                    const nextSortOrder = s && s.order ? (s.order === 'descend' ? 'desc' : 'asc') : undefined;
                    const sortChanged = nextSortField !== dhSortField || nextSortOrder !== dhSortOrder;
                    setDhSortField(nextSortField);
                    setDhSortOrder(nextSortOrder);
                    if (sortChanged) {
                      setDhPage(1);
                    } else if (pagination.current) {
                      setDhPage(pagination.current);
                    }
                    if (pagination.pageSize) setDhPageSize(pagination.pageSize);
                  }}
                  pagination={{
                    current: dhPage,
                    pageSize: dhPageSize,
                    total: dhTotal,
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
            <div className="flex items-center justify-between pb-2 border-b border-gray-200 shrink-0">
              <div className="flex items-center gap-2">
                <TagsOutlined className="text-blue-600 text-base" />
                <span className="font-bold text-sm text-gray-800">
                  {activeEntity.cnName.split(' (')[0]} 实体 集合
                </span>
                <Tag color="blue">{currentEntityCollections.length} 个集合</Tag>
              </div>
              <div className="text-xs text-gray-400">
                遵循 SQL Server MDS 集合规范 (tbl_{activeEntity.entityKey}_CN / tbl_{activeEntity.entityKey}_CM)
              </div>
            </div>

            <div className="flex-1 min-h-0 flex gap-3 overflow-hidden">
              <div className="w-[420px] shrink-0 border border-gray-200 rounded p-2.5 flex flex-col bg-gray-50/70 overflow-hidden">
                <div className="flex items-center justify-between mb-2 pb-2 border-b border-gray-200">
                  <Space size={4}>
                    <Button size="small" type="primary" icon={<PlusOutlined />} onClick={handleOpenAddCol}>
                      添加集合
                    </Button>
                    <Button size="small" disabled={!activeCollection} icon={<EditOutlined />} onClick={handleOpenEditCol}>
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
                      <Button size="small" danger disabled={!activeCollection} icon={<DeleteOutlined />}>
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

                <div className="flex-1 overflow-y-auto bg-white rounded border border-gray-100">
                  <Table<MdsCollectionDef>
                    size="small"
                    rowKey="id"
                    loading={collectionsLoading}
                    pagination={false}
                    dataSource={currentEntityCollections}
                    onRow={(rec) => ({
                      onClick: () => setSelectedColId(rec.id),
                      className: `cursor-pointer transition-colors ${
                        rec.id === activeCollection?.id ? 'bg-blue-50 font-medium' : 'hover:bg-gray-50'
                      }`,
                    })}
                    columns={[
                      {
                        title: 'Name',
                        dataIndex: 'name',
                        width: 140,
                        render: (v) => <span className="font-semibold text-gray-800">{v}</span>,
                      },
                      {
                        title: 'Code',
                        dataIndex: 'code',
                        width: 80,
                        render: (v) => <span className="font-mono text-blue-600 font-bold">{v}</span>,
                      },
                      {
                        title: '成员',
                        key: 'memberCount',
                        width: 65,
                        render: (_, r) => <Tag className="m-0 text-[10px]">{r.members?.length || 0}</Tag>,
                      },
                      {
                        title: '描述',
                        dataIndex: 'description',
                        ellipsis: true,
                        render: (v) => <span className="text-xs text-gray-400">{v || '-'}</span>,
                      },
                    ]}
                  />
                </div>
              </div>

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
                          <Tag color="blue">{activeCollection.members?.length || 0} 个成员</Tag>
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
                        dataSource={activeCollection.members || []}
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
                                    <Tag color="default" className="text-[10px] m-0">
                                      嵌套子集
                                    </Tag>
                                  </Space>
                                );
                              }
                              return <span className="font-semibold text-blue-700">{v}</span>;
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
                              <Tag color={t === 1 ? 'default' : 'purple'} className="m-0 text-[10px]">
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
                                min={0}
                                max={1}
                                step={0.01}
                                precision={2}
                                value={Number(w)}
                                style={{ width: 90 }}
                                onChange={(newWeight) =>
                                  handleUpdateMemberWeight(rec.memberCode, Number(newWeight ?? 0))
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
                                <Button size="small" type="text" danger icon={<DeleteOutlined />} />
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
            ? `新建 ${drawerTargetEntity.name} 成员`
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
                        checkedChildren="已启用"
                        unCheckedChildren="已停用"
                        disabled={isReadOnly || drawerMode === 'view'}
                      />
                    </Form.Item>
                    {editingRecord && (
                      <Form.Item label="系统 UUID ($MemberMuid$)" className="col-span-2">
                        <Input value={editingRecord.$MemberMuid$} disabled className="font-mono text-xs" />
                      </Form.Item>
                    )}
                  </div>
                  {(() => {
                    const knownGroups = ['基本信息', '业务属性', '扩展属性'];
                    const groups = [
                      ...knownGroups.map((grp) => ({
                        title: grp,
                        attrs: drawerTargetEntity.attributes.filter(
                          (a) => (a.attrGroup || '业务属性') === grp
                        ),
                      })),
                      {
                        title: '其他属性',
                        attrs: drawerTargetEntity.attributes.filter(
                          (a) => a.attrGroup && !knownGroups.includes(a.attrGroup)
                        ),
                      },
                    ];
                    return groups.map(({ title, attrs }) => {
                      if (attrs.length === 0) return null;
                      return (
                        <div key={title} className="mb-3">
                          <div className="text-xs font-semibold text-gray-500 border-b border-gray-100 pb-1 mb-2">
                            {title}
                          </div>
                          <div className="grid grid-cols-2 gap-x-3">
                            {attrs.map((attr) => (
                              <Form.Item
                                key={attr.name}
                                name={attr.name}
                                label={
                                  <Space size={4}>
                                    <span>{attr.label}</span>
                                    <span className="text-[11px] text-gray-400 font-mono">
                                      ({attr.name})
                                    </span>
                                  </Space>
                                }
                                rules={
                                  attr.required
                                    ? [{ required: true, message: `请填写${attr.label}` }]
                                    : undefined
                                }
                              >
                                {renderFormField(attr)}
                              </Form.Item>
                            ))}
                          </div>
                        </div>
                      );
                    });
                  })()}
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

                    <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded">
                      <div>
                        <div className="text-xs font-semibold text-gray-800 flex items-center gap-1.5">
                          <SafetyCertificateOutlined className="text-blue-600" />
                          <span>MDS 业务规则校验台账 (后端实时重验)</span>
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
                        loading={revalidating}
                        disabled={isReadOnly && pendingIssues === null && drawerMode !== 'create'}
                        icon={<ReloadOutlined />}
                        onClick={async () => {
                          setRevalidating(true);
                          try {
                            if (pendingIssues !== null || drawerMode === 'create' || !editingRecord) {
                              const currentFormVals = form.getFieldsValue();
                              const evalTarget = {
                                ...(editingRecord || {}),
                                ...currentFormVals,
                              };
                              const res = await ruleApi.testSample({
                                modelKey,
                                entityKey: drawerTargetEntity.entityKey,
                                versionId: currentVersion.id,
                                record: evalTarget,
                              });
                              if (res.autoFillChanges?.length > 0) {
                                const patch: Record<string, any> = {};
                                res.autoFillChanges.forEach((c: any) => {
                                  patch[c.field] = c.newValue;
                                });
                                form.setFieldsValue(patch);
                                setLastAutoFillChanges(res.autoFillChanges);
                              }
                              setPendingIssues(res.issues || []);
                              if (res.blockCount === 0 && res.warnCount === 0) {
                                message.success('重验完成：已符合全部规则规范，可安全保存！');
                              } else {
                                message.info(
                                  `重验完成：仍存在 ${res.blockCount} 项阻断与 ${res.warnCount} 项告警`
                                );
                              }
                            } else {
                              const res = await explorerApi.revalidateSingle(
                                modelKey,
                                drawerTargetEntity.entityKey,
                                editingRecord.$MemberMuid$,
                                currentVersion.id
                              );
                              setEditingRecord(res.record);
                              form.setFieldsValue(res.record);
                              if (res.autoFillChanges?.length > 0) {
                                setLastAutoFillChanges(res.autoFillChanges);
                              }
                              refreshActiveView();
                              const b = (res.issues || []).filter((i: any) => i.severity === 'BLOCK').length;
                              const w = (res.issues || []).filter((i: any) => i.severity === 'WARN').length;
                              if (b === 0 && w === 0) {
                                message.success('重验完成：已符合全部规则规范！');
                              } else {
                                message.info(`重验完成：仍存在 ${b} 项阻断与 ${w} 项告警`);
                              }
                            }
                          } catch (err: any) {
                            message.error(`立即重验失败: ${err?.message}`);
                          } finally {
                            setRevalidating(false);
                          }
                        }}
                      >
                        立即重验
                      </Button>
                    </div>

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
                      onClick={async () => {
                        if (!newAnnotationText.trim() || !editingRecord) return;
                        try {
                          await explorerApi.addAnnotation(
                            modelKey,
                            drawerTargetEntity.entityKey,
                            editingRecord.Code,
                            {
                              author: '张明远',
                              role: '数据治理负责人',
                              content: newAnnotationText.trim(),
                              tag: '业务备注',
                            },
                            currentVersion.id
                          );
                          setNewAnnotationText('');
                          await loadDrawerExtras(drawerTargetEntity.entityKey, editingRecord.Code);
                          refreshActiveView();
                          message.success('批注已记录');
                        } catch (err: any) {
                          message.error(`添加批注失败: ${err?.message}`);
                        }
                      }}
                    >
                      添加批注
                    </Button>
                  </div>
                  {drawerMetaLoading ? (
                    <Spin size="small" />
                  ) : (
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
                                    {a.tag && (
                                      <Tag color="blue" className="m-0 text-[10px]">
                                        {a.tag}
                                      </Tag>
                                    )}
                                    <span>{a.timestamp}</span>
                                  </div>
                                  <div className="mt-1 text-sm text-gray-700">{a.content}</div>
                                </div>
                              ),
                            }))
                          : [{ children: <Text type="secondary">暂无批注记录</Text> }]
                      }
                    />
                  )}
                </div>
              ),
            },
            {
              key: 'history',
              label: `变更审计 (${memberTransactions.length})`,
              disabled: drawerMode === 'create',
              children: (
                <div className="flex flex-col gap-3">
                  {drawerMetaLoading ? (
                    <Spin size="small" />
                  ) : memberTransactions.length === 0 ? (
                    <Alert type="info" showIcon message="当前成员暂无历史变更流水" />
                  ) : (
                    memberTransactions.map((tx) => (
                      <Card
                        key={tx.id}
                        size="small"
                        title={
                          <Space>
                            <Tag
                              color={
                                tx.action === 'CREATE'
                                  ? 'green'
                                  : tx.action === 'SOFT_DELETE'
                                    ? 'red'
                                    : tx.action === 'ROLLBACK'
                                      ? 'purple'
                                      : tx.action === 'AUTO_FILL'
                                        ? 'cyan'
                                        : 'blue'
                              }
                            >
                              {tx.action}
                            </Tag>
                            <span className="text-xs font-mono">Rev #{tx.revisionId}</span>
                            <span className="text-xs text-gray-500">{tx.timestamp}</span>
                          </Space>
                        }
                        extra={
                          <Tooltip
                            title={
                              tx.canRollback
                                ? '将成员回滚至该事务执行前快照'
                                : '该事务不含变更前快照，不支持回滚'
                            }
                          >
                            <Button
                              size="small"
                              icon={<RollbackOutlined />}
                              disabled={isReadOnly || !tx.canRollback}
                              onClick={() =>
                                Modal.confirm({
                                  title: '敏感操作回滚确认',
                                  content: `确认将 ${tx.memberCode} 回滚至修订号 #${tx.revisionId} 之前的快照吗？该操作将更新当前记录并生成 ROLLBACK 审计流水。`,
                                  onOk: async () => {
                                    try {
                                      const res = await explorerApi.rollbackTransaction(
                                        modelKey,
                                        drawerTargetEntity.entityKey,
                                        tx.id,
                                        currentVersion.id,
                                        '张明远'
                                      );
                                      setEditingRecord(res.record);
                                      form.setFieldsValue(res.record);
                                      await loadDrawerExtras(
                                        drawerTargetEntity.entityKey,
                                        res.record.Code
                                      );
                                      refreshActiveView();
                                      message.success(
                                        `已完成 ${tx.memberCode} 回滚，当前校验状态：${res.validationStatus}`
                                      );
                                    } catch (err: any) {
                                      message.error(`回滚失败: ${err?.message}`);
                                    }
                                  },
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
                          {(tx.diffs || []).map((d) => (
                            <Descriptions.Item key={d.field} label={`${d.label} (${d.field})`}>
                              <Space>
                                <span className="diff-old">{d.oldValue}</span>
                                <span>→</span>
                                <span className="diff-new">{d.newValue}</span>
                              </Space>
                            </Descriptions.Item>
                          ))}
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

      {/* 模态弹窗：新建 / 编辑集合 */}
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

      {/* 模态弹窗：编辑集合成员 */}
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
              ...currentEntityCollections
                .filter(
                  (c) =>
                    activeCollection &&
                    c.id !== activeCollection.id &&
                    !wouldCreateCycle(activeCollection.code, c.code, currentEntityCollections)
                )
                .map((c) => ({
                  key: `col:${c.code}`,
                  title: `【子集合】${c.name} (${c.code}) - 含 ${c.members?.length || 0} 成员`,
                  description: `集合 ${c.code}`,
                })),
              ...colCandidateLeaves.map((r) => ({
                key: `leaf:${r.code}`,
                title: `${r.name} (${r.code})`,
                description: r.code,
              })),
            ]}
            titles={['待选记录 / 子集合', '集合已选构成']}
            targetKeys={targetMemberKeys}
            onChange={(nextKeys) => setTargetMemberKeys(nextKeys as string[])}
            render={(item) => (
              <Space size={4}>
                {item.key.startsWith('col:') ? (
                  <Tag color="purple" className="m-0 text-[10px]">
                    集合
                  </Tag>
                ) : (
                  <Tag color="default" className="m-0 text-[10px]">
                    叶
                  </Tag>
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
