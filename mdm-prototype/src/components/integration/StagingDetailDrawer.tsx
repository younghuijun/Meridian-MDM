import { StagingFeedback, StagingMember, StagingStatusFilter } from './StagingControls';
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
  readOnly: boolean;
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
  readOnly,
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
    }
  }, [open, batch]);

  useEffect(() => {
    setStatusFilter('ALL');
    setEditingRow(null);
  }, [open, batch?.id]);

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
    if (readOnly || !modelMeta || !entityMeta) return sourceRows;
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
    if (readOnly || !modelMeta || !entityMeta) return;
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
    if (readOnly || !editingRow) return;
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
  const canMerge = !readOnly && rows.some(
    (r) => !r.manualSkipped && (r.importStatus === 'VALID' || r.importStatus === 'WARN' || r.importStatus === 'PENDING')
  );

  return (
    <>
      <Drawer
        width={980}
        open={open}
        onClose={onClose}
        title={`暂存明细 · ${batch.batchNo}${readOnly ? "（只读）" : ""}`}
        extra={
          <Space>
            <Button
              size="small"
              icon={<SyncOutlined />}
              disabled={readOnly || rows.length === 0}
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
              onClick={() => Modal.confirm({
                title: `确认将批次 ${batch.batchNo} 的通过行入库？`,
                content: '将重验整个批次，应用清洗结果，写入通过和含告警的记录。错误行和已跳过行不会写入。',
                okText: '确认入库', cancelText: '取消', onOk: handleMergePending,
              })}
            >
              通过行入库
            </Button>
          </Space>
        }
      >
        <Descriptions size="small" bordered column={3} className="mb-3">
          <Descriptions.Item label="暂存表"><code>{batch.stagingTableName}</code></Descriptions.Item>
          <Descriptions.Item label="导入方式">
            {batch.importMethod === 'FILE' ? '附件' : 'ETL'} · {' '}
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
          <Descriptions.Item label="目标版本">{batch.versionName || batch.versionId || '未指定'}</Descriptions.Item>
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
                      message="该批次的暂存行已归档"
                      description={`总计 ${batch.totalCount} 条记录，其中新增 ${batch.createCount ?? 0}、修改 ${batch.updateCount ?? 0}、软删除 ${batch.deleteCount ?? 0}。`}
                    />
                  ) : (
                    <>
                      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                        <StagingStatusFilter rows={rows} value={statusFilter} onChange={setStatusFilter} />
                        <Text type="secondary" className="text-xs">{readOnly ? '版本只读或目标已移除，不能修改暂存数据。' : '修正后自动重新校验。'}</Text>
                      </div>
                      <Table<StagingRow>
                        size="small"
                        rowKey="id"
                        pagination={{ pageSize: 8 }}
                        scroll={{ x: 900 }}
                        tableLayout="fixed"
                        dataSource={filteredRows}
                        columns={[
                          { title: '行号', dataIndex: 'rowNo', width: 52 },
                          {
                            title: '操作类型',
                            dataIndex: 'importType',
                            width: 110,
                            render: (t: ImportType) => IMPORT_TYPE_META[t].shortLabel,
                          },
                          {
                            title: '判定动作',
                            dataIndex: 'resolvedAction',
                            width: 90,
                            render: (act) => act ? RESOLVED_ACTION_META[act as keyof typeof RESOLVED_ACTION_META].label : '-',
                          },
                          {
                            title: '名称 / 编码', key: 'member', width: 175,
                            render: (_, r) => <StagingMember row={r} />,
                          },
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
                            title: '问题与变更', key: 'feedback',
                            render: (_, r) => <StagingFeedback row={r} />,
                          },
                          {
                            title: '操作',
                            key: 'op',
                            width: 134,
                            fixed: 'right',
                            render: (_, r) =>
                              r.importStatus === 'MERGED' ? (
                                <Text type="secondary" className="text-xs">
                                  已入库
                                </Text>
                              ) : (
                                <Space size={4}>
                                  <Button
                                    disabled={readOnly}
                                    size="small"
                                    type="link"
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
                                    disabled={readOnly}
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
                                    <span className="text-xs whitespace-nowrap">跳过</span>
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
              label: `暂存表 DDL`,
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
              label: '状态与操作类型',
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
                        title: '操作类型',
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
        className="mdm-form-modal"
        title={`修正第 ${editingRow?.rowNo} 行`}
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
