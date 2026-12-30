import type { AuditLogItem, MdmSecurityContextDto, OrgNode, RoleItem, UserItem } from '../types';
import { apiRequest, buildQueryString } from './client';

function safeJsonParse<T>(val: any, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== 'string') return val as T;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

function normalizeOrgNode(node: any): OrgNode {
  return {
    key: node.key,
    parentKey: node.parentKey,
    title: node.title,
    code: node.code,
    type: node.orgType || node.type || '部门',
    orgType: node.orgType || node.type || '部门',
    leader: node.leader || '-',
    memberCount: Number(node.memberCount ?? 0),
    sortOrder: node.sortOrder,
    children: Array.isArray(node.children) ? node.children.map(normalizeOrgNode) : [],
  };
}

function normalizeRole(r: any): RoleItem {
  return {
    id: r.id,
    name: r.name,
    code: r.code,
    description: r.description || '',
    menuPerms: safeJsonParse<string[]>(r.menuPerms, []),
    buttonPerms: safeJsonParse<string[]>(r.buttonPerms, []),
    entityPerms: safeJsonParse<Record<string, { access: 'READ_WRITE' | 'READ_ONLY' | 'HIDDEN'; maskedAttrs: string[] }>>(
      r.entityPerms,
      {}
    ),
    rowFilterRule: r.rowFilterRule || 'ALL',
  };
}

function normalizeUser(u: any, orgMap?: Map<string, string>): UserItem {
  const roleIds = safeJsonParse<string[]>(u.roleIds, []);
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName || u.username,
    email: u.email || '',
    orgKey: u.orgKey || '',
    orgName: u.orgName || orgMap?.get(u.orgKey) || u.orgKey || '-',
    roleIds,
    status: (u.status || 'ACTIVE') as UserItem['status'],
    lastLogin: u.lastLogin || '-',
  };
}

export const systemApi = {
  login(username: string, password: string): Promise<{ token: string; user: any; roles: any[] }> {
    return apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },
  getCurrentContext(): Promise<MdmSecurityContextDto> {
    return apiRequest('/api/v1/system/me');
  },
  async listOrgs(): Promise<OrgNode[]> {
    const raw = await apiRequest<any[]>('/api/v1/system/orgs');
    return (raw || []).map(normalizeOrgNode);
  },
  async saveOrg(org: Partial<OrgNode>): Promise<OrgNode> {
    const payload = {
      ...org,
      orgType: org.orgType || org.type || '部门',
    };
    const res = await apiRequest<any>('/api/v1/system/orgs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return normalizeOrgNode(res);
  },
  async listRoles(): Promise<RoleItem[]> {
    const raw = await apiRequest<any[]>('/api/v1/system/roles');
    return (raw || []).map(normalizeRole);
  },
  async saveRole(role: RoleItem): Promise<RoleItem> {
    const payload = {
      ...role,
      menuPerms: JSON.stringify(role.menuPerms || []),
      buttonPerms: JSON.stringify(role.buttonPerms || []),
      entityPerms: JSON.stringify(role.entityPerms || {}),
    };
    const res = await apiRequest<any>('/api/v1/system/roles', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return normalizeRole(res);
  },
  async listUsers(orgMap?: Map<string, string>): Promise<UserItem[]> {
    const raw = await apiRequest<any[]>('/api/v1/system/users');
    return (raw || []).map((u) => normalizeUser(u, orgMap));
  },
  async saveUser(user: Partial<UserItem>, password?: string): Promise<UserItem> {
    const payload = {
      ...user,
      roleIds: JSON.stringify(user.roleIds || []),
    };
    const res = await apiRequest<any>(`/api/v1/system/users${buildQueryString({ password })}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return normalizeUser(res);
  },
  listAuditLogs(params?: { action?: string; keyword?: string }): Promise<AuditLogItem[]> {
    return apiRequest(`/api/v1/system/audit-logs${buildQueryString(params)}`);
  },
};
