import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Descriptions,
  Drawer,
  Modal,
  Segmented,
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
  AuditOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloudServerOutlined,
  CodeOutlined,
  CopyOutlined,
  KeyOutlined,
  LockOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SendOutlined,
} from '@ant-design/icons';
import type {
  MqConnector,
  MqDeliveryLog,
  SubscriptionApiKey,
  SubscriptionView,
} from '../../types';
import {
  buildMqCloudEventEnvelope,
  executeSubscriptionQuery,
  maskApiKeyDisplay,
  MQ_BROKER_META,
  normalizeSubscription,
  simulateMqPublish,
  simulateWebApiRequest,
  SUBSCRIPTION_OBJECT_META,
  type SimulatedApiResponse,
  type SubscriptionQueryContext,
} from '../../utils/subscriptionEngine';

const { Text } = Typography;

interface ApiAuditLogItem {
  id: string;
  calledAt: string;
  callerName: string;
  keyPrefix?: string;
  httpStatus: number;
  recordCount: number;
  latencyMs: number;
  clientIp: string;
  message: string;
  source?: 'MOCK' | 'SANDBOX';
}

function buildInitialAuditLogs(
  sub: SubscriptionView,
  apiKeys: SubscriptionApiKey[],
  totalRecords: number
): ApiAuditLogItem[] {
  const boundKeys = apiKeys.filter((k) => k.boundSubscriptionIds.includes(sub.id));
  const primaryKey = boundKeys[0];
  const unboundKey = apiKeys.find((k) => !k.boundSubscriptionIds.includes(sub.id));
  const pageSize = Math.min(totalRecords, 50);

  const logs: ApiAuditLogItem[] = [];
  if (primaryKey) {
    logs.push(
      {
        id: `${sub.id}-log-1`,
        calledAt: '2026-12-27 09:42:18',
        callerName: primaryKey.name,
        keyPrefix: primaryKey.keyPrefix,
        httpStatus: 200,
        recordCount: totalRecords,
        latencyMs: 34,
        clientIp: '10.24.8.105',
        message: '全量拉取成功 (page=1, pageSize=100)',
        source: 'MOCK',
      },
      {
        id: `${sub.id}-log-2`,
        calledAt: '2026-12-27 08:15:03',
        callerName: primaryKey.name,
        keyPrefix: primaryKey.keyPrefix,
        httpStatus: 200,
        recordCount: pageSize,
        latencyMs: 28,
        clientIp: '10.24.8.105',
        message: '定时同步拉取成功 (page=1, pageSize=50)',
        source: 'MOCK',
      }
    );
  }
  if (unboundKey) {
    logs.push({
      id: `${sub.id}-log-3`,
      calledAt: '2026-12-26 19:20:44',
      callerName: unboundKey.name,
      keyPrefix: unboundKey.keyPrefix,
      httpStatus: 403,
      recordCount: 0,
      latencyMs: 9,
      clientIp: '10.24.12.66',
      message: 'API Key 未绑定授权此订阅服务，网关已拦截',
      source: 'MOCK',
    });
  }
  logs.push({
    id: `${sub.id}-log-4`,
    calledAt: '2026-12-26 14:05:11',
    callerName: '匿名请求（未携带 Key）',
    httpStatus: 401,
    recordCount: 0,
    latencyMs: 5,
    clientIp: '172.16.40.19',
    message: '缺少 X-API-Key 请求头，拒绝访问',
    source: 'MOCK',
  });
  if (primaryKey) {
    logs.push({
      id: `${sub.id}-log-5`,
      calledAt: '2026-12-25 23:00:02',
      callerName: primaryKey.name,
      keyPrefix: primaryKey.keyPrefix,
      httpStatus: 200,
      recordCount: totalRecords,
      latencyMs: 41,
      clientIp: '10.24.8.105',
      message: '夜间批处理拉取成功 (page=1, pageSize=100)',
      source: 'MOCK',
    });
  }
  return logs;
}

function buildInitialMqLogs(
  sub: SubscriptionView,
  connector: MqConnector | undefined,
  records: Record<string, any>[],
  resolvedVersionName: string
): MqDeliveryLog[] {
  const topic = sub.mqConfig?.topic || `mdm.sub.${sub.viewCode}`;
  const connName = connector?.name || '生产 Kafka 主数据总线集群';
  const brokerType = connector?.brokerType || 'KAFKA';
  const firstCode = records[0]?.Code || records[0]?.ChildCode || sub.viewCode;
  const msgKey = `${sub.entityKey || sub.objectType}:${firstCode}`;
  return [
    {
      id: `${sub.id}-mq-1`,
      subscriptionId: sub.id,
      connectorName: connName,
      brokerType,
      topic,
      eventId: 'evt_20261227_9a1b',
      eventType: 'UPDATED',
      messageKey: msgKey,
      recordCount: 1,
      status: 'DELIVERED',
      retryCount: 0,
      latencyMs: 19,
      sentAt: '2026-12-27 09:30:14',
      payloadPreview: buildMqCloudEventEnvelope(
        sub,
        'UPDATED',
        records.slice(0, 1),
        resolvedVersionName,
        'evt_20261227_9a1b'
      ),
    },
    {
      id: `${sub.id}-mq-2`,
      subscriptionId: sub.id,
      connectorName: connName,
      brokerType,
      topic,
      eventId: 'evt_20261226_4c8d',
      eventType: 'VERSION_COMMIT',
      messageKey: sub.viewCode,
      recordCount: records.length,
      status: 'DELIVERED',
      retryCount: 0,
      latencyMs: 42,
      sentAt: '2026-12-26 18:00:05',
      payloadPreview: buildMqCloudEventEnvelope(
        sub,
        'VERSION_COMMIT',
        records,
        resolvedVersionName,
        'evt_20261226_4c8d'
      ),
    },
    {
      id: `${sub.id}-mq-3`,
      subscriptionId: sub.id,
      connectorName: connName,
      brokerType,
      topic,
      eventId: 'evt_20261225_7e2f',
      eventType: 'UPDATED',
      messageKey: msgKey,
      recordCount: 0,
      status: 'DEAD',
      retryCount: sub.mqConfig?.maxRetries ?? 3,
      latencyMs: 3005,
      sentAt: '2026-12-25 22:14:51',
      errorMessage: 'Broker 节点瞬时超时（ConnectTimeout），超过最大重试次数进入死信队列',
      payloadPreview: buildMqCloudEventEnvelope(
        sub,
        'UPDATED',
        records.slice(0, 1),
        resolvedVersionName,
        'evt_20261225_7e2f'
      ),
    },
  ];
}

interface SubscriptionPreviewDrawerProps {
  open: boolean;
  subscription: SubscriptionView | null;
  defaultTab?: 'preview' | 'audit' | 'sandbox' | 'mq';
  apiKeys: SubscriptionApiKey[];
  mqConnectors?: MqConnector[];
  queryContext: SubscriptionQueryContext;
  onClose: () => void;
  onQuickBindApiKey?: (apiKeyId: string, subscriptionId: string) => void;
}

export const SubscriptionPreviewDrawer: React.FC<SubscriptionPreviewDrawerProps> = ({
  open,
  subscription,
  defaultTab = 'audit',
  apiKeys,
  mqConnectors = [],
  queryContext,
  onClose,
  onQuickBindApiKey,
}) => {
  const normalizeTab = (t?: 'preview' | 'audit' | 'sandbox' | 'mq'): 'audit' | 'sandbox' | 'mq' =>
    t === 'sandbox' ? 'sandbox' : t === 'mq' ? 'mq' : 'audit';

  const [activeTab, setActiveTab] = useState<'audit' | 'sandbox' | 'mq'>(normalizeTab(defaultTab));
  const [auditFilter, setAuditFilter] = useState<'ALL' | 'OK' | 'DENIED'>('ALL');
  const [auditLogs, setAuditLogs] = useState<ApiAuditLogItem[]>([]);
  const [mqLogs, setMqLogs] = useState<MqDeliveryLog[]>([]);
  const [inspectMqLog, setInspectMqLog] = useState<MqDeliveryLog | null>(null);
  const [selectedTestKey, setSelectedTestKey] = useState<string>('__NONE__');
  const [apiResponse, setApiResponse] = useState<SimulatedApiResponse | null>(null);

  const normSub = useMemo(
    () => (subscription ? normalizeSubscription(subscription) : null),
    [subscription]
  );

  const previewResult = useMemo(() => {
    if (!normSub) return null;
    return executeSubscriptionQuery(normSub, queryContext);
  }, [normSub, queryContext]);

  const boundActiveKeys = useMemo(
    () =>
      normSub
        ? apiKeys.filter(
            (k) => k.boundSubscriptionIds.includes(normSub.id) && k.status === 'Active'
          )
        : [],
    [apiKeys, normSub]
  );

  const hasMqEnabled = Boolean(normSub?.mqConfig?.enabled || normSub?.protocols?.includes('MQ'));
  const boundMqConnector = useMemo(
    () => mqConnectors.find((c) => c.id === normSub?.mqConfig?.connectorId),
    [mqConnectors, normSub?.mqConfig?.connectorId]
  );

  useEffect(() => {
    if (!open || !normSub || !previewResult) return;
    setActiveTab(normalizeTab(defaultTab));
    setAuditFilter('ALL');
    setAuditLogs(buildInitialAuditLogs(normSub, apiKeys, previewResult.total));
    setMqLogs(
      hasMqEnabled
        ? buildInitialMqLogs(
            normSub,
            mqConnectors.find((c) => c.id === normSub.mqConfig?.connectorId),
            previewResult.records,
            previewResult.resolvedVersion?.name || 'VERSION_1'
          )
        : []
    );
    setInspectMqLog(null);
    // 默认优先选已绑定的第一个 Key，若没有则选 __NONE__ 以直观体现未绑定拦截
    const firstBound = apiKeys.find((k) => k.boundSubscriptionIds.includes(normSub.id));
    const initKeyVal = firstBound ? firstBound.apiKey : '__NONE__';
    setSelectedTestKey(initKeyVal);
    setApiResponse(
      simulateWebApiRequest(
        normSub,
        initKeyVal === '__NONE__' ? '' : initKeyVal,
        apiKeys,
        queryContext,
        1,
        10
      )
    );
  }, [open, normSub?.id, defaultTab]);

  if (!normSub || !previewResult) return null;

  const endpointUrl = `https://mdm.enterprise.local/api/v1/open/subscriptions/${normSub.viewCode}`;
  const effectiveHeaderKey = selectedTestKey === '__NONE__' ? '' : selectedTestKey;
  const curlSnippet = effectiveHeaderKey
    ? `curl -X GET "${endpointUrl}?page=1&pageSize=10" \\
  -H "X-API-Key: ${effectiveHeaderKey}" \\
  -H "Accept: application/json"`
    : `curl -X GET "${endpointUrl}?page=1&pageSize=10" \\
  -H "Accept: application/json"`;

  const handleRunTest = (overrideKey?: string) => {
    const keyToUse = overrideKey !== undefined ? overrideKey : selectedTestKey;
    const resp = simulateWebApiRequest(
      normSub,
      keyToUse === '__NONE__' ? '' : keyToUse,
      apiKeys,
      queryContext,
      1,
      10
    );
    setApiResponse(resp);

    const matchedKey = apiKeys.find((k) => k.apiKey === keyToUse);
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const returnedRows = resp.httpStatus === 200 ? resp.payload?.data?.records?.length ?? 0 : 0;
    setAuditLogs((prev) => [
      {
        id: `sandbox-${Date.now()}`,
        calledAt: nowStr,
        callerName: matchedKey ? matchedKey.name : '匿名请求（未携带 Key）',
        keyPrefix: matchedKey?.keyPrefix,
        httpStatus: resp.httpStatus,
        recordCount: returnedRows,
        latencyMs: resp.latencyMs,
        clientIp: '127.0.0.1 (沙箱)',
        message: resp.payload?.message || (resp.httpStatus === 200 ? '沙箱调试调用成功' : '网关拦截'),
        source: 'SANDBOX',
      },
      ...prev,
    ]);
  };

  const handleCopyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt);
    message.success(`${label}已复制到剪贴板`);
  };

  const filteredAuditLogs = auditLogs.filter((item) => {
    if (auditFilter === 'OK') return item.httpStatus === 200;
    if (auditFilter === 'DENIED') return item.httpStatus !== 200;
    return true;
  });

  const successCount = auditLogs.filter((l) => l.httpStatus === 200).length;
  const deniedCount = auditLogs.length - successCount;
  const totalReturnedRows = auditLogs.reduce((acc, l) => acc + l.recordCount, 0);

  const auditColumns = [
    {
      title: '调用时间',
      dataIndex: 'calledAt',
      key: 'calledAt',
      width: 160,
      render: (v: string, r: ApiAuditLogItem) => (
        <Space size={4}>
          <span className="font-mono text-xs">{v}</span>
          {r.source === 'SANDBOX' && (
            <Tag color="cyan" className="m-0 text-[10px] leading-4 px-1">
              沙箱
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: '调用方 / API Key',
      key: 'caller',
      width: 200,
      render: (_: any, r: ApiAuditLogItem) => (
        <div className="leading-snug">
          <div className="text-xs font-medium text-gray-800">{r.callerName}</div>
          {r.keyPrefix && (
            <div className="text-[11px] font-mono text-gray-400">{r.keyPrefix}...</div>
          )}
        </div>
      ),
    },
    {
      title: '响应状态',
      dataIndex: 'httpStatus',
      key: 'httpStatus',
      width: 100,
      render: (status: number) => (
        <Tag
          icon={status === 200 ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
          color={status === 200 ? 'success' : status === 401 ? 'error' : 'warning'}
          className="m-0 font-mono"
        >
          {status}
        </Tag>
      ),
    },
    {
      title: '返回记录数',
      dataIndex: 'recordCount',
      key: 'recordCount',
      width: 105,
      align: 'right' as const,
      render: (cnt: number, r: ApiAuditLogItem) =>
        r.httpStatus === 200 ? (
          <span className="font-mono text-xs font-semibold text-blue-600">{cnt} 条</span>
        ) : (
          <span className="font-mono text-xs text-gray-400">0 条</span>
        ),
    },
    {
      title: '耗时',
      dataIndex: 'latencyMs',
      key: 'latencyMs',
      width: 80,
      align: 'right' as const,
      render: (ms: number) => <span className="font-mono text-xs text-gray-500">{ms} ms</span>,
    },
    {
      title: '来源 IP',
      dataIndex: 'clientIp',
      key: 'clientIp',
      width: 130,
      render: (ip: string) => <span className="font-mono text-xs text-gray-500">{ip}</span>,
    },
    {
      title: '调用说明 / 拦截原因',
      dataIndex: 'message',
      key: 'message',
      ellipsis: true,
      render: (msg: string) => <span className="text-xs text-gray-600">{msg}</span>,
    },
  ];

  const handleSimulateMqPush = (eventType: MqDeliveryLog['eventType']) => {
    const log = simulateMqPublish(normSub, boundMqConnector, eventType, queryContext);
    setMqLogs((prev) => [log, ...prev]);
    if (log.status === 'DELIVERED') {
      message.success(
        `已向 ${log.connectorName} (${log.topic}) 投递 ${log.recordCount} 条记录，耗时 ${log.latencyMs} ms`
      );
    } else {
      message.error(log.errorMessage || 'MQ 投递失败，已进入死信队列');
    }
  };

  const handleRetryMqLog = (target: MqDeliveryLog) => {
    if (!boundMqConnector || boundMqConnector.status !== 'Active' || normSub.status !== 'Active') {
      message.error('当前订阅或关联的 MQ 连接器处于禁用状态，无法重投');
      return;
    }
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
    setMqLogs((prev) =>
      prev.map((item) =>
        item.id === target.id
          ? {
              ...item,
              status: 'DELIVERED',
              retryCount: item.retryCount + 1,
              recordCount: Math.max(1, target.payloadPreview?.mdm?.recordCount ?? 1),
              latencyMs: 21,
              sentAt: nowStr,
              errorMessage: undefined,
            }
          : item
      )
    );
    message.success(`事件 ${target.eventId} 重投成功`);
  };

  const mqDeliveredCount = mqLogs.filter((l) => l.status === 'DELIVERED').length;
  const mqDeadCount = mqLogs.filter((l) => l.status === 'DEAD').length;

  const selectedKeyObj = apiKeys.find((k) => k.apiKey === selectedTestKey);
  const canQuickBind =
    selectedKeyObj &&
    !selectedKeyObj.boundSubscriptionIds.includes(normSub.id) &&
    onQuickBindApiKey;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={940}
      destroyOnClose
      title={
        <Space size={8}>
          <AuditOutlined className="text-blue-600" />
          <span>API 调用审计与 Web API 调试：{normSub.name}</span>
          <Badge
            status={normSub.status === 'Active' ? 'success' : 'default'}
            text={normSub.status === 'Active' ? '已启用' : '已禁用'}
          />
        </Space>
      }
    >
      <div className="flex flex-col gap-3">
        <Descriptions size="small" bordered column={3} className="bg-white">
          <Descriptions.Item label="订阅标识">
            <code className="text-xs font-semibold">{normSub.viewCode}</code>
          </Descriptions.Item>
          <Descriptions.Item label="主数据模型">{normSub.modelKey}</Descriptions.Item>
          <Descriptions.Item label="版本基准">
            <Tag color="geekblue" className="m-0">
              {previewResult.resolvedBindLabel}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label="数据对象">
            <Tag color={SUBSCRIPTION_OBJECT_META[normSub.objectType].badgeColor} className="m-0">
              {SUBSCRIPTION_OBJECT_META[normSub.objectType].label}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label="数据源">{previewResult.sourceLabel}</Descriptions.Item>
          <Descriptions.Item label="数据源格式">
            <Tag color={previewResult.formatMeta.tagColor} className="m-0">
              {previewResult.formatMeta.cnName} ({previewResult.formatMeta.enName})
            </Tag>
          </Descriptions.Item>
        </Descriptions>

        <Tabs
          size="small"
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as 'audit' | 'sandbox' | 'mq')}
          items={[
            {
              key: 'audit',
              label: (
                <Space size={4}>
                  <AuditOutlined />
                  <span>API 调用审计 ({auditLogs.length} 条)</span>
                </Space>
              ),
              children: (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <Space size={12} className="text-xs">
                      <Text type="secondary" className="text-xs">
                        累计调用 <strong className="text-gray-800">{auditLogs.length}</strong> 次
                      </Text>
                      <Text type="secondary" className="text-xs">
                        成功 <strong className="text-green-600">{successCount}</strong> 次
                      </Text>
                      <Text type="secondary" className="text-xs">
                        拦截 <strong className="text-red-500">{deniedCount}</strong> 次
                      </Text>
                      <Text type="secondary" className="text-xs">
                        累计返回 <strong className="text-blue-600">{totalReturnedRows}</strong> 条记录
                      </Text>
                    </Space>
                    <Segmented
                      size="small"
                      value={auditFilter}
                      onChange={(v) => setAuditFilter(v as 'ALL' | 'OK' | 'DENIED')}
                      options={[
                        { label: `全部 (${auditLogs.length})`, value: 'ALL' },
                        { label: `成功 (${successCount})`, value: 'OK' },
                        { label: `拦截 (${deniedCount})`, value: 'DENIED' },
                      ]}
                    />
                  </div>

                  <Table
                    size="small"
                    bordered
                    rowKey="id"
                    columns={auditColumns}
                    dataSource={filteredAuditLogs}
                    scroll={{ x: 'max-content', y: 440 }}
                    pagination={{
                      pageSize: 10,
                      size: 'small',
                      showSizeChanger: false,
                      showTotal: (t) => `共 ${t} 条调用审计记录`,
                    }}
                  />
                </div>
              ),
            },
            {
              key: 'sandbox',
              label: (
                <Space size={4}>
                  <ApiOutlined />
                  <span>
                    Web API 鉴权沙箱（已授权 {boundActiveKeys.length} 个有效 API Key）
                  </span>
                </Space>
              ),
              children: (
                <div className="flex flex-col gap-3">
                  <Alert
                    type="info"
                    showIcon
                    icon={<LockOutlined />}
                    className="text-xs"
                    message="Web API 访问控制规则：外部调用方必须在请求头携带 X-API-Key，且该 API Key 处于启用状态并与当前订阅绑定授权，否则网关将拦截返回 401 / 403。沙箱发出的测试请求也会实时写入「API 调用审计」。"
                  />

                  <Card size="small" className="shadow-none bg-slate-50">
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center gap-2">
                        <Tag color="blue" className="m-0 font-mono font-semibold">
                          GET
                        </Tag>
                        <code className="text-xs bg-white px-2 py-1 rounded border flex-1 truncate">
                          {endpointUrl}?page=1&amp;pageSize=10
                        </code>
                        <Button
                          size="small"
                          icon={<CopyOutlined />}
                          onClick={() => handleCopyText(endpointUrl, 'API 地址')}
                        >
                          复制地址
                        </Button>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs text-gray-600 flex items-center gap-1">
                          <KeyOutlined /> 选择测试 API Key：
                        </span>
                        <Select
                          size="small"
                          style={{ width: 420 }}
                          value={selectedTestKey}
                          onChange={(val) => {
                            setSelectedTestKey(val);
                            handleRunTest(val);
                          }}
                          options={[
                            {
                              label: '🚫 不携带 X-API-Key 请求头（模拟匿名未授权请求 -> 401）',
                              value: '__NONE__',
                            },
                            ...apiKeys.map((k) => {
                              const isBound = k.boundSubscriptionIds.includes(normSub.id);
                              const statusTag =
                                k.status !== 'Active'
                                  ? '⛔ 已禁用 -> 401'
                                  : isBound
                                  ? '✅ 已绑定授权 -> 200'
                                  : '⚠️ 未绑定此订阅 -> 403';
                              return {
                                label: `${k.name} (${maskApiKeyDisplay(k.apiKey)}) [${statusTag}]`,
                                value: k.apiKey,
                              };
                            }),
                          ]}
                        />
                        <Button
                          size="small"
                          type="primary"
                          icon={<PlayCircleOutlined />}
                          onClick={() => handleRunTest()}
                        >
                          发送测试请求
                        </Button>
                        {canQuickBind && (
                          <Button
                            size="small"
                            onClick={() => {
                              onQuickBindApiKey!(selectedKeyObj!.id, normSub.id);
                              setTimeout(() => handleRunTest(selectedTestKey), 0);
                            }}
                          >
                            一键绑定该 Key 并重试
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-gray-600">cURL 调用示例</span>
                      <Button
                        size="small"
                        type="link"
                        className="p-0 h-auto text-xs"
                        icon={<CopyOutlined />}
                        onClick={() => handleCopyText(curlSnippet, 'cURL 命令')}
                      >
                        复制 cURL
                      </Button>
                    </div>
                    <pre className="bg-slate-800 text-green-300 p-2.5 rounded text-xs font-mono overflow-x-auto m-0">
                      {curlSnippet}
                    </pre>
                  </div>

                  {apiResponse && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Space size={8}>
                          <span className="text-xs font-medium text-gray-600">模拟网关响应</span>
                          <Tag
                            icon={
                              apiResponse.httpStatus === 200 ? (
                                <CheckCircleOutlined />
                              ) : (
                                <CloseCircleOutlined />
                              )
                            }
                            color={apiResponse.httpStatus === 200 ? 'success' : 'error'}
                            className="m-0 font-mono"
                          >
                            HTTP {apiResponse.httpStatus}
                          </Tag>
                          <span className="text-xs text-gray-400">
                            耗时 {apiResponse.latencyMs} ms
                          </span>
                        </Space>
                      </div>
                      <pre className="bg-slate-900 text-slate-100 p-3 rounded text-xs font-mono overflow-auto max-h-80 m-0">
                        {JSON.stringify(apiResponse.payload, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              ),
            },
            ...(
              hasMqEnabled
                ? [
                    {
                      key: 'mq',
                      label: (
                        <Space size={4}>
                          <CloudServerOutlined />
                          <span>MQ 投递日志与补推 ({mqLogs.length} 条)</span>
                        </Space>
                      ),
                      children: (
                        <div className="flex flex-col gap-3">
                          <div className="flex items-center justify-between flex-wrap gap-2 bg-purple-50/60 border border-purple-100 rounded p-2.5">
                            <Space size={10} wrap className="text-xs">
                              <Tag color="purple" className="m-0">
                                {boundMqConnector
                                  ? `${MQ_BROKER_META[boundMqConnector.brokerType].label} · ${boundMqConnector.name}`
                                  : '未绑定连接器'}
                              </Tag>
                              <span className="font-mono text-xs text-gray-600">
                                Topic: {normSub.mqConfig?.topic || `mdm.sub.${normSub.viewCode}`}
                              </span>
                              <Text type="secondary" className="text-xs">
                                已投递 <strong className="text-green-600">{mqDeliveredCount}</strong>
                              </Text>
                              <Text type="secondary" className="text-xs">
                                死信 <strong className="text-red-500">{mqDeadCount}</strong>
                              </Text>
                            </Space>
                            <Space size={6} wrap>
                              <Button
                                size="small"
                                icon={<SendOutlined />}
                                onClick={() => handleSimulateMqPush('UPDATED')}
                              >
                                模拟实时变更推送
                              </Button>
                              <Button
                                size="small"
                                icon={<SendOutlined />}
                                onClick={() => handleSimulateMqPush('VERSION_COMMIT')}
                              >
                                模拟版本封版推送
                              </Button>
                              <Button
                                size="small"
                                type="primary"
                                icon={<ReloadOutlined />}
                                onClick={() => handleSimulateMqPush('MANUAL_REPLAY')}
                              >
                                手工全量补推
                              </Button>
                            </Space>
                          </div>

                          <Table
                            size="small"
                            bordered
                            rowKey="id"
                            dataSource={mqLogs}
                            scroll={{ x: 'max-content', y: 420 }}
                            pagination={{ pageSize: 8, size: 'small', showSizeChanger: false }}
                            columns={[
                              {
                                title: '投递时间',
                                dataIndex: 'sentAt',
                                width: 155,
                                render: (v: string) => <span className="font-mono text-xs">{v}</span>,
                              },
                              {
                                title: '事件类型',
                                dataIndex: 'eventType',
                                width: 130,
                                render: (t: MqDeliveryLog['eventType']) => (
                                  <Tag
                                    color={
                                      t === 'MANUAL_REPLAY'
                                        ? 'cyan'
                                        : t === 'VERSION_COMMIT'
                                        ? 'purple'
                                        : 'blue'
                                    }
                                    className="m-0 font-mono text-[11px]"
                                  >
                                    {t}
                                  </Tag>
                                ),
                              },
                              {
                                title: 'Message Key',
                                dataIndex: 'messageKey',
                                width: 150,
                                render: (k: string) => (
                                  <span className="font-mono text-xs text-gray-600">{k}</span>
                                ),
                              },
                              {
                                title: '记录数',
                                dataIndex: 'recordCount',
                                width: 80,
                                align: 'right' as const,
                                render: (n: number) => (
                                  <span className="font-mono text-xs font-semibold text-blue-600">
                                    {n} 条
                                  </span>
                                ),
                              },
                              {
                                title: '投递状态',
                                dataIndex: 'status',
                                width: 95,
                                render: (s: MqDeliveryLog['status']) =>
                                  s === 'DELIVERED' ? (
                                    <Tag color="success" className="m-0">
                                      已投递
                                    </Tag>
                                  ) : s === 'RETRYING' ? (
                                    <Tag color="processing" className="m-0">
                                      重试中
                                    </Tag>
                                  ) : (
                                    <Tag color="error" className="m-0">
                                      死信
                                    </Tag>
                                  ),
                              },
                              {
                                title: '重试/耗时',
                                key: 'meta',
                                width: 100,
                                render: (_: any, r: MqDeliveryLog) => (
                                  <span className="font-mono text-xs text-gray-500">
                                    {r.retryCount}次 / {r.latencyMs}ms
                                  </span>
                                ),
                              },
                              {
                                title: '操作',
                                key: 'ops',
                                width: 150,
                                render: (_: any, r: MqDeliveryLog) => (
                                  <Space size={4}>
                                    <Button
                                      size="small"
                                      type="link"
                                      className="px-1"
                                      icon={<CodeOutlined />}
                                      onClick={() => setInspectMqLog(r)}
                                    >
                                      消息体
                                    </Button>
                                    {r.status !== 'DELIVERED' && (
                                      <Button
                                        size="small"
                                        type="link"
                                        className="px-1"
                                        icon={<ReloadOutlined />}
                                        onClick={() => handleRetryMqLog(r)}
                                      >
                                        一键重投
                                      </Button>
                                    )}
                                  </Space>
                                ),
                              },
                            ]}
                          />
                        </div>
                      ),
                    },
                  ]
                : []
            ),
          ]}
        />
      </div>

      <Modal
        open={Boolean(inspectMqLog)}
        onCancel={() => setInspectMqLog(null)}
        footer={null}
        width={720}
        title={`CloudEvents 消息信封预览 · ${inspectMqLog?.eventId || ''}`}
      >
        {inspectMqLog?.errorMessage && (
          <Alert
            type="error"
            showIcon
            className="mb-2.5 text-xs"
            message={inspectMqLog.errorMessage}
          />
        )}
        <pre className="bg-slate-900 text-slate-100 p-3 rounded text-xs font-mono overflow-auto max-h-96 m-0">
          {inspectMqLog ? JSON.stringify(inspectMqLog.payloadPreview, null, 2) : ''}
        </pre>
      </Modal>
    </Drawer>
  );
};
