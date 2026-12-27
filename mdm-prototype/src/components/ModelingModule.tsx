import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Divider,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Popconfirm,
  Radio,
  Row,
  Select,
  Space,
  Statistic,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Tree,
  Typography,
} from 'antd';
import type { DataNode } from 'antd/es/tree';
import {
  ApartmentOutlined,
  ArrowDownOutlined,
  ArrowLeftOutlined,
  ArrowUpOutlined,
  BranchesOutlined,
  CodeOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  LockOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  TableOutlined,
} from '@ant-design/icons';
import {
  derivePhysicalTableName,
  deriveStagingTableName,
  generateStagingTableDdl,
  getEntityStagingTableName,
} from '../utils/importEngine';
import {
  MASK_RULE_OPTIONS,
  SECURITY_LEVEL_META,
  maskValueByRule,
} from '../utils/securityMask';
import type {
  AttributeDef,
  BusinessRule,
  DerivedHierarchyDef,
  DerivedHierarchyLevel,
  EntityMeta,
  MdmVersion,
  MemberRecord,
  ModelKey,
  ModelMeta,
  ValidationLaunchRequest,
} from '../types';
import { RuleStudioPanel } from './rules/RuleStudioPanel';

const { Text, Paragraph } = Typography;

const DATE_FORMAT_OPTIONS = [
  'yyyy/mm/dd',
  'yyyy-mm-dd',
  'yyyy/mm/dd HH24:MI:ss',
  'yyyy-mm-dd HH24:MI:ss',
  'HH24:MI:ss',
  'HH24:MI:ss.sss',
];

const NUMBER_MASK_OPTIONS = [
  { label: '-#,###.## (千分位+负数)', value: '-#,###.##' },
  { label: '(#,###,##) (千分位+负数)', value: '(#,###,##)' },
  { label: '-####.## (无千分位+负数)', value: '-####.##' },
  { label: '(####,##) (无千分位+负数)', value: '(####,##)' },
];

interface ModelingModuleProps {
  models: Record<string, ModelMeta>;
  onUpdateModels: React.Dispatch<React.SetStateAction<Record<string, ModelMeta>>>;
  modelKey: ModelKey;
  onSelectModel: (key: ModelKey) => void;
  rules: BusinessRule[];
  onUpdateRules: (rules: BusinessRule[]) => void;
  onUpdateVersions?: React.Dispatch<React.SetStateAction<MdmVersion[]>>;
  onUpdateDataMap?: React.Dispatch<React.SetStateAction<Record<string, Record<string, MemberRecord[]>>>>;
  dataMap?: Record<string, Record<string, MemberRecord[]>>;
  viewMode?: 'overview' | 'studio';
  onViewModeChange?: (mode: 'overview' | 'studio') => void;
  currentVersion?: MdmVersion;
  onOpenValidation?: (req: ValidationLaunchRequest) => void;
}

export const ModelingModule: React.FC<ModelingModuleProps> = ({
  models,
  onUpdateModels,
  modelKey,
  onSelectModel,
  rules,
  onUpdateRules,
  onUpdateVersions,
  onUpdateDataMap,
  dataMap = {},
  viewMode,
  onViewModeChange,
  currentVersion,
  onOpenValidation,
}) => {
  // 方案一：全局 Header 动态面包屑一体化（受控 / 自管 viewMode）
  const [internalViewMode, setInternalViewMode] = useState<'overview' | 'studio'>('overview');
  const activeViewMode = viewMode ?? internalViewMode;
  const setViewMode = (mode: 'overview' | 'studio') => {
    if (onViewModeChange) {
      onViewModeChange(mode);
    } else {
      setInternalViewMode(mode);
    }
  };
  const [modelSearchText, setModelSearchText] = useState('');
  const [entitySiderCollapsed, setEntitySiderCollapsed] = useState(false);

  // 当前激活模型与实体
  const currentModel = models[modelKey] || Object.values(models)[0];
  const [selectedEntityKey, setSelectedEntityKey] = useState<string>(
    currentModel?.entities[0]?.key || ''
  );
  const activeEntity =
    currentModel?.entities.find((e) => e.key === selectedEntityKey) ||
    currentModel?.entities[0] || {
      key: 'default',
      name: 'Default',
      cnName: '默认实体',
      tableName: 'mdm_default',
      entityType: 'Main' as const,
      softDelete: true,
      auditLog: true,
      description: '暂无实体',
      attributes: [],
    };

  // 模型管理弹窗状态
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [modelModalMode, setModelModalMode] = useState<'add' | 'edit'>('add');
  const [editingModelKey, setEditingModelKey] = useState<string | null>(null);
  const [modelForm] = Form.useForm();

  // 实体管理弹窗状态
  const [entityModalOpen, setEntityModalOpen] = useState(false);
  const [entityModalMode, setEntityModalMode] = useState<'add' | 'edit'>('add');
  const [editingEntityKey, setEditingEntityKey] = useState<string | null>(null);
  const [tableNameCustomized, setTableNameCustomized] = useState(false);
  const [entityForm] = Form.useForm();
  const watchedEntityKey = Form.useWatch('key', entityForm) as string | undefined;
  const watchedTableName = Form.useWatch('tableName', entityForm) as string | undefined;
  const editingEntityMeta =
    entityModalMode === 'edit' && editingEntityKey
      ? currentModel?.entities.find((e) => e.key === editingEntityKey)
      : undefined;
  const previewStagingTableName =
    entityModalMode === 'edit' && editingEntityMeta?.stagingTableName
      ? editingEntityMeta.stagingTableName
      : watchedTableName?.trim() || watchedEntityKey?.trim()
        ? deriveStagingTableName(watchedTableName, currentModel?.key, watchedEntityKey || editingEntityKey || undefined)
        : '';

  const existingTableNames = useMemo(() => {
    const used = new Set<string>([
      'mdm_model',
      'mdm_entity',
      'mdm_attribute',
      'mdm_derived_hierarchy',
      'mdm_derived_hierarchy_level',
      'mdm_collection',
      'mdm_collection_member',
      'mdm_model_version',
      'mdm_version_flag',
      'mdm_business_rule',
      'mdm_rule_set_version',
      'mdm_validation_job',
      'mdm_import_batch',
      'mdm_staging_row',
      'mdm_subscription_view',
      'mdm_push_target',
      'mdm_api_client',
      'sys_audit_log',
      'sys_org',
      'sys_role',
      'sys_user',
    ]);
    Object.values(models).forEach((m) => {
      m.entities.forEach((e) => {
        const t = e.tableName.trim().toLowerCase();
        const s = getEntityStagingTableName(e, m.key).trim().toLowerCase();
        used.add(t);
        used.add(`${t}_tr`);
        used.add(`${t}_an`);
        used.add(s);
      });
    });
    return used;
  }, [models]);

  const tableConflictMessage = useMemo(() => {
    if (!entityModalOpen || entityModalMode !== 'add') return undefined;
    const tbl = (watchedTableName || '').trim().toLowerCase();
    if (!tbl || !/^[a-z][a-z0-9_]*$/.test(tbl)) return undefined;
    if (tbl.length > 60) return '物理存储表名长度不能超过 60 个字符';
    const stg = deriveStagingTableName(tbl, currentModel?.key, watchedEntityKey);
    if (tbl === stg) return `物理存储表名与暂存表名不能相同: ${tbl}`;
    if (existingTableNames.has(tbl) || existingTableNames.has(`${tbl}_tr`) || existingTableNames.has(`${tbl}_an`)) {
      return `物理存储表名已存在，不可重复创建: ${tbl}`;
    }
    if (existingTableNames.has(stg)) {
      return `派生的暂存表名已存在，不可重复创建: ${stg}`;
    }
    return undefined;
  }, [entityModalOpen, entityModalMode, watchedTableName, watchedEntityKey, currentModel?.key, existingTableNames]);

  useEffect(() => {
    if (!entityModalOpen || entityModalMode !== 'add' || tableNameCustomized) return;
    const autoTable = derivePhysicalTableName(currentModel?.key, watchedEntityKey);
    entityForm.setFieldValue('tableName', autoTable);
  }, [entityModalOpen, entityModalMode, tableNameCustomized, currentModel?.key, watchedEntityKey, entityForm]);

  // 属性管理弹窗状态
  const [attrModalOpen, setAttrModalOpen] = useState(false);
  const [attrModalMode, setAttrModalMode] = useState<'add' | 'edit'>('add');
  const [editingAttrName, setEditingAttrName] = useState<string | null>(null);
  const [attrForm] = Form.useForm();

  // 实体属性列表直接取 activeEntity.attributes
  const entityAttrs = activeEntity.attributes || [];

  const updateActiveEntityAttributes = (newAttrs: AttributeDef[]) => {
    const updatedEntities = currentModel.entities.map((e) => {
      if (e.key === activeEntity.key) {
        return { ...e, attributes: newAttrs };
      }
      return e;
    });
    onUpdateModels((prev) => ({
      ...prev,
      [currentModel.key]: {
        ...currentModel,
        entities: updatedEntities,
      },
    }));
  };

  // 派生层级管理状态
  const [dhModalOpen, setDhModalOpen] = useState(false);
  const [dhModalMode, setDhModalMode] = useState<'add' | 'edit'>('add');
  const [editingDhId, setEditingDhId] = useState<string | null>(null);
  const [dhLevels, setDhLevels] = useState<DerivedHierarchyLevel[]>([]);
  const [dhForm] = Form.useForm();

  // 预览层级弹窗状态
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewDh, setPreviewDh] = useState<DerivedHierarchyDef | null>(null);

  const currentModelHierarchies = currentModel.derivedHierarchies || [];

  const updateModelHierarchies = (newHierarchies: DerivedHierarchyDef[]) => {
    onUpdateModels((prev) => ({
      ...prev,
      [currentModel.key]: {
        ...currentModel,
        derivedHierarchies: newHierarchies,
      },
    }));
  };

  const handleOpenAddDh = () => {
    setDhModalMode('add');
    setEditingDhId(null);
    dhForm.resetFields();
    dhForm.setFieldsValue({
      code: `DH_${currentModel.key.toUpperCase()}_TREE`,
      name: `${currentModel.cnName.split(' (')[0]}层级分类树`,
      anchorNullRecursions: true,
      description: '',
    });

    const defaultRoot =
      currentModel.entities.find((e) => e.entityType === 'Domain') || currentModel.entities[0];
    const defaultLeaf =
      currentModel.entities.find((e) => e.entityType === 'Main') ||
      currentModel.entities[1] ||
      currentModel.entities[0];
    const candidateFk = defaultLeaf?.attributes?.find(
      (a) => a.domainEntity === defaultRoot?.key
    )?.name;

    setDhLevels([
      {
        level: 1,
        entityKey: defaultRoot?.key || 'Category',
        displayName: defaultRoot?.cnName?.split(' (')[0] || '根分类',
      },
      {
        level: 2,
        entityKey: defaultLeaf?.key || 'Product',
        foreignKeyAttr: candidateFk || defaultLeaf?.attributes?.[0]?.name,
        displayName: defaultLeaf?.cnName?.split(' (')[0] || '子级',
      },
    ]);
    setDhModalOpen(true);
  };

  const handleOpenEditDh = (dh: DerivedHierarchyDef) => {
    setDhModalMode('edit');
    setEditingDhId(dh.id);
    dhForm.setFieldsValue({
      code: dh.code,
      name: dh.name,
      description: dh.description,
      anchorNullRecursions: dh.anchorNullRecursions ?? true,
    });
    setDhLevels(dh.levels ? dh.levels.map((l, i) => ({ ...l, level: i + 1 })) : []);
    setDhModalOpen(true);
  };

  const handleSaveDh = async () => {
    const vals = await dhForm.validateFields();
    if (dhLevels.length < 2) {
      message.error('派生层级至少需配置 2 个级别（1个顶层分类实体 + 1个底层实体）');
      return;
    }
    for (let i = 1; i < dhLevels.length; i++) {
      if (!dhLevels[i].foreignKeyAttr) {
        message.error(`第 ${i + 1} 级「${dhLevels[i].displayName || dhLevels[i].entityKey}」必须选择关联上一级实体的外键属性！`);
        return;
      }
    }

    const reindexedLevels: DerivedHierarchyLevel[] = dhLevels.map((l, idx) => ({
      level: idx + 1,
      entityKey: l.entityKey,
      foreignKeyAttr: idx === 0 ? undefined : l.foreignKeyAttr,
      displayName: l.displayName || l.entityKey,
    }));

    if (dhModalMode === 'add') {
      const newDh: DerivedHierarchyDef = {
        id: `dh_${Date.now()}`,
        code: vals.code.trim().toUpperCase(),
        name: vals.name.trim(),
        description: vals.description?.trim() || '',
        anchorNullRecursions: !!vals.anchorNullRecursions,
        levels: reindexedLevels,
      };
      updateModelHierarchies([...currentModelHierarchies, newDh]);
      message.success(`已创建派生层级「${newDh.name}」`);
    } else if (dhModalMode === 'edit' && editingDhId) {
      const updated = currentModelHierarchies.map((dh) => {
        if (dh.id === editingDhId) {
          return {
            ...dh,
            code: vals.code.trim().toUpperCase(),
            name: vals.name.trim(),
            description: vals.description?.trim() || '',
            anchorNullRecursions: !!vals.anchorNullRecursions,
            levels: reindexedLevels,
          };
        }
        return dh;
      });
      updateModelHierarchies(updated);
      message.success(`派生层级「${vals.name}」已更新`);
    }

    setDhModalOpen(false);
    dhForm.resetFields();
  };

  const handleDeleteDh = (id: string) => {
    const target = currentModelHierarchies.find((d) => d.id === id);
    const updated = currentModelHierarchies.filter((d) => d.id !== id);
    updateModelHierarchies(updated);
    message.success(`已删除派生层级「${target?.name || id}」`);
  };

  const handlePreviewDh = (dh: DerivedHierarchyDef) => {
    setPreviewDh(dh);
    setPreviewModalOpen(true);
  };

  const handleAddDhLevel = () => {
    const lastLevel = dhLevels[dhLevels.length - 1];
    const unusedEntity =
      currentModel.entities.find((e) => !dhLevels.some((l) => l.entityKey === e.key)) ||
      currentModel.entities[0];
    const candidateFk = unusedEntity?.attributes?.find(
      (a) => a.domainEntity === lastLevel?.entityKey
    )?.name;

    setDhLevels((prev) => [
      ...prev,
      {
        level: prev.length + 1,
        entityKey: unusedEntity.key,
        foreignKeyAttr: candidateFk || unusedEntity?.attributes?.find((a) => a.kind === 'domain')?.name,
        displayName: unusedEntity.cnName.split(' (')[0],
      },
    ]);
  };

  const handleRemoveDhLevel = (index: number) => {
    if (dhLevels.length <= 2) {
      message.warning('派生层级至少需保留 2 个级别');
      return;
    }
    setDhLevels((prev) =>
      prev.filter((_, i) => i !== index).map((l, i) => ({ ...l, level: i + 1 }))
    );
  };

  const handleMoveUpDhLevel = (index: number) => {
    if (index <= 0) return;
    const next = [...dhLevels];
    const temp = next[index];
    next[index] = next[index - 1];
    next[index - 1] = temp;
    setDhLevels(next.map((l, i) => ({ ...l, level: i + 1 })));
  };

  const handleMoveDownDhLevel = (index: number) => {
    if (index >= dhLevels.length - 1) return;
    const next = [...dhLevels];
    const temp = next[index];
    next[index] = next[index + 1];
    next[index + 1] = temp;
    setDhLevels(next.map((l, i) => ({ ...l, level: i + 1 })));
  };

  const handleUpdateDhLevel = (index: number, patch: Partial<DerivedHierarchyLevel>) => {
    setDhLevels((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const [codeType, setCodeType] = useState<'sql' | 'ts' | 'java' | 'api'>('sql');
  const [testInputCode, setTestInputCode] = useState('AR-5381');
  const [testResult, setTestResult] = useState<string | null>(null);

  // ===================== 模型 CRUD 业务逻辑 =====================

  // 1. 打开新建模型弹窗
  const handleOpenAddModel = () => {
    setModelModalMode('add');
    setEditingModelKey(null);
    modelForm.resetFields();
    setModelModalOpen(true);
  };

  // 2. 打开编辑模型弹窗
  const handleOpenEditModel = (targetModel: ModelMeta) => {
    setModelModalMode('edit');
    setEditingModelKey(targetModel.key);
    modelForm.setFieldsValue({
      key: targetModel.key,
      name: targetModel.name,
      cnName: targetModel.cnName,
      description: targetModel.description,
    });
    setModelModalOpen(true);
  };

  // 3. 提交模型保存（新增 / 编辑）
  const handleSaveModel = async () => {
    const values = await modelForm.validateFields();
    const key = values.key.trim();

    if (modelModalMode === 'add') {
      if (models[key]) {
        message.error(`模型标识 ${key} 已存在，请更换！`);
        return;
      }
      const newModel: ModelMeta = {
        key,
        name: values.name.trim(),
        cnName: values.cnName.trim(),
        description: values.description?.trim() || '',
        entities: [
          {
            key: key,
            name: key,
            cnName: `${values.name.trim()}主实体 (${key})`,
            tableName: derivePhysicalTableName(key, key),
            stagingTableName: deriveStagingTableName(derivePhysicalTableName(key, key), key, key),
            entityType: 'Main',
            softDelete: true,
            auditLog: true,
            description: `核心${values.name.trim()}主数据对象`,
            attributes: [
              {
                name: 'Code',
                label: `${values.name.trim()}编码`,
                kind: 'free',
                dataType: 'String',
                isPrimaryKey: true,
                isUnique: true,
                required: true,
                group: '基本信息',
              },
              {
                name: 'Name',
                label: `${values.name.trim()}名称`,
                kind: 'free',
                dataType: 'String',
                required: true,
                group: '基本信息',
              },
              {
                name: 'Status',
                label: '生效状态',
                kind: 'free',
                dataType: 'String',
                defaultValue: 'Active',
                group: '基本信息',
              },
            ],
          },
        ],
      };

      onUpdateModels((prev) => ({ ...prev, [newModel.key]: newModel }));
      onUpdateVersions?.((prev) => [
        ...prev,
        {
          id: `${newModel.key.toLowerCase()}-v1`,
          modelKey: newModel.key,
          name: 'VERSION_1',
          description: '初始版本快照',
          status: 'Open',
          createdAt: new Date().toISOString().slice(0, 10),
          createdBy: '张明远',
          recordCount: 0,
        },
      ]);
      onUpdateDataMap?.((prev) => ({
        ...prev,
        [newModel.key]: { [newModel.entities[0].key]: [] },
      }));

      message.success(`已成功创建主数据模型「${newModel.cnName}」`);
      onSelectModel(newModel.key);
      setSelectedEntityKey(newModel.entities[0].key);
    } else if (modelModalMode === 'edit' && editingModelKey) {
      onUpdateModels((prev) => {
        const target = prev[editingModelKey];
        if (!target) return prev;
        return {
          ...prev,
          [editingModelKey]: {
            ...target,
            name: values.name.trim(),
            cnName: values.cnName.trim(),
            description: values.description?.trim() || '',
          },
        };
      });
      message.success(`模型「${values.cnName}」信息已更新`);
    }

    setModelModalOpen(false);
    modelForm.resetFields();
  };

  // 4. 克隆模型
  const handleCloneModel = (target: ModelMeta) => {
    const cloneKey = `${target.key}_CLONE`;
    if (models[cloneKey]) {
      message.error(`已存在克隆模型 ${cloneKey}`);
      return;
    }
    const cloned: ModelMeta = {
      ...target,
      key: cloneKey,
      name: `${target.name}_CLONE`,
      cnName: `${target.cnName} (副本)`,
      description: `从 ${target.cnName} 复制创建的主数据模型副本`,
      entities: target.entities.map((e) => ({
        ...e,
        key: `${e.key}_CLONE`,
        name: `${e.name}_CLONE`,
        tableName: derivePhysicalTableName(cloneKey, `${e.key}_CLONE`),
        stagingTableName: deriveStagingTableName(derivePhysicalTableName(cloneKey, `${e.key}_CLONE`), cloneKey, `${e.key}_CLONE`),
        softDelete: true,
        auditLog: true,
        attributes: [...e.attributes],
      })),
    };
    onUpdateModels((prev) => ({ ...prev, [cloneKey]: cloned }));
    message.success(`已成功克隆模型「${cloned.cnName}」`);
  };

  // 5. 删除模型
  const handleDeleteModel = (targetKey: string) => {
    const modelKeys = Object.keys(models);
    if (modelKeys.length <= 1) {
      message.error('系统中至少需要保留一个主数据模型，不可删除！');
      return;
    }
    const targetModel = models[targetKey];
    onUpdateModels((prev) => {
      const next = { ...prev };
      delete next[targetKey];
      return next;
    });

    if (modelKey === targetKey) {
      const remainingKey = modelKeys.find((k) => k !== targetKey) || '';
      onSelectModel(remainingKey);
      if (models[remainingKey]?.entities[0]) {
        setSelectedEntityKey(models[remainingKey].entities[0].key);
      }
    }
    message.success(`已删除模型「${targetModel?.cnName || targetKey}」`);
  };

  // ===================== 实体 CRUD 业务逻辑 =====================

  // 1. 打开新建实体弹窗
  const handleOpenAddEntity = () => {
    setEntityModalMode('add');
    setEditingEntityKey(null);
    setTableNameCustomized(false);
    entityForm.resetFields();
    const hasMain = currentModel.entities.some((e) => e.entityType === 'Main');
    entityForm.setFieldsValue({
      entityType: hasMain ? 'Extend' : 'Main',
      softDelete: true,
      auditLog: true,
    });
    setEntityModalOpen(true);
  };

  // 2. 打开编辑实体弹窗
  const handleOpenEditEntity = (targetEntityMeta: EntityMeta) => {
    setEntityModalMode('edit');
    setEditingEntityKey(targetEntityMeta.key);
    setTableNameCustomized(false);
    entityForm.setFieldsValue({
      key: targetEntityMeta.key,
      name: targetEntityMeta.name,
      cnName: targetEntityMeta.cnName,
      tableName: targetEntityMeta.tableName,
      entityType: targetEntityMeta.entityType,
      softDelete: true,
      auditLog: true,
      description: targetEntityMeta.description,
    });
    setEntityModalOpen(true);
  };

  // 3. 提交实体保存（新增 / 编辑）
  const handleSaveEntity = async () => {
    const values = await entityForm.validateFields();
    const key = values.key.trim();

    if (entityModalMode === 'add') {
      if (currentModel.entities.some((e) => e.key === key)) {
        message.error(`实体标识 ${key} 在当前模型中已存在！`);
        return;
      }
      if (values.entityType === 'Main' && currentModel.entities.some((e) => e.entityType === 'Main')) {
        message.error('当前模型已存在核心主实体，一个模型只允许有一个核心主实体！');
        return;
      }
      const trimmedTable = (values.tableName?.trim() || derivePhysicalTableName(currentModel.key, key)).toLowerCase();
      const autoStgTable = deriveStagingTableName(trimmedTable, currentModel.key, key);
      if (
        trimmedTable === autoStgTable ||
        existingTableNames.has(trimmedTable) ||
        existingTableNames.has(`${trimmedTable}_tr`) ||
        existingTableNames.has(`${trimmedTable}_an`) ||
        existingTableNames.has(autoStgTable)
      ) {
        message.error(`物理存储表名 ${trimmedTable} 或暂存表名 ${autoStgTable} 已存在，不可重复创建！`);
        return;
      }
      const newEntity: EntityMeta = {
        key,
        name: values.name.trim(),
        cnName: values.cnName.trim(),
        tableName: trimmedTable,
        stagingTableName: autoStgTable,
        entityType: values.entityType,
        softDelete: true,
        auditLog: true,
        description: values.description?.trim() || '',
        attributes: [
          {
            name: 'Code',
            label: `${values.name.trim()}编码`,
            kind: 'free',
            dataType: 'String',
            isPrimaryKey: true,
            isUnique: true,
            required: true,
            group: '基本信息',
          },
          {
            name: 'Name',
            label: `${values.name.trim()}名称`,
            kind: 'free',
            dataType: 'String',
            required: true,
            group: '基本信息',
          },
        ],
      };

      const updatedEntities = [...currentModel.entities, newEntity];
      onUpdateModels((prev) => ({
        ...prev,
        [currentModel.key]: {
          ...currentModel,
          entities: updatedEntities,
        },
      }));
      setSelectedEntityKey(newEntity.key);
      message.success(`已在模型中创建实体「${newEntity.cnName}」，并自动生成暂存表 ${autoStgTable}`);
    } else if (entityModalMode === 'edit' && editingEntityKey) {
      const originalEntity = currentModel.entities.find((e) => e.key === editingEntityKey);
      const otherHasMain = currentModel.entities.some(
        (e) => e.key !== editingEntityKey && e.entityType === 'Main'
      );

      if (values.entityType === 'Main' && otherHasMain) {
        message.error('当前模型已存在核心主实体，一个模型只允许有一个核心主实体！');
        return;
      }
      if (originalEntity?.entityType === 'Main' && values.entityType !== 'Main' && !otherHasMain) {
        message.error('每个模型必须保留一个核心主实体，不可修改其分类！');
        return;
      }

      const updatedEntities = currentModel.entities.map((e) => {
        if (e.key === editingEntityKey) {
          return {
            ...e,
            name: values.name.trim(),
            cnName: values.cnName.trim(),
            entityType: values.entityType,
            softDelete: true,
            auditLog: true,
            description: values.description?.trim() || '',
          };
        }
        return e;
      });

      onUpdateModels((prev) => ({
        ...prev,
        [currentModel.key]: {
          ...currentModel,
          entities: updatedEntities,
        },
      }));
      message.success(`实体「${values.cnName}」元属性已更新`);
    }

    setEntityModalOpen(false);
    entityForm.resetFields();
  };

  // 4. 删除实体
  const handleDeleteEntity = (targetKey: string) => {
    if (currentModel.entities.length <= 1) {
      message.error('当前模型下至少需保留一个实体，不可删除！');
      return;
    }
    const targetEntityItem = currentModel.entities.find((e) => e.key === targetKey);
    if (targetEntityItem?.entityType === 'Main') {
      message.error('核心主实体是模型的核心业务对象，每个模型必须有一个核心主实体，不可删除！');
      return;
    }

    const updatedEntities = currentModel.entities.filter((e) => e.key !== targetKey);

    onUpdateModels((prev) => ({
      ...prev,
      [currentModel.key]: {
        ...currentModel,
        entities: updatedEntities,
      },
    }));

    if (selectedEntityKey === targetKey) {
      setSelectedEntityKey(updatedEntities[0].key);
    }
    message.success(`已删除实体「${targetEntityItem?.cnName || targetKey}」`);
  };

  // ===================== 树数据与代码生成 =====================

  const modelTreeData: DataNode[] = useMemo(() => {
    const mainEntities = (currentModel?.entities || []).filter((e) => e.entityType === 'Main');
    const extendEntities = (currentModel?.entities || []).filter((e) => e.entityType === 'Extend');
    const domainEntities = (currentModel?.entities || []).filter((e) => e.entityType === 'Domain');

    const renderEntityNode = (e: EntityMeta) => {
      const chineseName = e.cnName ? e.cnName.split(' (')[0] : e.name;
      const tagColor =
        e.entityType === 'Main'
          ? 'blue'
          : e.entityType === 'Extend'
            ? 'purple'
            : 'default';
      const tagLabel =
        e.entityType === 'Main'
          ? '主要'
          : e.entityType === 'Extend'
            ? '扩展'
            : '字典';
      const nodeIcon =
        e.entityType === 'Main' ? (
          <DatabaseOutlined />
        ) : e.entityType === 'Extend' ? (
          <BranchesOutlined />
        ) : (
          <TableOutlined />
        );

      return {
        key: e.key,
        title: (
          <div className="flex items-center justify-between gap-1.5 w-full min-w-0 pr-1">
            <span className="truncate text-xs font-medium" title={`${e.cnName} (${e.name})`}>
              {chineseName}
            </span>
            <Tag
              color={tagColor}
              className="m-0 text-[10px] px-1.5 py-0 leading-[16px] shrink-0"
            >
              {tagLabel}
            </Tag>
          </div>
        ),
        icon: nodeIcon,
      };
    };

    const treeGroups: DataNode[] = [
      {
        key: 'group-main',
        title: (
          <span className="font-semibold text-xs uppercase tracking-wider text-gray-500">
            核心主实体 ({mainEntities.length})
          </span>
        ),
        selectable: false,
        children: mainEntities.map(renderEntityNode),
      },
    ];

    if (extendEntities.length > 0) {
      treeGroups.push({
        key: 'group-extend',
        title: (
          <span className="font-semibold text-xs uppercase tracking-wider text-gray-500">
            扩展实体 ({extendEntities.length})
          </span>
        ),
        selectable: false,
        children: extendEntities.map(renderEntityNode),
      });
    }

    treeGroups.push({
      key: 'group-domain',
      title: (
        <span className="font-semibold text-xs uppercase tracking-wider text-gray-500">
          域引用 ({domainEntities.length})
        </span>
      ),
      selectable: false,
      children: domainEntities.map(renderEntityNode),
    });

    return treeGroups;
  }, [currentModel]);

  const generatedCode = useMemo(() => {
    if (codeType === 'sql') {
      const cols = entityAttrs.map((a) => {
        const sqlType =
          a.dataType === 'Number'
            ? `DECIMAL(18, ${a.precision ?? 2})`
            : a.dataType === 'DateTime' || a.dataType === 'Date'
              ? 'TIMESTAMP'
              : a.dataType === 'Link'
                ? `VARCHAR(${a.length || 255})`
                : a.kind === 'file'
                  ? 'VARCHAR(512)'
                  : a.kind === 'domain'
                    ? 'VARCHAR(64)'
                    : `VARCHAR(${a.length || 100})`;
        return `  ${a.name.padEnd(24, ' ')} ${sqlType}, -- ${a.label}`;
      });
      return `CREATE TABLE ${activeEntity.tableName} (
  member_muid              UUID NOT NULL UNIQUE,
  validation_status        VARCHAR(32) DEFAULT '验证成功',
  revision_id              BIGINT NOT NULL,
${cols.join('\n')}
  active_status            BOOLEAN NOT NULL DEFAULT TRUE,
  is_deleted               BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

${generateStagingTableDdl(activeEntity, currentModel?.key)}`;
    }
    if (codeType === 'ts') {
      const fields = entityAttrs.map((a) => {
        const tsType =
          a.dataType === 'Number'
            ? 'number'
            : a.dataType === 'DateTime' || a.dataType === 'Date'
              ? 'string | Date'
              : 'string';
        return `  /** ${a.label} (${a.kind === 'domain' ? `DomainRef:${a.domainEntity}` : a.dataType}) */
  ${a.name}?: ${tsType};`;
      });
      return `export interface ${activeEntity.name}Entity {
  $MemberMuid$: string;
  $ValidationStatus$: '验证成功' | '存在业务规则告警' | '校验失败';
  $RevisionId$: number;
  /** 启停状态：true 启用 / false 停用 */
  active_status?: boolean;
  /** 软删除系统字段：false 未删除 / true 软删除 */
  isDeleted?: boolean;
${fields.join('\n')}
}`;
    }
    if (codeType === 'java') {
      const fields = entityAttrs.map((a) => {
        const jType =
          a.dataType === 'Number'
            ? 'BigDecimal'
            : a.dataType === 'DateTime' || a.dataType === 'Date'
              ? 'LocalDateTime'
              : 'String';
        return `    private ${jType} ${a.name.charAt(0).toLowerCase() + a.name.slice(1)}; // ${a.label}`;
      });
      return `@Entity
@Table(name = "${activeEntity.tableName}")
public class ${activeEntity.name} {
    @Id
    private UUID memberMuid;
    private Boolean activeStatus = true; // 启停状态：true 启用 / false 停用
    private Boolean isDeleted = false;   // 软删除系统字段
${fields.join('\n')}
}`;
    }
    return `openapi: 3.0.3
info:
  title: MDM ${currentModel.name} - ${activeEntity.name} API
  version: 1.0.0
paths:
  /api/v1/mdm/${currentModel.key.toLowerCase()}/${activeEntity.key.toLowerCase()}:
    get:
      summary: 查询 ${activeEntity.cnName} 主数据成员
      parameters:
        - name: versionFlag
          in: query
          schema: { type: string, default: Current }
    post:
      summary: 写入或更新 ${activeEntity.name} 成员并执行业务规则校验`;
  }, [codeType, entityAttrs, activeEntity, currentModel]);

  const modelRules = rules.filter((r) => r.modelKey === modelKey);

  // 属性操作处理
  const handleOpenAddAttr = () => {
    setAttrModalMode('add');
    setEditingAttrName(null);
    attrForm.resetFields();
    attrForm.setFieldsValue({
      name: '',
      label: '',
      kind: 'free',
      dataType: 'Text',
      domainModel: currentModel.key,
      domainEntity: undefined,
      length: 100,
      precision: 2,
      numberMask: '-#,###.##',
      dateFormat: 'yyyy-mm-dd',
      displayWidth: 50,
      defaultValue: '',
      securityLevel: 'PUBLIC',
      encrypted: false,
      maskRule: 'none',
      required: false,
      isUnique: false,
    });
    setAttrModalOpen(true);
  };

  const handleOpenEditAttr = (attr: AttributeDef) => {
    setAttrModalMode('edit');
    setEditingAttrName(attr.name);
    const normalizedDataType =
      attr.dataType === 'String'
        ? 'Text'
        : attr.dataType === 'Date'
          ? 'DateTime'
          : attr.dataType || 'Text';

    attrForm.setFieldsValue({
      name: attr.name,
      label: attr.label,
      kind: attr.kind,
      dataType: normalizedDataType,
      domainModel: attr.domainModel || currentModel.key,
      domainEntity: attr.domainEntity,
      length: attr.length ?? (normalizedDataType === 'Link' ? 255 : 100),
      precision: attr.precision ?? 2,
      numberMask: attr.numberMask || '-#,###.##',
      dateFormat: attr.dateFormat || 'yyyy-mm-dd',
      displayWidth: attr.displayWidth ?? 50,
      defaultValue: attr.defaultValue || '',
      securityLevel: attr.securityLevel || (attr.encrypted ? 'CONFIDENTIAL' : attr.maskRule && attr.maskRule !== 'none' ? 'SENSITIVE' : 'PUBLIC'),
      encrypted: !!attr.encrypted,
      maskRule: attr.maskRule || 'none',
      required: !!attr.required,
      isUnique: !!attr.isUnique,
    });
    setAttrModalOpen(true);
  };

  const handleSaveAttr = async () => {
    const vals = await attrForm.validateFields();
    const name = vals.name.trim();
    const currentAttrs = activeEntity.attributes || [];

    if (attrModalMode === 'add') {
      if (currentAttrs.some((a) => a.name === name)) {
        message.error(`属性物理标识 ${name} 已存在，不可重复！`);
        return;
      }
      const newAttr: AttributeDef = {
        name,
        label: vals.label.trim(),
        kind: vals.kind,
        dataType:
          vals.kind === 'domain'
            ? 'DomainRef'
            : vals.kind === 'file'
              ? 'File'
              : vals.dataType || 'Text',
        domainModel: vals.kind === 'domain' ? vals.domainModel || currentModel.key : undefined,
        domainEntity: vals.kind === 'domain' ? vals.domainEntity : undefined,
        length:
          vals.kind === 'free' && (vals.dataType === 'Text' || vals.dataType === 'Link')
            ? vals.length || (vals.dataType === 'Link' ? 255 : 100)
            : undefined,
        precision:
          vals.kind === 'free' && vals.dataType === 'Number'
            ? vals.precision ?? 2
            : undefined,
        numberMask:
          vals.kind === 'free' && vals.dataType === 'Number'
            ? vals.numberMask
            : undefined,
        dateFormat:
          vals.kind === 'free' && vals.dataType === 'DateTime'
            ? vals.dateFormat
            : undefined,
        displayWidth: vals.displayWidth ?? 50,
        defaultValue: vals.defaultValue || '',
        securityLevel: vals.securityLevel || 'PUBLIC',
        encrypted: vals.securityLevel === 'CONFIDENTIAL' ? true : !!vals.encrypted,
        maskRule: vals.maskRule || 'none',
        group: '扩展属性',
        required: !!vals.required,
        isUnique: !!vals.isUnique,
      };
      updateActiveEntityAttributes([...currentAttrs, newAttr]);
      message.success(`已添加属性「${newAttr.label} (${newAttr.name})」`);
    } else if (attrModalMode === 'edit' && editingAttrName) {
      if (
        (editingAttrName === 'Code' || editingAttrName === 'Name') &&
        name !== editingAttrName
      ) {
        message.error(`「${editingAttrName}」是实体的核心基准属性，物理标识不允许修改！`);
        return;
      }
      if (name !== editingAttrName && currentAttrs.some((a) => a.name === name)) {
        message.error(`属性物理标识 ${name} 已被其他属性占用！`);
        return;
      }
      const updatedAttrs = currentAttrs.map((a) => {
        if (a.name === editingAttrName) {
          return {
            ...a,
            name,
            label: vals.label.trim(),
            kind: vals.kind,
            dataType:
              vals.kind === 'domain'
                ? 'DomainRef'
                : vals.kind === 'file'
                  ? 'File'
                  : vals.dataType || 'Text',
            domainModel: vals.kind === 'domain' ? vals.domainModel || currentModel.key : undefined,
            domainEntity: vals.kind === 'domain' ? vals.domainEntity : undefined,
            length:
              vals.kind === 'free' && (vals.dataType === 'Text' || vals.dataType === 'Link')
                ? vals.length || (vals.dataType === 'Link' ? 255 : 100)
                : undefined,
            precision:
              vals.kind === 'free' && vals.dataType === 'Number'
                ? vals.precision ?? 2
                : undefined,
            numberMask:
              vals.kind === 'free' && vals.dataType === 'Number'
                ? vals.numberMask
                : undefined,
            dateFormat:
              vals.kind === 'free' && vals.dataType === 'DateTime'
                ? vals.dateFormat
                : undefined,
            displayWidth: vals.displayWidth ?? 50,
            defaultValue: vals.defaultValue || '',
            securityLevel: a.isPrimaryKey ? 'PUBLIC' : vals.securityLevel || 'PUBLIC',
            encrypted: a.isPrimaryKey ? false : vals.securityLevel === 'CONFIDENTIAL' ? true : !!vals.encrypted,
            maskRule: a.isPrimaryKey ? 'none' : vals.maskRule || 'none',
            required: a.isPrimaryKey ? true : !!vals.required,
            isUnique: a.isPrimaryKey ? true : !!vals.isUnique,
          };
        }
        return a;
      });
      updateActiveEntityAttributes(updatedAttrs);
      message.success(`属性「${vals.label}」配置已更新`);
    }
    setAttrModalOpen(false);
    attrForm.resetFields();
  };

  const handleDeleteAttr = (attrName: string) => {
    if (attrName === 'Code' || attrName === 'Name') {
      message.error(`「${attrName}」是实体的核心基准属性，不允许删除！`);
      return;
    }
    const currentAttrs = activeEntity.attributes || [];
    if (currentAttrs.length <= 1) {
      message.error('实体至少需保留一个属性字段，不可删除！');
      return;
    }
    const updated = currentAttrs.filter((a) => a.name !== attrName);
    updateActiveEntityAttributes(updated);
    message.success(`已删除属性 ${attrName}`);
  };

  const handleMoveUpAttr = (index: number) => {
    const currentAttrs = [...(activeEntity.attributes || [])];
    if (index <= 0) return;
    const temp = currentAttrs[index];
    currentAttrs[index] = currentAttrs[index - 1];
    currentAttrs[index - 1] = temp;
    updateActiveEntityAttributes(currentAttrs);
    message.success('已上移属性');
  };

  const handleMoveDownAttr = (index: number) => {
    const currentAttrs = [...(activeEntity.attributes || [])];
    if (index >= currentAttrs.length - 1) return;
    const temp = currentAttrs[index];
    currentAttrs[index] = currentAttrs[index + 1];
    currentAttrs[index + 1] = temp;
    updateActiveEntityAttributes(currentAttrs);
    message.success('已下移属性');
  };

  // 全局统计数据
  const allModels = Object.values(models);
  const totalEntitiesCount = allModels.reduce((acc, m) => acc + m.entities.length, 0);
  const mainEntitiesCount = allModels.reduce(
    (acc, m) => acc + m.entities.filter((e) => e.entityType === 'Main').length,
    0
  );
  const extendEntitiesCount = allModels.reduce(
    (acc, m) => acc + m.entities.filter((e) => e.entityType === 'Extend').length,
    0
  );
  const domainEntitiesCount = allModels.reduce(
    (acc, m) => acc + m.entities.filter((e) => e.entityType === 'Domain').length,
    0
  );

  // 过滤后的模型
  const filteredModels = allModels.filter(
    (m) =>
      m.name.toLowerCase().includes(modelSearchText.toLowerCase()) ||
      m.cnName.toLowerCase().includes(modelSearchText.toLowerCase()) ||
      m.key.toLowerCase().includes(modelSearchText.toLowerCase())
  );

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* ===================== 一级视图：模型列表 (Model List) ===================== */}
      {activeViewMode === 'overview' && (
        <div className="h-full flex flex-col gap-3 overflow-y-auto pr-1">
          {/* 顶部统计与操作控制条 */}
          <div className="mdm-card p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ApartmentOutlined className="text-xl text-blue-600" />
                  <h2 className="text-base font-bold text-gray-900 m-0">数据模型</h2>
                  <Tag color="blue">{allModels.length} 个模型</Tag>
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  管理主数据模型及其实体、属性和业务规则。
                </div>
              </div>
              <Space>
                <Input
                  prefix={<SearchOutlined className="text-gray-400" />}
                  placeholder="搜索模型名称或标识..."
                  allowClear
                  value={modelSearchText}
                  onChange={(e) => setModelSearchText(e.target.value)}
                  style={{ width: 220 }}
                />
                <Button type="primary" icon={<PlusOutlined />} onClick={handleOpenAddModel}>
                  新建模型
                </Button>
              </Space>
            </div>

            <Divider className="my-3" />

            {/* KPI 指标栏 */}
            <Row gutter={16}>
              <Col span={6}>
                <Card size="small" className="bg-blue-50/50 border-blue-100">
                  <Statistic
                    title={<span className="text-xs text-gray-600">模型总数</span>}
                    value={allModels.length}
                    suffix={<span className="text-xs text-gray-400">套</span>}
                    valueStyle={{ color: '#1677ff', fontWeight: 600, fontSize: 20 }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" className="bg-emerald-50/50 border-emerald-100">
                  <Statistic
                    title={<span className="text-xs text-gray-600">核心主实体 (主要)</span>}
                    value={mainEntitiesCount}
                    suffix={<span className="text-xs text-gray-400">个</span>}
                    valueStyle={{ color: '#059669', fontWeight: 600, fontSize: 20 }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" className="bg-purple-50/50 border-purple-100">
                  <Statistic
                    title={<span className="text-xs text-gray-600">扩展实体 (扩展)</span>}
                    value={extendEntitiesCount}
                    suffix={<span className="text-xs text-gray-400">个</span>}
                    valueStyle={{ color: '#7c3aed', fontWeight: 600, fontSize: 20 }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" className="bg-amber-50/50 border-amber-100">
                  <Statistic
                    title={<span className="text-xs text-gray-600">域引用 (字典)</span>}
                    value={domainEntitiesCount}
                    suffix={<span className="text-xs text-gray-400">个</span>}
                    valueStyle={{ color: '#d97706', fontWeight: 600, fontSize: 20 }}
                  />
                </Card>
              </Col>
            </Row>
          </div>

          {/* 模型卡片网格 */}
          <Row gutter={[16, 16]}>
            {filteredModels.map((m) => {
              const isCurrent = m.key === modelKey;
              const mainCount = m.entities.filter((e) => e.entityType === 'Main').length;
              const extendCount = m.entities.filter((e) => e.entityType === 'Extend').length;
              const domainCount = m.entities.filter((e) => e.entityType === 'Domain').length;

              return (
                <Col xs={24} sm={12} lg={8} key={m.key}>
                  <Card
                    hoverable
                    className={`h-full flex flex-col justify-between border ${
                      isCurrent ? 'border-blue-500 shadow-sm' : 'border-gray-200'
                    }`}
                    bodyStyle={{ padding: 16 }}
                    actions={[
                      <Button
                        type="link"
                        size="small"
                        icon={<ApartmentOutlined />}
                        onClick={() => {
                          onSelectModel(m.key);
                          if (m.entities[0]) {
                            setSelectedEntityKey(m.entities[0].key);
                          }
                          setViewMode('studio');
                        }}
                      >
                        进入建模设计
                      </Button>,
                      <Button
                        type="text"
                        size="small"
                        icon={<EditOutlined />}
                        onClick={() => handleOpenEditModel(m)}
                      >
                        编辑
                      </Button>,
                      <Button
                        type="text"
                        size="small"
                        icon={<CopyOutlined />}
                        onClick={() => handleCloneModel(m)}
                      >
                        克隆
                      </Button>,
                      <Popconfirm
                        title="删除主数据模型"
                        description={`确认彻底删除模型「${m.cnName}」吗？下属所有实体与元数据定义将被移除。`}
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => handleDeleteModel(m.key)}
                      >
                        <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                          删除
                        </Button>
                      </Popconfirm>,
                    ]}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded bg-blue-50 text-blue-600 flex items-center justify-center text-base shrink-0">
                            <DatabaseOutlined />
                          </div>
                          <div>
                            <div className="font-semibold text-sm text-gray-900 leading-tight">
                              {m.cnName}
                            </div>
                            <span className="text-[11px] text-gray-400 font-mono">{m.key}</span>
                          </div>
                        </div>
                        {isCurrent && (
                          <Tag color="success" className="m-0 text-[10px]">
                            当前激活
                          </Tag>
                        )}
                      </div>

                      <Paragraph
                        ellipsis={{ rows: 2 }}
                        className="text-xs text-gray-500 min-h-[36px] mb-3"
                      >
                        {m.description || '暂无业务描述说明。'}
                      </Paragraph>

                      <div className="bg-gray-50 rounded p-2 flex justify-around text-center mb-3 border border-gray-100">
                        <div>
                          <div className="text-xs text-gray-400">主实体</div>
                          <div className="font-semibold text-blue-600 text-sm">{mainCount}</div>
                        </div>
                        <div className="w-px bg-gray-200" />
                        <div>
                          <div className="text-xs text-gray-400">扩展</div>
                          <div className="font-semibold text-purple-600 text-sm">{extendCount}</div>
                        </div>
                        <div className="w-px bg-gray-200" />
                        <div>
                          <div className="text-xs text-gray-400">域引用</div>
                          <div className="font-semibold text-gray-600 text-sm">{domainCount}</div>
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px] text-gray-400 mb-1">实体清单预览:</div>
                        <div className="flex flex-wrap gap-1">
                          {m.entities.slice(0, 4).map((e) => (
                            <Tag key={e.key} className="m-0 text-[10px] px-1 py-0">
                              {e.cnName ? e.cnName.split(' (')[0] : e.name}
                            </Tag>
                          ))}
                          {m.entities.length > 4 && (
                            <Tag className="m-0 text-[10px] px-1 py-0 text-gray-400">
                              +{m.entities.length - 4} ...
                            </Tag>
                          )}
                        </div>
                      </div>
                    </div>
                  </Card>
                </Col>
              );
            })}
          </Row>
        </div>
      )}

      {/* ===================== 二级视图：实体建模工作台 (Entity Studio) ===================== */}
      {activeViewMode === 'studio' && (
        <div className="h-full flex gap-3 overflow-hidden">
          {/* 左侧实体目录树/列表 (支持一键折叠/展开) */}
          <div
            className={`mdm-card transition-all duration-200 shrink-0 flex flex-col overflow-hidden ${
              entitySiderCollapsed ? 'w-12 p-2 items-center' : 'w-72 p-3'
            }`}
          >
            <div
              className={`flex items-center ${
                entitySiderCollapsed ? 'justify-center w-full mb-3 pb-2' : 'justify-between mb-2 pb-2'
              } border-b border-gray-100`}
            >
              {!entitySiderCollapsed && (
                <>
                  <div className="flex items-center gap-1.5 overflow-hidden">
                    <span className="font-semibold text-sm truncate">实体列表</span>
                    <Tag className="m-0 text-[10px]">{currentModel.entities.length}</Tag>
                  </div>
                  <Space size={4}>
                    <Tooltip title="编辑当前模型元信息">
                      <Button
                        size="small"
                        type="text"
                        icon={<EditOutlined />}
                        onClick={() => handleOpenEditModel(currentModel)}
                      />
                    </Tooltip>
                    <Button
                      size="small"
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleOpenAddEntity}
                    >
                      新建实体
                    </Button>
                    <Tooltip title="收起实体列表">
                      <Button
                        type="text"
                        size="small"
                        icon={<MenuFoldOutlined />}
                        onClick={() => setEntitySiderCollapsed(true)}
                        className="text-gray-500 hover:text-gray-800"
                      />
                    </Tooltip>
                  </Space>
                </>
              )}
              {entitySiderCollapsed && (
                <Tooltip title="展开实体列表" placement="right">
                  <Button
                    type="text"
                    size="small"
                    icon={<MenuUnfoldOutlined />}
                    onClick={() => setEntitySiderCollapsed(false)}
                    className="text-gray-500 hover:text-gray-800"
                  />
                </Tooltip>
              )}
            </div>

            {!entitySiderCollapsed ? (
              <div className="flex-1 overflow-y-auto">
                <Tree
                  showIcon
                  defaultExpandAll
                  selectedKeys={[activeEntity.key]}
                  treeData={modelTreeData}
                  onSelect={(keys) => {
                    if (keys.length > 0 && !String(keys[0]).startsWith('group-')) {
                      setSelectedEntityKey(String(keys[0]));
                    }
                  }}
                />
              </div>
            ) : (
              <div
                className="flex-1 flex flex-col items-center gap-3 py-2 cursor-pointer select-none"
                onClick={() => setEntitySiderCollapsed(false)}
              >
                <Tooltip
                  title={`当前实体: ${activeEntity.cnName.split(' (')[0]} (点击展开)`}
                  placement="right"
                >
                  <div className="w-8 h-8 rounded bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs hover:bg-blue-100 transition-colors shadow-xs">
                    {activeEntity.cnName.charAt(0)}
                  </div>
                </Tooltip>
                <div className="text-[11px] text-gray-400 font-medium [writing-mode:vertical-lr] tracking-widest hover:text-blue-600 transition-colors">
                  {activeEntity.cnName.split(' (')[0]}
                </div>
              </div>
            )}
          </div>

            {/* 右侧建模工作区 */}
            <div className="mdm-card flex-1 min-w-0 p-3 overflow-y-auto">
              {/* 实体头部详情与管理按钮 */}
              <div className="flex items-center justify-between mb-2 pb-2 border-b border-gray-100">
                <div>
                  <Space size={8}>
                    <span className="text-base font-semibold">{activeEntity.cnName}</span>
                    <Tag color="blue">{activeEntity.tableName}</Tag>
                    <Tooltip title="创建实体时自动生成的导入暂存表">
                      <Tag color="cyan">{getEntityStagingTableName(activeEntity)}</Tag>
                    </Tooltip>
                    <Tag
                      color={
                        activeEntity.entityType === 'Main'
                          ? 'blue'
                          : activeEntity.entityType === 'Extend'
                            ? 'purple'
                            : 'default'
                      }
                    >
                      {activeEntity.entityType === 'Main'
                        ? '核心主实体 (主要)'
                        : activeEntity.entityType === 'Extend'
                          ? '扩展实体 (扩展)'
                          : '域引用字典 (字典)'}
                    </Tag>
                  </Space>
                  <div className="text-xs text-gray-500 mt-0.5">
                    {activeEntity.description || '暂无业务描述'}
                  </div>
                </div>

                <Space size={8}>
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => handleOpenEditEntity(activeEntity)}
                  >
                    编辑实体
                  </Button>
                  <Popconfirm
                    title="删除当前实体"
                    description={`确认删除实体「${activeEntity.cnName}」及其全部属性吗？`}
                    okText="删除"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => handleDeleteEntity(activeEntity.key)}
                  >
                    <Button size="small" danger icon={<DeleteOutlined />}>
                      删除实体
                    </Button>
                  </Popconfirm>
                  <Button
                    size="small"
                    onClick={() => message.success(`已导出 ${currentModel.name} 数据字典 JSON`)}
                  >
                    导出元数据字典
                  </Button>
                </Space>
              </div>

              {/* 核心建模 Tab 页 */}
              <Tabs
                items={[
                  {
                    key: 'attrs',
                    label: `属性配置 (${entityAttrs.length})`,
                    children: (
                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <span className="font-semibold text-sm text-gray-700">属性定义列表</span>
                          <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={handleOpenAddAttr}
                          >
                            新增属性
                          </Button>
                        </div>
                        <Table<AttributeDef>
                          size="small"
                          rowKey="name"
                          pagination={false}
                          dataSource={entityAttrs}
                          columns={[
                            {
                              title: '物理标识',
                              dataIndex: 'name',
                              width: 160,
                              render: (v) => <span className="font-mono font-medium text-gray-800">{v}</span>,
                            },
                            { title: '展示标签', dataIndex: 'label', width: 140 },
                            {
                              title: '属性分类',
                              dataIndex: 'kind',
                              width: 100,
                              render: (k) => (
                                <Tag
                                  color={
                                    k === 'domain' ? 'blue' : k === 'file' ? 'purple' : 'default'
                                  }
                                >
                                  {k === 'domain'
                                    ? '域引用'
                                    : k === 'file'
                                      ? '文件'
                                      : '自由属性'}
                                </Tag>
                              ),
                            },
                            {
                              title: '数据类型 / 域引用',
                              key: 'type_or_ref',
                              width: 160,
                              render: (_, r) => {
                                if (r.kind === 'domain') {
                                  const targetModelName =
                                    r.domainModel && r.domainModel !== currentModel.key
                                      ? models[r.domainModel]?.name || r.domainModel
                                      : null;
                                  return (
                                    <Space size={4}>
                                      <Tag color="cyan">域引用</Tag>
                                      {targetModelName && (
                                        <Tag color="geekblue" className="m-0 text-[10px]">
                                          {targetModelName}
                                        </Tag>
                                      )}
                                      <span className="text-xs font-mono font-medium text-blue-700">
                                        {r.domainEntity || '-'}
                                      </span>
                                    </Space>
                                  );
                                }
                                if (r.kind === 'file') {
                                  return <Tag color="purple">文件附件</Tag>;
                                }
                                const dtLabel =
                                  r.dataType === 'Text' || r.dataType === 'String'
                                    ? '文本'
                                    : r.dataType === 'Number'
                                      ? '数字'
                                      : r.dataType === 'DateTime' || r.dataType === 'Date'
                                        ? '日期/时间'
                                        : r.dataType === 'Link'
                                          ? '链接'
                                          : r.dataType;
                                return <Tag>{dtLabel}</Tag>;
                              },
                            },
                            {
                              title: '长度 / 精度 / 格式',
                              key: 'format_spec',
                              width: 180,
                              render: (_, r) => {
                                if (r.kind === 'domain' || r.kind === 'file') {
                                  return <span className="text-gray-400 text-xs">-</span>;
                                }
                                if (r.dataType === 'Text' || r.dataType === 'String') {
                                  return <span className="text-xs text-gray-600">长度: {r.length || 100}</span>;
                                }
                                if (r.dataType === 'Link') {
                                  return <span className="text-xs text-gray-600">链接长度: {r.length || 255}</span>;
                                }
                                if (r.dataType === 'Number') {
                                  return (
                                    <div className="text-xs text-gray-600 leading-tight">
                                      <div>精度: {r.precision ?? 2}</div>
                                      {r.numberMask && (
                                        <div className="font-mono text-gray-500 text-[11px] mt-0.5">
                                          {r.numberMask}
                                        </div>
                                      )}
                                    </div>
                                  );
                                }
                                if (r.dataType === 'DateTime' || r.dataType === 'Date') {
                                  return (
                                    <span className="font-mono text-xs text-gray-700 bg-gray-50 px-1.5 py-0.5 rounded border border-gray-100">
                                      {r.dateFormat || 'yyyy-MM-dd'}
                                    </span>
                                  );
                                }
                                return <span className="text-gray-400 text-xs">-</span>;
                              },
                            },
                            {
                              title: '显示长度',
                              dataIndex: 'displayWidth',
                              width: 85,
                              render: (v) => <span className="font-mono font-medium">{v ?? 50}</span>,
                            },
                            {
                              title: '安全分级 / 加密脱敏',
                              key: 'security_spec',
                              width: 210,
                              render: (_, r) => {
                                const lvl = r.securityLevel || (r.encrypted ? 'CONFIDENTIAL' : r.maskRule && r.maskRule !== 'none' ? 'SENSITIVE' : 'PUBLIC');
                                const meta = SECURITY_LEVEL_META[lvl];
                                const ruleOpt = MASK_RULE_OPTIONS.find((o) => o.value === r.maskRule);
                                return (
                                  <div className="flex flex-wrap items-center gap-1">
                                    <Tooltip title={meta.description}>
                                      <Tag color={meta.color} className="m-0 text-[11px]">
                                        {meta.shortLabel}
                                      </Tag>
                                    </Tooltip>
                                    {r.encrypted && (
                                      <Tooltip title={`AES-256-GCM 密文存储 + 伴生盲索引列 ${r.name.toLowerCase()}_bidx`}>
                                        <Tag color="purple" icon={<LockOutlined />} className="m-0 text-[10px]">
                                          AES+盲索引
                                        </Tag>
                                      </Tooltip>
                                    )}
                                    {r.maskRule && r.maskRule !== 'none' && (
                                      <Tooltip title={`脱敏示例: ${ruleOpt?.sampleInput} → ${ruleOpt?.sampleOutput}`}>
                                        <Tag color="cyan" className="m-0 text-[10px] font-mono">
                                          {r.maskRule}
                                        </Tag>
                                      </Tooltip>
                                    )}
                                  </div>
                                );
                              },
                            },
                            {
                              title: '排序 / 操作',
                              key: 'actions',
                              width: 160,
                              render: (_, attr, index) => {
                                const isCoreAttr = attr.name === 'Code' || attr.name === 'Name';
                                return (
                                  <Space size={1}>
                                    <Tooltip title={index === 0 ? '已在最顶部' : '上移属性'}>
                                      <Button
                                        size="small"
                                        type="text"
                                        disabled={index === 0}
                                        icon={<ArrowUpOutlined />}
                                        onClick={() => handleMoveUpAttr(index)}
                                      />
                                    </Tooltip>
                                    <Tooltip title={index === entityAttrs.length - 1 ? '已在最底部' : '下移属性'}>
                                      <Button
                                        size="small"
                                        type="text"
                                        disabled={index === entityAttrs.length - 1}
                                        icon={<ArrowDownOutlined />}
                                        onClick={() => handleMoveDownAttr(index)}
                                      />
                                    </Tooltip>
                                    <Tooltip title="修改属性定义">
                                      <Button
                                        size="small"
                                        type="text"
                                        icon={<EditOutlined />}
                                        className="text-blue-600 hover:text-blue-700"
                                        onClick={() => handleOpenEditAttr(attr)}
                                      />
                                    </Tooltip>
                                    {isCoreAttr ? (
                                      <Tooltip title="基准属性 (Code/Name) 锁定不可删除">
                                        <Button
                                          size="small"
                                          type="text"
                                          disabled
                                          icon={<DeleteOutlined className="text-gray-300" />}
                                        />
                                      </Tooltip>
                                    ) : (
                                      <Popconfirm
                                        title="删除属性字段"
                                        description={`确认删除属性「${attr.label} (${attr.name})」吗？`}
                                        okText="删除"
                                        cancelText="取消"
                                        okButtonProps={{ danger: true }}
                                        onConfirm={() => handleDeleteAttr(attr.name)}
                                      >
                                        <Tooltip title="删除属性">
                                          <Button
                                            size="small"
                                            type="text"
                                            danger
                                            icon={<DeleteOutlined />}
                                          />
                                        </Tooltip>
                                      </Popconfirm>
                                    )}
                                  </Space>
                                );
                              },
                            },
                          ]}
                        />
                      </div>
                    ),
                  },
                  {
                    key: 'hierarchy',
                    label: `派生层级定义 (${currentModelHierarchies.length})`,
                    children: (
                      <div>
                        <div className="flex justify-between items-center mb-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-sm">模型派生层级列表</span>
                              <Tag color="blue">{currentModelHierarchies.length} 个层级定义</Tag>
                            </div>
                            <div className="text-xs text-gray-500 mt-0.5">
                              遵循 SQL Server MDS 架构规范（tblDerivedHierarchy），基于实体间域引用外键（DBA）自动派生业务多维树，无须维护冗余汇总节点。
                            </div>
                          </div>
                          <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={handleOpenAddDh}
                          >
                            新建派生层级
                          </Button>
                        </div>

                        <Table<DerivedHierarchyDef>
                          size="small"
                          rowKey="id"
                          pagination={false}
                          dataSource={currentModelHierarchies}
                          columns={[
                            {
                              title: '层级名称',
                              dataIndex: 'name',
                              width: 180,
                              render: (v, r) => (
                                <div>
                                  <div className="font-semibold text-gray-800 text-sm">{v}</div>
                                  <div className="text-xs text-gray-400 mt-0.5 line-clamp-1">
                                    {r.description || '无详细描述'}
                                  </div>
                                </div>
                              ),
                            },
                            {
                              title: '层级编码',
                              dataIndex: 'code',
                              width: 150,
                              render: (v) => <Tag className="font-mono text-xs">{v}</Tag>,
                            },
                            {
                              title: '派生链条定义 (Derived Levels Chain)',
                              key: 'levels',
                              render: (_, r) => (
                                <div className="flex flex-wrap items-center gap-1.5 py-1">
                                  {r.levels.map((lvl, idx) => (
                                    <React.Fragment key={lvl.level}>
                                      <Tag
                                        color={
                                          idx === 0
                                            ? 'blue'
                                            : idx === r.levels.length - 1
                                              ? 'purple'
                                              : 'cyan'
                                        }
                                        className="m-0 text-xs px-2 py-0.5"
                                      >
                                        <span className="font-semibold">{lvl.displayName || lvl.entityKey}</span>
                                        {lvl.foreignKeyAttr && (
                                          <span className="text-[10px] opacity-75 ml-1">
                                            (外键: {lvl.foreignKeyAttr})
                                          </span>
                                        )}
                                      </Tag>
                                      {idx < r.levels.length - 1 && (
                                        <span className="text-gray-400 font-bold text-xs mx-0.5">➔</span>
                                      )}
                                    </React.Fragment>
                                  ))}
                                </div>
                              ),
                            },
                            {
                              title: '空值锚定',
                              dataIndex: 'anchorNullRecursions',
                              width: 120,
                              render: (v) =>
                                v ? (
                                  <Tag color="green">未分类锚定</Tag>
                                ) : (
                                  <Tag color="default">不锚定</Tag>
                                ),
                            },
                            {
                              title: '操作',
                              key: 'actions',
                              width: 150,
                              render: (_, r) => (
                                <Space size={4}>
                                  <Tooltip title="预览层级树状图">
                                    <Button
                                      size="small"
                                      type="text"
                                      icon={<EyeOutlined />}
                                      onClick={() => handlePreviewDh(r)}
                                    >
                                      预览
                                    </Button>
                                  </Tooltip>
                                  <Tooltip title="编辑层级定义">
                                    <Button
                                      size="small"
                                      type="text"
                                      icon={<EditOutlined />}
                                      onClick={() => handleOpenEditDh(r)}
                                    />
                                  </Tooltip>
                                  <Popconfirm
                                    title="删除派生层级"
                                    description={`确认删除层级「${r.name}」吗？删除后主数据浏览器将不再呈现该层级树。`}
                                    okText="删除"
                                    cancelText="取消"
                                    okButtonProps={{ danger: true }}
                                    onConfirm={() => handleDeleteDh(r.id)}
                                  >
                                    <Tooltip title="删除层级">
                                      <Button
                                        size="small"
                                        type="text"
                                        danger
                                        icon={<DeleteOutlined />}
                                      />
                                    </Tooltip>
                                  </Popconfirm>
                                </Space>
                              ),
                            },
                          ]}
                        />
                      </div>
                    ),
                  },
                  {
                    key: 'rules',
                    label: `业务规则引擎 (${modelRules.length})`,
                    icon: <SafetyCertificateOutlined />,
                    children: (
                      <RuleStudioPanel
                        modelKey={modelKey}
                        currentModel={currentModel}
                        activeEntity={activeEntity}
                        rules={rules}
                        onUpdateRules={onUpdateRules}
                        dataMap={dataMap}
                        onUpdateDataMap={onUpdateDataMap}
                        currentVersion={currentVersion}
                        onOpenValidation={onOpenValidation}
                      />
                    ),
                  },
                  {
                    key: 'codegen',
                    label: '代码生成',
                    icon: <CodeOutlined />,
                    children: (
                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <Space>
                            {(['sql', 'ts', 'java', 'api'] as const).map((t) => (
                              <Button
                                key={t}
                                type={codeType === t ? 'primary' : 'default'}
                                onClick={() => setCodeType(t)}
                              >
                                {t === 'sql'
                                  ? 'DDL SQL'
                                  : t === 'ts'
                                    ? 'TypeScript'
                                    : t === 'java'
                                      ? 'Java Entity'
                                      : 'OpenAPI 契约'}
                              </Button>
                            ))}
                          </Space>
                          <Button
                            icon={<CopyOutlined />}
                            onClick={() => {
                              navigator.clipboard?.writeText(generatedCode);
                              message.success('代码已复制到剪贴板');
                            }}
                          >
                            复制代码
                          </Button>
                        </div>
                        <pre className="bg-gray-900 text-gray-100 p-3 rounded text-xs overflow-x-auto font-mono max-h-96">
                          {generatedCode}
                        </pre>
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}

      {/* ===================== 模态弹窗：新建 / 编辑模型 ===================== */}
      <Modal
        title={modelModalMode === 'add' ? '新建模型' : '编辑模型'}
        open={modelModalOpen}
        onCancel={() => setModelModalOpen(false)}
        onOk={handleSaveModel}
        okText={modelModalMode === 'add' ? '立即创建' : '保存修改'}
      >
        <Form form={modelForm} layout="vertical" size="small" className="mt-3">
          <Form.Item
            name="key"
            label="模型英文标识 (Key)"
            rules={[
              { required: true, message: '请输入模型英文标识' },
              { pattern: /^[A-Za-z0-9_]+$/, message: '仅支持字母、数字与下划线' },
            ]}
          >
            <Input
              disabled={modelModalMode === 'edit'}
              placeholder="例如: Supplier, Customer, Employee"
            />
          </Form.Item>
          <Form.Item
            name="cnName"
            label="模型中文名称"
            rules={[{ required: true, message: '请输入模型中文名称' }]}
          >
            <Input placeholder="例如: 供应商主数据模型 (Supplier)" />
          </Form.Item>
          <Form.Item
            name="name"
            label="模型英文名称"
            rules={[{ required: true, message: '请输入模型英文名称' }]}
          >
            <Input placeholder="例如: Supplier" />
          </Form.Item>
          <Form.Item name="description" label="模型业务描述">
            <Input.TextArea
              rows={3}
              placeholder="描述该主数据模型的应用范围、管控策略及业务含义..."
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* ===================== 模态弹窗：新建 / 编辑实体 ===================== */}
      <Modal
        title={entityModalMode === 'add' ? `向「${currentModel?.cnName}」新建实体` : '编辑实体元属性'}
        open={entityModalOpen}
        onCancel={() => setEntityModalOpen(false)}
        onOk={handleSaveEntity}
        okButtonProps={{ disabled: entityModalMode === 'add' && Boolean(tableConflictMessage) }}
        okText={entityModalMode === 'add' ? '创建实体' : '保存修改'}
      >
        <Form form={entityForm} layout="vertical" size="small" className="mt-3">
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="key"
                label="实体标识 (Key)"
                rules={[
                  { required: true, message: '请输入实体英文标识' },
                  { pattern: /^[A-Za-z0-9_]+$/, message: '仅支持字母、数字与下划线' },
                ]}
              >
                <Input
                  disabled={entityModalMode === 'edit'}
                  placeholder="例如: SupplierContact"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="name"
                label="实体英文名称"
                rules={[{ required: true, message: '请输入实体英文名称' }]}
              >
                <Input placeholder="例如: SupplierContact" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="cnName"
                label="实体中文名称"
                rules={[{ required: true, message: '请输入实体中文名称' }]}
              >
                <Input placeholder="例如: 供应商联系人 (SupplierContact)" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="tableName"
                label={
                  <Space size={6}>
                    <span>{entityModalMode === 'edit' ? '物理存储表名 (只读)' : '物理存储表名'}</span>
                    {entityModalMode === 'add' && tableNameCustomized && (
                      <a
                        className="text-xs font-normal"
                        onClick={() => {
                          setTableNameCustomized(false);
                          entityForm.setFieldValue(
                            'tableName',
                            derivePhysicalTableName(currentModel?.key, watchedEntityKey)
                          );
                        }}
                      >
                        恢复默认
                      </a>
                    )}
                  </Space>
                }
                validateStatus={tableConflictMessage ? 'error' : undefined}
                help={tableConflictMessage}
                extra={
                  entityModalMode === 'edit'
                    ? '物理存储表名创建后锁定，不可修改'
                    : '默认按 mdm_模型标识_实体标识 生成，支持手工覆盖，提交前自动防重'
                }
                rules={[
                  { required: true, message: '请输入数据库物理表名' },
                  { pattern: /^[A-Za-z][A-Za-z0-9_]*$/, message: '需以字母开头，仅含字母数字下划线' },
                  { max: 60, message: '物理表名长度不能超过 60 个字符' },
                ]}
              >
                <Input
                  readOnly={entityModalMode === 'edit'}
                  disabled={entityModalMode === 'edit'}
                  className="font-mono"
                  placeholder={`例如: mdm_${(currentModel?.key || 'model').toLowerCase()}_suppliercontact`}
                  onChange={() => {
                    if (entityModalMode === 'add') {
                      setTableNameCustomized(true);
                    }
                  }}
                />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            label="暂存表名 (Staging / 只读)"
            extra="系统根据物理存储表名自动派生并同步生成，只读不可修改"
          >
            <Input
              value={previewStagingTableName}
              readOnly
              disabled
              className="font-mono"
              placeholder={`例如: stg_${(currentModel?.key || 'model').toLowerCase()}_suppliercontact`}
            />
          </Form.Item>

          <Form.Item
            name="entityType"
            label="实体分类"
            rules={[{ required: true, message: '请选择实体分类' }]}
          >
            <Radio.Group className="flex flex-col gap-2.5">
              <Radio
                value="Main"
                disabled={
                  entityModalMode === 'add'
                    ? currentModel.entities.some((e) => e.entityType === 'Main')
                    : currentModel.entities.some(
                        (e) => e.key !== editingEntityKey && e.entityType === 'Main'
                      )
                }
              >
                <div className="inline-block align-top">
                  <Space size={6}>
                    <span className="font-medium text-blue-600">核心主实体 (Main)</span>
                    <Tag color="blue" className="m-0 text-[10px]">主要</Tag>
                  </Space>
                  <div className="text-xs text-gray-500 mt-0.5">
                    具备独立业务生命周期的主数据核心对象（每个模型仅限1个）
                  </div>
                </div>
              </Radio>

              <Radio
                value="Extend"
                disabled={
                  entityModalMode === 'edit' &&
                  currentModel.entities.find((e) => e.key === editingEntityKey)?.entityType === 'Main' &&
                  !currentModel.entities.some(
                    (e) => e.key !== editingEntityKey && e.entityType === 'Main'
                  )
                }
              >
                <div className="inline-block align-top">
                  <Space size={6}>
                    <span className="font-medium text-purple-600">扩展实体 (Extend)</span>
                    <Tag color="purple" className="m-0 text-[10px]">扩展</Tag>
                  </Space>
                  <div className="text-xs text-gray-500 mt-0.5">
                    对主数据核心对象进行扩展，通常是一对一或者一对多（可配置1到多个）
                  </div>
                </div>
              </Radio>

              <Radio
                value="Domain"
                disabled={
                  entityModalMode === 'edit' &&
                  currentModel.entities.find((e) => e.key === editingEntityKey)?.entityType === 'Main' &&
                  !currentModel.entities.some(
                    (e) => e.key !== editingEntityKey && e.entityType === 'Main'
                  )
                }
              >
                <div className="inline-block align-top">
                  <Space size={6}>
                    <span className="font-medium text-gray-700">域引用字典 (Domain)</span>
                    <Tag className="m-0 text-[10px]">字典</Tag>
                  </Space>
                  <div className="text-xs text-gray-500 mt-0.5">
                    用于枚举、层级分类与维度引用的字典表（可配置1到多个）
                  </div>
                </div>
              </Radio>
            </Radio.Group>
          </Form.Item>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="softDelete"
                label="软删除 (Soft Delete)"
                valuePropName="checked"
                initialValue={true}
                extra={<span className="text-[11px] text-gray-400">治理合规策略：全实体强制开启，只读不可关闭</span>}
              >
                <Switch checkedChildren="强制开启" unCheckedChildren="关闭" disabled />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="auditLog"
                label="全量审计日志 (Audit Log)"
                valuePropName="checked"
                initialValue={true}
                extra={<span className="text-[11px] text-gray-400">治理合规策略：全实体强制开启，只读不可关闭</span>}
              >
                <Switch checkedChildren="强制开启" unCheckedChildren="关闭" disabled />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="description" label="实体业务说明">
            <Input.TextArea rows={2} placeholder="描述该实体的业务职责与主键外键规范..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* ===================== 模态弹窗：新建 / 编辑属性 ===================== */}
      <Modal
        title={
          attrModalMode === 'add'
            ? `向「${activeEntity.cnName}」新增属性`
            : `编辑属性「${editingAttrName}」`
        }
        open={attrModalOpen}
        onCancel={() => setAttrModalOpen(false)}
        onOk={handleSaveAttr}
        okText={attrModalMode === 'add' ? '添加属性' : '保存修改'}
        width={560}
      >
        <Form form={attrForm} layout="vertical" size="small" className="mt-2">
          {/* 1. 物理标识与展示标签 */}
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="name"
                label="物理标识 (字段名)"
                rules={[
                  { required: true, message: '请输入物理标识' },
                  { pattern: /^[A-Za-z0-9_]+$/, message: '仅支持字母、数字与下划线' },
                ]}
                tooltip={
                  attrModalMode === 'edit' &&
                  (editingAttrName === 'Code' || editingAttrName === 'Name')
                    ? '核心基准属性 (Code/Name) 物理标识锁定不可修改'
                    : undefined
                }
              >
                <Input
                  disabled={
                    attrModalMode === 'edit' &&
                    (editingAttrName === 'Code' || editingAttrName === 'Name')
                  }
                  placeholder="例如: CreditLimit, SubCategory"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="label"
                label="展示标签 (中文名)"
                rules={[{ required: true, message: '请输入展示标签' }]}
              >
                <Input placeholder="例如: 授信额度, 产品子类" />
              </Form.Item>
            </Col>
          </Row>

          {/* 2. 属性分类：自由属性、域引用、文件 */}
          <Form.Item name="kind" label="属性分类" rules={[{ required: true }]}>
            <Radio.Group>
              <Radio value="free">自由属性</Radio>
              <Radio value="domain">域引用</Radio>
              <Radio value="file">文件</Radio>
            </Radio.Group>
          </Form.Item>

          {/* 3. 联动渲染：自由属性的数据类型及其子属性，或域引用 */}
          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) =>
              prev.kind !== cur.kind || prev.dataType !== cur.dataType
            }
          >
            {({ getFieldValue }) => {
              const kind = getFieldValue('kind');
              const dataType = getFieldValue('dataType');

              return (
                <>
                  {kind === 'free' && (
                    <>
                      <Form.Item
                        name="dataType"
                        label="数据类型"
                        rules={[{ required: true, message: '请选择数据类型' }]}
                      >
                        <Select
                          options={[
                            { label: '文本 (Text)', value: 'Text' },
                            { label: '数字 (Number)', value: 'Number' },
                            { label: '日期/时间 (DateTime)', value: 'DateTime' },
                            { label: '链接 (Link)', value: 'Link' },
                          ]}
                        />
                      </Form.Item>

                      {dataType === 'Text' && (
                        <Form.Item
                          name="length"
                          label="长度"
                          initialValue={100}
                          rules={[{ required: true, message: '请输入文本长度' }]}
                        >
                          <InputNumber
                            min={1}
                            max={4000}
                            style={{ width: '100%' }}
                            placeholder="默认 100"
                          />
                        </Form.Item>
                      )}

                      {dataType === 'Number' && (
                        <Row gutter={12}>
                          <Col span={10}>
                            <Form.Item
                              name="precision"
                              label="精度 (小数位数)"
                              initialValue={2}
                              rules={[{ required: true, message: '请输入精度' }]}
                            >
                              <InputNumber
                                min={0}
                                max={8}
                                style={{ width: '100%' }}
                                placeholder="默认 2"
                              />
                            </Form.Item>
                          </Col>
                          <Col span={14}>
                            <Form.Item
                              name="numberMask"
                              label="掩码格式"
                              initialValue="-#,###.##"
                              rules={[{ required: true, message: '请选择掩码格式' }]}
                            >
                              <Select options={NUMBER_MASK_OPTIONS} />
                            </Form.Item>
                          </Col>
                        </Row>
                      )}

                      {dataType === 'DateTime' && (
                        <Form.Item
                          name="dateFormat"
                          label="日期/时间格式"
                          initialValue="yyyy-mm-dd"
                          rules={[{ required: true, message: '请选择日期格式' }]}
                        >
                          <Select
                            options={DATE_FORMAT_OPTIONS.map((f) => ({ label: f, value: f }))}
                            showSearch
                          />
                        </Form.Item>
                      )}

                      {dataType === 'Link' && (
                        <Form.Item
                          name="length"
                          label="长度"
                          initialValue={255}
                          rules={[{ required: true, message: '请输入链接长度' }]}
                        >
                          <InputNumber
                            min={1}
                            max={2048}
                            style={{ width: '100%' }}
                            placeholder="默认 255"
                          />
                        </Form.Item>
                      )}
                    </>
                  )}

                  {kind === 'domain' && (
                    <Row gutter={12}>
                      <Col span={12}>
                        <Form.Item
                          name="domainModel"
                          label="引用模型"
                          rules={[{ required: true, message: '请选择引用的模型' }]}
                          initialValue={currentModel.key}
                        >
                          <Select
                            placeholder="请选择模型"
                            options={Object.values(models).map((m) => ({
                              label: `${m.cnName.split(' (')[0]} (${m.key})`,
                              value: m.key,
                            }))}
                            onChange={() => {
                              attrForm.setFieldValue('domainEntity', undefined);
                            }}
                          />
                        </Form.Item>
                      </Col>
                      <Col span={12}>
                        <Form.Item
                          noStyle
                          shouldUpdate={(prev, cur) => prev.domainModel !== cur.domainModel}
                        >
                          {({ getFieldValue: getDomainModelVal }) => {
                            const selectedDomainModelKey =
                              getDomainModelVal('domainModel') || currentModel.key;
                            const targetModel =
                              models[selectedDomainModelKey] || currentModel;
                            const targetEntities = targetModel?.entities || [];

                            return (
                              <Form.Item
                                name="domainEntity"
                                label="域实体"
                                rules={[{ required: true, message: '请选择引用的域实体' }]}
                              >
                                <Select
                                  placeholder="请选择引用的实体"
                                  options={targetEntities.map((e) => ({
                                    label: `${e.cnName.split(' (')[0]} (${e.name})`,
                                    value: e.key,
                                  }))}
                                />
                              </Form.Item>
                            );
                          }}
                        </Form.Item>
                      </Col>
                    </Row>
                  )}

                  {kind === 'file' && (
                    <div className="text-xs text-purple-700 bg-purple-50 p-2.5 rounded border border-purple-100 mb-3 leading-relaxed">
                      文件类型属性用于管理成员绑定的技术文档、规格图纸与合同凭证附件。
                    </div>
                  )}
                </>
              );
            }}
          </Form.Item>

          {/* 4. 显示长度与默认值 */}
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="displayWidth"
                label="显示长度"
                initialValue={50}
                tooltip="在主数据浏览器中的列显示宽度，默认 50"
                rules={[{ required: true, message: '请输入显示长度' }]}
              >
                <InputNumber min={10} max={1000} style={{ width: '100%' }} placeholder="默认 50" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="defaultValue" label="默认值 (Default Value)">
                <Input placeholder="未设置时为空" />
              </Form.Item>
            </Col>
          </Row>

          {/* 5. L1 属性元数据固有约束（将同步反映在规则引擎只读基线看板中） */}
          <div className="bg-slate-50 border border-slate-200 rounded p-2.5 mt-1">
            <div className="text-xs font-semibold text-slate-700 mb-2">
              L1. 属性元数据固有约束（底层 DDL / ORM 保障，无需在规则引擎重复配置）
            </div>
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  name="required"
                  label="静态必填 (NOT NULL)"
                  valuePropName="checked"
                  className="mb-0"
                >
                  <Switch
                    checkedChildren="必填"
                    unCheckedChildren="可空"
                    disabled={editingAttrName === 'Code' || editingAttrName === 'Name'}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  name="isUnique"
                  label="单列唯一约束 (UNIQUE)"
                  valuePropName="checked"
                  className="mb-0"
                >
                  <Switch
                    checkedChildren="唯一"
                    unCheckedChildren="允许重复"
                    disabled={editingAttrName === 'Code'}
                  />
                </Form.Item>
              </Col>
            </Row>
          </div>

          {/* 6. 数据安全分级、存储加密与动态脱敏策略 */}
          <div className="bg-purple-50/60 border border-purple-200 rounded p-2.5 mt-2.5">
            <div className="text-xs font-semibold text-purple-900 mb-2 flex items-center justify-between">
              <span>S1. 数据安全分级、AES-256 落库加密与动态脱敏策略</span>
              <Tag color="purple" className="m-0 text-[10px]">元数据驱动全链路生效</Tag>
            </div>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  name="securityLevel"
                  label="敏感安全分级 (Security Level)"
                  initialValue="PUBLIC"
                >
                  <Select
                    disabled={editingAttrName === 'Code' || editingAttrName === 'Name'}
                    onChange={(lvl) => {
                      if (lvl === 'CONFIDENTIAL') {
                        attrForm.setFieldValue('encrypted', true);
                        if (!attrForm.getFieldValue('maskRule') || attrForm.getFieldValue('maskRule') === 'none') {
                          attrForm.setFieldValue('maskRule', attrForm.getFieldValue('dataType') === 'Number' ? 'amount' : 'idcard');
                        }
                      } else if (lvl === 'SENSITIVE') {
                        if (!attrForm.getFieldValue('maskRule') || attrForm.getFieldValue('maskRule') === 'none') {
                          attrForm.setFieldValue('maskRule', attrForm.getFieldValue('dataType') === 'Number' ? 'amount' : 'phone');
                        }
                      } else if (lvl === 'PUBLIC') {
                        attrForm.setFieldValue('encrypted', false);
                        attrForm.setFieldValue('maskRule', 'none');
                      }
                    }}
                    options={Object.entries(SECURITY_LEVEL_META).map(([k, v]) => ({
                      value: k,
                      label: v.label,
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  name="maskRule"
                  label="动态脱敏掩码算法 (Mask Rule)"
                  initialValue="none"
                >
                  <Select
                    disabled={editingAttrName === 'Code' || editingAttrName === 'Name'}
                    options={MASK_RULE_OPTIONS.map((o) => ({
                      value: o.value,
                      label: o.label,
                    }))}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item
              noStyle
              shouldUpdate={(prev, cur) =>
                prev.securityLevel !== cur.securityLevel ||
                prev.encrypted !== cur.encrypted ||
                prev.maskRule !== cur.maskRule ||
                prev.name !== cur.name
              }
            >
              {({ getFieldValue }) => {
                const secLvl = (getFieldValue('securityLevel') || 'PUBLIC') as keyof typeof SECURITY_LEVEL_META;
                const isEnc = secLvl === 'CONFIDENTIAL' || !!getFieldValue('encrypted');
                const ruleVal = getFieldValue('maskRule') || 'none';
                const fieldName = (getFieldValue('name') || 'attr_col').toLowerCase();
                const matchedOpt = MASK_RULE_OPTIONS.find((o) => o.value === ruleVal);
                const sampleRaw = matchedOpt?.sampleInput || '13812345678';
                return (
                  <div className="flex flex-col gap-1.5">
                    <Row gutter={12} align="middle">
                      <Col span={12}>
                        <Form.Item
                          name="encrypted"
                          label="落库加密 (AES-256-GCM + 盲索引)"
                          valuePropName="checked"
                          className="mb-0"
                        >
                          <Switch
                            checkedChildren="密文+盲索引"
                            unCheckedChildren="明文存储"
                            disabled={editingAttrName === 'Code' || editingAttrName === 'Name' || secLvl === 'CONFIDENTIAL'}
                          />
                        </Form.Item>
                      </Col>
                      <Col span={12}>
                        <div className="text-[11px] bg-white border border-purple-100 rounded px-2 py-1 text-gray-600">
                          <span>掩码预览：</span>
                          <span className="font-mono text-gray-400 line-through mr-1">{sampleRaw}</span>
                          <span>→</span>
                          <span className="font-mono font-semibold text-purple-700 ml-1">
                            {maskValueByRule(sampleRaw, ruleVal)}
                          </span>
                        </div>
                      </Col>
                    </Row>
                    <div className="text-[11px] text-purple-800 leading-snug">
                      {SECURITY_LEVEL_META[secLvl]?.description}
                      {isEnc && (
                        <span className="block font-mono text-[10px] text-purple-700 mt-0.5">
                          DDL 预览：主列存储 ENC:v1:... 随机密文，自动维护伴生列 {fieldName}_bidx (HMAC-SHA256) 支撑唯一性规则与精确检索。
                        </span>
                      )}
                    </div>
                  </div>
                );
              }}
            </Form.Item>
          </div>
        </Form>
      </Modal>

      {/* ===================== 模态弹窗：新建 / 编辑派生层级 ===================== */}
      <Modal
        title={dhModalMode === 'add' ? '新建派生层级 (Derived Hierarchy)' : `编辑派生层级「${editingDhId}」`}
        open={dhModalOpen}
        onCancel={() => setDhModalOpen(false)}
        onOk={handleSaveDh}
        okText={dhModalMode === 'add' ? '立即创建' : '保存修改'}
        width={720}
      >
        <Form form={dhForm} layout="vertical" size="small" className="mt-2">
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="name"
                label="层级名称"
                rules={[{ required: true, message: '请输入层级中文名称' }]}
              >
                <Input placeholder="例如: 产品三级分类派生层级" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="code"
                label="层级编码 (Code)"
                rules={[
                  { required: true, message: '请输入层级编码' },
                  { pattern: /^[A-Za-z0-9_]+$/, message: '仅支持字母、数字与下划线' },
                ]}
              >
                <Input placeholder="例如: DH_PRD_CATEGORY" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={16}>
              <Form.Item name="description" label="业务说明">
                <Input placeholder="描述层级的聚合与钻取业务规则..." />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="anchorNullRecursions"
                label="未分类归属 (Anchor Null)"
                valuePropName="checked"
                initialValue={true}
                tooltip="开启后，外键为空的未分类成员将聚合在顶层「未分类/空值归属」分组下"
              >
                <Switch checkedChildren="开启锚定" unCheckedChildren="不锚定" />
              </Form.Item>
            </Col>
          </Row>

          <Divider className="my-2" />

          {/* 派生层级级别设计器 */}
          <div className="mb-2 flex items-center justify-between">
            <div>
              <span className="font-semibold text-sm">层级链条配置 (Levels Chain)</span>
              <span className="text-xs text-gray-400 ml-2">
                按顶层至底层从上到下配置，由外键关系自动派生
              </span>
            </div>
            <Button
              size="small"
              type="dashed"
              icon={<PlusOutlined />}
              onClick={handleAddDhLevel}
            >
              添加下一层级
            </Button>
          </div>

          <div className="border border-gray-200 rounded p-2 bg-gray-50/60 max-h-72 overflow-y-auto mb-3 space-y-2">
            {dhLevels.map((lvl, index) => {
              const isRoot = index === 0;
              const isLeaf = index === dhLevels.length - 1;
              const selectedEntity = currentModel.entities.find((e) => e.key === lvl.entityKey);
              // candidate foreign key attributes
              const parentLevel = index > 0 ? dhLevels[index - 1] : null;
              const domainAttrs = (selectedEntity?.attributes || []).filter(
                (a) => a.kind === 'domain' || a.dataType === 'DomainRef'
              );

              return (
                <div
                  key={index}
                  className="bg-white p-2.5 rounded border border-gray-200 flex items-center gap-2"
                >
                  <Tag
                    color={isRoot ? 'blue' : isLeaf ? 'purple' : 'cyan'}
                    className="m-0 font-bold w-16 text-center"
                  >
                    第 {index + 1} 级
                  </Tag>

                  <div className="flex-1 grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-4">
                      <div className="text-[11px] text-gray-500 mb-0.5">选择实体:</div>
                      <Select
                        size="small"
                        className="w-full"
                        value={lvl.entityKey}
                        onChange={(newEntKey) => {
                          const ent = currentModel.entities.find((e) => e.key === newEntKey);
                          const fk = ent?.attributes.find(
                            (a) => a.domainEntity === parentLevel?.entityKey
                          )?.name;
                          handleUpdateDhLevel(index, {
                            entityKey: newEntKey,
                            displayName: ent?.cnName.split(' (')[0] || newEntKey,
                            foreignKeyAttr: isRoot ? undefined : fk,
                          });
                        }}
                        options={currentModel.entities.map((e) => ({
                          label: `${e.cnName.split(' (')[0]} (${e.name})`,
                          value: e.key,
                        }))}
                      />
                    </div>

                    <div className="col-span-5">
                      <div className="text-[11px] text-gray-500 mb-0.5">
                        {isRoot ? '层级关系:' : '关联上级外键属性:'}
                      </div>
                      {isRoot ? (
                        <Tag className="w-full text-center m-0 bg-blue-50 text-blue-700 border-blue-200 py-0.5 text-xs">
                          顶层根实体 (无外键)
                        </Tag>
                      ) : (
                        <Select
                          size="small"
                          className="w-full"
                          placeholder="选择关联上一级的外键"
                          value={lvl.foreignKeyAttr}
                          onChange={(newFk) => handleUpdateDhLevel(index, { foreignKeyAttr: newFk })}
                          options={
                            domainAttrs.length > 0
                              ? domainAttrs.map((a) => ({
                                  label: `${a.label} (${a.name}) ➔ ${a.domainEntity || '字典'}`,
                                  value: a.name,
                                }))
                              : (selectedEntity?.attributes || []).map((a) => ({
                                  label: `${a.label} (${a.name})`,
                                  value: a.name,
                                }))
                          }
                        />
                      )}
                    </div>

                    <div className="col-span-3">
                      <div className="text-[11px] text-gray-500 mb-0.5">展示标签:</div>
                      <Input
                        size="small"
                        value={lvl.displayName}
                        onChange={(e) => handleUpdateDhLevel(index, { displayName: e.target.value })}
                        placeholder="显示名称"
                      />
                    </div>
                  </div>

                  {/* 排序与删除 */}
                  <Space size={2} className="shrink-0 ml-1">
                    <Tooltip title="上移级别">
                      <Button
                        size="small"
                        type="text"
                        disabled={index === 0}
                        icon={<ArrowUpOutlined />}
                        onClick={() => handleMoveUpDhLevel(index)}
                      />
                    </Tooltip>
                    <Tooltip title="下移级别">
                      <Button
                        size="small"
                        type="text"
                        disabled={index === dhLevels.length - 1}
                        icon={<ArrowDownOutlined />}
                        onClick={() => handleMoveDownDhLevel(index)}
                      />
                    </Tooltip>
                    <Tooltip title="删除级别">
                      <Button
                        size="small"
                        type="text"
                        danger
                        disabled={dhLevels.length <= 2}
                        icon={<DeleteOutlined />}
                        onClick={() => handleRemoveDhLevel(index)}
                      />
                    </Tooltip>
                  </Space>
                </div>
              );
            })}
          </div>

          {/* 实时链条预览 */}
          <div className="p-2 bg-blue-50/50 rounded border border-blue-100 flex items-center gap-1.5 flex-wrap">
            <span className="text-xs text-blue-700 font-semibold mr-1">实时链条流向:</span>
            {dhLevels.map((lvl, idx) => (
              <React.Fragment key={idx}>
                <Tag
                  color={
                    idx === 0
                      ? 'blue'
                      : idx === dhLevels.length - 1
                        ? 'purple'
                        : 'cyan'
                  }
                  className="m-0 text-xs"
                >
                  {lvl.displayName || lvl.entityKey}
                  {lvl.foreignKeyAttr && (
                    <span className="text-[10px] ml-1 opacity-70">({lvl.foreignKeyAttr})</span>
                  )}
                </Tag>
                {idx < dhLevels.length - 1 && <span className="text-gray-400 font-bold text-xs">➔</span>}
              </React.Fragment>
            ))}
          </div>
        </Form>
      </Modal>

      {/* ===================== 模态弹窗：预览派生层级树 ===================== */}
      <Modal
        title={
          <Space>
            <BranchesOutlined className="text-blue-600" />
            <span>预览派生层级树 - {previewDh?.name}</span>
            <Tag className="font-mono text-xs">{previewDh?.code}</Tag>
          </Space>
        }
        open={previewModalOpen}
        onCancel={() => setPreviewModalOpen(false)}
        footer={[
          <Button key="close" type="primary" onClick={() => setPreviewModalOpen(false)}>
            关闭预览
          </Button>,
        ]}
        width={680}
      >
        <div className="py-2">
          <div className="mb-3 p-2 bg-gray-50 rounded border border-gray-100 flex items-center justify-between text-xs text-gray-500">
            <div>
              <span>层级深度: </span>
              <strong className="text-gray-800">{previewDh?.levels.length} 级</strong>
              <span className="mx-2">|</span>
              <span>末级主实体: </span>
              <strong className="text-purple-600">
                {previewDh?.levels[previewDh.levels.length - 1]?.displayName || '末级'}
              </strong>
            </div>
            <div className="text-[11px] text-gray-400">
              数据来源: 当前模型版本物理数据映射
            </div>
          </div>
          <div className="border border-gray-200 rounded p-3 max-h-96 overflow-y-auto bg-white">
            {(() => {
              if (!previewDh || !previewDh.levels || previewDh.levels.length < 2) {
                return <div className="text-center py-6 text-gray-400">层级定义不完整</div>;
              }
              const modelData = dataMap[currentModel.key] || {};
              const levels = previewDh.levels;
              const rootLvl = levels[0];
              const rootRows = (modelData[rootLvl.entityKey] || []).filter((r) => !r.isDeleted).slice(0, 10);

              const buildSubTree = (parentCode: string, lvlIdx: number): DataNode[] => {
                if (lvlIdx >= levels.length) return [];
                const curLvl = levels[lvlIdx];
                const isLeaf = lvlIdx === levels.length - 1;
                const curRows = (modelData[curLvl.entityKey] || []).filter((r) => !r.isDeleted);
                const fkAttr = curLvl.foreignKeyAttr || '';

                const matched = curRows.filter((r) => {
                  const fkVal = String(r[fkAttr] || '');
                  const codePart = fkVal.includes(' {')
                    ? fkVal.slice(0, fkVal.indexOf(' {')).trim()
                    : fkVal.trim();
                  return codePart === parentCode;
                }).slice(0, 8);

                return matched.map((r) => {
                  const children = isLeaf ? [] : buildSubTree(r.Code, lvlIdx + 1);
                  return {
                    key: `preview-${curLvl.entityKey}-${r.Code}`,
                    title: (
                      <Space size={6}>
                        <Tag color={isLeaf ? 'purple' : 'cyan'} className="m-0 text-[10px] px-1 py-0">
                          {curLvl.displayName || curLvl.entityKey}
                        </Tag>
                        <span className="font-mono text-xs text-gray-500">{r.Code}</span>
                        <span className={isLeaf ? 'font-medium' : 'font-semibold'}>{r.Name}</span>
                        {!isLeaf && <span className="text-[11px] text-gray-400">({children.length} 子级)</span>}
                      </Space>
                    ),
                    isLeaf,
                    children,
                  };
                });
              };

              const treeData: DataNode[] = rootRows.map((rootRow) => {
                const children = buildSubTree(rootRow.Code, 1);
                return {
                  key: `preview-${rootLvl.entityKey}-${rootRow.Code}`,
                  title: (
                    <Space size={6}>
                      <Tag color="blue" className="m-0 text-[10px] px-1 py-0">
                        {rootLvl.displayName || rootLvl.entityKey}
                      </Tag>
                      <span className="font-mono text-xs text-gray-500">{rootRow.Code}</span>
                      <span className="font-semibold text-gray-900">{rootRow.Name}</span>
                      <span className="text-[11px] text-gray-400">({children.length} 子项)</span>
                    </Space>
                  ),
                  children,
                };
              });

              return <Tree showLine defaultExpandAll treeData={treeData} />;
            })()}
          </div>
        </div>
      </Modal>
    </div>
  );
};
