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
import { versionApi } from '../api/versionApi';

interface VersionModuleProps {
  modelKey: ModelKey;
  versions: MdmVersion[];
  onUpdateVersions: (versions: MdmVersion[]) => void;
  flags: VersionFlag[];
  onUpdateFlags: (flags: VersionFlag[]) => void;
  onReloadVersions?: () => Promise<any>;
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
  onReloadVersions,
  currentVersionId,
  onSelectVersion,
  validationReports = [],
  onOpenValidation,
}) => {
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyVersionId, setBusyVersionId] = useState<string | null>(null);
  const [form] = Form.useForm();

  const modelVersions = versions.filter((v) => v.modelKey === modelKey);
  const modelFlags = flags.filter((f) => f.modelKey === modelKey);

  const findLatestModelReport = (versionId: string) =>
    validationReports.find(
      (r) => r.modelKey === modelKey && r.versionId === versionId && r.scopeType === 'MODEL'
    );

  const refreshVersions = async () => {
    if (onReloadVersions) {
      await onReloadVersions();
    }
  };

  const handleStatusChange = async (ver: MdmVersion, nextStatus: MdmVersion['status']) => {
    if (nextStatus === 'Committed') {
      const canCommit = ver.allowCommit === true && ver.validationStatus === 'Succeeded';
      if (!canCommit) {
        const reason =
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
              <div>{reason}</div>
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
        content: `版本 ${ver.name} 已通过全模型校验门禁。确认提交封版吗？封版后该版本将永久冻结为只读归档状态，不可撤销！`,
        okText: '确认封版',
        okButtonProps: { danger: true },
        onOk: async () => {
          setBusyVersionId(ver.id);
          try {
            const updated = await versionApi.commitVersion(ver.id);
            onUpdateVersions(versions.map((v) => (v.id === ver.id ? updated : v)));
            await refreshVersions();
            message.success(`版本 ${ver.name} 已永久封版归档`);
          } catch (err: any) {
            message.error(`封版失败: ${err?.message || '未知错误'}`);
          } finally {
            setBusyVersionId(null);
          }
        },
      });
      return;
    }

    setBusyVersionId(ver.id);
    try {
      const updated =
        nextStatus === 'Locked'
          ? await versionApi.lockVersion(ver.id)
          : await versionApi.unlockVersion(ver.id);
      onUpdateVersions(versions.map((v) => (v.id === ver.id ? updated : v)));
      await refreshVersions();
      message.success(`版本 ${ver.name} 状态已流转为 ${nextStatus}`);
    } catch (err: any) {
      message.error(`版本状态变更失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusyVersionId(null);
    }
  };

  const handleCreateSnapshot = async () => {
    const vals = await form.validateFields();
    setSubmitting(true);
    try {
      let created: MdmVersion;
      if (vals.baseVersionId) {
        created = await versionApi.copyVersion(vals.baseVersionId, {
          newName: vals.name.trim(),
          description: vals.description || '',
          operator: '张明远',
        });
      } else {
        created = await versionApi.createVersion({
          modelKey,
          name: vals.name.trim(),
          description: vals.description || '',
          createdBy: '张明远',
        });
      }
      onUpdateVersions([created, ...versions]);
      await refreshVersions();
      setCreateOpen(false);
      form.resetFields();
      message.success(`已创建新版本快照 ${created.name}`);
    } catch (err: any) {
      message.error(`创建版本失败: ${err?.message || '未知错误'}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBindFlag = async (flag: VersionFlag, newVersionId: string) => {
    try {
      const updated = await versionApi.bindFlag({
        modelKey: flag.modelKey,
        flagName: flag.flagName,
        versionId: newVersionId,
        description: flag.description,
        operator: '张明远',
      });
      onUpdateFlags(flags.map((f) => (f.id === flag.id ? updated : f)));
      await refreshVersions();
      message.success(`标记 ${flag.flagName} 已动态切换指向`);
    } catch (err: any) {
      message.error(`切换版本标记失败: ${err?.message || '未知错误'}`);
    }
  };

  const renderValidationStatus = (ver: MdmVersion) => {
    const latestReport = findLatestModelReport(ver.id);
    const openReport = () => {
      onOpenValidation?.({
        scope: 'MODEL',
        modelKey,
        version: ver,
        triggerSource: 'VERSION_MODEL',
        initialReportId: latestReport?.id,
      });
    };

    const status = ver.validationStatus || 'New';
    if (status === 'Succeeded') {
      const warned = ver.lastValidationSummary?.warned ?? 0;
      return (
        <div className="flex flex-col gap-0.5">
          <Space size={4}>
            <Tag
              color="success"
              icon={<CheckCircleOutlined />}
              className="m-0 cursor-pointer"
              onClick={openReport}
            >
              校验通过{ver.allowCommit ? ' · 可封版' : ''}
            </Tag>
            {warned > 0 && (
              <Tag color="warning" className="m-0 text-[10px]">
                告警 {warned}
              </Tag>
            )}
          </Space>
          {ver.lastValidatedAt && (
            <span className="text-[10px] text-gray-400 font-mono">{ver.lastValidatedAt}</span>
          )}
        </div>
      );
    }
    if (status === 'Failed') {
      const failed = ver.lastValidationSummary?.failed ?? 0;
      return (
        <div className="flex flex-col gap-0.5">
          <Tag
            color="error"
            icon={<ExclamationCircleOutlined />}
            className="m-0 w-fit cursor-pointer"
            onClick={openReport}
          >
            存在失败 ({failed})
          </Tag>
          {ver.lastValidatedAt && (
            <span className="text-[10px] text-gray-400 font-mono">{ver.lastValidatedAt}</span>
          )}
        </div>
      );
    }
    if (status === 'Awaiting Revalidation') {
      return (
        <div className="flex flex-col gap-0.5">
          <Tag
            color="warning"
            icon={<WarningOutlined />}
            className="m-0 w-fit cursor-pointer"
            onClick={openReport}
          >
            待重验 (数据/规则已变更)
          </Tag>
          {ver.lastValidatedAt && (
            <span className="text-[10px] text-gray-400 font-mono">上次: {ver.lastValidatedAt}</span>
          )}
        </div>
      );
    }
    return (
      <Tag icon={<ClockCircleOutlined />} className="m-0 text-gray-500">
        未校验
      </Tag>
    );
  };

  return (
    <div className="flex flex-col gap-3 h-full overflow-y-auto">
      <Card
        size="small"
        title={
          <Space>
            <BranchesOutlined />
            <span>版本生命周期管理 ({modelKey})</span>
          </Space>
        }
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
          message="版本状态机与封版门禁：打开 (Open，可编辑) → 锁定 (Locked，只读核验) → 全模型校验通过 (AllowVersionCommit) → 提交封版 (Committed，永久冻结不可逆)"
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
                  <a className="font-mono font-semibold" onClick={() => onSelectVersion(r.id)}>
                    {v}
                  </a>
                  {r.id === currentVersionId && <Tag color="blue">当前工作版本</Tag>}
                </Space>
              ),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 110,
              render: (s: MdmVersion['status']) => (
                <Tag
                  icon={
                    s === 'Open' ? (
                      <UnlockOutlined />
                    ) : s === 'Locked' ? (
                      <LockOutlined />
                    ) : (
                      <CheckCircleOutlined />
                    )
                  }
                  color={s === 'Open' ? 'green' : s === 'Locked' ? 'orange' : 'default'}
                >
                  {s}
                </Tag>
              ),
            },
            {
              title: '校验状态 (封版门禁)',
              key: 'validationStatus',
              width: 210,
              render: (_, r) => renderValidationStatus(r),
            },
            { title: '成员数', dataIndex: 'recordCount', width: 80, align: 'right' },
            { title: '版本说明', dataIndex: 'description', ellipsis: true },
            {
              title: '创建人 / 时间',
              key: 'meta',
              width: 195,
              render: (_, r) => (
                <span className="text-xs text-gray-500">
                  {r.createdBy} · {r.createdAt}
                </span>
              ),
            },
            {
              title: '生命周期操作',
              key: 'ops',
              width: 310,
              render: (_, r) => (
                <Space size={4} wrap>
                  {onOpenValidation && (
                    <Button
                      size="small"
                      type={r.status === 'Committed' ? 'default' : 'primary'}
                      ghost={r.status !== 'Committed'}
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
                  )}
                  {r.status === 'Open' && (
                    <Button
                      size="small"
                      loading={busyVersionId === r.id}
                      icon={<LockOutlined />}
                      onClick={() => handleStatusChange(r, 'Locked')}
                    >
                      锁定
                    </Button>
                  )}
                  {r.status === 'Locked' && (
                    <>
                      <Button
                        size="small"
                        loading={busyVersionId === r.id}
                        icon={<UnlockOutlined />}
                        onClick={() => handleStatusChange(r, 'Open')}
                      >
                        解锁
                      </Button>
                      <Button
                        size="small"
                        type="primary"
                        danger
                        loading={busyVersionId === r.id}
                        onClick={() => handleStatusChange(r, 'Committed')}
                      >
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
        title={
          <Space>
            <TagOutlined />
            <span>版本标记映射 (Version Flags - 下游系统动态解耦)</span>
          </Space>
        }
      >
        <Table<VersionFlag>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={modelFlags}
          columns={[
            {
              title: '版本标记 (Flag)',
              dataIndex: 'flagName',
              width: 170,
              render: (v) => (
                <Tag color="purple" className="font-mono">
                  {v}
                </Tag>
              ),
            },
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
                  onChange={(newVid) => handleBindFlag(r, newVid)}
                />
              ),
            },
            { title: '业务用途说明', dataIndex: 'description' },
            {
              title: '最近更新',
              key: 'upd',
              width: 200,
              render: (_, r) => (
                <span className="text-xs text-gray-500">
                  {r.updatedBy} · {r.updatedAt}
                </span>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title="创建版本快照"
        open={createOpen}
        confirmLoading={submitting}
        onCancel={() => setCreateOpen(false)}
        onOk={handleCreateSnapshot}
      >
        <Form form={form} layout="vertical" size="small">
          <Form.Item name="name" label="新版本名称" rules={[{ required: true }]}>
            <Input placeholder="如 VERSION_2026_Q2" />
          </Form.Item>
          <Form.Item name="baseVersionId" label="基线来源版本（留空则新建空版本）" initialValue={modelVersions[0]?.id}>
            <Select
              allowClear
              options={modelVersions.map((v) => ({ label: `${v.name} (${v.status})`, value: v.id }))}
            />
          </Form.Item>
          <Form.Item name="description" label="版本说明">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
