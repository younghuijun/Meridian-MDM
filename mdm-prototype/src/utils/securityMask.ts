import type { AttributeDef, MaskRuleType, RoleItem, SecurityLevel } from '../types';

export const SECURITY_LEVEL_META: Record<
  SecurityLevel,
  { label: string; shortLabel: string; color: string; description: string; autoEncrypt: boolean }
> = {
  PUBLIC: {
    label: 'L1 公开 (PUBLIC)',
    shortLabel: 'L1 公开',
    color: 'default',
    description: '全员明文可见，下游订阅默认明文输出',
    autoEncrypt: false,
  },
  INTERNAL: {
    label: 'L2 内部 (INTERNAL)',
    shortLabel: 'L2 内部',
    color: 'blue',
    description: '内部角色默认明文，外部跨系统订阅可按需配置脱敏',
    autoEncrypt: false,
  },
  SENSITIVE: {
    label: 'L3 敏感 (SENSITIVE)',
    shortLabel: 'L3 敏感',
    color: 'orange',
    description: '明文落库（支持模糊/区间检索），对未豁免角色自动执行 RBAC 动态脱敏',
    autoEncrypt: false,
  },
  CONFIDENTIAL: {
    label: 'L4 机密 (CONFIDENTIAL)',
    shortLabel: 'L4 机密',
    color: 'magenta',
    description: '启用 AES-256-GCM 密文落库 + HMAC-SHA256 盲索引查重，且强制角色动态脱敏',
    autoEncrypt: true,
  },
};

export const MASK_RULE_OPTIONS: {
  value: MaskRuleType;
  label: string;
  sampleInput: string;
  sampleOutput: string;
}[] = [
  { value: 'none', label: '不脱敏 (none)', sampleInput: '原始值', sampleOutput: '原始值' },
  { value: 'amount', label: '金额/核心数值掩码 (amount)', sampleInput: '2171.29', sampleOutput: '****.**' },
  { value: 'phone', label: '手机号前3后4 (phone)', sampleInput: '13812345678', sampleOutput: '138****5678' },
  { value: 'idcard', label: '证件号前4后4 (idcard)', sampleInput: '110105199003071234', sampleOutput: '1101**********1234' },
  { value: 'bankcard', label: '银行账号前4后4 (bankcard)', sampleInput: '6222021001128890819', sampleOutput: '6222 **** **** 0819' },
  { value: 'email', label: '电子邮箱首字母掩码 (email)', sampleInput: 'zhangmy@huachen.cn', sampleOutput: 'z***@huachen.cn' },
  { value: 'cn_name', label: '中文姓名保留姓氏 (cn_name)', sampleInput: '张明远', sampleOutput: '张**' },
  { value: 'address', label: '通信地址保留省市 (address)', sampleInput: '上海市浦东新区世纪大道100号', sampleOutput: '上海市浦东新****' },
];

export function maskValueByRule(val: any, rule?: MaskRuleType): string {
  if (val === null || val === undefined || val === '') return '';
  const s = String(val).trim();
  if (!s) return '';
  if (!rule || rule === 'none') return s;

  switch (rule) {
    case 'phone':
      return s.length >= 7 ? `${s.slice(0, 3)}****${s.slice(-4)}` : '***';
    case 'idcard':
      return s.length >= 8 ? `${s.slice(0, 4)}**********${s.slice(-4)}` : '********';
    case 'bankcard': {
      const clean = s.replace(/\s+/g, '');
      return clean.length >= 8 ? `${clean.slice(0, 4)} **** **** ${clean.slice(-4)}` : '**** ****';
    }
    case 'email': {
      const atIdx = s.indexOf('@');
      if (atIdx > 0) {
        return `${s[0]}***${s.slice(atIdx)}`;
      }
      return s.length > 2 ? `${s[0]}***` : '***';
    }
    case 'cn_name':
      if (s.length <= 1) return '*';
      if (s.length === 2) return `${s[0]}*`;
      return `${s[0]}${'*'.repeat(Math.min(s.length - 1, 3))}`;
    case 'address':
      return s.length > 6 ? `${s.slice(0, 6)}****` : `${s.slice(0, Math.max(1, Math.floor(s.length / 2)))}****`;
    case 'amount':
      return '****.**';
    default:
      return '***';
  }
}

export function resolveEffectiveMaskRule(attr?: AttributeDef): MaskRuleType {
  if (!attr) return 'amount';
  if (attr.maskRule && attr.maskRule !== 'none') return attr.maskRule;
  if (attr.dataType === 'Number') return 'amount';
  return 'idcard';
}

export function shouldMaskAttributeForRole(
  entityKey: string,
  attr: AttributeDef,
  role?: RoleItem | null
): boolean {
  if (!attr || attr.name === 'Code' || attr.name === 'Name') return false;
  if (!role) return false;
  // 超级管理员或拥有全明文豁免权限的角色默认看明文（除非在角色矩阵中显式勾选了该列脱敏）
  const explicitMasked = role.entityPerms?.[entityKey]?.maskedAttrs || [];
  if (explicitMasked.includes(attr.name)) return true;
  if (role.code === 'ROLE_SUPER_ADMIN' || role.buttonPerms?.includes('unmask_all')) {
    return false;
  }
  const level = attr.securityLevel || 'PUBLIC';
  return level === 'SENSITIVE' || level === 'CONFIDENTIAL';
}

export function canRoleRevealField(role?: RoleItem | null): boolean {
  if (!role) return false;
  return (
    role.code === 'ROLE_SUPER_ADMIN' ||
    role.buttonPerms?.includes('unmask_view') ||
    role.buttonPerms?.includes('unmask_all')
  );
}

export function simulateAesCipherPreview(plain: any): string {
  const str = String(plain ?? '');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `ENC:v1:gcm_${hex}:${btoa(encodeURIComponent(str)).slice(0, 16)}==`;
}
