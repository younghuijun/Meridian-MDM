import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Drawer,
  Form,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Transfer,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  PlusOutlined,
  SendOutlined,
} from '@ant-design/icons';
import type {
  MdmVersion,
  MdsCollectionDef,
  ModelKey,
  ModelMeta,
  MqConnector,
  SubFilterCondition,
  SubFilterOperator,
  SubscriptionApiKey,
  SubscriptionFormat,
  SubscriptionObjectType,
  SubscriptionView,
  VersionFlag,
} from '../../types';

const { Text } = Typography;

interface SubscriptionDesignerDrawerProps {
  open: boolean;
  editingSub: SubscriptionView | null;
  models: Record<string, ModelMeta>;
  defaultModelKey: ModelKey;
  versions: MdmVersion[];
  flags: VersionFlag[];
  collections: MdsCollectionDef[];
  apiKeys: SubscriptionApiKey[];
  mqConnectors: MqConnector[];
  onClose: () => void;
  onSave: (
    sub: Partial<SubscriptionView> & { boundApiKeyIds?: string[] },
    editingId?: string
  ) => Promise<void>;
}

const FORMAT_OPTIONS_BY_TYPE: Record<
  SubscriptionObjectType,
  { value: SubscriptionFormat; label: string; desc: string }[]
> = {
  ENTITY: [
    { value: 'LEAF_CURRENT', label: '叶成员 (当前快照)', desc: '输出最新有效主数据全量/增量快照' },
    { value: 'LEAF_HISTORY', label: '叶成员历史记录', desc: '基于事务日志输出每次变更流水' },
    { value: 'LEAF_SCD2', label: '叶成员 SCD 类型 2', desc: '含 ValidFrom / ValidTo / IsCurrent 拉链切片' },
  ],
  HIERARCHY: [
    { value: 'DERIVED_LEVELS', label: '派生级别 (宽表)', desc: '按层级横向展开 L1..Ln 编码与名称' },
    { value: 'DERIVED_PARENT_CHILD', label: '派生的父子 (邻接表)', desc: '输出 ParentCode / ChildCode 纵向树关系' },
  ],
  COLLECTION: [
    { value: 'COLLECTION_ATTRS', label: '集合属性', desc: '输出集合自身元数据与负责人信息' },
    { value: 'COLLECTION_MEMBERS', label: '集合成员明细', desc: '展开集合内成员代码、类型与权重' },
  ],
};

const FILTER_OP_OPTIONS: { label: string; value: SubFilterOperator }[] = [
  { label: '等于 (=)', value: 'eq' },
  { label: '不等于 (!=)', value: 'neq' },
  { label: '包含', value: 'contains' },
  { label: '不包含', value: 'notContains' },
  { label: '开头为', value: 'startsWith' },
  { label: '大于 (>)', value: 'gt' },
  { label: '大于等于 (>=)', value: 'gte' },
  { label: '小于 (<)', value: 'lt' },
  { label: '小于等于 (<=)', value: 'lte' },
  { label: '为空', value: 'isEmpty' },
  { label: '非空', value: 'isNotEmpty' },
];

export const SubscriptionDesignerDrawer: React.FC<SubscriptionDesignerDrawerProps> = ({
  open,
  editingSub,
  models,
  defaultModelKey,
  versions,
  flags,
  collections,
  apiKeys,
  mqConnectors,
  onClose,
  onSave,
}) => {
  const [form] = Form.useForm();
  const [activeTab, setActiveTab] = useState<string>('definition');
  const [submitting, setSubmitting] = useState(false);
  const [filterConditions, setFilterConditions] = useState<SubFilterCondition[]>([]);
  const [boundApiKeyIds, setBoundApiKeyIds] = useState<string[]>([]);

  const watchModelKey: string = Form.useWatch('modelKey', form) || defaultModelKey;
  const watchBindMode: 'FLAG' | 'VERSION' = Form.useWatch('versionBindMode', form) || 'FLAG';
  const watchObjectType: SubscriptionObjectType = Form.useWatch('objectType', form) || 'ENTITY';
  const watchEntityKey: string | undefined = Form.useWatch('entityKey', form);
  const watchProtocols: ('WEB_API' | 'MQ' | 'DB_VIEW')[] = Form.useWatch('protocols', form) || ['WEB_API'];

  const currentModel = models[watchModelKey] || Object.values(models)[0];
  const modelEntities = currentModel?.entities || [];
  const modelHierarchies = currentModel?.derivedHierarchies || [];
  const modelVersions = useMemo(
    () => versions.filter((v) => v.modelKey === watchModelKey),
    [versions, watchModelKey]
  );
  const modelFlags = useMemo(
    () => flags.filter((f) => f.modelKey === watchModelKey),
    [flags, watchModelKey]
  );
  const modelCollections = useMemo(
    () => collections.filter((c) => c.modelKey === watchModelKey),
    [collections, watchModelKey]
  );

  const currentEntity = useMemo(
    () => modelEntities.find((e) => e.entityKey === watchEntityKey) || modelEntities[0],
    [modelEntities, watchEntityKey]
  );

  const entityFieldOptions = useMemo(() => {
    if (!currentEntity) return [];
    return currentEntity.attributes.map((a) => ({
      label: `${a.label || a.name} (${a.name})`,
      value: a.name,
    }));
  }, [currentEntity]);

  const kafkaConnectors = useMemo(
    () => mqConnectors.filter((c) => c.brokerType === 'KAFKA'),
    [mqConnectors]
  );

  useEffect(() => {
    if (!open) return;
    setActiveTab('definition');
    if (editingSub) {
      form.setFieldsValue({
        name: editingSub.name,
        viewCode: editingSub.viewCode,
        description: editingSub.description || '',
        modelKey: editingSub.modelKey,
        versionBindMode: editingSub.versionBindMode || 'FLAG',
        versionFlag: editingSub.versionFlag || 'Current',
        versionId: editingSub.versionId,
        objectType: editingSub.objectType || 'ENTITY',
        entityKey: editingSub.entityKey,
        hierarchyId: editingSub.hierarchyId,
        collectionCode: editingSub.collectionCode || 'ALL',
        format: editingSub.format || 'LEAF_CURRENT',
        fields: editingSub.fields || [],
        maskedFields: editingSub.maskedFields || [],
        filterLogic: editingSub.filterLogic || 'AND',
        protocols: editingSub.protocols?.length ? editingSub.protocols : ['WEB_API'],
        mqConnectorId: editingSub.mqConfig?.connectorId || kafkaConnectors[0]?.id,
        mqTopic: editingSub.mqConfig?.topic || `mdm.${editingSub.modelKey.toLowerCase()}.events`,
        mqTriggers: editingSub.mqConfig?.triggers || ['REALTIME_CHANGE', 'MANUAL_REPLAY'],
        mqKeyStrategy: editingSub.mqConfig?.keyStrategy || 'ENTITY_CODE',
        mqMaxRetries: editingSub.mqConfig?.maxRetries ?? 3,
        dbSchemaName: editingSub.dbViewConfig?.schemaName || 'mdm_sub',
        dbViewName: editingSub.dbViewConfig?.viewName || editingSub.viewCode,
        dbAutoRebuild: editingSub.dbViewConfig?.autoRebuildOnFlagSwitch ?? true,
        dbGrantedRoles: (editingSub.dbViewConfig?.grantedDbRoles || ['etl_dw_reader']).join(', '),
      });
      setFilterConditions(editingSub.filterConditions || []);
      const bound = apiKeys
        .filter((k) => (k.boundSubscriptionIds || []).includes(editingSub.id) || (k.allowedViews || []).includes(editingSub.viewCode))
        .map((k) => k.id);
      setBoundApiKeyIds(bound);
    } else {
      const defModel = models[defaultModelKey] || Object.values(models)[0];
      const defEntity = defModel?.entities?.[0];
      const defFields = defEntity ? defEntity.attributes.slice(0, 6).map((a) => a.name) : ['Code', 'Name'];
      form.resetFields();
      form.setFieldsValue({
        modelKey: defModel?.modelKey || defaultModelKey,
        versionBindMode: 'FLAG',
        versionFlag: 'Current',
        objectType: 'ENTITY',
        entityKey: defEntity?.entityKey,
        collectionCode: 'ALL',
        format: 'LEAF_CURRENT',
        fields: defFields,
        maskedFields: [],
        filterLogic: 'AND',
        protocols: ['WEB_API'],
        mqConnectorId: kafkaConnectors[0]?.id,
        mqTopic: `mdm.${(defModel?.modelKey || 'product').toLowerCase()}.events`,
        mqTriggers: ['REALTIME_CHANGE', 'MANUAL_REPLAY'],
        mqKeyStrategy: 'ENTITY_CODE',
        mqMaxRetries: 3,
        dbSchemaName: 'mdm_sub',
        dbViewName: '',
        dbAutoRebuild: true,
        dbGrantedRoles: 'etl_dw_reader',
      });
      setFilterConditions([]);
      setBoundApiKeyIds([]);
    }
  }, [open, editingSub, defaultModelKey, models, apiKeys, kafkaConnectors, form]);

  const handleObjectTypeChange = (nextType: SubscriptionObjectType) => {
    const formats = FORMAT_OPTIONS_BY_TYPE[nextType];
    const patch: Record<string, any> = { format: formats[0].value };
    if (nextType === 'HIERARCHY' && modelHierarchies.length > 0) {
      patch.hierarchyId = modelHierarchies[0].id;
    } else if (nextType === 'COLLECTION') {
      patch.collectionCode = 'ALL';
    } else if (nextType === 'ENTITY' && modelEntities.length > 0) {
      patch.entityKey = modelEntities[0].entityKey;
    }
    form.setFieldsValue(patch);
  };

  const handleModelChange = (nextModelKey: string) => {
    const m = models[nextModelKey];
    const firstEnt = m?.entities?.[0];
    form.setFieldsValue({
      entityKey: firstEnt?.entityKey,
      hierarchyId: m?.derivedHierarchies?.[0]?.id,
      fields: firstEnt ? firstEnt.attributes.slice(0, 6).map((a) => a.name) : ['Code', 'Name'],
      maskedFields: [],
      mqTopic: `mdm.${nextModelKey.toLowerCase()}.events`,
    });
    setFilterConditions([]);
  };

  const handleSave = async () => {
    const vals = await form.validateFields();
    const protocols: ('WEB_API' | 'MQ' | 'DB_VIEW')[] = vals.protocols?.length ? vals.protocols : ['WEB_API'];
    if (protocols.includes('MQ') && !vals.mqConnectorId) {
      message.warning('启用 MQ 协议时请先选择 Kafka 连接器');
      setActiveTab('distribution');
      return;
    }
    setSubmitting(true);
    try {
      const roles = String(vals.dbGrantedRoles || 'etl_dw_reader')
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const payload: Partial<SubscriptionView> & { boundApiKeyIds?: string[] } = {
        id: editingSub?.id,
        name: vals.name.trim(),
        viewCode: vals.viewCode.trim(),
        description: vals.description?.trim() || '',
        modelKey: vals.modelKey,
        versionBindMode: vals.versionBindMode,
        versionFlag: vals.versionBindMode === 'FLAG' ? vals.versionFlag : undefined,
        versionId: vals.versionBindMode === 'VERSION' ? vals.versionId : undefined,
        objectType: vals.objectType,
        entityKey: vals.objectType === 'ENTITY' || vals.objectType === 'COLLECTION' ? vals.entityKey : undefined,
        hierarchyId: vals.objectType === 'HIERARCHY' ? vals.hierarchyId : undefined,
        collectionCode: vals.objectType === 'COLLECTION' ? vals.collectionCode : undefined,
        format: vals.format,
        fields: vals.fields || [],
        maskedFields: vals.maskedFields || [],
        filterLogic: vals.filterLogic || 'AND',
        filterConditions,
        protocols,
        mqConfig: protocols.includes('MQ')
          ? {
              enabled: true,
              connectorId: vals.mqConnectorId,
              topic: vals.mqTopic?.trim() || `mdm.${vals.modelKey.toLowerCase()}.events`,
              triggers: vals.mqTriggers || ['REALTIME_CHANGE'],
              keyStrategy: vals.mqKeyStrategy || 'ENTITY_CODE',
              maxRetries: Number(vals.mqMaxRetries ?? 3),
            }
          : undefined,
        dbViewConfig: protocols.includes('DB_VIEW')
          ? {
              enabled: true,
              schemaName: (vals.dbSchemaName || 'mdm_sub').trim(),
              viewName: (vals.dbViewName || vals.viewCode).trim(),
              autoRebuildOnFlagSwitch: Boolean(vals.dbAutoRebuild),
              grantedDbRoles: roles.length ? roles : ['etl_dw_reader'],
            }
          : undefined,
        status: editingSub?.status || 'Active',
        boundApiKeyIds: protocols.includes('WEB_API') ? boundApiKeyIds : [],
      };
      await onSave(payload, editingSub?.id);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const formatOptions = FORMAT_OPTIONS_BY_TYPE[watchObjectType] || FORMAT_OPTIONS_BY_TYPE.ENTITY;

  return (
    <Drawer
      open={open}
      title={editingSub ? `编辑主数据订阅服务 · ${editingSub.name}` : '创建主数据订阅服务'}
      width={820}
      onClose={onClose}
      destroyOnClose
      extra={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" loading={submitting} onClick={handleSave}>
            {editingSub ? '保存修改' : '创建订阅服务'}
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical">
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'definition',
              label: '1. 订阅服务定义（五步级联）',
              children: (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <Form.Item
                      name="name"
                      label="订阅服务名称"
                      rules={[{ required: true, message: '请输入订阅服务名称' }]}
                    >
                      <Input placeholder="例如：ERP 物料主数据标准视图" />
                    </Form.Item>
                    <Form.Item
                      name="viewCode"
                      label="订阅编码 (ViewCode / API 路径标识)"
                      rules={[
                        { required: true, message: '请输入唯一订阅编码' },
                        { pattern: /^[a-zA-Z][a-zA-Z0-9_]*$/, message: '仅支持字母、数字与下划线，且以字母开头' },
                      ]}
                    >
                      <Input placeholder="例如：vw_erp_product_std" disabled={Boolean(editingSub)} />
                    </Form.Item>
                  </div>

                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <Form.Item name="modelKey" label="第一步：主数据模型" rules={[{ required: true }]}>
                        <Select
                          onChange={handleModelChange}
                          options={Object.values(models).map((m) => ({
                            label: `${m.cnName} (${m.modelKey})`,
                            value: m.modelKey,
                          }))}
                        />
                      </Form.Item>
                      <Form.Item label="第二步：版本基准" required>
                        <Space.Compact className="w-full">
                          <Form.Item name="versionBindMode" noStyle>
                            <Select
                              style={{ width: 120 }}
                              options={[
                                { label: '版本标记', value: 'FLAG' },
                                { label: '固定版本', value: 'VERSION' },
                              ]}
                            />
                          </Form.Item>
                          {watchBindMode === 'FLAG' ? (
                            <Form.Item name="versionFlag" noStyle>
                              <Select
                                className="flex-1"
                                options={
                                  modelFlags.length
                                    ? modelFlags.map((f) => ({ label: f.flagName, value: f.flagName }))
                                    : [{ label: 'Current', value: 'Current' }]
                                }
                              />
                            </Form.Item>
                          ) : (
                            <Form.Item name="versionId" noStyle>
                              <Select
                                className="flex-1"
                                options={modelVersions.map((v) => ({
                                  label: `${v.name} (${v.status})`,
                                  value: v.id,
                                }))}
                              />
                            </Form.Item>
                          )}
                        </Space.Compact>
                      </Form.Item>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <Form.Item name="objectType" label="第三步：数据对象" rules={[{ required: true }]}>
                        <Radio.Group
                          optionType="button"
                          buttonStyle="solid"
                          className="w-full"
                          onChange={(e) => handleObjectTypeChange(e.target.value)}
                        >
                          <Radio.Button value="ENTITY">实体成员</Radio.Button>
                          <Radio.Button value="HIERARCHY">派生层级</Radio.Button>
                          <Radio.Button value="COLLECTION">集合视图</Radio.Button>
                        </Radio.Group>
                      </Form.Item>

                      {watchObjectType === 'ENTITY' && (
                        <Form.Item name="entityKey" label="第四步：选择实体数据源" rules={[{ required: true }]}>
                          <Select
                            options={modelEntities.map((e) => ({
                              label: `${e.cnName} (${e.entityKey})`,
                              value: e.entityKey,
                            }))}
                          />
                        </Form.Item>
                      )}
                      {watchObjectType === 'HIERARCHY' && (
                        <Form.Item name="hierarchyId" label="第四步：选择派生层级" rules={[{ required: true }]}>
                          <Select
                            options={modelHierarchies.map((h) => ({
                              label: `${h.name} (${h.code})`,
                              value: h.id,
                            }))}
                          />
                        </Form.Item>
                      )}
                      {watchObjectType === 'COLLECTION' && (
                        <Form.Item name="collectionCode" label="第四步：选择集合范围">
                          <Select
                            options={[
                              { label: '全部集合 (ALL)', value: 'ALL' },
                              ...modelCollections.map((c) => ({
                                label: `${c.name} (${c.code})`,
                                value: c.code,
                              })),
                            ]}
                          />
                        </Form.Item>
                      )}
                    </div>

                    <Form.Item name="format" label="第五步：选择数据源格式 (MDS 规范)" rules={[{ required: true }]}>
                      <Radio.Group className="w-full">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                          {formatOptions.map((opt) => (
                            <Radio.Button
                              key={opt.value}
                              value={opt.value}
                              className="!h-auto !py-2 !px-3 !rounded-md"
                            >
                              <div className="font-medium text-xs leading-tight">{opt.label}</div>
                              <div className="text-[11px] opacity-75 mt-0.5 leading-snug whitespace-normal">
                                {opt.desc}
                              </div>
                            </Radio.Button>
                          ))}
                        </div>
                      </Radio.Group>
                    </Form.Item>
                  </div>

                  {watchObjectType === 'ENTITY' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Form.Item name="fields" label="输出字段裁剪（留空默认全量）">
                          <Select mode="multiple" allowClear options={entityFieldOptions} placeholder="选择需要输出的字段" />
                        </Form.Item>
                        <Form.Item name="maskedFields" label="订阅级强制脱敏字段">
                          <Select mode="multiple" allowClear options={entityFieldOptions} placeholder="选择面向下游隐藏明文的字段" />
                        </Form.Item>
                      </div>

                      <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <Space>
                            <Text strong className="text-xs">结构化行过滤条件</Text>
                            <Form.Item name="filterLogic" noStyle>
                              <Radio.Group size="small" optionType="button">
                                <Radio.Button value="AND">全部满足 (AND)</Radio.Button>
                                <Radio.Button value="OR">任一满足 (OR)</Radio.Button>
                              </Radio.Group>
                            </Form.Item>
                          </Space>
                          <Button
                            size="small"
                            icon={<PlusOutlined />}
                            onClick={() =>
                              setFilterConditions((prev) => [
                                ...prev,
                                {
                                  id: `fc-${Date.now()}`,
                                  field: entityFieldOptions[0]?.value || 'Code',
                                  operator: 'eq',
                                  value: '',
                                },
                              ])
                            }
                          >
                            添加条件
                          </Button>
                        </div>
                        {filterConditions.map((cond, idx) => (
                          <div key={cond.id} className="flex items-center gap-2">
                            <Select
                              size="small"
                              style={{ width: 180 }}
                              value={cond.field}
                              options={entityFieldOptions}
                              onChange={(v) =>
                                setFilterConditions((prev) =>
                                  prev.map((c, i) => (i === idx ? { ...c, field: v } : c))
                                )
                              }
                            />
                            <Select
                              size="small"
                              style={{ width: 130 }}
                              value={cond.operator}
                              options={FILTER_OP_OPTIONS}
                              onChange={(v) =>
                                setFilterConditions((prev) =>
                                  prev.map((c, i) => (i === idx ? { ...c, operator: v } : c))
                                )
                              }
                            />
                            {cond.operator !== 'isEmpty' && cond.operator !== 'isNotEmpty' && (
                              <Input
                                size="small"
                                className="flex-1"
                                placeholder="匹配值"
                                value={cond.value}
                                onChange={(e) =>
                                  setFilterConditions((prev) =>
                                    prev.map((c, i) => (i === idx ? { ...c, value: e.target.value } : c))
                                  )
                                }
                              />
                            )}
                            <Button
                              size="small"
                              type="text"
                              danger
                              icon={<DeleteOutlined />}
                              onClick={() => setFilterConditions((prev) => prev.filter((_, i) => i !== idx))}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <Form.Item name="description" label="服务说明">
                    <Input.TextArea rows={2} placeholder="描述该主数据订阅服务的业务用途与消费方" />
                  </Form.Item>
                </div>
              ),
            },
            {
              key: 'distribution',
              label: '2. 服务分发与授权（Web API / Kafka MQ / DB View）',
              children: (
                <div className="space-y-4">
                  <Form.Item name="protocols" label="启用分发协议（支持多协议并行发布）">
                    <Checkbox.Group>
                      <Space size={16}>
                        <Checkbox value="WEB_API">
                          <ApiOutlined className="text-blue-600 mr-1" />
                          Web API (Pull)
                        </Checkbox>
                        <Checkbox value="MQ">
                          <SendOutlined className="text-purple-600 mr-1" />
                          Apache Kafka MQ (Push)
                        </Checkbox>
                        <Checkbox value="DB_VIEW">
                          <DatabaseOutlined className="text-emerald-600 mr-1" />
                          DB View 实时普通视图 (ETL)
                        </Checkbox>
                      </Space>
                    </Checkbox.Group>
                  </Form.Item>

                  {watchProtocols.includes('WEB_API') && (
                    <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/30 space-y-2">
                      <div className="flex items-center justify-between">
                        <Text strong className="text-xs text-blue-800">
                          <ApiOutlined className="mr-1" />
                          Web API 消费鉴权 · 绑定授权 API Key
                        </Text>
                        <Tag color="blue" className="!m-0">GET /api/v1/open/subscriptions/{'{viewCode}'}</Tag>
                      </div>
                      <Transfer
                        dataSource={apiKeys.map((k) => ({
                          key: k.id,
                          title: `${k.consumerName} (${k.keyPrefix}***)`,
                          description: k.consumerSystem || '',
                        }))}
                        titles={['可选 API Key', '已授权 API Key']}
                        targetKeys={boundApiKeyIds}
                        onChange={(nextKeys) => setBoundApiKeyIds(nextKeys.map(String))}
                        render={(item) => item.title}
                        listStyle={{ width: '46%', height: 200 }}
                        showSearch
                      />
                    </div>
                  )}

                  {watchProtocols.includes('MQ') && (
                    <div className="p-3 rounded-lg border border-purple-200 bg-purple-50/30 space-y-3">
                      <Text strong className="text-xs text-purple-800 block">
                        <SendOutlined className="mr-1" />
                        Apache Kafka 主动推送配置（CloudEvents 1.0 + Outbox）
                      </Text>
                      {kafkaConnectors.length === 0 && (
                        <Alert type="warning" showIcon message="尚未配置 Kafka 连接器，请先在「MQ 连接器管理」中创建。" />
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Form.Item name="mqConnectorId" label="Kafka 连接器">
                          <Select
                            options={kafkaConnectors.map((c) => ({
                              label: `${c.name} (${c.endpoints})`,
                              value: c.id,
                            }))}
                          />
                        </Form.Item>
                        <Form.Item name="mqTopic" label="目标 Topic">
                          <Input placeholder="mdm.product.events" />
                        </Form.Item>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <Form.Item name="mqTriggers" label="触发时机">
                          <Select
                            mode="multiple"
                            options={[
                              { label: '实时变更推送', value: 'REALTIME_CHANGE' },
                              { label: '版本封版推送', value: 'VERSION_COMMIT' },
                              { label: '手工全量补推', value: 'MANUAL_REPLAY' },
                            ]}
                          />
                        </Form.Item>
                        <Form.Item name="mqKeyStrategy" label="分区 Key 策略">
                          <Select
                            options={[
                              { label: '按成员编码 (保序)', value: 'ENTITY_CODE' },
                              { label: '按订阅编码', value: 'SUBSCRIPTION_CODE' },
                              { label: '随机轮询', value: 'NONE' },
                            ]}
                          />
                        </Form.Item>
                        <Form.Item name="mqMaxRetries" label="最大重试次数">
                          <InputNumber min={0} max={10} className="w-full" />
                        </Form.Item>
                      </div>
                    </div>
                  )}

                  {watchProtocols.includes('DB_VIEW') && (
                    <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50/30 space-y-3">
                      <Text strong className="text-xs text-emerald-800 block">
                        <DatabaseOutlined className="mr-1" />
                        DB View 实时普通视图配置（PostgreSQL CREATE OR REPLACE VIEW）
                      </Text>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Form.Item name="dbSchemaName" label="只读 Schema">
                          <Input placeholder="mdm_sub" />
                        </Form.Item>
                        <Form.Item name="dbViewName" label="数据库视图名（留空同 viewCode）">
                          <Input placeholder="vw_erp_product_std" />
                        </Form.Item>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Form.Item name="dbGrantedRoles" label="授权只读数据库角色（逗号分隔）">
                          <Input placeholder="etl_dw_reader, bi_readonly" />
                        </Form.Item>
                        <Form.Item
                          name="dbAutoRebuild"
                          label="版本标记切换时自动重建视图"
                          valuePropName="checked"
                        >
                          <Switch checkedChildren="自动重建" unCheckedChildren="手动" />
                        </Form.Item>
                      </div>
                    </div>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Form>
    </Drawer>
  );
};
