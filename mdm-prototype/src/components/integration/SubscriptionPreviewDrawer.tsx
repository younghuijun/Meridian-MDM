import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Descriptions,
  Drawer,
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
  CheckCircleOutlined,
  CloseCircleOutlined,
  CodeOutlined,
  CopyOutlined,
  EyeOutlined,
  KeyOutlined,
  LockOutlined,
  PlayCircleOutlined,
  TableOutlined,
} from '@ant-design/icons';
import type {
  SubscriptionApiKey,
  SubscriptionView,
} from '../../types';
import {
  executeSubscriptionQuery,
  maskApiKeyDisplay,
  normalizeSubscription,
  simulateWebApiRequest,
  SUBSCRIPTION_OBJECT_META,
  type SimulatedApiResponse,
  type SubscriptionQueryContext,
} from '../../utils/subscriptionEngine';

const { Text } = Typography;

interface SubscriptionPreviewDrawerProps {
  open: boolean;
  subscription: SubscriptionView | null;
  defaultTab?: 'preview' | 'sandbox';
  apiKeys: SubscriptionApiKey[];
  queryContext: SubscriptionQueryContext;
  onClose: () => void;
  onQuickBindApiKey?: (apiKeyId: string, subscriptionId: string) => void;
}

export const SubscriptionPreviewDrawer: React.FC<SubscriptionPreviewDrawerProps> = ({
  open,
  subscription,
  defaultTab = 'preview',
  apiKeys,
  queryContext,
  onClose,
  onQuickBindApiKey,
}) => {
  const [activeTab, setActiveTab] = useState<'preview' | 'sandbox'>(defaultTab);
  const [viewMode, setViewMode] = useState<'table' | 'json'>('table');
  const [selectedTestKey, setSelectedTestKey] = useState<string>('__NONE__');
  const [apiResponse, setApiResponse] = useState<SimulatedApiResponse | null>(null);

  const normSub = useMemo(
    () => (subscription ? normalizeSubscription(subscription) : null),
    [subscription]
  );

  const boundActiveKeys = useMemo(
    () =>
      normSub
        ? apiKeys.filter(
            (k) => k.boundSubscriptionIds.includes(normSub.id) && k.status === 'Active'
          )
        : [],
    [apiKeys, normSub]
  );

  useEffect(() => {
    if (!open || !normSub) return;
    setActiveTab(defaultTab);
    setViewMode('table');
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

  const previewResult = useMemo(() => {
    if (!normSub) return null;
    return executeSubscriptionQuery(normSub, queryContext);
  }, [normSub, queryContext]);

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
  };

  const handleCopyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt);
    message.success(`${label}已复制到剪贴板`);
  };

  const tableColumns = previewResult.columns.map((col) => ({
    title: (
      <Space size={4}>
        <span>{col.title}</span>
        {col.isMasked && (
          <Tag color="magenta" className="m-0 text-[10px] leading-tight px-1">
            脱敏
          </Tag>
        )}
      </Space>
    ),
    dataIndex: col.key,
    key: col.key,
    ellipsis: true,
    width:
      col.key === 'ChangeSummary' || col.key === 'Description'
        ? 240
        : col.key === 'ValidFrom' || col.key === 'ValidTo' || col.key === 'ChangedAt'
        ? 165
        : 145,
    render: (val: any) => {
      if (col.key === 'IsCurrent') {
        return val ? (
          <Tag color="success" className="m-0">
            true (当前生效)
          </Tag>
        ) : (
          <Tag className="m-0">false (历史归档)</Tag>
        );
      }
      if (col.key === 'ValidTo') {
        return val === null || val === undefined ? (
          <Tag color="processing" className="m-0 font-mono">
            NULL (长期有效)
          </Tag>
        ) : (
          <span className="font-mono text-xs">{String(val)}</span>
        );
      }
      if (col.key === 'ValidFrom' || col.key === 'ChangedAt') {
        return <span className="font-mono text-xs">{String(val)}</span>;
      }
      if (col.key === 'ScdVersion') {
        return <Tag color="volcano" className="m-0 font-mono">v{val}</Tag>;
      }
      if (col.key === 'ChangeAction') {
        const color =
          val === 'CREATE' ? 'green' : val === 'SOFT_DELETE' ? 'red' : 'blue';
        return <Tag color={color} className="m-0 font-mono">{val}</Tag>;
      }
      if (col.isMasked) {
        return <span className="font-mono text-pink-600">{String(val)}</span>;
      }
      if (val === null || val === undefined || val === '') {
        return <span className="text-gray-300">-</span>;
      }
      return <span className="text-xs">{String(val)}</span>;
    },
  }));

  const selectedKeyObj = apiKeys.find((k) => k.apiKey === selectedTestKey);
  const canQuickBind =
    selectedKeyObj &&
    !selectedKeyObj.boundSubscriptionIds.includes(normSub.id) &&
    onQuickBindApiKey;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={900}
      destroyOnClose
      title={
        <Space size={8}>
          <EyeOutlined className="text-blue-600" />
          <span>订阅数据预览与 Web API 调试：{normSub.name}</span>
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
          onChange={(k) => setActiveTab(k as 'preview' | 'sandbox')}
          items={[
            {
              key: 'preview',
              label: (
                <Space size={4}>
                  <TableOutlined />
                  <span>数据输出预览 ({previewResult.total} 条)</span>
                </Space>
              ),
              children: (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <Text type="secondary" className="text-xs">
                      {previewResult.formatMeta.summary}
                    </Text>
                    <Segmented
                      size="small"
                      value={viewMode}
                      onChange={(v) => setViewMode(v as 'table' | 'json')}
                      options={[
                        { label: '表格视图', value: 'table', icon: <TableOutlined /> },
                        { label: 'JSON 载荷', value: 'json', icon: <CodeOutlined /> },
                      ]}
                    />
                  </div>

                  {viewMode === 'table' ? (
                    <Table
                      size="small"
                      bordered
                      rowKey={(_, idx) => `row-${idx}`}
                      columns={tableColumns}
                      dataSource={previewResult.records}
                      scroll={{ x: 'max-content', y: 440 }}
                      pagination={{
                        pageSize: 12,
                        size: 'small',
                        showSizeChanger: false,
                        showTotal: (t) => `共 ${t} 条输出记录`,
                      }}
                    />
                  ) : (
                    <pre className="bg-slate-900 text-slate-100 p-3 rounded text-xs overflow-auto max-h-[480px] m-0">
                      {JSON.stringify(previewResult.records.slice(0, 30), null, 2)}
                    </pre>
                  )}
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
                    message="Web API 访问控制规则：外部调用方必须在请求头携带 X-API-Key，且该 API Key 处于启用状态并与当前订阅绑定授权，否则网关将拦截返回 401 / 403。"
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
          ]}
        />
      </div>
    </Drawer>
  );
};
