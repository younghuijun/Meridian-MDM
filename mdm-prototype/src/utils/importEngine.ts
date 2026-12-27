import * as XLSX from 'xlsx';
import type {
  BusinessRule,
  DiffField,
  EntityMeta,
  ImportBatchStatus,
  ImportType,
  MemberRecord,
  ModelKey,
  ModelMeta,
  ResolvedImportAction,
  StagingRow,
  StagingRowStatus,
  TransactionRecord,
} from '../types';
import {
  applyAutoFillRules,
  deriveMemberValidationStatus,
  evaluateL1Constraints,
  evaluateMemberRules,
  extractCleanValue,
} from './ruleEngine';

/**
 * 根据模型标识与实体标识自动派生 mdm_<modelKey>_<entityKey> 物理存储表名
 */
export function derivePhysicalTableName(modelKey?: string, entityKey?: string): string {
  const mk = (modelKey || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const ek = (entityKey || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  if (!mk || !ek) return '';
  return `mdm_${mk}_${ek}`;
}

/**
 * 根据实体物理表名自动派生 stg_* 暂存表名
 * 如 mdm_product_product -> stg_product_product；custom_tbl -> stg_custom_tbl
 */
export function deriveStagingTableName(tableName?: string, modelKey?: string, entityKey?: string): string {
  const trimmedTable = (tableName || '').trim().toLowerCase();
  if (trimmedTable) {
    if (trimmedTable.startsWith('stg_')) return trimmedTable.replace(/[^a-z0-9_]/g, '_');
    if (trimmedTable.startsWith('mdm_')) return `stg_${trimmedTable.slice(4)}`.replace(/[^a-z0-9_]/g, '_');
    return `stg_${trimmedTable}`.replace(/[^a-z0-9_]/g, '_');
  }
  const mk = (modelKey || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const ek = (entityKey || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  if (mk && ek) return `stg_${mk}_${ek}`;
  if (ek) return `stg_${ek}`;
  return 'stg_entity';
}

/**
 * 获取实体对应的 stg_* 暂存表名（优先取实体元数据字段，缺失时自动派生）
 */
export function getEntityStagingTableName(entity?: EntityMeta, modelKey?: string): string {
  if (!entity) return 'stg_unknown';
  return entity.stagingTableName || deriveStagingTableName(entity.tableName, modelKey, entity.key);
}

/**
 * 自动生成唯一的 batch_id（格式：IMP-YYYYMMDD-NNN）
 */
export function generateBatchId(existingIds: string[] = []): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const prefix = `IMP-${yyyy}${mm}${dd}-`;
  const used = new Set(existingIds);
  for (let i = 1; i <= 999; i++) {
    const candidate = `${prefix}${String(i).padStart(3, '0')}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${prefix}${String(Date.now()).slice(-4)}`;
}

export const IMPORT_TYPE_META: Record<
  ImportType,
  { code: ImportType; label: string; shortLabel: string; color: string; desc: string }
> = {
  0: {
    code: 0,
    label: '0 - 新增或更新 (UPSERT)',
    shortLabel: '0:新增/更新',
    color: 'blue',
    desc: '按 Code 匹配：不存在则新增，存在则合并修改',
  },
  1: {
    code: 1,
    label: '1 - 新增 (CREATE)',
    shortLabel: '1:新增',
    color: 'green',
    desc: '仅新增成员；若目标版本已存在该 Code 则报错阻断',
  },
  2: {
    code: 2,
    label: '2 - 修改 (UPDATE)',
    shortLabel: '2:修改',
    color: 'gold',
    desc: '仅修改已有成员；若目标版本不存在该 Code 则报错阻断',
  },
  3: {
    code: 3,
    label: '3 - 软删除 (DELETE)',
    shortLabel: '3:软删除',
    color: 'red',
    desc: '标记为软删除；目标不存在或已删除时不阻断（幂等忽略）',
  },
};

export const STAGING_STATUS_META: Record<
  StagingRowStatus,
  { label: string; color: string; desc: string }
> = {
  PENDING: {
    label: '待校验',
    color: 'default',
    desc: '数据刚写入 stg_* 暂存表，尚未执行业务规则预校验',
  },
  VALID: {
    label: '校验通过',
    color: 'success',
    desc: '通过全部 L1 与 L3 规则校验，无阻断与告警，可直接入库',
  },
  WARN: {
    label: '通过(含告警)',
    color: 'warning',
    desc: '无阻断错误，存在告警或幂等软删除提示，可正常正式导入',
  },
  ERROR: {
    label: '阻断异常',
    color: 'error',
    desc: '存在 BLOCK 级阻断错误，需在线修正后重验或跳过',
  },
  MERGED: {
    label: '已入库',
    color: 'cyan',
    desc: '已完成正式导入并写入主数据目标表',
  },
  SKIPPED: {
    label: '已跳过',
    color: 'default',
    desc: '人工跳过、策略跳过异常行，或软删除目标不存在而幂等忽略',
  },
};

export const BATCH_STATUS_META: Record<
  ImportBatchStatus,
  { label: string; color: string }
> = {
  STAGED: { label: '已暂存待检', color: 'default' },
  VALIDATED: { label: '预检通过待入库', color: 'processing' },
  HAS_ERRORS: { label: '存在异常', color: 'error' },
  PARTIAL_MERGED: { label: '部分入库', color: 'warning' },
  MERGED: { label: '已完成入库', color: 'success' },
};

export const RESOLVED_ACTION_META: Record<
  ResolvedImportAction,
  { label: string; color: string }
> = {
  CREATE: { label: '将新增', color: 'green' },
  UPDATE: { label: '将修改', color: 'blue' },
  SOFT_DELETE: { label: '将软删除', color: 'volcano' },
  NOOP_DELETE: { label: '幂等跳过', color: 'default' },
};

/**
 * 解析 Excel / ETL 中的 import_type 值（支持数字与常见中英文别名）
 */
export function parseImportType(raw: any, fallback: ImportType = 0): ImportType {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const s = String(raw).trim().toUpperCase();
  if (s === '0' || s === 'UPSERT' || s === 'MERGE' || s === '新增或更新' || s === '新增/修改') return 0;
  if (s === '1' || s === 'CREATE' || s === 'INSERT' || s === 'NEW' || s === 'ADD' || s === '新增') return 1;
  if (s === '2' || s === 'UPDATE' || s === 'MODIFY' || s === 'EDIT' || s === '修改' || s === '更新') return 2;
  if (s === '3' || s === 'DELETE' || s === 'SOFT_DELETE' || s === 'REMOVE' || s === '删除' || s === '软删除') return 3;
  return fallback;
}

/**
 * 生成 stg_* 暂存表建表 DDL
 */
export function generateStagingTableDdl(entity: EntityMeta, modelKey?: string): string {
  const stgTable = getEntityStagingTableName(entity);
  const bizCols = (entity.attributes || [])
    .filter((a) => a.name !== 'Code' && a.name !== 'Name')
    .map((a) => {
      const colName = a.name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
      const sqlType =
        a.dataType === 'Number'
          ? `NUMERIC(20, ${a.precision ?? 4})`
          : a.dataType === 'Date' || a.dataType === 'DateTime'
            ? 'VARCHAR(32)'
            : a.kind === 'domain'
              ? 'VARCHAR(255)'
              : `VARCHAR(${a.length || 255})`;
      return `  ${colName.padEnd(26, ' ')} ${sqlType}, -- ${a.label}`;
    });

  return `-- MDM 暂存表 DDL（随实体 ${modelKey ? `${modelKey}.` : ''}${entity.key} 自动生成）
CREATE TABLE ${stgTable} (
  id                         BIGSERIAL PRIMARY KEY,
  batch_id                   VARCHAR(64) NOT NULL,  -- 导入任务唯一批次号
  row_no                     INT NOT NULL,          -- 批次内行号
  import_type                SMALLINT NOT NULL DEFAULT 0, -- 0=新增或更新 1=新增 2=修改 3=软删除
  import_status              VARCHAR(32) NOT NULL DEFAULT 'PENDING', -- PENDING/VALID/WARN/ERROR/MERGED/SKIPPED
  code                       VARCHAR(128) NOT NULL, -- 成员编码 (Code)
  name                       VARCHAR(256),          -- 成员名称 (Name)
${bizCols.join('\n')}
  error_messages             JSONB DEFAULT '[]'::jsonb,
  warning_messages           JSONB DEFAULT '[]'::jsonb,
  created_at                 TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_${stgTable}_batch ON ${stgTable} (batch_id, import_status);`;
}

/**
 * 生成外部 ETL 写入 stg_* 表的 SQL 示例（绑定当前 batch_id）
 */
export function generateEtlInsertSql(entity: EntityMeta, batchId: string): string {
  const stgTable = getEntityStagingTableName(entity);
  const extraAttrs = (entity.attributes || [])
    .filter((a) => a.name !== 'Code' && a.name !== 'Name')
    .slice(0, 3);
  const extraCols = extraAttrs.map((a) => a.name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase());
  const allCols = ['batch_id', 'row_no', 'import_type', 'code', 'name', ...extraCols];

  const sampleVal = (aName: string, dataType: string) => {
    if (dataType === 'Number') return '100';
    if (dataType === 'Date') return "'2026-12-25'";
    if (aName.toLowerCase().includes('indicator')) return "'Y {Yes}'";
    return "'示例值'";
  };
  const extraVals = extraAttrs.map((a) => sampleVal(a.name, a.dataType));
  const nullExtras = extraAttrs.map(() => 'NULL');

  return `-- 外部 ETL（DataX / Kettle / SQL 作业）按 batch_id 写入暂存表
INSERT INTO ${stgTable}
  (${allCols.join(', ')})
VALUES
  -- import_type = 1: 新增成员
  ('${batchId}', 1, 1, 'NEW-001', '新增示例成员'${extraVals.length ? ', ' + extraVals.join(', ') : ''}),
  -- import_type = 2: 修改已有成员
  ('${batchId}', 2, 2, 'EXISTING-001', '修改后名称'${extraVals.length ? ', ' + extraVals.join(', ') : ''}),
  -- import_type = 3: 软删除已有成员
  ('${batchId}', 3, 3, 'OLD-001', ''${nullExtras.length ? ', ' + nullExtras.join(', ') : ''});`;
}

/**
 * 生成并下载目标实体的标准 Excel 导入模板（.xlsx）
 * 包含 2 个 Sheet：「数据填报」+「填写说明」
 */
export function downloadExcelImportTemplate(entity: EntityMeta, existingRecords: MemberRecord[] = []): void {
  const attrs = entity.attributes || [];
  const headers = ['import_type', ...attrs.map((a) => a.name)];

  const activeSamples = existingRecords.filter((r) => !r.isDeleted);
  const sample1 = activeSamples[0];
  const sample2 = activeSamples[1] || sample1;

  const buildRow = (importType: ImportType, overrides: Record<string, any>) =>
    headers.map((h) => {
      if (h === 'import_type') return importType;
      if (overrides[h] !== undefined) return overrides[h];
      return '';
    });

  const createOverrides: Record<string, any> = {
    Code: `${entity.key.slice(0, 3).toUpperCase()}-IMP-001`,
    Name: `${entity.name} 新增导入示例`,
  };
  attrs.forEach((a) => {
    if (a.name === 'Code' || a.name === 'Name') return;
    if (sample1 && sample1[a.name] !== undefined && sample1[a.name] !== null) {
      createOverrides[a.name] = sample1[a.name];
    } else if (a.defaultValue) {
      createOverrides[a.name] = a.defaultValue;
    } else if (a.dataType === 'Number') {
      createOverrides[a.name] = 100;
    }
  });

  const updateOverrides: Record<string, any> = sample1
    ? {
        ...Object.fromEntries(attrs.map((a) => [a.name, sample1[a.name] ?? ''])),
        Name: `${sample1.Name} (批量更新)`,
      }
    : {
        Code: 'EXISTING-CODE-01',
        Name: '已有成员修改示例',
      };

  const deleteOverrides: Record<string, any> = {
    Code: sample2 ? sample2.Code : 'DEL-CODE-01',
    Name: sample2 ? sample2.Name : '',
  };

  const dataSheetAoA = [
    headers,
    buildRow(1, createOverrides),
    buildRow(2, updateOverrides),
    buildRow(3, deleteOverrides),
  ];

  const guideAoA = [
    ['列名 (物理/属性名)', '中文标签', '数据类型', '是否必填', '填报说明'],
    [
      'import_type',
      '操作类型',
      'Integer (0/1/2/3)',
      '必填',
      '0=新增或更新(UPSERT)，1=仅新增(CREATE)，2=仅修改(UPDATE)，3=软删除(DELETE)。缺省按页面默认类型处理。',
    ],
    ...attrs.map((a) => [
      a.name,
      a.label,
      a.kind === 'domain' ? `DomainRef (${a.domainEntity || '-'})` : a.dataType,
      a.required || a.isPrimaryKey ? '必填' : '选填',
      a.isPrimaryKey
        ? '主键编码，用于匹配现有成员（新增/修改/删除均依赖此列）'
        : a.kind === 'domain'
          ? `域外键，支持填编码或 "Code {Name}" 格式，指向实体 ${a.domainEntity || ''}`
          : a.dataType === 'Number'
            ? '数值型'
            : a.dataType === 'Date'
              ? '日期格式 YYYY-MM-DD'
              : '文本型',
    ]),
  ];

  const wb = XLSX.utils.book_new();
  const wsData = XLSX.utils.aoa_to_sheet(dataSheetAoA);
  wsData['!cols'] = headers.map((h) => ({ wch: Math.max(16, h.length + 4) }));
  XLSX.utils.book_append_sheet(wb, wsData, '数据填报');

  const wsGuide = XLSX.utils.aoa_to_sheet(guideAoA);
  wsGuide['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 22 }, { wch: 10 }, { wch: 56 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, '填写说明');

  const fileName = `${getEntityStagingTableName(entity)}_导入模板.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/**
 * 解析上传的 Excel (.xlsx / .xls) 或 CSV 文件
 */
export async function parseImportFile(
  file: File
): Promise<{ headers: string[]; rows: Record<string, any>[]; fileName: string }> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames.includes('数据填报') ? '数据填报' : wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('文件中未找到有效的工作表');
  }
  const ws = wb.Sheets[sheetName];
  const rawMatrix = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
  if (!rawMatrix.length) {
    return { headers: [], rows: [], fileName: file.name };
  }

  const headerRow = rawMatrix[0].map((cell) => String(cell ?? '').trim()).filter(Boolean);
  const rows: Record<string, any>[] = [];
  for (let i = 1; i < rawMatrix.length; i++) {
    const arr = rawMatrix[i];
    if (!arr || arr.every((c) => c === '' || c === null || c === undefined)) continue;
    const obj: Record<string, any> = {};
    rawMatrix[0].forEach((rawHeader, colIdx) => {
      const h = String(rawHeader ?? '').trim();
      if (!h) return;
      obj[h] = arr[colIdx] !== undefined ? arr[colIdx] : '';
    });
    rows.push(obj);
  }
  return { headers: headerRow, rows, fileName: file.name };
}

/**
 * 将解析的源数据行按列映射转换为 stg_* 暂存行
 */
export function mapSourceRowsToStagingRows(
  sourceRows: Record<string, any>[],
  columnMapping: Record<string, string>, // targetField -> sourceColumn
  batchId: string,
  defaultImportType: ImportType
): StagingRow[] {
  const importTypeCol = columnMapping['import_type'];
  return sourceRows.map((src, idx) => {
    const rawType = importTypeCol ? src[importTypeCol] : src['import_type'] ?? src['ImportType'];
    const importType = parseImportType(rawType, defaultImportType);
    const payload: Record<string, any> = {};
    Object.entries(columnMapping).forEach(([targetAttr, srcCol]) => {
      if (targetAttr === 'import_type' || !srcCol) return;
      const val = src[srcCol];
      if (val !== undefined && val !== '') {
        payload[targetAttr] = val;
      }
    });
    const code = String(payload.Code ?? '').trim();
    const name = String(payload.Name ?? '').trim();
    return {
      id: `${batchId}-row-${idx + 1}`,
      batchId,
      rowNo: idx + 1,
      importType,
      code,
      name,
      payload,
      importStatus: 'PENDING',
      errorMessages: [],
      warningMessages: [],
    };
  });
}

/**
 * 生成贴合当前实体的预置演示暂存行（覆盖 0/1/2/3 与典型校验场景）
 */
export function buildSampleStagingRows(
  entity: EntityMeta,
  existingRecords: MemberRecord[],
  batchId: string,
  scenario: 'FILE' | 'ETL'
): StagingRow[] {
  const active = existingRecords.filter((r) => !r.isDeleted);
  const first = active[0];
  const second = active[1] || first;
  const third = active[2] || second;
  const isProduct = entity.key === 'Product';

  const mkRow = (
    rowNo: number,
    importType: ImportType,
    payload: Record<string, any>
  ): StagingRow => ({
    id: `${batchId}-row-${rowNo}`,
    batchId,
    rowNo,
    importType,
    code: String(payload.Code ?? '').trim(),
    name: String(payload.Name ?? '').trim(),
    payload,
    importStatus: 'PENDING',
    errorMessages: [],
    warningMessages: [],
  });

  if (isProduct) {
    const suffix = batchId.slice(-3);
    if (scenario === 'FILE') {
      return [
        mkRow(1, 1, {
          Code: `  bk-imp-${suffix} `,
          Name: 'Carbon Aero Road Bike 2026',
          ProductSubCategory: first?.ProductSubCategory || '2 {Road Bikes}',
          ProductLine: first?.ProductLine || 'R {Road}',
          Color: first?.Color || 'Red',
          StandardCost: 1280,
          MSRP: 2599,
          SafetyStockLevel: 60,
          ReorderPoint: 30,
          FinishedGoodIndicator: 'Y {Yes}',
          DaysToManufacture: 3,
        }),
        mkRow(2, 2, {
          Code: first?.Code || 'BK-R93R-62',
          Name: `${first?.Name || 'Road-150 Red, 62'} (年度改款)`,
          StandardCost: 1650,
          MSRP: 3599,
          SafetyStockLevel: 120,
        }),
        mkRow(3, 0, {
          Code: second?.Code || 'BK-M82S-44',
          Name: `${second?.Name || 'Mountain-100 Silver, 44'} (UPSERT同步)`,
          SafetyStockLevel: 90,
        }),
        mkRow(4, 1, {
          Code: first?.Code || 'BK-R93R-62',
          Name: '重复编码测试新增项',
          ProductSubCategory: first?.ProductSubCategory || '2 {Road Bikes}',
          SafetyStockLevel: 50,
        }),
        mkRow(5, 1, {
          Code: `PRD-ERR-${suffix}`,
          Name: '成本倒挂测试产品',
          ProductSubCategory: first?.ProductSubCategory || '2 {Road Bikes}',
          StandardCost: 1800,
          MSRP: 999,
          SafetyStockLevel: 0,
          FinishedGoodIndicator: 'Y {Yes}',
        }),
        mkRow(6, 3, {
          Code: third?.Code || 'HL-U509',
          Name: third?.Name || 'Sport-100 Helmet',
        }),
        mkRow(7, 3, {
          Code: 'NON-EXIST-DEL-999',
          Name: '不存在成员的幂等删除',
        }),
      ];
    }
    return [
      mkRow(1, 0, {
        Code: `ETL-PRD-${suffix}-01`,
        Name: 'SAP 同步电助力山地车 E-MTB',
        ProductSubCategory: first?.ProductSubCategory || '1 {Mountain Bikes}',
        ProductLine: 'M {Mountain}',
        Color: 'Black',
        StandardCost: 2100,
        MSRP: 4299,
        SafetyStockLevel: 80,
        ReorderPoint: 40,
        FinishedGoodIndicator: 'Y {Yes}',
      }),
      mkRow(2, 2, {
        Code: first?.Code || 'BK-R93R-62',
        Name: first?.Name || 'Road-150 Red, 62',
        MSRP: 3699,
        SafetyStockLevel: 150,
      }),
      mkRow(3, 2, {
        Code: 'MISSING-UPD-404',
        Name: '目标不存在的更新测试',
        MSRP: 888,
      }),
      mkRow(4, 3, {
        Code: second?.Code || 'BK-M82S-44',
        Name: second?.Name || '',
      }),
      mkRow(5, 3, {
        Code: 'ALREADY-GONE-001',
        Name: '已删除成员幂等软删除',
      }),
    ];
  }

  const prefix = entity.key.slice(0, 3).toUpperCase();
  const suffix = batchId.slice(-3);
  const basePayload: Record<string, any> = {};
  (entity.attributes || []).forEach((a) => {
    if (a.name === 'Code' || a.name === 'Name') return;
    if (first && first[a.name] !== undefined) basePayload[a.name] = first[a.name];
  });

  return [
    mkRow(1, 1, {
      ...basePayload,
      Code: `${prefix}-NEW-${suffix}`,
      Name: `${entity.name} 批量新增项`,
    }),
    mkRow(2, 2, {
      Code: first?.Code || `${prefix}-001`,
      Name: `${first?.Name || entity.name} (已更新)`,
    }),
    mkRow(3, 0, {
      ...basePayload,
      Code: `${prefix}-UPS-${suffix}`,
      Name: `${entity.name} UPSERT 同步项`,
    }),
    mkRow(4, 1, {
      Code: first?.Code || `${prefix}-001`,
      Name: '编码冲突测试行',
    }),
    mkRow(5, 3, {
      Code: second?.Code || `${prefix}-002`,
      Name: second?.Name || '',
    }),
    mkRow(6, 3, {
      Code: `${prefix}-NOEXIST-999`,
      Name: '不存在编码幂等删除',
    }),
  ];
}

export interface ValidateStagingParams {
  rows: StagingRow[];
  modelKey: ModelKey;
  modelMeta: ModelMeta;
  entityMeta: EntityMeta;
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
  rules: BusinessRule[];
}

export interface StagingValidationSummary {
  totalCount: number;
  validCount: number;
  warningCount: number;
  errorCount: number;
  skippedCount: number;
  mergedCount: number;
  createCount: number;
  updateCount: number;
  deleteCount: number;
  noopDeleteCount: number;
}

/**
 * 对 stg_* 暂存行执行全量业务规则预校验：
 * 1. 按 import_type (0/1/2/3) 执行存在性语义校验（3 不存在/已删不阻断，仅 WARN）
 * 2. 批内重复 Code 冲突拦截
 * 3. 复用 ruleEngine.ts 执行模式 D 自动清洗 + L1 元数据固有约束 + L3 业务规则
 * 4. 为 UPDATE / UPSERT(命中) 计算字段变更 Diff 预览
 */
export function validateStagingRows(params: ValidateStagingParams): {
  rows: StagingRow[];
  summary: StagingValidationSummary;
} {
  const { rows, modelKey, modelMeta, entityMeta, dataMap, rules } = params;
  const existingRecords = dataMap[modelKey]?.[entityMeta.key] || [];
  const entityRules = rules.filter((r) => r.modelKey === modelKey && r.entityKey === entityMeta.key);

  const byCodeActive = new Map<string, MemberRecord>();
  const byCodeDeleted = new Map<string, MemberRecord>();
  existingRecords.forEach((rec) => {
    const key = String(rec.Code ?? '').trim().toLowerCase();
    if (!key) return;
    if (rec.isDeleted) byCodeDeleted.set(key, rec);
    else byCodeActive.set(key, rec);
  });
  const activePeers = existingRecords.filter((r) => !r.isDeleted);

  // 统计批内 Code 频次（不含已入库或人工跳过行）
  const codeCount = new Map<string, number>();
  rows.forEach((r) => {
    if (r.importStatus === 'MERGED' || r.manualSkipped) return;
    const norm = String(r.code || r.payload?.Code || '').trim().toLowerCase();
    if (norm) codeCount.set(norm, (codeCount.get(norm) || 0) + 1);
  });

  const validatedRows: StagingRow[] = rows.map((row) => {
    if (row.importStatus === 'MERGED') return row;
    if (row.manualSkipped) {
      return {
        ...row,
        importStatus: 'SKIPPED',
      };
    }

    const errors: string[] = [];
    const warnings: string[] = [];
    const rawPayload: Record<string, any> = {
      ...row.payload,
      Code: row.code ?? row.payload?.Code ?? '',
      Name: row.name ?? row.payload?.Name ?? '',
    };

    const codeTrim = String(rawPayload.Code ?? '').trim();
    const codeNorm = codeTrim.toLowerCase();

    if (!codeTrim) {
      errors.push('主键编码 (Code) 不能为空');
    }
    if (codeNorm && (codeCount.get(codeNorm) || 0) > 1) {
      errors.push(`批内编码重复：Code「${codeTrim}」在当前批次中出现多次`);
    }

    const existingActive = codeNorm ? byCodeActive.get(codeNorm) : undefined;
    const existingDeleted = codeNorm ? byCodeDeleted.get(codeNorm) : undefined;

    // ========== import_type = 3：软删除 ==========
    if (row.importType === 3) {
      let resolvedAction: ResolvedImportAction = 'SOFT_DELETE';
      if (!codeTrim) {
        resolvedAction = 'NOOP_DELETE';
      } else if (!existingActive) {
        resolvedAction = 'NOOP_DELETE';
        if (existingDeleted) {
          warnings.push(`成员「${codeTrim}」已处于软删除状态，正式导入时将幂等跳过（不阻断）`);
        } else {
          warnings.push(`目标版本中不存在编码「${codeTrim}」，正式导入时将幂等跳过（不阻断）`);
        }
      }
      const status: StagingRowStatus =
        errors.length > 0 ? 'ERROR' : warnings.length > 0 ? 'WARN' : 'VALID';
      return {
        ...row,
        code: codeTrim,
        name: existingActive?.Name || String(rawPayload.Name ?? '').trim(),
        payload: rawPayload,
        cleanedPayload: rawPayload,
        autoFillChanges: [],
        resolvedAction,
        diffPreview: existingActive
          ? [{ field: 'isDeleted', label: '删除状态', oldValue: 'false', newValue: 'true (软删除)' }]
          : [],
        importStatus: status,
        errorMessages: errors,
        warningMessages: warnings,
      };
    }

    // ========== import_type = 0 / 1 / 2 ==========
    let resolvedAction: ResolvedImportAction = 'CREATE';
    let baseMember: MemberRecord | undefined;

    if (row.importType === 1) {
      resolvedAction = 'CREATE';
      if (existingActive) {
        errors.push(`import_type=1(新增) 冲突：编码「${codeTrim}」在目标版本中已存在`);
      }
    } else if (row.importType === 2) {
      resolvedAction = 'UPDATE';
      if (!existingActive) {
        errors.push(
          existingDeleted
            ? `import_type=2(修改) 失败：编码「${codeTrim}」已被软删除，不可直接修改`
            : `import_type=2(修改) 失败：目标版本中不存在编码「${codeTrim}」`
        );
      } else {
        baseMember = existingActive;
      }
    } else {
      // 0 = UPSERT
      if (existingActive) {
        resolvedAction = 'UPDATE';
        baseMember = existingActive;
      } else {
        resolvedAction = 'CREATE';
      }
    }

    // 组装待校验的候选记录（UPDATE/UPSERT命中时与现有属性合并）
    const mergedCandidate: MemberRecord = baseMember
      ? {
          ...baseMember,
          ...Object.fromEntries(
            Object.entries(rawPayload).filter(([, v]) => v !== undefined && v !== '')
          ),
          Code: codeTrim || baseMember.Code,
          Name: String(rawPayload.Name ?? '').trim() || baseMember.Name,
        }
      : ({
          $MemberMuid$: `stg-temp-${row.id}`,
          $ValidationStatus$: '验证成功',
          $InputStatus$: '已发布',
          $RevisionId$: 1,
          Code: codeTrim,
          Name: String(rawPayload.Name ?? '').trim(),
          ...rawPayload,
        } as MemberRecord);

    // 1. 模式 D 自动清洗补齐
    const { updatedRecord: cleanedRecord, appliedChanges } = applyAutoFillRules(
      mergedCandidate,
      entityRules,
      entityMeta,
      dataMap,
      modelKey,
      modelMeta
    );

    // 2. L1 元数据固有约束校验
    const l1Issues = evaluateL1Constraints(
      cleanedRecord,
      entityMeta,
      activePeers,
      dataMap,
      modelKey
    );

    // 3. L3 动态业务规则校验
    const l3Issues = evaluateMemberRules(
      cleanedRecord,
      entityRules,
      entityMeta,
      dataMap,
      modelKey,
      modelMeta
    );

    const allIssues = [...l1Issues, ...l3Issues];
    allIssues.forEach((iss) => {
      const prefix = iss.field ? `[${iss.field}] ` : '';
      if (iss.severity === 'BLOCK') {
        if (!errors.includes(`${prefix}${iss.message}`)) {
          errors.push(`${prefix}${iss.message}`);
        }
      } else {
        if (!warnings.includes(`${prefix}${iss.message}`)) {
          warnings.push(`${prefix}${iss.message}`);
        }
      }
    });

    // 4. UPDATE 场景计算字段变更 Diff 预览
    const diffPreview: DiffField[] = [];
    if (baseMember) {
      (entityMeta.attributes || []).forEach((attr) => {
        const oldVal = baseMember![attr.name];
        const newVal = cleanedRecord[attr.name];
        if (extractCleanValue(oldVal) !== extractCleanValue(newVal)) {
          diffPreview.push({
            field: attr.name,
            label: attr.label,
            oldValue: oldVal === undefined || oldVal === null || oldVal === '' ? '(空)' : String(oldVal),
            newValue: newVal === undefined || newVal === null || newVal === '' ? '(空)' : String(newVal),
          });
        }
      });
    }

    const status: StagingRowStatus =
      errors.length > 0 ? 'ERROR' : warnings.length > 0 ? 'WARN' : 'VALID';

    return {
      ...row,
      code: String(cleanedRecord.Code ?? codeTrim).trim(),
      name: String(cleanedRecord.Name ?? rawPayload.Name ?? '').trim(),
      payload: rawPayload,
      cleanedPayload: cleanedRecord,
      autoFillChanges: appliedChanges.map((c) => ({
        ruleId: c.ruleId,
        ruleName: c.ruleName,
        field: c.field,
        oldValue: c.oldValue,
        newValue: c.newValue,
      })),
      resolvedAction,
      diffPreview,
      importStatus: status,
      errorMessages: errors,
      warningMessages: warnings,
    };
  });

  return {
    rows: validatedRows,
    summary: summarizeStagingRows(validatedRows),
  };
}

export function summarizeStagingRows(rows: StagingRow[]): StagingValidationSummary {
  let validCount = 0;
  let warningCount = 0;
  let errorCount = 0;
  let skippedCount = 0;
  let mergedCount = 0;
  let createCount = 0;
  let updateCount = 0;
  let deleteCount = 0;
  let noopDeleteCount = 0;

  rows.forEach((r) => {
    if (r.importStatus === 'VALID') validCount++;
    else if (r.importStatus === 'WARN') warningCount++;
    else if (r.importStatus === 'ERROR') errorCount++;
    else if (r.importStatus === 'SKIPPED') skippedCount++;
    else if (r.importStatus === 'MERGED') mergedCount++;

    if (r.resolvedAction === 'CREATE') createCount++;
    else if (r.resolvedAction === 'UPDATE') updateCount++;
    else if (r.resolvedAction === 'SOFT_DELETE') deleteCount++;
    else if (r.resolvedAction === 'NOOP_DELETE') noopDeleteCount++;
    else {
      if (r.importType === 1) createCount++;
      else if (r.importType === 2) updateCount++;
      else if (r.importType === 3) deleteCount++;
    }
  });

  return {
    totalCount: rows.length,
    validCount,
    warningCount,
    errorCount,
    skippedCount,
    mergedCount,
    createCount,
    updateCount,
    deleteCount,
    noopDeleteCount,
  };
}

export interface MergeBatchParams {
  batchId: string;
  rows: StagingRow[];
  existingRecords: MemberRecord[];
  entityMeta: EntityMeta;
  strategy: 'SKIP_ERRORS' | 'STRICT';
  applyAutoFill: boolean;
  operator?: string;
}

export interface MergeBatchResult {
  updatedRecords: MemberRecord[];
  updatedStagingRows: StagingRow[];
  newTransactions: TransactionRecord[];
  mergedCreateCount: number;
  mergedUpdateCount: number;
  mergedDeleteCount: number;
  skippedCount: number;
  batchStatus: ImportBatchStatus;
}

/**
 * 执行正式导入：按 batch_id 将 stg_* 中校验通过的行写入目标主数据表，并记录事务日志
 */
export function executeBatchMerge(params: MergeBatchParams): MergeBatchResult {
  const { batchId, rows, existingRecords, entityMeta, strategy, applyAutoFill, operator = '张明远 (当前用户)' } = params;

  const hasErrors = rows.some((r) => r.importStatus === 'ERROR' && !r.manualSkipped);
  if (strategy === 'STRICT' && hasErrors) {
    throw new Error('严格模式下存在阻断异常行，禁止执行正式导入');
  }

  const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const nextRecords: MemberRecord[] = existingRecords.map((r) => ({ ...r }));
  const newTransactions: TransactionRecord[] = [];

  let mergedCreateCount = 0;
  let mergedUpdateCount = 0;
  let mergedDeleteCount = 0;
  let skippedCount = 0;

  const updatedStagingRows: StagingRow[] = rows.map((row) => {
    if (row.importStatus === 'MERGED') return row;
    if (row.manualSkipped || row.importStatus === 'ERROR' || row.importStatus === 'SKIPPED') {
      skippedCount++;
      return row.importStatus === 'ERROR' ? row : { ...row, importStatus: 'SKIPPED' };
    }

    // import_type = 3 幂等忽略（目标不存在或已软删除）
    if (row.resolvedAction === 'NOOP_DELETE') {
      skippedCount++;
      return { ...row, importStatus: 'SKIPPED' };
    }

    const codeNorm = row.code.trim().toLowerCase();
    const idx = nextRecords.findIndex(
      (r) => !r.isDeleted && String(r.Code ?? '').trim().toLowerCase() === codeNorm
    );

    if (row.resolvedAction === 'SOFT_DELETE') {
      if (idx >= 0) {
        const target = nextRecords[idx];
        const nextRev = (target.$RevisionId$ || 1) + 1;
        nextRecords[idx] = {
          ...target,
          isDeleted: true,
          $RevisionId$: nextRev,
        };
        newTransactions.push({
          id: `tx-${batchId}-${row.rowNo}`,
          memberCode: target.Code,
          memberName: target.Name,
          action: 'SOFT_DELETE',
          operator: `${operator} [批次:${batchId}]`,
          timestamp: nowStr,
          revisionId: nextRev,
          diffs: [{ field: 'isDeleted', label: '删除状态', oldValue: 'false', newValue: 'true' }],
        });
        mergedDeleteCount++;
        return { ...row, importStatus: 'MERGED' };
      }
      skippedCount++;
      return { ...row, importStatus: 'SKIPPED' };
    }

    const sourceData = applyAutoFill && row.cleanedPayload ? row.cleanedPayload : row.payload;
    const valSummary = deriveMemberValidationStatus(
      row.warningMessages.map((m, i) => ({
        ruleId: `IMP-WARN-${i}`,
        ruleName: '导入预检告警',
        dimension: 'validity',
        pattern: 'VALUE_ASSERTION',
        granularity: 'single-attribute',
        severity: 'WARN',
        field: 'Code',
        message: m,
      }))
    );

    if (row.resolvedAction === 'UPDATE' && idx >= 0) {
      const before = nextRecords[idx];
      const nextRev = (before.$RevisionId$ || 1) + 1;
      const updated: MemberRecord = {
        ...before,
        ...Object.fromEntries(
          Object.entries(sourceData).filter(([k, v]) => !k.startsWith('$') && v !== undefined && v !== '')
        ),
        $MemberMuid$: before.$MemberMuid$,
        $RevisionId$: nextRev,
        $ValidationStatus$: valSummary.status,
        $InputStatus$: '已发布',
        isDeleted: false,
      };
      nextRecords[idx] = updated;

      const diffs: DiffField[] = [];
      (entityMeta.attributes || []).forEach((attr) => {
        const ov = before[attr.name];
        const nv = updated[attr.name];
        if (extractCleanValue(ov) !== extractCleanValue(nv)) {
          diffs.push({
            field: attr.name,
            label: attr.label,
            oldValue: ov === undefined || ov === null || ov === '' ? '' : String(ov),
            newValue: nv === undefined || nv === null || nv === '' ? '' : String(nv),
          });
        }
      });

      newTransactions.push({
        id: `tx-${batchId}-${row.rowNo}`,
        memberCode: updated.Code,
        memberName: updated.Name,
        action: 'UPDATE',
        operator: `${operator} [批次:${batchId}]`,
        timestamp: nowStr,
        revisionId: nextRev,
        diffs: diffs.length ? diffs : [{ field: 'Name', label: '名称', oldValue: before.Name, newValue: updated.Name }],
      });
      mergedUpdateCount++;
      return { ...row, importStatus: 'MERGED' };
    }

    // CREATE
    const newMuid = `muid-${Date.now().toString(36)}-${row.rowNo}`;
    const created: MemberRecord = {
      ...Object.fromEntries(
        Object.entries(sourceData).filter(([k, v]) => !k.startsWith('$') && v !== undefined && v !== '')
      ),
      $MemberMuid$: newMuid,
      $ValidationStatus$: valSummary.status,
      $InputStatus$: '已发布',
      $RevisionId$: 1,
      Code: String(sourceData.Code || row.code).trim(),
      Name: String(sourceData.Name || row.name).trim(),
      memberType: 'Leaf',
      active_status: true,
      isDeleted: false,
    };
    nextRecords.unshift(created);
    newTransactions.push({
      id: `tx-${batchId}-${row.rowNo}`,
      memberCode: created.Code,
      memberName: created.Name,
      action: 'CREATE',
      operator: `${operator} [批次:${batchId}]`,
      timestamp: nowStr,
      revisionId: 1,
      diffs: [{ field: 'Code', label: '成员编码', oldValue: '', newValue: created.Code }],
    });
    mergedCreateCount++;
    return { ...row, importStatus: 'MERGED' };
  });

  const remainingErrors = updatedStagingRows.filter((r) => r.importStatus === 'ERROR').length;
  const mergedTotal = updatedStagingRows.filter((r) => r.importStatus === 'MERGED').length;
  const batchStatus: ImportBatchStatus =
    remainingErrors === 0 ? 'MERGED' : mergedTotal > 0 ? 'PARTIAL_MERGED' : 'HAS_ERRORS';

  return {
    updatedRecords: nextRecords,
    updatedStagingRows,
    newTransactions,
    mergedCreateCount,
    mergedUpdateCount,
    mergedDeleteCount,
    skippedCount,
    batchStatus,
  };
}
