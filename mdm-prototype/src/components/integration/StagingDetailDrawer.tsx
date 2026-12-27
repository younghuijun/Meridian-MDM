import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Col,
  Descriptions,
  Drawer,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  CopyOutlined,
  DatabaseOutlined,
  EditOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import type {
  BusinessRule,
  ImportBatch,
  ImportType,
  MemberRecord,
  ModelKey,
  ModelMeta,
  StagingRow,
  TransactionRecord,
} from '../../types';
import {
  BATCH_STATUS_META,
  IMPORT_TYPE_META,
  RESOLVED_ACTION_META,
  STAGING_STATUS_META,
  executeBatchMerge,
  generateStagingTableDdl,
  summarizeStagingRows,
  validateStagingRows,
} from '../../utils/importEngine';

const { Text } = Typography;

interface StagingDetailDrawerProps {
  open: boolean;
  batch: ImportBatch | null;
  onClose: () => void;
  models: Record<string, ModelMeta>;
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
  rules: BusinessRule[];
  onUpdateBatch: (payload: {
    batch: ImportBatch;
    updatedRecords?: MemberRecord[];
    newTransactions?: TransactionRecord[];
  }) => void;
}

export const StagingDetailDrawer: React.FC<StagingDetailDrawerProps> = ({
  open,
  batch,
  onClose,
  models,
  dataMap,
  rules,
  onUpdateBatch,
}) => {
  const [rows, setRows] = useState<StagingRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [editingRow, setEditingRow] = useState<StagingRow | null>(null);
  const [editForm] = Form.useForm();

  const modelMeta = batch ? models[batch.modelKey] : undefined;
  const entityMeta = modelMeta?.entities.find((e) => e.key === batch?.targetEntity);
  const existingRecords = useMemo(
    () => (batch ? dataMap[batch.modelKey]?.[batch.targetEntity] || [] : []),
    [dataMap, batch]
  );

  useEffect(() => {
    if (open && batch) {
      setRows(batch.stagingRows || []);
      setStatusFilter('ALL');
    }
  }, [open, batch]);

  if (!batch) return null;

  const persistBatchRows = (nextRows: StagingRow[]) => {
    const sum = summarizeStagingRows(nextRows);
    const nextStatus =
      sum.errorCount === 0 && sum.mergedCount === sum.totalCount && sum.totalCount > 0
        ? 'MERGED'
        : sum.errorCount > 0
          ? sum.mergedCount > 0
            ? 'PARTIAL_MERGED'
            : 'HAS_ERRORS'
          : sum.mergedCount > 0
            ? 'PARTIAL_MERGED'
            : 'VALIDATED';
    const updatedBatch: ImportBatch = {
      ...batch,
      totalCount: sum.totalCount,
      successCount: sum.validCount + sum.warningCount + sum.mergedCount,
      warningCount: sum.warningCount,
      errorCount: sum.errorCount,
      skippedCount: sum.skippedCount,
      mergedCount: sum.mergedCount,
      createCount: sum.createCount,
      updateCount: sum.updateCount,
      deleteCount: sum.deleteCount,
      status: nextStatus,
      stagingRows: nextRows,
    };
    onUpdateBatch({ batch: updatedBatch });
  };

  const revalidateAll = (sourceRows: StagingRow[]) => {
    if (!modelMeta || !entityMeta) return sourceRows;
    const res = validateStagingRows({
      rows: sourceRows,
      modelKey: modelMeta.key,
      modelMeta,
      entityMeta,
      dataMap,
      rules,
    });
    setRows(res.rows);
    persistBatchRows(res.rows);
    return res.rows;
  };

  const handleMergePending = () => {
    if (!modelMeta || !entityMeta) return;
    const validated = revalidateAll(rows);
    const mergeRes = executeBatchMerge({
      batchId: batch.batchNo,
      rows: validated,
      existingRecords,
      entityMeta,
      strategy: 'SKIP_ERRORS',
      applyAutoFill: true,
      operator: '张明远 (当前用户)',
    });
    setRows(mergeRes.updatedStagingRows);
    const sum = summarizeStagingRows(mergeRes.updatedStagingRows);
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
    onUpdateBatch({
      batch: {
        ...batch,
        totalCount: sum.totalCount,
        successCount: sum.mergedCount + sum.validCount + sum.warningCount,
        warningCount: sum.warningCount,
        errorCount: sum.errorCount,
        skippedCount: sum.skippedCount,
        mergedCount: sum.mergedCount,
        status: mergeRes.batchStatus,
        mergedAt: nowStr,
        stagingRows: mergeRes.updatedStagingRows,
      },
      updatedRecords: mergeRes.updatedRecords,
      newTransactions: mergeRes.newTransactions,
    });
    message.success(
      `批次 ${batch.batchNo} 合并完成：新增 ${mergeRes.mergedCreateCount}、修改 ${mergeRes.mergedUpdateCount}、软删除 ${mergeRes.mergedDeleteCount}`
    );
  };

  const handleSaveEdit = async () => {
    if (!editingRow) return;
    const vals = await editForm.validateFields();
    const { importType, ...rest } = vals;
    const next = rows.map((r) =>
      r.id === editingRow.id
        ? {
            ...r,
            importType: importType as ImportType,
            code: String(rest.Code ?? '').trim(),
            name: String(rest.Name ?? '').trim(),
            payload: rest,
            manualSkipped: false,
          }
        : r
    );
    revalidateAll(next);
    setEditingRow(null);
    message.success(`第 ${editingRow.rowNo} 行已更新并重新校验`);
  };

  const filteredRows = rows.filter((r) => statusFilter === 'ALL' || r.importStatus === statusFilter);
  const canMerge = rows.some(
    (r) => !r.manualSkipped && (r.importStatus === 'VALID' || r.importStatus === 'WARN' || r.importStatus === 'PENDING')
  );

  return (
    <>
      <Drawer
        width={980}
        open={open}
        onClose={onClose}
        title={
          <Space size={8}>
            <DatabaseOutlined />
            <span>暂存表明细</span>
            <Tag color="cyan" className="font-mono">
              {batch.stagingTableName}
            </Tag>
            <Tag color="geekblue" className="font-mono">
              batch_id: {batch.batchNo}
            </Tag>
          </Space>
        }
        extra={
          <Space>
            <Button
              size="small"
              icon={<SyncOutlined />}
              disabled={rows.length === 0}
              onClick={() => {
                revalidateAll(rows);
                message.success('已完成业务规则重新预校验');
              }}
            >
              重新校验
            </Button>
            <Button
              size="small"
              type="primary"
              icon={<CheckCircleOutlined />}
              disabled={!canMerge}
              onClick={handleMergePending}
            >
              合并通过行入库
            </Button>
          </Space>
        }
      >
        <Descriptions size="small" bordered column={3} className="mb-3">
          <Descriptions.Item label="batch_id">
            <span className="font-mono font-semibold">{batch.batchNo}</span>
          </Descriptions.Item>
          <Descriptions.Item label="导入方式">
            <Tag color={batch.importMethod === 'FILE' ? 'blue' : 'purple'}>
              {batch.importMethod === 'FILE' ? '附件导入' : 'ETL 导入'}
            </Tag>
            <span className="text-xs text-gray-500">{batch.sourceSystem}</span>
          </Descriptions.Item>
          <Descriptions.Item label="批次状态">
            <Tag color={BATCH_STATUS_META[batch.status].color}>
              {BATCH_STATUS_META[batch.status].label}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label="目标模型 / 实体">
            {batch.modelKey}.{batch.targetEntity}
          </Descriptions.Item>
          <Descriptions.Item label="目标版本">{batch.versionName || 'VERSION_1'}</Descriptions.Item>
          <Descriptions.Item label="创建时间">{batch.createdAt}</Descriptions.Item>
        </Descriptions>

        <Tabs
          items={[
            {
              key: 'rows',
              label: `暂存行明细 (${rows.length})`,
              children: (
                <div>
                  {rows.length === 0 ? (
                    <Alert
                      type="info"
                      showIcon
                      message="该历史批次的暂存行已归档清理（共入库 "
                      description={`总计 ${batch.totalCount} 条记录，其中新增 ${batch.createCount ?? 0}、修改 ${batch.updateCount ?? 0}、软删除 ${batch.deleteCount ?? 0}。`}
                    />
                  ) : (
                    <>
                      <div className="flex justify-between items-center mb-2">
                        <Select
                          size="small"
                          style={{ width: 160 }}
                          value={statusFilter}
                          onChange={setStatusFilter}
                          options={[
                            { label: '全部状态', value: 'ALL' },
                            { label: '阻断异常 (ERROR)', value: 'ERROR' },
                            { label: '通过含告警 (WARN)', value: 'WARN' },
                            { label: '校验通过 (VALID)', value: 'VALID' },
                            { label: '已入库 (MERGED)', value: 'MERGED' },
                            { label: '已跳过 (SKIPPED)', value: 'SKIPPED' },
                          ]}
                        />
                        <Text type="secondary" className="text-xs">
                          修改异常行后会自动按 L1 + L3 业务规则重验，无阻断后可点击右上角「合并通过行入库」
                        </Text>
                      </div>
                      <Table<StagingRow>
                        size="small"
                        rowKey="id"
                        pagination={{ pageSize: 8 }}
                        scroll={{ x: 860 }}
                        dataSource={filteredRows}
                        columns={[
                          { title: '行号', dataIndex: 'rowNo', width: 52 },
                          {
                            title: 'import_type',
                            dataIndex: 'importType',
                            width: 110,
                            render: (t: ImportType) => (
                              <Tag color={IMPORT_TYPE_META[t].color}>{IMPORT_TYPE_META[t].shortLabel}</Tag>
                            ),
                          },
                          {
                            title: '判定动作',
                            dataIndex: 'resolvedAction',
                            width: 90,
                            render: (act) =>
                              act ? (
                                <Tag color={RESOLVED_ACTION_META[act as keyof typeof RESOLVED_ACTION_META].color}>
                                  {RESOLVED_ACTION_META[act as keyof typeof RESOLVED_ACTION_META].label}
                                </Tag>
                              ) : (
                                '-'
                              ),
                          },
                          {
                            title: '编码 (Code)',
                            dataIndex: 'code',
                            width: 135,
                            render: (v) => <span className="font-mono">{v || '(空)'}</span>,
                          },
                          { title: '名称 (Name)', dataIndex: 'name', width: 155, ellipsis: true },
                          {
                            title: '状态',
                            dataIndex: 'importStatus',
                            width: 105,
                            render: (s: StagingRow['importStatus']) => (
                              <Tooltip title={STAGING_STATUS_META[s].desc}>
                                <Tag color={STAGING_STATUS_META[s].color}>{STAGING_STATUS_META[s].label}</Tag>
                              </Tooltip>
                            ),
                          },
                          {
                            title: '错误 / 告警明细',
                            key: 'err',
                            render: (_, r) => (
                              <div className="text-xs space-y-0.5">
                                {r.errorMessages.map((m, i) => (
                                  <div key={i} className="text-red-600">
                                    • {m}
                                  </div>
                                ))}
                                {r.warningMessages.map((m, i) => (
                                  <div key={i} className="text-amber-600">
                                    • [告警] {m}
                                  </div>
                                ))}
                                {!r.errorMessages.length && !r.warningMessages.length && (
                                  <span className="text-green-600">正常</span>
                                )}
                              </div>
                            ),
                          },
                          {
                            title: '操作',
                            key: 'op',
                            width: 110,
                            fixed: 'right',
                            render: (_, r) =>
                              r.importStatus === 'MERGED' ? (
                                <Text type="secondary" className="text-xs">
                                  已入库
                                </Text>
                              ) : (
                                <Space size={4}>
                                  <Button
                                    size="small"
                                    type="link"
                                    icon={<EditOutlined />}
                                    onClick={() => {
                                      setEditingRow(r);
                                      editForm.setFieldsValue({
                                        importType: r.importType,
                                        ...r.payload,
                                        Code: r.code,
                                        Name: r.name,
                                      });
                                    }}
                                  >
                                    修正
                                  </Button>
                                  <Checkbox
                                    checked={Boolean(r.manualSkipped)}
                                    onChange={(e) => {
                                      const next = rows.map((row) =>
                                        row.id === r.id
                                          ? {
                                              ...row,
                                              manualSkipped: e.target.checked,
                                              importStatus: e.target.checked
                                                ? ('SKIPPED' as const)
                                                : ('PENDING' as const),
                                            }
                                          : row
                                      );
                                      revalidateAll(next);
                                    }}
                                  >
                                    <span className="text-xs">跳过</span>
                                  </Checkbox>
                                </Space>
                              ),
                          },
                        ]}
                      />
                    </>
                  )}
                </div>
              ),
            },
            {
              key: 'ddl',
              label: `暂存表 DDL (${batch.stagingTableName})`,
              children: entityMeta ? (
                <div>
                  <div className="flex justify-end mb-2">
                    <Button
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => {
                        navigator.clipboard?.writeText(
                          generateStagingTableDdl(entityMeta, batch.modelKey)
                        );
                        message.success('已复制 stg_* 建表 DDL');
                      }}
                    >
                      复制 DDL
                    </Button>
                  </div>
                  <pre className="bg-slate-900 text-slate-100 p-3 rounded text-xs overflow-x-auto m-0">
                    {generateStagingTableDdl(entityMeta, batch.modelKey)}
                  </pre>
                </div>
              ) : null,
            },
            {
              key: 'legend',
              label: '状态与 import_type 说明',
              children: (
                <div className="flex flex-col gap-3">
                  <Table
                    size="small"
                    pagination={false}
                    rowKey="status"
                    dataSource={(
                      ['PENDING', 'VALID', 'WARN', 'ERROR', 'MERGED', 'SKIPPED'] as const
                    ).map((s) => ({
                      status: s,
                      ...STAGING_STATUS_META[s],
                    }))}
                    columns={[
                      {
                        title: 'import_status',
                        dataIndex: 'status',
                        width: 140,
                        render: (s, r) => <Tag color={r.color}>{s}</Tag>,
                      },
                      { title: '中文状态', dataIndex: 'label', width: 120 },
                      { title: '含义与流转说明', dataIndex: 'desc' },
                    ]}
                  />
                  <Table
                    size="small"
                    pagination={false}
                    rowKey="code"
                    dataSource={([0, 1, 2, 3] as ImportType[]).map((t) => IMPORT_TYPE_META[t])}
                    columns={[
                      {
                        title: 'import_type',
                        dataIndex: 'code',
                        width: 120,
                        render: (c, r) => <Tag color={r.color}>{c}</Tag>,
                      },
                      { title: '操作名称', dataIndex: 'label', width: 200 },
                      { title: '语义与校验规则', dataIndex: 'desc' },
                    ]}
                  />
                </div>
              ),
            },
          ]}
        />
      </Drawer>

      <Modal
        title={`在线修正暂存行 #${editingRow?.rowNo ?? ''}`}
        open={Boolean(editingRow)}
        onCancel={() => setEditingRow(null)}
        onOk={handleSaveEdit}
        okText="保存并重验"
        width={600}
        destroyOnClose
      >
        <Form form={editForm} layout="vertical" size="small">
          <Form.Item name="importType" label="操作类型 (import_type)" rules={[{ required: true }]}>
            <Select
              options={([0, 1, 2, 3] as ImportType[]).map((t) => ({
                label: IMPORT_TYPE_META[t].label,
                value: t,
              }))}
            />
          </Form.Item>
          <Row gutter={12}>
            {(entityMeta?.attributes || []).slice(0, 12).map((attr) => (
              <Col span={12} key={attr.name}>
                <Form.Item name={attr.name} label={`${attr.label} (${attr.name})`}>
                  <Input />
                </Form.Item>
              </Col>
            ))}
          </Row>
        </Form>
      </Modal>
    </>
  );
};
