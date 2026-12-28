import React, { useEffect, useMemo, useState } from 'react';
import { MoreActions, FormSection, confirmRemoval } from '../WorkControls';
import {
  Alert,
  Button,
  Collapse,
  Descriptions,
  Dropdown,
  Modal,
  Radio,
  Row,
  Col,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CopyOutlined,
  DownOutlined,
  FileSearchOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import type {
  BusinessRule,
  EntityMeta,
  MdmVersion,
  MemberRecord,
  ModelKey,
  ModelMeta,
  RulePattern,
  RuleQualityDimension,
  ValidationLaunchRequest,
} from '../../types';
import {
  AutoFillChange,
  DIMENSION_META,
  PATTERN_META,
  RuleGranularity,
  applyAutoFillRules,
  compileRuleToJsonLogic,
  detectRuleDimension,
  detectRuleGranularity,
  detectRulePattern,
  evaluateMemberRules,
  generateSqlPreview,
  summarizeRuleLogic,
} from '../../utils/ruleEngine';
import { RuleDesignerDrawer } from './RuleDesignerDrawer';

interface RuleStudioPanelProps {
  modelKey: ModelKey;
  currentModel: ModelMeta;
  activeEntity: EntityMeta;
  rules: BusinessRule[];
  onUpdateRules: (rules: BusinessRule[]) => void;
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
  currentVersion?: MdmVersion;
  onOpenValidation?: (req: ValidationLaunchRequest) => void;
}

export const RuleStudioPanel: React.FC<RuleStudioPanelProps> = ({
  modelKey,
  currentModel,
  activeEntity,
  rules,
  onUpdateRules,
  dataMap,
  currentVersion,
  onOpenValidation,
}) => {
  // 过滤控制状态
  const [scopeFilter, setScopeFilter] = useState<'current' | 'all'>('current');
  const [dimensionFilter, setDimensionFilter] = useState<'all' | RuleQualityDimension>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Published' | 'Draft' | 'Disabled'>('all');
  const [granularityFilter, setGranularityFilter] = useState<'all' | RuleGranularity>('all');

  // 规则设计器抽屉状态
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<BusinessRule | null>(null);
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit' | 'ai'>('create');
  const [drawerInitialPattern, setDrawerInitialPattern] = useState<RulePattern | undefined>(undefined);

  // 规则试跑沙箱状态
  const entityMembers = useMemo(() => {
    return (dataMap[modelKey]?.[activeEntity.key] || []).filter((m) => !m.isDeleted);
  }, [dataMap, modelKey, activeEntity.key]);

  const [sandboxSelectedMemberCode, setSandboxSelectedMemberCode] = useState<string>(
    entityMembers[0]?.Code || ''
  );

  useEffect(() => {
    if (entityMembers.length > 0 && !entityMembers.some((m) => m.Code === sandboxSelectedMemberCode)) {
      setSandboxSelectedMemberCode(entityMembers[0].Code);
      setSandboxResults(null);
    }
  }, [entityMembers, sandboxSelectedMemberCode]);

  const [sandboxResults, setSandboxResults] = useState<{
    member: MemberRecord;
    evaluatedCount: number;
    issues: ReturnType<typeof evaluateMemberRules>;
    autoFillChanges: AutoFillChange[];
  } | null>(null);

  // 自动提取 L1 元数据固有约束基线（只读）
  const l1Baseline = useMemo(() => {
    const attrs = activeEntity.attributes || [];
    const primaryKeys = attrs.filter((a) => a.isPrimaryKey).map((a) => `${a.label}(${a.name})`);
    const uniqueAttrs = attrs.filter((a) => a.isUnique && !a.isPrimaryKey).map((a) => `${a.label}(${a.name})`);
    const requiredAttrs = attrs.filter((a) => a.required && !a.isPrimaryKey).map((a) => `${a.label}(${a.name})`);
    const domainRefs = attrs
      .filter((a) => a.kind === 'domain' && a.domainEntity)
      .map((a) => `${a.label} → ${a.domainEntity}`);
    const typeConstraints = attrs
      .filter((a) => a.length || a.precision !== undefined)
      .map((a) =>
        a.precision !== undefined
          ? `${a.name}: Number(${a.precision}位小数)`
          : `${a.name}: ${a.dataType}(${a.length})`
      );
    return { primaryKeys, uniqueAttrs, requiredAttrs, domainRefs, typeConstraints };
  }, [activeEntity]);

  // 规则筛选
  const filteredRules = useMemo(() => {
    return rules.filter((r) => {
      if (r.modelKey !== modelKey) return false;
      if (scopeFilter === 'current' && r.entityKey !== activeEntity.key) return false;
      if (dimensionFilter !== 'all' && detectRuleDimension(r) !== dimensionFilter) return false;
      if (statusFilter !== 'all' && (r.status || (r.enabled ? 'Published' : 'Disabled')) !== statusFilter) return false;
      if (granularityFilter !== 'all' && detectRuleGranularity(r) !== granularityFilter) return false;
      return true;
    });
  }, [rules, modelKey, scopeFilter, activeEntity.key, dimensionFilter, statusFilter, granularityFilter]);

  const modelRules = rules.filter((rule) => rule.modelKey === modelKey);
  const entityRules = modelRules.filter((rule) => rule.entityKey === activeEntity.key);
  const scopedRules = scopeFilter === 'current' ? entityRules : modelRules;
  const violationCount = filteredRules.reduce((count, rule) => count + (rule.violationCount || 0), 0);
  const findEntity = (rule: BusinessRule) => currentModel.entities.find((e) => e.key === rule.entityKey);
  const ruleEntity = editingRule ? findEntity(editingRule) : activeEntity;

  // 打开创建（支持指定四模式入口）
  const handleOpenCreate = (mode: 'create' | 'ai' = 'create', presetPattern?: RulePattern) => {
    setEditingRule(null);
    setDrawerMode(mode);
    setDrawerInitialPattern(presetPattern);
    setDrawerOpen(true);
  };

  // 打开编辑
  const handleOpenEdit = (rule: BusinessRule) => {
    setEditingRule(rule);
    setDrawerMode('edit');
    setDrawerInitialPattern(undefined);
    setDrawerOpen(true);
  };

  // 复制规则
  const handleCloneRule = (rule: BusinessRule) => {
    const cloned: BusinessRule = {
      ...rule,
      id: `BR-${modelKey.slice(0, 3).toUpperCase()}-${String(Date.now()).slice(-3)}`,
      name: `${rule.name} (副本)`,
      status: 'Draft',
      enabled: false,
      priority: (rule.priority || 1) + 1,
    };
    onUpdateRules([cloned, ...rules]);
    message.success(`已复制为草稿规则「${cloned.name}」`);
  };

  // 删除规则
  const handleDeleteRule = (ruleId: string) => {
    const target = rules.find((r) => r.id === ruleId);
    onUpdateRules(rules.filter((r) => r.id !== ruleId));
    message.success(`已删除规则「${target?.name || ruleId}」`);
  };

  // 切换启用/禁用
  const handleToggleEnabled = (rule: BusinessRule, enabled: boolean) => {
    const nextStatus = enabled ? 'Published' : 'Disabled';
    const updated = rules.map((r) => (r.id === rule.id ? { ...r, enabled, status: nextStatus as any } : r));
    onUpdateRules(updated);
    message.success(`规则「${rule.name}」已${enabled ? '启用并发布' : '禁用'}`);
  };

  // 发布动作（含影响面 Dry-run 试算预检）
  const handlePublishWithDryRun = (rule: BusinessRule) => {
    const targetEntity = findEntity(rule);
    if (!targetEntity) return;
    const ruleToTest: BusinessRule = { ...rule, enabled: true, status: 'Published' };
    const members = (dataMap[modelKey]?.[rule.entityKey] || []).filter((m) => !m.isDeleted);
    const pattern = detectRulePattern(ruleToTest);
    let impactCount = 0;

    members.forEach((m) => {
      if (pattern === 'AUTO_FILL') {
        const { appliedChanges } = applyAutoFillRules(m, [ruleToTest], targetEntity, dataMap, modelKey, currentModel);
        if (appliedChanges.length > 0) impactCount++;
      } else {
        const issues = evaluateMemberRules(m, [ruleToTest], targetEntity, dataMap, modelKey, currentModel);
        if (issues.length > 0) impactCount++;
      }
    });

    Modal.confirm({
      title: '确认发布规则？',
      icon: <SafetyCertificateOutlined className="text-blue-500" />,
      width: 540,
      content: (
        <div className="py-2 text-xs">
          <p>
            即将发布规则：<strong>{rule.name}</strong>{' '}
            <span>{PATTERN_META[pattern].shortLabel}</span>
          </p>
          <div className="bg-slate-50 p-2.5 rounded border border-slate-200 mb-2">
            <div>
              目标实体有效成员总数（已排除软删除）：<strong>{members.length}</strong> 条
            </div>
            <div className="mt-1">
              影响面试算结果：
              {impactCount > 0 ? (
                <span className={pattern === 'AUTO_FILL' ? 'text-blue-600 font-bold' : 'text-amber-600 font-bold'}>
                  {pattern === 'AUTO_FILL'
                    ? `预计将自动补齐/清洗 ${impactCount} 条存量成员`
                    : `存量有 ${impactCount} 条数据不满足该规则`}
                </span>
              ) : (
                <span className="text-emerald-600 font-bold">存量数据全部满足，无冲突</span>
              )}
            </div>
          </div>
          <p className="text-gray-500 mb-0">
            确认发布后，该规则将立即在单条保存、批量导入与全量扫描中生效。
          </p>
        </div>
      ),
      okText: '确认发布',
      cancelText: '取消',
      onOk: () => {
        const updated = rules.map((r) =>
          r.id === rule.id
            ? { ...r, enabled: true, status: 'Published' as const, violationCount: impactCount }
            : r
        );
        onUpdateRules(updated);
        message.success(`规则「${rule.name}」已发布`);
      },
    });
  };

  // 与浏览器和版本管理共用校验入口，避免重复实现写回和只读策略。
  const handleScanAllEntityMembers = () => {
    if (!currentVersion || currentVersion.modelKey !== modelKey) return;
    onOpenValidation?.({
      scope: 'ENTITY', modelKey, version: currentVersion,
      entityKey: activeEntity.key, triggerSource: 'RULE_STUDIO',
    });
  };
  // 运行沙箱试跑
  const handleRunSandbox = () => {
    const targetMember = entityMembers.find((m) => m.Code === sandboxSelectedMemberCode) || entityMembers[0];
    if (!targetMember) {
      message.warning('当前实体暂无可测试的有效成员');
      return;
    }

    const targetRules = rules.filter(
      (r) => r.modelKey === modelKey && r.entityKey === activeEntity.key && r.enabled && r.status !== 'Draft'
    );
    const { updatedRecord, appliedChanges } = applyAutoFillRules(
      targetMember,
      targetRules,
      activeEntity,
      dataMap,
      modelKey,
      currentModel
    );
    const issues = evaluateMemberRules(updatedRecord, targetRules, activeEntity, dataMap, modelKey, currentModel);

    setSandboxResults({
      member: targetMember,
      evaluatedCount: targetRules.length,
      issues,
      autoFillChanges: appliedChanges,
    });
  };

  const columns: ColumnsType<BusinessRule> = [
    {
      title: '优先级', dataIndex: 'priority', width: 82,
      sorter: (a, b) => (a.priority ?? 99) - (b.priority ?? 99),
      render: (value) => <span className="font-mono">{value ?? '—'}</span>,
    },
    {
      title: '规则名称 / 编码', key: 'name',
      render: (_, rule) => (
        <div>
          <div className="truncate font-medium" title={rule.name}>{rule.name}</div>
          <div className="truncate text-xs text-gray-600" title={rule.id}>
            {scopeFilter === 'all' && `${findEntity(rule)?.cnName.split(' (')[0] || rule.entityKey} · `}
            <code>{rule.id}</code>
          </div>
        </div>
      ),
    },
    {
      title: '维度 / 类型', key: 'pattern', width: 125,
      render: (_, rule) => {
        const pattern = PATTERN_META[detectRulePattern(rule)];
        return (
          <Tooltip title={pattern.desc}>
            <div>{DIMENSION_META[detectRuleDimension(rule)].shortLabel}
              <div className="text-xs text-gray-600">{pattern.shortLabel}</div>
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: '处理方式', key: 'action', width: 96,
      render: (_, rule) => {
        const level = detectRuleGranularity(rule);
        const fill = detectRulePattern(rule) === 'AUTO_FILL' || rule.actionType === 'SET_DEFAULT';
        return (
          <div>
            {fill ? '自动补齐' : rule.actionType === 'WARN' ? '告警' : '阻断'}
            <div className="text-xs text-gray-600">{level === 'cross-entity' ? '跨实体' : level === 'cross-attribute' ? '跨属性' : '单属性'}</div>
          </div>
        );
      },
    },
    {
      title: '存量违规', key: 'count', width: 94, align: 'right',
      sorter: (a, b) => (a.violationCount ?? 0) - (b.violationCount ?? 0),
      render: (_, r) => <span style={{ color: r.violationCount ? 'var(--mdm-warning)' : 'var(--mdm-text-secondary)' }}>{r.violationCount ?? '—'}</span>,
    },
    {
      title: '状态', key: 'status', width: 84, align: 'center',
      render: (_, r) => r.status === 'Draft' ? <span className="text-gray-600">草稿</span> : (
        <Switch className="mdm-status-switch" size="small" checked={r.enabled} checkedChildren="启用" unCheckedChildren="禁用"
          onChange={(checked) => handleToggleEnabled(r, checked)} />
      ),
    },
    {
      title: '操作', key: 'actions', width: 108, fixed: 'right',
      render: (_, r) => (
        <Space size={4}>
          <Button type="link" size="small" disabled={!findEntity(r)} onClick={() => handleOpenEdit(r)}>编辑</Button>
          <MoreActions items={[
            r.status === 'Draft' ? { key: 'publish', label: '预检并发布', disabled: !findEntity(r), onClick: () => handlePublishWithDryRun(r) } : null,
            { key: 'copy', label: '复制为草稿', onClick: () => handleCloneRule(r) },
            { type: 'divider' },
            { key: 'remove', label: '删除规则', danger: true, onClick: () =>
              confirmRemoval(`删除规则「${r.name}」？`, '删除后无法恢复，已保存的成员不会改变。', () => handleDeleteRule(r.id)) },
          ]} />
        </Space>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Radio.Group size="small" value={scopeFilter} onChange={(e) => setScopeFilter(e.target.value)}>
          <Radio.Button value="current">当前实体 ({entityRules.length})</Radio.Button>
          <Radio.Button value="all">全部实体 ({modelRules.length})</Radio.Button>
        </Radio.Group>
        <Space>
          <Tooltip title={`校验「${activeEntity.cnName}」的全部有效成员，不受列表筛选影响`}>
            <Button icon={<ReloadOutlined />} disabled={!onOpenValidation || currentVersion?.modelKey !== modelKey} onClick={handleScanAllEntityMembers}>
              {currentVersion?.status === 'Committed' ? '只读试跑' : '校验当前实体'}
            </Button>
          </Tooltip>
          <Button onClick={() => handleOpenCreate('ai')}>按描述编写</Button>
          <Dropdown trigger={['click']} menu={{ items: (Object.keys(PATTERN_META) as RulePattern[]).map((pk) => ({
            key: pk, label: PATTERN_META[pk].shortLabel, title: PATTERN_META[pk].desc,
            onClick: () => handleOpenCreate('create', pk),
          })) }}>
            <Button type="primary" icon={<PlusOutlined />}>新建规则 <DownOutlined /></Button>
          </Dropdown>
        </Space>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Select aria-label="质量维度" style={{ width: 166 }} value={dimensionFilter} onChange={setDimensionFilter}
          options={[
            { label: '全部质量维度', value: 'all' },
            ...(Object.keys(DIMENSION_META) as RuleQualityDimension[]).map((key) => ({
              label: `${DIMENSION_META[key].shortLabel} (${scopedRules.filter((r) => detectRuleDimension(r) === key).length})`, value: key,
            })),
          ]} />
        <Select aria-label="规则状态" style={{ width: 122 }} value={statusFilter} onChange={setStatusFilter}
          options={[
            { label: '全部状态', value: 'all' }, { label: '已启用', value: 'Published' },
            { label: '草稿', value: 'Draft' }, { label: '已禁用', value: 'Disabled' },
          ]} />
        <Select aria-label="规则范围" style={{ width: 128 }} value={granularityFilter} onChange={setGranularityFilter}
          options={[
            { label: '全部范围', value: 'all' }, { label: '单属性', value: 'single-attribute' },
            { label: '跨属性', value: 'cross-attribute' }, { label: '跨实体', value: 'cross-entity' },
          ]} />
        <span className="ml-auto text-xs text-gray-600">{filteredRules.length} 条规则 · 存量违规 {violationCount} 项</span>
      </div>

      {/* 2. L1 属性元数据固有约束 + L2 系统结构守卫（只读基线折叠栏） */}
      <Collapse
        size="small"
        className="bg-white border-slate-200"
        items={[
          {
            key: 'l1-l2-baseline',
            label: `内置约束（只读） · ${activeEntity.cnName.split(' (')[0]}`,
            children: (
              <Descriptions size="small" column={1}>
                {[
                  ['主键', l1Baseline.primaryKeys], ['单列唯一', l1Baseline.uniqueAttrs],
                  ['必填', l1Baseline.requiredAttrs], ['域引用', l1Baseline.domainRefs],
                  ['类型限制', l1Baseline.typeConstraints],
                ].map(([label, values]: [string, string[]]) => (
                  <Descriptions.Item key={label} label={label}>{values.join('、') || '—'}</Descriptions.Item>
                ))}
                <Descriptions.Item label="系统约束">
                  层级禁止循环引用；集合成员权重范围为 0 到 1；按版本和软删除状态隔离引用。
                </Descriptions.Item>
              </Descriptions>
            ),
          },
        ]}
      />

      {/* 3. 中间规则多维列表（支持行展开同源三视图） */}
      <Table
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={filteredRules}
        columns={columns}
        scroll={{ x: 815 }}
        expandable={{
          expandedRowRender: (record) => {
            const sqlPreview = generateSqlPreview(record, findEntity(record) || activeEntity, currentModel);
            const astJson = compileRuleToJsonLogic(record);
            const pattern = detectRulePattern(record);
            const dim = detectRuleDimension(record);

            return (
              <div className="p-2">
                <Row gutter={16}>
                  <Col span={10}>
                    <div className="text-xs font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
                      <FileSearchOutlined className="text-blue-500" />
                      <span>规则详情</span>
                    </div>
                    <Descriptions size="small" column={1} bordered className="bg-white text-xs">
                      <Descriptions.Item label="维度 / 模式">
                        <Space size={4}>
                          {DIMENSION_META[dim].shortLabel} · {PATTERN_META[pattern].shortLabel}
                        </Space>
                      </Descriptions.Item>
                      <Descriptions.Item label="业务逻辑">
                        <span className="text-blue-700 font-medium">{summarizeRuleLogic(record)}</span>
                      </Descriptions.Item>
                      <Descriptions.Item label="作用目标">
                        <strong>
                          {pattern === 'UNIQUENESS_CHECK'
                            ? record.uniquenessConfig?.fields.join(' + ')
                            : record.actionFields?.length
                              ? record.actionFields.join(', ')
                              : record.actionField}
                        </strong>
                      </Descriptions.Item>
                      <Descriptions.Item label="提示文案">
                        <span className={pattern === 'AUTO_FILL' ? 'text-emerald-700' : 'text-rose-600'}>
                          {record.actionMessage}
                        </span>
                      </Descriptions.Item>
                    </Descriptions>
                  </Col>

                  <Col span={14}>
                    <Tabs
                      size="small"
                      defaultActiveKey="jsonLogic"
                      items={[
                        {
                          key: 'jsonLogic',
                          label: 'JSON Logic',
                          children: (
                            <div className="relative">
                              <pre className="bg-slate-900 text-slate-100 p-2.5 rounded font-mono text-xs overflow-x-auto max-h-44 m-0">
                                {JSON.stringify(astJson, null, 2)}
                              </pre>
                              <Button
                                size="small"
                                type="text"
                                icon={<CopyOutlined />}
                                className="absolute top-1.5 right-1.5 text-gray-400 hover:text-white"
                                onClick={() => {
                                  navigator.clipboard.writeText(JSON.stringify(astJson, null, 2));
                                  message.success('已复制 JSON Logic AST');
                                }}
                              />
                            </div>
                          ),
                        },
                        {
                          key: 'sqlPushdown',
                          label: 'SQL 预览',
                          children: (
                            <div className="relative">
                              <pre className="bg-slate-900 text-emerald-400 p-2.5 rounded font-mono text-xs overflow-x-auto max-h-44 m-0">
                                {sqlPreview}
                              </pre>
                              <Button
                                size="small"
                                type="text"
                                icon={<CopyOutlined />}
                                className="absolute top-1.5 right-1.5 text-gray-400 hover:text-white"
                                onClick={() => {
                                  navigator.clipboard.writeText(sqlPreview);
                                  message.success('已复制下推 SQL');
                                }}
                              />
                            </div>
                          ),
                        },
                      ]}
                    />
                  </Col>
                </Row>
              </div>
            );
          },
        }}
      />

      {/* 4. 底部规则试跑沙箱 (Rule Sandbox) */}
      <FormSection title={`成员试跑 · ${activeEntity.cnName.split(' (')[0]}`}>
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs text-gray-600">成员</span>
          <Select
            showSearch
            style={{ width: 360 }}
            size="small"
            placeholder="搜索成员编码或名称..."
            value={sandboxSelectedMemberCode}
            onChange={(val) => { setSandboxSelectedMemberCode(val); setSandboxResults(null); }}
            options={entityMembers.map((m) => ({
              label: `${m.Code} - ${m.Name} [${m.$ValidationStatus$ || '验证成功'}]`,
              value: m.Code,
            }))}
            filterOption={(input, option) =>
              (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
          />
          <Button size="small" icon={<PlayCircleOutlined />} onClick={handleRunSandbox} disabled={!entityMembers.length}>
            试跑已启用规则
          </Button>
        </div>

        {sandboxResults && (
          <div className="mt-3 pt-3 border-t border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-700">
                试跑诊断：成员 <code>{sandboxResults.member.Code} ({sandboxResults.member.Name})</code>，共评估{' '}
                {sandboxResults.evaluatedCount} 条已生效规则
              </span>
              <Space size={6}>
                {sandboxResults.autoFillChanges.length > 0 && (
                  <Tag color="green">自动补齐/清洗 {sandboxResults.autoFillChanges.length} 项</Tag>
                )}
                {sandboxResults.issues.length === 0 ? (
                  <Tag color="success" icon={<CheckCircleOutlined />}>
                    全部校验通过
                  </Tag>
                ) : (
                  <Tag color="error" icon={<CloseCircleOutlined />}>
                    触发 {sandboxResults.issues.length} 条违规/告警
                  </Tag>
                )}
              </Space>
            </div>

            {sandboxResults.autoFillChanges.length > 0 && (
              <div className="mb-2 flex flex-col gap-1">
                {sandboxResults.autoFillChanges.map((chg, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2 rounded bg-emerald-50 border border-emerald-200 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Tag color="success" className="m-0">自动清洗</Tag>
                      <span className="font-semibold">{chg.ruleName}</span>
                    </div>
                    <span className="font-mono text-xs text-emerald-800">
                      {chg.field}: "{String(chg.oldValue ?? '(空)')}" → "{String(chg.newValue)}"
                    </span>
                  </div>
                ))}
              </div>
            )}

            {sandboxResults.issues.length === 0 ? (
              <Alert
                type="success"
                showIcon
                message="该成员完全满足当前实体的全部已生效业务规则，无阻断与建议告警。"
              />
            ) : (
              <div className="flex flex-col gap-1.5">
                {sandboxResults.issues.map((iss, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between p-2 rounded border text-xs ${
                      iss.severity === 'BLOCK'
                        ? 'bg-rose-50/70 border-rose-200'
                        : 'bg-amber-50/70 border-amber-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Tag color={iss.severity === 'BLOCK' ? 'red' : 'warning'} className="m-0">
                        {iss.severity === 'BLOCK' ? '阻断 BLOCK' : '告警 WARN'}
                      </Tag>
                      <Tag color={DIMENSION_META[iss.dimension]?.color} className="m-0">
                        {DIMENSION_META[iss.dimension]?.shortLabel}
                      </Tag>
                      <span className="font-semibold">{iss.ruleName}</span>
                      <span className={iss.severity === 'BLOCK' ? 'text-rose-700' : 'text-amber-800'}>
                        {iss.message}
                      </span>
                    </div>
                    <div className="text-xs text-gray-500 font-mono">
                      字段: {iss.field} = {String(iss.currentValue ?? '(空)')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </FormSection>

      {/* 5. 四模式规则设计器抽屉 */}
      <RuleDesignerDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        mode={drawerMode}
        initialRule={editingRule}
        initialPattern={drawerInitialPattern}
        modelKey={modelKey}
        currentModel={currentModel}
        activeEntity={ruleEntity || activeEntity}
        rules={rules}
        onSaveRule={(savedRule, publishImmediately) => {
          let updatedList: BusinessRule[];
          if (editingRule) {
            updatedList = rules.map((r) => (r.id === savedRule.id ? savedRule : r));
          } else {
            updatedList = [savedRule, ...rules];
          }
          onUpdateRules(updatedList);
          setDrawerOpen(false);
          message.success(
            publishImmediately
              ? `已发布规则「${savedRule.name}」`
              : `规则「${savedRule.name}」已保存为草稿`
          );
        }}
        dataMap={dataMap}
      />
    </div>
  );
};
