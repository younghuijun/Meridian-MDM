import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  DatePicker,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  EyeOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { MODEL_META } from '../data/mdmStore';
import type {
  ImportBatch,
  MdmVersion,
  ModelKey,
  ModelMeta,
  PushTarget,
  SubscriptionView,
} from '../types';
import { integrationApi, type BatchQueryParams } from '../api/integrationApi';
import { IMPORT_METHOD_META, ImportWizardModal } from './integration/ImportWizardModal';
import { StagingDetailDrawer } from './integration/StagingDetailDrawer';

const { Text } = Typography;

const BATCH_STATUS_META: Record<string, { color: string; text: string }> = {
  PENDING: { color: 'default', text: '待处理' },
  AWAITING_DATA: { color: 'gold', text: '待写入暂存表' },
  VALIDATING: { color: 'processing', text: '校验中' },
  STAGED: { color: 'cyan', text: '已暂存' },
  VALIDATED: { color: 'blue', text: '已预检' },
  HAS_ERRORS: { color: 'error', text: '存在错误' },
  PARTIAL_MERGED: { color: 'warning', text: '部分合并' },
  MERGED: { color: 'success', text: '已合并入库' },
};

interface IntegrationModuleProps {
  models?: Record<string, ModelMeta>;
  modelKey: ModelKey;
  versions?: MdmVersion[];
  currentVersion?: MdmVersion;
  batches: ImportBatch[];
  onUpdateBatches: (batches: ImportBatch[]) => void;
  subscriptions: SubscriptionView[];
  onUpdateSubscriptions: (subs: SubscriptionView[]) => void;
  pushTargets: PushTarget[];
  onUpdatePushTargets: (targets: PushTarget[]) => void;
  onReloadIntegration?: () => Promise<void>;
  onDataMerged?: () => void;
}

export const IntegrationModule: React.FC<IntegrationModuleProps> = ({
  models,
  modelKey,
  versions = [],
  currentVersion,
  batches,
  onUpdateBatches,
  subscriptions,
  onUpdateSubscriptions,
  pushTargets,
  onUpdatePushTargets,
  onReloadIntegration,
  onDataMerged,
}) => {
  const modelMap = models || MODEL_META;
  const model = modelMap[modelKey] || Object.values(modelMap)[0] || MODEL_META.Product;

  const [wizardOpen, setWizardOpen] = useState(false);
  const [resumeBatch, setResumeBatch] = useState<ImportBatch | null>(null);
  const [detailBatch, setDetailBatch] = useState<ImportBatch | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [displayedBatches, setDisplayedBatches] = useState<ImportBatch[]>(batches);

  // 导入批次筛选条件
  const [filterKeyword, setFilterKeyword] = useState('');
  const [filterModelKey, setFilterModelKey] = useState<string | undefined>(undefined);
  const [filterEntityKey, setFilterEntityKey] = useState<string | undefined>(undefined);
  const [filterMethod, setFilterMethod] = useState<string | undefined>(undefined);
  const [filterStatus, setFilterStatus] = useState<string | undefined>(undefined);
  const [filterCreatedBy, setFilterCreatedBy] = useState('');
  const [filterDateRange, setFilterDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);

  const hasActiveBatchFilter = Boolean(
    filterKeyword.trim() ||
      filterModelKey ||
      filterEntityKey ||
      filterMethod ||
      filterStatus ||
      filterCreatedBy.trim() ||
      (filterDateRange && (filterDateRange[0] || filterDateRange[1]))
  );

  const filterEntityOptions = useMemo(() => {
    if (filterModelKey && modelMap[filterModelKey]) {
      return modelMap[filterModelKey].entities.map((e) => ({
        label: `${e.cnName.split(' (')[0]} (${e.entityKey})`,
        value: e.entityKey,
      }));
    }
    const seen = new Set<string>();
    const opts: { label: string; value: string }[] = [];
    Object.values(modelMap).forEach((m) => {
      m.entities.forEach((e) => {
        if (!seen.has(e.entityKey)) {
          seen.add(e.entityKey);
          opts.push({ label: `${e.cnName.split(' (')[0]} (${e.entityKey})`, value: e.entityKey });
        }
      });
    });
    return opts;
  }, [filterModelKey, modelMap]);

  const buildBatchQueryParams = useCallback(
    (override?: Partial<BatchQueryParams> & { dateRange?: [Dayjs | null, Dayjs | null] | null }): BatchQueryParams => {
      const range = override && 'dateRange' in override ? override.dateRange : filterDateRange;
      const mKey = override && 'modelKey' in override ? override.modelKey : filterModelKey;
      const eKey = override && 'targetEntity' in override ? override.targetEntity : filterEntityKey;
      const method = override && 'importMethod' in override ? override.importMethod : filterMethod;
      const st = override && 'status' in override ? override.status : filterStatus;
      const kw = override && 'keyword' in override ? override.keyword : filterKeyword.trim();
      const cb = override && 'createdBy' in override ? override.createdBy : filterCreatedBy.trim();
      return {
        modelKey: mKey || undefined,
        targetEntity: eKey || undefined,
        importMethod: method || undefined,
        status: st || undefined,
        keyword: kw || undefined,
        createdBy: cb || undefined,
        startTime: range?.[0] ? range[0].format('YYYY-MM-DD') : undefined,
        endTime: range?.[1] ? range[1].format('YYYY-MM-DD') : undefined,
      };
    },
    [
      filterDateRange,
      filterModelKey,
      filterEntityKey,
      filterMethod,
      filterStatus,
      filterKeyword,
      filterCreatedBy,
    ]
  );

  const fetchFilteredBatches = useCallback(
    async (override?: Partial<BatchQueryParams> & { dateRange?: [Dayjs | null, Dayjs | null] | null }) => {
      const params = buildBatchQueryParams(override);
      setBatchesLoading(true);
      try {
        const list = await integrationApi.listBatches(params);
        setDisplayedBatches(list);
        const isUnfiltered = !Object.values(params).some((v) => v !== undefined && v !== '');
        if (isUnfiltered) {
          onUpdateBatches(list);
        }
      } catch (err: any) {
        message.error(`筛选导入批次失败: ${err?.message || '未知错误'}`);
      } finally {
        setBatchesLoading(false);
      }
    },
    [buildBatchQueryParams, onUpdateBatches]
  );

  useEffect(() => {
    if (!hasActiveBatchFilter) {
      setDisplayedBatches(batches);
    }
  }, [batches, hasActiveBatchFilter]);

  const handleResetBatchFilters = () => {
    setFilterKeyword('');
    setFilterModelKey(undefined);
    setFilterEntityKey(undefined);
    setFilterMethod(undefined);
    setFilterStatus(undefined);
    setFilterCreatedBy('');
    setFilterDateRange(null);
    fetchFilteredBatches({
      modelKey: undefined,
      targetEntity: undefined,
      importMethod: undefined,
      status: undefined,
      keyword: undefined,
      createdBy: undefined,
      dateRange: null,
    });
  };

  const [subModalOpen, setSubModalOpen] = useState(false);
  const [subSubmitting, setSubSubmitting] = useState(false);
  const [subForm] = Form.useForm();
  const [subEntityKey, setSubEntityKey] = useState<string>(model.entities[0]?.entityKey || '');
  const [previewData, setPreviewData] = useState<{
    viewCode: string;
    viewName: string;
    versionFlag: string;
    resolvedVersionId: string;
    total: number;
    records: Record<string, any>[];
  } | null>(null);

  const selectedSubEntity = useMemo(
    () => model.entities.find((e) => e.entityKey === subEntityKey) || model.entities[0],
    [model, subEntityKey]
  );

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        onReloadIntegration ? onReloadIntegration() : Promise.resolve(),
        hasActiveBatchFilter ? fetchFilteredBatches() : Promise.resolve(),
      ]);
      message.success('已同步最新批次、订阅视图与推送状态');
    } catch (err: any) {
      message.error(`刷新失败: ${err?.message || '未知错误'}`);
    } finally {
      setRefreshing(false);
    }
  };

  const handleBatchUpdated = (updated: ImportBatch, merged: boolean) => {
    const exists = batches.some((b) => b.id === updated.id);
    onUpdateBatches(
      exists ? batches.map((b) => (b.id === updated.id ? updated : b)) : [updated, ...batches]
    );
    if (hasActiveBatchFilter) {
      fetchFilteredBatches();
    } else {
      setDisplayedBatches((prev) => {
        const hit = prev.some((b) => b.id === updated.id);
        return hit ? prev.map((b) => (b.id === updated.id ? updated : b)) : [updated, ...prev];
      });
    }
    if (detailBatch?.id === updated.id) {
      setDetailBatch(updated);
    }
    if (merged) {
      onDataMerged?.();
    }
  };

  const handleQuickMerge = async (batch: ImportBatch) => {
    setBusyId(batch.id);
    try {
      const updated = await integrationApi.mergeBatch(batch.id, '张明远', true);
      handleBatchUpdated(updated, true);
      message.success(`批次 ${updated.batchNo} 合并完成（已合并 ${updated.mergedCount ?? updated.successCount} 条）`);
    } catch (err: any) {
      message.error(`合并入库失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBatch = async (batch: ImportBatch) => {
    setBusyId(batch.id);
    try {
      await integrationApi.deleteBatch(batch.id);
      onUpdateBatches(batches.filter((b) => b.id !== batch.id));
      setDisplayedBatches((prev) => prev.filter((b) => b.id !== batch.id));
      if (detailBatch?.id === batch.id) setDetailBatch(null);
      message.success(`已删除暂存批次 ${batch.batchNo}`);
    } catch (err: any) {
      message.error(`删除批次失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateSub = async () => {
    const vals = await subForm.validateFields();
    setSubSubmitting(true);
    try {
      const created = await integrationApi.saveSubscriptionView({
        name: vals.name,
        viewCode: vals.viewCode,
        modelKey,
        entityKey: vals.entityKey,
        versionFlag: vals.versionFlag,
        fields: vals.fields || ['Code', 'Name'],
        rowFilter: vals.rowFilter || 'is_deleted = false',
        maskedFields: vals.maskedFields || [],
        subscribers: ['外部订阅应用'],
        status: 'Active',
      });
      onUpdateSubscriptions([created, ...subscriptions.filter((s) => s.id !== created.id)]);
      setSubModalOpen(false);
      subForm.resetFields();
      message.success(`订阅视图 ${created.viewCode} 已创建并生效`);
    } catch (err: any) {
      message.error(`创建订阅视图失败: ${err?.message || '未知错误'}`);
    } finally {
      setSubSubmitting(false);
    }
  };

  const handleConsumeView = async (view: SubscriptionView) => {
    setBusyId(view.id);
    try {
      const res = await integrationApi.consumeView(view.viewCode);
      setPreviewData(res);
    } catch (err: any) {
      message.error(`读取订阅视图失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleTriggerPush = async (target: PushTarget) => {
    setBusyId(target.id);
    try {
      const updated = await integrationApi.triggerPush(target.id);
      onUpdatePushTargets(pushTargets.map((t) => (t.id === target.id ? updated : t)));
      message.success(`已向 ${target.name} 推送 ${updated.lastCount} 条主数据`);
    } catch (err: any) {
      message.error(`推送失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mdm-card p-3 h-full overflow-y-auto">
      <Tabs
        tabBarExtraContent={
          <Button size="small" icon={<ReloadOutlined spin={refreshing} />} onClick={handleRefreshAll}>
            刷新数据
          </Button>
        }
        items={[
          {
            key: 'batches',
            label: `数据导入 (${displayedBatches.length})`,
            icon: <CloudUploadOutlined />,
            children: (
              <div>
                <div className="flex justify-between items-center mb-3">
                  <Text type="secondary" className="text-xs">
                    统一管理 Excel 文件上传、API（待实现）与 ETL 暂存表导入批次，支持 L1+L3 预校验、在线修正与合并入库
                  </Text>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      setResumeBatch(null);
                      setWizardOpen(true);
                    }}
                  >
                    新建数据导入
                  </Button>
                </div>
                <div className="mb-3 p-2.5 bg-gray-50 border border-gray-200 rounded flex flex-wrap items-center gap-2">
                  <Input
                    size="small"
                    allowClear
                    prefix={<SearchOutlined className="text-gray-400" />}
                    placeholder="搜索批次号 / 文件名 / 创建人"
                    style={{ width: 230 }}
                    value={filterKeyword}
                    onChange={(e) => setFilterKeyword(e.target.value)}
                    onPressEnter={() => fetchFilteredBatches()}
                  />
                  <Select
                    size="small"
                    allowClear
                    placeholder="全部模型"
                    style={{ width: 150 }}
                    value={filterModelKey}
                    onChange={(val) => {
                      const nextEntity =
                        val && filterEntityKey && !modelMap[val]?.entities.some((e) => e.entityKey === filterEntityKey)
                          ? undefined
                          : filterEntityKey;
                      setFilterModelKey(val);
                      setFilterEntityKey(nextEntity);
                      fetchFilteredBatches({ modelKey: val, targetEntity: nextEntity });
                    }}
                    options={Object.values(modelMap).map((m) => ({
                      label: `${m.cnName.split(' (')[0]} (${m.modelKey})`,
                      value: m.modelKey,
                    }))}
                  />
                  <Select
                    size="small"
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    placeholder="全部实体"
                    style={{ width: 150 }}
                    value={filterEntityKey}
                    onChange={(val) => {
                      setFilterEntityKey(val);
                      fetchFilteredBatches({ targetEntity: val });
                    }}
                    options={filterEntityOptions}
                  />
                  <Select
                    size="small"
                    allowClear
                    placeholder="全部导入方式"
                    style={{ width: 130 }}
                    value={filterMethod}
                    onChange={(val) => {
                      setFilterMethod(val);
                      fetchFilteredBatches({ importMethod: val });
                    }}
                    options={[
                      { label: 'Excel 文件', value: 'EXCEL' },
                      { label: 'API (待实现)', value: 'API' },
                      { label: '暂存表 (Staging)', value: 'STAGING' },
                    ]}
                  />
                  <Select
                    size="small"
                    allowClear
                    placeholder="全部状态"
                    style={{ width: 120 }}
                    value={filterStatus}
                    onChange={(val) => {
                      setFilterStatus(val);
                      fetchFilteredBatches({ status: val });
                    }}
                    options={Object.entries(BATCH_STATUS_META).map(([k, v]) => ({
                      label: v.text,
                      value: k,
                    }))}
                  />
                  <DatePicker.RangePicker
                    size="small"
                    style={{ width: 230 }}
                    placeholder={['创建开始日期', '创建结束日期']}
                    value={filterDateRange}
                    presets={[
                      { label: '今天', value: [dayjs(), dayjs()] },
                      { label: '近 7 天', value: [dayjs().subtract(6, 'day'), dayjs()] },
                      { label: '近 30 天', value: [dayjs().subtract(29, 'day'), dayjs()] },
                    ]}
                    onChange={(val) => {
                      setFilterDateRange(val);
                      fetchFilteredBatches({ dateRange: val });
                    }}
                  />
                  <Input
                    size="small"
                    allowClear
                    placeholder="创建人"
                    style={{ width: 110 }}
                    value={filterCreatedBy}
                    onChange={(e) => setFilterCreatedBy(e.target.value)}
                    onPressEnter={() => fetchFilteredBatches()}
                  />
                  <Space size={6}>
                    <Button
                      size="small"
                      type="primary"
                      icon={<SearchOutlined />}
                      loading={batchesLoading}
                      onClick={() => fetchFilteredBatches()}
                    >
                      查询
                    </Button>
                    <Button size="small" onClick={handleResetBatchFilters} disabled={!hasActiveBatchFilter}>
                      重置
                    </Button>
                  </Space>
                </div>
                <Table<ImportBatch>
                  size="small"
                  rowKey="id"
                  loading={batchesLoading}
                  dataSource={displayedBatches}
                  scroll={{ x: 'max-content' }}
                  pagination={{
                    pageSize: 10,
                    size: 'small',
                    showSizeChanger: true,
                    showTotal: (t) => `共 ${t} 个批次`,
                  }}
                  columns={[
                    {
                      title: '批次号',
                      dataIndex: 'batchNo',
                      width: 175,
                      render: (v, r) => (
                        <a className="font-mono font-semibold" onClick={() => setDetailBatch(r)}>
                          {v}
                        </a>
                      ),
                    },
                    {
                      title: '导入方式',
                      dataIndex: 'importMethod',
                      width: 88,
                      render: (m?: string) => {
                        const meta = IMPORT_METHOD_META[m || 'EXCEL'] || { color: 'blue', text: m || 'Excel' };
                        return (
                          <Tag color={meta.color} className="m-0">
                            {meta.text}
                          </Tag>
                        );
                      },
                    },
                    {
                      title: '模型 / 实体',
                      key: 'me',
                      width: 175,
                      render: (_, r) => (
                        <Space size={4}>
                          <Tag color="geekblue" className="m-0">{r.modelKey}</Tag>
                          <span className="text-xs">{r.targetEntity}</span>
                        </Space>
                      ),
                    },
                    { title: '总行', dataIndex: 'totalCount', width: 62, align: 'right' },
                    {
                      title: '通过 / 告警 / 错误',
                      key: 'counts',
                      width: 150,
                      render: (_, r) => (
                        <Space size={4}>
                          <Tag color="success" className="m-0 font-mono">{r.successCount}</Tag>
                          <Tag color={(r.warningCount || 0) > 0 ? 'warning' : 'default'} className="m-0 font-mono">
                            {r.warningCount || 0}
                          </Tag>
                          <Tag color={r.errorCount > 0 ? 'error' : 'default'} className="m-0 font-mono">
                            {r.errorCount}
                          </Tag>
                        </Space>
                      ),
                    },
                    {
                      title: '状态',
                      dataIndex: 'status',
                      width: 105,
                      render: (s: ImportBatch['status']) => {
                        const m = BATCH_STATUS_META[s] || { color: 'default', text: s };
                        return <Tag color={m.color}>{m.text}</Tag>;
                      },
                    },
                    { title: '创建时间', dataIndex: 'createdAt', width: 155 },
                    {
                      title: '操作',
                      key: 'op',
                      width: 195,
                      render: (_, r) => (
                        <Space size={4}>
                          {r.status === 'AWAITING_DATA' ? (
                            <Button
                              size="small"
                              type="link"
                              className="px-1"
                              onClick={() => {
                                setResumeBatch(r);
                                setWizardOpen(true);
                              }}
                            >
                              继续导入
                            </Button>
                          ) : (
                            <Button size="small" type="link" className="px-1" onClick={() => setDetailBatch(r)}>
                              暂存明细
                            </Button>
                          )}
                          {r.status !== 'MERGED' && r.status !== 'AWAITING_DATA' && (
                            <Button
                              size="small"
                              type="link"
                              className="px-1"
                              loading={busyId === r.id}
                              onClick={() => handleQuickMerge(r)}
                            >
                              合并入库
                            </Button>
                          )}
                          <Popconfirm
                            title="删除暂存批次"
                            description="仅删除暂存记录，不影响已合并入主表的数据。"
                            onConfirm={() => handleDeleteBatch(r)}
                          >
                            <Button size="small" type="link" danger className="px-1" icon={<DeleteOutlined />} />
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
              <div className="flex flex-col gap-4">
                <Card
                  size="small"
                  title="订阅视图构建器 (Subscription Views)"
                  extra={
                    <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setSubModalOpen(true)}>
                      新建订阅视图
                    </Button>
                  }
                >
                  <Table<SubscriptionView>
                    size="small"
                    rowKey="id"
                    pagination={false}
                    dataSource={subscriptions}
                    columns={[
                      { title: '视图名称', dataIndex: 'name', width: 180 },
                      {
                        title: '物理视图名',
                        dataIndex: 'viewCode',
                        width: 210,
                        render: (v) => <code className="text-xs">{v}</code>,
                      },
                      { title: '模型 / 实体', key: 'me', width: 150, render: (_, r) => `${r.modelKey}.${r.entityKey}` },
                      {
                        title: '绑定标记',
                        dataIndex: 'versionFlag',
                        width: 100,
                        render: (v) => <Tag color="geekblue">{v}</Tag>,
                      },
                      {
                        title: '脱敏字段',
                        dataIndex: 'maskedFields',
                        width: 140,
                        render: (arr: string[] = []) =>
                          arr.length ? arr.map((f) => <Tag key={f} color="magenta">{f}</Tag>) : '-',
                      },
                      {
                        title: '状态',
                        dataIndex: 'status',
                        width: 85,
                        render: (s) => <Badge status={s === 'Active' ? 'success' : 'default'} text={s} />,
                      },
                      {
                        title: '消费测试',
                        key: 'consume',
                        width: 100,
                        render: (_, r) => (
                          <Button
                            size="small"
                            icon={<EyeOutlined />}
                            loading={busyId === r.id}
                            onClick={() => handleConsumeView(r)}
                          >
                            预览数据
                          </Button>
                        ),
                      },
                    ]}
                  />
                </Card>

                <Card size="small" title="外部系统推送监控 (Downstream Delivery)">
                  <Table<PushTarget>
                    size="small"
                    rowKey="id"
                    pagination={false}
                    dataSource={pushTargets}
                    columns={[
                      { title: '下游系统', dataIndex: 'name', width: 180 },
                      { title: '类型', dataIndex: 'systemType', width: 90, render: (v) => <Tag>{v}</Tag> },
                      { title: '协议', dataIndex: 'protocol', width: 110 },
                      { title: '推送频率', dataIndex: 'frequency', width: 100 },
                      {
                        title: '最近状态',
                        dataIndex: 'lastStatus',
                        width: 100,
                        render: (s) => (
                          <Tag color={s === 'SUCCESS' ? 'success' : s === 'DELAYED' ? 'warning' : 'error'}>
                            {s === 'SUCCESS' ? '正常' : s === 'DELAYED' ? '延迟' : '失败'}
                          </Tag>
                        ),
                      },
                      { title: '最近推送时间', dataIndex: 'lastPushTime', width: 160 },
                      { title: '条数', dataIndex: 'lastCount', width: 70, align: 'right' },
                      {
                        title: '操作',
                        key: 'act',
                        width: 100,
                        render: (_, r) => (
                          <Button
                            size="small"
                            icon={<SyncOutlined />}
                            loading={busyId === r.id}
                            onClick={() => handleTriggerPush(r)}
                          >
                            立即推送
                          </Button>
                        ),
                      },
                    ]}
                  />
                </Card>
              </div>
            ),
          },
        ]}
      />

      <ImportWizardModal
        open={wizardOpen}
        onClose={() => {
          setWizardOpen(false);
          setResumeBatch(null);
        }}
        models={modelMap}
        defaultModelKey={modelKey}
        versions={versions}
        currentVersion={currentVersion}
        resumeBatch={resumeBatch}
        onCompleted={handleBatchUpdated}
      />

      <StagingDetailDrawer
        open={!!detailBatch}
        batch={detailBatch}
        onClose={() => setDetailBatch(null)}
        models={modelMap}
        onBatchUpdated={handleBatchUpdated}
      />

      <Modal
        title="新建主数据订阅视图 (Subscription View)"
        open={subModalOpen}
        confirmLoading={subSubmitting}
        onCancel={() => setSubModalOpen(false)}
        onOk={handleCreateSub}
        width={580}
      >
        <Form form={subForm} layout="vertical" size="small">
          <Form.Item name="name" label="订阅视图名称" rules={[{ required: true }]}>
            <Input placeholder="如 ERP 核心物料发布视图" />
          </Form.Item>
          <Form.Item name="viewCode" label="物理视图编码" rules={[{ required: true }]}>
            <Input placeholder="如 viw_mdm_product_erp" className="font-mono" />
          </Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="entityKey" label="源主数据实体" initialValue={model.entities[0]?.entityKey}>
              <Select
                onChange={(v) => setSubEntityKey(v)}
                options={model.entities.map((e) => ({ label: e.cnName, value: e.entityKey }))}
              />
            </Form.Item>
            <Form.Item name="versionFlag" label="绑定版本标记 (Flag)" initialValue="Current">
              <Select
                options={[
                  { label: 'Current (当前发布版)', value: 'Current' },
                  { label: 'Previous (上一归档版)', value: 'Previous' },
                  { label: 'Draft (最新草稿版)', value: 'Draft' },
                ]}
              />
            </Form.Item>
          </div>
          <Form.Item name="fields" label="对外暴露字段" initialValue={['Code', 'Name']}>
            <Checkbox.Group
              options={(selectedSubEntity?.attributes || []).slice(0, 12).map((a) => ({
                label: `${a.label || a.name} (${a.name})`,
                value: a.name,
              }))}
            />
          </Form.Item>
          <Form.Item name="maskedFields" label="敏感脱敏字段">
            <Select
              mode="multiple"
              placeholder="选择需要脱敏输出的字段"
              options={(selectedSubEntity?.attributes || []).map((a) => ({
                label: `${a.label || a.name} (${a.name})`,
                value: a.name,
              }))}
            />
          </Form.Item>
          <Form.Item name="rowFilter" label="行级过滤条件" initialValue="is_deleted = false">
            <Input className="font-mono" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={!!previewData}
        onCancel={() => setPreviewData(null)}
        footer={null}
        width={780}
        title={`订阅视图消费预览：${previewData?.viewCode || ''}`}
      >
        {previewData && (
          <div className="space-y-2">
            <div className="text-xs text-gray-500">
              视图：{previewData.viewName} · 绑定标记：{previewData.versionFlag} · 解析版本：{previewData.resolvedVersionId} · 共 {previewData.total} 条
            </div>
            <pre className="bg-slate-900 text-slate-100 p-3 rounded text-xs overflow-auto max-h-96">
              {JSON.stringify(previewData.records.slice(0, 20), null, 2)}
            </pre>
          </div>
        )}
      </Modal>
    </div>
  );
};
