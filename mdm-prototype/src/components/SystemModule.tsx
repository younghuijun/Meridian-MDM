import React, { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Input,
  message,
  Segmented,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Tree,
} from 'antd';
import type { DataNode } from 'antd/es/tree';
import {
  EyeOutlined,
  FileProtectOutlined,
  LockOutlined,
  SafetyOutlined,
  SearchOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { INITIAL_AUDIT_LOGS, INITIAL_ORGS, MODEL_META } from '../data/mdmStore';
import type { AuditLogItem, EntityMeta, ModelMeta, OrgNode, RoleItem, UserItem } from '../types';
import { SECURITY_LEVEL_META } from '../utils/securityMask';

interface SystemModuleProps {
  models?: Record<string, ModelMeta>;
  roles: RoleItem[];
  onUpdateRoles: (roles: RoleItem[]) => void;
  users: UserItem[];
  onUpdateUsers: (users: UserItem[]) => void;
  auditLogs?: AuditLogItem[];
  onAddAuditLog?: (log: AuditLogItem) => void;
  currentUser?: UserItem;
}

export const SystemModule: React.FC<SystemModuleProps> = ({
  models = MODEL_META,
  roles,
  onUpdateRoles,
  users,
  onUpdateUsers,
  auditLogs = INITIAL_AUDIT_LOGS,
  onAddAuditLog,
  currentUser,
}) => {
  const [selectedOrg, setSelectedOrg] = useState<OrgNode>(INITIAL_ORGS[0]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[0]?.id || '');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('ALL');
  const [auditKeyword, setAuditKeyword] = useState<string>('');

  const activeRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

  // 汇总所有模型的主实体与核心业务实体，供角色权限矩阵配置
  const allEntities = useMemo(() => {
    const list: { modelKey: string; modelName: string; entity: EntityMeta }[] = [];
    Object.values(models).forEach((m) => {
      (m.entities || []).forEach((e) => {
        if (e.entityType === 'Main' || activeRole?.entityPerms?.[e.key]) {
          list.push({ modelKey: m.key, modelName: m.cnName, entity: e });
        }
      });
    });
    return list;
  }, [models, activeRole]);

  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      if (auditActionFilter !== 'ALL' && log.action !== auditActionFilter) return false;
      if (auditKeyword.trim()) {
        const kw = auditKeyword.trim().toLowerCase();
        return (
          log.username.toLowerCase().includes(kw) ||
          (log.displayName || '').toLowerCase().includes(kw) ||
          log.resource.toLowerCase().includes(kw) ||
          log.detail.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [auditLogs, auditActionFilter, auditKeyword]);

  const unmaskLogCount = useMemo(
    () => auditLogs.filter((l) => l.action === 'UNMASK_VIEW').length,
    [auditLogs]
  );

  const mapOrgTree = (nodes: OrgNode[]): DataNode[] =>
    nodes.map((n) => ({
      key: n.key,
      title: (
        <Space size={6}>
          <span className="font-medium">{n.title}</span>
          <Tag className="m-0 text-[10px]">{n.type}</Tag>
        </Space>
      ),
      children: n.children ? mapOrgTree(n.children) : undefined,
    }));

  const findOrg = (nodes: OrgNode[], key: string): OrgNode | null => {
    for (const n of nodes) {
      if (n.key === key) return n;
      if (n.children) {
        const found = findOrg(n.children, key);
        if (found) return found;
      }
    }
    return null;
  };

  const handleSaveRolePerms = () => {
    if (!activeRole) return;
    onAddAuditLog?.({
      id: `aud-${Date.now()}`,
      username: currentUser?.username || 'zhangmy',
      displayName: currentUser?.displayName || '张明远',
      roleName: activeRole.name,
      action: 'ROLE_PERM_UPDATE',
      resource: `SysRole:${activeRole.code}`,
      detail: `保存角色 [${activeRole.name}] 权限矩阵，操作权限=[${activeRole.buttonPerms.join(', ')}]`,
      createdAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
    });
    message.success(`角色「${activeRole.name}」细粒度权限与动态脱敏策略已保存生效`);
  };

  return (
    <div className="mdm-card p-3 h-full overflow-y-auto">
      <Tabs
        items={[
          {
            key: 'org',
            label: '组织机构管理',
            icon: <TeamOutlined />,
            children: (
              <div className="flex gap-4">
                <Card size="small" title="多级组织架构树" className="w-80 shrink-0">
                  <Tree
                    showLine
                    defaultExpandAll
                    selectedKeys={[selectedOrg.key]}
                    treeData={mapOrgTree(INITIAL_ORGS)}
                    onSelect={(keys) => {
                      if (keys.length > 0) {
                        const found = findOrg(INITIAL_ORGS, String(keys[0]));
                        if (found) setSelectedOrg(found);
                      }
                    }}
                  />
                </Card>
                <Card size="small" title={`组织详情 - ${selectedOrg.title}`} className="flex-1">
                  <Descriptions size="small" column={2} bordered>
                    <Descriptions.Item label="组织编码">{selectedOrg.code}</Descriptions.Item>
                    <Descriptions.Item label="组织层级类型">
                      <Tag color="blue">{selectedOrg.type}</Tag>
                    </Descriptions.Item>
                    <Descriptions.Item label="负责人">{selectedOrg.leader}</Descriptions.Item>
                    <Descriptions.Item label="人员编制">{selectedOrg.memberCount} 人</Descriptions.Item>
                  </Descriptions>
                </Card>
              </div>
            ),
          },
          {
            key: 'roles',
            label: '角色与细粒度脱敏权限 (RBAC)',
            icon: <SafetyOutlined />,
            children: (
              <div className="flex gap-4">
                <Card size="small" title="系统角色列表" className="w-72 shrink-0">
                  <div className="flex flex-col gap-2">
                    {roles.map((r) => (
                      <div
                        key={r.id}
                        onClick={() => setSelectedRoleId(r.id)}
                        className={`p-2.5 rounded border cursor-pointer transition-colors ${
                          r.id === activeRole.id
                            ? 'border-blue-500 bg-blue-50'
                            : 'border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        <div className="font-semibold text-sm flex items-center justify-between">
                          <span>{r.name}</span>
                          {r.buttonPerms.includes('unmask_view') && (
                            <Tooltip title="具备受审计的单次明文揭秘权限">
                              <Tag color="purple" className="m-0 text-[10px]">
                                可揭秘
                              </Tag>
                            </Tooltip>
                          )}
                        </div>
                        <div className="text-xs font-mono text-gray-500">{r.code}</div>
                        <div className="text-[11px] text-gray-400 mt-1 line-clamp-2">
                          {r.description}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>

                {activeRole && (
                  <Card
                    size="small"
                    title={`权限与动态脱敏矩阵 - ${activeRole.name}`}
                    className="flex-1"
                    extra={
                      <Button type="primary" size="small" onClick={handleSaveRolePerms}>
                        保存权限配置
                      </Button>
                    }
                  >
                    <div className="flex flex-col gap-4">
                      <Alert
                        type="info"
                        showIcon
                        message="元数据敏感分级 + RBAC 角色动态脱敏双轨机制"
                        description="模型中标记为 L3 敏感 / L4 机密的属性默认对非豁免角色自动脱敏；您也可以在下方为任意角色额外指定强制脱敏列。勾选「单次揭秘查看 (unmask_view)」后，该角色可在主数据浏览器点击小眼睛单次解密查看明文，每次操作均强制写入安全审计日志。"
                      />

                      <div>
                        <div className="text-xs font-semibold text-gray-600 mb-1.5">
                          1. 功能菜单、按钮操作与敏感揭秘特权
                        </div>
                        <Checkbox.Group
                          value={activeRole.buttonPerms}
                          options={[
                            { label: '新建成员 (create)', value: 'create' },
                            { label: '编辑成员 (edit)', value: 'edit' },
                            { label: '软删除 (delete)', value: 'delete' },
                            { label: '审批通过 (approve)', value: 'approve' },
                            { label: '批量导出 (export)', value: 'export' },
                            { label: '版本封版 (commit_version)', value: 'commit_version' },
                            { label: '单次揭秘查看明文 (unmask_view)', value: 'unmask_view' },
                            { label: '敏感分级全明文豁免 (unmask_all)', value: 'unmask_all' },
                          ]}
                          onChange={(vals) =>
                            onUpdateRoles(
                              roles.map((r) =>
                                r.id === activeRole.id ? { ...r, buttonPerms: vals as string[] } : r
                              )
                            )
                          }
                        />
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-gray-600 mb-1.5">
                          2. 模型实体访问级别与属性列动态脱敏配置
                        </div>
                        <Table
                          size="small"
                          pagination={false}
                          rowKey="entityKey"
                          dataSource={allEntities.map(({ modelName, entity }) => {
                            const perm = activeRole.entityPerms[entity.key] || {
                              access: 'READ_ONLY' as const,
                              maskedAttrs: [],
                            };
                            return {
                              entityKey: entity.key,
                              entityCnName: entity.cnName,
                              modelName,
                              attributes: entity.attributes || [],
                              access: perm.access,
                              maskedAttrs: perm.maskedAttrs || [],
                            };
                          })}
                          columns={[
                            {
                              title: '实体对象',
                              dataIndex: 'entityKey',
                              width: 190,
                              render: (v, rec) => (
                                <div>
                                  <div className="font-mono font-medium text-xs">{v}</div>
                                  <div className="text-[11px] text-gray-400">{rec.entityCnName}</div>
                                </div>
                              ),
                            },
                            {
                              title: '访问级别',
                              dataIndex: 'access',
                              width: 155,
                              render: (v, rec) => (
                                <Select
                                  size="small"
                                  value={v}
                                  style={{ width: 140 }}
                                  options={[
                                    { label: '读写 (READ_WRITE)', value: 'READ_WRITE' },
                                    { label: '只读 (READ_ONLY)', value: 'READ_ONLY' },
                                    { label: '隐藏 (HIDDEN)', value: 'HIDDEN' },
                                  ]}
                                  onChange={(newAcc) => {
                                    onUpdateRoles(
                                      roles.map((r) =>
                                        r.id === activeRole.id
                                          ? {
                                              ...r,
                                              entityPerms: {
                                                ...r.entityPerms,
                                                [rec.entityKey]: {
                                                  access: newAcc as any,
                                                  maskedAttrs:
                                                    r.entityPerms[rec.entityKey]?.maskedAttrs || [],
                                                },
                                              },
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                />
                              ),
                            },
                            {
                              title: '角色强制脱敏列 (maskedAttrs)',
                              dataIndex: 'maskedAttrs',
                              render: (arr: string[], rec) => {
                                const inheritedAttrs = rec.attributes.filter(
                                  (a) =>
                                    a.securityLevel === 'SENSITIVE' ||
                                    a.securityLevel === 'CONFIDENTIAL'
                                );
                                const hasUnmaskAll =
                                  activeRole.code === 'ROLE_SUPER_ADMIN' ||
                                  activeRole.buttonPerms.includes('unmask_all');
                                return (
                                  <div className="flex flex-col gap-1">
                                    <Select
                                      size="small"
                                      mode="multiple"
                                      allowClear
                                      placeholder="选择对该角色强制掩码的属性列（留空则仅按属性敏感分级生效）"
                                      value={arr}
                                      className="w-full"
                                      options={rec.attributes
                                        .filter((a) => a.name !== 'Code' && a.name !== 'Name')
                                        .map((a) => {
                                          const lvl = a.securityLevel || 'PUBLIC';
                                          return {
                                            value: a.name,
                                            label: `${a.label} (${a.name}) [${SECURITY_LEVEL_META[lvl].shortLabel}${a.encrypted ? '·AES' : ''}]`,
                                          };
                                        })}
                                      onChange={(nextMasked) => {
                                        onUpdateRoles(
                                          roles.map((r) =>
                                            r.id === activeRole.id
                                              ? {
                                                  ...r,
                                                  entityPerms: {
                                                    ...r.entityPerms,
                                                    [rec.entityKey]: {
                                                      access:
                                                        r.entityPerms[rec.entityKey]?.access ||
                                                        'READ_ONLY',
                                                      maskedAttrs: nextMasked,
                                                    },
                                                  },
                                                }
                                              : r
                                          )
                                        );
                                      }}
                                    />
                                    {!hasUnmaskAll && inheritedAttrs.length > 0 && (
                                      <div className="text-[11px] text-gray-500">
                                        元数据自动继承脱敏：
                                        {inheritedAttrs.map((a) => (
                                          <Tag
                                            key={a.name}
                                            color={a.encrypted ? 'purple' : 'orange'}
                                            className="ml-1 mr-0 text-[10px]"
                                          >
                                            {a.name}
                                            {a.encrypted ? ' (AES密文)' : ''}
                                          </Tag>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              },
                            },
                          ]}
                        />
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-gray-600 mb-1.5">
                          3. 成员行级权限 (Row-Level Security)
                        </div>
                        <Input
                          value={activeRole.rowFilterRule}
                          className="font-mono text-xs"
                          onChange={(e) =>
                            onUpdateRoles(
                              roles.map((r) =>
                                r.id === activeRole.id
                                  ? { ...r, rowFilterRule: e.target.value }
                                  : r
                              )
                            )
                          }
                        />
                      </div>
                    </div>
                  </Card>
                )}
              </div>
            ),
          },
          {
            key: 'users',
            label: `用户管理 (${users.length})`,
            icon: <UserOutlined />,
            children: (
              <Table<UserItem>
                size="small"
                rowKey="id"
                dataSource={users}
                columns={[
                  {
                    title: '账号',
                    dataIndex: 'username',
                    width: 120,
                    render: (v) => <span className="font-mono">{v}</span>,
                  },
                  { title: '姓名', dataIndex: 'displayName', width: 110 },
                  { title: '邮箱', dataIndex: 'email', width: 190 },
                  { title: '所属组织', dataIndex: 'orgName', width: 190 },
                  {
                    title: '分配角色',
                    dataIndex: 'roleIds',
                    render: (ids: string[]) =>
                      ids.map((id) => {
                        const role = roles.find((r) => r.id === id);
                        return (
                          <Tag key={id} color="blue">
                            {role?.name || id}
                          </Tag>
                        );
                      }),
                  },
                  {
                    title: '状态',
                    dataIndex: 'status',
                    width: 90,
                    render: (s) => (
                      <Tag color={s === 'ACTIVE' ? 'success' : 'error'}>
                        {s === 'ACTIVE' ? '正常' : '已锁定'}
                      </Tag>
                    ),
                  },
                  { title: '最近登录', dataIndex: 'lastLogin', width: 150 },
                  {
                    title: '操作',
                    key: 'act',
                    width: 110,
                    render: (_, u) => (
                      <Button
                        size="small"
                        icon={<LockOutlined />}
                        onClick={() => {
                          const next = u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
                          onUpdateUsers(
                            users.map((x) => (x.id === u.id ? { ...x, status: next } : x))
                          );
                          message.success(
                            `用户 ${u.displayName} 已${next === 'ACTIVE' ? '解锁启用' : '锁定'}`
                          );
                        }}
                      >
                        {u.status === 'ACTIVE' ? '锁定' : '解锁'}
                      </Button>
                    ),
                  },
                ]}
              />
            ),
          },
          {
            key: 'audit',
            label: (
              <Space size={4}>
                <span>安全与脱敏审计日志</span>
                <Badge count={unmaskLogCount} size="small" color="purple" />
              </Space>
            ),
            icon: <FileProtectOutlined />,
            children: (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded border border-slate-200">
                  <Space size={8}>
                    <span className="text-xs font-semibold text-gray-600">事件分类:</span>
                    <Segmented
                      size="small"
                      value={auditActionFilter}
                      onChange={(v) => setAuditActionFilter(String(v))}
                      options={[
                        { label: `全部 (${auditLogs.length})`, value: 'ALL' },
                        { label: `单次明文揭秘 (${unmaskLogCount})`, value: 'UNMASK_VIEW' },
                        { label: '脱敏导出', value: 'EXPORT_MASKED' },
                        { label: '权限矩阵变更', value: 'ROLE_PERM_UPDATE' },
                        { label: '登录认证', value: 'LOGIN' },
                      ]}
                    />
                  </Space>
                  <Input
                    size="small"
                    allowClear
                    prefix={<SearchOutlined className="text-gray-400" />}
                    placeholder="检索账号、成员编码或敏感字段名..."
                    value={auditKeyword}
                    onChange={(e) => setAuditKeyword(e.target.value)}
                    style={{ width: 260 }}
                  />
                </div>

                <Table<AuditLogItem>
                  size="small"
                  rowKey="id"
                  dataSource={filteredAuditLogs}
                  pagination={{ pageSize: 10, size: 'small' }}
                  columns={[
                    {
                      title: '审计时间',
                      dataIndex: 'createdAt',
                      width: 165,
                      render: (v) => <span className="font-mono text-xs text-gray-600">{v}</span>,
                    },
                    {
                      title: '操作人 / 当时角色',
                      key: 'actor',
                      width: 210,
                      render: (_, r) => (
                        <div>
                          <span className="font-medium text-xs">
                            {r.displayName || r.username}
                          </span>
                          <span className="text-xs font-mono text-gray-400 ml-1">
                            ({r.username})
                          </span>
                          {r.roleName && (
                            <div>
                              <Tag className="m-0 mt-0.5 text-[10px]" color="blue">
                                {r.roleName}
                              </Tag>
                            </div>
                          )}
                        </div>
                      ),
                    },
                    {
                      title: '安全动作',
                      dataIndex: 'action',
                      width: 145,
                      render: (act: string) => {
                        if (act === 'UNMASK_VIEW') {
                          return (
                            <Tag color="purple" icon={<EyeOutlined />}>
                              UNMASK_VIEW
                            </Tag>
                          );
                        }
                        if (act === 'EXPORT_MASKED') {
                          return <Tag color="orange">EXPORT_MASKED</Tag>;
                        }
                        if (act === 'ROLE_PERM_UPDATE') {
                          return <Tag color="geekblue">ROLE_PERM_UPDATE</Tag>;
                        }
                        return <Tag>{act}</Tag>;
                      },
                    },
                    {
                      title: '目标资源 (Model:Entity:Code)',
                      dataIndex: 'resource',
                      width: 220,
                      render: (v) => (
                        <span className="font-mono text-xs text-blue-700">{v}</span>
                      ),
                    },
                    {
                      title: '审计详情',
                      dataIndex: 'detail',
                      render: (v) => <span className="text-xs text-gray-700">{v}</span>,
                    },
                  ]}
                />
              </div>
            ),
          },
        ]}
      />
    </div>
  );
};
