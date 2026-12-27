import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Drawer,
  Form,
  Input,
  InputNumber,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  BulbOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  CodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  FileSearchOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type {
  AutoFillConfig,
  BusinessRule,
  ConditionalAssertionExpr,
  EntityMeta,
  MemberRecord,
  ModelKey,
  ModelMeta,
  RulePattern,
  RuleQualityDimension,
  UniquenessConfig,
  ValueAssertionConfig,
} from '../../types';
import {
  AI_RULE_TEMPLATES,
  DEFAULT_PLACEHOLDERS,
  DIMENSION_META,
  PATTERN_META,
  RuleConditionNode,
  compileRuleToJsonLogic,
  detectRuleDimension,
  detectRuleGranularity,
  detectRulePattern,
  generateSqlPreview,
  resolveFieldDomainInfo,
  summarizeRuleLogic,
} from '../../utils/ruleEngine';
import { ruleApi, type DryRunReport, type RulePreviewResult } from '../../api/ruleApi';
import { explorerApi, type MemberOption } from '../../api/explorerApi';

const { TextArea } = Input;
const { Text } = Typography;

interface RuleDesignerDrawerProps {
  open: boolean;
  onClose: () => void;
  mode: 'create' | 'edit' | 'ai';
  initialRule: BusinessRule | null;
  initialPattern?: RulePattern;
  modelKey: ModelKey;
  currentModel: ModelMeta;
  activeEntity: EntityMeta;
  rules: BusinessRule[];
  onSaveRule: (rule: Partial<BusinessRule>, publishImmediately: boolean) => Promise<void> | void;
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
}

const REGEX_PRESETS = [
  { label: '产品编码 (BK-M82S-42)', value: '^[A-Z]{2}-[A-Z0-9]{4}(-[A-Z0-9]{1,3})?$' },
  { label: '18位统一社会信用代码', value: '^[0-9A-HJ-NPQRTUWXY]{2}\\d{6}[0-9A-HJ-NPQRTUWXY]{10}$' },
  { label: '中国大陆手机号', value: '^1[3-9]\\d{9}$' },
  { label: '电子邮箱', value: '^[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}$' },
];

export const RuleDesignerDrawer: React.FC<RuleDesignerDrawerProps> = ({
  open,
  onClose,
  mode,
  initialRule,
  initialPattern,
  modelKey,
  currentModel,
  activeEntity,
  onSaveRule,
  dataMap,
}) => {
  const [form] = Form.useForm();
  const [activeTab, setActiveTab] = useState<'builder' | 'ai' | 'preview'>('builder');
  const [saving, setSaving] = useState(false);

  // 四模式核心状态
  const [pattern, setPattern] = useState<RulePattern>('CONDITIONAL_LOGIC');
  const [dimension, setDimension] = useState<RuleQualityDimension>('completeness');

  // 表单联动实时监听（驱动 AST / SQL / Dry-run 实时刷新）
  const formName = Form.useWatch('name', form);
  const formPriority = Form.useWatch('priority', form);
  const formTriggerTiming = Form.useWatch('triggerTiming', form);
  const formActionType = Form.useWatch('actionType', form);
  const formActionField = Form.useWatch('actionField', form);
  const formActionFields = Form.useWatch('actionFields', form);
  const formActionMessage = Form.useWatch('actionMessage', form);

  // 前置条件树（Mode B/C/D 共用）
  const [conditionTree, setConditionTree] = useState<RuleConditionNode>({
    id: 'root',
    logicalOp: 'AND',
    children: [],
  });

  // 模式 A：复合唯一查重配置
  const [uniquenessConfig, setUniquenessConfig] = useState<UniquenessConfig>({
    fields: ['Code'],
    normalization: 'case_trim',
    similarityThreshold: 85,
    reservedWords: ['TEST', 'SYSTEM'],
  });

  // 模式 B：正向值域断言配置
  const [assertionConfig, setAssertionConfig] = useState<ValueAssertionConfig>({
    targetField: 'Code',
    assertionType: 'REGEX',
    regexPattern: '^[A-Z]{2}-[A-Z0-9]{4}(-[A-Z0-9]{1,3})?$',
    allowedValues: [],
    minValue: '',
    maxValue: '',
    placeholders: DEFAULT_PLACEHOLDERS,
    illegalChars: '@#$%^&*<>',
  });

  // 模式 C：跨字段正向断言配置
  const [conditionalAssertion, setConditionalAssertion] = useState<ConditionalAssertionExpr>({
    leftField: 'ReorderPoint',
    operator: '<=',
    rightSource: 'field',
    rightValue: 'SafetyStockLevel',
  });

  // 模式 D：智能补齐与清洗配置
  const [autoFillConfig, setAutoFillConfig] = useState<AutoFillConfig>({
    targetField: 'Code',
    strategy: 'TRIM_UPPER',
    fillValue: '',
  });

  // AI 自然语言与伴生测试样本
  const [aiPrompt, setAiPrompt] = useState('');
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [isTestingSamples, setIsTestingSamples] = useState(false);
  const [companionSamples, setCompanionSamples] = useState<{
    passed: Partial<MemberRecord>;
    failed: Partial<MemberRecord>;
  } | null>(null);
  const [sampleVerifyResult, setSampleVerifyResult] = useState<{
    passedOk: boolean;
    passedDetail: string;
    failedOk: boolean;
    failedDetail: string;
  } | null>(null);

  // 域外键实时选项缓存：`${targetModelKey}.${domainEntityKey}` -> MemberOption[]
  const [domainOptionsCache, setDomainOptionsCache] = useState<Record<string, MemberOption[]>>({});

  // 后端实时 Dry-run & 同源预览状态
  const [dryRunReport, setDryRunReport] = useState<DryRunReport | null>(null);
  const [dryRunLoading, setDryRunLoading] = useState(false);
  const [backendPreview, setBackendPreview] = useState<RulePreviewResult | null>(null);

  // 预加载当前实体及二级关联实体的域外键真实选项
  useEffect(() => {
    if (!open || !activeEntity) return;
    const pairs = new Map<string, { mKey: string; eKey: string }>();
    const collectDomain = (ent?: EntityMeta, mKey = modelKey) => {
      if (!ent) return;
      (ent.attributes || []).forEach((a) => {
        if (a.kind === 'domain' && a.domainEntity) {
          const tm = a.domainModel || mKey;
          pairs.set(`${tm}.${a.domainEntity}`, { mKey: tm, eKey: a.domainEntity });
          const subEnt = currentModel.entities.find((e) => e.entityKey === a.domainEntity);
          if (subEnt) {
            (subEnt.attributes || []).forEach((sa) => {
              if (sa.kind === 'domain' && sa.domainEntity) {
                const tm2 = sa.domainModel || tm;
                pairs.set(`${tm2}.${sa.domainEntity}`, { mKey: tm2, eKey: sa.domainEntity });
              }
            });
          }
        }
      });
    };
    collectDomain(activeEntity, modelKey);

    const missing = Array.from(pairs.entries()).filter(([k]) => !domainOptionsCache[k]);
    if (missing.length === 0) return;

    Promise.all(
      missing.map(async ([cacheKey, { mKey, eKey }]) => {
        try {
          const opts = await explorerApi.listOptions(mKey, eKey, { versionFlag: 'Current' });
          return [cacheKey, opts] as const;
        } catch {
          return [cacheKey, [] as MemberOption[]] as const;
        }
      })
    ).then((entries) => {
      setDomainOptionsCache((prev) => {
        const next = { ...prev };
        entries.forEach(([k, v]) => {
          next[k] = v;
        });
        return next;
      });
    });
  }, [open, activeEntity, currentModel, modelKey]);

  const resolveDomainInfoLive = (fieldPath: string | undefined) => {
    const info = resolveFieldDomainInfo(fieldPath, activeEntity, currentModel, modelKey, dataMap);
    if (!info) return null;
    const cacheKey = `${info.domainModel}.${info.domainEntity}`;
    const liveOpts = domainOptionsCache[cacheKey];
    if (liveOpts && liveOpts.length > 0) {
      return {
        ...info,
        options: liveOpts.map((o) => ({
          label: o.label,
          value: o.label,
          code: o.code,
          name: o.name,
        })),
      };
    }
    return info;
  };

  // 本实体与跨实体候选字段
  const groupedFieldOptions = useMemo(() => {
    const groups: { label: string; options: { label: string; value: string }[] }[] = [
      {
        label: `本实体属性 (${activeEntity.cnName})`,
        options: (activeEntity.attributes || []).map((attr) => ({
          label:
            attr.kind === 'domain' && attr.domainEntity
              ? `${attr.label} (${attr.name}) [域:${attr.domainEntity}]`
              : `${attr.label} (${attr.name})`,
          value: attr.name,
        })),
      },
    ];

    const domainAttrs = (activeEntity.attributes || []).filter((a) => a.kind === 'domain' && a.domainEntity);
    domainAttrs.forEach((da) => {
      const targetEntity = currentModel.entities.find((e) => e.entityKey === da.domainEntity);
      if (targetEntity) {
        const prefixKey = da.name;
        const opts: { label: string; value: string }[] = [];
        (targetEntity.attributes || []).forEach((subAttr) => {
          const path1 = `${prefixKey}.${subAttr.name}`;
          opts.push({
            label:
              subAttr.kind === 'domain' && subAttr.domainEntity
                ? `${da.label}.${subAttr.label} (${path1}) [域:${subAttr.domainEntity}]`
                : `${da.label}.${subAttr.label} (${path1})`,
            value: path1,
          });
          if (subAttr.kind === 'domain' && subAttr.domainEntity) {
            const lvl2Entity = currentModel.entities.find((e) => e.entityKey === subAttr.domainEntity);
            if (lvl2Entity) {
              (lvl2Entity.attributes || []).forEach((l2Attr) => {
                if (l2Attr.name === 'Code' || l2Attr.name === 'Name' || l2Attr.kind === 'domain') {
                  const path2 = `${prefixKey}.${subAttr.name}.${l2Attr.name}`;
                  opts.push({
                    label: `${da.label}.${subAttr.label}.${l2Attr.label} (${path2})`,
                    value: path2,
                  });
                }
              });
            }
          }
        });
        groups.push({
          label: `跨实体属性 · ${da.label} → ${targetEntity.cnName}`,
          options: opts,
        });
      }
    });

    return groups;
  }, [activeEntity, currentModel]);

  const ownFieldOptions = useMemo(
    () =>
      (activeEntity.attributes || []).map((a) => ({
        label:
          a.kind === 'domain' && a.domainEntity
            ? `${a.label} (${a.name}) [域:${a.domainEntity}]`
            : `${a.label} (${a.name})`,
        value: a.name,
      })),
    [activeEntity]
  );

  // 域引用智能值输入控件
  const renderSmartValueInput = (
    fieldPath: string | undefined,
    operator: string | undefined,
    value: any,
    onChange: (nextVal: any) => void,
    options?: { placeholder?: string; className?: string; forceStringList?: boolean; multiple?: boolean }
  ) => {
    const domainInfo = resolveDomainInfoLive(fieldPath);
    const cls = options?.className || 'flex-1';

    if (domainInfo && operator !== 'CONTAINS') {
      const useMultiple = Boolean(options?.multiple || operator === 'IN_LIST');
      if (useMultiple) {
        const arrVal: string[] = Array.isArray(value)
          ? value
          : value !== undefined && value !== null && String(value).trim() !== ''
            ? options?.forceStringList
              ? String(value)
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : [String(value)]
            : [];
        return (
          <Select
            mode="multiple"
            showSearch
            allowClear
            maxTagCount="responsive"
            className={cls}
            placeholder={`多选「${domainInfo.domainEntityLabel}」引用域值 (${domainInfo.options.length}项)`}
            value={arrVal}
            onChange={(vals) => onChange(options?.forceStringList ? vals.join(', ') : vals)}
            options={domainInfo.options.map((o) => ({ label: o.label, value: o.value }))}
            filterOption={(input, opt) =>
              String(opt?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
          />
        );
      }

      const singleVal = Array.isArray(value) ? value[0] : value;
      return (
        <Select
          showSearch
          allowClear
          className={cls}
          placeholder={`选择「${domainInfo.domainEntityLabel}」引用域值 (${domainInfo.options.length}项)`}
          value={singleVal !== undefined && singleVal !== null && singleVal !== '' ? String(singleVal) : undefined}
          onChange={(v) => onChange(v ?? '')}
          options={domainInfo.options.map((o) => ({ label: o.label, value: o.value }))}
          filterOption={(input, opt) =>
            String(opt?.label ?? '').toLowerCase().includes(input.toLowerCase())
          }
        />
      );
    }

    if (operator === 'IN_LIST') {
      const arrVal: string[] = Array.isArray(value)
        ? value
        : String(value || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      return (
        <Select
          mode="tags"
          className={cls}
          placeholder={options?.placeholder || '输入枚举值回车添加'}
          value={arrVal}
          onChange={(vals) => onChange(options?.forceStringList ? vals.join(', ') : vals)}
        />
      );
    }

    return (
      <Input
        className={cls}
        placeholder={options?.placeholder || '输入对比常量值'}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  };

  const handlePatternChange = (nextPattern: RulePattern) => {
    setPattern(nextPattern);
    if (nextPattern === 'UNIQUENESS_CHECK') {
      setDimension('uniqueness');
      if (!['BLOCK', 'WARN'].includes(form.getFieldValue('actionType'))) {
        form.setFieldValue('actionType', 'BLOCK');
      }
    } else if (nextPattern === 'VALUE_ASSERTION') {
      setDimension(assertionConfig.assertionType === 'NOT_PLACEHOLDER' ? 'completeness' : 'validity');
      if (!['BLOCK', 'WARN'].includes(form.getFieldValue('actionType'))) {
        form.setFieldValue('actionType', 'BLOCK');
      }
    } else if (nextPattern === 'CONDITIONAL_LOGIC') {
      const curAction = form.getFieldValue('actionType');
      if (!['REQUIRE', 'ASSERT', 'BLOCK', 'WARN'].includes(curAction)) {
        form.setFieldValue('actionType', 'REQUIRE');
        setDimension('completeness');
      } else {
        setDimension(curAction === 'REQUIRE' ? 'completeness' : 'accuracy');
      }
    } else if (nextPattern === 'AUTO_FILL') {
      setDimension('auto_fill');
      form.setFieldValue('actionType', 'SET_DEFAULT');
    }
    setSampleVerifyResult(null);
  };

  useEffect(() => {
    if (!open) return;
    const defaultField0 = activeEntity.attributes?.[0]?.name || 'Code';
    const defaultField1 = activeEntity.attributes?.[1]?.name || 'Name';

    if (initialRule) {
      const p = detectRulePattern(initialRule);
      const d = detectRuleDimension(initialRule);
      setPattern(p);
      setDimension(d);

      form.setFieldsValue({
        name: initialRule.name,
        priority: initialRule.priority || 1,
        triggerTiming: initialRule.triggerTiming || 'BEFORE_SAVE',
        actionType: initialRule.actionType || (p === 'AUTO_FILL' ? 'SET_DEFAULT' : 'BLOCK'),
        actionField: initialRule.actionField || defaultField0,
        actionFields: initialRule.actionFields?.length
          ? initialRule.actionFields
          : [initialRule.actionField || defaultField1],
        actionMessage: initialRule.actionMessage || '',
      });

      if (initialRule.conditionTree) {
        setConditionTree(initialRule.conditionTree);
      } else if (p === 'CONDITIONAL_LOGIC' && initialRule.conditionField) {
        setConditionTree({
          id: 'root',
          logicalOp: 'AND',
          children: [
            {
              id: 'c-1',
              field: initialRule.conditionField,
              operator: initialRule.conditionOp || '==',
              rightSource: 'literal',
              value: initialRule.conditionValue || '',
            },
          ],
        });
      } else {
        setConditionTree({ id: 'root', logicalOp: 'AND', children: [] });
      }

      if (initialRule.uniquenessConfig) {
        setUniquenessConfig(initialRule.uniquenessConfig);
      }
      if (initialRule.assertionConfig) {
        setAssertionConfig({
          placeholders: DEFAULT_PLACEHOLDERS,
          illegalChars: '@#$%^&*<>',
          ...initialRule.assertionConfig,
        });
      }
      if (initialRule.conditionalAssertion) {
        setConditionalAssertion(initialRule.conditionalAssertion);
      }
      if (initialRule.autoFillConfig) {
        setAutoFillConfig(initialRule.autoFillConfig);
      }
      setActiveTab('builder');
    } else {
      const p = initialPattern || 'CONDITIONAL_LOGIC';
      const d: RuleQualityDimension =
        p === 'UNIQUENESS_CHECK'
          ? 'uniqueness'
          : p === 'VALUE_ASSERTION'
            ? 'validity'
            : p === 'AUTO_FILL'
              ? 'auto_fill'
              : 'completeness';
      setPattern(p);
      setDimension(d);
      form.resetFields();
      form.setFieldsValue({
        name: '',
        priority: 1,
        triggerTiming: 'BEFORE_SAVE',
        actionType: p === 'AUTO_FILL' ? 'SET_DEFAULT' : p === 'CONDITIONAL_LOGIC' ? 'REQUIRE' : 'BLOCK',
        actionField: defaultField0,
        actionFields: [defaultField1],
        actionMessage: '',
      });
      setConditionTree({
        id: 'root',
        logicalOp: 'AND',
        children:
          p === 'CONDITIONAL_LOGIC'
            ? [{ id: 'c-1', field: defaultField0, operator: '==', rightSource: 'literal', value: '' }]
            : [],
      });
      setUniquenessConfig({
        fields: [defaultField0, defaultField1],
        normalization: 'case_trim',
        similarityThreshold: 85,
        reservedWords: ['TEST', 'SYSTEM'],
      });
      setAssertionConfig({
        targetField: defaultField0,
        assertionType: 'REGEX',
        regexPattern: '^[A-Z]{2}-[A-Z0-9]{4}(-[A-Z0-9]{1,3})?$',
        allowedValues: [],
        minValue: '',
        maxValue: '',
        placeholders: DEFAULT_PLACEHOLDERS,
        illegalChars: '@#$%^&*<>',
      });
      setConditionalAssertion({
        leftField: activeEntity.attributes?.find((a) => a.name === 'ReorderPoint')?.name || defaultField0,
        operator: '<=',
        rightSource: 'field',
        rightValue: activeEntity.attributes?.find((a) => a.name === 'SafetyStockLevel')?.name || defaultField1,
      });
      setAutoFillConfig({
        targetField: defaultField0,
        strategy: 'TRIM_UPPER',
        fillValue: '',
      });
      setActiveTab(mode === 'ai' ? 'ai' : 'builder');
    }
    setCompanionSamples(null);
    setSampleVerifyResult(null);
  }, [open, initialRule, initialPattern, activeEntity, form, mode]);

  const handleAddCondition = () => {
    const newChild: RuleConditionNode = {
      id: `c-${Date.now()}`,
      field: activeEntity.attributes?.[0]?.name || 'Code',
      operator: '==',
      rightSource: 'literal',
      value: '',
    };
    setConditionTree((prev) => ({
      ...prev,
      children: [...(prev.children || []), newChild],
    }));
  };

  const handleRemoveCondition = (index: number) => {
    setConditionTree((prev) => ({
      ...prev,
      children: (prev.children || []).filter((_, i) => i !== index),
    }));
  };

  const handleUpdateCondition = (index: number, patch: Partial<RuleConditionNode>) => {
    setConditionTree((prev) => {
      const next = [...(prev.children || [])];
      next[index] = { ...next[index], ...patch };
      return { ...prev, children: next };
    });
  };

  const previewRuleObj: BusinessRule = useMemo(() => {
    const firstCond = conditionTree.children?.[0];
    const targetField =
      pattern === 'UNIQUENESS_CHECK'
        ? uniquenessConfig.fields[0] || 'Code'
        : pattern === 'VALUE_ASSERTION'
          ? assertionConfig.targetField
          : pattern === 'AUTO_FILL'
            ? autoFillConfig.targetField
            : formActionType === 'ASSERT'
              ? conditionalAssertion.leftField
              : formActionType === 'REQUIRE'
                ? (formActionFields?.[0] || formActionField || 'Name')
                : formActionField || 'Name';

    const base: BusinessRule = {
      id: initialRule?.id || '',
      modelKey,
      entityKey: activeEntity.entityKey,
      name: formName || '未命名业务规则',
      priority: formPriority || 1,
      triggerTiming: formTriggerTiming || 'BEFORE_SAVE',
      dimension,
      pattern,
      conditionField: firstCond?.field || targetField,
      conditionOp: firstCond?.operator || '==',
      conditionValue: Array.isArray(firstCond?.value)
        ? firstCond.value.join(', ')
        : String(firstCond?.value ?? ''),
      conditionTree,
      actionType: pattern === 'AUTO_FILL' ? 'SET_DEFAULT' : formActionType || 'BLOCK',
      actionField: targetField,
      actionFields:
        pattern === 'CONDITIONAL_LOGIC' && formActionType === 'REQUIRE'
          ? formActionFields?.length
            ? formActionFields
            : [targetField]
          : undefined,
      actionMessage: formActionMessage || '业务规则校验未通过',
      uniquenessConfig: pattern === 'UNIQUENESS_CHECK' ? uniquenessConfig : undefined,
      assertionConfig: pattern === 'VALUE_ASSERTION' ? assertionConfig : undefined,
      conditionalAssertion:
        pattern === 'CONDITIONAL_LOGIC' && formActionType === 'ASSERT' ? conditionalAssertion : undefined,
      autoFillConfig: pattern === 'AUTO_FILL' ? autoFillConfig : undefined,
      enabled: true,
      status: 'Published',
    };

    base.granularity = detectRuleGranularity(base, conditionTree);
    base.jsonLogicAst = compileRuleToJsonLogic(base);
    return base;
  }, [
    initialRule?.id,
    modelKey,
    activeEntity.entityKey,
    formName,
    formPriority,
    formTriggerTiming,
    formActionType,
    formActionField,
    formActionFields,
    formActionMessage,
    dimension,
    pattern,
    conditionTree,
    uniquenessConfig,
    assertionConfig,
    conditionalAssertion,
    autoFillConfig,
  ]);

  // 调用后端 Dry-run 与同源双通道预览（防抖 350ms）
  useEffect(() => {
    if (!open || !modelKey || !activeEntity?.entityKey) return;
    let cancelled = false;
    setDryRunLoading(true);
    const timer = setTimeout(async () => {
      try {
        const [dry, prev] = await Promise.all([
          ruleApi.dryRun(previewRuleObj),
          activeTab === 'preview' ? ruleApi.previewRule(previewRuleObj) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          setDryRunReport(dry);
          if (prev) setBackendPreview(prev);
        }
      } catch {
        // 容错：编辑中途可能尚未填完正则等表达式
      } finally {
        if (!cancelled) setDryRunLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, modelKey, activeEntity?.entityKey, previewRuleObj, activeTab]);

  const currentJsonLogic = backendPreview?.jsonLogicAst || previewRuleObj.jsonLogicAst;
  const sqlPreview = useMemo(
    () => backendPreview?.sqlPreview || generateSqlPreview(previewRuleObj, activeEntity, currentModel),
    [backendPreview?.sqlPreview, previewRuleObj, activeEntity, currentModel]
  );
  const detectedGranularity = previewRuleObj.granularity || 'single-attribute';

  const dryRunImpact = {
    total: dryRunReport?.totalScanned ?? 0,
    count: dryRunReport?.affectedMemberCount ?? 0,
    isAutoFill: dryRunReport?.autoFill ?? pattern === 'AUTO_FILL',
  };

  // 应用后端或预置模板规则到设计器
  const applyGeneratedRule = (g: Partial<BusinessRule>, samples?: { passed: Partial<MemberRecord>; failed: Partial<MemberRecord> }, promptText?: string) => {
    const p = (g.pattern as RulePattern) || detectRulePattern(g as BusinessRule);
    const d = (g.dimension as RuleQualityDimension) || detectRuleDimension(g as BusinessRule);
    if (promptText !== undefined) setAiPrompt(promptText);
    setPattern(p);
    setDimension(d);
    const parsedActionFields = Array.isArray(g.actionFields)
      ? g.actionFields
      : g.actionField
        ? [g.actionField]
        : ['Name'];
    form.setFieldsValue({
      name: g.name || '',
      priority: g.priority || 1,
      triggerTiming: g.triggerTiming || 'BEFORE_SAVE',
      actionType: g.actionType || 'BLOCK',
      actionField: g.actionField || 'Code',
      actionFields: parsedActionFields,
      actionMessage: g.actionMessage || '',
    });
    setConditionTree(g.conditionTree || { id: 'root', logicalOp: 'AND', children: [] });
    if (g.uniquenessConfig) setUniquenessConfig(g.uniquenessConfig);
    if (g.assertionConfig) setAssertionConfig({ placeholders: DEFAULT_PLACEHOLDERS, ...g.assertionConfig });
    if (g.conditionalAssertion) setConditionalAssertion(g.conditionalAssertion);
    if (g.autoFillConfig) setAutoFillConfig(g.autoFillConfig);
    if (samples) setCompanionSamples(samples);
    setSampleVerifyResult(null);
  };

  const handleSelectTemplate = (tpl: (typeof AI_RULE_TEMPLATES)[0]) => {
    applyGeneratedRule(tpl.generatedRule, tpl.testSamples, tpl.prompt);
    message.success(`已识别为「${PATTERN_META[tpl.pattern].label}」并生成伴生测试样本`);
  };

  // 调用后端 /api/v1/rules/test-sample 现场验证伴生用例
  const handleRunCompanionSamples = async () => {
    if (!companionSamples) return;
    setIsTestingSamples(true);
    try {
      const passRec: Record<string, any> = {
        Code: 'SAMPLE-PASS',
        Name: 'Sample Pass',
        ...companionSamples.passed,
      };
      const failRec: Record<string, any> = {
        Code: 'SAMPLE-FAIL',
        Name: 'Sample Fail',
        ...companionSamples.failed,
      };

      const [r1, r2] = await Promise.all([
        ruleApi.testSample({
          modelKey,
          entityKey: activeEntity.entityKey,
          record: passRec,
          draftRule: previewRuleObj,
        }),
        ruleApi.testSample({
          modelKey,
          entityKey: activeEntity.entityKey,
          record: failRec,
          draftRule: previewRuleObj,
        }),
      ]);

      if (pattern === 'AUTO_FILL') {
        setSampleVerifyResult({
          passedOk: (r1.autoFillChanges?.length || 0) > 0,
          passedDetail:
            (r1.autoFillChanges?.length || 0) > 0
              ? `成功清洗：${r1.autoFillChanges.map((c: any) => `${c.field}: "${c.oldValue}" → "${c.newValue}"`).join('; ')}`
              : '未触发变更',
          failedOk: (r2.autoFillChanges?.length || 0) === 0,
          failedDetail:
            (r2.autoFillChanges?.length || 0) === 0
              ? '已规范样本保持原值不变'
              : `产生变更：${r2.autoFillChanges[0]?.newValue}`,
        });
      } else {
        const passIssues = r1.issues || [];
        const failIssues = r2.issues || [];
        setSampleVerifyResult({
          passedOk: passIssues.length === 0,
          passedDetail: passIssues.length === 0 ? '校验通过（0 违规）' : `意外触发：${passIssues[0].message}`,
          failedOk: failIssues.length > 0,
          failedDetail: failIssues.length > 0 ? `成功拦截：${failIssues[0].message}` : '未能拦截该反向样本，请调整条件',
        });
      }
    } catch (err: any) {
      message.error(`伴生用例试跑失败: ${err?.message}`);
    } finally {
      setIsTestingSamples(false);
    }
  };

  // 调用后端 /api/v1/rules/ai-parse 自然语言解析
  const handleAiTranslate = async () => {
    if (!aiPrompt.trim()) {
      message.warning('请输入中文业务规则描述');
      return;
    }
    setIsAiGenerating(true);
    try {
      const res = await ruleApi.aiParse(modelKey, activeEntity.entityKey, aiPrompt.trim());
      applyGeneratedRule(res.generatedRule, res.testSamples);
      message.success('AI 自然语言解析完成并生成伴生测试样本');
    } catch (err: any) {
      message.error(`AI 解析失败: ${err?.message}`);
    } finally {
      setIsAiGenerating(false);
    }
  };

  // 提交保存到后端
  const handleSubmit = async (publishImmediately: boolean) => {
    try {
      const vals = await form.validateFields();
      if (pattern === 'UNIQUENESS_CHECK' && (!uniquenessConfig.fields || uniquenessConfig.fields.length === 0)) {
        message.warning('请至少选择一个参与联合查重的属性');
        return;
      }
      if (pattern === 'CONDITIONAL_LOGIC' && vals.actionType === 'REQUIRE' && (!vals.actionFields || vals.actionFields.length === 0)) {
        message.warning('请至少选择一个强制必填属性');
        return;
      }

      const payload: Partial<BusinessRule> = {
        ...previewRuleObj,
        id: initialRule?.id || undefined,
        name: vals.name.trim(),
        actionMessage: vals.actionMessage.trim(),
        enabled: publishImmediately,
        status: publishImmediately ? 'Published' : 'Draft',
        violationCount: dryRunImpact.count,
      };

      setSaving(true);
      await onSaveRule(payload, publishImmediately);
    } catch (err: any) {
      if (err?.errorFields) {
        message.warning('请完善必填配置项');
      }
    } finally {
      setSaving(false);
    }
  };

  const renderPreconditionBuilder = (title: string, optionalHint?: string) => (
    <Card
      size="small"
      className="bg-slate-50 border-slate-200 mb-3"
      title={
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-gray-800">{title}</span>
            {optionalHint && <span className="text-[11px] font-normal text-gray-400">{optionalHint}</span>}
          </div>
          <Space size={6}>
            {(conditionTree.children || []).length > 1 && (
              <Radio.Group
                size="small"
                value={conditionTree.logicalOp || 'AND'}
                onChange={(e) => setConditionTree((prev) => ({ ...prev, logicalOp: e.target.value }))}
                buttonStyle="solid"
              >
                <Radio.Button value="AND">全部满足 (AND)</Radio.Button>
                <Radio.Button value="OR">任一满足 (OR)</Radio.Button>
              </Radio.Group>
            )}
            <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={handleAddCondition}>
              添加条件项
            </Button>
          </Space>
        </div>
      }
    >
      {(conditionTree.children || []).length === 0 ? (
        <div className="text-xs text-gray-400 py-1.5 text-center">
          未配置前置条件 —— 表示对当前实体的<strong>全部有效成员</strong>全局生效（点击右上角可追加前置过滤条件）
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {(conditionTree.children || []).map((cond, idx) => {
            const condDomainInfo = resolveDomainInfoLive(cond.field);
            return (
              <div key={cond.id || idx} className="flex items-center gap-2 bg-white p-2 rounded border border-gray-200">
                <span className="text-xs text-gray-400 font-mono w-5">#{idx + 1}</span>
                <Select
                  showSearch
                  style={{ width: 240 }}
                  value={cond.field}
                  onChange={(val) => {
                    const nextDomain = resolveDomainInfoLive(val);
                    handleUpdateCondition(idx, {
                      field: val,
                      ...(cond.rightSource !== 'field' && nextDomain ? { value: [] } : {}),
                    });
                  }}
                  options={groupedFieldOptions}
                  filterOption={(input, opt) =>
                    String(opt?.label ?? '').toLowerCase().includes(input.toLowerCase())
                  }
                />
                <Select
                  style={{ width: 122 }}
                  value={cond.operator}
                  onChange={(val) => {
                    const isDomainField = Boolean(condDomainInfo) && cond.rightSource !== 'field';
                    handleUpdateCondition(idx, {
                      operator: val as any,
                      ...(isDomainField
                        ? {
                            value: Array.isArray(cond.value)
                              ? cond.value
                              : cond.value
                                ? [String(cond.value)]
                                : [],
                          }
                        : val === 'IN_LIST' && !Array.isArray(cond.value)
                          ? { value: cond.value ? [cond.value] : [] }
                          : val !== 'IN_LIST' && Array.isArray(cond.value)
                            ? { value: cond.value[0] || '' }
                            : {}),
                    });
                  }}
                  options={[
                    { label: '= 等于', value: '==' },
                    { label: '!= 不等于', value: '!=' },
                    { label: 'IN 属于集合', value: 'IN_LIST' },
                    { label: '> 大于', value: '>' },
                    { label: '< 小于', value: '<' },
                    { label: '>= 大于等于', value: '>=' },
                    { label: '<= 小于等于', value: '<=' },
                    { label: 'CONTAINS 包含', value: 'CONTAINS' },
                    { label: 'IS_EMPTY 为空', value: 'IS_EMPTY' },
                    { label: 'NOT_EMPTY 非空', value: 'NOT_EMPTY' },
                  ]}
                />
                {cond.operator !== 'IS_EMPTY' && cond.operator !== 'NOT_EMPTY' && (
                  <>
                    <Select
                      style={{ width: 100 }}
                      value={cond.rightSource || 'literal'}
                      onChange={(val) =>
                        handleUpdateCondition(idx, {
                          rightSource: val,
                          value:
                            val === 'field'
                              ? activeEntity.attributes?.[1]?.name || 'Name'
                              : condDomainInfo
                                ? []
                                : '',
                        })
                      }
                      options={[
                        { label: condDomainInfo ? '引用域值' : '固定常量', value: 'literal' },
                        { label: '比对字段', value: 'field' },
                      ]}
                    />
                    {cond.rightSource === 'field' ? (
                      <Select
                        showSearch
                        className="flex-1"
                        value={cond.value}
                        onChange={(val) => handleUpdateCondition(idx, { value: val })}
                        options={groupedFieldOptions}
                      />
                    ) : (
                      renderSmartValueInput(
                        cond.field,
                        cond.operator,
                        cond.value,
                        (nextVal) => {
                          const nextPatch: Partial<RuleConditionNode> = { value: nextVal };
                          if (
                            condDomainInfo &&
                            Array.isArray(nextVal) &&
                            nextVal.length > 1 &&
                            cond.operator === '=='
                          ) {
                            nextPatch.operator = 'IN_LIST';
                          }
                          handleUpdateCondition(idx, nextPatch);
                        },
                        { placeholder: '对比值 (如 1000 或文本)', multiple: Boolean(condDomainInfo) }
                      )
                    )}
                  </>
                )}
                <Button
                  type="text"
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  onClick={() => handleRemoveCondition(idx)}
                />
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );

  return (
    <Drawer
      title={
        <div className="flex items-center justify-between pr-4">
          <div className="flex items-center gap-2">
            <SafetyCertificateOutlined className="text-blue-600 text-base" />
            <span className="font-bold">
              {initialRule
                ? `编辑业务规则「${initialRule.name}」`
                : mode === 'ai'
                  ? 'AI 智能编写业务规则 (NL → 四模式 AST)'
                  : '新建业务规则 (模式驱动正向设计器)'}
            </span>
          </div>
          <Space size={6}>
            <Tag color={DIMENSION_META[dimension].color}>{DIMENSION_META[dimension].shortLabel}</Tag>
            <Tag color={PATTERN_META[pattern].color}>{PATTERN_META[pattern].code}</Tag>
            <Tag
              color={
                detectedGranularity === 'cross-entity'
                  ? 'purple'
                  : detectedGranularity === 'cross-attribute'
                    ? 'cyan'
                    : 'blue'
              }
            >
              {detectedGranularity === 'cross-entity'
                ? '跨实体校验'
                : detectedGranularity === 'cross-attribute'
                  ? '跨属性校验'
                  : '单属性校验'}
            </Tag>
          </Space>
        </div>
      }
      width={940}
      open={open}
      onClose={onClose}
      destroyOnClose
      footer={
        <div className="flex items-center justify-between">
          <div className="text-xs text-gray-600 flex items-center gap-2">
            <Tag color={dryRunImpact.count === 0 ? 'success' : dryRunImpact.isAutoFill ? 'processing' : 'warning'}>
              存量预检 (Dry-run)
            </Tag>
            {dryRunLoading ? (
              <Spin size="small" />
            ) : (
              <span>
                当前实体有效成员 <strong>{dryRunImpact.total}</strong> 条，
                {dryRunImpact.isAutoFill ? (
                  <>
                    预计自动清洗/补齐 <strong className="text-blue-600">{dryRunImpact.count}</strong> 条
                  </>
                ) : dryRunImpact.count > 0 ? (
                  <>
                    预检发现 <strong className="text-amber-600">{dryRunImpact.count}</strong> 条存量违规
                  </>
                ) : (
                  <strong className="text-emerald-600">0 条存量违规（安全）</strong>
                )}
              </span>
            )}
          </div>
          <Space>
            <Button onClick={onClose}>取消</Button>
            <Button loading={saving} onClick={() => handleSubmit(false)}>
              保存为草稿
            </Button>
            <Button
              type="primary"
              loading={saving}
              icon={<ThunderboltOutlined />}
              className="bg-emerald-600 hover:bg-emerald-500"
              onClick={() => handleSubmit(true)}
            >
              预检并正式发布
            </Button>
          </Space>
        </div>
      }
    >
      <Tabs
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as any)}
        items={[
          {
            key: 'builder',
            label: (
              <span>
                <FileSearchOutlined /> 四模式正向规则构建器
              </span>
            ),
          },
          {
            key: 'ai',
            label: (
              <span>
                <RobotOutlined /> AI 自然语言解析与伴生用例验证
              </span>
            ),
          },
          {
            key: 'preview',
            label: (
              <span>
                <CodeOutlined /> 同源双通道 AST / SQL 预览
              </span>
            ),
          },
        ]}
      />

      {activeTab === 'ai' && (
        <div className="mb-4 bg-purple-50/70 p-4 rounded-lg border border-purple-200">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-purple-900 flex items-center gap-1.5">
              <RobotOutlined className="text-purple-600" />
              大模型自然语言语义编译器 (NL → 模式 A/B/C/D 规则模型)
            </span>
            <span className="text-[11px] text-purple-700">
              基于当前实体 Schema Grounding 自动选型，防字段幻觉
            </span>
          </div>

          <TextArea
            rows={2}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="用中文直接描述业务要求，例如：当产品是产成品时，安全库存与建议零售价必须大于0；或：重订购点必须小于等于安全库存..."
          />

          <div className="flex items-center justify-between mt-2.5 gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-gray-500">典型四模式示例：</span>
              {AI_RULE_TEMPLATES.map((tpl, idx) => (
                <Button key={idx} size="small" className="text-xs" onClick={() => handleSelectTemplate(tpl)}>
                  {tpl.title}
                </Button>
              ))}
            </div>
            <Button
              type="primary"
              size="small"
              icon={<BulbOutlined />}
              loading={isAiGenerating}
              className="bg-purple-600 hover:bg-purple-500"
              onClick={handleAiTranslate}
            >
              AI 解析并填充
            </Button>
          </div>

          {companionSamples && (
            <div className="mt-3 pt-3 border-t border-purple-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-gray-700">
                  伴生测试用例验证 (Companion Test Cases)
                </span>
                <Space size={6}>
                  <Button
                    size="small"
                    type="primary"
                    loading={isTestingSamples}
                    icon={<PlayCircleOutlined />}
                    onClick={handleRunCompanionSamples}
                  >
                    一键现场验证伴生用例
                  </Button>
                  <Button size="small" onClick={() => setActiveTab('builder')}>
                    前往构建器微调
                  </Button>
                </Space>
              </div>
              <Row gutter={12}>
                <Col span={12}>
                  <Card size="small" className="bg-emerald-50 border-emerald-200">
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-800 mb-1">
                      <span>
                        <CheckCircleOutlined /> 正向样本 (Should Pass)
                      </span>
                      {sampleVerifyResult && (
                        <Tag color={sampleVerifyResult.passedOk ? 'success' : 'error'}>
                          {sampleVerifyResult.passedOk ? '验证符合预期' : '未达预期'}
                        </Tag>
                      )}
                    </div>
                    <pre className="text-[11px] font-mono text-emerald-900 m-0">
                      {JSON.stringify(companionSamples.passed, null, 2)}
                    </pre>
                    {sampleVerifyResult && (
                      <div className="mt-1.5 text-[11px] text-emerald-800 font-medium">
                        结果：{sampleVerifyResult.passedDetail}
                      </div>
                    )}
                  </Card>
                </Col>
                <Col span={12}>
                  <Card size="small" className="bg-rose-50 border-rose-200">
                    <div className="flex items-center justify-between text-xs font-bold text-rose-800 mb-1">
                      <span>
                        <CloseCircleOutlined /> 反向样本 (Should Fail / Skip)
                      </span>
                      {sampleVerifyResult && (
                        <Tag color={sampleVerifyResult.failedOk ? 'success' : 'error'}>
                          {sampleVerifyResult.failedOk ? '拦截符合预期' : '未达预期'}
                        </Tag>
                      )}
                    </div>
                    <pre className="text-[11px] font-mono text-rose-900 m-0">
                      {JSON.stringify(companionSamples.failed, null, 2)}
                    </pre>
                    {sampleVerifyResult && (
                      <div className="mt-1.5 text-[11px] text-rose-800 font-medium">
                        结果：{sampleVerifyResult.failedDetail}
                      </div>
                    )}
                  </Card>
                </Col>
              </Row>
            </div>
          )}
        </div>
      )}

      {activeTab === 'preview' && (
        <div className="flex flex-col gap-3">
          <Alert
            type="info"
            showIcon
            message={`当前规则语义摘要：${backendPreview?.summary || summarizeRuleLogic(previewRuleObj)}`}
            description="基于统一规则模型由后端同构编译，确保单条录入拦截与 PostgreSQL 集合下推扫描语义完全一致。"
          />
          <Card
            size="small"
            title="通道 A：内存表达式 AST (JSON Logic - 用于单条保存拦截与规则沙箱)"
            extra={
              <Button
                size="small"
                type="text"
                icon={<CopyOutlined />}
                onClick={() => {
                  navigator.clipboard.writeText(JSON.stringify(currentJsonLogic, null, 2));
                  message.success('已复制 JSON Logic AST');
                }}
              >
                复制
              </Button>
            }
          >
            <pre className="bg-slate-900 text-slate-100 p-3 rounded font-mono text-[11px] max-h-60 overflow-y-auto m-0">
              {JSON.stringify(currentJsonLogic, null, 2)}
            </pre>
          </Card>
          <Card
            size="small"
            title="通道 B：PostgreSQL 数据库集合下推 SQL (含版本隔离、软删除过滤与动态跨实体 JOIN)"
            extra={
              <Button
                size="small"
                type="text"
                icon={<CopyOutlined />}
                onClick={() => {
                  navigator.clipboard.writeText(sqlPreview);
                  message.success('已复制下推 SQL');
                }}
              >
                复制
              </Button>
            }
          >
            <pre className="bg-slate-900 text-emerald-400 p-3 rounded font-mono text-[11px] max-h-72 overflow-y-auto m-0">
              {sqlPreview}
            </pre>
          </Card>
        </div>
      )}

      {activeTab === 'builder' && (
        <Form form={form} layout="vertical" size="small" className="mt-1">
          <Row gutter={12}>
            <Col span={11}>
              <Form.Item
                name="name"
                label="规则名称 (Rule Name)"
                rules={[{ required: true, message: '请输入规则名称' }]}
              >
                <Input placeholder="如：重订购点不得高于安全库存正向断言" />
              </Form.Item>
            </Col>
            <Col span={5}>
              <Form.Item label="质量维度 (DAMA 4+1)">
                <Select
                  value={dimension}
                  onChange={(v) => setDimension(v)}
                  options={(Object.keys(DIMENSION_META) as RuleQualityDimension[]).map((k) => ({
                    label: DIMENSION_META[k].shortLabel,
                    value: k,
                  }))}
                />
              </Form.Item>
            </Col>
            <Col span={3}>
              <Form.Item name="priority" label="优先级" initialValue={1}>
                <InputNumber min={1} max={99} className="w-full" />
              </Form.Item>
            </Col>
            <Col span={5}>
              <Form.Item name="triggerTiming" label="触发阶段" initialValue="BEFORE_SAVE">
                <Select
                  options={[
                    { label: '保存前拦截 (BEFORE_SAVE)', value: 'BEFORE_SAVE' },
                    { label: '输入时提示 (ON_INPUT)', value: 'ON_INPUT' },
                  ]}
                />
              </Form.Item>
            </Col>
          </Row>

          <div className="mb-3">
            <div className="text-xs font-bold text-gray-800 mb-1.5">
              第一步：选择业务配置模式（按正向业务意图直觉配置，无需手动逻辑取反）
            </div>
            <Row gutter={8}>
              {(Object.keys(PATTERN_META) as RulePattern[]).map((pk) => {
                const meta = PATTERN_META[pk];
                const selected = pattern === pk;
                return (
                  <Col span={6} key={pk}>
                    <div
                      onClick={() => handlePatternChange(pk)}
                      className={`cursor-pointer p-2.5 rounded-lg border transition-all h-full ${
                        selected
                          ? 'border-blue-500 bg-blue-50/70 shadow-sm'
                          : 'border-gray-200 bg-white hover:border-blue-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <Tag color={meta.color} className="m-0 text-[11px] font-semibold">
                          {meta.code}
                        </Tag>
                        {selected && <CheckCircleOutlined className="text-blue-600 text-xs" />}
                      </div>
                      <div className="text-xs font-bold text-gray-900">{meta.shortLabel}</div>
                      <div className="text-[11px] text-gray-500 mt-0.5 leading-snug">{meta.desc}</div>
                    </div>
                  </Col>
                );
              })}
            </Row>
          </div>

          {pattern === 'UNIQUENESS_CHECK' && (
            <Card
              size="small"
              className="bg-slate-50 border-slate-200 mb-3"
              title={<span className="text-xs font-bold">第二步：模式 A · 复合唯一性查重配置（同版本 + 未软删除隔离）</span>}
            >
              <Row gutter={12}>
                <Col span={12}>
                  <div className="text-xs text-gray-700 mb-1 font-medium">联合查重属性组合（支持单字段或多字段复合唯一）</div>
                  <Select
                    mode="multiple"
                    className="w-full"
                    placeholder="选择参与查重的属性"
                    value={uniquenessConfig.fields}
                    onChange={(fields) => setUniquenessConfig((prev) => ({ ...prev, fields }))}
                    options={ownFieldOptions}
                  />
                </Col>
                <Col span={12}>
                  <div className="text-xs text-gray-700 mb-1 font-medium">归一化与查重策略</div>
                  <Select
                    className="w-full"
                    value={uniquenessConfig.normalization}
                    onChange={(normalization) => setUniquenessConfig((prev) => ({ ...prev, normalization }))}
                    options={[
                      { label: '精确比对 (Exact)', value: 'exact' },
                      { label: '忽略大小写与首尾空格 (Trim + Lower)', value: 'case_trim' },
                      { label: '去除中划线/下划线/空格归一化', value: 'strip_symbols' },
                      { label: '文本近似相似度预警 (Fuzzy Similarity)', value: 'fuzzy' },
                    ]}
                  />
                </Col>
              </Row>

              <Row gutter={12} className="mt-3">
                {uniquenessConfig.normalization === 'fuzzy' && (
                  <Col span={6}>
                    <div className="text-xs text-gray-700 mb-1 font-medium">相似度告警阈值 (%)</div>
                    <InputNumber
                      min={50}
                      max={100}
                      className="w-full"
                      value={uniquenessConfig.similarityThreshold ?? 85}
                      onChange={(v) => setUniquenessConfig((prev) => ({ ...prev, similarityThreshold: v || 85 }))}
                    />
                  </Col>
                )}
                <Col span={uniquenessConfig.normalization === 'fuzzy' ? 10 : 16}>
                  <div className="text-xs text-gray-700 mb-1 font-medium">系统保留字 / 黑名单（输入回车添加，可选）</div>
                  <Select
                    mode="tags"
                    className="w-full"
                    placeholder="如 TEST, SYSTEM, ROOT, ADMIN"
                    value={uniquenessConfig.reservedWords || []}
                    onChange={(reservedWords) => setUniquenessConfig((prev) => ({ ...prev, reservedWords }))}
                  />
                </Col>
                <Col span={8}>
                  <Form.Item name="actionType" label="命中后动作级别" initialValue="BLOCK" className="mb-0">
                    <Radio.Group buttonStyle="solid">
                      <Radio.Button value="BLOCK">硬阻断 (BLOCK)</Radio.Button>
                      <Radio.Button value="WARN">建议告警 (WARN)</Radio.Button>
                    </Radio.Group>
                  </Form.Item>
                </Col>
              </Row>
            </Card>
          )}

          {pattern === 'VALUE_ASSERTION' && (
            <>
              {renderPreconditionBuilder('前置生效条件 (IF · 可选)', '仅满足前置条件时才要求下方正向断言')}
              <Card
                size="small"
                className="bg-slate-50 border-slate-200 mb-3"
                title={<span className="text-xs font-bold">第二步：模式 B · 字段正向值域断言（成立则通过，不成立即拦截）</span>}
              >
                <Row gutter={12}>
                  <Col span={8}>
                    <div className="text-xs text-gray-700 mb-1 font-medium">目标约束属性</div>
                    <Select
                      showSearch
                      className="w-full"
                      value={assertionConfig.targetField}
                      onChange={(targetField) => setAssertionConfig((prev) => ({ ...prev, targetField }))}
                      options={ownFieldOptions}
                    />
                  </Col>
                  <Col span={8}>
                    <div className="text-xs text-gray-700 mb-1 font-medium">正向断言类型</div>
                    <Select
                      className="w-full"
                      value={assertionConfig.assertionType}
                      onChange={(assertionType) => {
                        setAssertionConfig((prev) => ({ ...prev, assertionType }));
                        setDimension(assertionType === 'NOT_PLACEHOLDER' ? 'completeness' : 'validity');
                      }}
                      options={[
                        { label: '正则表达式格式匹配 (REGEX)', value: 'REGEX' },
                        { label: '离散枚举白名单 (IN_LIST)', value: 'IN_LIST' },
                        { label: '数值 / 日期有效区间 (BETWEEN)', value: 'BETWEEN' },
                        { label: '排除无效占位符 (NOT_PLACEHOLDER)', value: 'NOT_PLACEHOLDER' },
                        { label: '禁止非法特殊字符 (NO_ILLEGAL_CHARS)', value: 'NO_ILLEGAL_CHARS' },
                      ]}
                    />
                  </Col>
                  <Col span={8}>
                    <Form.Item name="actionType" label="违规动作级别" initialValue="BLOCK" className="mb-0">
                      <Radio.Group buttonStyle="solid">
                        <Radio.Button value="BLOCK">硬阻断 (BLOCK)</Radio.Button>
                        <Radio.Button value="WARN">建议告警 (WARN)</Radio.Button>
                      </Radio.Group>
                    </Form.Item>
                  </Col>
                </Row>

                <div className="mt-3 p-2.5 bg-white rounded border border-gray-200">
                  {assertionConfig.assertionType === 'REGEX' && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs text-gray-700 font-medium">必须匹配的正则表达式</span>
                        <Space size={4} wrap>
                          {REGEX_PRESETS.map((p) => (
                            <Button
                              key={p.label}
                              size="small"
                              type="link"
                              className="p-0 text-[11px]"
                              onClick={() => setAssertionConfig((prev) => ({ ...prev, regexPattern: p.value }))}
                            >
                              [{p.label}]
                            </Button>
                          ))}
                        </Space>
                      </div>
                      <Input
                        className="font-mono"
                        placeholder="如 ^[A-Z]{2}-[0-9]{4}$"
                        value={assertionConfig.regexPattern}
                        onChange={(e) => setAssertionConfig((prev) => ({ ...prev, regexPattern: e.target.value }))}
                      />
                    </div>
                  )}

                  {assertionConfig.assertionType === 'IN_LIST' && (() => {
                    const targetDomainInfo = resolveDomainInfoLive(assertionConfig.targetField);
                    return (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs text-gray-700 font-medium">
                            {targetDomainInfo
                              ? `从「${targetDomainInfo.domainEntityLabel}」引用域中勾选允许取值白名单`
                              : '允许取值白名单（回车添加多个值）'}
                          </span>
                          {targetDomainInfo && (
                            <Tag color="blue" className="m-0 text-[10px]">
                              引用域：{targetDomainInfo.domainEntity} ({targetDomainInfo.options.length}项)
                            </Tag>
                          )}
                        </div>
                        <Select
                          mode={targetDomainInfo ? 'multiple' : 'tags'}
                          showSearch
                          allowClear
                          className="w-full"
                          placeholder={
                            targetDomainInfo
                              ? `选择「${targetDomainInfo.domainEntityLabel}」允许的域值...`
                              : '例如：0%, 6%, 9%, 13% 或 USD, CNY, EUR'
                          }
                          value={assertionConfig.allowedValues || []}
                          onChange={(allowedValues) => setAssertionConfig((prev) => ({ ...prev, allowedValues }))}
                          options={
                            targetDomainInfo
                              ? targetDomainInfo.options.map((o) => ({ label: o.label, value: o.value }))
                              : undefined
                          }
                          filterOption={(input, opt) =>
                            String(opt?.label ?? '').toLowerCase().includes(input.toLowerCase())
                          }
                        />
                      </div>
                    );
                  })()}

                  {assertionConfig.assertionType === 'BETWEEN' && (
                    <Row gutter={12}>
                      <Col span={12}>
                        <div className="text-xs text-gray-700 font-medium mb-1">下限值（含，支持数值或 YYYY-MM-DD）</div>
                        <Input
                          placeholder="如 0 或 2020-01-01"
                          value={assertionConfig.minValue}
                          onChange={(e) => setAssertionConfig((prev) => ({ ...prev, minValue: e.target.value }))}
                        />
                      </Col>
                      <Col span={12}>
                        <div className="text-xs text-gray-700 font-medium mb-1">上限值（含，支持数值或 YYYY-MM-DD）</div>
                        <Input
                          placeholder="如 1000 或 2099-12-31"
                          value={assertionConfig.maxValue}
                          onChange={(e) => setAssertionConfig((prev) => ({ ...prev, maxValue: e.target.value }))}
                        />
                      </Col>
                    </Row>
                  )}

                  {assertionConfig.assertionType === 'NOT_PLACEHOLDER' && (
                    <div>
                      <div className="text-xs text-gray-700 font-medium mb-1">
                        视为“伪完整”的禁用占位符黑名单（回车增删）
                      </div>
                      <Select
                        mode="tags"
                        className="w-full"
                        value={assertionConfig.placeholders || DEFAULT_PLACEHOLDERS}
                        onChange={(placeholders) => setAssertionConfig((prev) => ({ ...prev, placeholders }))}
                      />
                    </div>
                  )}

                  {assertionConfig.assertionType === 'NO_ILLEGAL_CHARS' && (
                    <div>
                      <div className="text-xs text-gray-700 font-medium mb-1">禁止出现的非法字符集</div>
                      <Input
                        className="font-mono"
                        value={assertionConfig.illegalChars || '@#$%^&*<>'}
                        onChange={(e) => setAssertionConfig((prev) => ({ ...prev, illegalChars: e.target.value }))}
                      />
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}

          {pattern === 'CONDITIONAL_LOGIC' && (
            <>
              {renderPreconditionBuilder('前置触发条件 (IF)', '支持跨实体属性路径与字段间直接比较')}
              <Card
                size="small"
                className="bg-slate-50 border-slate-200 mb-3"
                title={<span className="text-xs font-bold">第二步：模式 C · 联动动作与正向逻辑断言 (THEN)</span>}
              >
                <Form.Item name="actionType" label="动作形式" initialValue="REQUIRE" className="mb-2.5">
                  <Radio.Group
                    buttonStyle="solid"
                    onChange={(e) => {
                      const val = e.target.value;
                      setDimension(val === 'REQUIRE' ? 'completeness' : 'accuracy');
                    }}
                  >
                    <Radio.Button value="REQUIRE">联动多字段必填 (REQUIRE)</Radio.Button>
                    <Radio.Button value="ASSERT">正向跨字段断言 (ASSERT)</Radio.Button>
                    <Radio.Button value="BLOCK">异常条件硬阻断 (BLOCK)</Radio.Button>
                    <Radio.Button value="WARN">业务建议告警 (WARN)</Radio.Button>
                  </Radio.Group>
                </Form.Item>

                {formActionType === 'REQUIRE' && (
                  <Form.Item
                    name="actionFields"
                    label="强制必填属性列表（支持一次指定多个联动必填字段）"
                    className="mb-0"
                  >
                    <Select mode="multiple" placeholder="多选需要强制必填的属性" options={ownFieldOptions} />
                  </Form.Item>
                )}

                {formActionType === 'ASSERT' && (() => {
                  const assertDomainInfo = resolveDomainInfoLive(conditionalAssertion.leftField);
                  return (
                    <div className="bg-white p-2.5 rounded border border-blue-200">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs text-blue-800 font-medium">
                          正向成立的业务关系（表达式为 True 即通过校验，为 False 则阻断）：
                        </span>
                        {assertDomainInfo && conditionalAssertion.rightSource === 'literal' && (
                          <Tag color="blue" className="m-0 text-[10px]">
                            已自动加载域值：{assertDomainInfo.domainEntityLabel} ({assertDomainInfo.options.length}项)
                          </Tag>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Select
                          showSearch
                          style={{ width: 230 }}
                          value={conditionalAssertion.leftField}
                          onChange={(leftField) => {
                            const nextDom = resolveDomainInfoLive(leftField);
                            setConditionalAssertion((prev) => ({
                              ...prev,
                              leftField,
                              ...(prev.rightSource === 'literal' && nextDom ? { rightValue: '' } : {}),
                            }));
                          }}
                          options={groupedFieldOptions}
                          filterOption={(input, opt) =>
                            String(opt?.label ?? '').toLowerCase().includes(input.toLowerCase())
                          }
                        />
                        <Select
                          style={{ width: 122 }}
                          value={conditionalAssertion.operator}
                          onChange={(operator) => setConditionalAssertion((prev) => ({ ...prev, operator }))}
                          options={[
                            { label: '>= 大于等于', value: '>=' },
                            { label: '<= 小于等于', value: '<=' },
                            { label: '> 大于', value: '>' },
                            { label: '< 小于', value: '<' },
                            { label: '= 等于', value: '==' },
                            { label: '!= 不等于', value: '!=' },
                            { label: 'IN 属于集合', value: 'IN_LIST' },
                            { label: '包含', value: 'CONTAINS' },
                          ]}
                        />
                        <Select
                          style={{ width: 112 }}
                          value={conditionalAssertion.rightSource}
                          onChange={(rightSource) =>
                            setConditionalAssertion((prev) => ({
                              ...prev,
                              rightSource,
                              rightValue: rightSource === 'field' ? activeEntity.attributes?.[1]?.name || 'Name' : '',
                            }))
                          }
                          options={[
                            { label: '比对其他字段', value: 'field' },
                            { label: assertDomainInfo ? '引用域值' : '固定常量', value: 'literal' },
                          ]}
                        />
                        {conditionalAssertion.rightSource === 'field' ? (
                          <Select
                            showSearch
                            className="flex-1"
                            value={conditionalAssertion.rightValue}
                            onChange={(rightValue) => setConditionalAssertion((prev) => ({ ...prev, rightValue }))}
                            options={groupedFieldOptions}
                          />
                        ) : (
                          renderSmartValueInput(
                            conditionalAssertion.leftField,
                            conditionalAssertion.operator,
                            conditionalAssertion.rightValue,
                            (nextVal) =>
                              setConditionalAssertion((prev) => ({
                                ...prev,
                                rightValue: Array.isArray(nextVal) ? nextVal.join(', ') : String(nextVal ?? ''),
                              })),
                            { placeholder: '输入常量值', forceStringList: true }
                          )
                        )}
                      </div>
                    </div>
                  );
                })()}

                {(formActionType === 'BLOCK' || formActionType === 'WARN') && (
                  <Form.Item name="actionField" label="违规高亮定位属性" initialValue="Name" className="mb-0">
                    <Select showSearch options={ownFieldOptions} />
                  </Form.Item>
                )}
              </Card>
            </>
          )}

          {pattern === 'AUTO_FILL' && (
            <>
              {renderPreconditionBuilder('触发前置条件 (IF · 可选)', '满足条件时执行下方自动清洗/补齐')}
              <Card
                size="small"
                className="bg-emerald-50/40 border-emerald-200 mb-3"
                title={<span className="text-xs font-bold text-emerald-900">第二步：模式 D · 智能补齐与文本格式清洗</span>}
              >
                <Row gutter={12}>
                  <Col span={8}>
                    <div className="text-xs text-gray-700 mb-1 font-medium">目标赋值 / 清洗属性</div>
                    <Select
                      showSearch
                      className="w-full"
                      value={autoFillConfig.targetField}
                      onChange={(targetField) => setAutoFillConfig((prev) => ({ ...prev, targetField }))}
                      options={ownFieldOptions}
                    />
                  </Col>
                  <Col span={8}>
                    <div className="text-xs text-gray-700 mb-1 font-medium">清洗补齐策略</div>
                    <Select
                      className="w-full"
                      value={autoFillConfig.strategy}
                      onChange={(strategy) => setAutoFillConfig((prev) => ({ ...prev, strategy }))}
                      options={[
                        { label: '仅在空值时补齐默认值 (WHEN_EMPTY)', value: 'WHEN_EMPTY' },
                        { label: '条件满足时强制覆盖赋值 (OVERWRITE)', value: 'OVERWRITE' },
                        { label: '去除首尾空格并转大写 (TRIM_UPPER)', value: 'TRIM_UPPER' },
                      ]}
                    />
                  </Col>
                  {autoFillConfig.strategy !== 'TRIM_UPPER' && (() => {
                    const fillDomainInfo = resolveDomainInfoLive(autoFillConfig.targetField);
                    return (
                      <Col span={8}>
                        <div className="text-xs text-gray-700 mb-1 font-medium">
                          {fillDomainInfo
                            ? `标准默认域值 (${fillDomainInfo.domainEntityLabel})`
                            : '标准默认值'}
                        </div>
                        {renderSmartValueInput(
                          autoFillConfig.targetField,
                          '==',
                          autoFillConfig.fillValue,
                          (v) => setAutoFillConfig((prev) => ({ ...prev, fillValue: String(v ?? '') })),
                          { className: 'w-full', placeholder: '如 USD {US dollar} 或 100' }
                        )}
                      </Col>
                    );
                  })()}
                </Row>
              </Card>
            </>
          )}

          <Form.Item
            name="actionMessage"
            label={pattern === 'AUTO_FILL' ? '清洗回显提示文案' : '业务失败提示与修复指引文案'}
            rules={[{ required: true, message: '请配置清晰的业务提示文案' }]}
          >
            <Input placeholder="例如：重订购点不得高于安全库存，请核实库存水位配置" />
          </Form.Item>

          <Divider className="my-2.5" />
          <div className="bg-slate-50 p-2.5 rounded border border-slate-200 flex items-center justify-between">
            <div className="text-xs text-gray-700">
              <Text strong>规则语义预览：</Text>
              <span className="text-blue-700">{summarizeRuleLogic(previewRuleObj)}</span>
            </div>
            <Button size="small" type="link" icon={<CodeOutlined />} onClick={() => setActiveTab('preview')}>
              查看完整 JSON Logic / SQL 下推
            </Button>
          </div>
        </Form>
      )}
    </Drawer>
  );
};
