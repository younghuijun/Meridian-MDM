import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Descriptions,
  Drawer,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  EditOutlined,
  ReloadOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import type {
  ImportBatch,
  ImportType,
  ModelMeta,
  StagingRow,
} from '../../types';
import { integrationApi } from '../../api/integrationApi';
import { IMPORT_METHOD_META, IMPORT_TYPE_OPTIONS, STAGING_STATUS_COLOR } from './ImportWizardModal';

const { Text } = Typography;

interface StagingDetailDrawerProps {
  open: boolean;
  batch: ImportBatch | null;
  onClose: () => void;
  models: Record<string, ModelMeta>;
  onBatchUpdated: (batch: ImportBatch, merged: boolean) => void;
}

export const StagingDetailDrawer: React.FC<StagingDetailDrawerProps> = ({
  open,
  batch,
  onClose,
  models,
  onBatchUpdated,
}) => {
  const [rows, setRows] = useState<StagingRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [includeWarnings, setIncludeWarnings] = useState(true);
  const [editingRow, setEditingRow] = useState<StagingRow | null>(null);
  const [editForm] = Form.useForm();

  const entityMeta = batch
    ? models[batch.modelKey]?.entities.find((e) => e.entityKey === batch.targetEntity)
    : undefined;

  const loadRows = async (batchId: string) => {
    setLoading(true);
    try {
      const list = await integrationApi.listBatchRows(batchId);
      setRows(list);
    } catch (err: any) {
      message.error(`加载暂存明细失败: ${err?.message || '未知错误'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && batch) {
      setStatusFilter('ALL');
      loadRows(batch.id);
    }
  }, [open, batch?.id]);

  if (!batch) return null;

  const handleRevalidate = async () => {
    setBusy(true);
    try {
      const updated = await integrationApi.revalidateBatch(batch.id);
      await loadRows(batch.id);
      onBatchUpdated(updated, false);
      message.success('已完成全批次重验');
    } catch (err: any) {
      message.error(`重验失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleMerge = async () => {
    setBusy(true);
    try {
      const updated = await integrationApi.mergeBatch(batch.id, '张明远', includeWarnings);
      await loadRows(batch.id);
      onBatchUpdated(updated, true);
      message.success(`批次 ${updated.batchNo} 合并完成（累计已合并 ${updated.mergedCount ?? updated.successCount} 条）`);
    } catch (err: any) {
      message.error(`合并入库失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingRow) return;
    const vals = await editForm.validateFields();
    const { importType, manualSkipped, ...payload } = vals;
    setBusy(true);
    try {
      await integrationApi.fixStagingRow(editingRow.id, {
        payload,
        importType,
        manualSkipped,
      });
      const updated = await integrationApi.revalidateBatch(batch.id);
      await loadRows(batch.id);
      onBatchUpdated(updated, false);
      setEditingRow(null);
      message.success(`第 ${editingRow.rowNo} 行已更新并重验`);
    } catch (err: any) {
      message.error(`保存暂存行失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const filteredRows = rows.filter((r) => statusFilter === 'ALL' || r.importStatus === statusFilter);
  const canMerge = rows.some(
    (r) => !r.manualSkipped && (r.importStatus === 'VALID' || (includeWarnings && r.importStatus === 'WARN'))
  );

  const methodMeta = IMPORT_METHOD_META[batch.importMethod || 'EXCEL'] || { color: 'blue', text: batch.importMethod || 'Excel' };
  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={940}
      title={
        <Space>
          <span className="font-mono">{batch.batchNo}</span>
          <Tag color={methodMeta.color}>
            {methodMeta.text}
          </Tag>
          <Tag color="cyan">{batch.targetEntity}</Tag>
        </Space>
      }
      extra={
        <Space size={8}>
          <Checkbox checked={includeWarnings} onChange={(e) => setIncludeWarnings(e.target.checked)}>
            <span className="text-xs">含告警行</span>
          </Checkbox>
          <Button size="small" icon={<ReloadOutlined />} loading={busy} onClick={handleRevalidate}>
            全部重验
          </Button>
          <Button
            size="small"
            type="primary"
            icon={<SyncOutlined />}
            disabled={!canMerge}
            loading={busy}
            onClick={handleMerge}
          >
            合入主表
          </Button>
        </Space>
      }
    >
      <div className="space-y-3">
        <Descriptions size="small" bordered column={3}>
          <Descriptions.Item label="模型 / 实体">
            {batch.modelKey} / {batch.targetEntity}
          </Descriptions.Item>
          <Descriptions.Item label="暂存表">
            <Text code>{batch.stagingTableName || '-'}</Text>
          </Descriptions.Item>
          <Descriptions.Item label="状态">
            <Tag color={batch.status === 'MERGED' ? 'success' : batch.status === 'HAS_ERRORS' ? 'error' : batch.status === 'AWAITING_DATA' ? 'gold' : 'processing'}>
              {batch.status === 'AWAITING_DATA' ? '待写入暂存表' : batch.status}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label="总行数">{batch.totalCount}</Descriptions.Item>
          <Descriptions.Item label="通过 / 告警 / 失败">
            <Space size={4}>
              <Tag color="success" className="m-0">{batch.successCount}</Tag>
              <Tag color="warning" className="m-0">{batch.warningCount || 0}</Tag>
              <Tag color="error" className="m-0">{batch.errorCount}</Tag>
            </Space>
          </Descriptions.Item>
          <Descriptions.Item label="已合并">{batch.mergedCount || 0}</Descriptions.Item>
          <Descriptions.Item label="创建人 / 时间" span={3}>
            {batch.createdBy} · {batch.createdAt}
          </Descriptions.Item>
        </Descriptions>

        {batch.status === 'AWAITING_DATA' && (
          <Alert
            type="info"
            showIcon
            message="该批次尚未从暂存表读取数据，请在列表点击「继续导入」执行 INSERT SQL 并读取校验。"
          />
        )}

        {batch.errorCount > 0 && (
          <Alert
            type="warning"
            showIcon
            message={`当前批次存在 ${batch.errorCount} 条阻断错误行，点击行末「编辑」可在线修正数据并重验，或标记跳过后再合入主表。`}
          />
        )}

        <div className="flex justify-between items-center">
          <Select
            size="small"
            style={{ width: 170 }}
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { label: `全部行 (${rows.length})`, value: 'ALL' },
              { label: '仅看失败 (ERROR)', value: 'ERROR' },
              { label: '仅看告警 (WARN)', value: 'WARN' },
              { label: '仅看通过 (VALID)', value: 'VALID' },
              { label: '已合并 (MERGED)', value: 'MERGED' },
              { label: '已跳过 (SKIPPED)', value: 'SKIPPED' },
            ]}
          />
          <span className="text-xs text-gray-400">共 {filteredRows.length} 条记录</span>
        </div>

        <Table<StagingRow>
          size="small"
          rowKey="id"
          loading={loading}
          pagination={{ pageSize: 10, size: 'small' }}
          dataSource={filteredRows}
          columns={[
            { title: '#', dataIndex: 'rowNo', width: 48 },
            {
              title: 'ImportType',
              dataIndex: 'importType',
              width: 96,
              render: (t: ImportType, r) => {
                const meta = IMPORT_TYPE_OPTIONS.find((o) => o.value === t) || IMPORT_TYPE_OPTIONS[0];
                return (
                  <Space direction="vertical" size={0}>
                    <Tag color={meta.color} className="m-0 text-[10px]">{meta.short}</Tag>
                    {r.resolvedAction && <span className="text-[10px] text-gray-400">→ {r.resolvedAction}</span>}
                  </Space>
                );
              },
            },
            {
              title: '编码 / 名称',
              key: 'member',
              width: 190,
              render: (_, r) => (
                <div>
                  <div className="font-mono text-xs font-semibold">{r.memberCode || <Text type="danger">(空)</Text>}</div>
                  <div className="text-[11px] text-gray-500 truncate max-w-[175px]">{r.memberName}</div>
                </div>
              ),
            },
            {
              title: '状态',
              dataIndex: 'importStatus',
              width: 92,
              render: (s: string) => {
                const m = STAGING_STATUS_COLOR[s] || { label: s, color: 'default' };
                return <Tag color={m.color} className="m-0">{m.label}</Tag>;
              },
            },
            {
              title: '校验明细与 Diff',
              key: 'detail',
              render: (_, r) => (
                <div className="text-[11px] space-y-0.5">
                  {(r.errorMessages || []).map((e, i) => (
                    <div key={`e-${i}`} className="text-rose-600">• [阻断] {e}</div>
                  ))}
                  {(r.warningMessages || []).map((w, i) => (
                    <div key={`w-${i}`} className="text-amber-600">• [告警] {w}</div>
                  ))}
                  {(r.autoFillChanges || []).map((c, i) => (
                    <div key={`a-${i}`} className="text-blue-600">
                      • [模式D] {c.field}: {String(c.oldValue ?? '')} → {String(c.newValue ?? '')}
                    </div>
                  ))}
                  {(r.diffPreview || []).slice(0, 2).map((d, i) => (
                    <div key={`d-${i}`} className="text-gray-500">
                      • Diff {d.field}: {String(d.oldValue ?? '')} → {String(d.newValue ?? '')}
                    </div>
                  ))}
                  {r.importStatus === 'VALID' && (!r.diffPreview || r.diffPreview.length === 0) && (
                    <span className="text-emerald-600">
                      <CheckCircleOutlined /> 校验通过
                    </span>
                  )}
                </div>
              ),
            },
            {
              title: '操作',
              key: 'op',
              width: 72,
              align: 'right',
              render: (_, r) =>
                r.importStatus !== 'MERGED' ? (
                  <Button
                    size="small"
                    type="link"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditingRow(r);
                      editForm.setFieldsValue({
                        importType: r.importType,
                        manualSkipped: !!r.manualSkipped,
                        ...(r.rawPayload || {}),
                        Code: r.memberCode,
                        Name: r.memberName,
                      });
                    }}
                  >
                    编辑
                  </Button>
                ) : (
                  <span className="text-xs text-gray-400">已入库</span>
                ),
            },
          ]}
        />
      </div>

      <Modal
        open={!!editingRow}
        title={`在线修正暂存行 #${editingRow?.rowNo}`}
        onCancel={() => setEditingRow(null)}
        onOk={handleSaveEdit}
        confirmLoading={busy}
      >
        <Form form={editForm} layout="vertical" size="small">
          <div className="grid grid-cols-2 gap-2">
            <Form.Item name="importType" label="ImportType (操作类型)">
              <Select options={IMPORT_TYPE_OPTIONS.map((o) => ({ label: o.label, value: o.value }))} />
            </Form.Item>
            <Form.Item name="manualSkipped" label="跳过该行" valuePropName="checked">
              <Checkbox>标记为手动跳过 (SKIPPED)</Checkbox>
            </Form.Item>
          </div>
          <Form.Item name="Code" label="编码 (Code)">
            <Input />
          </Form.Item>
          <Form.Item name="Name" label="名称 (Name)">
            <Input />
          </Form.Item>
          {(entityMeta?.attributes || [])
            .filter((a) => a.name !== 'Code' && a.name !== 'Name')
            .slice(0, 8)
            .map((a) => (
              <Form.Item key={a.name} name={a.name} label={`${a.label || a.name} (${a.name})`}>
                <Input />
              </Form.Item>
            ))}
        </Form>
      </Modal>
    </Drawer>
  );
};
