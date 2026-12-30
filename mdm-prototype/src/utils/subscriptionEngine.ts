import type {
  AttributeDef,
  DerivedHierarchyDef,
  EntityMeta,
  MdmVersion,
  MdsCollectionDef,
  MemberRecord,
  ModelKey,
  ModelMeta,
  MqBrokerType,
  MqConnector,
  MqDeliveryLog,
  MqTriggerType,
  SubFilterCondition,
  SubFilterOperator,
  SubscriptionApiKey,
  SubscriptionFormat,
  SubscriptionObjectType,
  SubscriptionView,
  TransactionRecord,
  VersionFlag,
} from '../types';

export interface FormatMetaInfo {
  format: SubscriptionFormat;
  objectType: SubscriptionObjectType;
  cnName: string;
  enName: string;
  tagColor: string;
  summary: string;
  fixedColumns?: { key: string; title: string; description?: string }[];
}

export const SUBSCRIPTION_OBJECT_META: Record<
  SubscriptionObjectType,
  { label: string; badgeColor: string; description: string }
> = {
  ENTITY: {
    label: '实体成员',
    badgeColor: 'blue',
    description: '订阅主实体、扩展实体或域字典成员数据（支持当前快照、变更流水、SCD Type 2 拉链历史）',
  },
  HIERARCHY: {
    label: '层级视图',
    badgeColor: 'purple',
    description: '订阅基于域引用构建的派生多维树（支持派生级别横向宽表、派生的父子纵向邻接表）',
  },
  COLLECTION: {
    label: '集合视图',
    badgeColor: 'cyan',
    description: '订阅实体下的业务自定义集合（支持集合元数据属性表、集合与成员归属权重明细表）',
  },
};

export const SUBSCRIPTION_FORMAT_META: Record<SubscriptionFormat, FormatMetaInfo> = {
  LEAF_CURRENT: {
    format: 'LEAF_CURRENT',
    objectType: 'ENTITY',
    cnName: '当前快照',
    enName: 'Leaf Current members',
    tagColor: 'blue',
    summary:
      '只输出指定版本（或版本标记）下当前最新、有效的成员数据，每个 Code 只保留 1 行（自动过滤已软删除记录）。',
  },
  LEAF_HISTORY: {
    format: 'LEAF_HISTORY',
    objectType: 'ENTITY',
    cnName: '变更流水',
    enName: 'Leaf Member history',
    tagColor: 'geekblue',
    summary:
      '输出成员在指定版本下的全部变更流水记录；同一 Code 每次新增、修改、软删除均产生一行，含当时字段值、变更时间与操作人。',
  },
  LEAF_SCD2: {
    format: 'LEAF_SCD2',
    objectType: 'ENTITY',
    cnName: '带有效期的拉链历史',
    enName: 'Leaf Member SCD Type 2',
    tagColor: 'volcano',
    summary:
      '保留同一 Code 的历史多版本行，按时间轴自动切分连续不重叠的有效期区间（ValidFrom / ValidTo / IsCurrent），最新有效行 ValidTo 为 NULL。',
  },
  DERIVED_LEVELS: {
    format: 'DERIVED_LEVELS',
    objectType: 'HIERARCHY',
    cnName: '派生级别',
    enName: 'Derived levels',
    tagColor: 'purple',
    summary: '横向展平的宽表：将派生层级从顶层到底层每一级拆为独立的 Code / Name 列，适合 BI/OLAP 汇总分析。',
  },
  DERIVED_PARENT_CHILD: {
    format: 'DERIVED_PARENT_CHILD',
    objectType: 'HIERARCHY',
    cnName: '派生的父子',
    enName: 'Derived parent-child',
    tagColor: 'magenta',
    summary: '纵向关联的邻接表：每行输出一条标准父子归属边（ParentCode / ChildCode / LevelNo），适合树控件与递归遍历。',
    fixedColumns: [
      { key: 'ParentCode', title: '父节点编码 (ParentCode)' },
      { key: 'ParentName', title: '父节点名称 (ParentName)' },
      { key: 'ChildCode', title: '子节点编码 (ChildCode)' },
      { key: 'ChildName', title: '子节点名称 (ChildName)' },
      { key: 'LevelNo', title: '层级深度 (LevelNo)' },
      { key: 'ChildEntity', title: '所属实体 (ChildEntity)' },
    ],
  },
  COLLECTION_ATTRS: {
    format: 'COLLECTION_ATTRS',
    objectType: 'COLLECTION',
    cnName: '集合属性',
    enName: 'Collection attributes',
    tagColor: 'cyan',
    summary:
      '输出实体下每个集合本身的元数据属性，每个集合占 1 行（含 Code、Name、Description、Owner、校验状态、创建/修改时间）。',
    fixedColumns: [
      { key: 'Code', title: '集合编码 (Code)' },
      { key: 'Name', title: '集合名称 (Name)' },
      { key: 'EntityKey', title: '所属实体 (EntityKey)' },
      { key: 'Description', title: '集合描述 (Description)' },
      { key: 'Owner', title: '负责人 (Owner)' },
      { key: 'MemberCount', title: '成员数量 (MemberCount)' },
      { key: 'ValidationStatus', title: '校验状态 (ValidationStatus)' },
      { key: 'CreatedAt', title: '创建时间 (CreatedAt)' },
      { key: 'UpdatedAt', title: '修改时间 (UpdatedAt)' },
    ],
  },
  COLLECTION_MEMBERS: {
    format: 'COLLECTION_MEMBERS',
    objectType: 'COLLECTION',
    cnName: '集合成员',
    enName: 'Collections (Members)',
    tagColor: 'teal',
    summary:
      '输出集合与成员之间的归属关系明细（展开集合内的每一个叶子成员或嵌套子集合，含权重 Weight 与排序号 SortOrder）。',
    fixedColumns: [
      { key: 'ParentCode', title: '集合编码 (ParentCode)' },
      { key: 'ParentName', title: '集合名称 (ParentName)' },
      { key: 'ChildCode', title: '成员编码 (ChildCode)' },
      { key: 'ChildName', title: '成员名称 (ChildName)' },
      { key: 'ChildType', title: '成员类型 (ChildType)' },
      { key: 'Weight', title: '权重 (Weight)' },
      { key: 'SortOrder', title: '排序号 (SortOrder)' },
    ],
  },
};

export const FORMATS_BY_OBJECT: Record<SubscriptionObjectType, SubscriptionFormat[]> = {
  ENTITY: ['LEAF_CURRENT', 'LEAF_HISTORY', 'LEAF_SCD2'],
  HIERARCHY: ['DERIVED_LEVELS', 'DERIVED_PARENT_CHILD'],
  COLLECTION: ['COLLECTION_ATTRS', 'COLLECTION_MEMBERS'],
};

export const SUB_FILTER_OP_LABELS: Record<SubFilterOperator, string> = {
  eq: '等于 (=)',
  neq: '不等于 (!=)',
  contains: '包含',
  notContains: '不包含',
  startsWith: '开头是',
  gt: '大于 (>)',
  gte: '大于等于 (>=)',
  lt: '小于 (<)',
  lte: '小于等于 (<=)',
  isEmpty: '为空',
  isNotEmpty: '不为空',
};

export function normalizeSubscription(sub: SubscriptionView): Required<
  Pick<SubscriptionView, 'objectType' | 'format' | 'versionBindMode'>
> &
  SubscriptionView {
  const objectType: SubscriptionObjectType = sub.objectType || 'ENTITY';
  const format: SubscriptionFormat =
    sub.format ||
    (objectType === 'HIERARCHY'
      ? 'DERIVED_LEVELS'
      : objectType === 'COLLECTION'
      ? 'COLLECTION_MEMBERS'
      : 'LEAF_CURRENT');
  const versionBindMode: 'FLAG' | 'VERSION' =
    sub.versionBindMode || (sub.versionId && !sub.versionFlag ? 'VERSION' : 'FLAG');
  const normalizedStatus: 'Active' | 'Disabled' = sub.status === 'Active' ? 'Active' : 'Disabled';
  return {
    ...sub,
    objectType,
    format,
    versionBindMode,
    status: normalizedStatus,
    protocols: sub.protocols || ['WEB_API'],
  };
}

export function extractDomainCode(val: any): string {
  if (val === null || val === undefined) return '';
  const str = String(val).trim();
  const m = str.match(/^([^\s{]+)\s*\{.*\}$/);
  return m ? m[1].trim() : str;
}

export function extractDomainName(val: any): string {
  if (val === null || val === undefined) return '';
  const str = String(val).trim();
  const m = str.match(/^[^\s{]+\s*\{(.*)\}$/);
  return m ? m[1].trim() : str;
}

import { maskValueByRule } from './securityMask';

export function maskSensitiveValue(val: any, rule?: AttributeDef['maskRule']): string {
  if (val === null || val === undefined || val === '') return '';
  return maskValueByRule(val, rule && rule !== 'none' ? rule : 'amount');
}

export function generateRandomApiKey(): { apiKey: string; keyPrefix: string } {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let rand = '';
  for (let i = 0; i < 24; i += 1) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  const apiKey = `mdm_ak_live_${rand}`;
  return { apiKey, keyPrefix: apiKey.slice(0, 16) };
}

export function maskApiKeyDisplay(apiKey: string): string {
  if (!apiKey || apiKey.length <= 16) return apiKey;
  return `${apiKey.slice(0, 15)}••••••••••••${apiKey.slice(-4)}`;
}

export function buildFilterSummary(
  conditions?: SubFilterCondition[],
  logic: 'AND' | 'OR' = 'AND'
): string {
  const valid = (conditions || []).filter(
    (c) =>
      c.field &&
      (c.operator === 'isEmpty' ||
        c.operator === 'isNotEmpty' ||
        (c.value !== undefined && String(c.value).trim() !== ''))
  );
  if (valid.length === 0) return '';
  return valid
    .map((c) => {
      if (c.operator === 'isEmpty') return `${c.field} IS EMPTY`;
      if (c.operator === 'isNotEmpty') return `${c.field} IS NOT EMPTY`;
      return `${c.field} ${c.operator} '${c.value}'`;
    })
    .join(` ${logic} `);
}

function matchSingleCondition(row: Record<string, any>, cond: SubFilterCondition): boolean {
  const raw = row[cond.field];
  const isEmpty = raw === null || raw === undefined || String(raw).trim() === '';
  if (cond.operator === 'isEmpty') return isEmpty;
  if (cond.operator === 'isNotEmpty') return !isEmpty;

  const target = String(cond.value ?? '').trim();
  if (!target) return true;
  if (isEmpty) return cond.operator === 'neq' || cond.operator === 'notContains';

  const rawStr = String(raw);
  const rawLower = rawStr.toLowerCase();
  const targetLower = target.toLowerCase();

  switch (cond.operator) {
    case 'eq':
      return rawLower === targetLower || extractDomainCode(rawStr).toLowerCase() === targetLower;
    case 'neq':
      return rawLower !== targetLower && extractDomainCode(rawStr).toLowerCase() !== targetLower;
    case 'contains':
      return rawLower.includes(targetLower);
    case 'notContains':
      return !rawLower.includes(targetLower);
    case 'startsWith':
      return rawLower.startsWith(targetLower);
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const n1 = Number(String(rawStr).replace(/,/g, ''));
      const n2 = Number(target.replace(/,/g, ''));
      if (!Number.isNaN(n1) && !Number.isNaN(n2)) {
        if (cond.operator === 'gt') return n1 > n2;
        if (cond.operator === 'gte') return n1 >= n2;
        if (cond.operator === 'lt') return n1 < n2;
        return n1 <= n2;
      }
      if (cond.operator === 'gt') return rawStr > target;
      if (cond.operator === 'gte') return rawStr >= target;
      if (cond.operator === 'lt') return rawStr < target;
      return rawStr <= target;
    }
    default:
      return true;
  }
}

function applyConditions(
  rows: Record<string, any>[],
  conditions?: SubFilterCondition[],
  logic: 'AND' | 'OR' = 'AND',
  legacyRowFilter?: string
): Record<string, any>[] {
  const activeConds = (conditions || []).filter(
    (c) =>
      c.field &&
      (c.operator === 'isEmpty' ||
        c.operator === 'isNotEmpty' ||
        (c.value !== undefined && String(c.value).trim() !== ''))
  );

  return rows.filter((row) => {
    if (activeConds.length > 0) {
      return logic === 'OR'
        ? activeConds.some((c) => matchSingleCondition(row, c))
        : activeConds.every((c) => matchSingleCondition(row, c));
    }
    // 兼容旧文本 rowFilter 中的常见验证成功语义
    if (legacyRowFilter && legacyRowFilter.includes('验证成功')) {
      if (row.$ValidationStatus$ && row.$ValidationStatus$ !== '验证成功') {
        return false;
      }
    }
    return true;
  });
}

export interface SubscriptionQueryContext {
  models: Record<string, ModelMeta>;
  versions: MdmVersion[];
  flags: VersionFlag[];
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
  transactions: TransactionRecord[];
  collections: MdsCollectionDef[];
}

export interface SubscriptionOutputColumn {
  key: string;
  title: string;
  isSystem?: boolean;
  isMasked?: boolean;
}

export interface SubscriptionPreviewResult {
  resolvedVersion?: MdmVersion;
  resolvedBindLabel: string;
  sourceLabel: string;
  formatMeta: FormatMetaInfo;
  columns: SubscriptionOutputColumn[];
  records: Record<string, any>[];
  total: number;
}

export function resolveSubscriptionVersion(
  sub: SubscriptionView,
  versions: MdmVersion[],
  flags: VersionFlag[]
): { version?: MdmVersion; bindLabel: string } {
  const norm = normalizeSubscription(sub);
  const modelVersions = versions.filter((v) => v.modelKey === norm.modelKey);
  if (norm.versionBindMode === 'VERSION' && norm.versionId) {
    const found = modelVersions.find((v) => v.id === norm.versionId) || modelVersions[0];
    return {
      version: found,
      bindLabel: found ? `${found.name} [${found.status}]` : norm.versionId,
    };
  }
  const flagName = norm.versionFlag || 'Current';
  const flag = flags.find((f) => f.modelKey === norm.modelKey && f.flagName === flagName);
  const found =
    (flag && modelVersions.find((v) => v.id === flag.versionId)) || modelVersions[0];
  return {
    version: found,
    bindLabel: found ? `标记 ${flagName} ➔ ${found.name}` : `标记 ${flagName}`,
  };
}

export function getSubscriptionSourceLabel(
  sub: SubscriptionView,
  models: Record<string, ModelMeta>,
  collections: MdsCollectionDef[]
): string {
  const norm = normalizeSubscription(sub);
  const model = models[norm.modelKey];
  if (!model) return norm.entityKey || norm.hierarchyId || '-';

  if (norm.objectType === 'HIERARCHY') {
    const dh = (model.derivedHierarchies || []).find((h) => h.id === norm.hierarchyId);
    return dh ? dh.name : norm.hierarchyId || '未指定层级';
  }
  if (norm.objectType === 'COLLECTION') {
    const entity = model.entities.find((e) => e.key === norm.entityKey);
    const entityLabel = entity ? entity.cnName : norm.entityKey || '实体';
    if (norm.format === 'COLLECTION_ATTRS' || !norm.collectionCode || norm.collectionCode === 'ALL') {
      return `${entityLabel} · 全部集合`;
    }
    const col = collections.find(
      (c) =>
        c.modelKey === norm.modelKey &&
        c.entityKey === norm.entityKey &&
        c.code === norm.collectionCode
    );
    return col ? `${entityLabel} · ${col.name} (${col.code})` : `${entityLabel} · ${norm.collectionCode}`;
  }
  const entity = model.entities.find((e) => e.key === norm.entityKey);
  return entity ? entity.cnName : norm.entityKey || '-';
}

function projectEntityField(
  rec: Record<string, any>,
  field: string,
  maskedSet: Set<string>,
  attrMap: Map<string, AttributeDef>
): any {
  const val = rec[field];
  if (maskedSet.has(field)) {
    const attr = attrMap.get(field);
    return maskSensitiveValue(val, attr?.maskRule);
  }
  return val;
}

function resolveEntityColumns(
  entity: EntityMeta | undefined,
  selectedFields: string[],
  maskedSet: Set<string>
): { fields: string[]; attrMap: Map<string, AttributeDef>; columns: SubscriptionOutputColumn[] } {
  const attrMap = new Map<string, AttributeDef>();
  (entity?.attributes || []).forEach((a) => attrMap.set(a.name, a));
  const defaultFields = entity
    ? entity.attributes.map((a) => a.name)
    : ['Code', 'Name'];
  const fields =
    selectedFields && selectedFields.length > 0 ? selectedFields : defaultFields;

  const columns: SubscriptionOutputColumn[] = fields.map((f) => {
    const attr = attrMap.get(f);
    return {
      key: f,
      title: attr ? `${attr.label} (${f})` : f,
      isMasked: maskedSet.has(f),
    };
  });
  return { fields, attrMap, columns };
}

/**
 * 基于当前成员与事务流水反推每个成员按时间升序的历史版本链（用于 LEAF_HISTORY 与 LEAF_SCD2）
 */
function reconstructMemberTimeline(
  members: MemberRecord[],
  transactions: TransactionRecord[],
  versionCreatedAt: string
): {
  member: MemberRecord;
  events: {
    action: TransactionRecord['action'];
    timestamp: string;
    operator: string;
    revisionId: number;
    summary: string;
    snapshot: Record<string, any>;
  }[];
}[] {
  const baseTime =
    versionCreatedAt && versionCreatedAt.length >= 10
      ? `${versionCreatedAt.slice(0, 10)} 09:00:00`
      : '2026-01-01 09:00:00';

  const txByCode = new Map<string, TransactionRecord[]>();
  transactions.forEach((tx) => {
    const arr = txByCode.get(tx.memberCode) || [];
    arr.push(tx);
    txByCode.set(tx.memberCode, arr);
  });

  // 将具有多条变更的成员排在前面，便于原型直观查看历史与 SCD2 拉链效果
  const sortedMembers = [...members].sort((a, b) => {
    const ca = (txByCode.get(a.Code) || []).length;
    const cb = (txByCode.get(b.Code) || []).length;
    if (cb !== ca) return cb - ca;
    return String(a.Code).localeCompare(String(b.Code));
  });

  return sortedMembers.map((member) => {
    const memberTxs = [...(txByCode.get(member.Code) || [])].sort((a, b) =>
      a.timestamp.localeCompare(b.timestamp)
    );

    if (memberTxs.length === 0) {
      return {
        member,
        events: [
          {
            action: 'CREATE',
            timestamp: baseTime,
            operator: '系统初始化',
            revisionId: member.$RevisionId$ || 10001,
            summary: '初始建档入库',
            snapshot: { ...member },
          },
        ],
      };
    }

    // 从当前最新快照逆向回退 diffs，推算每次变更前后的准确快照
    const snapshotsAfter: Record<string, any>[] = new Array(memberTxs.length);
    let cursor: Record<string, any> = { ...member };
    for (let i = memberTxs.length - 1; i >= 0; i -= 1) {
      snapshotsAfter[i] = { ...cursor };
      const tx = memberTxs[i];
      const before = { ...cursor };
      (tx.diffs || []).forEach((d) => {
        before[d.field] = d.oldValue;
      });
      if (tx.action === 'SOFT_DELETE') {
        before.isDeleted = false;
      }
      cursor = before;
    }

    const hasExplicitCreate = memberTxs[0].action === 'CREATE';
    const events: {
      action: TransactionRecord['action'];
      timestamp: string;
      operator: string;
      revisionId: number;
      summary: string;
      snapshot: Record<string, any>;
    }[] = [];

    if (!hasExplicitCreate) {
      events.push({
        action: 'CREATE',
        timestamp: baseTime,
        operator: '系统初始化',
        revisionId: Math.max(10000, (memberTxs[0].revisionId || 50000) - 200),
        summary: '初始建档入库',
        snapshot: { ...cursor },
      });
    }

    memberTxs.forEach((tx, idx) => {
      const diffDesc =
        tx.diffs && tx.diffs.length > 0
          ? tx.diffs.map((d) => `${d.label || d.field}: ${d.oldValue} → ${d.newValue}`).join('；')
          : tx.action === 'SOFT_DELETE'
          ? '成员归档软删除'
          : tx.action === 'RESTORE'
          ? '成员恢复生效'
          : '成员属性变更';
      events.push({
        action: tx.action,
        timestamp: tx.timestamp,
        operator: tx.operator,
        revisionId: tx.revisionId,
        summary: diffDesc,
        snapshot: snapshotsAfter[idx],
      });
    });

    return { member, events };
  });
}

function buildDerivedLevelsData(
  dh: DerivedHierarchyDef | undefined,
  model: ModelMeta | undefined,
  modelData: Record<string, MemberRecord[]>
): { columns: SubscriptionOutputColumn[]; rows: Record<string, any>[] } {
  if (!dh || !model || dh.levels.length === 0) {
    return { columns: [], rows: [] };
  }
  const sortedLevels = [...dh.levels].sort((a, b) => a.level - b.level);
  const columns: SubscriptionOutputColumn[] = [];
  sortedLevels.forEach((lv) => {
    const label = lv.displayName || lv.entityKey;
    columns.push({ key: `L${lv.level}_Code`, title: `L${lv.level} ${label}编码` });
    columns.push({ key: `L${lv.level}_Name`, title: `L${lv.level} ${label}名称` });
  });

  // 为每一层建立 Code -> MemberRecord 索引
  const indexByEntity = new Map<string, Map<string, MemberRecord>>();
  sortedLevels.forEach((lv) => {
    const list = (modelData[lv.entityKey] || []).filter((r) => !r.isDeleted);
    const map = new Map<string, MemberRecord>();
    list.forEach((r) => map.set(String(r.Code), r));
    indexByEntity.set(lv.entityKey, map);
  });

  const bottomLevel = sortedLevels[sortedLevels.length - 1];
  const leafRecords = (modelData[bottomLevel.entityKey] || []).filter((r) => !r.isDeleted);

  const rows = leafRecords.map((leaf) => {
    const chain: (MemberRecord | undefined)[] = new Array(sortedLevels.length);
    chain[sortedLevels.length - 1] = leaf;
    for (let i = sortedLevels.length - 1; i > 0; i -= 1) {
      const currRec = chain[i];
      const fkAttr = sortedLevels[i].foreignKeyAttr;
      const parentEntityKey = sortedLevels[i - 1].entityKey;
      if (currRec && fkAttr) {
        const parentCode = extractDomainCode(currRec[fkAttr]);
        chain[i - 1] = indexByEntity.get(parentEntityKey)?.get(parentCode);
      }
    }
    const row: Record<string, any> = {};
    sortedLevels.forEach((lv, idx) => {
      const node = chain[idx];
      const fallbackRaw =
        !node && idx < sortedLevels.length - 1 && chain[idx + 1] && sortedLevels[idx + 1].foreignKeyAttr
          ? chain[idx + 1]![sortedLevels[idx + 1].foreignKeyAttr!]
          : undefined;
      row[`L${lv.level}_Code`] = node
        ? node.Code
        : fallbackRaw
        ? extractDomainCode(fallbackRaw) || 'UNASSIGNED'
        : 'UNASSIGNED';
      row[`L${lv.level}_Name`] = node
        ? node.Name
        : fallbackRaw
        ? extractDomainName(fallbackRaw) || '未归类'
        : '未归类';
    });
    return row;
  });

  return { columns, rows };
}

function buildDerivedParentChildData(
  dh: DerivedHierarchyDef | undefined,
  model: ModelMeta | undefined,
  modelData: Record<string, MemberRecord[]>
): { columns: SubscriptionOutputColumn[]; rows: Record<string, any>[] } {
  const columns: SubscriptionOutputColumn[] = (
    SUBSCRIPTION_FORMAT_META.DERIVED_PARENT_CHILD.fixedColumns || []
  ).map((c) => ({ key: c.key, title: c.title }));
  if (!dh || !model || dh.levels.length === 0) {
    return { columns, rows: [] };
  }

  const sortedLevels = [...dh.levels].sort((a, b) => a.level - b.level);
  const indexByEntity = new Map<string, Map<string, MemberRecord>>();
  sortedLevels.forEach((lv) => {
    const list = (modelData[lv.entityKey] || []).filter((r) => !r.isDeleted);
    const map = new Map<string, MemberRecord>();
    list.forEach((r) => map.set(String(r.Code), r));
    indexByEntity.set(lv.entityKey, map);
  });

  const rows: Record<string, any>[] = [];
  // Level 1 -> ROOT
  const topLevel = sortedLevels[0];
  const topRecords = (modelData[topLevel.entityKey] || []).filter((r) => !r.isDeleted);
  topRecords.forEach((r) => {
    rows.push({
      ParentCode: 'ROOT',
      ParentName: `${dh.name} (根节点)`,
      ChildCode: r.Code,
      ChildName: r.Name,
      LevelNo: 1,
      ChildEntity: topLevel.displayName || topLevel.entityKey,
    });
  });

  // Level 2..N -> Parent Level
  for (let i = 1; i < sortedLevels.length; i += 1) {
    const lv = sortedLevels[i];
    const parentLv = sortedLevels[i - 1];
    const parentMap = indexByEntity.get(parentLv.entityKey);
    const currRecords = (modelData[lv.entityKey] || []).filter((r) => !r.isDeleted);
    currRecords.forEach((r) => {
      const rawFk = lv.foreignKeyAttr ? r[lv.foreignKeyAttr] : '';
      const parentCode = extractDomainCode(rawFk) || 'UNASSIGNED';
      const parentRec = parentMap?.get(parentCode);
      const parentName = parentRec
        ? parentRec.Name
        : extractDomainName(rawFk) || (parentCode === 'UNASSIGNED' ? '未归类节点' : parentCode);
      rows.push({
        ParentCode: parentCode,
        ParentName: parentName,
        ChildCode: r.Code,
        ChildName: r.Name,
        LevelNo: lv.level,
        ChildEntity: lv.displayName || lv.entityKey,
      });
    });
  }

  return { columns, rows };
}

export function executeSubscriptionQuery(
  rawSub: SubscriptionView,
  ctx: SubscriptionQueryContext
): SubscriptionPreviewResult {
  const sub = normalizeSubscription(rawSub);
  const formatMeta = SUBSCRIPTION_FORMAT_META[sub.format];
  const { version, bindLabel } = resolveSubscriptionVersion(sub, ctx.versions, ctx.flags);
  const sourceLabel = getSubscriptionSourceLabel(sub, ctx.models, ctx.collections);
  const model = ctx.models[sub.modelKey];
  const modelData = ctx.dataMap[sub.modelKey] || {};
  const maskedSet = new Set(sub.maskedFields || []);

  // 1. 层级视图
  if (sub.objectType === 'HIERARCHY') {
    const dh =
      (model?.derivedHierarchies || []).find((h) => h.id === sub.hierarchyId) ||
      model?.derivedHierarchies?.[0];
    const built =
      sub.format === 'DERIVED_PARENT_CHILD'
        ? buildDerivedParentChildData(dh, model, modelData)
        : buildDerivedLevelsData(dh, model, modelData);
    const filtered = applyConditions(
      built.rows,
      sub.filterConditions,
      sub.filterLogic,
      sub.rowFilter
    );
    return {
      resolvedVersion: version,
      resolvedBindLabel: bindLabel,
      sourceLabel,
      formatMeta,
      columns: built.columns,
      records: filtered,
      total: filtered.length,
    };
  }

  // 2. 集合视图
  if (sub.objectType === 'COLLECTION') {
    const entityCols = ctx.collections.filter(
      (c) =>
        c.modelKey === sub.modelKey &&
        (!sub.entityKey || c.entityKey === sub.entityKey)
    );
    if (sub.format === 'COLLECTION_ATTRS') {
      const columns: SubscriptionOutputColumn[] = (
        SUBSCRIPTION_FORMAT_META.COLLECTION_ATTRS.fixedColumns || []
      ).map((c) => ({ key: c.key, title: c.title }));
      const rows = entityCols.map((c) => ({
        Code: c.code,
        Name: c.name,
        EntityKey: c.entityKey,
        Description: c.description || '-',
        Owner: c.owner || '张明远',
        MemberCount: c.members.length,
        ValidationStatus: '验证成功',
        CreatedAt: version?.createdAt || '2026-01-05 10:00',
        UpdatedAt: sub.updatedAt || '2026-12-06 10:00',
      }));
      const filtered = applyConditions(rows, sub.filterConditions, sub.filterLogic, sub.rowFilter);
      return {
        resolvedVersion: version,
        resolvedBindLabel: bindLabel,
        sourceLabel,
        formatMeta,
        columns,
        records: filtered,
        total: filtered.length,
      };
    }

    // COLLECTION_MEMBERS
    const targetCols =
      sub.collectionCode && sub.collectionCode !== 'ALL'
        ? entityCols.filter((c) => c.code === sub.collectionCode)
        : entityCols;
    const columns: SubscriptionOutputColumn[] = (
      SUBSCRIPTION_FORMAT_META.COLLECTION_MEMBERS.fixedColumns || []
    ).map((c) => ({ key: c.key, title: c.title }));
    const rows: Record<string, any>[] = [];
    targetCols.forEach((col) => {
      [...col.members]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .forEach((m) => {
          rows.push({
            ParentCode: col.code,
            ParentName: col.name,
            ChildCode: m.memberCode,
            ChildName: m.memberName,
            ChildType: m.childType === 3 ? 'Collection (嵌套集合)' : 'Leaf (叶成员)',
            Weight: m.weight,
            SortOrder: m.sortOrder,
          });
        });
    });
    const filtered = applyConditions(rows, sub.filterConditions, sub.filterLogic, sub.rowFilter);
    return {
      resolvedVersion: version,
      resolvedBindLabel: bindLabel,
      sourceLabel,
      formatMeta,
      columns,
      records: filtered,
      total: filtered.length,
    };
  }

  // 3. 实体成员（LEAF_CURRENT / LEAF_HISTORY / LEAF_SCD2）
  const entity =
    model?.entities.find((e) => e.key === sub.entityKey) || model?.entities[0];
  const rawMembers = (entity ? modelData[entity.key] : []) || [];
  const { fields, attrMap, columns: baseColumns } = resolveEntityColumns(
    entity,
    sub.fields,
    maskedSet
  );

  if (sub.format === 'LEAF_CURRENT') {
    const activeMembers = rawMembers.filter((m) => !m.isDeleted);
    const filteredMembers = applyConditions(
      activeMembers,
      sub.filterConditions,
      sub.filterLogic,
      sub.rowFilter
    );
    const projected = filteredMembers.map((rec) => {
      const item: Record<string, any> = {};
      fields.forEach((f) => {
        item[f] = projectEntityField(rec, f, maskedSet, attrMap);
      });
      return item;
    });
    return {
      resolvedVersion: version,
      resolvedBindLabel: bindLabel,
      sourceLabel,
      formatMeta,
      columns: baseColumns,
      records: projected,
      total: projected.length,
    };
  }

  const entityCodeSet = new Set(rawMembers.map((m) => m.Code));
  const entityTxs = ctx.transactions.filter((tx) => entityCodeSet.has(tx.memberCode));
  const timelines = reconstructMemberTimeline(
    rawMembers,
    entityTxs,
    version?.createdAt || '2026-01-01'
  );

  if (sub.format === 'LEAF_HISTORY') {
    const historyColumns: SubscriptionOutputColumn[] = [
      ...baseColumns.slice(0, 2),
      { key: 'ChangeAction', title: '变更动作 (Action)', isSystem: true },
      { key: 'ChangedAt', title: '变更时间 (ChangedAt)', isSystem: true },
      { key: 'Operator', title: '操作人 (Operator)', isSystem: true },
      { key: 'RevisionId', title: '修订号 (RevisionId)', isSystem: true },
      { key: 'ChangeSummary', title: '变更摘要 (ChangeSummary)', isSystem: true },
      ...baseColumns.slice(2),
    ];
    const rows: Record<string, any>[] = [];
    timelines.forEach(({ events }) => {
      events.forEach((ev) => {
        const row: Record<string, any> = {};
        fields.forEach((f) => {
          row[f] = projectEntityField(ev.snapshot, f, maskedSet, attrMap);
        });
        row.ChangeAction = ev.action;
        row.ChangedAt = ev.timestamp;
        row.Operator = ev.operator;
        row.RevisionId = ev.revisionId;
        row.ChangeSummary = ev.summary;
        rows.push(row);
      });
    });
    const filtered = applyConditions(rows, sub.filterConditions, sub.filterLogic, sub.rowFilter);
    return {
      resolvedVersion: version,
      resolvedBindLabel: bindLabel,
      sourceLabel,
      formatMeta,
      columns: historyColumns,
      records: filtered,
      total: filtered.length,
    };
  }

  // LEAF_SCD2：按时间轴首尾衔接切分 ValidFrom / ValidTo / IsCurrent
  const scdColumns: SubscriptionOutputColumn[] = [
    ...baseColumns.slice(0, 2),
    { key: 'ScdVersion', title: '拉链版本 (ScdVer)', isSystem: true },
    { key: 'ValidFrom', title: '生效时间 (ValidFrom)', isSystem: true },
    { key: 'ValidTo', title: '失效时间 (ValidTo)', isSystem: true },
    { key: 'IsCurrent', title: '当前有效 (IsCurrent)', isSystem: true },
    ...baseColumns.slice(2),
  ];
  const scdRows: Record<string, any>[] = [];
  timelines.forEach(({ events }) => {
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      const nextEv = events[i + 1];
      // 若当前事件自身是 SOFT_DELETE，则上一版本的 ValidTo 截断于此删除时间，不再生成新的有效维度行
      if (ev.action === 'SOFT_DELETE') {
        continue;
      }
      const validFrom = ev.timestamp;
      const validTo = nextEv ? nextEv.timestamp : null;
      const isCurrent = validTo === null && !ev.snapshot.isDeleted;
      const row: Record<string, any> = {};
      fields.forEach((f) => {
        row[f] = projectEntityField(ev.snapshot, f, maskedSet, attrMap);
      });
      row.ScdVersion = i + 1;
      row.ValidFrom = validFrom;
      row.ValidTo = validTo;
      row.IsCurrent = isCurrent;
      scdRows.push(row);
    }
  });

  const filteredScd = applyConditions(
    scdRows,
    sub.filterConditions,
    sub.filterLogic,
    sub.rowFilter
  );
  return {
    resolvedVersion: version,
    resolvedBindLabel: bindLabel,
    sourceLabel,
    formatMeta,
    columns: scdColumns,
    records: filteredScd,
    total: filteredScd.length,
  };
}

export interface SimulatedApiResponse {
  httpStatus: 200 | 401 | 403 | 404;
  errorCode?: string;
  latencyMs: number;
  endpoint: string;
  payload: Record<string, any>;
}

/**
 * 模拟 Web API + API Key 绑定鉴权网关
 */
export function simulateWebApiRequest(
  sub: SubscriptionView,
  providedApiKeyValue: string | undefined,
  allApiKeys: SubscriptionApiKey[],
  ctx: SubscriptionQueryContext,
  page = 1,
  pageSize = 10
): SimulatedApiResponse {
  const norm = normalizeSubscription(sub);
  const endpoint = `/api/v1/open/subscriptions/${norm.viewCode}`;
  const nowTs = Date.now();

  if (norm.status !== 'Active') {
    return {
      httpStatus: 403,
      errorCode: 'SUBSCRIPTION_DISABLED',
      latencyMs: 6,
      endpoint,
      payload: {
        code: 403,
        error: 'SUBSCRIPTION_DISABLED',
        message: `订阅服务 [${norm.viewCode}] 当前处于已禁用状态，拒绝外部数据拉取。`,
        timestamp: nowTs,
      },
    };
  }

  const trimmedKey = (providedApiKeyValue || '').trim();
  if (!trimmedKey) {
    return {
      httpStatus: 401,
      errorCode: 'MISSING_API_KEY',
      latencyMs: 4,
      endpoint,
      payload: {
        code: 401,
        error: 'MISSING_API_KEY',
        message: '请求头缺少 X-API-Key 访问凭证；Web API 必须绑定有效 API Key 后方可访问。',
        timestamp: nowTs,
      },
    };
  }

  const matchedKey = allApiKeys.find((k) => k.apiKey === trimmedKey);
  if (!matchedKey) {
    return {
      httpStatus: 401,
      errorCode: 'INVALID_API_KEY',
      latencyMs: 5,
      endpoint,
      payload: {
        code: 401,
        error: 'INVALID_API_KEY',
        message: '提供的 X-API-Key 无效或不存在。',
        timestamp: nowTs,
      },
    };
  }

  if (matchedKey.status !== 'Active') {
    return {
      httpStatus: 401,
      errorCode: 'API_KEY_DISABLED',
      latencyMs: 5,
      endpoint,
      payload: {
        code: 401,
        error: 'API_KEY_DISABLED',
        message: `API Key [${matchedKey.name}] 已被管理员禁用，无法访问任何订阅数据。`,
        timestamp: nowTs,
      },
    };
  }

  if (!matchedKey.boundSubscriptionIds.includes(norm.id)) {
    return {
      httpStatus: 403,
      errorCode: 'API_KEY_NOT_AUTHORIZED',
      latencyMs: 7,
      endpoint,
      payload: {
        code: 403,
        error: 'API_KEY_NOT_AUTHORIZED',
        message: `API Key [${matchedKey.name}] 未绑定订阅服务 [${norm.viewCode}]，无权访问该数据视图。`,
        timestamp: nowTs,
      },
    };
  }

  const result = executeSubscriptionQuery(norm, ctx);
  const start = (page - 1) * pageSize;
  const sliced = result.records.slice(start, start + pageSize);

  return {
    httpStatus: 200,
    latencyMs: 18,
    endpoint,
    payload: {
      code: 200,
      message: 'success',
      data: {
        subscriptionCode: norm.viewCode,
        subscriptionName: norm.name,
        modelKey: norm.modelKey,
        objectType: norm.objectType,
        format: norm.format,
        resolvedVersion: result.resolvedVersion?.name || 'VERSION_1',
        authorizedClient: matchedKey.name,
        page,
        pageSize,
        total: result.total,
        records: sliced,
      },
      timestamp: nowTs,
    },
  };
}

export const MQ_BROKER_META: Record<
  MqBrokerType,
  { label: string; color: string; topicLabel: string; routingLabel: string }
> = {
  KAFKA: {
    label: 'Apache Kafka',
    color: 'geekblue',
    topicLabel: 'Topic 名称',
    routingLabel: 'Partition Key 前缀（可选）',
  },
  RABBITMQ: {
    label: 'RabbitMQ',
    color: 'orange',
    topicLabel: 'Exchange 名称',
    routingLabel: 'Routing Key',
  },
  ROCKETMQ: {
    label: 'Apache RocketMQ',
    color: 'purple',
    topicLabel: 'Topic 名称',
    routingLabel: 'Message Tag',
  },
};

export const MQ_TRIGGER_META: Record<
  MqTriggerType,
  { label: string; desc: string; color: string }
> = {
  REALTIME_CHANGE: {
    label: '实时变更推送',
    desc: '成员新增/修改/软删除或暂存合并通过校验后实时投递',
    color: 'blue',
  },
  VERSION_COMMIT: {
    label: '版本封版与切标推送',
    desc: '模型版本 Commit 或 VersionFlag 切换时广播发布事件',
    color: 'purple',
  },
  MANUAL_REPLAY: {
    label: '允许手工补推',
    desc: '支持在控制台按需触发全量或增量重推',
    color: 'cyan',
  },
};

export function buildMqCloudEventEnvelope(
  sub: SubscriptionView,
  eventType: MqDeliveryLog['eventType'],
  records: Record<string, any>[],
  resolvedVersionName: string,
  eventId?: string
): Record<string, any> {
  const norm = normalizeSubscription(sub);
  const id = eventId || `evt_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  return {
    specversion: '1.0',
    id,
    source: `/mdm/models/${norm.modelKey}/subscriptions/${norm.viewCode}`,
    type: `com.mdm.subscription.${eventType.toLowerCase()}`,
    time: new Date().toISOString(),
    datacontenttype: 'application/json',
    mdm: {
      subscriptionCode: norm.viewCode,
      subscriptionName: norm.name,
      modelKey: norm.modelKey,
      version: resolvedVersionName,
      objectType: norm.objectType,
      format: norm.format,
      recordCount: records.length,
    },
    data: records.slice(0, 10),
  };
}

export function simulateMqPublish(
  sub: SubscriptionView,
  connector: MqConnector | undefined,
  eventType: MqDeliveryLog['eventType'],
  ctx: SubscriptionQueryContext
): MqDeliveryLog {
  const norm = normalizeSubscription(sub);
  const mqCfg = norm.mqConfig;
  const result = executeSubscriptionQuery(norm, ctx);
  const records =
    eventType === 'UPDATED' || eventType === 'CREATED'
      ? result.records.slice(0, 1)
      : result.records;
  const eventId = `evt_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 6)}`;
  const resolvedVersionName = result.resolvedVersion?.name || 'VERSION_1';
  const payloadPreview = buildMqCloudEventEnvelope(
    norm,
    eventType,
    records,
    resolvedVersionName,
    eventId
  );
  const firstCode = records[0]?.Code || records[0]?.ChildCode || norm.viewCode;
  const messageKey =
    mqCfg?.keyStrategy === 'SUBSCRIPTION_CODE'
      ? norm.viewCode
      : mqCfg?.keyStrategy === 'NONE'
      ? '-'
      : `${norm.entityKey || norm.objectType}:${firstCode}`;
  const sentAt = new Date().toISOString().slice(0, 19).replace('T', ' ');

  if (norm.status !== 'Active') {
    return {
      id: `mqlog-${Date.now()}`,
      subscriptionId: norm.id,
      connectorName: connector?.name || '未配置连接器',
      brokerType: connector?.brokerType || 'KAFKA',
      topic: mqCfg?.topic || `mdm.sub.${norm.viewCode}`,
      eventId,
      eventType,
      messageKey,
      recordCount: 0,
      status: 'DEAD',
      retryCount: 0,
      latencyMs: 5,
      sentAt,
      errorMessage: `订阅服务 [${norm.viewCode}] 已禁用，投递任务已中止`,
      payloadPreview,
    };
  }

  if (!connector || connector.status !== 'Active') {
    return {
      id: `mqlog-${Date.now()}`,
      subscriptionId: norm.id,
      connectorName: connector?.name || '未绑定连接器',
      brokerType: connector?.brokerType || 'KAFKA',
      topic: mqCfg?.topic || `mdm.sub.${norm.viewCode}`,
      eventId,
      eventType,
      messageKey,
      recordCount: 0,
      status: 'DEAD',
      retryCount: mqCfg?.maxRetries ?? 3,
      latencyMs: 120,
      sentAt,
      errorMessage: connector
        ? `MQ 连接器 [${connector.name}] 当前处于禁用状态，无法建立 Broker 连接`
        : '未关联有效的 MQ 连接器，投递失败进入死信',
      payloadPreview,
    };
  }

  return {
    id: `mqlog-${Date.now()}`,
    subscriptionId: norm.id,
    connectorName: connector.name,
    brokerType: connector.brokerType,
    topic: mqCfg?.topic || `mdm.sub.${norm.viewCode}`,
    eventId,
    eventType,
    messageKey,
    recordCount: records.length,
    status: 'DELIVERED',
    retryCount: 0,
    latencyMs: 14 + Math.floor(Math.random() * 25),
    sentAt,
    payloadPreview,
  };
}

export const DB_READONLY_ROLES: { value: string; label: string; desc: string }[] = [
  { value: 'etl_dw_reader', label: 'etl_dw_reader', desc: '企业数仓 ODS/DIM 抽取只读账号' },
  { value: 'bi_readonly', label: 'bi_readonly', desc: 'BI 经营分析平台只读账号' },
  { value: 'fin_report_ro', label: 'fin_report_ro', desc: '集团财务合并报表只读账号' },
  { value: 'erp_sync_ro', label: 'erp_sync_ro', desc: 'ERP / WMS 数据同步只读账号' },
];

export interface GeneratedDbViewSql {
  fullViewName: string;
  ddlSql: string;
  grantSql: string;
  sampleQuerySql: string;
}

export function generateDbViewDdl(
  sub: SubscriptionView,
  ctx: SubscriptionQueryContext
): GeneratedDbViewSql {
  const norm = normalizeSubscription(sub);
  const cfg = norm.dbViewConfig;
  const schemaName = (cfg?.schemaName || 'mdm_sub').trim() || 'mdm_sub';
  const viewName = (cfg?.viewName || `vw_${norm.viewCode}`).trim() || `vw_${norm.viewCode}`;
  const fullViewName = `${schemaName}.${viewName}`;
  const result = executeSubscriptionQuery(norm, ctx);
  const resolvedVersionName = result.resolvedVersion?.name || 'VERSION_1';
  const model = ctx.models[norm.modelKey];
  const entity = model?.entities.find((e) => e.key === norm.entityKey) || model?.entities[0];
  const baseTable = entity?.tableName || `mdm_${norm.modelKey.toLowerCase()}_member`;
  const maskedSet = new Set(norm.maskedFields || []);

  const selectCols =
    result.columns.length > 0
      ? result.columns.map((c) =>
          maskedSet.has(c.key)
            ? `  mdm_mask_value(t."${c.key}") AS "${c.key}"`
            : `  t."${c.key}"`
        )
      : ['  t."Code"', '  t."Name"'];

  let fromClause = `FROM public.${baseTable} t`;
  const whereParts: string[] = [
    `t.version_id = '${result.resolvedVersion?.id || 'prd-v1'}' -- ${result.resolvedBindLabel} (${resolvedVersionName})`,
  ];

  if (norm.objectType === 'ENTITY') {
    if (norm.format === 'LEAF_CURRENT') {
      whereParts.push('t.is_deleted = FALSE');
    } else if (norm.format === 'LEAF_HISTORY') {
      fromClause = `FROM public.${baseTable}_tr t`;
    } else if (norm.format === 'LEAF_SCD2') {
      fromClause = `FROM public.${baseTable}_scd2 t`;
    }
  } else if (norm.objectType === 'HIERARCHY') {
    fromClause =
      norm.format === 'DERIVED_LEVELS'
        ? `FROM public.mdm_dh_levels_${(norm.hierarchyId || 'default').toLowerCase()} t`
        : `FROM public.mdm_dh_edges_${(norm.hierarchyId || 'default').toLowerCase()} t`;
  } else if (norm.objectType === 'COLLECTION') {
    fromClause =
      norm.format === 'COLLECTION_ATTRS'
        ? 'FROM public.mdm_collection t'
        : 'FROM public.mdm_collection_member t';
    if (norm.collectionCode && norm.collectionCode !== 'ALL') {
      whereParts.push(`t.collection_code = '${norm.collectionCode}'`);
    }
  }

  if (norm.rowFilter && norm.rowFilter.trim()) {
    whereParts.push(`/* 订阅行过滤 */ (${norm.rowFilter.trim()})`);
  }

  const ddlSql = [
    `-- 订阅服务: ${norm.name} (${norm.viewCode})`,
    `-- 数据格式: ${result.formatMeta.cnName} (${result.formatMeta.enName}) | 版本基准: ${result.resolvedBindLabel}`,
    `-- 实时普通视图：查询时直接读取主数据表，保证强实时性`,
    `CREATE OR REPLACE VIEW ${fullViewName} AS`,
    `SELECT`,
    selectCols.join(',\n'),
    fromClause,
    `WHERE ${whereParts.join('\n  AND ')};`,
  ].join('\n');

  const roles = cfg?.grantedDbRoles && cfg.grantedDbRoles.length > 0 ? cfg.grantedDbRoles : ['etl_dw_reader'];
  const grantSql = [
    `GRANT USAGE ON SCHEMA ${schemaName} TO ${roles.join(', ')};`,
    `GRANT SELECT ON ${fullViewName} TO ${roles.join(', ')};`,
  ].join('\n');

  const sampleCols = result.columns.slice(0, 6).map((c) => `"${c.key}"`).join(', ') || '*';
  const sampleQuerySql = `SELECT ${sampleCols}\nFROM ${fullViewName}\nLIMIT 100;`;

  return { fullViewName, ddlSql, grantSql, sampleQuerySql };
}

