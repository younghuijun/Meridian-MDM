import React, { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Modal,
  Popconfirm,
  Segmented,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
  SendOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type {
  MdmVersion,
  MdsCollectionDef,
  ModelKey,
  ModelMeta,
  MqConnector,
  SubscriptionApiKey,
  SubscriptionView,
  VersionFlag,
} from '../../types';
import { integrationApi } from '../../api/integrationApi';
import { SubscriptionDesignerDrawer } from './SubscriptionDesignerDrawer';
import { SubscriptionPreviewDrawer } from './SubscriptionPreviewDrawer';
import { ApiKeyManagerModal } from './ApiKeyManagerModal';
import { MqConnectorModal } from './MqConnectorModal';

const { Text } = Typography;

interface SubscriptionDistributionPanelProps {
  models: Record<string, ModelMeta>;
  modelKey: ModelKey;
  versions: MdmVersion[];
  flags: VersionFlag[];
  collections: MdsCollectionDef[];
  subscriptions: SubscriptionView[];
  onUpdateSubscriptions: (subs: SubscriptionView[]) => void;
}

export const SubscriptionDistributionPanel: React.FC<SubscriptionDistributionPanelProps> = ({
  models,
  modelKey,
  versions,
  flags,
  collections,
  subscriptions,
  onUpdateSubscriptions,
}) => {
  const [subViewMode, setSubViewMode] = useState<'services' | 'apikeys' | 'mq'>('services');
  const [apiKeys, setApiKeys] = useState<SubscriptionApiKey[]>([]);
  const [mqConnectors, setMqConnectors] = useState<MqConnector[]>([]);
  const [loading, setLoading] = useState(false);

  const [designerOpen, setDesignerOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionView | null>(null);
  const [previewSub, setPreviewSub] = useState<SubscriptionView | null>(null);

  const [akModalOpen, setAkModalOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<SubscriptionApiKey | null>(null);

  const [mqModalOpen, setMqModalOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<MqConnector | null>(null);
  const [testingConnId, setTestingConnId] = useState<string | null>(null);

  const reloadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [subs, keys, conns] = await Promise.all([
        integrationApi.listSubscriptionViews(),
        integrationApi.listApiKeys(),
        integrationApi.listMqConnectors(),
      ]);
      onUpdateSubscriptions(subs || []);
      setApiKeys(keys || []);
      setMqConnectors(conns || []);
    } catch (e: any) {
      message.error(e.message || '加载订阅与分发配置失败');
    } finally {
      setLoading(false);
    }
  }, [onUpdateSubscriptions]);

  useEffect(() => {
    reloadAll();
  }, [reloadAll]);

  const showPlainKeyModal = (plainKey: string, title: string) => {
    Modal.success({
      title,
      width: 560,
      content: (
        <div className="space-y-2 mt-2">
          <Text type="danger" className="text-xs block">
            安全提示：以下完整 API Key 明文仅展示一次，关闭后将无法再次查看，请立即复制保存！
          </Text>
          <div className="p-2.5 rounded bg-slate-900 text-emerald-300 font-mono text-xs break-all flex items-center justify-between gap-2">
            <span>{plainKey}</span>
            <Button
              size="small"
              icon={<CopyOutlined />}
              onClick={() => {
                navigator.clipboard?.writeText(plainKey);
                message.success('已复制完整 API Key');
              }}
            >
              复制
            </Button>
          </div>
        </div>
      ),
    });
  };

  const handleSaveSub = async (
    payload: Partial<SubscriptionView> & { boundApiKeyIds?: string[] },
    editingId?: string
  ) => {
    if (editingId) {
      await integrationApi.updateSubscriptionView(editingId, payload);
      message.success('订阅服务已更新');
    } else {
      await integrationApi.saveSubscriptionView(payload);
      message.success('订阅服务创建成功');
    }
    await reloadAll();
  };

  const handleToggleSubStatus = async (sub: SubscriptionView, checked: boolean) => {
    const next = checked ? 'Active' : 'Disabled';
    await integrationApi.toggleSubscriptionStatus(sub.id, next);
    message.success(`订阅服务 [${sub.name}] 已${checked ? '启用' : '停用'}`);
    await reloadAll();
  };

  const handleDeleteSub = async (id: string) => {
    await integrationApi.deleteSubscriptionView(id);
    message.success('订阅服务已删除');
    await reloadAll();
  };

  const handleSaveApiKey = async (
    payload: {
      consumerName: string;
      consumerSystem?: string;
      boundSubscriptionIds: string[];
      rateLimitQps: number;
      description?: string;
    },
    editingId?: string
  ) => {
    if (editingId) {
      await integrationApi.updateApiKey(editingId, payload);
      message.success('API Key 授权已更新');
    } else {
      const res = await integrationApi.createApiKey(payload);
      showPlainKeyModal(res.plainKey, 'API Key 创建成功');
    }
    await reloadAll();
  };

  const handleResetApiKey = async (key: SubscriptionApiKey) => {
    const res = await integrationApi.resetApiKey(key.id);
    showPlainKeyModal(res.plainKey, `已重置密钥 · ${key.consumerName}`);
    await reloadAll();
  };

  const handleToggleApiKey = async (key: SubscriptionApiKey, checked: boolean) => {
    await integrationApi.toggleApiKeyStatus(key.id, checked ? 'ACTIVE' : 'REVOKED');
    message.success(`API Key 已${checked ? '启用' : '停用'}`);
    await reloadAll();
  };

  const handleDeleteApiKey = async (id: string) => {
    await integrationApi.revokeApiKey(id);
    message.success('API Key 已删除');
    await reloadAll();
  };

  const handleSaveMq = async (payload: Partial<MqConnector>, editingId?: string) => {
    if (editingId) {
      await integrationApi.updateMqConnector(editingId, payload);
      message.success('MQ 连接器已更新');
    } else {
      await integrationApi.createMqConnector(payload);
      message.success('Kafka 连接器创建成功');
    }
    await reloadAll();
  };

  const handleTestMq = async (conn: MqConnector) => {
    setTestingConnId(conn.id);
    try {
      const res = await integrationApi.testMqConnector(conn.id);
      message[res.ok ? 'success' : 'warning'](res.message);
      await reloadAll();
    } catch (e: any) {
      message.error(e.message || '测试连接失败');
    } finally {
      setTestingConnId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={subViewMode}
          onChange={(v) => setSubViewMode(v as any)}
          options={[
            { label: `订阅服务管理 (${subscriptions.length})`, value: 'services', icon: <ApiOutlined /> },
            { label: `API Key 授权管理 (${apiKeys.length})`, value: 'apikeys', icon: <KeyOutlined /> },
            { label: `MQ 连接器管理 (${mqConnectors.length})`, value: 'mq', icon: <SendOutlined /> },
          ]}
        />
        <Space>
          <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={reloadAll}>
            刷新
          </Button>
          {subViewMode === 'services' && (
            <Button
              type="primary"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingSub(null);
                setDesignerOpen(true);
              }}
            >
              创建主数据订阅服务
            </Button>
          )}
          {subViewMode === 'apikeys' && (
            <Button
              type="primary"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingKey(null);
                setAkModalOpen(true);
              }}
            >
              创建 API Key
            </Button>
          )}
          {subViewMode === 'mq' && (
            <Button
              type="primary"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingConn(null);
                setMqModalOpen(true);
              }}
            >
              新建 Kafka 连接器
            </Button>
          )}
        </Space>
      </div>

      {subViewMode === 'services' && (
        <Card size="small">
          <Table
            size="small"
            rowKey="id"
            loading={loading}
            dataSource={subscriptions}
            pagination={{ pageSize: 10 }}
            columns={[
              {
                title: '订阅服务名称 / 编码',
                render: (_, r) => (
                  <div>
                    <div className="font-medium text-slate-800">{r.name}</div>
                    <code className="text-[11px] text-slate-500">{r.viewCode}</code>
                  </div>
                ),
              },
              {
                title: '模型 / 版本基准',
                width: 170,
                render: (_, r) => (
                  <div className="text-xs">
                    <div className="font-medium">{r.modelKey}</div>
                    <Tag color="green" className="!m-0 !mt-0.5">
                      {r.versionBindMode === 'VERSION' ? `版本:${r.versionId}` : `标记:${r.versionFlag || 'Current'}`}
                    </Tag>
                  </div>
                ),
              },
              {
                title: '数据对象 / 格式',
                width: 190,
                render: (_, r) => (
                  <div className="space-y-0.5">
                    <div className="text-xs">
                      <Tag color="blue" className="!mr-1">{r.objectType || 'ENTITY'}</Tag>
                      <span className="text-slate-600">{r.entityKey || r.hierarchyId || r.collectionCode || '-'}</span>
                    </div>
                    <Tag className="!m-0 !text-[11px]">{r.format || 'LEAF_CURRENT'}</Tag>
                  </div>
                ),
              },
              {
                title: '分发协议',
                width: 210,
                render: (_, r) => (
                  <Space size={[4, 4]} wrap>
                    {(r.protocols?.length ? r.protocols : ['WEB_API']).map((p) => (
                      <Tag
                        key={p}
                        color={p === 'WEB_API' ? 'blue' : p === 'MQ' ? 'purple' : 'green'}
                        icon={p === 'WEB_API' ? <ApiOutlined /> : p === 'MQ' ? <SendOutlined /> : <DatabaseOutlined />}
                        className="!m-0"
                      >
                        {p}
                      </Tag>
                    ))}
                  </Space>
                ),
              },
              {
                title: '状态',
                width: 85,
                render: (_, r) => (
                  <Switch
                    size="small"
                    checked={r.status === 'Active'}
                    onChange={(chk) => handleToggleSubStatus(r, chk)}
                  />
                ),
              },
              {
                title: '操作',
                width: 190,
                render: (_, r) => (
                  <Space size={4}>
                    <Button
                      size="small"
                      type="link"
                      icon={<EyeOutlined />}
                      onClick={() => setPreviewSub(r)}
                    >
                      运维/审计
                    </Button>
                    <Button
                      size="small"
                      type="link"
                      icon={<EditOutlined />}
                      onClick={() => {
                        setEditingSub(r);
                        setDesignerOpen(true);
                      }}
                    >
                      编辑
                    </Button>
                    <Popconfirm title="确认删除该订阅服务？" onConfirm={() => handleDeleteSub(r.id)}>
                      <Button size="small" type="link" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />
        </Card>
      )}

      {subViewMode === 'apikeys' && (
        <Card size="small">
          <Table
            size="small"
            rowKey="id"
            loading={loading}
            dataSource={apiKeys}
            pagination={{ pageSize: 10 }}
            columns={[
              {
                title: '应用 / 下游系统',
                render: (_, r) => (
                  <div>
                    <div className="font-medium">{r.consumerName}</div>
                    {r.consumerSystem && <div className="text-xs text-slate-400">{r.consumerSystem}</div>}
                  </div>
                ),
              },
              {
                title: 'API Key',
                dataIndex: 'keyPrefix',
                width: 170,
                render: (v) => <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">{v}************</code>,
              },
              {
                title: '已授权订阅数',
                width: 120,
                render: (_, r) => (
                  <Tag color="blue">{(r.boundSubscriptionIds || r.allowedViews || []).length} 个服务</Tag>
                ),
              },
              { title: '限流 (QPS)', dataIndex: 'rateLimitQps', width: 100, render: (v) => v || 200 },
              {
                title: '状态',
                width: 85,
                render: (_, r) => (
                  <Switch
                    size="small"
                    checked={r.status === 'ACTIVE' || r.status === 'Active'}
                    onChange={(chk) => handleToggleApiKey(r, chk)}
                  />
                ),
              },
              {
                title: '操作',
                width: 190,
                render: (_, r) => (
                  <Space size={4}>
                    <Button
                      size="small"
                      type="link"
                      onClick={() => {
                        setEditingKey(r);
                        setAkModalOpen(true);
                      }}
                    >
                      授权配置
                    </Button>
                    <Popconfirm title="重置后旧密钥立即失效，确认？" onConfirm={() => handleResetApiKey(r)}>
                      <Button size="small" type="link">重置密钥</Button>
                    </Popconfirm>
                    <Popconfirm title="确认删除该 API Key？" onConfirm={() => handleDeleteApiKey(r.id)}>
                      <Button size="small" type="link" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />
        </Card>
      )}

      {subViewMode === 'mq' && (
        <Card size="small">
          <Table
            size="small"
            rowKey="id"
            loading={loading}
            dataSource={mqConnectors}
            pagination={false}
            columns={[
              {
                title: '连接器名称',
                render: (_, r) => (
                  <div>
                    <div className="font-medium">{r.name}</div>
                    {r.description && <div className="text-xs text-slate-400">{r.description}</div>}
                  </div>
                ),
              },
              { title: '中间件', dataIndex: 'brokerType', width: 100, render: (v) => <Tag color="blue">{v}</Tag> },
              { title: 'Endpoints', dataIndex: 'endpoints', ellipsis: true },
              {
                title: '认证 / 密钥',
                width: 170,
                render: (_, r) => (
                  <span className="text-xs">
                    {r.authType} {r.secretMasked ? `(${r.secretMasked})` : ''}
                  </span>
                ),
              },
              {
                title: '连通性',
                width: 110,
                render: (_, r) =>
                  r.lastTestStatus ? (
                    <Tooltip title={r.lastTestAt}>
                      <Badge
                        status={r.lastTestStatus === 'OK' ? 'success' : 'error'}
                        text={r.lastTestStatus === 'OK' ? '可达' : '不可达'}
                      />
                    </Tooltip>
                  ) : (
                    <Text type="secondary" className="text-xs">未测试</Text>
                  ),
              },
              {
                title: '操作',
                width: 210,
                render: (_, r) => (
                  <Space size={4}>
                    <Button
                      size="small"
                      type="link"
                      icon={<ThunderboltOutlined />}
                      loading={testingConnId === r.id}
                      onClick={() => handleTestMq(r)}
                    >
                      测试连接
                    </Button>
                    <Button
                      size="small"
                      type="link"
                      onClick={() => {
                        setEditingConn(r);
                        setMqModalOpen(true);
                      }}
                    >
                      编辑
                    </Button>
                    <Popconfirm
                      title="确认删除该连接器？"
                      onConfirm={async () => {
                        await integrationApi.deleteMqConnector(r.id);
                        message.success('连接器已删除');
                        await reloadAll();
                      }}
                    >
                      <Button size="small" type="link" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />
        </Card>
      )}

      <SubscriptionDesignerDrawer
        open={designerOpen}
        editingSub={editingSub}
        models={models}
        defaultModelKey={modelKey}
        versions={versions}
        flags={flags}
        collections={collections}
        apiKeys={apiKeys}
        mqConnectors={mqConnectors}
        onClose={() => setDesignerOpen(false)}
        onSave={handleSaveSub}
      />

      <SubscriptionPreviewDrawer
        open={Boolean(previewSub)}
        subscription={previewSub}
        onClose={() => setPreviewSub(null)}
      />

      <ApiKeyManagerModal
        open={akModalOpen}
        editingKey={editingKey}
        subscriptions={subscriptions}
        models={models}
        versions={versions}
        onClose={() => setAkModalOpen(false)}
        onSave={handleSaveApiKey}
      />

      <MqConnectorModal
        open={mqModalOpen}
        editingConnector={editingConn}
        onClose={() => setMqModalOpen(false)}
        onSave={handleSaveMq}
      />
    </div>
  );
};
