import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Collapse,
  Descriptions,
  Divider,
  Dropdown,
  Modal,
  Popconfirm,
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
  ApartmentOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  FileSearchOutlined,
  LockOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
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
  onUpdateDataMap?: React.Dispatch<React.SetStateAction<Record<string, Record<string, MemberRecord[]>>>>;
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
  onUpdateDataMap,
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
  const [isScanning, setIsScanning] = useState(false);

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
      if (statusFilter !== 'all' && (r.status || 'Published') !== statusFilter) return false;
      if (granularityFilter !== 'all' && detectRuleGranularity(r) !== granularityFilter) return false;
      return true;
    });
  }, [rules, modelKey, scopeFilter, activeEntity.key, dimensionFilter, statusFilter, granularityFilter]);

  // 4+1 质量维度与状态统计
  const stats = useMemo(() => {
    const currentEntityRules = rules.filter((r) => r.modelKey === modelKey && r.entityKey === activeEntity.key);
    const byDim: Record<RuleQualityDimension, number> = {
      uniqueness: 0,
      completeness: 0,
      validity: 0,
      accuracy: 0,
      auto_fill: 0,
    };
    let totalViolations = 0;
    currentEntityRules.forEach((r) => {
      byDim[detectRuleDimension(r)]++;
      totalViolations += r.violationCount || 0;
    });
    const activeCount = currentEntityRules.filter((r) => r.enabled && r.status !== 'Draft').length;
    const draftCount = currentEntityRules.filter((r) => r.status === 'Draft').length;
    return {
      total: currentEntityRules.length,
      byDim,
      activeCount,
      draftCount,
      totalViolations,
    };
  }, [rules, modelKey, activeEntity.key]);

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
    const ruleToTest: BusinessRule = { ...rule, enabled: true, status: 'Published' };
    const members = (dataMap[modelKey]?.[rule.entityKey] || []).filter((m) => !m.isDeleted);
    const pattern = detectRulePattern(ruleToTest);
    let impactCount = 0;

    members.forEach((m) => {
      if (pattern === 'AUTO_FILL') {
        const { appliedChanges } = applyAutoFillRules(m, [ruleToTest], activeEntity, dataMap, modelKey, currentModel);
        if (appliedChanges.length > 0) impactCount++;
      } else {
        const issues = evaluateMemberRules(m, [ruleToTest], activeEntity, dataMap, modelKey, currentModel);
        if (issues.length > 0) impactCount++;
      }
    });

    Modal.confirm({
      title: '规则发布预检确认 (MDS Dry-run 存量影响面检测)',
      icon: <SafetyCertificateOutlined className="text-blue-500" />,
      width: 540,
      content: (
        <div className="py-2 text-xs">
          <p>
            即将发布规则：<strong>{rule.name}</strong>{' '}
            <Tag color={PATTERN_META[pattern].color}>{PATTERN_META[pattern].code}</Tag>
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
      okText: '确认正式发布',
      cancelText: '取消',
      onOk: () => {
        const updated = rules.map((r) =>
          r.id === rule.id
            ? { ...r, enabled: true, status: 'Published' as const, violationCount: impactCount }
            : r
        );
        onUpdateRules(updated);
        message.success(`规则「${rule.name}」已成功发布生效！`);
      },
    });
  };

  // 全实体存量规则扫描（优先拉起统一校验工作台抽屉，支持 L1+L3 全覆盖与下钻修复）
  const handleScanAllEntityMembers = () => {
    if (onOpenValidation && currentVersion) {
      onOpenValidation({
        scope: 'ENTITY',
        modelKey,
        version: currentVersion,
        entityKey: activeEntity.key,
        triggerSource: 'RULE_STUDIO',
      });
      return;
    }
    if (!onUpdateDataMap) {
      message.info('全实体扫描完成');
      return;
    }
    setIsScanning(true);
    setTimeout(() => {
      const activeRules = rules.filter(
        (r) => r.modelKey === modelKey && r.entityKey === activeEntity.key && r.enabled && r.status !== 'Draft'
      );
      const members = dataMap[modelKey]?.[activeEntity.key] || [];
      const ruleHitCounts: Record<string, number> = {};

      let failedMembers = 0;
      let warnMembers = 0;
      let autoCleanedCount = 0;

      const updatedMembers = members.map((m) => {
        if (m.isDeleted) return m;
        const { updatedRecord, appliedChanges } = applyAutoFillRules(m, activeRules, activeEntity, dataMap, modelKey, currentModel);
        if (appliedChanges.length > 0) autoCleanedCount++;

        const issues = evaluateMemberRules(updatedRecord, activeRules, activeEntity, dataMap, modelKey, currentModel);
        issues.forEach((iss) => {
          ruleHitCounts[iss.ruleId] = (ruleHitCounts[iss.ruleId] || 0) + 1;
        });

        const blockIssues = issues.filter((i) => i.severity === 'BLOCK');
        const warnIssues = issues.filter((i) => i.severity === 'WARN');

        let statusStr = '验证成功';
        if (blockIssues.length > 0) {
          statusStr = '校验失败';
          failedMembers++;
        } else if (warnIssues.length > 0) {
          statusStr = '存在业务规则告警';
          warnMembers++;
        }

        return {
          ...updatedRecord,
          $ValidationStatus$: statusStr,
          $ValidationIssues$: issues,
        };
      });

      onUpdateDataMap((prev) => ({
        ...prev,
        [modelKey]: {
          ...prev[modelKey],
          [activeEntity.key]: updatedMembers,
        },
      }));

      // 回写各规则最新存量违规计数
      onUpdateRules(
        rules.map((r) =>
          r.modelKey === modelKey && r.entityKey === activeEntity.key
            ? { ...r, violationCount: ruleHitCounts[r.id] || 0 }
            : r
        )
      );

      const activeTotal = members.filter((m) => !m.isDeleted).length;
      setIsScanning(false);
      Modal.info({
        title: '实体规则全量扫描完成 (通道 B 集合扫描模拟)',
        content: (
          <div className="py-2 text-xs">
            <p>
              已针对实体 <strong>{activeEntity.cnName}</strong>（有效成员 {activeTotal} 条）执行全部{' '}
              {activeRules.length} 条已发布规则：
            </p>
            <ul className="list-disc pl-5 text-gray-700 space-y-1">
              <li>
                校验通过：<span className="text-emerald-600 font-bold">{activeTotal - failedMembers - warnMembers}</span> 条
              </li>
              <li>
                校验失败（硬阻断）：<span className="text-rose-600 font-bold">{failedMembers}</span> 条
              </li>
              <li>
                存在业务告警：<span className="text-amber-600 font-bold">{warnMembers}</span> 条
              </li>
              <li>
                模式 D 自动补齐/清洗：<span className="text-blue-600 font-bold">{autoCleanedCount}</span> 条
              </li>
            </ul>
            <p className="text-gray-500 mt-2 mb-0">
              最新状态、问题台账与规则存量违规计数均已同步刷新，可前往主数据浏览器下钻定位与修复。
            </p>
          </div>
        ),
      });
    }, 350);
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

  // 表格列定义（对齐 v2 多维台账）
  const columns: ColumnsType<BusinessRule> = [
    {
      title: '优先级',
      dataIndex: 'priority',
      key: 'priority',
      width: 68,
      align: 'center',
      sorter: (a, b) => (a.priority || 99) - (b.priority || 99),
      render: (p) => <Tag color="geekblue" className="font-mono font-semibold m-0">P{p}</Tag>,
    },
    {
      title: '规则名称 / 编码',
      key: 'name',
      width: 215,
      render: (_, r) => (
        <div>
          <div className="font-medium text-xs text-gray-900 leading-snug">{r.name}</div>
          <div className="text-[11px] text-gray-400 font-mono mt-0.5 flex items-center gap-1.5">
            <span>{r.id}</span>
            {(r.violationCount ?? 0) > 0 && (
              <Tag color="red" className="text-[10px] leading-tight px-1 py-0 m-0">
                存量违规 {r.violationCount}
              </Tag>
            )}
          </div>
        </div>
      ),
    },
    {
      title: '质量维度',
      key: 'dimension',
      width: 96,
      render: (_, r) => {
        const d = detectRuleDimension(r);
        const meta = DIMENSION_META[d];
        return <Tag color={meta.color} className="text-[11px] m-0">{meta.shortLabel}</Tag>;
      },
    },
    {
      title: '配置模式',
      key: 'pattern',
      width: 118,
      render: (_, r) => {
        const p = detectRulePattern(r);
        const meta = PATTERN_META[p];
        return (
          <Tooltip title={meta.desc}>
            <Tag color={meta.color} className="text-[11px] m-0">
              {meta.code} · {meta.shortLabel}
            </Tag>
          </Tooltip>
        );
      },
    },
    {
      title: '颗粒度',
      key: 'granularity',
      width: 95,
      render: (_, r) => {
        const gran = detectRuleGranularity(r);
        if (gran === 'cross-entity') {
          return <Tag color="purple" icon={<ApartmentOutlined />} className="text-[11px] m-0">跨实体</Tag>;
        }
        if (gran === 'cross-attribute') {
          return <Tag color="cyan" className="text-[11px] m-0">跨属性</Tag>;
        }
        return <Tag color="blue" className="text-[11px] m-0">单属性</Tag>;
      },
    },
    {
      title: '动作级别',
      key: 'actionType',
      width: 92,
      render: (_, r) => {
        const p = detectRulePattern(r);
        if (p === 'AUTO_FILL' || r.actionType === 'SET_DEFAULT') {
          return <Tag color="success" className="text-[11px] m-0">自动补齐</Tag>;
        }
        if (r.actionType === 'WARN') {
          return <Tag color="warning" className="text-[11px] m-0">告警 WARN</Tag>;
        }
        return <Tag color="error" className="text-[11px] m-0">阻断 BLOCK</Tag>;
      },
    },
    {
      title: '规则逻辑摘要',
      key: 'summary',
      ellipsis: true,
      render: (_, r) => (
        <Tooltip title={summarizeRuleLogic(r)}>
          <span className="text-xs text-slate-700">{summarizeRuleLogic(r)}</span>
        </Tooltip>
      ),
    },
    {
      title: '状态',
      key: 'status',
      width: 82,
      align: 'center',
      render: (_, r) => {
        const status = r.status || (r.enabled ? 'Published' : 'Disabled');
        if (status === 'Draft') {
          return <Badge status="warning" text={<span className="text-xs text-amber-600">草稿</span>} />;
        }
        if (status === 'Disabled') {
          return <Badge status="default" text={<span className="text-xs text-gray-400">禁用</span>} />;
        }
        return <Badge status="success" text={<span className="text-xs text-emerald-600 font-medium">生效</span>} />;
      },
    },
    {
      title: '启用',
      key: 'enabled',
      width: 55,
      align: 'center',
      render: (_, r) => (
        <Switch
          size="small"
          checked={r.enabled && r.status !== 'Draft'}
          disabled={r.status === 'Draft'}
          onChange={(checked) => handleToggleEnabled(r, checked)}
        />
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 145,
      render: (_, r) => (
        <Space size={2}>
          <Tooltip title="编辑规则">
            <Button type="text" size="small" icon={<EditOutlined />} onClick={() => handleOpenEdit(r)} />
          </Tooltip>
          {r.status === 'Draft' && (
            <Tooltip title="试算并发布">
              <Button
                type="text"
                size="small"
                className="text-emerald-600 font-semibold px-1"
                icon={<ThunderboltOutlined />}
                onClick={() => handlePublishWithDryRun(r)}
              >
                发布
              </Button>
            </Tooltip>
          )}
          <Tooltip title="复制为草稿">
            <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => handleCloneRule(r)} />
          </Tooltip>
          <Popconfirm
            title="确认删除该业务规则？"
            description="删除后不可恢复，已保存成员不受直接影响。"
            onConfirm={() => handleDeleteRule(r.id)}
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
          >
            <Button type="text" size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* 1. 顶部统计与多维控制栏 */}
      <div className="bg-slate-50/80 p-3 rounded-lg border border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Radio.Group
              size="small"
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value)}
              buttonStyle="solid"
            >
              <Radio.Button value="current">当前实体 ({stats.total})</Radio.Button>
              <Radio.Button value="all">
                全模型 ({rules.filter((r) => r.modelKey === modelKey).length})
              </Radio.Button>
            </Radio.Group>

            <Divider type="vertical" className="mx-0.5" />

            <Select
              size="small"
              style={{ width: 128 }}
              value={dimensionFilter}
              onChange={(val) => setDimensionFilter(val)}
              options={[
                { label: '全部质量维度', value: 'all' },
                ...(Object.keys(DIMENSION_META) as RuleQualityDimension[]).map((k) => ({
                  label: DIMENSION_META[k].shortLabel,
                  value: k,
                })),
              ]}
            />

            <Select
              size="small"
              style={{ width: 112 }}
              value={statusFilter}
              onChange={(val) => setStatusFilter(val)}
              options={[
                { label: '全部状态', value: 'all' },
                { label: '已生效', value: 'Published' },
                { label: '草稿', value: 'Draft' },
                { label: '已禁用', value: 'Disabled' },
              ]}
            />

            <Select
              size="small"
              style={{ width: 112 }}
              value={granularityFilter}
              onChange={(val) => setGranularityFilter(val)}
              options={[
                { label: '全部颗粒度', value: 'all' },
                { label: '单属性校验', value: 'single-attribute' },
                { label: '跨属性校验', value: 'cross-attribute' },
                { label: '跨实体校验', value: 'cross-entity' },
              ]}
            />
          </div>

          <Space size={6}>
            <Tooltip
              title={
                currentVersion
                  ? `针对版本「${currentVersion.name} (${currentVersion.status})」运行本实体全部 L1+L3 校验规则`
                  : '对当前实体全量有效成员执行规则扫描'
              }
            >
              <Button
                size="small"
                icon={<ReloadOutlined spin={isScanning} />}
                onClick={handleScanAllEntityMembers}
              >
                全实体规则扫描
              </Button>
            </Tooltip>
            <Button
              size="small"
              icon={<RobotOutlined />}
              className="bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100"
              onClick={() => handleOpenCreate('ai')}
            >
              AI 智能编写规则
            </Button>
            <Dropdown
              menu={{
                items: (Object.keys(PATTERN_META) as RulePattern[]).map((pk) => ({
                  key: pk,
                  label: (
                    <div className="py-0.5">
                      <div className="text-xs font-semibold">{PATTERN_META[pk].label}</div>
                      <div className="text-[11px] text-gray-400">{PATTERN_META[pk].desc}</div>
                    </div>
                  ),
                  onClick: () => handleOpenCreate('create', pk),
                })),
              }}
            >
              <Button type="primary" size="small" icon={<PlusOutlined />}>
                新建业务规则 <DownOutlined className="text-[10px]" />
              </Button>
            </Dropdown>
          </Space>
        </div>

        {/* 4+1 质量维度看板 */}
        <div className="mt-2.5 pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
          <div className="flex items-center gap-3.5 flex-wrap">
            <span>
              规则看板（<strong>{activeEntity.cnName.split(' (')[0]}</strong>）：
            </span>
            <span>
              唯一性 <strong className="text-pink-600">{stats.byDim.uniqueness}</strong>
            </span>
            <span>
              完整性 <strong className="text-orange-600">{stats.byDim.completeness}</strong>
            </span>
            <span>
              有效性 <strong className="text-blue-600">{stats.byDim.validity}</strong>
            </span>
            <span>
              准确性 <strong className="text-purple-600">{stats.byDim.accuracy}</strong>
            </span>
            <span>
              自动补齐 <strong className="text-emerald-600">{stats.byDim.auto_fill}</strong>
            </span>
            <Divider type="vertical" className="mx-0" />
            <span>
              已生效 <strong className="text-emerald-600">{stats.activeCount}</strong>
            </span>
            <span>
              草稿 <strong className="text-amber-600">{stats.draftCount}</strong>
            </span>
            <span>
              存量待治理{' '}
              <strong className={stats.totalViolations > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                {stats.totalViolations}
              </strong>{' '}
              项
            </span>
          </div>
          <span className="text-[11px] text-gray-400">
            L3 可配置业务规则 · 统一 AST + 双执行通道
          </span>
        </div>
      </div>

      {/* 2. L1 属性元数据固有约束 + L2 系统结构守卫（只读基线折叠栏） */}
      <Collapse
        size="small"
        className="bg-white border-slate-200"
        items={[
          {
            key: 'l1-l2-baseline',
            label: (
              <div className="flex items-center justify-between pr-2">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <LockOutlined className="text-slate-500" />
                  元数据固有约束 (L1) 与系统结构守卫 (L2)
                  <Tag className="text-[10px] m-0">只读基线 · 无需重复建规则</Tag>
                </span>
                <span className="text-[11px] text-gray-400">
                  主键 {l1Baseline.primaryKeys.length} · 单列唯一 {l1Baseline.uniqueAttrs.length} · 静态非空{' '}
                  {l1Baseline.requiredAttrs.length} · 域外键 {l1Baseline.domainRefs.length} · 系统守卫 3 项
                </span>
              </div>
            ),
            children: (
              <div className="flex flex-col gap-2 text-xs">
                <div className="bg-slate-50 p-2 rounded border border-slate-200/80">
                  <div className="font-semibold text-slate-700 mb-1.5">
                    L1. 属性底层元数据约束（源自实体属性定义，由数据库 DDL/ORM 直接保障）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {l1Baseline.primaryKeys.map((pk) => (
                      <Tag key={`pk-${pk}`} color="geekblue" className="m-0 text-[11px]">
                        主键: {pk}
                      </Tag>
                    ))}
                    {l1Baseline.uniqueAttrs.map((u) => (
                      <Tag key={`u-${u}`} color="magenta" className="m-0 text-[11px]">
                        单列唯一: {u}
                      </Tag>
                    ))}
                    {l1Baseline.requiredAttrs.map((req) => (
                      <Tag key={`req-${req}`} color="volcano" className="m-0 text-[11px]">
                        静态非空: {req}
                      </Tag>
                    ))}
                    {l1Baseline.domainRefs.map((ref) => (
                      <Tag key={`ref-${ref}`} color="blue" className="m-0 text-[11px]">
                        外键存在性: {ref}
                      </Tag>
                    ))}
                    {l1Baseline.typeConstraints.map((tc) => (
                      <Tag key={`tc-${tc}`} color="default" className="m-0 text-[11px]">
                        精度/长度: {tc}
                      </Tag>
                    ))}
                  </div>
                </div>

                <div className="bg-indigo-50/50 p-2 rounded border border-indigo-200/70">
                  <div className="font-semibold text-indigo-900 mb-1.5 flex items-center gap-1">
                    <SafetyCertificateOutlined className="text-indigo-600" />
                    L2. 系统结构与拓扑完整性守卫（平台内核内置不变量，不可配置关闭）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Tag color="purple" className="m-0 text-[11px]">
                      父子层级防环守卫：禁止自引用与 A → B → C → A 闭环
                    </Tag>
                    <Tag color="cyan" className="m-0 text-[11px]">
                      集合成员权重守卫：MdsCollectionMember.weight ∈ [0.00, 1.00]
                    </Tag>
                    <Tag color="green" className="m-0 text-[11px]">
                      软删除引用保护：强制开启（版本 + Active 状态隔离）
                    </Tag>
                  </div>
                </div>
              </div>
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
        expandable={{
          expandedRowRender: (record) => {
            const sqlPreview = generateSqlPreview(record, activeEntity, currentModel);
            const astJson = compileRuleToJsonLogic(record);
            const pattern = detectRulePattern(record);
            const dim = detectRuleDimension(record);

            return (
              <div className="bg-slate-50 p-3 rounded border border-slate-200">
                <Row gutter={16}>
                  <Col span={10}>
                    <div className="text-xs font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
                      <FileSearchOutlined className="text-blue-500" />
                      <span>业务语义解析与逻辑说明</span>
                    </div>
                    <Descriptions size="small" column={1} bordered className="bg-white text-xs">
                      <Descriptions.Item label="维度 / 模式">
                        <Space size={4}>
                          <Tag color={DIMENSION_META[dim].color} className="m-0 text-[11px]">
                            {DIMENSION_META[dim].label}
                          </Tag>
                          <Tag color={PATTERN_META[pattern].color} className="m-0 text-[11px]">
                            {PATTERN_META[pattern].label}
                          </Tag>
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
                          label: '通道 A：JSON Logic AST (内存求值)',
                          children: (
                            <div className="relative">
                              <pre className="bg-slate-900 text-slate-100 p-2.5 rounded font-mono text-[11px] overflow-x-auto max-h-44 m-0">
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
                          label: '通道 B：下推 SQL 预览 (批量集合扫描)',
                          children: (
                            <div className="relative">
                              <pre className="bg-slate-900 text-emerald-400 p-2.5 rounded font-mono text-[11px] overflow-x-auto max-h-44 m-0">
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
      <Card
        size="small"
        title={
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
              <PlayCircleOutlined className="text-blue-600" />
              规则试跑沙箱 (Rule Sandbox · 通道 A 实时验证)
            </span>
            <span className="text-[11px] text-gray-400 font-normal">
              选取真实有效成员，一键试跑当前实体全部四模式已生效规则
            </span>
          </div>
        }
        className="mt-1 shadow-sm"
      >
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs text-gray-600">待测成员样本：</span>
          <Select
            showSearch
            style={{ width: 360 }}
            size="small"
            placeholder="搜索成员编码或名称..."
            value={sandboxSelectedMemberCode}
            onChange={(val) => setSandboxSelectedMemberCode(val)}
            options={entityMembers.map((m) => ({
              label: `${m.Code} - ${m.Name} [${m.$ValidationStatus$ || '验证成功'}]`,
              value: m.Code,
            }))}
            filterOption={(input, option) =>
              (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
          />
          <Button type="primary" size="small" icon={<PlayCircleOutlined />} onClick={handleRunSandbox}>
            执行单条规则试跑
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
                      <Tag color="success" className="m-0">模式 D · 自动清洗</Tag>
                      <span className="font-semibold">{chg.ruleName}</span>
                    </div>
                    <span className="font-mono text-[11px] text-emerald-800">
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
                    <div className="text-[11px] text-gray-500 font-mono">
                      字段: {iss.field} = {String(iss.currentValue ?? '(空)')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* 5. 四模式规则设计器抽屉 */}
      <RuleDesignerDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        mode={drawerMode}
        initialRule={editingRule}
        initialPattern={drawerInitialPattern}
        modelKey={modelKey}
        currentModel={currentModel}
        activeEntity={activeEntity}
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
              ? `规则「${savedRule.name}」已通过预检并正式发布！`
              : `规则「${savedRule.name}」已保存为草稿`
          );
        }}
        dataMap={dataMap}
      />
    </div>
  );
};
