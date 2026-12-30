import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Descriptions,
  Drawer,
  Input,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  CopyOutlined,
  DatabaseOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SendOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import type {
  ApiAuditLogItem,
  MqDeliveryLog,
  SubscriptionView,
} from '../../types';
import { integrationApi } from '../../api/integrationApi';

const { Text } = Typography;

interface SubscriptionPreviewDrawerProps {
  open: boolean;
  subscription: SubscriptionView | null;
  onClose: () => void;
}

export const SubscriptionPreviewDrawer: React.FC<SubscriptionPreviewDrawerProps> = ({
  open,
  subscription,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState('audit');
  const [auditLogs, setAuditLogs] = useState<ApiAuditLogItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const [sandboxKey, setSandboxKey] = useState('');
  const [sandboxLoading, setSandboxLoading] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<any>(null);

  const [previewData, setPreviewData] = useState<any>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [ddlInfo, setDdlInfo] = useState<any>(null);
  const [ddlLoading, setDdlLoading] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);

  const [mqLogs, setMqLogs] = useState<MqDeliveryLog[]>([]);
  const [mqLoading, setMqLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const loadAuditLogs = useCallback(async () => {
    if (!subscription) return;
    setAuditLoading(true);
    try {
      const list = await integrationApi.listSubscriptionAuditLogs(subscription.id, 50);
      setAuditLogs(list || []);
    } catch (e: any) {
      message.error(e.message || '加载 API 审计日志失败');
    } finally {
      setAuditLoading(false);
    }
  }, [subscription]);

  const loadPreview = useCallback(async () => {
    if (!subscription) return;
    setPreviewLoading(true);
    try {
      const res = await integrationApi.previewSubscription(subscription.id, { page: 1, pageSize: 20 });
      setPreviewData(res);
    } catch (e: any) {
      message.error(e.message || '加载实时预览数据失败');
    } finally {
      setPreviewLoading(false);
    }
  }, [subscription]);

  const loadDdl = useCallback(async () => {
    if (!subscription) return;
    setDdlLoading(true);
    try {
      const res = await integrationApi.getDbViewDdl(subscription.id);
      setDdlInfo(res);
    } catch (e: any) {
      message.error(e.message || '加载 DB View DDL 失败');
    } finally {
      setDdlLoading(false);
    }
  }, [subscription]);

  const loadMqLogs = useCallback(async () => {
    if (!subscription) return;
    setMqLoading(true);
    try {
      const list = await integrationApi.listMqLogs(subscription.id, 50);
      setMqLogs(list || []);
    } catch (e: any) {
      message.error(e.message || '加载 MQ 投递日志失败');
    } finally {
      setMqLoading(false);
    }
  }, [subscription]);

  useEffect(() => {
    if (!open || !subscription) return;
    setActiveTab('audit');
    setSandboxResult(null);
    loadAuditLogs();
    loadPreview();
    if (subscription.protocols?.includes('DB_VIEW')) loadDdl();
    if (subscription.protocols?.includes('MQ')) loadMqLogs();
  }, [open, subscription, loadAuditLogs, loadPreview, loadDdl, loadMqLogs]);

  const handleSandboxRun = async () => {
    if (!subscription) return;
    setSandboxLoading(true);
    try {
      const res = await integrationApi.sandboxTestSubscription(subscription.id, {
        apiKey: sandboxKey.trim() || undefined,
        page: 1,
        pageSize: 5,
      });
      setSandboxResult(res);
      await loadAuditLogs();
    } catch (e: any) {
      message.error(e.message || '沙箱请求失败');
    } finally {
      setSandboxLoading(false);
    }
  };

  const handleRebuildDbView = async () => {
    if (!subscription) return;
    setRebuilding(true);
    try {
      const res = await integrationApi.rebuildDbView(subscription.id);
      setDdlInfo(res);
      message.success(`实时视图 ${res.fullViewName} 已在 PostgreSQL 中重建成功`);
    } catch (e: any) {
      message.error(e.message || '重建视图失败');
    } finally {
      setRebuilding(false);
    }
  };

  const handlePublishMq = async (eventType: string, simulateFail = false) => {
    if (!subscription) return;
    setPublishing(true);
    try {
      const res = await integrationApi.publishMqEvent(subscription.id, { eventType, simulateFail });
      message[res.status === 'DELIVERED' ? 'success' : 'warning'](
        res.status === 'DELIVERED' ? `MQ 事件 ${res.eventType} 投递成功` : `模拟投递失败，已进入死信队列`
      );
      await loadMqLogs();
    } catch (e: any) {
      message.error(e.message || 'MQ 推送失败');
    } finally {
      setPublishing(false);
    }
  };

  const handleRetryMq = async (logId: string) => {
    try {
      await integrationApi.retryMqLog(logId);
      message.success('死信消息重投成功');
      await loadMqLogs();
    } catch (e: any) {
      message.error(e.message || '重投失败');
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    message.success(`已复制 ${label}`);
  };

  if (!subscription) return null;

  const protocols = subscription.protocols || ['WEB_API'];

  return (
    <Drawer
      open={open}
      title={`订阅运行态与运维监控 · ${subscription.name} (${subscription.viewCode})`}
      width={920}
      onClose={onClose}
      destroyOnClose
    >
      <Descriptions size="small" bordered column={3} className="mb-4">
        <Descriptions.Item label="模型 / 版本基准">
          {subscription.modelKey} ·{' '}
          {subscription.versionBindMode === 'VERSION'
            ? `版本 ${subscription.versionId}`
            : `标记 ${subscription.versionFlag || 'Current'}`}
        </Descriptions.Item>
        <Descriptions.Item label="对象 / 格式">
          <Tag color="blue">{subscription.objectType || 'ENTITY'}</Tag>
          <Tag>{subscription.format || 'LEAF_CURRENT'}</Tag>
        </Descriptions.Item>
        <Descriptions.Item label="启用协议">
          {protocols.map((p) => (
            <Tag key={p} color={p === 'WEB_API' ? 'blue' : p === 'MQ' ? 'purple' : 'green'}>
              {p}
            </Tag>
          ))}
        </Descriptions.Item>
      </Descriptions>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'audit',
            label: (
              <span>
                <ApiOutlined className="mr-1" />
                API 调用审计 ({auditLogs.length})
              </span>
            ),
            children: (
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <Text type="secondary" className="text-xs">
                    实时记录所有 Open API 与沙箱调用的鉴权状态、返回行数、耗时与拦截原因。
                  </Text>
                  <Button size="small" icon={<ReloadOutlined />} onClick={loadAuditLogs} loading={auditLoading}>
                    刷新
                  </Button>
                </div>
                <Table
                  size="small"
                  rowKey="id"
                  loading={auditLoading}
                  dataSource={auditLogs}
                  pagination={{ pageSize: 8 }}
                  columns={[
                    { title: '调用时间', dataIndex: 'calledAt', width: 160 },
                    {
                      title: '调用方 / Key',
                      render: (_, r) => (
                        <div>
                          <div className="text-xs font-medium">{r.callerName}</div>
                          {r.keyPrefix && <div className="text-[11px] font-mono text-slate-400">{r.keyPrefix}***</div>}
                        </div>
                      ),
                    },
                    {
                      title: '状态',
                      dataIndex: 'httpStatus',
                      width: 80,
                      render: (s) => (
                        <Tag color={s === 200 ? 'success' : s === 401 ? 'warning' : 'error'}>{s}</Tag>
                      ),
                    },
                    { title: '返回行数', dataIndex: 'recordCount', width: 85 },
                    { title: '耗时(ms)', dataIndex: 'latencyMs', width: 85 },
                    { title: '来源', dataIndex: 'source', width: 95, render: (v) => <Tag>{v}</Tag> },
                    { title: '说明 / 拦截原因', dataIndex: 'message', ellipsis: true },
                  ]}
                />
              </div>
            ),
          },
          {
            key: 'sandbox',
            label: 'Web API 鉴权沙箱',
            children: (
              <div className="space-y-3">
                <Alert
                  type="info"
                  showIcon
                  message={`GET /api/v1/open/subscriptions/${subscription.viewCode}?page=1&pageSize=5`}
                  description="输入已授权 API Key 验证 200 正常返回与脱敏效果；留空或输入无效 Key 可验证 401/403 拦截并实时写入审计日志。"
                />
                <Space.Compact className="w-full">
                  <Input
                    placeholder="输入 X-API-Key 明文（留空测试 401 拦截）"
                    value={sandboxKey}
                    onChange={(e) => setSandboxKey(e.target.value)}
                  />
                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    loading={sandboxLoading}
                    onClick={handleSandboxRun}
                  >
                    发起真实请求
                  </Button>
                </Space.Compact>
                {sandboxResult && (
                  <div className="space-y-2">
                    <Space>
                      <Tag color={sandboxResult.httpStatus === 200 ? 'success' : 'error'}>
                        HTTP {sandboxResult.httpStatus}
                      </Tag>
                      <Text type="secondary" className="text-xs">
                        耗时 {sandboxResult.latencyMs} ms
                      </Text>
                    </Space>
                    <pre className="p-3 rounded bg-slate-900 text-emerald-300 text-xs overflow-auto max-h-80">
                      {JSON.stringify(sandboxResult.payload || sandboxResult, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            ),
          },
          {
            key: 'preview',
            label: `数据样本预览 (${previewData?.total ?? 0})`,
            children: (
              <Table
                size="small"
                loading={previewLoading}
                scroll={{ x: 'max-content' }}
                rowKey={(_, idx) => String(idx)}
                dataSource={previewData?.records || []}
                pagination={{ pageSize: 10 }}
                columns={(previewData?.columns || []).map((c: any) => ({
                  title: c.title,
                  dataIndex: c.key,
                  ellipsis: true,
                }))}
              />
            ),
          },
          ...(protocols.includes('MQ')
            ? [
                {
                  key: 'mq',
                  label: (
                    <span>
                      <SendOutlined className="mr-1" />
                      Kafka MQ 投递日志 ({mqLogs.length})
                    </span>
                  ),
                  children: (
                    <div className="space-y-3">
                      <Space wrap>
                        <Button
                          type="primary"
                          size="small"
                          loading={publishing}
                          onClick={() => handlePublishMq('UPDATED', false)}
                        >
                          模拟实时变更推送
                        </Button>
                        <Button
                          size="small"
                          loading={publishing}
                          onClick={() => handlePublishMq('VERSION_COMMIT', false)}
                        >
                          模拟版本封版推送
                        </Button>
                        <Button
                          size="small"
                          loading={publishing}
                          onClick={() => handlePublishMq('MANUAL_REPLAY', false)}
                        >
                          手工全量补推
                        </Button>
                        <Button
                          size="small"
                          danger
                          loading={publishing}
                          onClick={() => handlePublishMq('UPDATED', true)}
                        >
                          模拟投递失败(死信)
                        </Button>
                        <Button size="small" icon={<ReloadOutlined />} onClick={loadMqLogs}>
                          刷新
                        </Button>
                      </Space>
                      <Table
                        size="small"
                        rowKey="id"
                        loading={mqLoading}
                        dataSource={mqLogs}
                        pagination={{ pageSize: 6 }}
                        columns={[
                          { title: '投递时间', dataIndex: 'sentAt', width: 155 },
                          { title: '事件类型', dataIndex: 'eventType', width: 130, render: (v) => <Tag color="purple">{v}</Tag> },
                          { title: 'Topic / Key', render: (_, r) => <span className="font-mono text-xs">{r.topic} · {r.messageKey}</span> },
                          { title: '条数', dataIndex: 'recordCount', width: 65 },
                          {
                            title: '状态',
                            dataIndex: 'status',
                            width: 95,
                            render: (s) => (
                              <Badge
                                status={s === 'DELIVERED' ? 'success' : s === 'DEAD' ? 'error' : 'processing'}
                                text={s}
                              />
                            ),
                          },
                          {
                            title: '操作',
                            width: 85,
                            render: (_, r) =>
                              r.status === 'DEAD' ? (
                                <Button size="small" type="link" onClick={() => handleRetryMq(r.id)}>
                                  一键重投
                                </Button>
                              ) : (
                                <Text type="secondary" className="text-xs">-</Text>
                              ),
                          },
                        ]}
                      />
                    </div>
                  ),
                },
              ]
            : []),
          ...(protocols.includes('DB_VIEW')
            ? [
                {
                  key: 'dbview',
                  label: (
                    <span>
                      <DatabaseOutlined className="mr-1" />
                      DB View 实时视图 DDL
                    </span>
                  ),
                  children: (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Space>
                          <Tag color="green">{ddlInfo?.fullViewName || 'mdm_sub.*'}</Tag>
                          {ddlInfo?.lastBuiltAt && (
                            <Text type="secondary" className="text-xs">
                              最近重建：{ddlInfo.lastBuiltAt}
                            </Text>
                          )}
                        </Space>
                        <Space>
                          <Button
                            size="small"
                            icon={<CopyOutlined />}
                            onClick={() => ddlInfo?.ddlSql && copyText(ddlInfo.ddlSql, 'DDL SQL')}
                          >
                            复制 DDL
                          </Button>
                          <Button
                            size="small"
                            type="primary"
                            icon={<SyncOutlined />}
                            loading={rebuilding || ddlLoading}
                            onClick={handleRebuildDbView}
                          >
                            立即在库中重建视图
                          </Button>
                        </Space>
                      </div>
                      <pre className="p-3 rounded bg-slate-900 text-sky-300 text-xs overflow-auto max-h-64">
                        {ddlInfo?.ddlSql || '加载中...'}
                      </pre>
                      <Text strong className="text-xs block">只读角色授权 SQL (GRANT)</Text>
                      <pre className="p-2.5 rounded bg-slate-100 text-slate-700 text-xs overflow-auto">
                        {ddlInfo?.grantSql || ''}
                      </pre>
                      <Text strong className="text-xs block">ETL 下游查询示例</Text>
                      <pre className="p-2.5 rounded bg-slate-100 text-slate-700 text-xs overflow-auto">
                        {ddlInfo?.sampleQuerySql || ''}
                      </pre>
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
    </Drawer>
  );
};
