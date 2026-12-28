import { VERSION_STATUS_LABELS } from '../../types';
import { FormSection } from '../WorkControls';
import { StagingFeedback, StagingMember, StagingStatusFilter } from './StagingControls';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Col,
  Descriptions,
  Divider,
  Empty,
  Form,
  Input,
  Modal,
  Radio,
  Row,
  Select,
  Space,
  Steps,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  Upload,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  CopyOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  InboxOutlined,
  ReloadOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import type {
  BusinessRule,
  EtlPendingBatch,
  ImportBatch,
  ImportMethod,
  ImportType,
  MdmVersion,
  MemberRecord,
  ModelKey,
  ModelMeta,
  StagingRow,
  TransactionRecord,
} from '../../types';
import {
  BATCH_STATUS_META,
  IMPORT_TYPE_META,
  RESOLVED_ACTION_META,
  STAGING_STATUS_META,
  buildSampleStagingRows,
  downloadExcelImportTemplate,
  executeBatchMerge,
  generateBatchId,
  generateEtlInsertSql,
  generateStagingTableDdl,
  getEntityStagingTableName,
  mapSourceRowsToStagingRows,
  parseImportFile,
  summarizeStagingRows,
  validateStagingRows,
} from '../../utils/importEngine';

const { Text } = Typography;

interface ImportWizardModalProps {
  open: boolean;
  onClose: () => void;
  models: Record<string, ModelMeta>;
  defaultModelKey: ModelKey;
  versions: MdmVersion[];
  currentVersion?: MdmVersion;
  dataMap: Record<ModelKey, Record<string, MemberRecord[]>>;
  rules: BusinessRule[];
  existingBatchIds: string[];
  etlPool: EtlPendingBatch[];
  onUpdateEtlPool: React.Dispatch<React.SetStateAction<EtlPendingBatch[]>>;
  resumeBatch?: ImportBatch | null;
  onCommitBatch: (payload: {
    batch: ImportBatch;
    updatedRecords?: MemberRecord[];
    newTransactions?: TransactionRecord[];
    claimedEtlBatchId?: string;
  }) => void;
}

export const ImportWizardModal: React.FC<ImportWizardModalProps> = ({
  open,
  onClose,
  models,
  defaultModelKey,
  versions,
  currentVersion,
  dataMap,
  rules,
  existingBatchIds,
  etlPool,
  onUpdateEtlPool,
  resumeBatch,
  onCommitBatch,
}) => {
  const uploadSequence = useRef(0);
  const [step, setStep] = useState(0);

  // Step 1: 目标与自动生成的 batch_id
  const [selectedModelKey, setSelectedModelKey] = useState<ModelKey>(defaultModelKey);
  const [selectedVersionId, setSelectedVersionId] = useState<string>(currentVersion?.id || '');
  const [selectedEntityKey, setSelectedEntityKey] = useState<string>('');
  const [batchId, setBatchId] = useState<string>('');

  // Step 2: 导入方式
  const [importMethod, setImportMethod] = useState<ImportMethod>('FILE');
  const [sourceSystem, setSourceSystem] = useState<string>('Excel附件导入');
  const [defaultImportType, setDefaultImportType] = useState<ImportType>(0);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawFileRows, setRawFileRows] = useState<Record<string, any>[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [claimedEtlBatchId, setClaimedEtlBatchId] = useState<string | undefined>(undefined);
  const [etlSqlTab, setEtlSqlTab] = useState<'sql' | 'ddl'>('sql');

  // Step 3: 预校验与在线修正
  const [stagingRows, setStagingRows] = useState<StagingRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [editingRow, setEditingRow] = useState<StagingRow | null>(null);
  const [editForm] = Form.useForm();

  // Step 4: 正式导入策略
  const [mergeStrategy, setMergeStrategy] = useState<'SKIP_ERRORS' | 'STRICT'>('SKIP_ERRORS');
  const [applyAutoFill, setApplyAutoFill] = useState<boolean>(true);

  const modelList = useMemo(() => Object.values(models), [models]);
  const targetModel = useMemo(
    () => models[selectedModelKey],
    [models, selectedModelKey]
  );
  const modelVersions = useMemo(
    () => versions.filter((v) => v.modelKey === targetModel?.key),
    [versions, targetModel]
  );
  const targetVersion = useMemo(
    () => modelVersions.find((v) => v.id === selectedVersionId),
    [modelVersions, selectedVersionId]
  );
  const targetEntity = useMemo(
    () => targetModel?.entities.find((e) => e.key === selectedEntityKey),
    [targetModel, selectedEntityKey]
  );

  const stgTableName = useMemo(() => getEntityStagingTableName(targetEntity), [targetEntity]);
  const existingRecords = useMemo(
    () => (targetModel && targetEntity ? dataMap[targetModel.key]?.[targetEntity.key] || [] : []),
    [dataMap, targetModel, targetEntity]
  );
  const activeMemberCount = useMemo(
    () => existingRecords.filter((r) => !r.isDeleted).length,
    [existingRecords]
  );
  const activeEntityRules = useMemo(
    () =>
      rules.filter(
        (r) =>
          r.modelKey === targetModel?.key &&
          r.entityKey === targetEntity?.key &&
          r.enabled !== false &&
          r.status !== 'Draft'
      ),
    [rules, targetModel, targetEntity]
  );

  // 匹配当前实体在 ETL 暂存池中的待处理批次
  const matchingEtlBatches = useMemo(
    () =>
      etlPool.filter(
        (b) => b.modelKey === targetModel?.key && b.entityKey === targetEntity?.key
      ),
    [etlPool, targetModel, targetEntity]
  );

  // 弹窗打开初始化
  useEffect(() => {
    uploadSequence.current++;
    if (!open) return;
    setMergeStrategy('SKIP_ERRORS');
    setApplyAutoFill(true);
    setEditingRow(null);
    if (resumeBatch) {
      const m = models[resumeBatch.modelKey];
      if (!m) return;
      setSelectedModelKey(m.key);
      setSelectedVersionId(resumeBatch.versionId || '');
      setSelectedEntityKey(resumeBatch.targetEntity);
      setBatchId(resumeBatch.batchNo);
      setImportMethod(resumeBatch.importMethod);
      setSourceSystem(resumeBatch.sourceSystem);
      setUploadedFileName(resumeBatch.fileName || '');
      setClaimedEtlBatchId(undefined);
      setRawHeaders([]);
      setRawFileRows([]);
      setColumnMapping({});
      const ent = m.entities.find((e) => e.key === resumeBatch.targetEntity);
      const initialRows = resumeBatch.stagingRows || [];
      if (ent && initialRows.length > 0) {
        const res = validateStagingRows({
          rows: initialRows,
          modelKey: m.key,
          modelMeta: m,
          entityMeta: ent,
          dataMap,
          rules,
        });
        setStagingRows(res.rows);
      } else {
        setStagingRows(initialRows);
      }
      setStatusFilter('ALL');
      setTypeFilter('ALL');
      setStep(2);
    } else {
      const initModel = models[defaultModelKey] || modelList[0];
      const initVer =
        versions.find((v) => v.modelKey === initModel.key && v.id === currentVersion?.id && v.status === 'Open') ||
        versions.find((v) => v.modelKey === initModel.key && v.status === 'Open') ||
        versions.find((v) => v.modelKey === initModel.key);
      setSelectedModelKey(initModel.key);
      setSelectedVersionId(initVer?.id || '');
      setSelectedEntityKey(initModel.entities[0]?.key || '');
      setBatchId(generateBatchId([...existingBatchIds, ...etlPool.map((b) => b.batchId)]));
      setImportMethod('FILE');
      setSourceSystem('Excel附件导入');
      setDefaultImportType(0);
      setUploadedFileName('');
      setRawHeaders([]);
      setRawFileRows([]);
      setColumnMapping({});
      setClaimedEtlBatchId(undefined);
      setStagingRows([]);
      setStatusFilter('ALL');
      setTypeFilter('ALL');
      setStep(0);
    }
  }, [open, resumeBatch]);

  const nextBatchId = () => generateBatchId([...existingBatchIds, batchId, ...etlPool.map((b) => b.batchId)]);

  const resetSource = (method: ImportMethod) => {
    uploadSequence.current++;
    if (claimedEtlBatchId) setBatchId(nextBatchId());
    setImportMethod(method);
    setSourceSystem(method === 'FILE' ? 'Excel附件导入' : 'SAP');
    setDefaultImportType(0);
    setStagingRows([]);
    setRawHeaders([]);
    setRawFileRows([]);
    setColumnMapping({});
    setUploadedFileName('');
    setClaimedEtlBatchId(undefined);
    setStatusFilter('ALL');
    setTypeFilter('ALL');
  };

  const changeSource = (method: ImportMethod) => {
    if (!stagingRows.length && !uploadedFileName) return resetSource(method);
    Modal.confirm({
      title: '切换导入方式？',
      content: '将清除当前选择、字段映射和未保存的修正。待认领的 ETL 批次不会删除。',
      okText: '切换', cancelText: '取消', onOk: () => resetSource(method),
    });
  };
  const handleModelSelect = (nextModelKey: ModelKey) => {
    setSelectedModelKey(nextModelKey);
    const m = models[nextModelKey];
    if (m) {
      setSelectedEntityKey(m.entities[0]?.key || '');
    }
    const openVer =
      versions.find((v) => v.modelKey === nextModelKey && v.status === 'Open') ||
      versions.find((v) => v.modelKey === nextModelKey);
    setSelectedVersionId(openVer?.id || '');
    resetSource(importMethod);
  };

  const handleEntitySelect = (nextEntityKey: string) => {
    setSelectedEntityKey(nextEntityKey);
    resetSource(importMethod);
  };

  const handleCopyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    message.success(`已复制${label}`);
  };

  // 执行全量预校验
  const runPreValidation = (rowsToCheck: StagingRow[]) => {
    if (!targetModel || !targetEntity) return rowsToCheck;
    const res = validateStagingRows({
      rows: rowsToCheck,
      modelKey: targetModel.key,
      modelMeta: targetModel,
      entityMeta: targetEntity,
      dataMap,
      rules,
    });
    setStagingRows(res.rows);
    return res.rows;
  };

  // Step 2 - 附件上传解析
  const handleUploadFile = async (file: File) => {
    if (!targetEntity) return false;
    const sequence = ++uploadSequence.current;
    try {
      const parsed = await parseImportFile(file);
      if (sequence !== uploadSequence.current) return false;
      if (!parsed.rows.length) {
        message.warning('上传文件中未解析到数据行，请检查工作表内容');
        return false;
      }
      setUploadedFileName(parsed.fileName);
      setRawHeaders(parsed.headers);
      setRawFileRows(parsed.rows);

      // 自动按名称或标签匹配列映射
      const autoMap: Record<string, string> = {};
      const findHeader = (candidates: string[]) =>
        parsed.headers.find((h) =>
          candidates.some((c) => h.trim().toLowerCase() === c.trim().toLowerCase())
        ) || '';

      autoMap['import_type'] = findHeader(['import_type', 'ImportType', '操作类型', '导入类型']);
      (targetEntity.attributes || []).forEach((a) => {
        autoMap[a.name] = findHeader([a.name, a.label, `${a.label}(${a.name})`]);
      });
      setColumnMapping(autoMap);
      setStagingRows([]);
      message.success(`已解析文件「${parsed.fileName}」，共 ${parsed.rows.length} 行待暂存数据`);
    } catch (err: any) {
      if (sequence !== uploadSequence.current) return false;
      message.error(`解析文件失败: ${err?.message || '格式不支持'}`);
    }
    return false;
  };

  // Step 2 - 一键载入附件演示数据
  const handleLoadFileDemo = () => {
    if (!targetEntity) return;
    uploadSequence.current++;
    const demoRows = buildSampleStagingRows(targetEntity, existingRecords, batchId, 'FILE');
    setUploadedFileName(`${stgTableName}_演示数据.xlsx`);
    setRawHeaders([]);
    setRawFileRows([]);
    setStagingRows(demoRows);
  };

  // Step 2 - 模拟外部 ETL 按当前 batch_id 写入 stg_* 表
  const handleSimulateEtlWrite = () => {
    if (!targetModel || !targetEntity) return;
    const simRows = buildSampleStagingRows(targetEntity, existingRecords, batchId, 'ETL');
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const newPending: EtlPendingBatch = {
      batchId,
      modelKey: targetModel.key,
      entityKey: targetEntity.key,
      stagingTableName: stgTableName,
      sourceSystem: sourceSystem === 'Excel附件导入' ? 'SAP' : sourceSystem,
      writtenAt: nowStr,
      writtenBy: 'etl_worker_01',
      rows: simRows,
    };
    onUpdateEtlPool((prev) => [newPending, ...prev.filter((p) => p.batchId !== batchId)]);
    setClaimedEtlBatchId(batchId);
    setStagingRows(simRows);
    message.success(`已模拟写入 ${simRows.length} 条记录`);
  };

  // Step 2 - 认领已有 ETL 批次
  const handleClaimEtlBatch = (pending: EtlPendingBatch) => {
    setBatchId(pending.batchId);
    setClaimedEtlBatchId(pending.batchId);
    setSourceSystem(pending.sourceSystem);
    setStagingRows(pending.rows.map((r) => ({ ...r, batchId: pending.batchId })));
    message.success(`已认领 ${pending.batchId}（${pending.rows.length} 条）`);
  };

  // Step 2 -> Step 3 校验推进
  const handleGoToStep3 = () => {
    if (!targetModel || !targetEntity) return;
    let rowsToValidate = stagingRows;
    if (importMethod === 'FILE' && rawFileRows.length > 0 && stagingRows.length === 0) {
      rowsToValidate = mapSourceRowsToStagingRows(rawFileRows, columnMapping, batchId, defaultImportType);
    }
    if (!rowsToValidate.length) {
      message.warning(
        importMethod === 'FILE'
          ? '请先上传 Excel/CSV 文件，或点击「载入演示数据」'
          : '请先认领批次或模拟 ETL 写入'
      );
      return;
    }
    uploadSequence.current++;
    runPreValidation(rowsToValidate);
    setStep(2);
  };

  // Step 3 - 行内修改 import_type
  const handleChangeRowImportType = (rowId: string, nextType: ImportType) => {
    const next = stagingRows.map((r) => (r.id === rowId ? { ...r, importType: nextType } : r));
    runPreValidation(next);
  };

  // Step 3 - 切换人工跳过
  const handleToggleSkipRow = (rowId: string, skip: boolean) => {
    const next = stagingRows.map((r) =>
      r.id === rowId ? { ...r, manualSkipped: skip, importStatus: skip ? ('SKIPPED' as const) : ('PENDING' as const) } : r
    );
    runPreValidation(next);
  };

  // Step 3 - 打开行编辑弹窗
  const handleOpenEditRow = (row: StagingRow) => {
    setEditingRow(row);
    editForm.setFieldsValue({
      importType: row.importType,
      ...row.payload,
      Code: row.code,
      Name: row.name,
    });
  };

  const handleSaveEditRow = async () => {
    if (!editingRow) return;
    const vals = await editForm.validateFields();
    const { importType, ...restPayload } = vals;
    const next = stagingRows.map((r) =>
      r.id === editingRow.id
        ? {
            ...r,
            importType: importType as ImportType,
            code: String(restPayload.Code ?? '').trim(),
            name: String(restPayload.Name ?? '').trim(),
            payload: restPayload,
            manualSkipped: false,
          }
        : r
    );
    runPreValidation(next);
    setEditingRow(null);
    message.success(`第 ${editingRow.rowNo} 行已修正并重新完成业务规则校验`);
  };

  // 保存为暂存批次（暂不正式入库）
  const handleSaveAsStagedBatch = () => {
    if (!canProceedStep1 || !targetModel || !targetEntity) return;
    const sum = summarizeStagingRows(stagingRows);
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const batch: ImportBatch = {
      id: batchId,
      batchNo: batchId,
      modelKey: targetModel.key,
      versionId: targetVersion?.id,
      versionName: targetVersion?.name,
      importMethod,
      sourceSystem,
      targetEntity: targetEntity.key,
      stagingTableName: stgTableName,
      fileName: importMethod === 'FILE' ? uploadedFileName || undefined : undefined,
      totalCount: sum.totalCount,
      successCount: sum.validCount + sum.warningCount + sum.mergedCount,
      warningCount: sum.warningCount,
      errorCount: sum.errorCount,
      skippedCount: sum.skippedCount,
      mergedCount: sum.mergedCount,
      createCount: sum.createCount,
      updateCount: sum.updateCount,
      deleteCount: sum.deleteCount,
      status: sum.mergedCount ? 'PARTIAL_MERGED' : sum.errorCount ? 'HAS_ERRORS' : 'VALIDATED',
      createdBy: '张明远 (当前用户)',
      createdAt: resumeBatch?.createdAt || nowStr,
      stagingRows,
    };
    onCommitBatch({ batch, claimedEtlBatchId });
    message.success(`批次 ${batchId} 已保存至暂存表 ${stgTableName}，可稍后在列表继续处理`);
    onClose();
  };

  // Step 4 - 确认执行正式导入
  const handleConfirmFormalImport = () => {
    if (!canProceedStep1 || !targetModel || !targetEntity || !actionableRows.length || strictBlocked) return;
    try {
      const mergeRes = executeBatchMerge({
        batchId,
        rows: stagingRows,
        existingRecords,
        entityMeta: targetEntity,
        strategy: mergeStrategy,
        applyAutoFill,
        operator: '张明远 (当前用户)',
      });
      const sum = summarizeStagingRows(mergeRes.updatedStagingRows);
      const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const batch: ImportBatch = {
        id: batchId,
        batchNo: batchId,
        modelKey: targetModel.key,
        versionId: targetVersion?.id,
        versionName: targetVersion?.name,
        importMethod,
        sourceSystem,
        targetEntity: targetEntity.key,
        stagingTableName: stgTableName,
        fileName: importMethod === 'FILE' ? uploadedFileName || undefined : undefined,
        totalCount: sum.totalCount,
        successCount: sum.mergedCount + sum.validCount + sum.warningCount,
        warningCount: sum.warningCount,
        errorCount: sum.errorCount,
        skippedCount: sum.skippedCount,
        mergedCount: sum.mergedCount,
        createCount: mergeRes.mergedCreateCount,
        updateCount: mergeRes.mergedUpdateCount,
        deleteCount: mergeRes.mergedDeleteCount,
        status: mergeRes.batchStatus,
        createdBy: resumeBatch?.createdBy || '张明远 (当前用户)',
        createdAt: resumeBatch?.createdAt || nowStr,
        mergedAt: nowStr,
        stagingRows: mergeRes.updatedStagingRows,
      };
      onCommitBatch({
        batch,
        updatedRecords: mergeRes.updatedRecords,
        newTransactions: mergeRes.newTransactions,
        claimedEtlBatchId,
      });
      message.success(
        `批次 ${batchId} 正式导入完成：新增 ${mergeRes.mergedCreateCount}、修改 ${mergeRes.mergedUpdateCount}、软删除 ${mergeRes.mergedDeleteCount}、跳过 ${mergeRes.skippedCount}`
      );
      onClose();
    } catch (err: any) {
      message.error(err?.message || '正式导入失败');
    }
  };

  const summary = useMemo(() => summarizeStagingRows(stagingRows), [stagingRows]);
  const filteredStagingRows = useMemo(
    () =>
      stagingRows.filter((r) => {
        if (statusFilter !== 'ALL' && r.importStatus !== statusFilter) return false;
        if (typeFilter !== 'ALL' && String(r.importType) !== typeFilter) return false;
        return true;
      }),
    [stagingRows, statusFilter, typeFilter]
  );

  const actionableRows = useMemo(
    () =>
      stagingRows.filter(
        (r) =>
          !r.manualSkipped &&
          (r.importStatus === 'VALID' || r.importStatus === 'WARN')
      ),
    [stagingRows]
  );

  const canProceedStep1 = Boolean(targetModel && targetVersion && targetVersion.status === 'Open' && targetEntity);
  const strictBlocked = mergeStrategy === 'STRICT' && summary.errorCount > 0;
  const planned = summarizeStagingRows(actionableRows);
  return (
    <>
      <Modal
        width={1060}
        destroyOnClose
        className="mdm-form-modal"
        title={<Space>批量导入{step > 0 && <code className="text-xs font-normal text-gray-500">{batchId}</code>}</Space>}
        open={open}
        onCancel={onClose}
        footer={
          <div className="flex justify-between items-center">
            <div>
              {step >= 2 && stagingRows.length > 0 && (
                <Button disabled={!canProceedStep1} onClick={handleSaveAsStagedBatch}>
                  暂存并退出
                </Button>
              )}
            </div>
            <Space>
              <Button onClick={onClose}>取消</Button>
              {step > 0 && !resumeBatch && (
                <Button onClick={() => setStep(step - 1)}>上一步</Button>
              )}
              {step > 2 && resumeBatch && (
                <Button onClick={() => setStep(step - 1)}>上一步</Button>
              )}
              {step === 0 && (
                <Button
                  type="primary"
                  disabled={!canProceedStep1}
                  onClick={() => setStep(1)}
                >
                  下一步
                </Button>
              )}
              {step === 1 && (
                <Button type="primary" onClick={handleGoToStep3}>
                  预校验
                </Button>
              )}
              {step === 2 && (
                <Button
                  type="primary"
                  disabled={stagingRows.length === 0}
                  onClick={() => setStep(3)}
                >
                  下一步
                </Button>
              )}
              {step === 3 && (
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  disabled={!canProceedStep1 || strictBlocked || !actionableRows.length}
                  onClick={handleConfirmFormalImport}
                >
                  确认入库
                </Button>
              )}
            </Space>
          </div>
        }
      >
        <Steps
          size="small"
          className="mb-4"
          current={step}
          items={['选择目标', '准备数据', '检查数据', '确认入库'].map((title) => ({ title }))}
        />

        {/* ==================== Step 1: 选择目标 ==================== */}
        {step === 0 && (
          <div className="flex flex-col gap-3">
            <FormSection title="导入目标">
              <Row gutter={[16, 12]}>
                <Col span={8}>
                  <div className="text-xs text-gray-500 mb-1">目标模型 *</div>
                  <Select
                    className="w-full"
                    value={selectedModelKey}
                    onChange={handleModelSelect}
                    options={modelList.map((m) => ({
                      label: `${m.cnName}`,
                      value: m.key,
                    }))}
                  />
                </Col>
                <Col span={8}>
                  <div className="text-xs text-gray-500 mb-1">目标版本 *</div>
                  <Select
                    className="w-full"
                    value={targetVersion?.id}
                    onChange={setSelectedVersionId}
                    options={modelVersions.map((v) => ({
                      label: `${v.name}（${VERSION_STATUS_LABELS[v.status]}）`,
                      value: v.id,
                      disabled: v.status !== 'Open',
                    }))}
                  />
                </Col>
                <Col span={8}>
                  <div className="text-xs text-gray-500 mb-1">目标实体 *</div>
                  <Select
                    className="w-full"
                    value={targetEntity?.key}
                    onChange={handleEntitySelect}
                    options={(targetModel?.entities || []).map((e) => ({
                      label: `${e.cnName}`,
                      value: e.key,
                    }))}
                  />
                </Col>
              </Row>

              {!canProceedStep1 && (
                <Alert
                  className="mt-3"
                  type="error"
                  showIcon
                  message="请选择可写版本和目标实体。锁定或已提交的版本不能导入。"
                />
              )}

              <Divider className="my-3" />

              <Descriptions size="small" column={2} bordered>
                <Descriptions.Item label="批次编号">
                  <Space size={6}>
                    <span className="font-mono font-semibold">{batchId}</span>
                    <Tooltip title="复制 batch_id">
                      <Button
                        aria-label="复制批次编号"
                        size="small"
                        type="text"
                        icon={<CopyOutlined />}
                        onClick={() => handleCopyText(batchId, ' batch_id')}
                      />
                    </Tooltip>
                    <Tooltip title="重新生成 batch_id">
                      <Button
                        aria-label="重新生成批次编号"
                        size="small"
                        type="text"
                        icon={<ReloadOutlined />}
                        disabled={!!claimedEtlBatchId || !!stagingRows.length}
                        onClick={() => setBatchId(nextBatchId())}
                      />
                    </Tooltip>
                  </Space>
                </Descriptions.Item>
                <Descriptions.Item label="暂存表"><code>{stgTableName}</code></Descriptions.Item>
                <Descriptions.Item label="目标表"><code>{targetEntity?.tableName || '-'}</code></Descriptions.Item>
                <Descriptions.Item label="有效成员">{activeMemberCount} 条</Descriptions.Item>
                <Descriptions.Item label="生效业务规则">{activeEntityRules.length} 条</Descriptions.Item>
                <Descriptions.Item label="操作类型">0 新增或更新，1 新增，2 修改，3 软删除</Descriptions.Item>
              </Descriptions>
            </FormSection>
          </div>
        )}

        {/* ==================== Step 2: 选择导入方式 ==================== */}
        {step === 1 && targetEntity && (
          <div className="flex flex-col gap-3">
            <Radio.Group value={importMethod} onChange={(e) => changeSource(e.target.value)}>
              <Radio value="FILE">附件导入</Radio>
              <Radio value="ETL">ETL 暂存表</Radio>
            </Radio.Group>

            {/* 附件导入面板 */}
            {importMethod === 'FILE' && (
              <FormSection
                title="导入文件"
                extra={
                  <Space>
                    <Button
                      size="small"
                      icon={<DownloadOutlined />}
                      onClick={() => {
                        downloadExcelImportTemplate(targetEntity, existingRecords);
                        message.success(`已生成并下载标准 Excel 模板：${stgTableName}_导入模板.xlsx`);
                      }}
                    >
                      下载 Excel 模板
                    </Button>
                    <Button
                      size="small"
                      type="dashed"
                      icon={<ExperimentOutlined />}
                      onClick={handleLoadFileDemo}
                    >
                      载入演示数据
                    </Button>
                  </Space>
                }
              >
                <div className="flex flex-wrap items-center gap-4 mb-3">
                  <Space size={6}>
                    <span className="text-xs text-gray-600">数据来源：</span>
                    <Select
                      size="small"
                      style={{ width: 150 }}
                      value={sourceSystem}
                      onChange={setSourceSystem}
                      options={['Excel附件导入', 'SAP', 'ERP', 'CRM', 'OA'].map((v) => ({
                        label: v,
                        value: v,
                      }))}
                    />
                  </Space>
                  <Space size={6}>
                    <span className="text-xs text-gray-600">默认操作（文件未指定时）：</span>
                    <Select
                      size="small"
                      style={{ width: 210 }}
                      value={defaultImportType}
                      onChange={(value) => { setDefaultImportType(value); if (rawFileRows.length) setStagingRows([]); }}
                      options={([0, 1, 2, 3] as ImportType[]).map((t) => ({
                        label: IMPORT_TYPE_META[t].label,
                        value: t,
                      }))}
                    />
                  </Space>
                </div>

                <Upload.Dragger
                  accept=".xlsx,.xls,.csv"
                  maxCount={1}
                  showUploadList={false}
                  beforeUpload={handleUploadFile}
                >
                  <p className="ant-upload-drag-icon">
                    <InboxOutlined />
                  </p>
                  <p className="ant-upload-text">点击或拖拽 Excel (.xlsx / .xls) / CSV 文件到此处</p>
                  <p className="ant-upload-hint">
                    模板首列为 <code>import_type</code>（0=新增或更新，1=新增，2=修改，3=软删除），解析后将关联{' '}
                    <code>batch_id={batchId}</code> 写入 <code>{stgTableName}</code>
                  </p>
                </Upload.Dragger>

                {uploadedFileName && (
                  <Alert
                    className="mt-3"
                    type="success"
                    showIcon
                    message={`已就绪文件：${uploadedFileName}（共 ${
                      rawFileRows.length || stagingRows.length
                    } 条待校验记录，将写入 ${stgTableName}）`}
                  />
                )}

                {rawHeaders.length > 0 && (
                  <div className="mt-3">
                    <div className="text-xs font-semibold text-gray-600 mb-1.5">
                      字段映射确认（源 Excel 列 → 目标暂存表 {stgTableName} 列）
                    </div>
                    <Table
                      size="small"
                      pagination={false}
                      scroll={{ y: 180 }}
                      rowKey="target"
                      dataSource={[
                        { target: 'import_type', label: '操作类型 (0/1/2/3)', required: false },
                        ...(targetEntity.attributes || []).map((a) => ({
                          target: a.name,
                          label: a.label,
                          required: Boolean(a.required || a.isPrimaryKey),
                        })),
                      ]}
                      columns={[
                        {
                          title: '目标属性 / 暂存列',
                          dataIndex: 'target',
                          width: 220,
                          render: (v, r) => (
                            <Space size={4}>
                              <span className="font-mono text-xs">{v}</span>
                              <Text type="secondary" className="text-xs">
                                {r.label}
                              </Text>
                              {r.required && <Tag color="red">必填</Tag>}
                            </Space>
                          ),
                        },
                        {
                          title: '源 Excel 列映射',
                          key: 'src',
                          render: (_, r) => (
                            <Select
                              size="small"
                              allowClear
                              placeholder="未映射（留空或走默认值）"
                              style={{ width: 240 }}
                              value={columnMapping[r.target] || undefined}
                              onChange={(val) => {
                                setColumnMapping((prev) => ({ ...prev, [r.target]: val || '' }));
                                setStagingRows([]);
                              }}
                              options={rawHeaders.map((h) => ({ label: h, value: h }))}
                            />
                          ),
                        },
                      ]}
                    />
                  </div>
                )}
              </FormSection>
            )}

            {/* ETL 导入面板 */}
            {importMethod === 'ETL' && (
              <div className="flex flex-col gap-3">
                <FormSection
                  title={`写入示例：${stgTableName}`}
                  extra={
                    <Space>
                      <Select
                        size="small"
                        style={{ width: 130 }}
                        value={sourceSystem}
                        onChange={setSourceSystem}
                        options={['SAP', 'ERP', 'CRM', 'OA', 'ETL工具'].map((v) => ({
                          label: v,
                          value: v,
                        }))}
                      />
                      <Button
                        size="small"
                        disabled={!!claimedEtlBatchId}
                        onClick={handleSimulateEtlWrite}
                      >
                        模拟 ETL 写入
                      </Button>
                    </Space>
                  }
                >
                  <Tabs
                    size="small"
                    activeKey={etlSqlTab}
                    onChange={(k) => setEtlSqlTab(k as 'sql' | 'ddl')}
                    tabBarExtraContent={
                      <Button
                        size="small"
                        type="link"
                        icon={<CopyOutlined />}
                        onClick={() =>
                          handleCopyText(
                            etlSqlTab === 'sql'
                              ? generateEtlInsertSql(targetEntity, batchId)
                              : generateStagingTableDdl(targetEntity, targetModel?.key),
                            etlSqlTab === 'sql' ? ' ETL 写入 SQL' : ' stg_* 建表 DDL'
                          )
                        }
                      >
                        复制脚本
                      </Button>
                    }
                    items={[
                      {
                        key: 'sql',
                        label: 'ETL 写入 SQL 示例（含当前 batch_id）',
                        children: (
                          <pre className="bg-slate-900 text-slate-100 p-2.5 rounded text-xs overflow-x-auto max-h-40 m-0">
                            {generateEtlInsertSql(targetEntity, batchId)}
                          </pre>
                        ),
                      },
                      {
                        key: 'ddl',
                        label: `暂存表结构 DDL (${stgTableName})`,
                        children: (
                          <pre className="bg-slate-900 text-slate-100 p-2.5 rounded text-xs overflow-x-auto max-h-40 m-0">
                            {generateStagingTableDdl(targetEntity, targetModel?.key)}
                          </pre>
                        ),
                      },
                    ]}
                  />
                </FormSection>

                <FormSection title={`待认领批次 (${matchingEtlBatches.length})`}>
                  {matchingEtlBatches.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="暂无待认领批次"
                    />
                  ) : (
                    <Table<EtlPendingBatch>
                      size="small"
                      pagination={false}
                      rowKey="batchId"
                      dataSource={matchingEtlBatches}
                      columns={[
                        {
                          title: 'batch_id',
                          dataIndex: 'batchId',
                          render: (v) => (
                            <Space size={4}>
                              <span className="font-mono font-semibold">{v}</span>
                              {v === batchId && <Tag color="blue">当前任务</Tag>}
                            </Space>
                          ),
                        },
                        { title: '源系统', dataIndex: 'sourceSystem' },
                        {
                          title: '暂存表',
                          dataIndex: 'stagingTableName',
                          render: (v) => <code>{v}</code>,
                        },
                        {
                          title: '待校验行数',
                          key: 'cnt',
                          render: (_, r) => <span className="font-semibold">{r.rows.length} 条</span>,
                        },
                        { title: '写入时间', dataIndex: 'writtenAt' },
                        {
                          title: '操作',
                          key: 'act',
                          width: 110,
                          render: (_, r) => (
                            <Button
                              size="small"
                              disabled={claimedEtlBatchId === r.batchId}
                              onClick={() => handleClaimEtlBatch(r)}
                            >
                              {claimedEtlBatchId === r.batchId ? '已选中' : '认领此批次'}
                            </Button>
                          ),
                        },
                      ]}
                    />
                  )}
                </FormSection>
              </div>
            )}
          </div>
        )}

        {/* ==================== Step 3: 业务规则预校验 ==================== */}
        {step === 2 && targetEntity && (
          <div className="flex flex-col gap-3">
            <div className="text-sm">预计新增 {planned.createCount}，修改 {planned.updateCount}，软删除 {planned.deleteCount}，幂等跳过 {planned.noopDeleteCount}</div>

            <div className="flex justify-between items-center flex-wrap gap-2">
              <Space size={8} wrap>
                <StagingStatusFilter rows={stagingRows} value={statusFilter} onChange={setStatusFilter} />
                <Select
                  size="small"
                  style={{ width: 155 }}
                  value={typeFilter}
                  onChange={setTypeFilter}
                  options={[
                    { label: '全部操作类型', value: 'ALL' },
                    { label: '0 - 新增或更新', value: '0' },
                    { label: '1 - 新增', value: '1' },
                    { label: '2 - 修改', value: '2' },
                    { label: '3 - 软删除', value: '3' },
                  ]}
                />
              </Space>
              <Button
                size="small"
                icon={<SyncOutlined />}
                onClick={() => {
                  runPreValidation(stagingRows);
                  message.success('已重新执行全部业务规则预校验');
                }}
              >
                全部重新校验
              </Button>
            </div>

            <Table<StagingRow>
              size="small"
              rowKey="id"
              pagination={{ pageSize: 6, showSizeChanger: false }}
              scroll={{ x: 960 }}
              tableLayout="fixed"
              dataSource={filteredStagingRows}
              columns={[
                { title: '行号', dataIndex: 'rowNo', width: 52 },
                {
                  title: '操作类型',
                  dataIndex: 'importType',
                  width: 145,
                  render: (val: ImportType, r) =>
                    r.importStatus === 'MERGED' ? (
                      IMPORT_TYPE_META[val].shortLabel
                    ) : (
                      <Select
                        size="small"
                        className="w-full"
                        value={val}
                        onChange={(next) => handleChangeRowImportType(r.id, next)}
                        options={([0, 1, 2, 3] as ImportType[]).map((t) => ({
                          label: IMPORT_TYPE_META[t].shortLabel,
                          value: t,
                        }))}
                      />
                    ),
                },
                {
                  title: '判定动作',
                  dataIndex: 'resolvedAction',
                  width: 90,
                  render: (act) => act ? RESOLVED_ACTION_META[act as keyof typeof RESOLVED_ACTION_META].label : '-',
                },
                {
                  title: '名称 / 编码', key: 'member', width: 175,
                  render: (_, r) => <StagingMember row={r} />,
                },
                {
                  title: '状态',
                  dataIndex: 'importStatus',
                  width: 105,
                  render: (s: StagingRow['importStatus']) => (
                    <Tooltip title={STAGING_STATUS_META[s].desc}>
                      <Tag color={STAGING_STATUS_META[s].color}>{STAGING_STATUS_META[s].label}</Tag>
                    </Tooltip>
                  ),
                },
                {
                  title: '问题与变更', key: 'feedback',
                  render: (_, r) => <StagingFeedback row={r} />,
                },
                {
                  title: '操作',
                  key: 'op',
                  width: 134,
                  fixed: 'right',
                  render: (_, r) =>
                    r.importStatus === 'MERGED' ? (
                      <Text type="secondary" className="text-xs">
                        已入库
                      </Text>
                    ) : (
                      <Space size={4}>
                        <Button
                          size="small"
                          type="link"
                          onClick={() => handleOpenEditRow(r)}
                        >
                          修正
                        </Button>
                        <Checkbox
                          checked={Boolean(r.manualSkipped)}
                          onChange={(e) => handleToggleSkipRow(r.id, e.target.checked)}
                        >
                          <span className="text-xs whitespace-nowrap">跳过</span>
                        </Checkbox>
                      </Space>
                    ),
                },
              ]}
            />
          </div>
        )}

        {/* ==================== Step 4: 正式导入 ==================== */}
        {step === 3 && targetModel && targetEntity && (
          <div className="flex flex-col gap-3">
            {(!actionableRows.length || summary.errorCount > 0) && (
              <Alert type="warning" showIcon message={strictBlocked
                ? `严格模式下不能入库，请先处理 ${summary.errorCount} 条错误。`
                : !actionableRows.length ? '没有可入库的记录。'
                : `将跳过 ${summary.errorCount} 条错误记录，保留在暂存表中供修正。`} />
            )}

            <Descriptions size="small" bordered column={2}>
              <Descriptions.Item label="批次编号">
                <span className="font-mono font-semibold">{batchId}</span>
              </Descriptions.Item>
              <Descriptions.Item label="导入方式">
                {importMethod === 'FILE' ? '附件（Excel / CSV）' : 'ETL'}
              </Descriptions.Item>
              <Descriptions.Item label="暂存表">
                <code>{stgTableName}</code>
              </Descriptions.Item>
              <Descriptions.Item label="目标模型 / 版本">
                {targetModel.cnName} / {targetVersion?.name}
              </Descriptions.Item>
              <Descriptions.Item label="目标实体">
                {targetEntity.cnName} ({targetEntity.tableName})
              </Descriptions.Item>
              <Descriptions.Item label="预计状态">
                {strictBlocked || !actionableRows.length ? '无法入库' : BATCH_STATUS_META[summary.errorCount ? 'PARTIAL_MERGED' : 'MERGED'].label}
              </Descriptions.Item>
            </Descriptions>

            <div className="text-sm">
              新增 {planned.createCount}，修改 {planned.updateCount}，软删除 {planned.deleteCount}，
              跳过 {summary.errorCount + summary.skippedCount + planned.noopDeleteCount}（含幂等跳过 {planned.noopDeleteCount}）
            </div>
            <FormSection title="入库策略">
              <div className="flex flex-col gap-3">
                <div>
                  <div className="text-xs text-gray-500 mb-1.5">异常行处理策略</div>
                  <Radio.Group
                    value={mergeStrategy}
                    onChange={(e) => setMergeStrategy(e.target.value)}
                  >
                    <Space direction="vertical">
                      <Radio value="SKIP_ERRORS">
                        跳过错误行，导入通过和含告警的记录
                      </Radio>
                      <Radio value="STRICT">
                        严格模式：存在错误时整批不入库
                      </Radio>
                    </Space>
                  </Radio.Group>
                </div>
                <Divider className="my-1" />
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium">应用自动清洗结果</div>
                    <div className="text-xs text-gray-500">
                      开启后，入库时采用已执行去空格、转大写及默认值补齐后的清洗结果
                    </div>
                  </div>
                  <Switch className="mdm-status-switch" checked={applyAutoFill} onChange={setApplyAutoFill} />
                </div>
              </div>
            </FormSection>
          </div>
        )}
      </Modal>

      {/* 在线修正单行暂存记录弹窗 */}
      <Modal
        className="mdm-form-modal"
        title={`修正第 ${editingRow?.rowNo} 行`}
        open={Boolean(editingRow)}
        onCancel={() => setEditingRow(null)}
        onOk={handleSaveEditRow}
        okText="保存并重新校验"
        width={620}
        destroyOnClose
      >
        <Form form={editForm} layout="vertical" size="small">
          <Form.Item name="importType" label="操作类型 (import_type)" rules={[{ required: true }]}>
            <Select
              options={([0, 1, 2, 3] as ImportType[]).map((t) => ({
                label: IMPORT_TYPE_META[t].label,
                value: t,
              }))}
            />
          </Form.Item>
          <Row gutter={12}>
            {(targetEntity?.attributes || []).slice(0, 12).map((attr) => (
              <Col span={12} key={attr.name}>
                <Form.Item
                  name={attr.name}
                  label={`${attr.label} (${attr.name})`}
                  rules={
                    attr.isPrimaryKey
                      ? [{ required: true, message: `请输入${attr.label}` }]
                      : undefined
                  }
                >
                  <Input placeholder={`输入 ${attr.label}`} />
                </Form.Item>
              </Col>
            ))}
          </Row>
        </Form>
      </Modal>
    </>
  );
};
