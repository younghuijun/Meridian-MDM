import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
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
  Tooltip,
  Transfer,
  Typography,
  message,
} from 'antd';
import {
  ApartmentOutlined,
  ApiOutlined,
  AppstoreOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  CloudServerOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  FilterOutlined,
  KeyOutlined,
  LockOutlined,
  PlusOutlined,
  SendOutlined,
  SettingOutlined,
  TableOutlined,
} from '@ant-design/icons';
import { SECURITY_LEVEL_META } from '../../utils/securityMask';
import type {
  MdmVersion,
  MdsCollectionDef,
  ModelKey,
  ModelMeta,
  MqConnector,
  MqKeyStrategy,
  MqTriggerType,
  SubFilterCondition,
  SubFilterOperator,
  SubscriptionApiKey,
  SubscriptionFormat,
  SubscriptionObjectType,
  SubscriptionView,
  VersionFlag,
} from '../../types';
import {
  buildFilterSummary,
  FORMATS_BY_OBJECT,
  MQ_BROKER_META,
  MQ_TRIGGER_META,
  normalizeSubscription,
  SUB_FILTER_OP_LABELS,
  SUBSCRIPTION_FORMAT_META,
  SUBSCRIPTION_OBJECT_META,
} from '../../utils/subscriptionEngine';

const { Text } = Typography;

interface SubscriptionDesignerDrawerProps {
  open: boolean;
  editingSub: SubscriptionView | null;
  defaultModelKey: ModelKey;
  models: Record<string, ModelMeta>;
  versions: MdmVersion[];
  flags: VersionFlag[];
  collections: MdsCollectionDef[];
  existingSubscriptions: SubscriptionView[];
  apiKeys: SubscriptionApiKey[];
  mqConnectors: MqConnector[];
  onClose: () => void;
  onSave: (payload: { subscription: SubscriptionView; boundApiKeyIds: string[] }) => void;
}

function suggestViewCode(
  modelKey: string,
  objectType: SubscriptionObjectType,
  sourceKey: string,
  format: SubscriptionFormat
): string {
  const m = (modelKey || 'model').toLowerCase().replace(/[^a-z0-9]/g, '');
  const s = (sourceKey || 'data').toLowerCase().replace(/[^a-z0-9_]/g, '');
  const suffixMap: Record<SubscriptionFormat, string> = {
    LEAF_CURRENT: 'current',
    LEAF_HISTORY: 'history',
    LEAF_SCD2: 'scd2',
    DERIVED_LEVELS: 'levels',
    DERIVED_PARENT_CHILD: 'parent_child',
    COLLECTION_ATTRS: 'col_attrs',
    COLLECTION_MEMBERS: 'col_members',
  };
  const prefix = objectType === 'HIERARCHY' ? 'sub_dh' : objectType === 'COLLECTION' ? 'sub_col' : 'sub';
  return `${prefix}_${m}_${s}_${suffixMap[format]}`;
}

export const SubscriptionDesignerDrawer: React.FC<SubscriptionDesignerDrawerProps> = ({
  open,
  editingSub,
  defaultModelKey,
  models,
  versions,
  flags,
  collections,
  existingSubscriptions,
  apiKeys,
  mqConnectors,
  onClose,
  onSave,
}) => {
  const isEdit = Boolean(editingSub);
  const [activeTab, setActiveTab] = useState<'definition' | 'distribution'>('definition');

  // 基础信息
  const [name, setName] = useState('');
  const [viewCode, setViewCode] = useState('');
  const [codeCustomized, setCodeCustomized] = useState(false);
  const [description, setDescription] = useState('');
  const [enabled, setEnabled] = useState(true);

  // 五步级联状态
  const [selModelKey, setSelModelKey] = useState<ModelKey>(defaultModelKey);
  const [versionBindMode, setVersionBindMode] = useState<'FLAG' | 'VERSION'>('FLAG');
  const [selVersionFlag, setSelVersionFlag] = useState<string>('Current');
  const [selVersionId, setSelVersionId] = useState<string>('');
  const [objectType, setObjectType] = useState<SubscriptionObjectType>('ENTITY');
  const [selEntityKey, setSelEntityKey] = useState<string>('');
  const [selHierarchyId, setSelHierarchyId] = useState<string>('');
  const [selCollectionCode, setSelCollectionCode] = useState<string>('ALL');
  const [selFormat, setSelFormat] = useState<SubscriptionFormat>('LEAF_CURRENT');

  // 字段、脱敏与过滤
  const [selectedFields, setSelectedFields] = useState<string[]>(['Code', 'Name']);
  const [fieldSearch, setFieldSearch] = useState('');
  const [maskedFields, setMaskedFields] = useState<string[]>([]);
  const [filterLogic, setFilterLogic] = useState<'AND' | 'OR'>('AND');
  const [filterConditions, setFilterConditions] = useState<SubFilterCondition[]>([]);

  // 授权绑定的 API Keys
  const [boundKeyIds, setBoundKeyIds] = useState<string[]>([]);
  // MQ 分发配置
  const [mqEnabled, setMqEnabled] = useState(false);
  const [mqConnectorId, setMqConnectorId] = useState<string>('');
  const [mqTopic, setMqTopic] = useState<string>('');
  const [mqRoutingKeyOrTag, setMqRoutingKeyOrTag] = useState<string>('');
  const [mqTriggers, setMqTriggers] = useState<MqTriggerType[]>([
    'REALTIME_CHANGE',
    'MANUAL_REPLAY',
  ]);
  const [mqKeyStrategy, setMqKeyStrategy] = useState<MqKeyStrategy>('ENTITY_CODE');
  const [mqMaxRetries, setMqMaxRetries] = useState<number>(3);

  const currentModel = models[selModelKey] || Object.values(models)[0];
  const modelVersions = useMemo(
    () => versions.filter((v) => v.modelKey === selModelKey),
    [versions, selModelKey]
  );
  const modelFlags = useMemo(
    () => flags.filter((f) => f.modelKey === selModelKey),
    [flags, selModelKey]
  );
  const modelHierarchies = useMemo(
    () => currentModel?.derivedHierarchies || [],
    [currentModel]
  );
  const modelCollections = useMemo(
    () => collections.filter((c) => c.modelKey === selModelKey),
    [collections, selModelKey]
  );
  const entityCollections = useMemo(
    () => modelCollections.filter((c) => c.entityKey === selEntityKey),
    [modelCollections, selEntityKey]
  );
  const currentEntity = useMemo(
    () => currentModel?.entities.find((e) => e.key === selEntityKey) || currentModel?.entities[0],
    [currentModel, selEntityKey]
  );
  const currentHierarchy = useMemo(
    () => modelHierarchies.find((h) => h.id === selHierarchyId) || modelHierarchies[0],
    [modelHierarchies, selHierarchyId]
  );

  // 初始化或打开编辑时回显
  useEffect(() => {
    if (!open) return;
    setActiveTab('definition');
    if (editingSub) {
      const norm = normalizeSubscription(editingSub);
      setName(norm.name);
      setViewCode(norm.viewCode);
      setCodeCustomized(true);
      setDescription(norm.description || '');
      setEnabled(norm.status === 'Active');
      setSelModelKey(norm.modelKey);
      setVersionBindMode(norm.versionBindMode);
      setSelVersionFlag(norm.versionFlag || 'Current');
      const mVers = versions.filter((v) => v.modelKey === norm.modelKey);
      setSelVersionId(norm.versionId || mVers[0]?.id || '');
      setObjectType(norm.objectType);
      const mMeta = models[norm.modelKey];
      setSelEntityKey(norm.entityKey || mMeta?.entities[0]?.key || '');
      setSelHierarchyId(norm.hierarchyId || mMeta?.derivedHierarchies?.[0]?.id || '');
      setSelCollectionCode(norm.collectionCode || 'ALL');
      setSelFormat(norm.format);
      setSelectedFields(
        norm.fields && norm.fields.length > 0
          ? norm.fields
          : (mMeta?.entities.find((e) => e.key === norm.entityKey)?.attributes || []).map((a) => a.name)
      );
      setMaskedFields(norm.maskedFields || []);
      setFilterLogic(norm.filterLogic || 'AND');
      setFilterConditions(norm.filterConditions || []);
      setBoundKeyIds(
        apiKeys.filter((k) => k.boundSubscriptionIds.includes(norm.id)).map((k) => k.id)
      );
      const mqCfg = norm.mqConfig;
      const hasMq = Boolean(mqCfg?.enabled || norm.protocols?.includes('MQ'));
      const defaultConn = mqConnectors.find((c) => c.status === 'Active') || mqConnectors[0];
      setMqEnabled(hasMq);
      setMqConnectorId(mqCfg?.connectorId || defaultConn?.id || '');
      setMqTopic(mqCfg?.topic || `mdm.sub.${norm.viewCode}`);
      setMqRoutingKeyOrTag(mqCfg?.routingKeyOrTag || '');
      setMqTriggers(
        mqCfg?.triggers && mqCfg.triggers.length > 0
          ? mqCfg.triggers
          : ['REALTIME_CHANGE', 'MANUAL_REPLAY']
      );
      setMqKeyStrategy(mqCfg?.keyStrategy || 'ENTITY_CODE');
      setMqMaxRetries(mqCfg?.maxRetries ?? 3);
      setFieldSearch('');
    } else {
      const initModelKey = models[defaultModelKey] ? defaultModelKey : Object.keys(models)[0];
      const mMeta = models[initModelKey];
      const firstEnt = mMeta?.entities[0];
      const mFlags = flags.filter((f) => f.modelKey === initModelKey);
      const mVers = versions.filter((v) => v.modelKey === initModelKey);
      setName('');
      setCodeCustomized(false);
      setDescription('');
      setEnabled(true);
      setSelModelKey(initModelKey);
      setVersionBindMode(mFlags.length > 0 ? 'FLAG' : 'VERSION');
      setSelVersionFlag(mFlags[0]?.flagName || 'Current');
      setSelVersionId(mVers[0]?.id || '');
      setObjectType('ENTITY');
      setSelEntityKey(firstEnt?.key || '');
      setSelHierarchyId(mMeta?.derivedHierarchies?.[0]?.id || '');
      setSelCollectionCode('ALL');
      setSelFormat('LEAF_CURRENT');
      const defaultAttrs = (firstEnt?.attributes || []).map((a) => a.name);
      setSelectedFields(defaultAttrs.length > 0 ? defaultAttrs : ['Code', 'Name']);
      setMaskedFields(
        (firstEnt?.attributes || [])
          .filter(
            (a) =>
              (a.maskRule && a.maskRule !== 'none') ||
              a.securityLevel === 'SENSITIVE' ||
              a.securityLevel === 'CONFIDENTIAL'
          )
          .map((a) => a.name)
      );
      setFilterLogic('AND');
      setFilterConditions([]);
      const firstActiveKey = apiKeys.find((k) => k.status === 'Active');
      setBoundKeyIds(firstActiveKey ? [firstActiveKey.id] : []);
      const initCode = suggestViewCode(
        initModelKey,
        'ENTITY',
        firstEnt?.key || 'entity',
        'LEAF_CURRENT'
      );
      setViewCode(initCode);
      const defaultConn = mqConnectors.find((c) => c.status === 'Active') || mqConnectors[0];
      setMqEnabled(false);
      setMqConnectorId(defaultConn?.id || '');
      setMqTopic(`mdm.sub.${initCode}`);
      setMqRoutingKeyOrTag('');
      setMqTriggers(['REALTIME_CHANGE', 'MANUAL_REPLAY']);
      setMqKeyStrategy('ENTITY_CODE');
      setMqMaxRetries(3);
      setFieldSearch('');
    }
  }, [open, editingSub, defaultModelKey, models, versions, flags, apiKeys]);

  // 新建且未手改标识时，随级联选择实时生成推荐 viewCode
  useEffect(() => {
    if (!open || isEdit || codeCustomized) return;
    const src =
      objectType === 'HIERARCHY'
        ? selHierarchyId || 'hierarchy'
        : selEntityKey || 'entity';
    setViewCode(suggestViewCode(selModelKey, objectType, src, selFormat));
  }, [open, isEdit, codeCustomized, selModelKey, objectType, selEntityKey, selHierarchyId, selFormat]);

  // Step 1 切换模型联动
  const handleModelChange = (nextModelKey: ModelKey) => {
    setSelModelKey(nextModelKey);
    const mMeta = models[nextModelKey];
    const mFlags = flags.filter((f) => f.modelKey === nextModelKey);
    const mVers = versions.filter((v) => v.modelKey === nextModelKey);
    setVersionBindMode(mFlags.length > 0 ? 'FLAG' : 'VERSION');
    setSelVersionFlag(mFlags[0]?.flagName || 'Current');
    setSelVersionId(mVers[0]?.id || '');

    const firstEnt = mMeta?.entities[0];
    const firstDh = mMeta?.derivedHierarchies?.[0];
    setSelEntityKey(firstEnt?.key || '');
    setSelHierarchyId(firstDh?.id || '');
    setSelCollectionCode('ALL');

    if (objectType === 'HIERARCHY' && !firstDh) {
      setObjectType('ENTITY');
      setSelFormat('LEAF_CURRENT');
    }
    const attrs = (firstEnt?.attributes || []).map((a) => a.name);
    setSelectedFields(attrs.length > 0 ? attrs : ['Code', 'Name']);
    setMaskedFields(
      (firstEnt?.attributes || [])
        .filter(
          (a) =>
            (a.maskRule && a.maskRule !== 'none') ||
            a.securityLevel === 'SENSITIVE' ||
            a.securityLevel === 'CONFIDENTIAL'
        )
        .map((a) => a.name)
    );
    setFilterConditions([]);
  };

  // Step 3 切换数据对象联动
  const handleObjectTypeChange = (nextType: SubscriptionObjectType) => {
    setObjectType(nextType);
    const nextFormat = FORMATS_BY_OBJECT[nextType][0];
    setSelFormat(nextFormat);
    setFilterConditions([]);

    if (nextType === 'ENTITY') {
      const ent = currentModel?.entities.find((e) => e.key === selEntityKey) || currentModel?.entities[0];
      if (ent) {
        setSelEntityKey(ent.key);
        setSelectedFields(ent.attributes.map((a) => a.name));
      }
    } else if (nextType === 'HIERARCHY') {
      const dh = modelHierarchies[0];
      setSelHierarchyId(dh?.id || '');
    } else if (nextType === 'COLLECTION') {
      // 默认优先选中拥有集合的实体
      const entWithCol = currentModel?.entities.find((e) =>
        modelCollections.some((c) => c.entityKey === e.key)
      );
      const targetEnt = entWithCol || currentModel?.entities[0];
      setSelEntityKey(targetEnt?.key || '');
      setSelCollectionCode('ALL');
    }
  };

  // Step 4 切换具体实体联动
  const handleEntityChange = (nextEntityKey: string) => {
    setSelEntityKey(nextEntityKey);
    setSelCollectionCode('ALL');
    setFilterConditions([]);
    const ent = currentModel?.entities.find((e) => e.key === nextEntityKey);
    if (ent && objectType === 'ENTITY') {
      setSelectedFields(ent.attributes.map((a) => a.name));
      setMaskedFields(
        ent.attributes
          .filter(
            (a) =>
              (a.maskRule && a.maskRule !== 'none') ||
              a.securityLevel === 'SENSITIVE' ||
              a.securityLevel === 'CONFIDENTIAL'
          )
          .map((a) => a.name)
      );
    }
  };

  // 解析当前版本指向说明
  const resolvedVersionTip = useMemo(() => {
    if (versionBindMode === 'FLAG') {
      const f = modelFlags.find((fl) => fl.flagName === selVersionFlag);
      const v = f ? modelVersions.find((ver) => ver.id === f.versionId) : modelVersions[0];
      return v
        ? `当前指向版本：${v.name} [${v.status}]（版本封版切换标记时下游零改造无感切版）`
        : '未找到对应版本标记指向';
    }
    const v = modelVersions.find((ver) => ver.id === selVersionId);
    return v ? `固定锁定版本：${v.name} [${v.status}]` : '';
  }, [versionBindMode, modelFlags, selVersionFlag, modelVersions, selVersionId]);

  // 当前可选的输出列预览（用于 Step 5 与过滤字段下拉）
  const previewColumnsForFormat = useMemo(() => {
    if (objectType === 'ENTITY') {
      const base = selectedFields.length > 0 ? selectedFields : ['Code', 'Name'];
      if (selFormat === 'LEAF_HISTORY') {
        return [...base.slice(0, 2), 'ChangeAction', 'ChangedAt', 'Operator', 'RevisionId', 'ChangeSummary', ...base.slice(2)];
      }
      if (selFormat === 'LEAF_SCD2') {
        return [...base.slice(0, 2), 'ScdVersion', 'ValidFrom', 'ValidTo', 'IsCurrent', ...base.slice(2)];
      }
      return base;
    }
    if (objectType === 'HIERARCHY') {
      if (selFormat === 'DERIVED_PARENT_CHILD') {
        return (SUBSCRIPTION_FORMAT_META.DERIVED_PARENT_CHILD.fixedColumns || []).map((c) => c.key);
      }
      const levels = [...(currentHierarchy?.levels || [])].sort((a, b) => a.level - b.level);
      const cols: string[] = [];
      levels.forEach((lv) => {
        cols.push(`L${lv.level}_Code`, `L${lv.level}_Name`);
      });
      return cols;
    }
    // COLLECTION
    const meta = SUBSCRIPTION_FORMAT_META[selFormat];
    return (meta.fixedColumns || []).map((c) => c.key);
  }, [objectType, selFormat, selectedFields, currentHierarchy]);

  const filterFieldOptions = useMemo(() => {
    if (objectType === 'ENTITY' && currentEntity) {
      const attrOpts = currentEntity.attributes.map((a) => ({
        label: `${a.label} (${a.name})`,
        value: a.name,
      }));
      const sysOpts = [
        { label: '校验状态 ($ValidationStatus$)', value: '$ValidationStatus$' },
        { label: '启停状态 (active_status)', value: 'active_status' },
      ];
      if (selFormat === 'LEAF_SCD2') {
        sysOpts.push({ label: '当前有效 (IsCurrent)', value: 'IsCurrent' });
      }
      if (selFormat === 'LEAF_HISTORY') {
        sysOpts.push({ label: '变更动作 (ChangeAction)', value: 'ChangeAction' });
      }
      return [...attrOpts, ...sysOpts];
    }
    return previewColumnsForFormat.map((col) => ({ label: col, value: col }));
  }, [objectType, currentEntity, selFormat, previewColumnsForFormat]);

  const duplicateCodeError = useMemo(() => {
    const trimmed = viewCode.trim().toLowerCase();
    if (!trimmed) return '';
    if (!/^[a-z][a-z0-9_]{2,63}$/.test(trimmed)) {
      return '订阅标识需以小写字母开头，仅含小写字母、数字与下划线（3~64 位）';
    }
    const conflict = existingSubscriptions.find(
      (s) => s.viewCode.toLowerCase() === trimmed && (!editingSub || s.id !== editingSub.id)
    );
    return conflict ? `订阅标识 ${trimmed} 已被「${conflict.name}」占用` : '';
  }, [viewCode, existingSubscriptions, editingSub]);

  const handleAddCondition = () => {
    const defaultField = filterFieldOptions[0]?.value || 'Code';
    setFilterConditions((prev) => [
      ...prev,
      { id: `cond-${Date.now()}`, field: defaultField, operator: 'eq', value: '' },
    ]);
  };

  const handleUpdateCondition = (id: string, patch: Partial<SubFilterCondition>) => {
    setFilterConditions((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleRemoveCondition = (id: string) => {
    setFilterConditions((prev) => prev.filter((c) => c.id !== id));
  };

  const handleSubmit = () => {
    if (!name.trim()) {
      setActiveTab('definition');
      message.warning('请输入订阅服务名称');
      return;
    }
    if (!viewCode.trim()) {
      setActiveTab('definition');
      message.warning('请输入订阅服务唯一标识');
      return;
    }
    if (duplicateCodeError) {
      setActiveTab('definition');
      message.error(duplicateCodeError);
      return;
    }
    if (objectType === 'HIERARCHY' && !selHierarchyId) {
      setActiveTab('definition');
      message.warning('当前模型暂无可用派生层级，请先选择或创建派生层级');
      return;
    }
    if ((objectType === 'ENTITY' || objectType === 'COLLECTION') && !selEntityKey) {
      setActiveTab('definition');
      message.warning('请选择数据源实体');
      return;
    }
    if (objectType === 'ENTITY' && selectedFields.length === 0) {
      setActiveTab('definition');
      message.warning('请至少勾选 1 个输出字段');
      return;
    }

    // 保证 Code 在首位便于阅读
    const orderedFields =
      objectType === 'ENTITY'
        ? (currentEntity?.attributes || [])
            .map((a) => a.name)
            .filter((n) => selectedFields.includes(n))
        : [];

    const cleanConds = filterConditions.filter(
      (c) =>
        c.field &&
        (c.operator === 'isEmpty' ||
          c.operator === 'isNotEmpty' ||
          (c.value !== undefined && String(c.value).trim() !== ''))
    );

    const boundConsumerNames = apiKeys
      .filter((k) => boundKeyIds.includes(k.id))
      .map((k) => k.name);

    const nextSub: SubscriptionView = {
      id: editingSub ? editingSub.id : `sub-${Date.now()}`,
      name: name.trim(),
      viewCode: viewCode.trim().toLowerCase(),
      description: description.trim(),
      modelKey: selModelKey,
      versionBindMode,
      versionFlag: versionBindMode === 'FLAG' ? selVersionFlag : undefined,
      versionId: versionBindMode === 'VERSION' ? selVersionId : undefined,
      objectType,
      entityKey: objectType !== 'HIERARCHY' ? selEntityKey : undefined,
      hierarchyId: objectType === 'HIERARCHY' ? selHierarchyId : undefined,
      collectionCode:
        objectType === 'COLLECTION'
          ? selFormat === 'COLLECTION_MEMBERS'
            ? selCollectionCode
            : 'ALL'
          : undefined,
      format: selFormat,
      fields: orderedFields,
      maskedFields: objectType === 'ENTITY' ? maskedFields.filter((f) => orderedFields.includes(f)) : [],
      filterLogic,
      filterConditions: cleanConds,
      rowFilter: buildFilterSummary(cleanConds, filterLogic),
      protocols: mqEnabled ? ['WEB_API', 'MQ'] : ['WEB_API'],
      mqConfig: mqEnabled
        ? {
            enabled: true,
            connectorId: mqConnectorId,
            topic: mqTopic.trim() || `mdm.sub.${viewCode.trim().toLowerCase()}`,
            routingKeyOrTag: mqRoutingKeyOrTag.trim() || undefined,
            triggers: mqTriggers.length > 0 ? mqTriggers : ['REALTIME_CHANGE'],
            keyStrategy: mqKeyStrategy,
            maxRetries: mqMaxRetries || 3,
          }
        : undefined,
      subscribers: boundConsumerNames,
      status: enabled ? 'Active' : 'Disabled',
      createdBy: editingSub?.createdBy || '张明远',
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };

    onSave({ subscription: nextSub, boundApiKeyIds: boundKeyIds });
  };

  const filteredEntityAttributes = useMemo(() => {
    const attrs = currentEntity?.attributes || [];
    const kw = fieldSearch.trim().toLowerCase();
    if (!kw) return attrs;
    return attrs.filter(
      (a) => a.name.toLowerCase().includes(kw) || a.label.toLowerCase().includes(kw)
    );
  }, [currentEntity, fieldSearch]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={780}
      destroyOnClose
      title={
        <Space size={8}>
          <ApiOutlined className="text-blue-600" />
          <span>{isEdit ? `修改数据订阅：${editingSub?.name}` : '创建主数据订阅服务'}</span>
          <Tag color="blue" className="m-0 text-xs font-normal">
            五步级联配置
          </Tag>
        </Space>
      }
      extra={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" onClick={handleSubmit} disabled={Boolean(duplicateCodeError)}>
            {isEdit ? '保存修改' : '创建订阅'}
          </Button>
        </Space>
      }
    >
      <Tabs
        size="small"
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as 'definition' | 'distribution')}
        items={[
          {
            key: 'definition',
            label: (
              <Space size={6}>
                <SettingOutlined />
                <span>订阅服务定义</span>
              </Space>
            ),
            children: (
              <div className="flex flex-col gap-3 pb-4">
        {/* 基础标识区 */}
        <Card size="small" title="基础服务信息" className="shadow-none">
          <Form layout="vertical" size="small">
            <div className="grid grid-cols-12 gap-3">
              <Form.Item label="订阅服务名称" required className="col-span-5 mb-2">
                <Input
                  placeholder="如 数仓产品维度 SCD2 拉链订阅"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Form.Item>
              <Form.Item
                label="订阅唯一标识 (Web API Endpoint)"
                required
                validateStatus={duplicateCodeError ? 'error' : undefined}
                help={
                  duplicateCodeError || (
                    <span className="text-[11px] text-gray-400 font-mono">
                      GET /api/v1/open/subscriptions/{viewCode || '<view_code>'}
                    </span>
                  )
                }
                className="col-span-5 mb-2"
              >
                <Input
                  className="font-mono"
                  placeholder="如 sub_product_scd2"
                  value={viewCode}
                  onChange={(e) => {
                    setCodeCustomized(true);
                    setViewCode(e.target.value.toLowerCase());
                  }}
                />
              </Form.Item>
              <Form.Item label="服务状态" className="col-span-2 mb-2">
                <Switch
                  checked={enabled}
                  onChange={setEnabled}
                  checkedChildren="启用"
                  unCheckedChildren="禁用"
                />
              </Form.Item>
            </div>
            <Form.Item label="服务说明（可选）" className="mb-0">
              <Input
                placeholder="简要描述下游消费系统、业务用途或同步周期要求"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Form.Item>
          </Form>
        </Card>

        {/* Step 1 & Step 2 */}
        <Card
          size="small"
          className="shadow-none"
          title={
            <Space size={6}>
              <Badge count={1} style={{ backgroundColor: '#1677ff' }} />
              <span>选择主数据模型</span>
              <span className="text-gray-300 mx-1">➔</span>
              <Badge count={2} style={{ backgroundColor: '#1677ff' }} />
              <span>选择模型版本</span>
            </Space>
          }
        >
          <div className="grid grid-cols-12 gap-3 items-start">
            <div className="col-span-5">
              <div className="text-xs text-gray-500 mb-1">1. 主数据模型</div>
              <Select
                size="small"
                className="w-full"
                value={selModelKey}
                onChange={handleModelChange}
                options={Object.values(models).map((m) => ({
                  label: `${m.cnName}`,
                  value: m.key,
                }))}
              />
            </div>
            <div className="col-span-7">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-gray-500">2. 模型版本基准</span>
                <Radio.Group
                  size="small"
                  value={versionBindMode}
                  onChange={(e) => setVersionBindMode(e.target.value)}
                >
                  <Radio value="FLAG" disabled={modelFlags.length === 0}>
                    按版本标记 (推荐)
                  </Radio>
                  <Radio value="VERSION">指定固定版本</Radio>
                </Radio.Group>
              </div>
              {versionBindMode === 'FLAG' ? (
                <Select
                  size="small"
                  className="w-full"
                  value={selVersionFlag}
                  onChange={setSelVersionFlag}
                  options={modelFlags.map((f) => ({
                    label: `${f.flagName} — ${f.description}`,
                    value: f.flagName,
                  }))}
                />
              ) : (
                <Select
                  size="small"
                  className="w-full"
                  value={selVersionId}
                  onChange={setSelVersionId}
                  options={modelVersions.map((v) => ({
                    label: `${v.name} [${v.status}] — ${v.description}`,
                    value: v.id,
                  }))}
                />
              )}
              <div className="text-[11px] text-blue-600 mt-1">{resolvedVersionTip}</div>
            </div>
          </div>
        </Card>

        {/* Step 3 & Step 4 */}
        <Card
          size="small"
          className="shadow-none"
          title={
            <Space size={6}>
              <Badge count={3} style={{ backgroundColor: '#1677ff' }} />
              <span>选择数据对象</span>
              <span className="text-gray-300 mx-1">➔</span>
              <Badge count={4} style={{ backgroundColor: '#1677ff' }} />
              <span>选择数据源</span>
            </Space>
          }
        >
          <div className="mb-3">
            <div className="text-xs text-gray-500 mb-1.5">3. 数据对象类型（3 种）</div>
            <div className="grid grid-cols-3 gap-2.5">
              {(['ENTITY', 'HIERARCHY', 'COLLECTION'] as SubscriptionObjectType[]).map((type) => {
                const meta = SUBSCRIPTION_OBJECT_META[type];
                const active = objectType === type;
                const disabled = type === 'HIERARCHY' && modelHierarchies.length === 0;
                const icon =
                  type === 'ENTITY' ? (
                    <TableOutlined />
                  ) : type === 'HIERARCHY' ? (
                    <ApartmentOutlined />
                  ) : (
                    <AppstoreOutlined />
                  );
                return (
                  <div
                    key={type}
                    onClick={() => !disabled && handleObjectTypeChange(type)}
                    className={`rounded border p-2.5 transition-all ${
                      disabled
                        ? 'bg-gray-50 border-gray-200 opacity-50 cursor-not-allowed'
                        : active
                        ? 'border-blue-500 bg-blue-50/60 cursor-pointer ring-1 ring-blue-400'
                        : 'border-gray-200 hover:border-blue-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <Space size={6} className="font-medium text-xs">
                        {icon}
                        <span>{meta.label}</span>
                      </Space>
                      {active && <CheckCircleFilled className="text-blue-600 text-xs" />}
                    </div>
                    <div className="text-[11px] text-gray-500 leading-snug">{meta.description}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-xs text-gray-500 mb-1">4. 选择具体数据源</div>
            {objectType === 'ENTITY' && (
              <Select
                size="small"
                className="w-full"
                showSearch
                optionFilterProp="label"
                value={selEntityKey}
                onChange={handleEntityChange}
                options={(currentModel?.entities || []).map((e) => ({
                  label: `${e.cnName} [${e.entityType === 'Main' ? '主实体' : e.entityType === 'Extend' ? '扩展' : '字典'} · ${e.tableName}]`,
                  value: e.key,
                }))}
              />
            )}

            {objectType === 'HIERARCHY' && (
              <Select
                size="small"
                className="w-full"
                value={selHierarchyId}
                onChange={setSelHierarchyId}
                placeholder="选择模型下的派生层级"
                options={modelHierarchies.map((h) => {
                  const chain = [...h.levels]
                    .sort((a, b) => a.level - b.level)
                    .map((l) => l.displayName || l.entityKey)
                    .join(' ➔ ');
                  return {
                    label: `${h.name} (${h.code}) — [${chain}]`,
                    value: h.id,
                  };
                })}
              />
            )}

            {objectType === 'COLLECTION' && (
              <div className="grid grid-cols-12 gap-2.5">
                <div className={selFormat === 'COLLECTION_MEMBERS' ? 'col-span-6' : 'col-span-12'}>
                  <Select
                    size="small"
                    className="w-full"
                    value={selEntityKey}
                    onChange={handleEntityChange}
                    options={(currentModel?.entities || []).map((e) => {
                      const cnt = modelCollections.filter((c) => c.entityKey === e.key).length;
                      return {
                        label: `${e.cnName}（已定义 ${cnt} 个集合）`,
                        value: e.key,
                      };
                    })}
                  />
                </div>
                {selFormat === 'COLLECTION_MEMBERS' && (
                  <div className="col-span-6">
                    <Select
                      size="small"
                      className="w-full"
                      value={selCollectionCode}
                      onChange={setSelCollectionCode}
                      options={[
                        {
                          label: `该实体下全部集合 (${entityCollections.length} 个)`,
                          value: 'ALL',
                        },
                        ...entityCollections.map((c) => ({
                          label: `指定集合：${c.name} (Code: ${c.code} · ${c.members.length} 项)`,
                          value: c.code,
                        })),
                      ]}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>

        {/* Step 5: 选择数据源格式 */}
        <Card
          size="small"
          className="shadow-none"
          title={
            <Space size={6}>
              <Badge count={5} style={{ backgroundColor: '#1677ff' }} />
              <span>选择数据源格式</span>
              <Tag color={SUBSCRIPTION_OBJECT_META[objectType].badgeColor} className="m-0 text-xs">
                {SUBSCRIPTION_OBJECT_META[objectType].label}
              </Tag>
            </Space>
          }
        >
          <div
            className={`grid gap-2.5 ${
              FORMATS_BY_OBJECT[objectType].length === 3 ? 'grid-cols-3' : 'grid-cols-2'
            }`}
          >
            {FORMATS_BY_OBJECT[objectType].map((fmt) => {
              const meta = SUBSCRIPTION_FORMAT_META[fmt];
              const active = selFormat === fmt;
              return (
                <div
                  key={fmt}
                  onClick={() => setSelFormat(fmt)}
                  className={`rounded border p-2.5 cursor-pointer transition-all flex flex-col ${
                    active
                      ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-400'
                      : 'border-gray-200 hover:border-blue-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="font-semibold text-xs truncate">{meta.cnName}</span>
                    {active && <CheckCircleFilled className="text-blue-600 text-xs shrink-0" />}
                  </div>
                  <div className="flex items-center flex-wrap gap-1 mb-1.5">
                    <Tag color={meta.tagColor} className="m-0 text-[10px] font-mono leading-4 px-1">
                      {meta.enName}
                    </Tag>
                    {fmt === 'LEAF_SCD2' && (
                      <Tag color="volcano" className="m-0 text-[10px] leading-4 px-1">
                        数仓推荐
                      </Tag>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-500 leading-snug">{meta.summary}</div>
                </div>
              );
            })}
          </div>

          {/* 实时输出列结构预览条 */}
          <div className="mt-2.5 bg-slate-50 border border-slate-200 rounded p-2">
            <div className="text-[11px] text-gray-500 mb-1">
              当前格式输出列结构预览（共 {previewColumnsForFormat.length} 列）：
            </div>
            <div className="flex flex-wrap gap-1">
              {previewColumnsForFormat.map((col) => {
                const isScdOrHist = [
                  'ScdVersion',
                  'ValidFrom',
                  'ValidTo',
                  'IsCurrent',
                  'ChangeAction',
                  'ChangedAt',
                  'Operator',
                  'RevisionId',
                  'ChangeSummary',
                ].includes(col);
                const isMasked = objectType === 'ENTITY' && maskedFields.includes(col);
                return (
                  <Tag
                    key={col}
                    color={isScdOrHist ? 'volcano' : isMasked ? 'magenta' : 'default'}
                    className="m-0 font-mono text-[11px]"
                  >
                    {col}
                    {isMasked ? ' (脱敏)' : ''}
                  </Tag>
                );
              })}
            </div>
          </div>
        </Card>

        {/* 字段裁剪、敏感脱敏与行级过滤 */}
        <Card
          size="small"
          className="shadow-none"
          title={
            <Space size={6}>
              <FilterOutlined className="text-blue-600" />
              <span>
                {objectType === 'ENTITY' ? '输出字段裁剪、脱敏与行级过滤' : '行级过滤条件（可选）'}
              </span>
            </Space>
          }
        >
          {objectType === 'ENTITY' && currentEntity && (
            <div className="mb-3 pb-3 border-b border-gray-100">
              <div className="flex items-center justify-between mb-1.5">
                <Space size={8}>
                  <span className="text-xs font-medium">
                    输出业务字段（已选 {selectedFields.length} / {currentEntity.attributes.length}）
                  </span>
                  <Button
                    type="link"
                    size="small"
                    className="p-0 h-auto text-xs"
                    onClick={() => setSelectedFields(currentEntity.attributes.map((a) => a.name))}
                  >
                    全选
                  </Button>
                  <Button
                    type="link"
                    size="small"
                    className="p-0 h-auto text-xs"
                    onClick={() => setSelectedFields(['Code', 'Name'])}
                  >
                    仅保留 Code & Name
                  </Button>
                </Space>
                <Input
                  size="small"
                  allowClear
                  placeholder="搜索字段名..."
                  style={{ width: 170 }}
                  value={fieldSearch}
                  onChange={(e) => setFieldSearch(e.target.value)}
                />
              </div>
              <div className="max-h-36 overflow-y-auto border border-gray-200 rounded p-2 bg-gray-50/40">
                <Checkbox.Group
                  value={selectedFields}
                  onChange={(vals) => {
                    const arr = vals as string[];
                    // Code 必选作为主键标识
                    setSelectedFields(arr.includes('Code') ? arr : ['Code', ...arr]);
                  }}
                  className="grid grid-cols-3 gap-y-1.5 w-full"
                >
                  {filteredEntityAttributes.map((attr) => (
                    <Checkbox
                      key={attr.name}
                      value={attr.name}
                      disabled={attr.name === 'Code'}
                      className="text-xs m-0 truncate"
                    >
                      <span title={`${attr.label} (${attr.name})`} className="inline-flex items-center gap-1">
                        <span>{attr.label}</span>
                        <Text type="secondary" className="text-[11px] font-mono">
                          ({attr.name})
                        </Text>
                        {attr.securityLevel && attr.securityLevel !== 'PUBLIC' && (
                          <Tag
                            color={SECURITY_LEVEL_META[attr.securityLevel].color}
                            className="m-0 text-[10px] px-1 leading-tight"
                          >
                            {SECURITY_LEVEL_META[attr.securityLevel].shortLabel}
                          </Tag>
                        )}
                      </span>
                    </Checkbox>
                  ))}
                </Checkbox.Group>
              </div>

              <div className="mt-2.5">
                <div className="text-xs text-gray-500 mb-1">
                  敏感字段脱敏掩码（自动继承属性建模敏感分级与 8 类掩码规则，高敏密文列将先解密再按契约掩码输出）
                </div>
                <Select
                  size="small"
                  mode="multiple"
                  allowClear
                  className="w-full"
                  placeholder="选择需要脱敏输出的字段（如 StandardCost、SupplierBankAccount）"
                  value={maskedFields}
                  onChange={setMaskedFields}
                  options={currentEntity.attributes
                    .filter((a) => selectedFields.includes(a.name) && a.name !== 'Code')
                    .map((a) => {
                      const lvl = a.securityLevel || 'PUBLIC';
                      return {
                        label: `${a.label} (${a.name}) [${SECURITY_LEVEL_META[lvl].shortLabel}${a.maskRule && a.maskRule !== 'none' ? ` · ${a.maskRule}` : ''}]`,
                        value: a.name,
                      };
                    })}
                />
              </div>
            </div>
          )}

          {/* 结构化行级过滤 */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <Space size={8}>
                <span className="text-xs text-gray-600">行级数据过滤条件</span>
                {filterConditions.length > 1 && (
                  <Radio.Group
                    size="small"
                    value={filterLogic}
                    onChange={(e) => setFilterLogic(e.target.value)}
                  >
                    <Radio.Button value="AND">满足全部 (AND)</Radio.Button>
                    <Radio.Button value="OR">满足任一 (OR)</Radio.Button>
                  </Radio.Group>
                )}
              </Space>
              <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={handleAddCondition}>
                添加过滤条件
              </Button>
            </div>
            {filterConditions.length === 0 ? (
              <div className="text-xs text-gray-400 py-1">
                未配置额外过滤条件，默认输出所选版本与格式下的全部有效记录。
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {filterConditions.map((cond) => {
                  const noVal = cond.operator === 'isEmpty' || cond.operator === 'isNotEmpty';
                  return (
                    <div key={cond.id} className="flex items-center gap-2">
                      <Select
                        size="small"
                        style={{ width: 220 }}
                        value={cond.field}
                        onChange={(v) => handleUpdateCondition(cond.id, { field: v })}
                        options={filterFieldOptions}
                      />
                      <Select
                        size="small"
                        style={{ width: 140 }}
                        value={cond.operator}
                        onChange={(v) => handleUpdateCondition(cond.id, { operator: v })}
                        options={(Object.keys(SUB_FILTER_OP_LABELS) as SubFilterOperator[]).map(
                          (op) => ({
                            label: SUB_FILTER_OP_LABELS[op],
                            value: op,
                          })
                        )}
                      />
                      {!noVal && (
                        <Input
                          size="small"
                          className="flex-1"
                          placeholder="输入比较值，如 验证成功 或 CN"
                          value={cond.value}
                          onChange={(e) => handleUpdateCondition(cond.id, { value: e.target.value })}
                        />
                      )}
                      <Button
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleRemoveCondition(cond.id)}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

              </div>
            ),
          },
          {
            key: 'distribution',
            label: (
              <Space size={6}>
                <SendOutlined />
                <span>服务分发定义</span>
                <Tag color={boundKeyIds.length > 0 ? 'success' : 'warning'} className="m-0 text-[10px]">
                  {boundKeyIds.length > 0 ? `Web API · ${boundKeyIds.length} Key` : '未绑定 Key'}
                </Tag>
                {mqEnabled && (
                  <Tag color="purple" className="m-0 text-[10px]">
                    MQ 已启用
                  </Tag>
                )}
              </Space>
            ),
            children: (
              <div className="flex flex-col gap-3 pb-4">
                {/* 1. Web API 分发配置（本期核心支持） */}
                <Card
                  size="small"
                  className="shadow-none border-blue-200"
                  title={
                    <Space size={6}>
                      <ApiOutlined className="text-blue-600" />
                      <span>Web API 分发配置</span>
                      <Tag color="success" className="m-0 text-[11px]">
                        已开启
                      </Tag>
                    </Space>
                  }
                >
                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="text-xs text-gray-500 mb-1">标准数据消费端点（只读）</div>
                      <div className="flex items-center gap-2">
                        <Tag color="blue" className="m-0 font-mono font-semibold">
                          GET
                        </Tag>
                        <Input
                          size="small"
                          readOnly
                          className="font-mono text-xs bg-slate-50"
                          value={`/api/v1/open/subscriptions/${viewCode || '<view_code>'}`}
                        />
                        <Button
                          size="small"
                          icon={<CopyOutlined />}
                          onClick={() => {
                            navigator.clipboard?.writeText(
                              `/api/v1/open/subscriptions/${viewCode || ''}`
                            );
                            message.success('Web API 端点路径已复制');
                          }}
                        >
                          复制
                        </Button>
                      </div>
                    </div>

                    <div>
                      <div className="text-xs text-gray-500 mb-1.5">
                        <LockOutlined className="mr-1" />
                        绑定授权访问的 API Key（仅已绑定且处于启用状态的 API Key 有权调用此 Web API）
                      </div>
                      <Transfer
                        dataSource={apiKeys.map((k) => ({
                          key: k.id,
                          title: k.name,
                          description: `${k.consumerSystem || ''} ${k.keyPrefix}`,
                          status: k.status,
                          keyPrefix: k.keyPrefix,
                          consumerSystem: k.consumerSystem,
                        }))}
                        titles={['待选 API Key', '已授权 API Key']}
                        showSearch
                        filterOption={(inputValue, item) =>
                          `${item.title} ${item.description}`.toLowerCase().includes(inputValue.toLowerCase())
                        }
                        targetKeys={boundKeyIds}
                        onChange={(nextTargetKeys) => setBoundKeyIds(nextTargetKeys.map(String))}
                        listStyle={{ width: '46%', height: 240 }}
                        render={(item) => (
                          <Space size={4} className="text-xs">
                            <Tag
                              color={item.status === 'Active' ? 'blue' : 'default'}
                              className="m-0 text-[10px] leading-4 px-1"
                            >
                              {item.status === 'Active' ? '启用' : '禁用'}
                            </Tag>
                            <span className="font-medium">{item.title}</span>
                            <span className="text-[11px] font-mono text-gray-400">
                              ({item.keyPrefix}...)
                            </span>
                          </Space>
                        )}
                      />
                      {boundKeyIds.length === 0 && (
                        <Alert
                          type="warning"
                          showIcon
                          className="mt-2 py-1 text-xs"
                          message="当前未绑定任何 API Key。订阅创建后外部 Web API 请求将被 401/403 拦截，可稍后在「API Key 授权管理」中补充绑定。"
                        />
                      )}
                    </div>
                  </div>
                </Card>

                {/* 2. MQ 消息队列分发配置 */}
                <Card
                  size="small"
                  className={`shadow-none ${mqEnabled ? 'border-purple-300' : 'bg-gray-50/70'}`}
                  title={
                    <Space size={6}>
                      <CloudServerOutlined className={mqEnabled ? 'text-purple-600' : 'text-gray-400'} />
                      <span className={mqEnabled ? 'text-gray-800' : 'text-gray-500'}>
                        MQ 消息队列（事件驱动主动推送）
                      </span>
                      <Tag color={mqEnabled ? 'purple' : 'default'} className="m-0 text-[11px]">
                        {mqEnabled ? '已开启' : '未启用'}
                      </Tag>
                    </Space>
                  }
                  extra={
                    <Switch
                      size="small"
                      checked={mqEnabled}
                      onChange={(checked) => {
                        setMqEnabled(checked);
                        if (checked && !mqTopic.trim() && viewCode) {
                          setMqTopic(`mdm.sub.${viewCode}`);
                        }
                      }}
                      checkedChildren="开启"
                      unCheckedChildren="关闭"
                    />
                  }
                >
                  {mqEnabled ? (
                    <div className="flex flex-col gap-3">
                      <div className="grid grid-cols-12 gap-3">
                        <div className="col-span-6">
                          <div className="text-xs text-gray-500 mb-1">选择 MQ 连接器（Broker）</div>
                          <Select
                            size="small"
                            className="w-full"
                            placeholder="请选择已配置的 MQ 连接器"
                            value={mqConnectorId || undefined}
                            onChange={setMqConnectorId}
                            options={mqConnectors.map((c) => ({
                              label: `${c.name} [${MQ_BROKER_META[c.brokerType].label}]${
                                c.status !== 'Active' ? ' (已禁用)' : ''
                              }`,
                              value: c.id,
                            }))}
                          />
                        </div>
                        <div className="col-span-6">
                          <div className="text-xs text-gray-500 mb-1">
                            {
                              MQ_BROKER_META[
                                mqConnectors.find((c) => c.id === mqConnectorId)?.brokerType || 'KAFKA'
                              ].topicLabel
                            }
                          </div>
                          <Input
                            size="small"
                            className="font-mono text-xs"
                            placeholder={`如 mdm.sub.${viewCode || 'product'}`}
                            value={mqTopic}
                            onChange={(e) => setMqTopic(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-12 gap-3">
                        <div className="col-span-4">
                          <div className="text-xs text-gray-500 mb-1">
                            {
                              MQ_BROKER_META[
                                mqConnectors.find((c) => c.id === mqConnectorId)?.brokerType || 'KAFKA'
                              ].routingLabel
                            }
                          </div>
                          <Input
                            size="small"
                            className="font-mono text-xs"
                            placeholder="可选，留空按默认路由"
                            value={mqRoutingKeyOrTag}
                            onChange={(e) => setMqRoutingKeyOrTag(e.target.value)}
                          />
                        </div>
                        <div className="col-span-5">
                          <div className="text-xs text-gray-500 mb-1">消息分区键策略（保证顺序性）</div>
                          <Select
                            size="small"
                            className="w-full"
                            value={mqKeyStrategy}
                            onChange={(v) => setMqKeyStrategy(v as MqKeyStrategy)}
                            options={[
                              { label: '按实体与成员编码 (entityKey:code)', value: 'ENTITY_CODE' },
                              { label: '按订阅标识 (subscriptionCode)', value: 'SUBSCRIPTION_CODE' },
                              { label: '不指定 Key（轮询分区）', value: 'NONE' },
                            ]}
                          />
                        </div>
                        <div className="col-span-3">
                          <div className="text-xs text-gray-500 mb-1">失败最大重试次数</div>
                          <InputNumber
                            size="small"
                            min={0}
                            max={10}
                            className="w-full"
                            value={mqMaxRetries}
                            onChange={(v) => setMqMaxRetries(Number(v ?? 3))}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="text-xs text-gray-500 mb-1.5">触发推送时机</div>
                        <Checkbox.Group
                          value={mqTriggers}
                          onChange={(vals) => setMqTriggers(vals as MqTriggerType[])}
                        >
                          <Space direction="vertical" size={4}>
                            {(['REALTIME_CHANGE', 'VERSION_COMMIT', 'MANUAL_REPLAY'] as MqTriggerType[]).map(
                              (t) => (
                                <Checkbox key={t} value={t} className="text-xs">
                                  <span className="font-medium text-gray-700">
                                    {MQ_TRIGGER_META[t].label}
                                  </span>
                                  <span className="text-[11px] text-gray-400 ml-1.5">
                                    — {MQ_TRIGGER_META[t].desc}
                                  </span>
                                </Checkbox>
                              )
                            )}
                          </Space>
                        </Checkbox.Group>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-gray-400">
                      开启后，可在成员实时变更、版本封版切标或手工补推时，基于 Transactional Outbox 将符合本订阅格式（含脱敏与行过滤）的 CloudEvents JSON 消息主动推送至 Kafka / RabbitMQ / RocketMQ。
                    </div>
                  )}
                </Card>

                {/* 3. DB View (ETL) 分发配置（暂时搁置） */}
                <Card
                  size="small"
                  className="shadow-none bg-gray-50/70 border-dashed"
                  title={
                    <Space size={6}>
                      <DatabaseOutlined className="text-gray-400" />
                      <span className="text-gray-500">DB View（ETL 数据库只读视图）</span>
                      <Tag className="m-0 text-[11px]">暂时搁置 · 后续支持</Tag>
                    </Space>
                  }
                >
                  <div className="grid grid-cols-12 gap-3 items-center opacity-75">
                    <div className="col-span-4">
                      <div className="text-xs text-gray-400 mb-1">目标只读 Schema</div>
                      <Input size="small" disabled value="mdm_sub" className="font-mono" />
                    </div>
                    <div className="col-span-8">
                      <div className="text-xs text-gray-400 mb-1">规划物理视图名</div>
                      <Input
                        size="small"
                        disabled
                        value={`mdm_sub.${viewCode || '<view_code>'}`}
                        className="font-mono"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-gray-400 mt-2">
                    说明：本期暂不自动生成数据库物理视图，后续版本将支持在 PostgreSQL 独立只读 Schema 中自动维护视图并随版本标记无感切版。
                  </div>
                </Card>
              </div>
            ),
          },
        ]}
      />
    </Drawer>
  );
};
