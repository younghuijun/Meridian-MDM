import React, { useState } from 'react';
import {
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
import { LockOutlined, SafetyOutlined, TeamOutlined, UserOutlined } from '@ant-design/icons';
import { INITIAL_ORGS } from '../data/mdmStore';
import type { OrgNode, RoleItem, UserItem } from '../types';

interface SystemModuleProps {
  roles: RoleItem[];
  onUpdateRoles: (roles: RoleItem[]) => void;
  users: UserItem[];
  onUpdateUsers: (users: UserItem[]) => void;
}

export const SystemModule: React.FC<SystemModuleProps> = ({
  roles,
  onUpdateRoles,
  users,
  onUpdateUsers,
}) => {
  const [selectedOrg, setSelectedOrg] = useState<OrgNode>(INITIAL_ORGS[0]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[0]?.id || '');
  const activeRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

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
                    <Descriptions.Item label="组织层级类型"><Tag color="blue">{selectedOrg.type}</Tag></Descriptions.Item>
                    <Descriptions.Item label="负责人">{selectedOrg.leader}</Descriptions.Item>
                    <Descriptions.Item label="人员编制">{selectedOrg.memberCount} 人</Descriptions.Item>
                  </Descriptions>
                </Card>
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
                          r.id === activeRole.id ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'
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
                      <Button type="primary" size="small" onClick={() => message.success('角色细粒度权限已保存生效')}>
                        保存权限配置
                      </Button>
                    }
                  >
                    <div className="flex flex-col gap-4">
                      <div>
                        <div className="text-xs font-semibold text-gray-600 mb-1.5">1. 功能菜单与按钮操作权限</div>
                        <Checkbox.Group
                          value={activeRole.buttonPerms}
                          options={[
                            { label: '新建成员', value: 'create' },
                            { label: '编辑成员', value: 'edit' },
                            { label: '软删除', value: 'delete' },
                            { label: '审批通过', value: 'approve' },
                            { label: '批量导出', value: 'export' },
                            { label: '版本封版', value: 'commit_version' },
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
                          dataSource={Object.entries(activeRole.entityPerms).map(([entity, cfg]) => ({ entity, ...cfg }))}
                          columns={[
                            { title: '实体对象', dataIndex: 'entity', width: 160, render: (v) => <span className="font-mono font-medium">{v}</span> },
                            {
                              title: '访问级别',
                              dataIndex: 'access',
                              width: 160,
                              render: (v, rec) => (
                                <Select
                                  size="small"
                                  value={v}
                                  style={{ width: 130 }}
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
                              title: '脱敏掩码属性列',
                              dataIndex: 'maskedAttrs',
                              render: (arr: string[]) =>
                                arr.length > 0 ? arr.map((a) => <Tag key={a} color="magenta">{a}</Tag>) : <Tag color="green">全字段明文</Tag>,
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
                  { title: '账号', dataIndex: 'username', width: 120, render: (v) => <span className="font-mono">{v}</span> },
                  { title: '姓名', dataIndex: 'displayName', width: 110 },
                  { title: '邮箱', dataIndex: 'email', width: 190 },
                  { title: '所属组织', dataIndex: 'orgName', width: 190 },
                  {
                    title: '分配角色',
                    dataIndex: 'roleIds',
                    render: (ids: string[]) =>
                      ids.map((id) => {
                        const role = roles.find((r) => r.id === id);
                        return <Tag key={id} color="blue">{role?.name || id}</Tag>;
                      }),
                  },
                  {
                    title: '状态',
                    dataIndex: 'status',
                    width: 90,
                    render: (s) => <Tag color={s === 'ACTIVE' ? 'success' : 'error'}>{s === 'ACTIVE' ? '正常' : '已锁定'}</Tag>,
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
                          onUpdateUsers(users.map((x) => (x.id === u.id ? { ...x, status: next } : x)));
                          message.success(`用户 ${u.displayName} 已${next === 'ACTIVE' ? '解锁启用' : '锁定'}`);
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
        ]}
      />
    </div>
  );
};
