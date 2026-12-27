import React, { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  message,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
} from 'antd';
import {
  BranchesOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  ExclamationCircleOutlined,
  LockOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  TagOutlined,
  UnlockOutlined,
  WarningOutlined,
} from '@ant-design/icons';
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
      if (ver.validationStatus !== 'Succeeded') {
        const reasonText =
          ver.validationStatus === 'Failed'
            ? `最近一次全模型校验存在 ${ver.lastValidationSummary?.failed ?? '多'} 条阻断失败记录，必须先修复并通过全模型校验。`
            : ver.validationStatus === 'Awaiting Revalidation'
              ? '该版本在最近一次全模型校验后发生过成员数据或业务规则变更，必须重新运行全模型校验。'
              : '该版本尚未完成全模型校验（AllowVersionCommit 门禁未开启），必须先通过全模型校验。';

        Modal.confirm({
          title: '封版门禁拦截：尚未通过全模型校验',
          icon: <ExclamationCircleOutlined className="text-rose-500" />,
          content: (
            <div className="space-y-2 text-xs">
              <div>{reasonText}</div>
              <div className="text-gray-500">
                说明：存在业务告警（WARN）允许封版，但阻断项（BLOCK）及 L1 固有约束错误必须清零。
              </div>
            </div>
          ),
          okText: '立即运行全模型校验',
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
        title: '版本封版归档确认 (Commit)',
        content: `版本 ${ver.name} 已通过全模型校验（无阻断项）。确认提交封版吗？封版后该版本将永久冻结为只读归档状态，不可撤销！`,
        okText: '确认封版',
        okButtonProps: { danger: true },
        onOk: () => {
          onUpdateVersions(versions.map((v) => (v.id === ver.id ? { ...v, status: 'Committed' } : v)));
          message.success(`版本 ${ver.name} 已永久封版归档`);
        },
      });
      return;
    }
    onUpdateVersions(versions.map((v) => (v.id === ver.id ? { ...v, status: nextStatus } : v)));
    message.success(`版本 ${ver.name} 状态已流转为 ${nextStatus}`);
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
        title={<Space><BranchesOutlined /><span>版本生命周期管理 ({modelKey})</span></Space>}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            创建版本快照
          </Button>
        }
      >
        <Alert
          type="info"
          showIcon
          className="mb-3"
          message="版本状态机规范：打开 (Open，可编辑) → 锁定 (Locked，只读核验，可解锁) → 提交封版 (Committed，永久冻结不可逆)"
        />
        <Table<MdmVersion>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={modelVersions}
          columns={[
            {
              title: '版本名称',
              dataIndex: 'name',
              width: 210,
              render: (v, r) => (
                <Space>
                  <a className="font-mono font-semibold" onClick={() => onSelectVersion(r.id)}>{v}</a>
                  {r.id === currentVersionId && <Tag color="blue">当前工作版本</Tag>}
                </Space>
              ),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 120,
              render: (s: MdmVersion['status']) => (
                <Tag
                  icon={s === 'Open' ? <UnlockOutlined /> : s === 'Locked' ? <LockOutlined /> : <CheckCircleOutlined />}
                  color={s === 'Open' ? 'green' : s === 'Locked' ? 'orange' : 'default'}
                >
                  {s}
                </Tag>
              ),
            },
            {
              title: '校验状态',
              key: 'validationStatus',
              width: 175,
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
                    <Tag
                      className={`m-0 text-[11px] ${onOpenValidation ? 'cursor-pointer' : ''}`}
                      onClick={handleInspect}
                      icon={
                        vs === 'Succeeded' ? (
                          <CheckCircleOutlined />
                        ) : vs === 'Failed' ? (
                          <ExclamationCircleOutlined />
                        ) : vs === 'Awaiting Revalidation' ? (
                          <WarningOutlined />
                        ) : (
                          <ClockCircleOutlined />
                        )
                      }
                      color={
                        vs === 'Succeeded'
                          ? 'success'
                          : vs === 'Failed'
                            ? 'error'
                            : vs === 'Awaiting Revalidation'
                              ? 'warning'
                              : 'default'
                      }
                    >
                      {vs === 'Succeeded'
                        ? '校验通过'
                        : vs === 'Failed'
                          ? `存在失败 (${r.lastValidationSummary?.failed ?? '!'})`
                          : vs === 'Awaiting Revalidation'
                            ? '待重验'
                            : '未校验'}
                    </Tag>
                    {r.lastValidatedAt && (
                      <div className="text-[10px] text-gray-400 mt-0.5 font-mono">
                        {r.lastValidatedAt}
                      </div>
                    )}
                  </div>
                );
              },
            },
            { title: '成员数', dataIndex: 'recordCount', width: 82 },
            { title: '版本说明', dataIndex: 'description', ellipsis: true },
            { title: '创建人 / 时间', key: 'meta', width: 200, render: (_, r) => <span className="text-xs text-gray-500">{r.createdBy} · {r.createdAt}</span> },
            {
              title: '生命周期操作',
              key: 'ops',
              width: 300,
              render: (_, r) => (
                <Space size={4} wrap>
                  {onOpenValidation && (
                    <Tooltip
                      title={
                        r.status === 'Committed'
                          ? '已封版版本仅支持只读试跑预览 (Dry-Run)'
                          : '按实体依赖拓扑序对该版本全部实体运行 L1+L3 校验规则'
                      }
                    >
                      <Button
                        size="small"
                        type={r.status !== 'Committed' && r.validationStatus !== 'Succeeded' ? 'primary' : 'default'}
                        ghost={r.status !== 'Committed' && r.validationStatus !== 'Succeeded'}
                        icon={<SafetyCertificateOutlined />}
                        onClick={() =>
                          onOpenValidation({
                            scope: 'MODEL',
                            modelKey,
                            version: r,
                            triggerSource: 'VERSION_MODEL',
                          })
                        }
                      >
                        {r.status === 'Committed' ? '只读试跑' : '全模型校验'}
                      </Button>
                    </Tooltip>
                  )}
                  {r.status === 'Open' && (
                    <Button size="small" icon={<LockOutlined />} onClick={() => handleStatusChange(r, 'Locked')}>
                      锁定
                    </Button>
                  )}
                  {r.status === 'Locked' && (
                    <>
                      <Button size="small" icon={<UnlockOutlined />} onClick={() => handleStatusChange(r, 'Open')}>
                        解锁
                      </Button>
                      <Button size="small" type="primary" danger onClick={() => handleStatusChange(r, 'Committed')}>
                        提交封版
                      </Button>
                    </>
                  )}
                  {r.status === 'Committed' && <Tag color="default">永久归档只读</Tag>}
                  <Tooltip title="基于此版本复制新分支">
                    <Button
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => {
                        form.setFieldsValue({ baseVersionId: r.id, name: `${r.name}_BRANCH` });
                        setCreateOpen(true);
                      }}
                    />
                  </Tooltip>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Card
        size="small"
        title={<Space><TagOutlined /><span>版本标记映射 (Version Flags - 下游系统动态解耦)</span></Space>}
      >
        <Table<VersionFlag>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={modelFlags}
          columns={[
            { title: '版本标记 (Flag)', dataIndex: 'flagName', width: 170, render: (v) => <Tag color="purple" className="font-mono">{v}</Tag> },
            {
              title: '当前指向版本',
              dataIndex: 'versionId',
              width: 240,
              render: (vid, r) => (
                <Select
                  size="small"
                  value={vid}
                  style={{ width: 210 }}
                  options={modelVersions.map((v) => ({ label: `${v.name} (${v.status})`, value: v.id }))}
                  onChange={(newVid) => {
                    onUpdateFlags(
                      flags.map((f) =>
                        f.id === r.id ? { ...f, versionId: newVid, updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '), updatedBy: '张明远' } : f
                      )
                    );
                    message.success(`标记 ${r.flagName} 已动态切换指向`);
                  }}
                />
              ),
            },
            { title: '业务用途说明', dataIndex: 'description' },
            { title: '最近更新', key: 'upd', width: 200, render: (_, r) => <span className="text-xs text-gray-500">{r.updatedBy} · {r.updatedAt}</span> },
          ]}
        />
      </Card>

      <Modal title="创建版本快照" open={createOpen} onCancel={() => setCreateOpen(false)} onOk={handleCreateSnapshot}>
        <Form form={form} layout="vertical" size="small">
          <Form.Item name="name" label="新版本名称" rules={[{ required: true }]}><Input placeholder="如 VERSION_2026_Q2" /></Form.Item>
          <Form.Item name="baseVersionId" label="基线来源版本" initialValue={modelVersions[0]?.id}>
            <Select options={modelVersions.map((v) => ({ label: `${v.name} (${v.status})`, value: v.id }))} />
          </Form.Item>
          <Form.Item name="description" label="版本说明"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
