import React, { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Input,
  message,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tree,
} from 'antd';
import type { DataNode } from 'antd/es/tree';
import {
  AuditOutlined,
  LockOutlined,
  ReloadOutlined,
  SafetyOutlined,
  SwapOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { INITIAL_ORGS } from '../data/mdmStore';
import type { AuditLogItem, ModelMeta, OrgNode, RoleItem, UserItem } from '../types';
import { systemApi } from '../api/systemApi';

interface SystemModuleProps {
  models?: Record<string, ModelMeta>;
  orgs?: OrgNode[];
  roles: RoleItem[];
  onUpdateRoles: (roles: RoleItem[]) => void;
  users: UserItem[];
  onUpdateUsers: (users: UserItem[]) => void;
  auditLogs?: AuditLogItem[];
  currentUser?: UserItem;
  currentRole?: RoleItem;
  onReloadSystem?: () => Promise<void>;
  onReloadAuditLogs?: (params?: { action?: string; keyword?: string }) => Promise<void>;
  onSwitchUser?: (userId: string) => void;
}

export const SystemModule: React.FC<SystemModuleProps> = ({
  models,
  orgs,
  roles,
  onUpdateRoles,
  users,
  onUpdateUsers,
  auditLogs = [],
  currentUser,
  onReloadSystem,
  onReloadAuditLogs,
  onSwitchUser,
}) => {
  const orgTreeSource = orgs && orgs.length > 0 ? orgs : INITIAL_ORGS;
  const [selectedOrgKey, setSelectedOrgKey] = useState<string>(orgTreeSource[0]?.key || '');
  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[0]?.id || '');
  const [savingRole, setSavingRole] = useState(false);
  const [auditActionFilter, setAuditActionFilter] = useState<string>('');
  const [auditKeyword, setAuditKeyword] = useState<string>('');
  const [auditLoading, setAuditLoading] = useState(false);

  const activeRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

  const allEntityAttrMap = useMemo(() => {
    const map: Record<string, string[]> = {};
    Object.values(models || {}).forEach((m) => {
      (m.entities || []).forEach((e) => {
        map[e.entityKey] = (e.attributes || [])
          .filter((a) => a.name !== 'Code' && a.name !== 'Name')
          .map((a) => a.name);
      });
    });
    return map;
  }, [models]);

  const mapOrgTree = (nodes: OrgNode[]): DataNode[] =>
    nodes.map((n) => ({
      key: n.key,
      title: (
        <Space size={6}>
          <span className="font-medium">{n.title}</span>
          <Tag className="m-0 text-[10px]">{n.orgType || n.type || '部门'}</Tag>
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

  const selectedOrg = findOrg(orgTreeSource, selectedOrgKey) || orgTreeSource[0];

  const handleSaveRole = async () => {
    if (!activeRole) return;
    setSavingRole(true);
    try {
      const saved = await systemApi.saveRole(activeRole);
      onUpdateRoles(roles.map((r) => (r.id === saved.id ? saved : r)));
      message.success(`角色「${saved.name}」权限配置已持久化到后端`);
    } catch (err: any) {
      message.error(`保存角色权限失败: ${err?.message}`);
    } finally {
      setSavingRole(false);
    }
  };

  const handleRefreshAuditLogs = async (action = auditActionFilter, keyword = auditKeyword) => {
    setAuditLoading(true);
    try {
      await onReloadAuditLogs?.({
        action: action || undefined,
        keyword: keyword.trim() || undefined,
      });
    } finally {
      setAuditLoading(false);
    }
  };

  const handleToggleUserStatus = async (u: UserItem) => {
    const nextStatus = u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
    try {
      const saved = await systemApi.saveUser({ ...u, status: nextStatus });
      onUpdateUsers(users.map((x) => (x.id === u.id ? { ...x, status: saved.status } : x)));
      message.success(`用户 ${u.displayName} 已${nextStatus === 'ACTIVE' ? '解锁启用' : '锁定'}`);
    } catch (err: any) {
      message.error(`更新用户状态失败: ${err?.message}`);
    }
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
                <Card
                  size="small"
                  title="多级组织架构树"
                  className="w-80 shrink-0"
                  extra={
                    <Button size="small" type="text" icon={<ReloadOutlined />} onClick={() => onReloadSystem?.()} />
                  }
                >
                  <Tree
                    showLine
                    defaultExpandAll
                    selectedKeys={selectedOrg ? [selectedOrg.key] : []}
                    treeData={mapOrgTree(orgTreeSource)}
                    onSelect={(keys) => {
                      if (keys.length > 0) {
                        setSelectedOrgKey(String(keys[0]));
                      }
                    }}
                  />
                </Card>
                {selectedOrg && (
                  <Card size="small" title={`组织详情 - ${selectedOrg.title}`} className="flex-1">
                    <Descriptions size="small" column={2} bordered>
                      <Descriptions.Item label="组织编码">{selectedOrg.code}</Descriptions.Item>
                      <Descriptions.Item label="组织层级类型">
                        <Tag color="blue">{selectedOrg.orgType || selectedOrg.type || '部门'}</Tag>
                      </Descriptions.Item>
                      <Descriptions.Item label="负责人">{selectedOrg.leader}</Descriptions.Item>
                      <Descriptions.Item label="人员编制">{selectedOrg.memberCount} 人</Descriptions.Item>
                    </Descriptions>
                  </Card>
                )}
              </div>
            ),
          },
          {
            key: 'roles',
            label: '角色与细粒度权限 (RBAC)',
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
                          r.id === activeRole?.id ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        <div className="font-semibold text-sm">{r.name}</div>
                        <div className="text-xs font-mono text-gray-500">{r.code}</div>
                      </div>
                    ))}
                  </div>
                </Card>

                {activeRole && (
                  <Card
                    size="small"
                    title={`权限矩阵配置 - ${activeRole.name}`}
                    className="flex-1"
                    extra={
                      <Button type="primary" size="small" loading={savingRole} onClick={handleSaveRole}>
                        保存权限配置
                      </Button>
                    }
                  >
                    <div className="flex flex-col gap-4">
                      <div>
                        <div className="text-xs font-semibold text-gray-600 mb-1.5">1. 功能菜单、按钮与敏感脱敏特权</div>
                        <Checkbox.Group
                          value={activeRole.buttonPerms}
                          options={[
                            { label: '新建成员', value: 'create' },
                            { label: '编辑成员', value: 'edit' },
                            { label: '软删除', value: 'delete' },
                            { label: '审批通过', value: 'approve' },
                            { label: '批量导出', value: 'export' },
                            { label: '版本封版', value: 'commit_version' },
                            { label: '单次揭秘查看 (unmask_view)', value: 'unmask_view' },
                            { label: '全明文豁免 (unmask_all)', value: 'unmask_all' },
                          ]}
                          onChange={(vals) =>
                            onUpdateRoles(
                              roles.map((r) => (r.id === activeRole.id ? { ...r, buttonPerms: vals as string[] } : r))
                            )
                          }
                        />
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-gray-600 mb-1.5">2. 模型对象与属性列脱敏权限</div>
                        <Table
                          size="small"
                          pagination={false}
                          rowKey="entity"
                          dataSource={Object.entries(activeRole.entityPerms || {}).map(([entity, cfg]) => ({
                            entity,
                            ...cfg,
                          }))}
                          columns={[
                            {
                              title: '实体对象',
                              dataIndex: 'entity',
                              width: 150,
                              render: (v) => <span className="font-mono font-medium">{v}</span>,
                            },
                            {
                              title: '访问级别',
                              dataIndex: 'access',
                              width: 155,
                              render: (v, rec) => (
                                <Select
                                  size="small"
                                  value={v}
                                  style={{ width: 135 }}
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
                                                [rec.entity]: { ...r.entityPerms[rec.entity], access: newAcc as any },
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
                              title: '显式脱敏属性列 (maskedAttrs)',
                              dataIndex: 'maskedAttrs',
                              render: (arr: string[] = [], rec) => {
                                const attrOpts = Array.from(new Set([...(allEntityAttrMap[rec.entity] || []), ...arr]));
                                return (
                                  <Select
                                    mode="tags"
                                    size="small"
                                    style={{ width: '100%' }}
                                    placeholder="留空则按属性安全分级自动判定"
                                    value={arr}
                                    options={attrOpts.map((a) => ({ label: a, value: a }))}
                                    onChange={(nextAttrs) => {
                                      onUpdateRoles(
                                        roles.map((r) =>
                                          r.id === activeRole.id
                                            ? {
                                                ...r,
                                                entityPerms: {
                                                  ...r.entityPerms,
                                                  [rec.entity]: {
                                                    ...r.entityPerms[rec.entity],
                                                    maskedAttrs: nextAttrs,
                                                  },
                                                },
                                              }
                                            : r
                                        )
                                      );
                                    }}
                                  />
                                );
                              },
                            },
                          ]}
                        />
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-gray-600 mb-1.5">3. 成员行级权限 (Row-Level Security)</div>
                        <Input
                          value={activeRole.rowFilterRule}
                          className="font-mono text-xs"
                          onChange={(e) =>
                            onUpdateRoles(
                              roles.map((r) => (r.id === activeRole.id ? { ...r, rowFilterRule: e.target.value } : r))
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
                  { title: '账号', dataIndex: 'username', width: 110, render: (v) => <span className="font-mono">{v}</span> },
                  {
                    title: '姓名',
                    dataIndex: 'displayName',
                    width: 120,
                    render: (v, u) => (
                      <Space size={4}>
                        <span>{v}</span>
                        {currentUser?.id === u.id && (
                          <Tag color="cyan" className="m-0 text-[10px]">
                            当前
                          </Tag>
                        )}
                      </Space>
                    ),
                  },
                  { title: '邮箱', dataIndex: 'email', width: 190 },
                  { title: '所属组织', dataIndex: 'orgName', width: 170 },
                  {
                    title: '分配角色',
                    dataIndex: 'roleIds',
                    render: (ids: string[] = []) =>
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
                    width: 85,
                    render: (s) => (
                      <Tag color={s === 'ACTIVE' ? 'success' : 'error'}>{s === 'ACTIVE' ? '正常' : '已锁定'}</Tag>
                    ),
                  },
                  { title: '最近登录', dataIndex: 'lastLogin', width: 150 },
                  {
                    title: '操作',
                    key: 'act',
                    width: 185,
                    render: (_, u) => (
                      <Space size={4}>
                        {u.status === 'ACTIVE' && onSwitchUser && (
                          <Button
                            size="small"
                            type={currentUser?.id === u.id ? 'default' : 'primary'}
                            ghost={currentUser?.id !== u.id}
                            icon={<SwapOutlined />}
                            disabled={currentUser?.id === u.id}
                            onClick={() => onSwitchUser(u.id)}
                          >
                            切换视角
                          </Button>
                        )}
                        <Button size="small" icon={<LockOutlined />} onClick={() => handleToggleUserStatus(u)}>
                          {u.status === 'ACTIVE' ? '锁定' : '解锁'}
                        </Button>
                      </Space>
                    ),
                  },
                ]}
              />
            ),
          },
          {
            key: 'audit',
            label: `安全与脱敏审计日志 (${auditLogs.length})`,
            icon: <AuditOutlined />,
            children: (
              <div className="flex flex-col gap-3">
                <Alert
                  type="info"
                  showIcon
                  message="安全审计追踪：所有单次明文揭秘 (UNMASK_VIEW)、订阅 API Key 签发/吊销、角色权限变更与登录事件均实时落库 sys_audit_log。"
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <Select
                    size="small"
                    style={{ width: 200 }}
                    value={auditActionFilter}
                    onChange={(val) => {
                      setAuditActionFilter(val);
                      handleRefreshAuditLogs(val, auditKeyword);
                    }}
                    options={[
                      { label: '全部事件类型', value: '' },
                      { label: '单次明文揭秘 (UNMASK_VIEW)', value: 'UNMASK_VIEW' },
                      { label: '用户登录 (LOGIN)', value: 'LOGIN' },
                      { label: 'API Key 签发 (API_KEY_CREATE)', value: 'API_KEY_CREATE' },
                      { label: 'API Key 吊销 (API_KEY_REVOKE)', value: 'API_KEY_REVOKE' },
                    ]}
                  />
                  <Input.Search
                    size="small"
                    style={{ width: 260 }}
                    placeholder="按操作人 / 资源 / 详情搜索..."
                    value={auditKeyword}
                    onChange={(e) => setAuditKeyword(e.target.value)}
                    onSearch={(val) => handleRefreshAuditLogs(auditActionFilter, val)}
                    allowClear
                  />
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    loading={auditLoading}
                    onClick={() => handleRefreshAuditLogs()}
                  >
                    刷新日志
                  </Button>
                </div>
                <Table<AuditLogItem>
                  size="small"
                  rowKey={(r) => String(r.id)}
                  loading={auditLoading}
                  dataSource={auditLogs}
                  pagination={{ pageSize: 15 }}
                  columns={[
                    { title: '时间', dataIndex: 'createdAt', width: 175, render: (v) => <span className="font-mono text-xs">{v}</span> },
                    { title: '操作人', dataIndex: 'username', width: 110, render: (v) => <span className="font-mono font-medium">{v}</span> },
                    {
                      title: '事件类型',
                      dataIndex: 'action',
                      width: 150,
                      render: (v) => (
                        <Tag color={v === 'UNMASK_VIEW' ? 'purple' : v === 'LOGIN' ? 'blue' : 'geekblue'}>{v}</Tag>
                      ),
                    },
                    { title: '目标资源', dataIndex: 'resource', width: 220, render: (v) => <span className="font-mono text-xs">{v}</span> },
                    { title: '审计详情', dataIndex: 'detail' },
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
