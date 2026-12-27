import React, { useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Col,
  Input,
  Popconfirm,
  Row,
  Segmented,
  Select,
  Space,
  Statistic,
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
  DatabaseOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileExcelOutlined,
  KeyOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  TableOutlined,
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
  SubscriptionObjectType,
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

  // 订阅设计器抽屉、数据预览/沙箱抽屉、API Key 弹窗
  const [designerOpen, setDesignerOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionView | null>(null);
  const [previewSubId, setPreviewSubId] = useState<string | null>(null);
  const [previewDefaultTab, setPreviewDefaultTab] = useState<'preview' | 'sandbox'>('preview');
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
      message.success(`${target.name} 连通性测试通过（延迟 15 ms）`);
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
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (entityFilter !== 'ALL' && `${b.modelKey}.${b.targetEntity}` !== entityFilter) return false;
      if (kw) {
        const hay = `${b.batchNo} ${b.stagingTableName} ${b.targetEntity} ${b.sourceSystem} ${b.fileName || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [batches, methodFilter, statusFilter, entityFilter, keyword]);

  const kpi = useMemo(() => {
    const total = batches.length;
    const fileCount = batches.filter((b) => b.importMethod === 'FILE').length;
    const etlCount = batches.filter((b) => b.importMethod === 'ETL').length;
    const errorBatches = batches.filter((b) => b.status === 'HAS_ERRORS' || b.status === 'PARTIAL_MERGED').length;
    const mergedBatches = batches.filter((b) => b.status === 'MERGED').length;
    return { total, fileCount, etlCount, errorBatches, mergedBatches };
  }, [batches]);

  const activeDrawerBatch = useMemo(
    () => batches.find((b) => b.id === drawerBatchId) || null,
    [batches, drawerBatchId]
  );

  const handleCommitBatch = (payload: {
    batch: ImportBatch;
    updatedRecords?: MemberRecord[];
    newTransactions?: TransactionRecord[];
    claimedEtlBatchId?: string;
  }) => {
    const { batch, updatedRecords, newTransactions, claimedEtlBatchId } = payload;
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

  const subKpi = useMemo(() => {
    const total = normalizedSubscriptions.length;
    const activeCount = normalizedSubscriptions.filter((s) => s.status === 'Active').length;
    const entityCount = normalizedSubscriptions.filter((s) => s.objectType === 'ENTITY').length;
    const hierarchyCount = normalizedSubscriptions.filter((s) => s.objectType === 'HIERARCHY').length;
    const collectionCount = normalizedSubscriptions.filter((s) => s.objectType === 'COLLECTION').length;
    const activeKeysCount = apiKeys.filter((k) => k.status === 'Active').length;
    return { total, activeCount, entityCount, hierarchyCount, collectionCount, activeKeysCount };
  }, [normalizedSubscriptions, apiKeys]);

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
                {/* 顶部概览 KPI */}
                <Row gutter={12}>
                  <Col span={5}>
                    <Card size="small" bodyStyle={{ padding: '10px 14px' }}>
                      <Statistic title="导入批次总数" value={kpi.total} valueStyle={{ fontSize: 20 }} />
                    </Card>
                  </Col>
                  <Col span={5}>
                    <Card size="small" bodyStyle={{ padding: '10px 14px' }}>
                      <Statistic
                        title="附件 / ETL 分布"
                        value={`${kpi.fileCount} / ${kpi.etlCount}`}
                        valueStyle={{ fontSize: 20, color: '#1677ff' }}
                      />
                    </Card>
                  </Col>
                  <Col span={5}>
                    <Card size="small" bodyStyle={{ padding: '10px 14px' }}>
                      <Statistic
                        title="已完成入库"
                        value={kpi.mergedBatches}
                        valueStyle={{ fontSize: 20, color: '#389e0d' }}
                      />
                    </Card>
                  </Col>
                  <Col span={5}>
                    <Card size="small" bodyStyle={{ padding: '10px 14px' }}>
                      <Statistic
                        title="待处理 / 存在异常"
                        value={kpi.errorBatches}
                        valueStyle={{ fontSize: 20, color: kpi.errorBatches > 0 ? '#cf1322' : '#9ca3af' }}
                      />
                    </Card>
                  </Col>
                  <Col span={4}>
                    <Card size="small" bodyStyle={{ padding: '10px 14px' }}>
                      <Statistic
                        title="ETL 待认领池"
                        value={etlPool.length}
                        suffix="批"
                        valueStyle={{ fontSize: 20, color: '#722ed1' }}
                      />
                    </Card>
                  </Col>
                </Row>

                {/* 筛选栏与新建按钮 */}
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <Space size={8} wrap>
                    <Input
                      size="small"
                      allowClear
                      prefix={<SearchOutlined className="text-gray-400" />}
                      placeholder="搜索 batch_id / stg_* 表名 / 文件名"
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
                      style={{ width: 145 }}
                      value={statusFilter}
                      onChange={setStatusFilter}
                      options={[
                        { label: '全部批次状态', value: 'ALL' },
                        { label: '已暂存待检', value: 'STAGED' },
                        { label: '预检通过待入库', value: 'VALIDATED' },
                        { label: '存在异常', value: 'HAS_ERRORS' },
                        { label: '部分入库', value: 'PARTIAL_MERGED' },
                        { label: '已完成入库', value: 'MERGED' },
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
                    新建批量导入任务
                  </Button>
                </div>

                {/* 批次列表 */}
                <Table<ImportBatch>
                  size="small"
                  rowKey="id"
                  scroll={{ x: 1220 }}
                  dataSource={filteredBatches}
                  columns={[
                    {
                      title: 'batch_id',
                      dataIndex: 'batchNo',
                      width: 175,
                      fixed: 'left',
                      render: (v, r) => (
                        <div>
                          <div className="font-mono font-semibold text-blue-700">{v}</div>
                          {r.fileName && (
                            <div className="text-[11px] text-gray-400 truncate max-w-[160px]" title={r.fileName}>
                              {r.fileName}
                            </div>
                          )}
                        </div>
                      ),
                    },
                    {
                      title: '导入方式',
                      dataIndex: 'importMethod',
                      width: 115,
                      render: (m: ImportBatch['importMethod'], r) => (
                        <div>
                          {m === 'FILE' ? (
                            <Tag icon={<FileExcelOutlined />} color="blue">
                              附件导入
                            </Tag>
                          ) : (
                            <Tag icon={<DatabaseOutlined />} color="purple">
                              ETL 导入
                            </Tag>
                          )}
                          <div className="text-[11px] text-gray-400 mt-0.5">{r.sourceSystem}</div>
                        </div>
                      ),
                    },
                    {
                      title: '目标模型 / 实体 / 版本',
                      key: 'target',
                      width: 195,
                      render: (_, r) => (
                        <div>
                          <Space size={4}>
                            <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                              {r.modelKey}
                            </Tag>
                            <span className="font-medium">{r.targetEntity}</span>
                          </Space>
                          <div className="text-[11px] text-gray-400 mt-0.5">
                            版本：{r.versionName || 'VERSION_1'}
                          </div>
                        </div>
                      ),
                    },
                    {
                      title: '暂存表 (stg_*)',
                      dataIndex: 'stagingTableName',
                      width: 165,
                      render: (v) => (
                        <Tag color="cyan" className="font-mono">
                          {v}
                        </Tag>
                      ),
                    },
                    {
                      title: '操作分布 (增/改/删)',
                      key: 'ops',
                      width: 155,
                      render: (_, r) => (
                        <Space size={4} wrap>
                          <Tooltip title="新增 (CREATE)">
                            <Tag color="green" style={{ marginInlineEnd: 0 }}>
                              +{r.createCount ?? 0}
                            </Tag>
                          </Tooltip>
                          <Tooltip title="修改 (UPDATE)">
                            <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                              ~{r.updateCount ?? 0}
                            </Tag>
                          </Tooltip>
                          <Tooltip title="软删除 (SOFT_DELETE)">
                            <Tag color="volcano" style={{ marginInlineEnd: 0 }}>
                              -{r.deleteCount ?? 0}
                            </Tag>
                          </Tooltip>
                        </Space>
                      ),
                    },
                    {
                      title: '预检统计 (总/通/警/错)',
                      key: 'stats',
                      width: 165,
                      render: (_, r) => (
                        <Space size={6} className="text-xs">
                          <span>总 {r.totalCount}</span>
                          <span className="text-green-600 font-medium">通 {r.successCount}</span>
                          {(r.warningCount ?? 0) > 0 && (
                            <span className="text-amber-600">警 {r.warningCount}</span>
                          )}
                          <span className={r.errorCount > 0 ? 'text-red-600 font-semibold' : 'text-gray-400'}>
                            错 {r.errorCount}
                          </span>
                        </Space>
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
                      width: 205,
                      fixed: 'right',
                      render: (_, r) => (
                        <Space size={2}>
                          <Button
                            size="small"
                            type="link"
                            icon={<TableOutlined />}
                            onClick={() => setDrawerBatchId(r.id)}
                          >
                            暂存表
                          </Button>
                          {r.status !== 'MERGED' && r.stagingRows && r.stagingRows.length > 0 && (
                            <Button
                              size="small"
                              type="link"
                              icon={<PlayCircleOutlined />}
                              onClick={() => {
                                setResumeBatch(r);
                                setWizardOpen(true);
                              }}
                            >
                              继续处理
                            </Button>
                          )}
                          <Popconfirm
                            title={`确认清理暂存批次 ${r.batchNo}？`}
                            description="仅删除批次记录与暂存行，不影响已入库的主数据"
                            onConfirm={() => handleDeleteBatch(r.id)}
                          >
                            <Button size="small" type="link" danger icon={<DeleteOutlined />} />
                          </Popconfirm>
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
                {/* KPI 概览卡片 */}
                <Row gutter={12}>
                  <Col span={5}>
                    <Card size="small" className="bg-slate-50/70">
                      <Statistic
                        title={<span className="text-xs text-gray-500">数据订阅服务总数</span>}
                        value={subKpi.total}
                        suffix={<span className="text-xs text-gray-400">个</span>}
                        valueStyle={{ fontSize: 20, fontWeight: 700 }}
                      />
                    </Card>
                  </Col>
                  <Col span={5}>
                    <Card size="small" className="bg-green-50/40">
                      <Statistic
                        title={<span className="text-xs text-gray-500">运行中 / 已停用</span>}
                        value={subKpi.activeCount}
                        valueStyle={{ fontSize: 20, fontWeight: 700, color: '#16a34a' }}
                        suffix={
                          <span className="text-xs text-gray-400">
                            / {subKpi.total - subKpi.activeCount} 禁用
                          </span>
                        }
                      />
                    </Card>
                  </Col>
                  <Col span={6}>
                    <Card size="small">
                      <div className="text-xs text-gray-500 mb-1.5">多对象订阅分布</div>
                      <Space size={6} wrap>
                        <Tag color="blue" className="m-0">
                          实体成员 {subKpi.entityCount}
                        </Tag>
                        <Tag color="purple" className="m-0">
                          层级视图 {subKpi.hierarchyCount}
                        </Tag>
                        <Tag color="cyan" className="m-0">
                          集合视图 {subKpi.collectionCount}
                        </Tag>
                      </Space>
                    </Card>
                  </Col>
                  <Col span={4}>
                    <Card size="small" className="bg-blue-50/40">
                      <Statistic
                        title={<span className="text-xs text-gray-500">有效 API Key</span>}
                        value={subKpi.activeKeysCount}
                        valueStyle={{ fontSize: 20, fontWeight: 700, color: '#2563eb' }}
                        suffix={<span className="text-xs text-gray-400">/ {apiKeys.length}</span>}
                      />
                    </Card>
                  </Col>
                  <Col span={4}>
                    <Card size="small" className="bg-gray-50/70">
                      <div className="text-xs text-gray-500 mb-1.5">协议支持矩阵</div>
                      <Space size={4} wrap>
                        <Tag color="success" className="m-0 text-[11px]">
                          Web API
                        </Tag>
                        <Tag color="purple" className="m-0 text-[11px]">
                          MQ ({mqConnectors.filter((c) => c.status === 'Active').length} 集群)
                        </Tag>
                        <Tooltip title="ETL 数据库只读视图本期暂时搁置，后续版本支持">
                          <Tag className="m-0 text-[10px] text-gray-400">DB View 暂缓</Tag>
                        </Tooltip>
                      </Space>
                    </Card>
                  </Col>
                </Row>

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
                                  setPreviewDefaultTab('preview');
                                  setPreviewSubId(r.id);
                                }}
                              >
                                {r.name}
                              </a>
                              <div className="text-[11px] font-mono text-gray-500 mt-0.5">
                                {r.viewCode}
                              </div>
                            </div>
                          ),
                        },
                        {
                          title: '订阅数据源（模型 / 版本 / 对象 / 格式）',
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
                                <div className="flex items-center flex-wrap gap-1">
                                  <Tag color="geekblue" className="m-0 text-[11px]">
                                    {r.modelKey}
                                  </Tag>
                                  <span className="text-[11px] text-gray-500">{bindLabel}</span>
                                  <span className="text-gray-300">|</span>
                                  <Tag color={objMeta.badgeColor} className="m-0 text-[11px]">
                                    {objMeta.label}
                                  </Tag>
                                  <Tooltip title={fmtMeta.enName}>
                                    <Tag color={fmtMeta.tagColor} className="m-0 text-[11px]">
                                      {fmtMeta.cnName}
                                    </Tag>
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
                          title: '分发协议与 API Key 授权',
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
                            return (
                              <div className="leading-tight">
                                <Space size={4} wrap>
                                  <Tag color="blue" className="m-0 text-[11px]">
                                    Web API
                                  </Tag>
                                  {hasMq && (
                                    <Tooltip
                                      title={`MQ 推送：${mqConn?.name || '默认集群'} · Topic: ${r.mqConfig?.topic || `mdm.sub.${r.viewCode}`}`}
                                    >
                                      <Tag color="purple" className="m-0 text-[11px]">
                                        MQ
                                      </Tag>
                                    </Tooltip>
                                  )}
                                  {activeBoundCount > 0 ? (
                                    <Tooltip
                                      title={`已授权凭证：${boundKeys.map((k) => k.name).join('、')}`}
                                    >
                                      <Tag color="success" className="m-0 text-[11px] cursor-pointer">
                                        <KeyOutlined className="mr-0.5" />
                                        {activeBoundCount} 个有效 Key
                                      </Tag>
                                    </Tooltip>
                                  ) : (
                                    <Tooltip title="未绑定有效 API Key，外部 Web API 调用将被拒绝">
                                      <Tag color="warning" className="m-0 text-[11px]">
                                        未授权 Key
                                      </Tag>
                                    </Tooltip>
                                  )}
                                </Space>
                                {r.maskedFields && r.maskedFields.length > 0 && (
                                  <div className="text-[11px] text-pink-600 mt-0.5">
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
                          width: 210,
                          fixed: 'right',
                          render: (_, r) => (
                            <Space size={2}>
                              <Button
                                size="small"
                                type="link"
                                className="px-1.5"
                                icon={<EyeOutlined />}
                                onClick={() => {
                                  setPreviewDefaultTab('preview');
                                  setPreviewSubId(r.id);
                                }}
                              >
                                预览
                              </Button>
                              <Button
                                size="small"
                                type="link"
                                className="px-1.5"
                                icon={<ApiOutlined />}
                                onClick={() => {
                                  setPreviewDefaultTab('sandbox');
                                  setPreviewSubId(r.id);
                                }}
                              >
                                API 调试
                              </Button>
                              <Button
                                size="small"
                                type="link"
                                className="px-1.5"
                                icon={<EditOutlined />}
                                onClick={() => {
                                  setEditingSub(r);
                                  setDesignerOpen(true);
                                }}
                              >
                                修改
                              </Button>
                              <Popconfirm
                                title={`确认删除订阅服务「${r.name}」？`}
                                description="删除后关联的 API Key 授权绑定将同步解除。"
                                onConfirm={() => handleDeleteSubscription(r)}
                              >
                                <Button
                                  size="small"
                                  type="link"
                                  danger
                                  className="px-1"
                                  icon={<DeleteOutlined />}
                                />
                              </Popconfirm>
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
                              <div className="text-[11px] text-gray-400 mt-0.5">
                                {r.consumerSystem}
                              </div>
                            )}
                          </div>
                        ),
                      },
                      {
                        title: 'API Key (前缀索引 + SHA-256 哈希保护)',
                        key: 'apiKey',
                        width: 285,
                        render: (_, r) => (
                          <Space size={6}>
                            <Tooltip title={`仅持久化前缀 ${r.keyPrefix} 与 SHA-256 摘要，防数据库凭证泄漏`}>
                              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                                {maskApiKeyDisplay(r.apiKey)}
                              </code>
                            </Tooltip>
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
                              title="确认重置此 API Key 密钥？"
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
                                <Tag
                                  key={s.id}
                                  color={s.status === 'Active' ? 'blue' : 'default'}
                                  className="m-0 text-[11px] cursor-pointer"
                                  onClick={() => {
                                    setPreviewDefaultTab('sandbox');
                                    setPreviewSubId(s.id);
                                  }}
                                >
                                  {s.name}
                                </Tag>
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
                          <Switch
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
                        width: 145,
                        fixed: 'right',
                        render: (_, r) => (
                          <Space size={4}>
                            <Button
                              size="small"
                              type="link"
                              className="px-1.5"
                              icon={<EditOutlined />}
                              onClick={() => {
                                setEditingApiKey(r);
                                setApiKeyModalOpen(true);
                              }}
                            >
                              授权/编辑
                            </Button>
                            <Popconfirm
                              title={`确认删除 API Key「${r.name}」？`}
                              description="删除后使用该凭证的下游 Web API 请求将立即返回 401。"
                              onConfirm={() => handleDeleteApiKey(r)}
                            >
                              <Button
                                size="small"
                                type="link"
                                danger
                                className="px-1"
                                icon={<DeleteOutlined />}
                              />
                            </Popconfirm>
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
                              <Tag color={MQ_BROKER_META[r.brokerType].color} className="m-0 text-[10px]">
                                {MQ_BROKER_META[r.brokerType].label}
                              </Tag>
                              {r.vhostOrNamespace && (
                                <span className="text-[11px] font-mono text-gray-400">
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
                            <Tag className="m-0 text-[11px] font-mono">{r.authType}</Tag>
                            {r.username && (
                              <div className="text-[11px] text-gray-400 mt-0.5">{r.username}</div>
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
                          return <Tag color={cnt > 0 ? 'purple' : 'default'} className="m-0">{cnt} 个订阅</Tag>;
                        },
                      },
                      {
                        title: '连通性测试',
                        key: 'test',
                        width: 150,
                        render: (_, r) => (
                          <div className="leading-tight">
                            {r.lastTestStatus === 'OK' ? (
                              <Tag icon={<CheckCircleOutlined />} color="success" className="m-0 text-[11px]">
                                连通正常
                              </Tag>
                            ) : r.lastTestStatus === 'FAIL' ? (
                              <Tag icon={<CloseCircleOutlined />} color="error" className="m-0 text-[11px]">
                                连接异常
                              </Tag>
                            ) : (
                              <Tag className="m-0 text-[11px]">未测试</Tag>
                            )}
                            {r.lastTestAt && (
                              <div className="text-[10px] text-gray-400 mt-0.5">{r.lastTestAt}</div>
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
                          <Switch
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
                        width: 190,
                        fixed: 'right',
                        render: (_, r) => (
                          <Space size={4}>
                            <Button
                              size="small"
                              type="link"
                              className="px-1"
                              icon={<ApiOutlined />}
                              onClick={() => handleTestMqConnector(r)}
                            >
                              测试
                            </Button>
                            <Button
                              size="small"
                              type="link"
                              className="px-1"
                              icon={<EditOutlined />}
                              onClick={() => {
                                setEditingMqConnector(r);
                                setMqModalOpen(true);
                              }}
                            >
                              编辑
                            </Button>
                            <Popconfirm
                              title={`确认删除 MQ 连接器「${r.name}」？`}
                              onConfirm={() => handleDeleteMqConnector(r)}
                            >
                              <Button
                                size="small"
                                type="link"
                                danger
                                className="px-1"
                                icon={<DeleteOutlined />}
                              />
                            </Popconfirm>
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

      {/* 订阅数据预览与 Web API 鉴权沙箱抽屉 */}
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
