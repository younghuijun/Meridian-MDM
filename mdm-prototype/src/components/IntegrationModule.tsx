import { confirmRemoval, MoreActions } from './WorkControls';
import React, { useMemo, useState } from 'react';
import {
  Button,
  Input,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloudServerOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  EyeOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import {
  INITIAL_API_KEYS,
  INITIAL_COLLECTIONS,
  INITIAL_ETL_STAGING_POOL,
  INITIAL_FLAGS,
  INITIAL_MQ_CONNECTORS,
  INITIAL_TRANSACTIONS,
  MODEL_META,
} from '../data/mdmStore';
import type {
  BusinessRule,
  EtlPendingBatch,
  ImportBatch,
  MdmVersion,
  MdsCollectionDef,
  MemberRecord,
  ModelKey,
  ModelMeta,
  MqConnector,
  PushTarget,
  SubscriptionApiKey,
  SubscriptionView,
  TransactionRecord,
  VersionFlag,
} from '../types';
import { BATCH_STATUS_META } from '../utils/importEngine';
import {
  generateRandomApiKey,
  getSubscriptionSourceLabel,
  maskApiKeyDisplay,
  MQ_BROKER_META,
  normalizeSubscription,
  resolveSubscriptionVersion,
  SUBSCRIPTION_FORMAT_META,
  SUBSCRIPTION_OBJECT_META,
} from '../utils/subscriptionEngine';
import { ApiKeyManagerModal } from './integration/ApiKeyManagerModal';
import { ImportWizardModal } from './integration/ImportWizardModal';
import { MqConnectorModal } from './integration/MqConnectorModal';
import { StagingDetailDrawer } from './integration/StagingDetailDrawer';
import { SubscriptionDesignerDrawer } from './integration/SubscriptionDesignerDrawer';
import { SubscriptionPreviewDrawer } from './integration/SubscriptionPreviewDrawer';

const { Text } = Typography;

interface IntegrationModuleProps {
  models?: Record<string, ModelMeta>;
  modelKey: ModelKey;
  versions?: MdmVersion[];
  flags?: VersionFlag[];
  currentVersion?: MdmVersion;
  dataMap?: Record<ModelKey, Record<string, MemberRecord[]>>;
  transactions?: TransactionRecord[];
  collections?: MdsCollectionDef[];
  rules?: BusinessRule[];
  onUpdateEntityData?: (mKey: ModelKey, eKey: string, records: MemberRecord[]) => void;
  onAddTransactions?: (txs: TransactionRecord[]) => void;
  batches: ImportBatch[];
  onUpdateBatches: (batches: ImportBatch[]) => void;
  subscriptions: SubscriptionView[];
  onUpdateSubscriptions: (subs: SubscriptionView[]) => void;
  apiKeys?: SubscriptionApiKey[];
  onUpdateApiKeys?: (keys: SubscriptionApiKey[]) => void;
  mqConnectors?: MqConnector[];
  onUpdateMqConnectors?: (connectors: MqConnector[]) => void;
  pushTargets?: PushTarget[];
  onUpdatePushTargets?: (targets: PushTarget[]) => void;
}

export const IntegrationModule: React.FC<IntegrationModuleProps> = ({
  models,
  modelKey,
  versions = [],
  flags = INITIAL_FLAGS,
  currentVersion,
  dataMap = {},
  transactions = INITIAL_TRANSACTIONS,
  collections = INITIAL_COLLECTIONS,
  rules = [],
  onUpdateEntityData,
  onAddTransactions,
  batches,
  onUpdateBatches,
  subscriptions,
  onUpdateSubscriptions,
  apiKeys: externalApiKeys,
  onUpdateApiKeys,
  mqConnectors: externalMqConnectors,
  onUpdateMqConnectors,
}) => {
  const resolvedModels = models && Object.keys(models).length > 0 ? models : MODEL_META;
  const [localApiKeys, setLocalApiKeys] = useState<SubscriptionApiKey[]>(INITIAL_API_KEYS);
  const apiKeys = externalApiKeys || localApiKeys;
  const updateApiKeys = onUpdateApiKeys || setLocalApiKeys;
  const [localMqConnectors, setLocalMqConnectors] = useState<MqConnector[]>(INITIAL_MQ_CONNECTORS);
  const mqConnectors = externalMqConnectors || localMqConnectors;
  const updateMqConnectors = onUpdateMqConnectors || setLocalMqConnectors;

  // 导入向导与暂存抽屉状态
  const [wizardOpen, setWizardOpen] = useState(false);
  const [resumeBatch, setResumeBatch] = useState<ImportBatch | null>(null);
  const [drawerBatchId, setDrawerBatchId] = useState<string | null>(null);
  const [etlPool, setEtlPool] = useState<EtlPendingBatch[]>(INITIAL_ETL_STAGING_POOL);

  // 批次筛选条件
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [keyword, setKeyword] = useState<string>('');

  // 数据订阅与分发子视图及筛选状态
  const [subViewTab, setSubViewTab] = useState<'services' | 'apikeys' | 'mq'>('services');
  const [subModelFilter, setSubModelFilter] = useState<string>('ALL');
  const [subObjectFilter, setSubObjectFilter] = useState<string>('ALL');
  const [subStatusFilter, setSubStatusFilter] = useState<string>('ALL');
  const [subKeyword, setSubKeyword] = useState<string>('');

  // 订阅设计器抽屉、审计/调试抽屉、API Key 弹窗
  const [designerOpen, setDesignerOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionView | null>(null);
  const [previewSubId, setPreviewSubId] = useState<string | null>(null);
  const [previewDefaultTab, setPreviewDefaultTab] = useState<'audit' | 'sandbox'>('audit');
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false);
  const [editingApiKey, setEditingApiKey] = useState<SubscriptionApiKey | null>(null);
  const [mqModalOpen, setMqModalOpen] = useState(false);
  const [editingMqConnector, setEditingMqConnector] = useState<MqConnector | null>(null);

  const handleSaveMqConnector = (record: MqConnector) => {
    const exists = mqConnectors.some((c) => c.id === record.id);
    const next = exists
      ? mqConnectors.map((c) => (c.id === record.id ? record : c))
      : [record, ...mqConnectors];
    updateMqConnectors(next);
    setMqModalOpen(false);
    setEditingMqConnector(null);
    message.success(exists ? `已更新 MQ 连接器「${record.name}」` : `已创建 MQ 连接器「${record.name}」`);
  };

  const handleToggleMqConnectorStatus = (id: string, checked: boolean) => {
    updateMqConnectors(
      mqConnectors.map((c) => (c.id === id ? { ...c, status: checked ? 'Active' : 'Disabled' } : c))
    );
    message.success(checked ? 'MQ 连接器已启用' : 'MQ 连接器已禁用，关联订阅推送将进入死信');
  };

  const handleDeleteMqConnector = (target: MqConnector) => {
    updateMqConnectors(mqConnectors.filter((c) => c.id !== target.id));
    message.success(`已删除 MQ 连接器「${target.name}」`);
  };

  const handleTestMqConnector = (target: MqConnector) => {
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const ok = target.status === 'Active';
    updateMqConnectors(
      mqConnectors.map((c) =>
        c.id === target.id ? { ...c, lastTestStatus: ok ? 'OK' : 'FAIL', lastTestAt: nowStr } : c
      )
    );
    if (ok) {
      message.success(`${target.name} 模拟测试通过，未连接外部服务`);
    } else {
      message.warning(`${target.name} 当前处于禁用状态，请先启用后再测试`);
    }
  };

  const allEntityOptions = useMemo(() => {
    const opts: { label: string; value: string }[] = [];
    Object.values(resolvedModels).forEach((m) => {
      m.entities.forEach((e) => {
        opts.push({ label: `${m.key}.${e.key} (${e.cnName})`, value: `${m.key}.${e.key}` });
      });
    });
    return opts;
  }, [resolvedModels]);

  const filteredBatches = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return batches.filter((b) => {
      if (methodFilter !== 'ALL' && b.importMethod !== methodFilter) return false;
      if (statusFilter === 'NEEDS_ATTENTION' && !['HAS_ERRORS', 'PARTIAL_MERGED'].includes(b.status)) return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'NEEDS_ATTENTION' && b.status !== statusFilter) return false;
      if (entityFilter !== 'ALL' && `${b.modelKey}.${b.targetEntity}` !== entityFilter) return false;
      if (kw) {
        const hay = `${b.batchNo} ${b.stagingTableName} ${b.targetEntity} ${b.sourceSystem} ${b.fileName || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [batches, methodFilter, statusFilter, entityFilter, keyword]);

  const importSourceCounts = useMemo(() => ({
    file: batches.filter((batch) => batch.importMethod === 'FILE').length,
    etl: batches.filter((batch) => batch.importMethod === 'ETL').length,
  }), [batches]);

  const activeDrawerBatch = useMemo(
    () => batches.find((b) => b.id === drawerBatchId) || null,
    [batches, drawerBatchId]
  );

  const canWriteBatch = (batch: ImportBatch) =>
    versions.some((v) => v.modelKey === batch.modelKey && v.id === batch.versionId && v.status === 'Open') &&
    !!resolvedModels[batch.modelKey]?.entities.some((e) => e.key === batch.targetEntity);
  const handleCommitBatch = (payload: {
    batch: ImportBatch;
    updatedRecords?: MemberRecord[];
    newTransactions?: TransactionRecord[];
    claimedEtlBatchId?: string;
  }) => {
    const { batch, updatedRecords, newTransactions, claimedEtlBatchId } = payload;
    if (!canWriteBatch(batch)) {
      message.warning('批次目标不存在或版本只读，不能修改。');
      return;
    }
    const exists = batches.some((b) => b.id === batch.id);
    const nextBatches = exists
      ? batches.map((b) => (b.id === batch.id ? batch : b))
      : [batch, ...batches];
    onUpdateBatches(nextBatches);

    if (updatedRecords && onUpdateEntityData) {
      onUpdateEntityData(batch.modelKey, batch.targetEntity, updatedRecords);
    }
    if (newTransactions && newTransactions.length > 0 && onAddTransactions) {
      onAddTransactions(newTransactions);
    }
    if (claimedEtlBatchId) {
      setEtlPool((prev) => prev.filter((p) => p.batchId !== claimedEtlBatchId));
    }
  };

  const handleDeleteBatch = (batchId: string) => {
    onUpdateBatches(batches.filter((b) => b.id !== batchId));
    if (drawerBatchId === batchId) setDrawerBatchId(null);
    message.success(`已清理暂存批次 ${batchId}`);
  };

  // ==================== 数据订阅与分发逻辑 ====================
  const normalizedSubscriptions = useMemo(
    () => subscriptions.map((s) => normalizeSubscription(s)),
    [subscriptions]
  );

  const filteredSubscriptions = useMemo(() => {
    const kw = subKeyword.trim().toLowerCase();
    return normalizedSubscriptions.filter((s) => {
      if (subModelFilter !== 'ALL' && s.modelKey !== subModelFilter) return false;
      if (subObjectFilter !== 'ALL' && s.objectType !== subObjectFilter) return false;
      if (subStatusFilter !== 'ALL' && s.status !== subStatusFilter) return false;
      if (kw) {
        const sourceLbl = getSubscriptionSourceLabel(s, resolvedModels, collections);
        const hay = `${s.name} ${s.viewCode} ${s.modelKey} ${sourceLbl} ${s.description || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [normalizedSubscriptions, subModelFilter, subObjectFilter, subStatusFilter, subKeyword, resolvedModels, collections]);

  const activePreviewSub = useMemo(
    () => normalizedSubscriptions.find((s) => s.id === previewSubId) || null,
    [normalizedSubscriptions, previewSubId]
  );

  const subscriptionQueryContext = useMemo(
    () => ({
      models: resolvedModels,
      versions,
      flags,
      dataMap,
      transactions,
      collections,
    }),
    [resolvedModels, versions, flags, dataMap, transactions, collections]
  );

  const handleSaveSubscription = ({
    subscription: savedSub,
    boundApiKeyIds,
  }: {
    subscription: SubscriptionView;
    boundApiKeyIds: string[];
  }) => {
    const exists = subscriptions.some((s) => s.id === savedSub.id);
    const nextSubs = exists
      ? subscriptions.map((s) => (s.id === savedSub.id ? savedSub : s))
      : [savedSub, ...subscriptions];
    onUpdateSubscriptions(nextSubs);

    // 双向同步 API Key 的 boundSubscriptionIds
    const nextKeys = apiKeys.map((k) => {
      const shouldBind = boundApiKeyIds.includes(k.id);
      const currentlyBound = k.boundSubscriptionIds.includes(savedSub.id);
      if (shouldBind && !currentlyBound) {
        return { ...k, boundSubscriptionIds: [...k.boundSubscriptionIds, savedSub.id] };
      }
      if (!shouldBind && currentlyBound) {
        return {
          ...k,
          boundSubscriptionIds: k.boundSubscriptionIds.filter((id) => id !== savedSub.id),
        };
      }
      return k;
    });
    updateApiKeys(nextKeys);

    setDesignerOpen(false);
    setEditingSub(null);
    message.success(
      exists
        ? `订阅服务「${savedSub.name}」已更新`
        : `订阅服务「${savedSub.name}」已创建并发布 Web API`
    );
  };

  const handleToggleSubscriptionStatus = (subId: string, nextActive: boolean) => {
    const nextStatus = nextActive ? 'Active' : 'Disabled';
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    onUpdateSubscriptions(
      subscriptions.map((s) =>
        s.id === subId ? { ...s, status: nextStatus, updatedAt: now } : s
      )
    );
    message.success(nextActive ? '订阅服务已启用' : '订阅服务已禁用（外部 API 拉取已暂停）');
  };

  const handleDeleteSubscription = (sub: SubscriptionView) => {
    onUpdateSubscriptions(subscriptions.filter((s) => s.id !== sub.id));
    updateApiKeys(
      apiKeys.map((k) => ({
        ...k,
        boundSubscriptionIds: k.boundSubscriptionIds.filter((id) => id !== sub.id),
      }))
    );
    if (previewSubId === sub.id) setPreviewSubId(null);
    message.success(`已删除订阅服务 ${sub.viewCode}`);
  };

  const handleSaveApiKey = (savedKey: SubscriptionApiKey) => {
    const exists = apiKeys.some((k) => k.id === savedKey.id);
    const nextKeys = exists
      ? apiKeys.map((k) => (k.id === savedKey.id ? savedKey : k))
      : [savedKey, ...apiKeys];
    updateApiKeys(nextKeys);
    setApiKeyModalOpen(false);
    setEditingApiKey(null);
    message.success(exists ? `API Key「${savedKey.name}」授权配置已更新` : `已创建 API Key「${savedKey.name}」`);
  };

  const handleToggleApiKeyStatus = (keyId: string, nextActive: boolean) => {
    updateApiKeys(
      apiKeys.map((k) => (k.id === keyId ? { ...k, status: nextActive ? 'Active' : 'Disabled' } : k))
    );
    message.success(nextActive ? 'API Key 已启用' : 'API Key 已禁用');
  };

  const handleRotateApiKey = (record: SubscriptionApiKey) => {
    const fresh = generateRandomApiKey();
    updateApiKeys(
      apiKeys.map((k) =>
        k.id === record.id ? { ...k, apiKey: fresh.apiKey, keyPrefix: fresh.keyPrefix } : k
      )
    );
    message.success(`已重置「${record.name}」的密钥，旧密钥立即失效`);
  };

  const handleDeleteApiKey = (record: SubscriptionApiKey) => {
    updateApiKeys(apiKeys.filter((k) => k.id !== record.id));
    message.success(`已删除 API Key「${record.name}」`);
  };

  const handleQuickBindApiKey = (apiKeyId: string, subscriptionId: string) => {
    updateApiKeys(
      apiKeys.map((k) =>
        k.id === apiKeyId && !k.boundSubscriptionIds.includes(subscriptionId)
          ? { ...k, boundSubscriptionIds: [...k.boundSubscriptionIds, subscriptionId] }
          : k
      )
    );
    message.success('已将该 API Key 与当前订阅服务绑定授权');
  };

  return (
    <div className="mdm-card p-3 h-full overflow-y-auto">
      <Tabs
        items={[
          {
            key: 'batches',
            label: `导入批次管理 (${batches.length})`,
            icon: <CloudUploadOutlined />,
            children: (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2">
                  <Segmented
                    size="small"
                    value={statusFilter}
                    onChange={(value) => setStatusFilter(String(value))}
                    options={[
                      { label: `全部 ${batches.length}`, value: 'ALL' },
                      { label: `待检查 ${batches.filter((batch) => batch.status === 'STAGED').length}`, value: 'STAGED' },
                      { label: `待入库 ${batches.filter((batch) => batch.status === 'VALIDATED').length}`, value: 'VALIDATED' },
                      { label: `需处理 ${batches.filter((batch) => batch.status === 'HAS_ERRORS' || batch.status === 'PARTIAL_MERGED').length}`, value: 'NEEDS_ATTENTION' },
                      { label: `已入库 ${batches.filter((batch) => batch.status === 'MERGED').length}`, value: 'MERGED' },
                    ]}
                  />
                  <Text type="secondary" className="text-xs">
                    附件 {importSourceCounts.file} · ETL {importSourceCounts.etl} · 待认领 {etlPool.length}
                  </Text>
                </div>

                {/* 筛选栏与新建按钮 */}
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <Space size={8} wrap>
                    <Input
                      size="small"
                      allowClear
                      prefix={<SearchOutlined className="text-gray-400" />}
                      placeholder="搜索批次编号、暂存表或文件名"
                      style={{ width: 240 }}
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                    />
                    <Select
                      size="small"
                      style={{ width: 130 }}
                      value={methodFilter}
                      onChange={setMethodFilter}
                      options={[
                        { label: '全部导入方式', value: 'ALL' },
                        { label: '附件导入 (Excel)', value: 'FILE' },
                        { label: 'ETL 导入 (stg_*)', value: 'ETL' },
                      ]}
                    />
                    <Select
                      size="small"
                      style={{ width: 200 }}
                      value={entityFilter}
                      onChange={setEntityFilter}
                      options={[{ label: '全部目标实体', value: 'ALL' }, ...allEntityOptions]}
                    />
                  </Space>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      setResumeBatch(null);
                      setWizardOpen(true);
                    }}
                  >
                    批量导入
                  </Button>
                </div>

                {/* 批次列表 */}
                <Table<ImportBatch>
                  size="small"
                  rowKey="id"
                  scroll={{ x: 1120 }}
                  dataSource={filteredBatches}
                  columns={[
                    {
                      title: '批次编号 / 来源', width: 194, fixed: 'left', key: 'batchNo',
                      render: (_, r) => (
                        <div>
                          <div className="font-mono truncate" title={r.batchNo}>{r.batchNo}</div>
                          <div className="text-xs text-gray-500 truncate" title={r.fileName || r.sourceSystem}>
                            {r.importMethod === 'FILE' ? '附件' : 'ETL'} · {r.sourceSystem}{r.fileName && ` / ${r.fileName}`}
                          </div>
                        </div>
                      ),
                    },
                    {
                      title: '目标模型 / 实体', key: 'target', width: 186,
                      render: (_, r) => (
                        <div>
                          <div className="truncate" title={`${r.modelKey}.${r.targetEntity}`}>{r.modelKey} / {r.targetEntity}</div>
                          <div className="text-xs text-gray-500">{r.versionName || r.versionId || '未指定'}{!canWriteBatch(r) && ' · 只读'}</div>
                        </div>
                      ),
                    },
                    {
                      title: '暂存表', dataIndex: 'stagingTableName', width: 156,
                      render: (v) => <div className="font-mono text-xs truncate" title={v}>{v}</div>,
                    },
                    {
                      title: '预检统计 / 增改删', key: 'stats', width: 205,
                      render: (_, r) => (
                        <div className="text-xs">
                          <Space size={6} wrap>
                            <span>总 {r.totalCount}</span><span>通过 {r.successCount}</span>
                            {!!r.warningCount && <span className="text-amber-700">告警 {r.warningCount}</span>}
                            <span className={r.errorCount ? 'text-red-700' : 'text-gray-500'}>错误 {r.errorCount}</span>
                          </Space>
                          <div className="text-gray-500">新增 {r.createCount ?? 0}，修改 {r.updateCount ?? 0}，软删除 {r.deleteCount ?? 0}</div>
                        </div>
                      ),
                    },
                    {
                      title: '批次状态',
                      dataIndex: 'status',
                      width: 120,
                      render: (s: ImportBatch['status']) => {
                        const meta = BATCH_STATUS_META[s] || { label: s, color: 'default' };
                        return <Tag color={meta.color}>{meta.label}</Tag>;
                      },
                    },
                    {
                      title: '创建人 / 时间',
                      key: 'created',
                      width: 155,
                      render: (_, r) => (
                        <div className="text-xs">
                          <div>{r.createdBy}</div>
                          <div className="text-gray-400">{r.createdAt}</div>
                        </div>
                      ),
                    },
                    {
                      title: '操作',
                      key: 'op',
                      width: 104,
                      fixed: 'right',
                      render: (_, r) => (
                        <Space size={2}>
                          <Button size="small" type="link" onClick={() => setDrawerBatchId(r.id)}>暂存表</Button>
                          <MoreActions items={[
                            { key: 'resume', label: '继续处理', disabled: !canWriteBatch(r) || r.status === 'MERGED' || !r.stagingRows?.length,
                              onClick: () => { setResumeBatch(r); setWizardOpen(true); } },
                            { key: 'remove', label: '清理批次', danger: true, disabled: !canWriteBatch(r),
                              onClick: () => confirmRemoval(`清理暂存批次 ${r.batchNo}？`, '仅删除批次记录与暂存行，不影响已入库的主数据。', () => handleDeleteBatch(r.id)) },
                          ]} />
                        </Space>
                      ),
                    },
                  ]}
                />
              </div>
            ),
          },
          {
            key: 'subscriptions',
            label: `数据订阅与分发 (${subscriptions.length})`,
            icon: <ApiOutlined />,
            children: (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2">
                  <Text type="secondary" className="text-xs">
                    {normalizedSubscriptions.length} 个订阅 · {normalizedSubscriptions.filter((subscription) => subscription.status === 'Active').length} 个运行中
                  </Text>
                  <Tooltip title="支持 Web API（API Key 授权拉取）、Kafka MQ（事件推送）与 DB View（mdm_sub 实时只读视图）。">
                    <Text type="secondary" className="cursor-help text-xs">分发方式说明</Text>
                  </Tooltip>
                </div>

                {/* Segmented 三子视图切换与主操作栏 */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded border border-slate-100">
                  <Segmented
                    size="small"
                    value={subViewTab}
                    onChange={(val) => setSubViewTab(val as 'services' | 'apikeys' | 'mq')}
                    options={[
                      {
                        label: `订阅服务管理 (${subscriptions.length})`,
                        value: 'services',
                        icon: <ApiOutlined />,
                      },
                      {
                        label: `API Key 授权管理 (${apiKeys.length})`,
                        value: 'apikeys',
                        icon: <KeyOutlined />,
                      },
                      {
                        label: `MQ 连接器管理 (${mqConnectors.length})`,
                        value: 'mq',
                        icon: <CloudServerOutlined />,
                      },
                    ]}
                  />

                  {subViewTab === 'services' ? (
                    <Button
                      type="primary"
                      size="small"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        setEditingSub(null);
                        setDesignerOpen(true);
                      }}
                    >
                      新建数据订阅
                    </Button>
                  ) : subViewTab === 'apikeys' ? (
                    <Button
                      type="primary"
                      size="small"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        setEditingApiKey(null);
                        setApiKeyModalOpen(true);
                      }}
                    >
                      创建 API Key
                    </Button>
                  ) : (
                    <Button
                      type="primary"
                      size="small"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        setEditingMqConnector(null);
                        setMqModalOpen(true);
                      }}
                    >
                      新建 MQ 连接器
                    </Button>
                  )}
                </div>

                {subViewTab === 'services' ? (
                  <div className="flex flex-col gap-2.5">
                    {/* 订阅列表多维筛选栏 */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Space wrap size={8}>
                        <Input
                          size="small"
                          allowClear
                          prefix={<SearchOutlined className="text-gray-400" />}
                          placeholder="搜索订阅名称 / 标识 / 数据源..."
                          style={{ width: 240 }}
                          value={subKeyword}
                          onChange={(e) => setSubKeyword(e.target.value)}
                        />
                        <Select
                          size="small"
                          value={subModelFilter}
                          onChange={setSubModelFilter}
                          style={{ width: 170 }}
                          options={[
                            { label: '全部主数据模型', value: 'ALL' },
                            ...Object.values(resolvedModels).map((m) => ({
                              label: m.cnName,
                              value: m.key,
                            })),
                          ]}
                        />
                        <Select
                          size="small"
                          value={subObjectFilter}
                          onChange={setSubObjectFilter}
                          style={{ width: 145 }}
                          options={[
                            { label: '全部数据对象', value: 'ALL' },
                            { label: '实体成员', value: 'ENTITY' },
                            { label: '层级视图', value: 'HIERARCHY' },
                            { label: '集合视图', value: 'COLLECTION' },
                          ]}
                        />
                        <Select
                          size="small"
                          value={subStatusFilter}
                          onChange={setSubStatusFilter}
                          style={{ width: 130 }}
                          options={[
                            { label: '全部状态', value: 'ALL' },
                            { label: '已启用', value: 'Active' },
                            { label: '已禁用', value: 'Disabled' },
                          ]}
                        />
                      </Space>
                      <Text type="secondary" className="text-xs">
                        当前显示 {filteredSubscriptions.length} / {subscriptions.length} 个订阅服务
                      </Text>
                    </div>

                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={filteredSubscriptions}
                      scroll={{ x: 1020 }}
                      pagination={{
                        pageSize: 8,
                        size: 'small',
                        showSizeChanger: true,
                        showTotal: (t) => `共 ${t} 个数据订阅服务`,
                      }}
                      columns={[
                        {
                          title: '订阅服务名称 / API 标识',
                          key: 'name',
                          width: 230,
                          fixed: 'left',
                          render: (_, r) => (
                            <div className="leading-tight">
                              <a
                                className="font-semibold text-xs"
                                onClick={() => {
                                  setPreviewDefaultTab('audit');
                                  setPreviewSubId(r.id);
                                }}
                              >
                                {r.name}
                              </a>
                              <div className="text-xs font-mono text-gray-500 mt-0.5">
                                {r.viewCode}
                              </div>
                            </div>
                          ),
                        },
                        {
                          title: '数据对象',
                          key: 'sourceConfig',
                          width: 340,
                          render: (_, r) => {
                            const { bindLabel } = resolveSubscriptionVersion(r, versions, flags);
                            const objMeta = SUBSCRIPTION_OBJECT_META[r.objectType];
                            const fmtMeta = SUBSCRIPTION_FORMAT_META[r.format];
                            const srcLabel = getSubscriptionSourceLabel(
                              r,
                              resolvedModels,
                              collections
                            );
                            return (
                              <div className="leading-tight">
                                <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-gray-600">
                                  <span className="font-medium text-gray-800">{r.modelKey}</span>
                                  <span className="text-gray-300">·</span>
                                  <span>{bindLabel}</span>
                                  <span className="text-gray-300">·</span>
                                  <span>{objMeta.label}</span>
                                  <Tooltip title={fmtMeta.enName}>
                                    <span className="cursor-help">· {fmtMeta.cnName}</span>
                                  </Tooltip>
                                </div>
                                <div
                                  className="text-xs text-gray-700 mt-1 truncate"
                                  title={`${srcLabel} · ${fmtMeta.enName}`}
                                >
                                  {srcLabel}
                                </div>
                              </div>
                            );
                          },
                        },
                        {
                          title: '分发与授权',
                          key: 'auth',
                          width: 190,
                          render: (_, r) => {
                            const boundKeys = apiKeys.filter((k) =>
                              k.boundSubscriptionIds.includes(r.id)
                            );
                            const activeBoundCount = boundKeys.filter(
                              (k) => k.status === 'Active'
                            ).length;
                            const hasMq = Boolean(r.mqConfig?.enabled || r.protocols?.includes('MQ'));
                            const mqConn = mqConnectors.find((c) => c.id === r.mqConfig?.connectorId);
                            const hasDbView = Boolean(
                              r.dbViewConfig?.enabled || r.protocols?.includes('DB_VIEW')
                            );
                            return (
                              <div className="leading-tight">
                                <div className="flex flex-wrap items-center gap-x-2 text-xs">
                                  <span className="text-gray-600">Web API</span>
                                  {hasMq && (
                                    <Tooltip
                                      title={`MQ 推送：${mqConn?.name || '默认集群'} · Topic: ${r.mqConfig?.topic || `mdm.sub.${r.viewCode}`}`}
                                    >
                                      <span className="cursor-help text-gray-600">MQ</span>
                                    </Tooltip>
                                  )}
                                  {hasDbView && (
                                    <Tooltip
                                      title={`实时只读视图：${r.dbViewConfig?.schemaName || 'mdm_sub'}.${r.dbViewConfig?.viewName || `vw_${r.viewCode}`}`}
                                    >
                                      <span className="cursor-help text-teal-700">DB View</span>
                                    </Tooltip>
                                  )}
                                  {activeBoundCount > 0 ? (
                                    <Tooltip title={`已授权凭证：${boundKeys.map((k) => k.name).join('、')}`}>
                                      <span className="cursor-help text-green-700">Key {activeBoundCount}</span>
                                    </Tooltip>
                                  ) : (
                                    <Tooltip title="未绑定有效 API Key，外部 Web API 调用将被拒绝">
                                      <span className="cursor-help text-amber-700">未授权</span>
                                    </Tooltip>
                                  )}
                                </div>
                                {r.maskedFields && r.maskedFields.length > 0 && (
                                  <div className="text-xs text-gray-500 mt-0.5 break-all">
                                    脱敏: {r.maskedFields.join(', ')}
                                  </div>
                                )}
                              </div>
                            );
                          },
                        },
                        {
                          title: '状态',
                          key: 'status',
                          width: 92,
                          align: 'center',
                          render: (_, r) => (
                            <Switch
                              size="small"
                              className="mdm-status-switch"
                              checked={r.status === 'Active'}
                              checkedChildren="启用"
                              unCheckedChildren="禁用"
                              onChange={(checked) => handleToggleSubscriptionStatus(r.id, checked)}
                            />
                          ),
                        },
                        {
                          title: '更新时间',
                          dataIndex: 'updatedAt',
                          width: 135,
                          render: (v) => <span className="text-xs text-gray-500">{v}</span>,
                        },
                        {
                          title: '操作',
                          key: 'actions',
                          width: 112,
                          fixed: 'right',
                          render: (_, r) => (
                            <Space size={2}>
                              <Button
                                size="small"
                                type="link"
                                className="px-0"
                                icon={<EyeOutlined />}
                                onClick={() => {
                                  setPreviewDefaultTab('audit');
                                  setPreviewSubId(r.id);
                                }}
                              >审计</Button>
                              <MoreActions label={`更多操作：${r.name}`} items={[
                                { key: 'debug', label: 'API 调试', onClick: () => { setPreviewDefaultTab('sandbox'); setPreviewSubId(r.id); } },
                                { key: 'edit', label: '修改', onClick: () => { setEditingSub(r); setDesignerOpen(true); } },
                                { type: 'divider' },
                                { key: 'delete', label: '删除', danger: true, onClick: () => confirmRemoval('删除订阅',
                                  `删除“${r.name}”后，关联的 API Key 授权也会解除。`, () => handleDeleteSubscription(r)) },
                              ]} />
                            </Space>
                          ),
                        },
                      ]}
                    />
                  </div>
                ) : subViewTab === 'apikeys' ? (
                  /* 子视图 B：API Key 授权管理 */
                  <Table<SubscriptionApiKey>
                    size="small"
                    rowKey="id"
                    dataSource={apiKeys}
                    scroll={{ x: 1100 }}
                    pagination={false}
                    columns={[
                      {
                        title: '凭证 / 消费方名称',
                        key: 'name',
                        width: 210,
                        render: (_, r) => (
                          <div className="leading-tight">
                            <div className="font-semibold text-xs">{r.name}</div>
                            {r.consumerSystem && (
                              <div className="text-xs text-gray-400 mt-0.5">
                                {r.consumerSystem}
                              </div>
                            )}
                          </div>
                        ),
                      },
                      {
                        title: 'API Key（模拟凭证）',
                        key: 'apiKey',
                        width: 285,
                        render: (_, r) => (
                          <Space size={6}>
                            <code className="text-xs">{maskApiKeyDisplay(r.apiKey)}</code>
                            <Tooltip title="复制完整 API Key">
                              <Button
                                size="small"
                                type="text"
                                icon={<CopyOutlined />}
                                onClick={() => {
                                  navigator.clipboard?.writeText(r.apiKey);
                                  message.success(`已复制「${r.name}」的 API Key`);
                                }}
                              />
                            </Tooltip>
                            <Popconfirm
                              title="重置此密钥？"
                              description="重置后原密钥立即失效，下游系统需更新请求头配置。"
                              onConfirm={() => handleRotateApiKey(r)}
                            >
                              <Tooltip title="重置密钥">
                                <Button size="small" type="text" icon={<ReloadOutlined />} />
                              </Tooltip>
                            </Popconfirm>
                          </Space>
                        ),
                      },
                      {
                        title: '已绑定授权的数据订阅服务',
                        key: 'boundSubs',
                        width: 310,
                        render: (_, r) => {
                          const boundList = normalizedSubscriptions.filter((s) =>
                            r.boundSubscriptionIds.includes(s.id)
                          );
                          if (boundList.length === 0) {
                            return <span className="text-xs text-gray-400">未绑定任何订阅服务</span>;
                          }
                          return (
                            <Space size={[4, 4]} wrap>
                              {boundList.map((s) => (
                                <button key={s.id} type="button" className="mdm-inline-action text-xs"
                                  onClick={() => {
                                    setPreviewDefaultTab('sandbox');
                                    setPreviewSubId(s.id);
                                  }}
                                >
                                  {s.name}{s.status !== 'Active' && '（已禁用）'}
                                  </button>
                              ))}
                            </Space>
                          );
                        },
                      },
                      {
                        title: '限流 (QPS)',
                        dataIndex: 'rateLimitQps',
                        width: 95,
                        align: 'right',
                        render: (v) => <span className="font-mono text-xs">{v} req/s</span>,
                      },
                      {
                        title: '状态',
                        key: 'status',
                        width: 90,
                        align: 'center',
                        render: (_, r) => (
                          <Switch className="mdm-status-switch"
                            size="small"
                            checked={r.status === 'Active'}
                            checkedChildren="启用"
                            unCheckedChildren="禁用"
                            onChange={(checked) => handleToggleApiKeyStatus(r.id, checked)}
                          />
                        ),
                      },
                      {
                        title: '最近调用时间',
                        dataIndex: 'lastUsedAt',
                        width: 145,
                        render: (v) => <span className="text-xs text-gray-500">{v || '暂无调用'}</span>,
                      },
                      {
                        title: '操作',
                        key: 'op',
                        width: 116,
                        fixed: 'right',
                        render: (_, r) => (
                          <Space size={2}>
                            <Button type="link" size="small" onClick={() => { setEditingApiKey(r); setApiKeyModalOpen(true); }}>授权</Button>
                            <MoreActions items={[
                              { key: 'delete', label: '删除凭证', danger: true, onClick: () => confirmRemoval(`删除凭证“${r.name}”？`,
                                '使用该凭证的模拟请求将返回 401。', () => handleDeleteApiKey(r)) },
                            ]} />
                          </Space>
                        ),
                      },
                    ]}
                  />
                ) : (
                  <Table
                    size="small"
                    rowKey="id"
                    dataSource={mqConnectors}
                    scroll={{ x: 1020 }}
                    pagination={{ pageSize: 8, size: 'small', showTotal: (t) => `共 ${t} 个 MQ 连接器` }}
                    columns={[
                      {
                        title: '连接器名称 / Broker 类型',
                        key: 'name',
                        width: 240,
                        render: (_, r) => (
                          <div className="leading-tight">
                            <div className="font-semibold text-xs text-gray-800">{r.name}</div>
                            <Space size={4} className="mt-0.5">
                              <span className="text-xs text-gray-600">{MQ_BROKER_META[r.brokerType].label}</span>
                              {r.vhostOrNamespace && (
                                <span className="text-xs font-mono text-gray-400">
                                  {r.vhostOrNamespace}
                                </span>
                              )}
                            </Space>
                          </div>
                        ),
                      },
                      {
                        title: 'Broker 地址 (Endpoints)',
                        dataIndex: 'endpoints',
                        width: 260,
                        ellipsis: true,
                        render: (v: string) => (
                          <span className="font-mono text-xs text-gray-700" title={v}>
                            {v}
                          </span>
                        ),
                      },
                      {
                        title: '认证方式',
                        key: 'auth',
                        width: 130,
                        render: (_, r) => (
                          <div className="leading-tight">
                            <span className="text-xs font-mono">{r.authType}</span>
                            {r.username && (
                              <div className="text-xs text-gray-400 mt-0.5">{r.username}</div>
                            )}
                          </div>
                        ),
                      },
                      {
                        title: '已绑定订阅',
                        key: 'boundSubs',
                        width: 110,
                        align: 'center',
                        render: (_, r) => {
                          const cnt = normalizedSubscriptions.filter(
                            (s) => s.mqConfig?.enabled && s.mqConfig.connectorId === r.id
                          ).length;
                          return `${cnt} 个订阅`;
                        },
                      },
                      {
                        title: '连通性测试',
                        key: 'test',
                        width: 150,
                        render: (_, r) => (
                          <div className="leading-tight">
                            {r.lastTestStatus === 'OK' ? (
                              <Tag icon={<CheckCircleOutlined />} color="success" className="m-0 text-xs">
                                连通正常
                              </Tag>
                            ) : r.lastTestStatus === 'FAIL' ? (
                              <Tag icon={<CloseCircleOutlined />} color="error" className="m-0 text-xs">
                                连接异常
                              </Tag>
                            ) : (
                              <Tag className="m-0 text-xs">未测试</Tag>
                            )}
                            {r.lastTestAt && (
                              <div className="text-xs text-gray-400 mt-0.5">{r.lastTestAt}</div>
                            )}
                          </div>
                        ),
                      },
                      {
                        title: '状态',
                        key: 'status',
                        width: 86,
                        align: 'center',
                        render: (_, r) => (
                          <Switch className="mdm-status-switch"
                            size="small"
                            checked={r.status === 'Active'}
                            checkedChildren="启用"
                            unCheckedChildren="禁用"
                            onChange={(checked) => handleToggleMqConnectorStatus(r.id, checked)}
                          />
                        ),
                      },
                      {
                        title: '操作',
                        key: 'ops',
                        width: 108,
                        fixed: 'right',
                        render: (_, r) => (
                          <Space size={2}>
                            <Button type="link" size="small" onClick={() => { setEditingMqConnector(r); setMqModalOpen(true); }}>编辑</Button>
                            <MoreActions items={[
                              { key: 'test', label: '模拟连接测试', onClick: () => handleTestMqConnector(r) },
                              { key: 'delete', label: '删除连接器', danger: true, onClick: () => confirmRemoval(`删除连接器“${r.name}”？`,
                                '使用该连接器的订阅将无法投递，请先检查关联订阅。', () => handleDeleteMqConnector(r)) },
                            ]} />
                          </Space>
                        ),
                      },
                    ]}
                  />
                )}
              </div>
            ),
          },
        ]}
      />

      {/* 四步导入向导 Modal */}
      <ImportWizardModal
        open={wizardOpen}
        onClose={() => {
          setWizardOpen(false);
          setResumeBatch(null);
        }}
        models={resolvedModels}
        defaultModelKey={modelKey}
        versions={versions}
        currentVersion={currentVersion}
        dataMap={dataMap}
        rules={rules}
        existingBatchIds={batches.map((b) => b.batchNo)}
        etlPool={etlPool}
        onUpdateEtlPool={setEtlPool}
        resumeBatch={resumeBatch}
        onCommitBatch={handleCommitBatch}
      />

      {/* stg_* 暂存表明细抽屉 */}
      <StagingDetailDrawer
        open={Boolean(activeDrawerBatch)}
        batch={activeDrawerBatch}
        readOnly={!activeDrawerBatch || !canWriteBatch(activeDrawerBatch)}
        onClose={() => setDrawerBatchId(null)}
        models={resolvedModels}
        dataMap={dataMap}
        rules={rules}
        onUpdateBatch={(payload) => handleCommitBatch(payload)}
      />

      {/* 五步级联订阅新建/编辑抽屉 */}
      <SubscriptionDesignerDrawer
        open={designerOpen}
        editingSub={editingSub}
        defaultModelKey={modelKey}
        models={resolvedModels}
        versions={versions}
        flags={flags}
        collections={collections}
        existingSubscriptions={normalizedSubscriptions}
        apiKeys={apiKeys}
        mqConnectors={mqConnectors}
        onClose={() => {
          setDesignerOpen(false);
          setEditingSub(null);
        }}
        onSave={handleSaveSubscription}
      />

      {/* 订阅审计与调试抽屉 */}
      <SubscriptionPreviewDrawer
        open={Boolean(activePreviewSub)}
        subscription={activePreviewSub}
        defaultTab={previewDefaultTab}
        apiKeys={apiKeys}
        mqConnectors={mqConnectors}
        queryContext={subscriptionQueryContext}
        onClose={() => setPreviewSubId(null)}
        onQuickBindApiKey={handleQuickBindApiKey}
      />

      {/* API Key 新建/编辑与订阅绑定弹窗 */}
      <ApiKeyManagerModal
        open={apiKeyModalOpen}
        editingKey={editingApiKey}
        subscriptions={normalizedSubscriptions}
        models={resolvedModels}
        versions={versions}
        flags={flags}
        onClose={() => {
          setApiKeyModalOpen(false);
          setEditingApiKey(null);
        }}
        onSave={handleSaveApiKey}
      />

      {/* MQ 连接器新建/编辑与连通性测试弹窗 */}
      <MqConnectorModal
        open={mqModalOpen}
        editingConnector={editingMqConnector}
        onClose={() => {
          setMqModalOpen(false);
          setEditingMqConnector(null);
        }}
        onSave={handleSaveMqConnector}
      />
    </div>
  );
};
