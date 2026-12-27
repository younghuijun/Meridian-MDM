import type {
  AttributeDef,
  BusinessRule,
  ConditionalAssertionExpr,
  DiffField,
  EntityMeta,
  MdmVersion,
  MemberRecord,
  ModelKey,
  ModelMeta,
  RuleOperator,
  RulePattern,
  RuleQualityDimension,
  TransactionRecord,
  ValidationEntitySummary,
  ValidationHitMember,
  ValidationRuleSummary,
  ValidationRunReport,
  ValidationScope,
  ValidationTriggerSource,
} from '../types';

export type RuleGranularity = 'single-attribute' | 'cross-attribute' | 'cross-entity';

export interface RuleConditionNode {
  id: string;
  field?: string;
  operator?: RuleOperator;
  value?: any;
  rightSource?: 'literal' | 'field';
  logicalOp?: 'AND' | 'OR';
  children?: RuleConditionNode[];
}

export interface ValidationIssue {
  ruleId: string;
  ruleName: string;
  dimension: RuleQualityDimension;
  pattern: RulePattern;
  granularity: RuleGranularity;
  severity: 'BLOCK' | 'WARN';
  field: string;
  currentValue?: any;
  message: string;
  testedAt?: string;
}

export interface AutoFillChange {
  ruleId: string;
  ruleName: string;
  field: string;
  oldValue: any;
  newValue: any;
  strategy: 'WHEN_EMPTY' | 'OVERWRITE' | 'TRIM_UPPER';
}

export const DEFAULT_PLACEHOLDERS = ['N/A', 'NA', '-', '--', '无', '暂无', '待补充', '000000', 'TEST', '测试'];

export const DIMENSION_META: Record<
  RuleQualityDimension,
  { label: string; shortLabel: string; color: string; desc: string }
> = {
  uniqueness: {
    label: '唯一性 (Uniqueness)',
    shortLabel: '唯一性',
    color: 'magenta',
    desc: '同版本有效成员防重、复合唯一与相似度预警',
  },
  completeness: {
    label: '完整性 (Completeness)',
    shortLabel: '完整性',
    color: 'volcano',
    desc: '条件联动多字段必填与伪完整占位符拦截',
  },
  validity: {
    label: '有效性 (Validity)',
    shortLabel: '有效性',
    color: 'blue',
    desc: '正则规范、离散枚举白名单、数值/日期区间与非法字符过滤',
  },
  accuracy: {
    label: '准确性 (Accuracy)',
    shortLabel: '准确性',
    color: 'purple',
    desc: '极端阈值告警、跨字段时序/逻辑勾稽与跨实体状态一致性',
  },
  auto_fill: {
    label: '自动补齐与清洗 (Auto-fill)',
    shortLabel: '自动清洗补齐',
    color: 'green',
    desc: '条件默认值自动填充、去空格与大小写规范化',
  },
};

export const PATTERN_META: Record<
  RulePattern,
  { code: string; label: string; shortLabel: string; color: string; desc: string }
> = {
  UNIQUENESS_CHECK: {
    code: '模式 A',
    label: '模式 A：复合唯一查重',
    shortLabel: '复合查重',
    color: 'magenta',
    desc: '多字段联合查重、归一化排重、相似度预警与保留字拦截',
  },
  VALUE_ASSERTION: {
    code: '模式 B',
    label: '模式 B：正向值域断言',
    shortLabel: '值域断言',
    color: 'blue',
    desc: '以正向口吻约束字段必须满足正则、枚举、区间或非占位符',
  },
  CONDITIONAL_LOGIC: {
    code: '模式 C',
    label: '模式 C：条件联动与断言',
    shortLabel: '条件联动/断言',
    color: 'purple',
    desc: 'IF 前置条件驱动多字段必填、跨字段/跨实体正向逻辑断言',
  },
  AUTO_FILL: {
    code: '模式 D',
    label: '模式 D：智能补齐与清洗',
    shortLabel: '自动补齐',
    color: 'green',
    desc: '保存或录入时自动补齐标准默认值或清洗文本格式',
  },
};

/**
 * 提取域引用或字典字段的值前缀（如 "Y {Yes}" -> "Y", "BK {Black}" -> "BK"）
 */
export function extractCleanValue(val: any): string {
  if (val === null || val === undefined) return '';
  const str = String(val).trim();
  const braceIdx = str.indexOf(' {');
  if (braceIdx > -1) {
    return str.slice(0, braceIdx).trim();
  }
  return str;
}

/**
 * 提取域引用字符串花括号内的展示名称（如 "BLK {Black}" -> "Black"）
 */
export function extractDomainDisplayName(val: any): string {
  if (val === null || val === undefined) return '';
  const str = String(val).trim();
  const m = str.match(/\s\{(.+)\}$/);
  return m ? m[1].trim() : '';
}

/**
 * 判断两个值（兼容域引用 "Code {Name}"、纯 Code 或纯 Name）在业务语义上是否相等
 */
export function isValueEqual(rawA: any, rawB: any): boolean {
  const strA = String(rawA ?? '').trim();
  const strB = String(rawB ?? '').trim();
  const cleanA = extractCleanValue(strA).toLowerCase();
  const cleanB = extractCleanValue(strB).toLowerCase();
  if (cleanA === cleanB) return true;
  if (strA.toLowerCase() === strB.toLowerCase()) return true;

  const hasBraceA = strA.includes(' {');
  const hasBraceB = strB.includes(' {');
  if (hasBraceA && !hasBraceB) {
    const nameA = extractDomainDisplayName(strA).toLowerCase();
    if (nameA && nameA === cleanB) return true;
  }
  if (hasBraceB && !hasBraceA) {
    const nameB = extractDomainDisplayName(strB).toLowerCase();
    if (nameB && nameB === cleanA) return true;
  }
  return false;
}

export interface DomainFieldOption {
  label: string;
  value: string;
  code: string;
  name: string;
}

export interface ResolvedDomainFieldInfo {
  isDomain: true;
  domainModel: string;
  domainEntity: string;
  domainEntityLabel: string;
  attrLabel: string;
  options: DomainFieldOption[];
}

/**
 * 根据字段路径（支持本实体域引用如 Color / ProductLine，以及跨实体多级域引用如 ProductSubCategory.ProductCategory）
 * 解析对应的引用域元信息并从 dataMap 提取有效域值选项列表
 */
export function resolveFieldDomainInfo(
  fieldPath: string | undefined,
  entityMeta: EntityMeta | undefined,
  modelMeta: ModelMeta | undefined,
  modelKey: ModelKey,
  dataMap?: Record<ModelKey, Record<string, MemberRecord[]>>
): ResolvedDomainFieldInfo | null {
  if (!fieldPath || !entityMeta) return null;

  const parts = fieldPath.split('.');
  let curEntity: EntityMeta | undefined = entityMeta;
  let curModelKey: string = modelKey;
  let targetAttr: AttributeDef | undefined;

  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    const attrs: AttributeDef[] = curEntity?.attributes || [];
    const matchedAttr = attrs.find((a) => a.name === seg || a.domainEntity === seg);

    if (i === parts.length - 1) {
      targetAttr = matchedAttr;
    } else {
      const nextEntityKey = matchedAttr?.domainEntity || seg;
      curModelKey = matchedAttr?.domainModel || curModelKey;
      curEntity = modelMeta?.entities?.find((e) => e.key === nextEntityKey);
      if (!curEntity) return null;
    }
  }

  if (!targetAttr || targetAttr.kind !== 'domain' || !targetAttr.domainEntity) {
    return null;
  }

  const targetModelKey = targetAttr.domainModel || curModelKey;
  const domainEntityKey = targetAttr.domainEntity;
  const domainEntityMeta = modelMeta?.entities?.find((e) => e.key === domainEntityKey);
  const rawRows = (dataMap?.[targetModelKey]?.[domainEntityKey] || []).filter((r) => !r.isDeleted);

  const options: DomainFieldOption[] = rawRows.map((r) => {
    const display = `${r.Code} {${r.Name}}`;
    return {
      label: display,
      value: display,
      code: String(r.Code),
      name: String(r.Name),
    };
  });

  return {
    isDomain: true,
    domainModel: targetModelKey,
    domainEntity: domainEntityKey,
    domainEntityLabel: domainEntityMeta?.cnName?.split(' (')[0] || domainEntityKey,
    attrLabel: targetAttr.label || targetAttr.name,
    options,
  };
}

/**
 * 计算两个字符串的归一化相似度（0~100，基于 Levenshtein 距离）
 */
export function computeStringSimilarity(a: string, b: string): number {
  const s1 = a.trim().toLowerCase();
  const s2 = b.trim().toLowerCase();
  if (!s1 && !s2) return 100;
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 100;

  const m = s1.length;
  const n = s2.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  const dist = dp[m][n];
  return Math.round(((Math.max(m, n) - dist) / Math.max(m, n)) * 100);
}

/**
 * 归一化文本用于查重比对
 */
function normalizeForUniqueness(val: any, mode: 'exact' | 'case_trim' | 'strip_symbols' | 'fuzzy'): string {
  const clean = extractCleanValue(val);
  if (mode === 'exact') return clean;
  if (mode === 'case_trim' || mode === 'fuzzy') return clean.trim().toLowerCase();
  return clean.replace(/[\s\-_./]/g, '').toLowerCase();
}

/**
 * 比较两个值（自动兼容数值、ISO 日期字符串、普通字符串）
 */
function compareOrderedValues(leftRaw: any, rightRaw: any, op: '>' | '<' | '>=' | '<='): boolean {
  const leftStr = extractCleanValue(leftRaw);
  const rightStr = extractCleanValue(rightRaw);
  if (leftStr === '' || rightStr === '') return false;

  // 日期 YYYY-MM-DD 比较
  const dateRegex = /^\d{4}-\d{2}-\d{2}/;
  if (dateRegex.test(leftStr) && dateRegex.test(rightStr)) {
    const t1 = Date.parse(leftStr);
    const t2 = Date.parse(rightStr);
    if (!isNaN(t1) && !isNaN(t2)) {
      if (op === '>') return t1 > t2;
      if (op === '<') return t1 < t2;
      if (op === '>=') return t1 >= t2;
      if (op === '<=') return t1 <= t2;
    }
  }

  const n1 = parseFloat(leftStr);
  const n2 = parseFloat(rightStr);
  if (!isNaN(n1) && !isNaN(n2)) {
    if (op === '>') return n1 > n2;
    if (op === '<') return n1 < n2;
    if (op === '>=') return n1 >= n2;
    if (op === '<=') return n1 <= n2;
  }

  if (op === '>') return leftStr > rightStr;
  if (op === '<') return leftStr < rightStr;
  if (op === '>=') return leftStr >= rightStr;
  return leftStr <= rightStr;
}

/**
 * 推断规则模式（兼容 v1 规则）
 */
export function detectRulePattern(rule: BusinessRule): RulePattern {
  if (rule.pattern) return rule.pattern;
  if (rule.uniquenessConfig) return 'UNIQUENESS_CHECK';
  if (rule.assertionConfig) return 'VALUE_ASSERTION';
  if (rule.actionType === 'SET_DEFAULT' || rule.autoFillConfig) return 'AUTO_FILL';
  return 'CONDITIONAL_LOGIC';
}

/**
 * 推断规则质量维度（兼容 v1 规则）
 */
export function detectRuleDimension(rule: BusinessRule): RuleQualityDimension {
  if (rule.dimension) return rule.dimension;
  const pattern = detectRulePattern(rule);
  if (pattern === 'UNIQUENESS_CHECK') return 'uniqueness';
  if (pattern === 'AUTO_FILL') return 'auto_fill';
  if (pattern === 'VALUE_ASSERTION') {
    if (rule.assertionConfig?.assertionType === 'NOT_PLACEHOLDER') return 'completeness';
    return 'validity';
  }
  if (rule.actionType === 'REQUIRE') return 'completeness';
  return 'accuracy';
}

/**
 * 判断规则的颗粒度
 */
export function detectRuleGranularity(rule: BusinessRule, conditionTree?: RuleConditionNode): RuleGranularity {
  const fields = new Set<string>();
  const pattern = detectRulePattern(rule);

  if (pattern === 'UNIQUENESS_CHECK' && rule.uniquenessConfig?.fields?.length) {
    rule.uniquenessConfig.fields.forEach((f) => fields.add(f));
  } else if (pattern === 'VALUE_ASSERTION' && rule.assertionConfig?.targetField) {
    fields.add(rule.assertionConfig.targetField);
  } else if (pattern === 'AUTO_FILL' && rule.autoFillConfig?.targetField) {
    fields.add(rule.autoFillConfig.targetField);
  }

  if (rule.conditionField) fields.add(rule.conditionField);
  if (rule.actionField) fields.add(rule.actionField);
  (rule.actionFields || []).forEach((f) => fields.add(f));

  if (rule.conditionalAssertion) {
    if (rule.conditionalAssertion.leftField) fields.add(rule.conditionalAssertion.leftField);
    if (rule.conditionalAssertion.rightSource === 'field' && rule.conditionalAssertion.rightValue) {
      fields.add(rule.conditionalAssertion.rightValue);
    }
  }

  const collectFields = (node?: RuleConditionNode) => {
    if (!node) return;
    if (node.field) fields.add(node.field);
    if (node.rightSource === 'field' && node.value) fields.add(String(node.value));
    node.children?.forEach(collectFields);
  };
  collectFields(conditionTree || rule.conditionTree);

  for (const f of fields) {
    if (f.includes('.')) return 'cross-entity';
  }

  if (fields.size > 1) return 'cross-attribute';
  return rule.granularity || 'single-attribute';
}

/**
 * 将条件树转换为 JSON Logic 结构
 */
export function conditionTreeToJsonLogic(node?: RuleConditionNode): any {
  if (!node) return true;
  if (node.children && node.children.length > 0) {
    const op = (node.logicalOp || 'AND').toLowerCase();
    const mapped = node.children.map(conditionTreeToJsonLogic).filter((x) => x !== undefined);
    if (mapped.length === 0) return true;
    if (mapped.length === 1) return mapped[0];
    return { [op]: mapped };
  }

  const { field, operator, value, rightSource } = node;
  if (!field) return true;

  const varRef = { var: field };
  const rightOperand =
    rightSource === 'field'
      ? { var: String(value || '') }
      : typeof value === 'string' && value !== '' && !isNaN(Number(value)) && ['>', '<', '>=', '<='].includes(operator || '')
        ? Number(value)
        : value;

  switch (operator) {
    case '==':
      if (rightSource !== 'field' && Array.isArray(value)) {
        return value.length === 1 ? { '==': [varRef, value[0]] } : { in: [varRef, value] };
      }
      return { '==': [varRef, rightOperand] };
    case '!=':
      if (rightSource !== 'field' && Array.isArray(value)) {
        return value.length === 1 ? { '!=': [varRef, value[0]] } : { '!': [{ in: [varRef, value] }] };
      }
      return { '!=': [varRef, rightOperand] };
    case '>':
      return { '>': [varRef, rightOperand] };
    case '<':
      return { '<': [varRef, rightOperand] };
    case '>=':
      return { '>=': [varRef, rightOperand] };
    case '<=':
      return { '<=': [varRef, rightOperand] };
    case 'IS_EMPTY':
      return { or: [{ '!': [varRef] }, { '==': [varRef, ''] }] };
    case 'NOT_EMPTY':
      return { and: [{ '!!': [varRef] }, { '!=': [varRef, ''] }] };
    case 'CONTAINS':
      return { in: [rightOperand, varRef] };
    case 'REGEX':
      return { regex_match: [varRef, String(value || '')] };
    case 'IN_LIST':
      return { in: [varRef, Array.isArray(value) ? value : String(value || '').split(',').map((s) => s.trim())] };
    default:
      return true;
  }
}

/**
 * 将完整的四模式规则编译为统一 JSON Logic AST
 */
export function compileRuleToJsonLogic(rule: BusinessRule): any {
  const pattern = detectRulePattern(rule);

  if (pattern === 'UNIQUENESS_CHECK' && rule.uniquenessConfig) {
    return {
      unique_within_version: {
        scope: 'active_in_version',
        fields: rule.uniquenessConfig.fields,
        normalization: rule.uniquenessConfig.normalization,
        ...(rule.uniquenessConfig.normalization === 'fuzzy'
          ? { similarityThreshold: rule.uniquenessConfig.similarityThreshold ?? 85 }
          : {}),
        ...(rule.uniquenessConfig.reservedWords?.length
          ? { reservedWords: rule.uniquenessConfig.reservedWords }
          : {}),
      },
    };
  }

  if (pattern === 'VALUE_ASSERTION' && rule.assertionConfig) {
    const cfg = rule.assertionConfig;
    const varRef = { var: cfg.targetField };
    let assertionAst: any = true;
    switch (cfg.assertionType) {
      case 'REGEX':
        assertionAst = { regex_match: [varRef, cfg.regexPattern || ''] };
        break;
      case 'IN_LIST':
        assertionAst = { in: [varRef, cfg.allowedValues || []] };
        break;
      case 'BETWEEN':
        assertionAst = { '<=': [cfg.minValue ?? '', varRef, cfg.maxValue ?? ''] };
        break;
      case 'NOT_PLACEHOLDER':
        assertionAst = { '!': [{ in: [varRef, cfg.placeholders || DEFAULT_PLACEHOLDERS] }] };
        break;
      case 'NO_ILLEGAL_CHARS':
        assertionAst = { no_illegal_chars: [varRef, cfg.illegalChars || '@#$%^&*<>'] };
        break;
    }
    const hasPrecond = rule.conditionTree?.children && rule.conditionTree.children.length > 0;
    return hasPrecond
      ? { if: [conditionTreeToJsonLogic(rule.conditionTree), { assert: assertionAst }, true] }
      : { assert: assertionAst };
  }

  if (pattern === 'AUTO_FILL' && rule.autoFillConfig) {
    const hasPrecond = rule.conditionTree?.children && rule.conditionTree.children.length > 0;
    return {
      if: [
        hasPrecond ? conditionTreeToJsonLogic(rule.conditionTree) : true,
        {
          auto_fill: {
            target: rule.autoFillConfig.targetField,
            strategy: rule.autoFillConfig.strategy,
            ...(rule.autoFillConfig.fillValue !== undefined ? { value: rule.autoFillConfig.fillValue } : {}),
          },
        },
        null,
      ],
    };
  }

  // Mode C: CONDITIONAL_LOGIC
  const condAst = rule.conditionTree
    ? conditionTreeToJsonLogic(rule.conditionTree)
    : conditionTreeToJsonLogic({
        id: 'root',
        field: rule.conditionField,
        operator: rule.conditionOp,
        value: rule.conditionValue,
      });

  if (rule.actionType === 'ASSERT' && rule.conditionalAssertion) {
    const a = rule.conditionalAssertion;
    const assertAst = conditionTreeToJsonLogic({
      id: 'assert',
      field: a.leftField,
      operator: a.operator,
      rightSource: a.rightSource,
      value: a.rightValue,
    });
    const hasPrecond = rule.conditionTree?.children && rule.conditionTree.children.length > 0;
    return hasPrecond ? { if: [condAst, { assert: assertAst }, true] } : { assert: assertAst };
  }

  if (rule.actionType === 'REQUIRE') {
    const fields = rule.actionFields?.length ? rule.actionFields : [rule.actionField];
    return {
      if: [
        condAst,
        {
          require_all: fields.map((f) => ({ var: f })),
        },
        true,
      ],
    };
  }

  return condAst;
}

/**
 * 内存评估条件逻辑树（支持常量 & 跨字段/跨实体右操作数）
 */
export function evaluateCondition(
  node: RuleConditionNode,
  record: MemberRecord,
  resolveFieldVal?: (field: string) => any
): boolean {
  if (node.children && node.children.length > 0) {
    const isOr = node.logicalOp === 'OR';
    for (const child of node.children) {
      const res = evaluateCondition(child, record, resolveFieldVal);
      if (isOr && res) return true;
      if (!isOr && !res) return false;
    }
    return !isOr;
  }

  const { field, operator, value, rightSource } = node;
  if (!field) return true;

  const rawVal = resolveFieldVal ? resolveFieldVal(field) : record[field];
  const rightRaw =
    rightSource === 'field' && value
      ? resolveFieldVal
        ? resolveFieldVal(String(value))
        : record[String(value)]
      : value;

  const cleanVal = extractCleanValue(rawVal);
  const targetVal = extractCleanValue(rightRaw);

  switch (operator) {
    case '==': {
      if (Array.isArray(rightRaw)) {
        return rightRaw.some((item) => isValueEqual(rawVal, item));
      }
      return isValueEqual(rawVal, rightRaw);
    }
    case '!=': {
      if (Array.isArray(rightRaw)) {
        return !rightRaw.some((item) => isValueEqual(rawVal, item));
      }
      return !isValueEqual(rawVal, rightRaw);
    }
    case '>':
    case '<':
    case '>=':
    case '<=': {
      return compareOrderedValues(rawVal, rightRaw, operator);
    }
    case 'IS_EMPTY': {
      return rawVal === null || rawVal === undefined || String(rawVal).trim() === '';
    }
    case 'NOT_EMPTY': {
      return rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== '';
    }
    case 'CONTAINS': {
      const needle = String(rightRaw ?? '').toLowerCase();
      const needleClean = extractCleanValue(rightRaw).toLowerCase();
      const hay = String(rawVal ?? '').toLowerCase();
      return hay.includes(needle) || (needleClean !== '' && hay.includes(needleClean));
    }
    case 'REGEX': {
      try {
        const re = new RegExp(String(rightRaw || ''));
        return re.test(cleanVal);
      } catch {
        return false;
      }
    }
    case 'IN_LIST': {
      const list = Array.isArray(rightRaw)
        ? rightRaw
        : String(rightRaw || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      return list.some((item) => isValueEqual(rawVal, item));
    }
    default:
      return true;
  }
}

/**
 * 评估正向断言表达式（Mode C ASSERT）
 */
export function evaluateConditionalAssertion(
  expr: ConditionalAssertionExpr,
  record: MemberRecord,
  resolveFieldVal?: (field: string) => any
): boolean {
  const leftRaw = resolveFieldVal ? resolveFieldVal(expr.leftField) : record[expr.leftField];
  const rightRaw =
    expr.rightSource === 'field'
      ? resolveFieldVal
        ? resolveFieldVal(expr.rightValue)
        : record[expr.rightValue]
      : expr.rightValue;

  // 若日期或数值区间比较中任一侧为空，视作不适用（由必填规则管空值，避免误报）
  if (
    ['>', '<', '>=', '<='].includes(expr.operator) &&
    (extractCleanValue(leftRaw) === '' || extractCleanValue(rightRaw) === '')
  ) {
    return true;
  }

  return evaluateCondition(
    {
      id: 'assert-eval',
      field: expr.leftField,
      operator: expr.operator,
      rightSource: expr.rightSource,
      value: expr.rightValue,
    },
    record,
    resolveFieldVal
  );
}

/**
 * 生成业务可读的一行规则摘要（用于表格列与卡片展示）
 */
export function summarizeRuleLogic(rule: BusinessRule): string {
  const pattern = detectRulePattern(rule);

  const fmtNode = (node?: RuleConditionNode): string => {
    if (!node) return '';
    if (node.children && node.children.length > 0) {
      const glue = node.logicalOp === 'OR' ? ' 或 ' : ' 且 ';
      return node.children.map(fmtNode).filter(Boolean).join(glue);
    }
    if (!node.field) return '';
    if (node.operator === 'IS_EMPTY') return `${node.field} 为空`;
    if (node.operator === 'NOT_EMPTY') return `${node.field} 非空`;
    if (node.rightSource !== 'field' && Array.isArray(node.value)) {
      const list = node.value.join(', ');
      return node.operator === '!='
        ? `${node.field} 不属于 {${list}}`
        : `${node.field} 属于 {${list}}`;
    }
    if (node.operator === 'IN_LIST') {
      const list = Array.isArray(node.value)
        ? node.value.join(', ')
        : String(node.value ?? '');
      return `${node.field} 属于 {${list}}`;
    }
    const rhs = node.rightSource === 'field' ? `[${node.value}]` : `"${node.value ?? ''}"`;
    return `${node.field} ${node.operator} ${rhs}`;
  };

  if (pattern === 'UNIQUENESS_CHECK' && rule.uniquenessConfig) {
    const f = rule.uniquenessConfig.fields.join(' + ') || rule.actionField;
    const modeMap = {
      exact: '精确唯一',
      case_trim: '去空忽略大小写唯一',
      strip_symbols: '去符号归一化唯一',
      fuzzy: `相似度 ≥ ${rule.uniquenessConfig.similarityThreshold ?? 85}% 预警`,
    };
    return `联合键 [${f}] (${modeMap[rule.uniquenessConfig.normalization]})`;
  }

  if (pattern === 'VALUE_ASSERTION' && rule.assertionConfig) {
    const cfg = rule.assertionConfig;
    const pre = rule.conditionTree?.children?.length ? `当 ${fmtNode(rule.conditionTree)} 时，` : '';
    switch (cfg.assertionType) {
      case 'REGEX':
        return `${pre}${cfg.targetField} 必须匹配正则 /${cfg.regexPattern || ''}/`;
      case 'IN_LIST':
        return `${pre}${cfg.targetField} 属于枚举 {${(cfg.allowedValues || []).join(', ')}}`;
      case 'BETWEEN':
        return `${pre}${cfg.targetField} 介于 [${cfg.minValue ?? '-∞'}, ${cfg.maxValue ?? '+∞'}]`;
      case 'NOT_PLACEHOLDER':
        return `${pre}${cfg.targetField} 禁止无效占位符 (${(cfg.placeholders || DEFAULT_PLACEHOLDERS).slice(0, 4).join('/')})`;
      case 'NO_ILLEGAL_CHARS':
        return `${pre}${cfg.targetField} 禁止非法字符 (${cfg.illegalChars || '@#$%^&*'})`;
    }
  }

  if (pattern === 'AUTO_FILL' && rule.autoFillConfig) {
    const cfg = rule.autoFillConfig;
    const pre = rule.conditionTree?.children?.length ? `当 ${fmtNode(rule.conditionTree)} 时，` : '';
    if (cfg.strategy === 'TRIM_UPPER') return `${pre}${cfg.targetField} 自动去空格并转大写`;
    if (cfg.strategy === 'OVERWRITE') return `${pre}${cfg.targetField} 强制赋值为 "${cfg.fillValue ?? ''}"`;
    return `${pre}${cfg.targetField} 为空时自动补齐 "${cfg.fillValue ?? ''}"`;
  }

  const preStr = rule.conditionTree?.children?.length
    ? fmtNode(rule.conditionTree)
    : `${rule.conditionField} ${rule.conditionOp} "${rule.conditionValue || ''}"`;

  if (rule.actionType === 'ASSERT' && rule.conditionalAssertion) {
    const a = rule.conditionalAssertion;
    const rhs = a.rightSource === 'field' ? `[${a.rightValue}]` : `"${a.rightValue}"`;
    const prefix = rule.conditionTree?.children?.length ? `当 ${preStr} 时，必须满足 ` : '必须满足 ';
    return `${prefix}${a.leftField} ${a.operator} ${rhs}`;
  }

  if (rule.actionType === 'REQUIRE') {
    const fields = rule.actionFields?.length ? rule.actionFields : [rule.actionField];
    return `当 ${preStr} 时，强制必填 [${fields.join(', ')}]`;
  }

  return `当 ${preStr} 时 -> ${rule.actionType === 'WARN' ? '告警' : '阻断'} (${rule.actionField})`;
}

/**
 * 动态根据实体元数据推导跨实体（支持多级链式域引用）JOIN 语句
 */
function buildDynamicJoins(
  fieldsUsed: Set<string>,
  entityMeta?: EntityMeta,
  modelMeta?: ModelMeta
): { joinsSql: string; pathAliasMap: Record<string, string> } {
  const joins: string[] = [];
  const pathAliasMap: Record<string, string> = {};
  const addedPaths = new Set<string>();

  for (const f of fieldsUsed) {
    if (!f.includes('.')) continue;
    const parts = f.split('.');
    // 最后一段是属性名，前面所有段都是域引用链
    let parentAlias = 'm';
    let curEntity: EntityMeta | undefined = entityMeta;
    let chainKey = '';

    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      chainKey = chainKey ? `${chainKey}.${seg}` : seg;

      const domainAttr = curEntity?.attributes?.find(
        (a) => a.name === seg || a.domainEntity === seg
      );
      const refEntityKey = domainAttr?.domainEntity || seg;
      const targetEntity = modelMeta?.entities?.find((e) => e.key === refEntityKey);

      if (!addedPaths.has(chainKey)) {
        addedPaths.add(chainKey);
        const alias = refEntityKey.slice(0, 3).toLowerCase() + (joins.length + 1);
        pathAliasMap[chainKey] = alias;

        const fkCol = domainAttr?.name || `${refEntityKey}ID`;
        const refTable =
          targetEntity?.tableName ||
          `mdm_${(modelMeta?.key || 'mdl').toLowerCase()}_${refEntityKey.toLowerCase()}`;

        joins.push(
          `LEFT JOIN ${refTable} ${alias} WITH (NOLOCK)\n    ON ${parentAlias}.[${fkCol}] = ${alias}.Code AND ${alias}.Version_ID = @Version_ID AND ${alias}.Status_ID = 1`
        );
      }

      parentAlias = pathAliasMap[chainKey];
      curEntity = targetEntity;
    }
  }

  return { joinsSql: joins.join('\n'), pathAliasMap };
}

/**
 * 生成下推 SQL 预览（完整支持四模式 + 动态多级跨实体 JOIN + 版本/软删除隔离）
 */
export function generateSqlPreview(
  rule: BusinessRule,
  entityMeta?: EntityMeta,
  modelMeta?: ModelMeta
): string {
  const tableName = entityMeta?.tableName || `tbl_${rule.modelKey}_${rule.entityKey}_EN`;
  const pattern = detectRulePattern(rule);
  const safeMsg = (rule.actionMessage || rule.name).replace(/'/g, "''");

  // 收集用到的字段用于动态 JOIN
  const fieldsUsed = new Set<string>();
  const collect = (n?: RuleConditionNode) => {
    if (!n) return;
    if (n.field) fieldsUsed.add(n.field);
    if (n.rightSource === 'field' && n.value) fieldsUsed.add(String(n.value));
    n.children?.forEach(collect);
  };
  collect(rule.conditionTree);
  if (rule.conditionalAssertion) {
    fieldsUsed.add(rule.conditionalAssertion.leftField);
    if (rule.conditionalAssertion.rightSource === 'field') fieldsUsed.add(rule.conditionalAssertion.rightValue);
  }
  if (rule.assertionConfig?.targetField) {
    fieldsUsed.add(rule.assertionConfig.targetField);
  }
  const { joinsSql, pathAliasMap } = buildDynamicJoins(fieldsUsed, entityMeta, modelMeta);

  const colRef = (field: string): string => {
    if (field.includes('.')) {
      const parts = field.split('.');
      const chainKey = parts.slice(0, -1).join('.');
      const colName = parts[parts.length - 1];
      const alias = pathAliasMap[chainKey] || parts[0].toLowerCase();
      return `${alias}.[${colName}]`;
    }
    return `m.[${field}]`;
  };

  const formatCondNode = (node?: RuleConditionNode): string => {
    if (!node) return '1=1';
    if (node.children && node.children.length > 0) {
      const glue = ` ${node.logicalOp || 'AND'} `;
      const sub = node.children.map(formatCondNode).filter(Boolean);
      return sub.length > 1 ? `(${sub.join(glue)})` : sub[0] || '1=1';
    }
    const { field, operator, value, rightSource } = node;
    if (!field) return '1=1';

    const col = colRef(field);
    const rhs =
      rightSource === 'field'
        ? colRef(String(value || ''))
        : ['>', '<', '>=', '<='].includes(operator || '') && !isNaN(Number(value)) && String(value).trim() !== ''
          ? `${value}`
          : `'${extractCleanValue(value).replace(/'/g, "''")}'`;

    switch (operator) {
      case '==': {
        if (rightSource !== 'field' && Array.isArray(value)) {
          const items = value.map((v) => `'${extractCleanValue(v).replace(/'/g, "''")}'`).join(', ');
          return value.length === 1 ? `${col} = ${items}` : `${col} IN (${items || "''"})`;
        }
        return `${col} = ${rhs}`;
      }
      case '!=': {
        if (rightSource !== 'field' && Array.isArray(value)) {
          const items = value.map((v) => `'${extractCleanValue(v).replace(/'/g, "''")}'`).join(', ');
          return value.length === 1 ? `${col} <> ${items}` : `${col} NOT IN (${items || "''"})`;
        }
        return `${col} <> ${rhs}`;
      }
      case '>':
        return `${col} > ${rhs}`;
      case '<':
        return `${col} < ${rhs}`;
      case '>=':
        return `${col} >= ${rhs}`;
      case '<=':
        return `${col} <= ${rhs}`;
      case 'IS_EMPTY':
        return `(${col} IS NULL OR LTRIM(RTRIM(${col})) = '')`;
      case 'NOT_EMPTY':
        return `(${col} IS NOT NULL AND LTRIM(RTRIM(${col})) <> '')`;
      case 'CONTAINS':
        return `${col} LIKE '%${String(value || '').replace(/'/g, "''")}%'`;
      case 'IN_LIST': {
        const arr = Array.isArray(value)
          ? value
          : String(value || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
        const items = arr.map((v) => `'${extractCleanValue(v).replace(/'/g, "''")}'`).join(', ');
        return `${col} IN (${items || "''"})`;
      }
      default:
        return `${col} = ${rhs}`;
    }
  };

  // Mode A: 复合唯一性查重 SQL
  if (pattern === 'UNIQUENESS_CHECK' && rule.uniquenessConfig) {
    const cfg = rule.uniquenessConfig;
    const keyExprs = (cfg.fields.length ? cfg.fields : ['Code']).map((f) => {
      if (cfg.normalization === 'case_trim' || cfg.normalization === 'fuzzy') {
        return `LOWER(LTRIM(RTRIM(m.[${f}])))`;
      }
      if (cfg.normalization === 'strip_symbols') {
        return `LOWER(REPLACE(REPLACE(REPLACE(m.[${f}], '-', ''), '_', ''), ' ', ''))`;
      }
      return `m.[${f}]`;
    });
    const partitionBy = keyExprs.join(', ');
    return `-- [MDS 下推 SQL - 模式 A: 复合唯一性查重 (版本 + 未软删除隔离)]
-- 规则: ${rule.name} (优先级: P${rule.priority})
WITH DupCTE AS (
    SELECT
        m.ID AS Member_ID,
        m.Code,
        m.Name,
        COUNT(*) OVER (PARTITION BY ${partitionBy}) AS DupCount
    FROM ${tableName} m WITH (NOLOCK)
    WHERE m.Version_ID = @Version_ID
      AND m.Status_ID = 1 -- 仅限未软删除的 Active 成员
)
SELECT Member_ID, Code, Name, '${rule.id}' AS Rule_ID, '${safeMsg}' AS ErrorMessage
FROM DupCTE
WHERE DupCount > 1;`;
  }

  // Mode B: 正向值域断言 SQL（数据库下推筛选“不满足正向断言”的违规集）
  if (pattern === 'VALUE_ASSERTION' && rule.assertionConfig) {
    const cfg = rule.assertionConfig;
    const col = colRef(cfg.targetField);
    let violationPredicate = '1=0';
    switch (cfg.assertionType) {
      case 'REGEX':
        violationPredicate = `(${col} IS NOT NULL AND ${col} <> '' AND NOT REGEXP_LIKE(${col}, '${(cfg.regexPattern || '').replace(/'/g, "''")}'))`;
        break;
      case 'IN_LIST': {
        const items = (cfg.allowedValues || [])
          .map((v) => `'${extractCleanValue(v).replace(/'/g, "''")}'`)
          .join(', ');
        violationPredicate = `(${col} IS NOT NULL AND ${col} NOT IN (${items || "''"}))`;
        break;
      }
      case 'BETWEEN':
        violationPredicate = `(${col} IS NOT NULL AND (${col} < ${cfg.minValue || 0} OR ${col} > ${cfg.maxValue || 0}))`;
        break;
      case 'NOT_PLACEHOLDER': {
        const items = (cfg.placeholders || DEFAULT_PLACEHOLDERS).map((v) => `'${v.toUpperCase()}'`).join(', ');
        violationPredicate = `UPPER(LTRIM(RTRIM(${col}))) IN (${items})`;
        break;
      }
      case 'NO_ILLEGAL_CHARS':
        violationPredicate = `REGEXP_LIKE(${col}, '[${(cfg.illegalChars || '@#$%^&*').replace(/'/g, "''")}]')`;
        break;
    }
    const preSql = rule.conditionTree?.children?.length ? `\n  AND ${formatCondNode(rule.conditionTree)}` : '';
    return `-- [MDS 下推 SQL - 模式 B: 正向值域断言 (筛选未满足正向断言的违规行)]
-- 规则: ${rule.name} (优先级: P${rule.priority})
SELECT m.ID AS Member_ID, m.Code, m.Name, '${rule.id}' AS Rule_ID, '${safeMsg}' AS ErrorMessage
FROM ${tableName} m WITH (NOLOCK)${joinsSql ? `\n${joinsSql}` : ''}
WHERE m.Version_ID = @Version_ID
  AND m.Status_ID = 1${preSql}
  AND ${violationPredicate};`;
  }

  // Mode D: 智能补齐与清洗 SQL
  if (pattern === 'AUTO_FILL' && rule.autoFillConfig) {
    const cfg = rule.autoFillConfig;
    const preSql = rule.conditionTree?.children?.length ? `\n  AND ${formatCondNode(rule.conditionTree)}` : '';
    const setExpr =
      cfg.strategy === 'TRIM_UPPER'
        ? `m.[${cfg.targetField}] = UPPER(LTRIM(RTRIM(m.[${cfg.targetField}])))`
        : `m.[${cfg.targetField}] = '${extractCleanValue(cfg.fillValue ?? '').replace(/'/g, "''")}'`;
    const emptyGuard =
      cfg.strategy === 'WHEN_EMPTY'
        ? `\n  AND (m.[${cfg.targetField}] IS NULL OR LTRIM(RTRIM(m.[${cfg.targetField}])) = '')`
        : '';
    return `-- [MDS 下推 SQL - 模式 D: 批量自动补齐与格式清洗]
-- 规则: ${rule.name} (优先级: P${rule.priority})
UPDATE m
SET ${setExpr}
FROM ${tableName} m${joinsSql ? `\n${joinsSql}` : ''}
WHERE m.Version_ID = @Version_ID
  AND m.Status_ID = 1${preSql}${emptyGuard};`;
  }

  // Mode C: 条件联动与正向逻辑断言 SQL
  const hasPrecond = rule.conditionTree?.children && rule.conditionTree.children.length > 0;
  const conditionSql = hasPrecond
    ? formatCondNode(rule.conditionTree)
    : rule.conditionField
      ? formatCondNode({
          id: 'single',
          field: rule.conditionField,
          operator: rule.conditionOp,
          value: rule.conditionValue,
        })
      : '1=1';

  let actionCheckSql = '1=1';
  if (rule.actionType === 'REQUIRE') {
    const fields = rule.actionFields?.length ? rule.actionFields : [rule.actionField];
    const checks = fields.map(
      (f) => `(m.[${f}] IS NULL OR LTRIM(RTRIM(CAST(m.[${f}] AS NVARCHAR(MAX)))) = '' OR CAST(m.[${f}] AS NVARCHAR(MAX)) = '0')`
    );
    actionCheckSql = checks.length > 1 ? `(${checks.join(' OR ')})` : checks[0];
  } else if (rule.actionType === 'ASSERT' && rule.conditionalAssertion) {
    const a = rule.conditionalAssertion;
    const assertCond = formatCondNode({
      id: 'assert-sql',
      field: a.leftField,
      operator: a.operator,
      rightSource: a.rightSource,
      value: a.rightValue,
    });
    actionCheckSql = `NOT (${assertCond})`;
  } else if (rule.actionType === 'BLOCK') {
    actionCheckSql = `1=1 /* 命中异常条件直接阻断 */`;
  } else {
    actionCheckSql = `1=1 /* 命中业务建议告警 */`;
  }

  return `-- [MDS 下推 SQL - 模式 C: 条件联动与跨字段/跨实体批量集合校验]
-- 规则: ${rule.name} (优先级: P${rule.priority})
SELECT
    m.ID AS Member_ID,
    m.Code,
    m.Name,
    '${rule.id}' AS Rule_ID,
    '${safeMsg}' AS ErrorMessage
FROM ${tableName} m WITH (NOLOCK)${joinsSql ? `\n${joinsSql}` : ''}
WHERE m.Version_ID = @Version_ID
  AND m.Status_ID = 1 -- Active Members${conditionSql !== '1=1' ? `\n  AND ${conditionSql}` : ''}
  AND ${actionCheckSql};`;
}

/**
 * 跨实体字段解析器（支持任意级数域引用链，兼容属性名与目标域实体名，如
 * ProductSubCategory.ProductCategory / ProductSubCategory.ProductCategory.Name / MSRPCurrencyCode.Name）
 */
export function makeFieldResolver(
  record: MemberRecord,
  _entityKey: string,
  modelKey: ModelKey,
  dataMap?: Record<ModelKey, Record<string, MemberRecord[]>>,
  entityMeta?: EntityMeta,
  modelMeta?: ModelMeta
) {
  return (fieldPath: string): any => {
    if (!fieldPath.includes('.')) {
      return record[fieldPath];
    }
    const parts = fieldPath.split('.');
    if (!dataMap) {
      return record[parts[0]];
    }

    let curRecord: MemberRecord | undefined = record;
    let curEntity: EntityMeta | undefined = entityMeta;
    let curModelKey: string = modelKey;

    for (let i = 0; i < parts.length - 1; i++) {
      if (!curRecord) return undefined;
      const seg = parts[i];
      const domainAttr = curEntity?.attributes?.find(
        (a) => a.name === seg || a.domainEntity === seg
      );
      const fkField = domainAttr?.name || seg;
      const refEntityKey = domainAttr?.domainEntity || seg;
      const targetModelKey = domainAttr?.domainModel || curModelKey;

      const refVal =
        curRecord[fkField] ??
        curRecord[seg] ??
        curRecord[`${seg}Code`] ??
        curRecord[`${seg}ID`];
      const cleanRefCode = extractCleanValue(refVal);
      if (!cleanRefCode) return undefined;

      const refRecords = dataMap[targetModelKey]?.[refEntityKey] || [];
      const matched = refRecords.find(
        (r) =>
          !r.isDeleted &&
          (String(r.Code) === cleanRefCode ||
            String(r.Name) === cleanRefCode ||
            r.$MemberMuid$ === cleanRefCode)
      );
      if (!matched) return undefined;

      curRecord = matched;
      curModelKey = targetModelKey;
      curEntity = modelMeta?.entities?.find((e) => e.key === refEntityKey);
    }

    const leafField = parts[parts.length - 1];
    return curRecord ? curRecord[leafField] : undefined;
  };
}

/**
 * 执行模式 D（自动补齐与清洗）规则，返回更新后的记录与变更清单
 */
export function applyAutoFillRules(
  member: MemberRecord,
  rules: BusinessRule[],
  entityMeta?: EntityMeta,
  dataMap?: Record<ModelKey, Record<string, MemberRecord[]>>,
  modelKey?: ModelKey,
  modelMeta?: ModelMeta
): { updatedRecord: MemberRecord; appliedChanges: AutoFillChange[] } {
  const autoRules = rules
    .filter(
      (r) =>
        r.enabled !== false &&
        r.status !== 'Draft' &&
        detectRulePattern(r) === 'AUTO_FILL' &&
        r.autoFillConfig?.targetField
    )
    .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

  const updatedRecord: MemberRecord = { ...member };
  const appliedChanges: AutoFillChange[] = [];

  for (const rule of autoRules) {
    const cfg = rule.autoFillConfig!;
    const resolver = makeFieldResolver(
      updatedRecord,
      entityMeta?.key || 'Product',
      modelKey || rule.modelKey,
      dataMap,
      entityMeta,
      modelMeta
    );

    const hasPrecond = rule.conditionTree?.children && rule.conditionTree.children.length > 0;
    const matched = hasPrecond ? evaluateCondition(rule.conditionTree, updatedRecord, resolver) : true;
    if (!matched) continue;

    const oldVal = updatedRecord[cfg.targetField];
    const oldClean = extractCleanValue(oldVal);

    if (cfg.strategy === 'WHEN_EMPTY') {
      if (oldClean === '' && cfg.fillValue !== undefined && cfg.fillValue !== '') {
        updatedRecord[cfg.targetField] = cfg.fillValue;
        appliedChanges.push({
          ruleId: rule.id,
          ruleName: rule.name,
          field: cfg.targetField,
          oldValue: oldVal,
          newValue: cfg.fillValue,
          strategy: cfg.strategy,
        });
      }
    } else if (cfg.strategy === 'OVERWRITE') {
      if (cfg.fillValue !== undefined && String(oldVal ?? '') !== String(cfg.fillValue)) {
        updatedRecord[cfg.targetField] = cfg.fillValue;
        appliedChanges.push({
          ruleId: rule.id,
          ruleName: rule.name,
          field: cfg.targetField,
          oldValue: oldVal,
          newValue: cfg.fillValue,
          strategy: cfg.strategy,
        });
      }
    } else if (cfg.strategy === 'TRIM_UPPER') {
      if (typeof oldVal === 'string' && oldVal.length > 0) {
        const cleaned = oldVal.trim().toUpperCase();
        if (cleaned !== oldVal) {
          updatedRecord[cfg.targetField] = cleaned;
          appliedChanges.push({
            ruleId: rule.id,
            ruleName: rule.name,
            field: cfg.targetField,
            oldValue: oldVal,
            newValue: cleaned,
            strategy: cfg.strategy,
          });
        }
      }
    }
  }

  return { updatedRecord, appliedChanges };
}

/**
 * 对单条成员评估一组规则（完整支持模式 A / B / C）
 */
export function evaluateMemberRules(
  member: MemberRecord,
  rules: BusinessRule[],
  entityMeta?: EntityMeta,
  dataMap?: Record<ModelKey, Record<string, MemberRecord[]>>,
  modelKey?: ModelKey,
  modelMeta?: ModelMeta
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const activeRules = rules
    .filter((r) => r.enabled !== false && r.status !== 'Draft')
    .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

  const resolvedModelKey = modelKey || rules[0]?.modelKey || 'Product';
  const resolvedEntityKey = entityMeta?.key || member.entityKey || 'Product';
  const resolver = makeFieldResolver(
    member,
    resolvedEntityKey,
    resolvedModelKey,
    dataMap,
    entityMeta,
    modelMeta
  );
  const peerRecords = (dataMap?.[resolvedModelKey]?.[resolvedEntityKey] || []).filter(
    (r) => !r.isDeleted && r.$MemberMuid$ !== member.$MemberMuid$
  );
  const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });

  for (const rule of activeRules) {
    const pattern = detectRulePattern(rule);
    const dimension = detectRuleDimension(rule);
    const granularity = detectRuleGranularity(rule);

    // 模式 D 为自动补齐/清洗，不产出阻断或告警问题
    if (pattern === 'AUTO_FILL') continue;

    // =================== 模式 A：复合唯一性查重 ===================
    if (pattern === 'UNIQUENESS_CHECK' && rule.uniquenessConfig) {
      const cfg = rule.uniquenessConfig;
      const fields = cfg.fields.length ? cfg.fields : [rule.actionField || 'Code'];
      const primaryField = fields.join(' + ');
      const memberVals = fields.map((f) => normalizeForUniqueness(resolver(f), cfg.normalization));
      const memberComposite = memberVals.join('||');
      const severity: 'BLOCK' | 'WARN' = rule.actionType === 'WARN' ? 'WARN' : 'BLOCK';

      // 1. 保留字黑名单检查
      if (cfg.reservedWords?.length) {
        const hitReserved = cfg.reservedWords.find((w) =>
          fields.some((f) => extractCleanValue(resolver(f)).toUpperCase() === w.trim().toUpperCase())
        );
        if (hitReserved) {
          issues.push({
            ruleId: rule.id,
            ruleName: rule.name,
            dimension,
            pattern,
            granularity,
            severity,
            field: primaryField,
            currentValue: hitReserved,
            message: rule.actionMessage || `不允许使用系统保留字「${hitReserved}」`,
            testedAt: nowStr,
          });
          continue;
        }
      }

      if (memberVals.every((v) => v === '')) continue;

      // 2. 同版本有效成员查重
      if (cfg.normalization === 'fuzzy') {
        const threshold = cfg.similarityThreshold ?? 85;
        let maxSim = 0;
        let matchedPeer: MemberRecord | null = null;
        for (const peer of peerRecords) {
          const peerStr = fields.map((f) => extractCleanValue(peer[f])).join(' ');
          const curStr = fields.map((f) => extractCleanValue(resolver(f))).join(' ');
          const sim = computeStringSimilarity(curStr, peerStr);
          if (sim >= threshold && sim > maxSim) {
            maxSim = sim;
            matchedPeer = peer;
          }
        }
        if (matchedPeer) {
          issues.push({
            ruleId: rule.id,
            ruleName: rule.name,
            dimension,
            pattern,
            granularity,
            severity,
            field: primaryField,
            currentValue: fields.map((f) => resolver(f)).join(' / '),
            message: `${rule.actionMessage || rule.name}（与有效成员 ${matchedPeer.Code} 相似度达 ${maxSim}%）`,
            testedAt: nowStr,
          });
        }
      } else {
        const dupPeer = peerRecords.find((peer) => {
          const peerKey = fields.map((f) => normalizeForUniqueness(peer[f], cfg.normalization)).join('||');
          return peerKey === memberComposite;
        });
        if (dupPeer) {
          issues.push({
            ruleId: rule.id,
            ruleName: rule.name,
            dimension,
            pattern,
            granularity,
            severity,
            field: primaryField,
            currentValue: fields.map((f) => resolver(f)).join(' / '),
            message: `${rule.actionMessage || rule.name}（与同版本有效成员 ${dupPeer.Code} 冲突）`,
            testedAt: nowStr,
          });
        }
      }
      continue;
    }

    // =================== 模式 B：字段正向值域断言 ===================
    if (pattern === 'VALUE_ASSERTION' && rule.assertionConfig) {
      const cfg = rule.assertionConfig;
      const hasPrecond = rule.conditionTree?.children && rule.conditionTree.children.length > 0;
      if (hasPrecond && !evaluateCondition(rule.conditionTree, member, resolver)) {
        continue;
      }

      const rawVal = resolver(cfg.targetField);
      const cleanVal = extractCleanValue(rawVal);
      const severity: 'BLOCK' | 'WARN' = rule.actionType === 'WARN' ? 'WARN' : 'BLOCK';
      let passed = true;

      if (cfg.assertionType === 'NOT_PLACEHOLDER') {
        const list = (cfg.placeholders?.length ? cfg.placeholders : DEFAULT_PLACEHOLDERS).map((s) =>
          s.trim().toUpperCase()
        );
        if (cleanVal !== '' && list.includes(cleanVal.toUpperCase())) {
          passed = false;
        }
      } else if (cleanVal !== '') {
        // 非空值才做格式/枚举/区间/非法字符正向断言（空值交由必填或 L1 控制）
        switch (cfg.assertionType) {
          case 'REGEX': {
            try {
              const re = new RegExp(cfg.regexPattern || '.*');
              passed = re.test(cleanVal);
            } catch {
              passed = true;
            }
            break;
          }
          case 'IN_LIST': {
            const allowed = cfg.allowedValues || [];
            passed = allowed.length === 0 || allowed.some((v) => isValueEqual(rawVal, v));
            break;
          }
          case 'BETWEEN': {
            const minOk =
              !cfg.minValue || cfg.minValue === '' || compareOrderedValues(rawVal, cfg.minValue, '>=');
            const maxOk =
              !cfg.maxValue || cfg.maxValue === '' || compareOrderedValues(rawVal, cfg.maxValue, '<=');
            passed = minOk && maxOk;
            break;
          }
          case 'NO_ILLEGAL_CHARS': {
            const chars = cfg.illegalChars || '@#$%^&*<>';
            passed = !chars.split('').some((ch) => cleanVal.includes(ch));
            break;
          }
        }
      }

      if (!passed) {
        issues.push({
          ruleId: rule.id,
          ruleName: rule.name,
          dimension,
          pattern,
          granularity,
          severity,
          field: cfg.targetField,
          currentValue: rawVal,
          message: rule.actionMessage || `${cfg.targetField} 未满足正向值域约束`,
          testedAt: nowStr,
        });
      }
      continue;
    }

    // =================== 模式 C：条件联动与正向逻辑断言 ===================
    const hasPrecond = rule.conditionTree?.children && rule.conditionTree.children.length > 0;
    let conditionMatched = true;
    if (hasPrecond) {
      conditionMatched = evaluateCondition(rule.conditionTree, member, resolver);
    } else if (rule.conditionField && rule.actionType !== 'ASSERT') {
      conditionMatched = evaluateCondition(
        {
          id: 'root',
          field: rule.conditionField,
          operator: rule.conditionOp,
          value: rule.conditionValue,
        },
        member,
        resolver
      );
    }

    if (!conditionMatched) continue;

    if (rule.actionType === 'REQUIRE') {
      const targetFields = rule.actionFields?.length ? rule.actionFields : [rule.actionField];
      for (const tf of targetFields) {
        const fieldVal = member[tf];
        const cleanVal = extractCleanValue(fieldVal);
        if (cleanVal === '' || cleanVal === '0' || fieldVal === null || fieldVal === undefined) {
          issues.push({
            ruleId: rule.id,
            ruleName: rule.name,
            dimension,
            pattern,
            granularity,
            severity: 'BLOCK',
            field: tf,
            currentValue: fieldVal,
            message: rule.actionMessage || `${tf} 为条件必填项，请补充完整`,
            testedAt: nowStr,
          });
        }
      }
    } else if (rule.actionType === 'ASSERT' && rule.conditionalAssertion) {
      const assertionPassed = evaluateConditionalAssertion(rule.conditionalAssertion, member, resolver);
      if (!assertionPassed) {
        const lf = rule.conditionalAssertion.leftField;
        const rf =
          rule.conditionalAssertion.rightSource === 'field'
            ? rule.conditionalAssertion.rightValue
            : '';
        const lv = resolver(lf);
        const rv = rf ? resolver(rf) : rule.conditionalAssertion.rightValue;
        issues.push({
          ruleId: rule.id,
          ruleName: rule.name,
          dimension,
          pattern,
          granularity,
          severity: 'BLOCK',
          field: lf,
          currentValue: rf ? `${lv ?? '(空)'} vs ${rf}=${rv ?? '(空)'}` : lv,
          message: rule.actionMessage || `${rule.name} 正向逻辑断言未满足`,
          testedAt: nowStr,
        });
      }
    } else if (rule.actionType === 'BLOCK' || rule.actionType === 'WARN') {
      const fieldVal = member[rule.actionField];
      issues.push({
        ruleId: rule.id,
        ruleName: rule.name,
        dimension,
        pattern,
        granularity,
        severity: rule.actionType === 'BLOCK' ? 'BLOCK' : 'WARN',
        field: rule.actionField,
        currentValue: fieldVal,
        message: rule.actionMessage || `${rule.name} 校验未通过`,
        testedAt: nowStr,
      });
    }
  }

  return issues;
}

/**
 * 根据校验问题计算成员的状态字符串
 */
export function deriveMemberValidationStatus(issues: ValidationIssue[]): {
  status: '验证成功' | '存在业务规则告警' | '校验失败';
  blockCount: number;
  warnCount: number;
} {
  const blockCount = issues.filter((i) => i.severity === 'BLOCK').length;
  const warnCount = issues.filter((i) => i.severity === 'WARN').length;

  if (blockCount > 0) {
    return { status: '校验失败', blockCount, warnCount };
  }
  if (warnCount > 0) {
    return { status: '存在业务规则告警', blockCount, warnCount };
  }
  return { status: '验证成功', blockCount: 0, warnCount: 0 };
}

/**
 * 内置预置的四模式 AI 模板生成器（覆盖唯一性/完整性/有效性/准确性/自动补齐）
 */
export interface AiPromptTemplate {
  title: string;
  dimension: RuleQualityDimension;
  pattern: RulePattern;
  category: RuleGranularity;
  prompt: string;
  generatedRule: Partial<BusinessRule>;
  testSamples: {
    passed: Partial<MemberRecord>;
    failed: Partial<MemberRecord>;
  };
}

export const AI_RULE_TEMPLATES: AiPromptTemplate[] = [
  {
    title: '产成品多字段联动必填 (模式 C)',
    dimension: 'completeness',
    pattern: 'CONDITIONAL_LOGIC',
    category: 'cross-attribute',
    prompt: '当产品是产成品(FinishedGoodIndicator == "Y {Yes}")时，安全库存(SafetyStockLevel)与建议零售价(MSRP)均必须维护且大于0',
    generatedRule: {
      name: '产成品安全库存与建议零售价联动必填',
      priority: 1,
      trigger: 'BEFORE_SAVE',
      dimension: 'completeness',
      pattern: 'CONDITIONAL_LOGIC',
      granularity: 'cross-attribute',
      conditionField: 'FinishedGoodIndicator',
      conditionOp: '==',
      conditionValue: 'Y {Yes}',
      actionType: 'REQUIRE',
      actionField: 'SafetyStockLevel',
      actionFields: ['SafetyStockLevel', 'MSRP'],
      actionMessage: '已标记为产成品(FinishedGood)的物料必须同时维护安全库存与建议零售价(MSRP)',
      conditionTree: {
        id: 'root',
        logicalOp: 'AND',
        children: [
          {
            id: 'c-1',
            field: 'FinishedGoodIndicator',
            operator: '==',
            rightSource: 'literal',
            value: 'Y {Yes}',
          },
        ],
      },
    },
    testSamples: {
      passed: {
        Code: 'BK-M82S-38',
        Name: 'Mountain-100 Silver, 38',
        FinishedGoodIndicator: 'Y {Yes}',
        SafetyStockLevel: 500,
        MSRP: 3399.99,
      },
      failed: {
        Code: 'BK-M82S-42',
        Name: 'Mountain-100 Silver, 42',
        FinishedGoodIndicator: 'Y {Yes}',
        SafetyStockLevel: 0,
        MSRP: 0,
      },
    },
  },
  {
    title: '重订购点 <= 安全库存正向断言 (模式 C)',
    dimension: 'accuracy',
    pattern: 'CONDITIONAL_LOGIC',
    category: 'cross-attribute',
    prompt: '物料的重订购点(ReorderPoint)必须小于等于安全库存(SafetyStockLevel)，防止补货水位倒挂',
    generatedRule: {
      name: '重订购点不得高于安全库存正向断言',
      priority: 2,
      trigger: 'BEFORE_SAVE',
      dimension: 'accuracy',
      pattern: 'CONDITIONAL_LOGIC',
      granularity: 'cross-attribute',
      conditionField: 'ReorderPoint',
      conditionOp: '<=',
      conditionValue: 'SafetyStockLevel',
      actionType: 'ASSERT',
      actionField: 'ReorderPoint',
      actionMessage: '重订购点(ReorderPoint)必须小于等于安全库存(SafetyStockLevel)，请检查库存水位配置',
      conditionTree: { id: 'root', logicalOp: 'AND', children: [] },
      conditionalAssertion: {
        leftField: 'ReorderPoint',
        operator: '<=',
        rightSource: 'field',
        rightValue: 'SafetyStockLevel',
      },
    },
    testSamples: {
      passed: {
        Code: 'AR-5381',
        Name: 'Adjustable Race',
        SafetyStockLevel: 1000,
        ReorderPoint: 750,
      },
      failed: {
        Code: 'AR-9999',
        Name: 'Invalid Stock Product',
        SafetyStockLevel: 300,
        ReorderPoint: 500,
      },
    },
  },
  {
    title: '产品编码企业正则规范 (模式 B)',
    dimension: 'validity',
    pattern: 'VALUE_ASSERTION',
    category: 'single-attribute',
    prompt: '产品编码(Code)必须严格匹配企业规范：2位大写字母前缀 + 中划线 + 4位字母数字流水号',
    generatedRule: {
      name: '产品编码企业格式正则规范',
      priority: 3,
      trigger: 'ON_INPUT',
      dimension: 'validity',
      pattern: 'VALUE_ASSERTION',
      granularity: 'single-attribute',
      conditionField: 'Code',
      conditionOp: 'REGEX',
      conditionValue: '^[A-Z]{2}-[A-Z0-9]{4}(-[A-Z0-9]{1,3})?$',
      actionType: 'BLOCK',
      actionField: 'Code',
      actionMessage: '产品编码必须符合企业标准格式（如 BK-M82S-42 或 AR-5381）',
      conditionTree: { id: 'root', logicalOp: 'AND', children: [] },
      assertionConfig: {
        targetField: 'Code',
        assertionType: 'REGEX',
        regexPattern: '^[A-Z]{2}-[A-Z0-9]{4}(-[A-Z0-9]{1,3})?$',
      },
    },
    testSamples: {
      passed: {
        Code: 'BK-M82S-42',
        Name: 'Mountain-100 Silver, 42',
      },
      failed: {
        Code: 'invalid_code_01',
        Name: 'Bad Code Sample',
      },
    },
  },
  {
    title: '子类 + 产品名称联合唯一查重 (模式 A)',
    dimension: 'uniqueness',
    pattern: 'UNIQUENESS_CHECK',
    category: 'cross-attribute',
    prompt: '同一模型版本中，产品子类(ProductSubCategory)与产品名称(Name)的组合忽略大小写与首尾空格后必须唯一，且禁止使用保留字 TEST',
    generatedRule: {
      name: '产品子类与产品名称复合唯一性查重',
      priority: 4,
      trigger: 'BEFORE_SAVE',
      dimension: 'uniqueness',
      pattern: 'UNIQUENESS_CHECK',
      granularity: 'cross-attribute',
      conditionField: 'ProductSubCategory',
      conditionOp: '==',
      conditionValue: '',
      actionType: 'BLOCK',
      actionField: 'Name',
      actionMessage: '同一产品子类下不允许存在重复的产品名称（忽略大小写与空格）',
      uniquenessConfig: {
        fields: ['ProductSubCategory', 'Name'],
        normalization: 'case_trim',
        reservedWords: ['TEST', 'SYSTEM', 'ADMIN'],
      },
    },
    testSamples: {
      passed: {
        Code: 'BK-NEW-01',
        Name: 'Mountain-900 Carbon',
        ProductSubCategory: '1 {Mountain Bikes}',
      },
      failed: {
        Code: 'BK-DUP-02',
        Name: 'TEST',
        ProductSubCategory: '1 {Mountain Bikes}',
      },
    },
  },
  {
    title: '跨实体：山地车品类颜色必填 (模式 C)',
    dimension: 'completeness',
    pattern: 'CONDITIONAL_LOGIC',
    category: 'cross-entity',
    prompt: '当关联子分类(ProductSubCategory.Name)包含 "Mountain Bikes" 时，外观颜色(Color)必须填写',
    generatedRule: {
      name: '跨实体：山地车品类外观颜色必填',
      priority: 5,
      trigger: 'BEFORE_SAVE',
      dimension: 'completeness',
      pattern: 'CONDITIONAL_LOGIC',
      granularity: 'cross-entity',
      conditionField: 'ProductSubCategory.Name',
      conditionOp: 'CONTAINS',
      conditionValue: 'Mountain Bikes',
      actionType: 'REQUIRE',
      actionField: 'Color',
      actionFields: ['Color'],
      actionMessage: '山地车(Mountain Bikes)品类物料必须规范录入外观颜色(Color)',
      conditionTree: {
        id: 'root',
        logicalOp: 'AND',
        children: [
          {
            id: 'c-1',
            field: 'ProductSubCategory.Name',
            operator: 'CONTAINS',
            rightSource: 'literal',
            value: 'Mountain Bikes',
          },
        ],
      },
    },
    testSamples: {
      passed: {
        Code: 'BK-M68B-42',
        Name: 'Mountain-200 Black, 42',
        ProductSubCategory: '1 {Mountain Bikes}',
        Color: 'BK {Black}',
      },
      failed: {
        Code: 'BK-M68U-42',
        Name: 'Mountain-200 Custom, 42',
        ProductSubCategory: '1 {Mountain Bikes}',
        Color: '',
      },
    },
  },
  {
    title: '产品编码自动去空转大写 (模式 D)',
    dimension: 'auto_fill',
    pattern: 'AUTO_FILL',
    category: 'single-attribute',
    prompt: '录入或保存产品时，自动去除产品编码(Code)首尾空格并转换为标准大写格式',
    generatedRule: {
      name: '产品编码自动去空格并转大写清洗',
      priority: 1,
      trigger: 'BEFORE_SAVE',
      dimension: 'auto_fill',
      pattern: 'AUTO_FILL',
      granularity: 'single-attribute',
      conditionField: 'Code',
      conditionOp: 'NOT_EMPTY',
      conditionValue: '',
      actionType: 'SET_DEFAULT',
      actionField: 'Code',
      actionMessage: '已自动去除产品编码首尾空格并规整为大写格式',
      conditionTree: { id: 'root', logicalOp: 'AND', children: [] },
      autoFillConfig: {
        targetField: 'Code',
        strategy: 'TRIM_UPPER',
      },
    },
    testSamples: {
      passed: {
        Code: '  bk-m82s-42  ',
        Name: 'Mountain-100 Silver, 42',
      },
      failed: {
        Code: 'BK-M82S-42',
        Name: 'Mountain-100 Silver, 42',
      },
    },
  },
];

/**
 * 按域引用依赖对模型内实体进行拓扑排序（被引用的域实体排在前面，主实体排在后面）
 */
export function sortEntitiesByDependency(entities: EntityMeta[]): EntityMeta[] {
  const entityMap = new Map<string, EntityMeta>();
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const ent of entities) {
    entityMap.set(ent.key, ent);
    inDegree.set(ent.key, 0);
    dependents.set(ent.key, []);
  }

  for (const ent of entities) {
    const deps = new Set<string>();
    for (const attr of ent.attributes || []) {
      if (
        attr.kind === 'domain' &&
        attr.domainEntity &&
        attr.domainEntity !== ent.key &&
        entityMap.has(attr.domainEntity)
      ) {
        deps.add(attr.domainEntity);
      }
    }
    inDegree.set(ent.key, deps.size);
    for (const depKey of deps) {
      dependents.get(depKey)!.push(ent.key);
    }
  }

  const queue: string[] = [];
  for (const ent of entities) {
    if ((inDegree.get(ent.key) ?? 0) === 0) {
      queue.push(ent.key);
    }
  }

  const ordered: EntityMeta[] = [];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const curKey = queue.shift()!;
    if (visited.has(curKey)) continue;
    visited.add(curKey);
    const ent = entityMap.get(curKey);
    if (ent) ordered.push(ent);

    for (const nextKey of dependents.get(curKey) || []) {
      const deg = (inDegree.get(nextKey) ?? 1) - 1;
      inDegree.set(nextKey, deg);
      if (deg <= 0 && !visited.has(nextKey)) {
        queue.push(nextKey);
      }
    }
  }

  // 若存在循环依赖，将剩余实体按原顺序补齐
  for (const ent of entities) {
    if (!visited.has(ent.key)) {
      ordered.push(ent);
    }
  }

  return ordered;
}

/**
 * L1 元数据固有约束校验（静态必填 required / 单列唯一 isPrimaryKey & isUnique / 域引用存在性 DomainRef）
 */
export function evaluateL1Constraints(
  member: MemberRecord,
  entityMeta: EntityMeta,
  activePeers: MemberRecord[],
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>,
  modelKey: ModelKey
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });

  for (const attr of entityMeta.attributes || []) {
    const rawVal = member[attr.name];
    const cleanVal = extractCleanValue(rawVal);

    // 1. 静态必填检查
    if (attr.required || attr.isPrimaryKey) {
      if (rawVal === null || rawVal === undefined || cleanVal === '') {
        issues.push({
          ruleId: `L1-REQ-${entityMeta.key}-${attr.name}`,
          ruleName: `[L1 固有必填] ${attr.label} (${attr.name})`,
          dimension: 'completeness',
          pattern: 'VALUE_ASSERTION',
          granularity: 'single-attribute',
          severity: 'BLOCK',
          field: attr.name,
          currentValue: rawVal,
          message: `属性「${attr.label} (${attr.name})」为元数据固有必填字段，不能为空`,
          testedAt: nowStr,
        });
        continue;
      }
    }

    if (cleanVal === '') continue;

    // 2. 单列主键 / 唯一性检查
    if (attr.isPrimaryKey || attr.isUnique) {
      const normCur = cleanVal.trim().toLowerCase();
      const dupPeer = activePeers.find(
        (p) =>
          p.$MemberMuid$ !== member.$MemberMuid$ &&
          extractCleanValue(p[attr.name]).trim().toLowerCase() === normCur
      );
      if (dupPeer) {
        issues.push({
          ruleId: `L1-UNIQ-${entityMeta.key}-${attr.name}`,
          ruleName: `[L1 固有唯一] ${attr.label} (${attr.name})`,
          dimension: 'uniqueness',
          pattern: 'UNIQUENESS_CHECK',
          granularity: 'single-attribute',
          severity: 'BLOCK',
          field: attr.name,
          currentValue: rawVal,
          message: `属性「${attr.label} (${attr.name})」存在重复值「${cleanVal}」（与成员 ${dupPeer.Code} 冲突）`,
          testedAt: nowStr,
        });
      }
    }

    // 3. 域引用外键存在性检查
    if (attr.kind === 'domain' && attr.domainEntity) {
      const targetModelKey = attr.domainModel || modelKey;
      const domainRows = (dataMap[targetModelKey]?.[attr.domainEntity] || []).filter((r) => !r.isDeleted);
      if (domainRows.length > 0) {
        const exists = domainRows.some(
          (d) =>
            String(d.Code).trim().toLowerCase() === cleanVal.toLowerCase() ||
            String(d.Name).trim().toLowerCase() === cleanVal.toLowerCase()
        );
        if (!exists) {
          issues.push({
            ruleId: `L1-REF-${entityMeta.key}-${attr.name}`,
            ruleName: `[L1 域引用有效] ${attr.label} → ${attr.domainEntity}`,
            dimension: 'validity',
            pattern: 'VALUE_ASSERTION',
            granularity: 'cross-entity',
            severity: 'BLOCK',
            field: attr.name,
            currentValue: rawVal,
            message: `域引用「${attr.label}」的值「${rawVal}」在目标域实体 ${attr.domainEntity} 有效成员中不存在（可能已被停用或删除）`,
            testedAt: nowStr,
          });
        }
      }
    }
  }

  return issues;
}

export interface BatchValidationParams {
  scope: ValidationScope;
  modelMeta: ModelMeta;
  version: MdmVersion;
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
  rules: BusinessRule[];
  targetEntityKey?: string;
  targetMemberMuids?: string[];
  includeL1?: boolean;
  applyAutoFill?: boolean;
  triggerSource: ValidationTriggerSource;
  operator?: string;
}

export interface BatchValidationResult {
  report: ValidationRunReport;
  updatedDataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
  ruleViolationUpdates: Record<string, number>;
  newTransactions: TransactionRecord[];
}

/**
 * 统一批量校验执行引擎：支持 MODEL（按依赖拓扑序）/ ENTITY / MEMBERS 三种范围，
 * 严格遵循版本状态矩阵（Open / Locked / Committed）与两阶段流水线（先清洗生成快照，再跑 L1+L3 校验）
 */
export function runBatchValidation(params: BatchValidationParams): BatchValidationResult {
  const startTs = performance.now();
  const {
    scope,
    modelMeta,
    version,
    dataMap,
    rules,
    targetEntityKey,
    targetMemberMuids,
    includeL1 = true,
    applyAutoFill: requestedAutoFill = false,
    triggerSource,
    operator = '张明远 (批量校验引擎)',
  } = params;

  const modelKey = modelMeta.key;
  const readOnlyDryRun = version.status === 'Committed';
  const effectiveApplyAutoFill = version.status === 'Open' && requestedAutoFill;
  const targetMuidSet = targetMemberMuids?.length ? new Set(targetMemberMuids) : null;

  // 1. 确定目标实体执行序列
  let targetEntities: EntityMeta[] = [];
  if (scope === 'MODEL') {
    targetEntities = sortEntitiesByDependency(modelMeta.entities || []);
  } else {
    const ent = modelMeta.entities.find((e) => e.key === targetEntityKey) || modelMeta.entities[0];
    if (ent) targetEntities = [ent];
  }

  // 浅拷贝模型工作快照，确保 Phase 1 清洗后的新值立即对 Phase 2 及下游依赖实体可见
  const workingModelData: Record<string, MemberRecord[]> = {
    ...(dataMap[modelKey] || {}),
  };
  const workingDataMap: Record<ModelKey, Record<string, MemberRecord[]>> = {
    ...dataMap,
    [modelKey]: workingModelData,
  };

  const entitySummaries: ValidationEntitySummary[] = [];
  const ruleSummaryMap = new Map<string, ValidationRuleSummary>();
  const ruleAffectedMembers = new Map<string, Set<string>>();
  const hitMembers: ValidationHitMember[] = [];
  const newTransactions: TransactionRecord[] = [];
  const ruleViolationUpdates: Record<string, number> = {};

  let totalMembers = 0;
  let totalSucceeded = 0;
  let totalWarned = 0;
  let totalFailed = 0;
  let totalAutoCleaned = 0;
  let totalAutoFillSuggestions = 0;

  const nowTs = new Date().toISOString().slice(0, 16).replace('T', ' ');

  for (let orderIndex = 0; orderIndex < targetEntities.length; orderIndex++) {
    const entity = targetEntities[orderIndex];
    const rawRows = workingModelData[entity.key] || [];
    const entityRules = rules.filter(
      (r) => r.modelKey === modelKey && r.entityKey === entity.key && r.enabled && r.status !== 'Draft'
    );

    // 仅在 ENTITY / MODEL 全量扫描时重算该实体所有规则的存量违规数
    if (scope !== 'MEMBERS') {
      for (const r of rules) {
        if (r.modelKey === modelKey && r.entityKey === entity.key) {
          ruleViolationUpdates[r.id] = 0;
        }
      }
    }

    const isTargetMember = (m: MemberRecord) => {
      if (m.isDeleted) return false;
      if (scope === 'MEMBERS' && targetMuidSet) {
        return targetMuidSet.has(m.$MemberMuid$);
      }
      return true;
    };

    // =================== Phase 1: 模式 D 自动补齐与清洗 ===================
    const memberAutoFillMap = new Map<string, AutoFillChange[]>();
    const codeCollisionMembers = new Map<string, string>();
    let entityAutoCleaned = 0;
    let entityAutoFillSuggestions = 0;

    // 收集当前有效 Code 集合用于唯一键碰撞预检
    const existingCodes = new Set<string>(
      rawRows.filter((r) => !r.isDeleted).map((r) => String(r.Code || '').trim().toUpperCase())
    );

    const phase1Rows: MemberRecord[] = rawRows.map((m) => {
      if (!isTargetMember(m)) return m;
      const { updatedRecord, appliedChanges } = applyAutoFillRules(
        m,
        entityRules,
        entity,
        workingDataMap,
        modelKey,
        modelMeta
      );
      if (appliedChanges.length === 0) return m;

      memberAutoFillMap.set(m.$MemberMuid$, appliedChanges);
      if (!effectiveApplyAutoFill) {
        entityAutoFillSuggestions++;
        return m;
      }

      // 预检 Code 清洗是否导致主键冲突
      const oldCodeKey = String(m.Code || '').trim().toUpperCase();
      const newCodeKey = String(updatedRecord.Code || '').trim().toUpperCase();
      if (newCodeKey !== oldCodeKey && existingCodes.has(newCodeKey)) {
        codeCollisionMembers.set(
          m.$MemberMuid$,
          `模式 D 自动清洗拟将编码改为「${updatedRecord.Code}」，但与同版本已有编码冲突，已跳过该字段自动改写`
        );
        return m;
      }
      if (newCodeKey !== oldCodeKey) {
        existingCodes.delete(oldCodeKey);
        existingCodes.add(newCodeKey);
      }

      entityAutoCleaned++;
      const nextRev = (m.$RevisionId$ || 1) + 1;
      const diffs: DiffField[] = appliedChanges.map((chg) => {
        const attrDef = entity.attributes.find((a) => a.name === chg.field);
        return {
          field: chg.field,
          label: attrDef?.label || chg.field,
          oldValue: String(chg.oldValue ?? ''),
          newValue: String(chg.newValue ?? ''),
        };
      });

      newTransactions.push({
        id: `tx-af-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        memberCode: updatedRecord.Code,
        memberName: updatedRecord.Name,
        action: 'AUTO_FILL',
        operator,
        timestamp: nowTs,
        revisionId: nextRev,
        diffs,
      });

      return {
        ...updatedRecord,
        $RevisionId$: nextRev,
      };
    });

    // 将 Phase 1 后的最新快照更新到工作区，供 Phase 2 及后续依赖实体使用
    workingModelData[entity.key] = phase1Rows;
    const activePeers = phase1Rows.filter((r) => !r.isDeleted);

    // =================== Phase 2: L1 基线 + L3 全部规则校验 ===================
    let entityTotal = 0;
    let entitySucceeded = 0;
    let entityWarned = 0;
    let entityFailed = 0;

    const phase2Rows: MemberRecord[] = phase1Rows.map((m) => {
      if (!isTargetMember(m)) return m;
      entityTotal++;

      const l1Issues = includeL1
        ? evaluateL1Constraints(m, entity, activePeers, workingDataMap, modelKey)
        : [];
      const l3Issues = evaluateMemberRules(m, entityRules, entity, workingDataMap, modelKey, modelMeta);

      const collisionMsg = codeCollisionMembers.get(m.$MemberMuid$);
      const extraIssues: ValidationIssue[] = collisionMsg
        ? [
            {
              ruleId: `AUTO_FILL_COLLISION-${entity.key}`,
              ruleName: '[模式 D 清洗冲突保护]',
              dimension: 'uniqueness',
              pattern: 'UNIQUENESS_CHECK',
              granularity: 'single-attribute',
              severity: 'BLOCK',
              field: 'Code',
              currentValue: m.Code,
              message: collisionMsg,
              testedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
            },
          ]
        : [];

      const allIssues = [...l1Issues, ...extraIssues, ...l3Issues];
      const statusSummary = deriveMemberValidationStatus(allIssues);

      if (statusSummary.status === '校验失败') {
        entityFailed++;
      } else if (statusSummary.status === '存在业务规则告警') {
        entityWarned++;
      } else {
        entitySucceeded++;
      }

      // 按规则聚合命中统计
      for (const iss of allIssues) {
        const isL1 = iss.ruleId.startsWith('L1-');
        if (!isL1 && scope !== 'MEMBERS') {
          ruleViolationUpdates[iss.ruleId] = (ruleViolationUpdates[iss.ruleId] || 0) + 1;
        }
        const statKey = `${entity.key}::${iss.ruleId}`;
        const existingStat = ruleSummaryMap.get(statKey);
        if (existingStat) {
          existingStat.hitCount += 1;
        } else {
          ruleSummaryMap.set(statKey, {
            ruleId: iss.ruleId,
            ruleName: iss.ruleName,
            layer: isL1 ? 'L1' : 'L3',
            entityKey: entity.key,
            entityName: entity.cnName.split(' (')[0],
            dimension: iss.dimension,
            severity: iss.severity,
            hitCount: 1,
            affectedMemberCount: 0,
          });
          ruleAffectedMembers.set(statKey, new Set());
        }
        ruleAffectedMembers.get(statKey)!.add(m.$MemberMuid$);
      }

      if (statusSummary.status !== '验证成功') {
        hitMembers.push({
          muid: m.$MemberMuid$,
          code: m.Code,
          name: m.Name,
          entityKey: entity.key,
          entityName: entity.cnName.split(' (')[0],
          validationStatus: statusSummary.status,
          blockCount: statusSummary.blockCount,
          warnCount: statusSummary.warnCount,
          issues: allIssues,
          autoFillChanges: memberAutoFillMap.get(m.$MemberMuid$),
        });
      }

      if (readOnlyDryRun) {
        return m;
      }

      return {
        ...m,
        $ValidationStatus$: statusSummary.status,
        $ValidationIssues$: allIssues,
      };
    });

    if (!readOnlyDryRun) {
      workingModelData[entity.key] = phase2Rows;
    }

    totalMembers += entityTotal;
    totalSucceeded += entitySucceeded;
    totalWarned += entityWarned;
    totalFailed += entityFailed;
    totalAutoCleaned += entityAutoCleaned;
    totalAutoFillSuggestions += entityAutoFillSuggestions;

    entitySummaries.push({
      entityKey: entity.key,
      entityName: entity.cnName.split(' (')[0],
      orderIndex: orderIndex + 1,
      totalMembers: entityTotal,
      succeededCount: entitySucceeded,
      warnedCount: entityWarned,
      failedCount: entityFailed,
      autoCleanedCount: entityAutoCleaned,
      autoFillSuggestionCount: entityAutoFillSuggestions,
      activeRuleCount: entityRules.length,
    });
  }

  // 回填每条规则影响成员去重计数
  const ruleSummaries = Array.from(ruleSummaryMap.entries())
    .map(([key, stat]) => ({
      ...stat,
      affectedMemberCount: ruleAffectedMembers.get(key)?.size || 0,
    }))
    .sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'BLOCK' ? -1 : 1;
      return b.hitCount - a.hitCount;
    });

  // 失败记录排在前面
  hitMembers.sort((a, b) => {
    if (a.validationStatus !== b.validationStatus) {
      return a.validationStatus === '校验失败' ? -1 : 1;
    }
    return b.blockCount - a.blockCount || b.warnCount - a.warnCount;
  });

  const targetEntObj = targetEntities.length === 1 ? targetEntities[0] : undefined;
  const report: ValidationRunReport = {
    id: `val-${Date.now()}`,
    modelKey,
    modelName: modelMeta.cnName,
    versionId: version.id,
    versionName: version.name,
    versionStatus: version.status,
    scope,
    targetEntityKey: targetEntObj?.key,
    targetEntityName: targetEntObj?.cnName.split(' (')[0],
    targetMemberCount: scope === 'MEMBERS' ? targetMemberMuids?.length || 0 : undefined,
    triggerSource,
    executedAt: nowTs,
    durationMs: Math.max(1, Math.round(performance.now() - startTs)),
    includeL1,
    applyAutoFill: effectiveApplyAutoFill,
    readOnlyDryRun,
    totalMembers,
    succeededCount: totalSucceeded,
    warnedCount: totalWarned,
    failedCount: totalFailed,
    autoCleanedCount: totalAutoCleaned,
    autoFillSuggestionCount: totalAutoFillSuggestions,
    entitySummaries,
    ruleSummaries,
    hitMembers,
  };

  return {
    report,
    updatedDataMap: readOnlyDryRun ? dataMap : workingDataMap,
    ruleViolationUpdates: readOnlyDryRun ? {} : ruleViolationUpdates,
    newTransactions: readOnlyDryRun ? [] : newTransactions,
  };
}

