import { FormSection } from '../WorkControls';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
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
  CheckCircleOutlined,
  CloseCircleOutlined,
  CodeOutlined,
  CopyOutlined,
  DatabaseOutlined,
  KeyOutlined,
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
  generateDbViewDdl,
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
  defaultTab?: 'preview' | 'audit' | 'sandbox' | 'mq' | 'dbview';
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
  const normalizeTab = (
    t?: 'preview' | 'audit' | 'sandbox' | 'mq' | 'dbview'
  ): 'audit' | 'sandbox' | 'mq' | 'dbview' =>
    t === 'sandbox' ? 'sandbox' : t === 'mq' ? 'mq' : t === 'dbview' ? 'dbview' : 'audit';

  const [activeTab, setActiveTab] = useState<'audit' | 'sandbox' | 'mq' | 'dbview'>(
    normalizeTab(defaultTab)
  );
  const [auditFilter, setAuditFilter] = useState<'ALL' | 'OK' | 'DENIED'>('ALL');
  const [auditLogs, setAuditLogs] = useState<ApiAuditLogItem[]>([]);
  const [mqLogs, setMqLogs] = useState<MqDeliveryLog[]>([]);
  const [inspectMqLog, setInspectMqLog] = useState<MqDeliveryLog | null>(null);
  const [dbViewRebuiltAt, setDbViewRebuiltAt] = useState<string>('');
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
  const hasDbViewEnabled = Boolean(
    normSub?.dbViewConfig?.enabled || normSub?.protocols?.includes('DB_VIEW')
  );
  const dbViewSql = useMemo(
    () => (normSub && hasDbViewEnabled ? generateDbViewDdl(normSub, queryContext) : null),
    [normSub, hasDbViewEnabled, queryContext]
  );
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

  const handleRunTest = (overrideKey?: string, keys = apiKeys) => {
    const keyToUse = overrideKey !== undefined ? overrideKey : selectedTestKey;
    const resp = simulateWebApiRequest(
      normSub,
      keyToUse === '__NONE__' ? '' : keyToUse,
      keys,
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
            <Tag color="cyan" className="m-0 text-xs leading-4 px-1">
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
            <div className="text-xs font-mono text-gray-400">{r.keyPrefix}...</div>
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
      title={`订阅审计与调试：${normSub.name}（${normSub.status === 'Active' ? '已启用' : '已禁用'}）`}
    >
      <div className="flex flex-col gap-3">
        <Descriptions size="small" bordered column={3} className="bg-white">
          <Descriptions.Item label="订阅标识">
            <code className="text-xs font-semibold">{normSub.viewCode}</code>
          </Descriptions.Item>
          <Descriptions.Item label="主数据模型">{normSub.modelKey}</Descriptions.Item>
          <Descriptions.Item label="版本基准">
            {previewResult.resolvedBindLabel}
          </Descriptions.Item>
          <Descriptions.Item label="数据对象">
            {SUBSCRIPTION_OBJECT_META[normSub.objectType].label}
          </Descriptions.Item>
          <Descriptions.Item label="数据源">{previewResult.sourceLabel}</Descriptions.Item>
          <Descriptions.Item label="数据源格式">
            {previewResult.formatMeta.cnName} ({previewResult.formatMeta.enName})
          </Descriptions.Item>
        </Descriptions>

        <Tabs
          size="small"
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as 'audit' | 'sandbox' | 'mq' | 'dbview')}
          items={[
            {
              key: 'audit',
              label: '调用审计',
              children: (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <Text type="secondary" className="text-xs">累计返回 {totalReturnedRows} 条记录</Text>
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
              label: 'API 调试',
              children: (
                <div className="flex flex-col gap-3">
                  <FormSection title={`模拟请求（${boundActiveKeys.length} 个有效凭证）`}>
                    <div className="text-xs text-gray-500 mb-2">仅在本地模拟鉴权和响应，不发出网络请求。测试结果记入本次调用审计。</div>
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
                              label: '不携带 X-API-Key（401）',
                              value: '__NONE__',
                            },
                            ...apiKeys.map((k) => {
                              const isBound = k.boundSubscriptionIds.includes(normSub.id);
                              const statusTag =
                                k.status !== 'Active'
                                  ? '已禁用 · 401'
                                  : isBound
                                    ? '已授权'
                                    : '未授权 · 403';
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
                          模拟请求
                        </Button>
                        {canQuickBind && (
                          <Button
                            size="small"
                            onClick={() => {
                              const keyId = selectedKeyObj!.id;
                              onQuickBindApiKey!(keyId, normSub.id);
                              // 本次重试使用新授权，避免读取父组件更新前的凭证。
                              handleRunTest(selectedTestKey, apiKeys.map((key) => key.id === keyId
                                ? { ...key, boundSubscriptionIds: [...key.boundSubscriptionIds, normSub.id] } : key));
                            }}
                          >
                            授权并重试
                          </Button>
                        )}
                      </div>
                    </div>
                  </FormSection>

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
                      label: `MQ 投递 (${mqLogs.length})`,
                      children: (
                        <div className="flex flex-col gap-3">
                          <div className="flex items-center justify-between flex-wrap gap-2">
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
                                模拟全量补推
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
                                    className="m-0 font-mono text-xs"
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
                                        模拟重投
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
            ...(
              hasDbViewEnabled && dbViewSql
                ? [
                    {
                      key: 'dbview',
                      label: (
                        <Space size={4}>
                          <DatabaseOutlined />
                          <span>DB View DDL 与 ETL</span>
                        </Space>
                      ),
                      children: (
                        <div className="flex flex-col gap-3">
                          <div className="flex items-center justify-between flex-wrap gap-2 bg-teal-50/60 border border-teal-100 rounded p-2.5">
                            <Space size={8} wrap className="text-xs">
                              <Tag color="cyan" className="m-0 font-mono">
                                {dbViewSql.fullViewName}
                              </Tag>
                              <Tag color="blue" className="m-0">
                                实时普通视图 (VIEW)
                              </Tag>
                              {normSub.dbViewConfig?.autoRebuildOnFlagSwitch && (
                                <Tag color="success" className="m-0">
                                  版本切标自动重建
                                </Tag>
                              )}
                              <Text type="secondary" className="text-xs">
                                授权角色：{(normSub.dbViewConfig?.grantedDbRoles || ['etl_dw_reader']).join(', ')}
                              </Text>
                              {dbViewRebuiltAt && (
                                <Text type="secondary" className="text-xs">
                                  上次模拟重建：{dbViewRebuiltAt}
                                </Text>
                              )}
                            </Space>
                            <Button
                              size="small"
                              type="primary"
                              icon={<ReloadOutlined />}
                              onClick={() => {
                                const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
                                setDbViewRebuiltAt(now);
                                message.success(
                                  `已模拟重建实时视图 ${dbViewSql.fullViewName}（当前可查询 ${previewResult.total} 条记录，耗时 12 ms）`
                                );
                              }}
                            >
                              模拟重建视图
                            </Button>
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs font-medium text-gray-600">
                                PostgreSQL 实时视图 DDL 与只读授权脚本
                              </span>
                              <Button
                                size="small"
                                type="link"
                                className="p-0 h-auto text-xs"
                                icon={<CopyOutlined />}
                                onClick={() =>
                                  handleCopyText(
                                    `${dbViewSql.ddlSql}\n\n${dbViewSql.grantSql}`,
                                    'DDL 与授权脚本'
                                  )
                                }
                              >
                                复制 DDL
                              </Button>
                            </div>
                            <pre className="bg-slate-900 text-slate-100 p-3 rounded text-xs font-mono overflow-auto max-h-60 m-0">
                              {`${dbViewSql.ddlSql}\n\n${dbViewSql.grantSql}`}
                            </pre>
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs font-medium text-gray-600">
                                ETL 只读查询示例（DataX / Kettle / dbt）
                              </span>
                              <Button
                                size="small"
                                type="link"
                                className="p-0 h-auto text-xs"
                                icon={<CopyOutlined />}
                                onClick={() =>
                                  handleCopyText(dbViewSql.sampleQuerySql, '查询 SQL')
                                }
                              >
                                复制 SQL
                              </Button>
                            </div>
                            <pre className="bg-slate-800 text-green-300 p-2.5 rounded text-xs font-mono overflow-x-auto m-0">
                              {dbViewSql.sampleQuerySql}
                            </pre>
                          </div>

                          <div>
                            <div className="text-xs font-medium text-gray-600 mb-1">
                              视图实时数据预览（前 10 条 / 共 {previewResult.total} 条）
                            </div>
                            <Table
                              size="small"
                              bordered
                              rowKey={(_, idx) => `dbv-${idx}`}
                              pagination={false}
                              scroll={{ x: 'max-content', y: 240 }}
                              dataSource={previewResult.records.slice(0, 10)}
                              columns={previewResult.columns.slice(0, 8).map((col) => ({
                                title: col.title,
                                dataIndex: col.key,
                                key: col.key,
                                ellipsis: true,
                                width: 140,
                                render: (val: any) =>
                                  val === null || val === undefined || val === '' ? (
                                    <span className="text-gray-300">-</span>
                                  ) : (
                                    <span className="text-xs font-mono">{String(val)}</span>
                                  ),
                              }))}
                            />
                          </div>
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
        className="mdm-form-modal"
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
