import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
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
  Statistic,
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
  CloudUploadOutlined,
  CodeOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DownloadOutlined,
  EditOutlined,
  ExperimentOutlined,
  FileExcelOutlined,
  InboxOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  ThunderboltOutlined,
  WarningOutlined,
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
    () => models[selectedModelKey] || modelList[0],
    [models, selectedModelKey, modelList]
  );
  const modelVersions = useMemo(
    () => versions.filter((v) => v.modelKey === targetModel?.key),
    [versions, targetModel]
  );
  const targetVersion = useMemo(
    () =>
      modelVersions.find((v) => v.id === selectedVersionId) ||
      modelVersions.find((v) => v.status === 'Open') ||
      modelVersions[0],
    [modelVersions, selectedVersionId]
  );
  const targetEntity = useMemo(
    () =>
      targetModel?.entities.find((e) => e.key === selectedEntityKey) ||
      targetModel?.entities[0],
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
    if (!open) return;
    if (resumeBatch) {
      const m = models[resumeBatch.modelKey] || modelList[0];
      setSelectedModelKey(m.key);
      setSelectedVersionId(resumeBatch.versionId || currentVersion?.id || '');
      setSelectedEntityKey(resumeBatch.targetEntity);
      setBatchId(resumeBatch.batchNo);
      setImportMethod(resumeBatch.importMethod);
      setSourceSystem(resumeBatch.sourceSystem);
      setUploadedFileName(resumeBatch.fileName || '');
      setClaimedEtlBatchId(undefined);
      setRawHeaders([]);
      setRawFileRows([]);
      setColumnMapping({});
      const ent = m.entities.find((e) => e.key === resumeBatch.targetEntity) || m.entities[0];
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
      setMergeStrategy('SKIP_ERRORS');
      setApplyAutoFill(true);
      setStep(0);
    }
  }, [open, resumeBatch]);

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
    setStagingRows([]);
    setRawHeaders([]);
    setRawFileRows([]);
    setUploadedFileName('');
    setClaimedEtlBatchId(undefined);
  };

  const handleEntitySelect = (nextEntityKey: string) => {
    setSelectedEntityKey(nextEntityKey);
    setStagingRows([]);
    setRawHeaders([]);
    setRawFileRows([]);
    setUploadedFileName('');
    setClaimedEtlBatchId(undefined);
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
    try {
      const parsed = await parseImportFile(file);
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
      message.error(`解析文件失败: ${err?.message || '格式不支持'}`);
    }
    return false;
  };

  // Step 2 - 一键载入附件演示数据
  const handleLoadFileDemo = () => {
    if (!targetEntity) return;
    const demoRows = buildSampleStagingRows(targetEntity, existingRecords, batchId, 'FILE');
    setUploadedFileName(`${stgTableName}_演示数据.xlsx`);
    setRawHeaders([]);
    setRawFileRows([]);
    setStagingRows(demoRows);
    message.success(`已载入 ${demoRows.length} 条附件演示数据到暂存表 ${stgTableName} (batch_id: ${batchId})`);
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
    message.success(`已模拟外部 ETL 写入 ${simRows.length} 条记录至 ${stgTableName} (batch_id: ${batchId})`);
  };

  // Step 2 - 认领已有 ETL 批次
  const handleClaimEtlBatch = (pending: EtlPendingBatch) => {
    setBatchId(pending.batchId);
    setClaimedEtlBatchId(pending.batchId);
    setSourceSystem(pending.sourceSystem);
    setStagingRows(pending.rows.map((r) => ({ ...r, batchId: pending.batchId })));
    message.success(`已认领暂存表 ${pending.stagingTableName} 中的批次 ${pending.batchId}（${pending.rows.length} 条）`);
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
          : '请先认领 stg_* 暂存表中的 ETL 批次，或点击「模拟外部 ETL 按当前 batch_id 写入数据」'
      );
      return;
    }
    const validated = runPreValidation(rowsToValidate);
    const sum = summarizeStagingRows(validated);
    message.info(
      `预校验完成：通过 ${sum.validCount} 条，告警 ${sum.warningCount} 条，阻断异常 ${sum.errorCount} 条`
    );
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
    if (!targetModel || !targetEntity) return;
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
      successCount: sum.validCount + sum.warningCount,
      warningCount: sum.warningCount,
      errorCount: sum.errorCount,
      skippedCount: sum.skippedCount,
      mergedCount: sum.mergedCount,
      createCount: sum.createCount,
      updateCount: sum.updateCount,
      deleteCount: sum.deleteCount,
      status: sum.errorCount > 0 ? 'HAS_ERRORS' : 'VALIDATED',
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
    if (!targetModel || !targetEntity) return;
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

  return (
    <>
      <Modal
        width={1060}
        destroyOnClose
        title={
          <Space size={8}>
            <CloudUploadOutlined />
            <span>主数据批量导入向导</span>
            {batchId && (
              <Tag color="geekblue" className="font-mono">
                batch_id: {batchId}
              </Tag>
            )}
            {targetEntity && (
              <Tag color="cyan" className="font-mono">
                {stgTableName}
              </Tag>
            )}
          </Space>
        }
        open={open}
        onCancel={onClose}
        footer={
          <div className="flex justify-between items-center">
            <div>
              {step >= 2 && stagingRows.length > 0 && (
                <Button onClick={handleSaveAsStagedBatch}>
                  暂存退出（保留至批次列表）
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
                  下一步：选择导入方式
                </Button>
              )}
              {step === 1 && (
                <Button type="primary" onClick={handleGoToStep3}>
                  下一步：执行业务规则预校验
                </Button>
              )}
              {step === 2 && (
                <Button
                  type="primary"
                  disabled={stagingRows.length === 0}
                  onClick={() => setStep(3)}
                >
                  下一步：确认正式导入
                </Button>
              )}
              {step === 3 && (
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  disabled={mergeStrategy === 'STRICT' && summary.errorCount > 0}
                  onClick={handleConfirmFormalImport}
                >
                  确认执行正式导入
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
          items={[
            { title: '1. 选择目标', description: '模型 / 版本 / 实体' },
            { title: '2. 选择导入方式', description: '附件导入 / ETL写入stg_*' },
            { title: '3. 业务规则预校验', description: 'L1+L3预检与在线修正' },
            { title: '4. 正式导入', description: '合并入库与审计日志' },
          ]}
        />

        {/* ==================== Step 1: 选择目标 ==================== */}
        {step === 0 && (
          <div className="flex flex-col gap-3">
            <Alert
              type="info"
              showIcon
              message="系统已自动生成本次导入任务的唯一 batch_id，后续上传暂存、外部 ETL 写入识别、规则预校验与正式入库均按该 batch_id 关联追踪。"
            />
            <Card size="small" title="导入任务目标配置">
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
                  <div className="text-xs text-gray-500 mb-1">目标版本（仅 Open 状态允许写入）*</div>
                  <Select
                    className="w-full"
                    value={targetVersion?.id}
                    onChange={setSelectedVersionId}
                    options={modelVersions.map((v) => ({
                      label: (
                        <Space size={6}>
                          <span>{v.name}</span>
                          <Tag
                            color={
                              v.status === 'Open'
                                ? 'success'
                                : v.status === 'Locked'
                                  ? 'warning'
                                  : 'default'
                            }
                            style={{ marginInlineEnd: 0 }}
                          >
                            {v.status}
                          </Tag>
                        </Space>
                      ),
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

              {targetVersion && targetVersion.status !== 'Open' && (
                <Alert
                  className="mt-3"
                  type="error"
                  showIcon
                  message={`当前所选版本 ${targetVersion.name} 状态为 ${targetVersion.status}，不允许执行批量导入，请选择 Open 状态版本`}
                />
              )}

              <Divider className="my-3" />

              <Descriptions size="small" column={3} bordered>
                <Descriptions.Item label="自动生成 batch_id">
                  <Space size={6}>
                    <span className="font-mono font-semibold text-blue-700">{batchId}</span>
                    <Tooltip title="复制 batch_id">
                      <Button
                        size="small"
                        type="text"
                        icon={<CopyOutlined />}
                        onClick={() => handleCopyText(batchId, ' batch_id')}
                      />
                    </Tooltip>
                    <Tooltip title="重新生成 batch_id">
                      <Button
                        size="small"
                        type="text"
                        icon={<ReloadOutlined />}
                        onClick={() =>
                          setBatchId(generateBatchId([...existingBatchIds, batchId]))
                        }
                      />
                    </Tooltip>
                  </Space>
                </Descriptions.Item>
                <Descriptions.Item label="自动关联暂存表">
                  <Tag color="cyan" className="font-mono">
                    {stgTableName}
                  </Tag>
                </Descriptions.Item>
                <Descriptions.Item label="目标主数据物理表">
                  <Tag color="blue" className="font-mono">
                    {targetEntity?.tableName || '-'}
                  </Tag>
                </Descriptions.Item>
                <Descriptions.Item label="当前有效成员数">
                  <span className="font-semibold">{activeMemberCount}</span> 条
                </Descriptions.Item>
                <Descriptions.Item label="生效业务规则数">
                  <span className="font-semibold text-blue-600">{activeEntityRules.length}</span> 条（含 L1 固有约束）
                </Descriptions.Item>
                <Descriptions.Item label="支持操作类型">
                  <Space size={4} wrap>
                    <Tag color="blue">0:新增/更新</Tag>
                    <Tag color="green">1:新增</Tag>
                    <Tag color="gold">2:修改</Tag>
                    <Tag color="red">3:软删除</Tag>
                  </Space>
                </Descriptions.Item>
              </Descriptions>
            </Card>
          </div>
        )}

        {/* ==================== Step 2: 选择导入方式 ==================== */}
        {step === 1 && targetEntity && (
          <div className="flex flex-col gap-3">
            <Row gutter={12}>
              <Col span={12}>
                <Card
                  size="small"
                  hoverable
                  onClick={() => {
                    setImportMethod('FILE');
                    setSourceSystem('Excel附件导入');
                  }}
                  style={{
                    borderColor: importMethod === 'FILE' ? '#1677ff' : '#e5e7eb',
                    background: importMethod === 'FILE' ? '#f0f7ff' : '#fff',
                  }}
                >
                  <Space align="start">
                    <FileExcelOutlined style={{ fontSize: 22, color: '#1677ff' }} />
                    <div>
                      <div className="font-semibold">
                        方式一：附件导入（Excel / CSV）
                        {importMethod === 'FILE' && (
                          <Tag color="blue" className="ml-2">
                            当前选择
                          </Tag>
                        )}
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        下载实体标准 Excel 模板（.xlsx）填报后上传，系统解析并写入{' '}
                        <code>{stgTableName}</code>
                      </div>
                    </div>
                  </Space>
                </Card>
              </Col>
              <Col span={12}>
                <Card
                  size="small"
                  hoverable
                  onClick={() => {
                    setImportMethod('ETL');
                    if (sourceSystem === 'Excel附件导入') setSourceSystem('SAP');
                  }}
                  style={{
                    borderColor: importMethod === 'ETL' ? '#1677ff' : '#e5e7eb',
                    background: importMethod === 'ETL' ? '#f0f7ff' : '#fff',
                  }}
                >
                  <Space align="start">
                    <DatabaseOutlined style={{ fontSize: 22, color: '#722ed1' }} />
                    <div>
                      <div className="font-semibold">
                        方式二：ETL 导入（外部写入 stg_* 表）
                        {importMethod === 'ETL' && (
                          <Tag color="purple" className="ml-2">
                            当前选择
                          </Tag>
                        )}
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        外部 ETL（DataX / Kettle / SQL）按 <code>batch_id</code> 写入{' '}
                        <code>{stgTableName}</code> 后，在此检测认领
                      </div>
                    </div>
                  </Space>
                </Card>
              </Col>
            </Row>

            {/* 附件导入面板 */}
            {importMethod === 'FILE' && (
              <Card
                size="small"
                title="Excel 附件上传与暂存解析"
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
                      下载 Excel 标准模板 (.xlsx)
                    </Button>
                    <Button
                      size="small"
                      type="dashed"
                      icon={<ExperimentOutlined />}
                      onClick={handleLoadFileDemo}
                    >
                      载入演示数据（含 0/1/2/3 与异常）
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
                    <span className="text-xs text-gray-600">缺省 import_type（文件未指定该列时生效）：</span>
                    <Select
                      size="small"
                      style={{ width: 210 }}
                      value={defaultImportType}
                      onChange={setDefaultImportType}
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
                              onChange={(val) =>
                                setColumnMapping((prev) => ({ ...prev, [r.target]: val || '' }))
                              }
                              options={rawHeaders.map((h) => ({ label: h, value: h }))}
                            />
                          ),
                        },
                      ]}
                    />
                  </div>
                )}
              </Card>
            )}

            {/* ETL 导入面板 */}
            {importMethod === 'ETL' && (
              <div className="flex flex-col gap-3">
                <Card
                  size="small"
                  title={
                    <Space size={8}>
                      <CodeOutlined />
                      <span>
                        外部 ETL 写入指引（目标表：<code>{stgTableName}</code>，任务批次：
                        <code>{batchId}</code>）
                      </span>
                    </Space>
                  }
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
                        type="primary"
                        ghost
                        icon={<ThunderboltOutlined />}
                        onClick={handleSimulateEtlWrite}
                      >
                        模拟外部 ETL 按当前 batch_id 写入数据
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
                </Card>

                <Card
                  size="small"
                  title={
                    <Space>
                      <span>已写入 {stgTableName} 的待处理 ETL 批次</span>
                      <Badge count={matchingEtlBatches.length} showZero color="#1677ff" />
                    </Space>
                  }
                >
                  {matchingEtlBatches.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description={`暂未检测到写入 ${stgTableName} 的待认领 ETL 数据，可点击上方「模拟外部 ETL 按当前 batch_id 写入数据」体验完整流程`}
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
                          render: (v) => <Tag color="cyan">{v}</Tag>,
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
                              type={claimedEtlBatchId === r.batchId ? 'primary' : 'default'}
                              onClick={() => handleClaimEtlBatch(r)}
                            >
                              {claimedEtlBatchId === r.batchId ? '已选中' : '认领此批次'}
                            </Button>
                          ),
                        },
                      ]}
                    />
                  )}
                </Card>
              </div>
            )}
          </div>
        )}

        {/* ==================== Step 3: 业务规则预校验 ==================== */}
        {step === 2 && targetEntity && (
          <div className="flex flex-col gap-3">
            <Row gutter={10}>
              <Col span={4}>
                <Card size="small" bodyStyle={{ padding: '8px 12px' }}>
                  <Statistic title="暂存总行数" value={summary.totalCount} valueStyle={{ fontSize: 18 }} />
                </Card>
              </Col>
              <Col span={4}>
                <Card size="small" bodyStyle={{ padding: '8px 12px' }}>
                  <Statistic
                    title="校验通过"
                    value={summary.validCount}
                    valueStyle={{ fontSize: 18, color: '#389e0d' }}
                  />
                </Card>
              </Col>
              <Col span={4}>
                <Card size="small" bodyStyle={{ padding: '8px 12px' }}>
                  <Statistic
                    title="通过(含告警)"
                    value={summary.warningCount}
                    valueStyle={{ fontSize: 18, color: '#d48806' }}
                  />
                </Card>
              </Col>
              <Col span={4}>
                <Card size="small" bodyStyle={{ padding: '8px 12px' }}>
                  <Statistic
                    title="阻断异常"
                    value={summary.errorCount}
                    valueStyle={{ fontSize: 18, color: summary.errorCount > 0 ? '#cf1322' : '#9ca3af' }}
                  />
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small" bodyStyle={{ padding: '8px 12px' }}>
                  <div className="text-xs text-gray-500 mb-1">预计执行操作分布</div>
                  <Space size={6} wrap>
                    <Tag color="green">新增 {summary.createCount}</Tag>
                    <Tag color="blue">修改 {summary.updateCount}</Tag>
                    <Tag color="volcano">软删除 {summary.deleteCount}</Tag>
                    {summary.noopDeleteCount > 0 && (
                      <Tag color="default">幂等跳过 {summary.noopDeleteCount}</Tag>
                    )}
                    {summary.skippedCount > 0 && (
                      <Tag color="default">已跳过 {summary.skippedCount}</Tag>
                    )}
                  </Space>
                </Card>
              </Col>
            </Row>

            <div className="flex justify-between items-center flex-wrap gap-2">
              <Space size={8} wrap>
                <Select
                  size="small"
                  style={{ width: 140 }}
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    { label: '全部校验状态', value: 'ALL' },
                    { label: '阻断异常 (ERROR)', value: 'ERROR' },
                    { label: '通过含告警 (WARN)', value: 'WARN' },
                    { label: '校验通过 (VALID)', value: 'VALID' },
                    { label: '已跳过 (SKIPPED)', value: 'SKIPPED' },
                  ]}
                />
                <Select
                  size="small"
                  style={{ width: 155 }}
                  value={typeFilter}
                  onChange={setTypeFilter}
                  options={[
                    { label: '全部 import_type', value: 'ALL' },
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
              dataSource={filteredStagingRows}
              columns={[
                { title: '行号', dataIndex: 'rowNo', width: 52 },
                {
                  title: 'import_type',
                  dataIndex: 'importType',
                  width: 145,
                  render: (val: ImportType, r) =>
                    r.importStatus === 'MERGED' ? (
                      <Tag color={IMPORT_TYPE_META[val].color}>{IMPORT_TYPE_META[val].shortLabel}</Tag>
                    ) : (
                      <Select
                        size="small"
                        style={{ width: 132 }}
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
                  render: (act) =>
                    act ? (
                      <Tag color={RESOLVED_ACTION_META[act as keyof typeof RESOLVED_ACTION_META].color}>
                        {RESOLVED_ACTION_META[act as keyof typeof RESOLVED_ACTION_META].label}
                      </Tag>
                    ) : (
                      '-'
                    ),
                },
                {
                  title: '编码 (Code)',
                  dataIndex: 'code',
                  width: 145,
                  render: (v, r) => (
                    <div>
                      <span className="font-mono font-medium">{v || '(空)'}</span>
                      {r.autoFillChanges && r.autoFillChanges.length > 0 && (
                        <div>
                          <Tooltip
                            title={r.autoFillChanges
                              .map((c) => `${c.field}: "${c.oldValue}" → "${c.newValue}" (${c.ruleName})`)
                              .join('；')}
                          >
                            <Tag color="green" className="mt-0.5 text-[11px]">
                              自动清洗 ×{r.autoFillChanges.length}
                            </Tag>
                          </Tooltip>
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  title: '名称 (Name)',
                  dataIndex: 'name',
                  width: 170,
                  ellipsis: true,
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
                  title: '规则预检结果 / 变更 Diff',
                  key: 'msg',
                  render: (_, r) => (
                    <div className="text-xs space-y-0.5">
                      {r.errorMessages.map((m, idx) => (
                        <div key={`e-${idx}`} className="text-red-600">
                          • {m}
                        </div>
                      ))}
                      {r.warningMessages.map((m, idx) => (
                        <div key={`w-${idx}`} className="text-amber-600">
                          • [告警] {m}
                        </div>
                      ))}
                      {r.diffPreview && r.diffPreview.length > 0 && (
                        <div className="text-gray-500">
                          变更预览：
                          {r.diffPreview.slice(0, 3).map((d) => (
                            <span key={d.field} className="mr-2">
                              <b>{d.label}</b>:{' '}
                              <span className="diff-old">{d.oldValue}</span> →{' '}
                              <span className="diff-new">{d.newValue}</span>
                            </span>
                          ))}
                          {r.diffPreview.length > 3 && `等 ${r.diffPreview.length} 项`}
                        </div>
                      )}
                      {r.errorMessages.length === 0 &&
                        r.warningMessages.length === 0 &&
                        (!r.diffPreview || r.diffPreview.length === 0) && (
                          <span className="text-green-600">全部 L1 + L3 业务规则校验通过</span>
                        )}
                    </div>
                  ),
                },
                {
                  title: '操作',
                  key: 'op',
                  width: 115,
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
                          icon={<EditOutlined />}
                          onClick={() => handleOpenEditRow(r)}
                        >
                          修正
                        </Button>
                        <Checkbox
                          checked={Boolean(r.manualSkipped)}
                          onChange={(e) => handleToggleSkipRow(r.id, e.target.checked)}
                        >
                          <span className="text-xs">跳过</span>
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
            <Alert
              type={summary.errorCount > 0 ? 'warning' : 'success'}
              showIcon
              icon={summary.errorCount > 0 ? <WarningOutlined /> : <SafetyCertificateOutlined />}
              message={
                summary.errorCount > 0
                  ? `批次 ${batchId} 仍有 ${summary.errorCount} 条阻断异常行；在「跳过错误行」策略下将入库其余 ${actionableRows.length} 条记录，批次状态记为「部分入库」`
                  : `批次 ${batchId} 全部可导入行已通过业务规则预校验，确认后将正式写入目标主数据表 ${targetEntity.tableName}`
              }
            />

            <Descriptions size="small" bordered column={3}>
              <Descriptions.Item label="任务 batch_id">
                <span className="font-mono font-semibold">{batchId}</span>
              </Descriptions.Item>
              <Descriptions.Item label="导入方式">
                <Tag color={importMethod === 'FILE' ? 'blue' : 'purple'}>
                  {importMethod === 'FILE' ? '附件导入 (Excel/CSV)' : 'ETL 导入 (stg_*)'}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="暂存表">
                <Tag color="cyan">{stgTableName}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="目标模型 / 版本">
                {targetModel.cnName} / {targetVersion?.name}
              </Descriptions.Item>
              <Descriptions.Item label="目标实体">
                {targetEntity.cnName} ({targetEntity.tableName})
              </Descriptions.Item>
              <Descriptions.Item label="预计状态">
                <Tag
                  color={
                    BATCH_STATUS_META[
                      summary.errorCount === 0
                        ? 'MERGED'
                        : actionableRows.length > 0
                          ? 'PARTIAL_MERGED'
                          : 'HAS_ERRORS'
                    ].color
                  }
                >
                  {
                    BATCH_STATUS_META[
                      summary.errorCount === 0
                        ? 'MERGED'
                        : actionableRows.length > 0
                          ? 'PARTIAL_MERGED'
                          : 'HAS_ERRORS'
                    ].label
                  }
                </Tag>
              </Descriptions.Item>
            </Descriptions>

            <Row gutter={12}>
              <Col span={6}>
                <Card size="small">
                  <Statistic
                    title="预计新增 (CREATE)"
                    value={actionableRows.filter((r) => r.resolvedAction === 'CREATE').length}
                    valueStyle={{ color: '#389e0d' }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small">
                  <Statistic
                    title="预计修改 (UPDATE)"
                    value={actionableRows.filter((r) => r.resolvedAction === 'UPDATE').length}
                    valueStyle={{ color: '#1677ff' }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small">
                  <Statistic
                    title="预计软删除 (DELETE)"
                    value={actionableRows.filter((r) => r.resolvedAction === 'SOFT_DELETE').length}
                    valueStyle={{ color: '#cf1322' }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small">
                  <Statistic
                    title="跳过 / 幂等忽略"
                    value={
                      summary.errorCount +
                      summary.skippedCount +
                      actionableRows.filter((r) => r.resolvedAction === 'NOOP_DELETE').length
                    }
                    valueStyle={{ color: '#8c8c8c' }}
                  />
                </Card>
              </Col>
            </Row>

            <Card size="small" title="正式导入执行策略">
              <div className="flex flex-col gap-3">
                <div>
                  <div className="text-xs text-gray-500 mb-1.5">异常行处理策略</div>
                  <Radio.Group
                    value={mergeStrategy}
                    onChange={(e) => setMergeStrategy(e.target.value)}
                  >
                    <Space direction="vertical">
                      <Radio value="SKIP_ERRORS">
                        跳过错误行，仅正式导入「校验通过」与「通过(含告警)」行（推荐，异常行保留在{' '}
                        <code>{stgTableName}</code> 供后续修正重导）
                      </Radio>
                      <Radio value="STRICT">
                        严格模式：存在任意 <code>ERROR</code> 阻断行时禁止整个批次入库
                      </Radio>
                    </Space>
                  </Radio.Group>
                </div>
                <Divider className="my-1" />
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium">应用规则引擎模式 D 自动清洗值</div>
                    <div className="text-xs text-gray-500">
                      开启后，入库时采用已执行去空格、转大写及默认值补齐后的清洗结果
                    </div>
                  </div>
                  <Switch checked={applyAutoFill} onChange={setApplyAutoFill} />
                </div>
              </div>
            </Card>
          </div>
        )}
      </Modal>

      {/* 在线修正单行暂存记录弹窗 */}
      <Modal
        title={`在线修正暂存行 #${editingRow?.rowNo ?? ''} (${stgTableName})`}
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
