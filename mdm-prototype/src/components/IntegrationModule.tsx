import React, { useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Col,
  Form,
  Input,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  FileExcelOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  SearchOutlined,
  SyncOutlined,
  TableOutlined,
} from '@ant-design/icons';
import { INITIAL_ETL_STAGING_POOL, MODEL_META } from '../data/mdmStore';
import type {
  BusinessRule,
  EtlPendingBatch,
  ImportBatch,
  MdmVersion,
  MemberRecord,
  ModelKey,
  ModelMeta,
  PushTarget,
  SubscriptionView,
  TransactionRecord,
} from '../types';
import { BATCH_STATUS_META } from '../utils/importEngine';
import { ImportWizardModal } from './integration/ImportWizardModal';
import { StagingDetailDrawer } from './integration/StagingDetailDrawer';

const { Text } = Typography;

interface IntegrationModuleProps {
  models?: Record<string, ModelMeta>;
  modelKey: ModelKey;
  versions?: MdmVersion[];
  currentVersion?: MdmVersion;
  dataMap?: Record<ModelKey, Record<string, MemberRecord[]>>;
  rules?: BusinessRule[];
  onUpdateEntityData?: (mKey: ModelKey, eKey: string, records: MemberRecord[]) => void;
  onAddTransactions?: (txs: TransactionRecord[]) => void;
  batches: ImportBatch[];
  onUpdateBatches: (batches: ImportBatch[]) => void;
  subscriptions: SubscriptionView[];
  onUpdateSubscriptions: (subs: SubscriptionView[]) => void;
  pushTargets: PushTarget[];
  onUpdatePushTargets: (targets: PushTarget[]) => void;
}

export const IntegrationModule: React.FC<IntegrationModuleProps> = ({
  models,
  modelKey,
  versions = [],
  currentVersion,
  dataMap = {},
  rules = [],
  onUpdateEntityData,
  onAddTransactions,
  batches,
  onUpdateBatches,
  subscriptions,
  onUpdateSubscriptions,
  pushTargets,
  onUpdatePushTargets,
}) => {
  const resolvedModels = models && Object.keys(models).length > 0 ? models : MODEL_META;
  const model = resolvedModels[modelKey] || Object.values(resolvedModels)[0] || MODEL_META.Product;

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

  // 订阅视图弹窗
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [subForm] = Form.useForm();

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

  const handleCreateSub = async () => {
    const vals = await subForm.validateFields();
    const newSub: SubscriptionView = {
      id: `sub-${Date.now()}`,
      name: vals.name,
      viewCode: vals.viewCode,
      modelKey,
      entityKey: vals.entityKey,
      versionFlag: vals.versionFlag,
      fields: vals.fields || ['Code', 'Name'],
      rowFilter: vals.rowFilter || 'isDeleted = false',
      maskedFields: vals.maskedFields || [],
      subscribers: ['外部订阅应用'],
      status: 'Active',
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    onUpdateSubscriptions([newSub, ...subscriptions]);
    setSubModalOpen(false);
    subForm.resetFields();
    message.success(`订阅视图 ${newSub.viewCode} 已创建并生效`);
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
                      { title: '视图名称', dataIndex: 'name', width: 190 },
                      { title: '物理视图名', dataIndex: 'viewCode', width: 220, render: (v) => <code className="text-xs">{v}</code> },
                      { title: '模型 / 实体', key: 'me', width: 160, render: (_, r) => `${r.modelKey}.${r.entityKey}` },
                      { title: '绑定标记', dataIndex: 'versionFlag', width: 100, render: (v) => <Tag color="geekblue">{v}</Tag> },
                      { title: '脱敏字段', dataIndex: 'maskedFields', width: 140, render: (arr: string[]) => (arr.length ? arr.map((f) => <Tag key={f} color="magenta">{f}</Tag>) : '-') },
                      { title: '状态', dataIndex: 'status', width: 85, render: (s) => <Badge status={s === 'Active' ? 'success' : 'default'} text={s} /> },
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
                      {
                        title: '操作',
                        key: 'act',
                        width: 100,
                        render: (_, r) => (
                          <Button
                            size="small"
                            icon={<SyncOutlined />}
                            onClick={() => {
                              onUpdatePushTargets(
                                pushTargets.map((t) =>
                                  t.id === r.id
                                    ? { ...t, lastStatus: 'SUCCESS', lastPushTime: new Date().toISOString().slice(0, 19).replace('T', ' '), lastCount: 505 }
                                    : t
                                )
                              );
                              message.success(`已向 ${r.name} 重新推送主数据`);
                            }}
                          >
                            重试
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

      {/* 新建订阅视图 Modal */}
      <Modal title="新建数据订阅视图" open={subModalOpen} onCancel={() => setSubModalOpen(false)} onOk={handleCreateSub}>
        <Form form={subForm} layout="vertical" size="small">
          <Form.Item name="name" label="订阅视图名称" rules={[{ required: true }]}>
            <Input placeholder="如 BI 销售分析标准产品视图" />
          </Form.Item>
          <Form.Item name="viewCode" label="物理视图标识" rules={[{ required: true }]}>
            <Input placeholder="如 vw_mdm_prd_bi" />
          </Form.Item>
          <Form.Item name="entityKey" label="源实体" initialValue={model.entities[0]?.key}>
            <Select options={model.entities.map((e) => ({ label: e.cnName, value: e.key }))} />
          </Form.Item>
          <Form.Item name="versionFlag" label="绑定版本标记" initialValue="Current">
            <Select options={[{ label: 'Current', value: 'Current' }, { label: '2026_Q1_Audited', value: '2026_Q1_Audited' }]} />
          </Form.Item>
          <Form.Item name="fields" label="输出字段" initialValue={['Code', 'Name']}>
            <Select mode="multiple" options={(model.entities[0]?.attributes || []).map((a) => ({ label: `${a.label} (${a.name})`, value: a.name }))} />
          </Form.Item>
          <Form.Item name="rowFilter" label="行级过滤条件" initialValue="isDeleted = false">
            <Input />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
