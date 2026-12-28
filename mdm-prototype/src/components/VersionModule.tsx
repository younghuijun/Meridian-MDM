import { MoreActions } from './WorkControls';
import React, { useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  message,
  Modal,
  Select,
  Space,
  Table,
  Tooltip,
} from 'antd';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  ExclamationCircleOutlined,
  LockOutlined,
  PlusOutlined,
  UnlockOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { VERSION_STATUS_LABELS } from '../types';
import type {
  ModelKey,
  MdmVersion,
  ValidationLaunchRequest,
  ValidationRunReport,
  VersionFlag,
} from '../types';

interface VersionModuleProps {
  modelKey: ModelKey;
  versions: MdmVersion[];
  onUpdateVersions: (versions: MdmVersion[]) => void;
  flags: VersionFlag[];
  onUpdateFlags: (flags: VersionFlag[]) => void;
  currentVersionId: string;
  canCommit: boolean;
  onSelectVersion: (id: string) => void;
  validationReports?: ValidationRunReport[];
  onOpenValidation?: (req: ValidationLaunchRequest) => void;
}

export const VersionModule: React.FC<VersionModuleProps> = ({
  modelKey,
  versions,
  onUpdateVersions,
  flags,
  onUpdateFlags,
  currentVersionId,
  canCommit,
  onSelectVersion,
  validationReports = [],
  onOpenValidation,
}) => {
  const [createOpen, setCreateOpen] = useState(false);
  const [form] = Form.useForm();

  const modelVersions = versions.filter((v) => v.modelKey === modelKey);
  const modelFlags = flags.filter((f) => f.modelKey === modelKey);

  const getLatestModelReport = (versionId: string) =>
    validationReports.find(
      (rep) => rep.modelKey === modelKey && rep.versionId === versionId && rep.scope === 'MODEL'
    );

  const handleStatusChange = (ver: MdmVersion, nextStatus: MdmVersion['status']) => {
    if (nextStatus === 'Committed') {
      if (!canCommit || ver.status !== 'Locked') return;
      if (ver.validationStatus !== 'Succeeded') {
        const reasonText =
          ver.validationStatus === 'Failed'
            ? `最近一次全模型校验存在 ${ver.lastValidationSummary?.failed ?? '多'} 条阻断失败记录，必须先修复并通过全模型校验。`
            : ver.validationStatus === 'Awaiting Revalidation'
              ? '该版本在最近一次全模型校验后发生过成员数据或业务规则变更，必须重新运行全模型校验。'
              : '请先完成全模型校验。';

        Modal.confirm({
          title: '无法封版：全模型校验未通过',
          icon: <ExclamationCircleOutlined className="text-rose-500" />,
          content: (
            <div className="space-y-2 text-xs">
              <div>{reasonText}</div>
              <div className="text-gray-500">
                业务告警不影响封版。请先处理所有阻断项和固有约束错误。
              </div>
            </div>
          ),
          okText: '运行全模型校验',
          cancelText: '取消',
          onOk: () => {
            onOpenValidation?.({
              scope: 'MODEL',
              modelKey,
              version: ver,
              triggerSource: 'VERSION_MODEL',
            });
          },
        });
        return;
      }

      Modal.confirm({
        title: '确认封版？',
        content: `版本 ${ver.name} 已通过全模型校验。封版后将永久只读，此操作不可撤销。`,
        okText: '确认封版',
        cancelText: '取消',
        okButtonProps: { danger: true },
        onOk: () => {
          onUpdateVersions(versions.map((v) => (v.id === ver.id ? { ...v, status: 'Committed' } : v)));
          message.success(`版本 ${ver.name} 已永久封版归档`);
        },
      });
      return;
    }
    onUpdateVersions(versions.map((v) => (v.id === ver.id ? { ...v, status: nextStatus } : v)));
    message.success(`版本 ${ver.name} ${nextStatus === 'Locked' ? '已锁定' : '已解锁'}`);
  };

  const handleCreateSnapshot = async () => {
    const vals = await form.validateFields();
    const base = modelVersions.find((v) => v.id === vals.baseVersionId);
    const newVer: MdmVersion = {
      id: `ver-${Date.now()}`,
      modelKey,
      name: vals.name,
      description: vals.description || '',
      status: 'Open',
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      createdBy: '张明远 (当前用户)',
      recordCount: base ? base.recordCount : 0,
      baseVersion: base?.name,
    };
    onUpdateVersions([newVer, ...versions]);
    setCreateOpen(false);
    form.resetFields();
    message.success(`已创建新版本快照 ${newVer.name}`);
  };

  return (
    <div className="flex flex-col gap-3 h-full overflow-y-auto">
      <Card
        size="small"
        title="版本管理"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => { form.resetFields(); setCreateOpen(true); }}>
            创建版本快照
          </Button>
        }
      >
        <Table<MdmVersion>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={modelVersions}
          scroll={{ x: 1060 }}
          columns={[
            {
              title: '版本名称',
              dataIndex: 'name',
              width: 212,
              render: (name, r) => (
                <div className="flex items-center gap-1.5">
                  <button type="button" title={`打开 ${name}`} onClick={() => onSelectVersion(r.id)}
                    className="mdm-inline-action truncate font-mono text-blue-700 hover:underline">
                    {name}
                  </button>
                  {r.id === currentVersionId && <span className="shrink-0 text-xs font-semibold">当前</span>}
                </div>
              ),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 94,
              render: (status: MdmVersion['status']) => (
                <Space size={4}>
                  {status === 'Open' ? <UnlockOutlined /> : <LockOutlined />}
                  {VERSION_STATUS_LABELS[status]}
                </Space>
              ),
            },
            {
              title: '校验结果',
              key: 'validationStatus',
              width: 168,
              render: (_, r) => {
                const vs = r.validationStatus || 'New';
                const latestRep = getLatestModelReport(r.id);
                const handleInspect = () => {
                  if (!onOpenValidation) return;
                  onOpenValidation({
                    scope: 'MODEL',
                    modelKey,
                    version: r,
                    triggerSource: 'VERSION_MODEL',
                    initialReportId: latestRep?.id,
                  });
                };
                return (
                  <div className="leading-tight">
                    <button
                      type="button"
                      disabled={!onOpenValidation}
                      className="mdm-inline-action inline-flex items-center gap-1 hover:underline"
                      onClick={handleInspect}
                      style={{ color: vs === 'Failed' ? 'var(--mdm-error)' : vs === 'Awaiting Revalidation'
                        ? 'var(--mdm-warning)' : 'var(--mdm-text-secondary)' }}
                    >
                      {vs === 'Succeeded' ? <><CheckCircleOutlined />通过</> : vs === 'Failed' ? (
                        <><ExclamationCircleOutlined />失败{r.lastValidationSummary && ` (${r.lastValidationSummary.failed})`}</>
                      ) : vs === 'Awaiting Revalidation' ? <><WarningOutlined />待重验</> : <><ClockCircleOutlined />未校验</>}
                    </button>
                    {r.lastValidatedAt && (
                      <div className="text-xs text-gray-600 mt-0.5 font-mono">
                        {r.lastValidatedAt}
                      </div>
                    )}
                  </div>
                );
              },
            },
            { title: '成员数', dataIndex: 'recordCount', width: 76, align: 'right' },
            { title: '说明', dataIndex: 'description', ellipsis: true },
            {
              title: '创建人 / 时间', key: 'meta', width: 166,
              render: (_, r) => (
                <div title={r.createdBy}>
                  {r.createdBy.split(' (')[0]}
                  <div className="text-xs text-gray-600 font-mono">{r.createdAt}</div>
                </div>
              ),
            },
            {
              title: '操作', key: 'ops', width: 210, fixed: 'right',
              render: (_, r) => (
                <Space size={2}>
                  {onOpenValidation && (
                    <Tooltip title={r.status === 'Committed' ? '仅预览结果，不写入数据' : '校验该版本的全部实体'}>
                      <Button size="small" type="link" onClick={() => onOpenValidation({
                        scope: 'MODEL', modelKey, version: r, triggerSource: 'VERSION_MODEL',
                      })}>
                        {r.status === 'Committed' ? '只读试跑' : '全模型校验'}
                      </Button>
                    </Tooltip>
                  )}
                  {r.status !== 'Committed' && (
                    <Button size="small" type="text" onClick={() => handleStatusChange(r, r.status === 'Open' ? 'Locked' : 'Open')}>
                      {r.status === 'Open' ? '锁定' : '解锁'}
                    </Button>
                  )}
                  <MoreActions items={[
                    { key: 'copy', icon: <CopyOutlined />, label: '复制版本', onClick: () => {
                      form.resetFields();
                      form.setFieldsValue({ baseVersionId: r.id, name: `${r.name}_BRANCH` });
                      setCreateOpen(true);
                    } },
                    r.status === 'Locked' ? { type: 'divider' } : null,
                    r.status === 'Locked' ? {
                      key: 'commit', danger: true, disabled: !canCommit, label: '提交封版',
                      onClick: () => handleStatusChange(r, 'Committed'),
                    } : null,
                  ]} />
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Card
        size="small"
        title="版本标记"
      >
        <Table<VersionFlag>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={modelFlags}
          columns={[
            { title: '标记', dataIndex: 'flagName', width: 170, render: (v) => <span className="font-mono">{v}</span> },
            {
              title: '指向版本',
              dataIndex: 'versionId',
              width: 292,
              render: (vid, r) => (
                <Select
                  size="small"
                  value={vid}
                  style={{ width: 264 }}
                  options={modelVersions.map((v) => ({ label: `${v.name} · ${VERSION_STATUS_LABELS[v.status]}`, value: v.id }))}
                  onChange={(newVid) => {
                    onUpdateFlags(
                      flags.map((f) =>
                        f.id === r.id ? { ...f, versionId: newVid, updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '), updatedBy: '张明远' } : f
                      )
                    );
                    message.success(`标记 ${r.flagName} 已更新`);
                  }}
                />
              ),
            },
            { title: '用途', dataIndex: 'description' },
            { title: '最近更新', key: 'upd', width: 220, render: (_, r) => <span className="text-xs text-gray-600">{r.updatedBy} · {r.updatedAt}</span> },
          ]}
        />
      </Card>

      <Modal forceRender title="创建版本快照" open={createOpen} onCancel={() => setCreateOpen(false)} onOk={handleCreateSnapshot}>
        <Form form={form} layout="vertical" size="small">
          <Form.Item name="name" label="新版本名称" rules={[{ required: true }]}><Input placeholder="如 VERSION_2026_Q2" /></Form.Item>
          <Form.Item name="baseVersionId" label="基线来源版本" initialValue={modelVersions[0]?.id}>
            <Select options={modelVersions.map((v) => ({ label: `${v.name} · ${VERSION_STATUS_LABELS[v.status]}`, value: v.id }))} />
          </Form.Item>
          <Form.Item name="description" label="版本说明"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
