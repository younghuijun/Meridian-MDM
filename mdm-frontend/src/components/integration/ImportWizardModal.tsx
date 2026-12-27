import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Collapse,
  Descriptions,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Statistic,
  Steps,
  Table,
  Tag,
  Typography,
  Upload,
  message,
} from 'antd';
import {
  ApiOutlined,
  CheckCircleOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DownloadOutlined,
  EditOutlined,
  FileExcelOutlined,
  InboxOutlined,
  ReloadOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import * as XLSX from 'xlsx';
import type {
  EntityMeta,
  ImportBatch,
  ImportMethod,
  ImportType,
  MdmVersion,
  ModelKey,
  ModelMeta,
  StagingRow,
} from '../../types';
import { integrationApi } from '../../api/integrationApi';

const { Text } = Typography;

export const IMPORT_METHOD_META: Record<string, { color: string; text: string }> = {
  EXCEL: { color: 'blue', text: 'Excel' },
  API: { color: 'orange', text: 'API' },
  STAGING: { color: 'purple', text: '暂存表' },
  FILE: { color: 'blue', text: 'Excel' },
  ETL: { color: 'purple', text: '暂存表' },
};

export const IMPORT_TYPE_OPTIONS: { value: ImportType; label: string; color: string; short: string }[] = [
  { value: 0, label: '0 - 新增或更新 (UPSERT)', color: 'blue', short: 'UPSERT' },
  { value: 1, label: '1 - 仅新增 (CREATE)', color: 'green', short: 'CREATE' },
  { value: 2, label: '2 - 仅更新 (UPDATE)', color: 'cyan', short: 'UPDATE' },
  { value: 3, label: '3 - 软删除 (SOFT_DELETE)', color: 'red', short: 'DELETE' },
];

export const STAGING_STATUS_COLOR: Record<string, { label: string; color: string }> = {
  PENDING: { label: '待校验', color: 'default' },
  VALID: { label: '校验通过', color: 'success' },
  WARN: { label: '存在告警', color: 'warning' },
  ERROR: { label: '校验失败', color: 'error' },
  MERGED: { label: '已合并', color: 'blue' },
  SKIPPED: { label: '已跳过', color: 'default' },
};

interface ImportWizardModalProps {
  open: boolean;
  onClose: () => void;
  models: Record<string, ModelMeta>;
  defaultModelKey: ModelKey;
  versions: MdmVersion[];
  currentVersion?: MdmVersion;
  resumeBatch?: ImportBatch | null;
  onCompleted: (batch: ImportBatch, merged: boolean) => void;
}

export const ImportWizardModal: React.FC<ImportWizardModalProps> = ({
  open,
  onClose,
  models,
  defaultModelKey,
  versions,
  currentVersion,
  resumeBatch,
  onCompleted,
}) => {
  const [step, setStep] = useState(0);
  const [selectedModelKey, setSelectedModelKey] = useState<ModelKey>(defaultModelKey);
  const [selectedVersionId, setSelectedVersionId] = useState<string>(currentVersion?.id || '');
  const [selectedEntityKey, setSelectedEntityKey] = useState<string>('');

  const [importMethod, setImportMethod] = useState<ImportMethod>('EXCEL');
  const [uploadFileObj, setUploadFileObj] = useState<File | null>(null);
  const [previewRows, setPreviewRows] = useState<Record<string, any>[]>([]);
  const [ddlInfo, setDdlInfo] = useState<{ stagingTableName: string; ddlSql: string; insertSql: string } | null>(null);

  const [stagedBatch, setStagedBatch] = useState<ImportBatch | null>(null);
  const [stagingRows, setStagingRows] = useState<StagingRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [busy, setBusy] = useState(false);
  const [includeWarnings, setIncludeWarnings] = useState(true);

  const [editingRow, setEditingRow] = useState<StagingRow | null>(null);
  const [editForm] = Form.useForm();

  const modelList = useMemo(() => Object.values(models), [models]);
  const targetModel = useMemo(
    () => models[selectedModelKey] || modelList[0],
    [models, selectedModelKey, modelList]
  );
  const modelVersions = useMemo(
    () => versions.filter((v) => v.modelKey === targetModel?.modelKey),
    [versions, targetModel]
  );
  const targetVersion = useMemo(
    () =>
      modelVersions.find((v) => v.id === selectedVersionId) ||
      modelVersions.find((v) => v.status === 'Open') ||
      modelVersions[0],
    [modelVersions, selectedVersionId]
  );
  const targetEntity: EntityMeta | undefined = useMemo(
    () =>
      targetModel?.entities.find((e) => e.entityKey === selectedEntityKey) ||
      targetModel?.entities[0],
    [targetModel, selectedEntityKey]
  );

  useEffect(() => {
    if (!open) return;
    if (resumeBatch) {
      setStep(1);
      setSelectedModelKey(resumeBatch.modelKey);
      setSelectedEntityKey(resumeBatch.targetEntity);
      setSelectedVersionId(resumeBatch.versionId || '');
      setImportMethod('STAGING');
      setStagedBatch(resumeBatch);
      setStagingRows([]);
      setUploadFileObj(null);
      setPreviewRows([]);
      setStatusFilter('ALL');
      setIncludeWarnings(true);
      integrationApi
        .getStagingDdl(resumeBatch.modelKey, resumeBatch.targetEntity, resumeBatch.batchNo)
        .then(setDdlInfo)
        .catch(() => setDdlInfo(null));
      return;
    }
    setStep(0);
    setSelectedModelKey(defaultModelKey);
    const m = models[defaultModelKey] || Object.values(models)[0];
    setSelectedEntityKey(m?.entities?.[0]?.entityKey || '');
    setSelectedVersionId(currentVersion?.id || versions.find((v) => v.modelKey === defaultModelKey)?.id || '');
    setImportMethod('EXCEL');
    setUploadFileObj(null);
    setPreviewRows([]);
    setStagedBatch(null);
    setStagingRows([]);
    setStatusFilter('ALL');
    setIncludeWarnings(true);
  }, [open, resumeBatch, defaultModelKey, currentVersion?.id]);

  useEffect(() => {
    if (!open || !targetModel || !targetEntity) return;
    const activeBatchNo =
      stagedBatch && stagedBatch.modelKey === targetModel.modelKey && stagedBatch.targetEntity === targetEntity.entityKey
        ? stagedBatch.batchNo
        : undefined;
    integrationApi
      .getStagingDdl(targetModel.modelKey, targetEntity.entityKey, activeBatchNo)
      .then(setDdlInfo)
      .catch(() => setDdlInfo(null));
  }, [open, targetModel?.modelKey, targetEntity?.entityKey, stagedBatch?.batchNo]);

  const handleDownloadTemplate = () => {
    if (!targetEntity) return;
    const attrs = targetEntity.attributes || [];
    const headerRow: Record<string, any> = { ImportType: 0, Code: '', Name: '' };
    attrs.forEach((a) => {
      if (a.name !== 'Code' && a.name !== 'Name') {
        headerRow[a.name] = '';
      }
    });
    const sampleRow: Record<string, any> = {
      ImportType: 0,
      Code: `${targetEntity.entityKey.toUpperCase().slice(0, 3)}-IMP-001`,
      Name: `${targetEntity.cnName.split(' (')[0]}导入示例`,
    };
    attrs.forEach((a) => {
      if (a.name !== 'Code' && a.name !== 'Name') {
        sampleRow[a.name] = a.dataType === 'Number' ? 99 : '';
      }
    });
    const ws = XLSX.utils.json_to_sheet([sampleRow], { header: Object.keys(headerRow) });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, targetEntity.entityKey.slice(0, 31));
    XLSX.writeFile(wb, `${targetModel?.modelKey}_${targetEntity.entityKey}_导入模板.xlsx`);
    message.success('已下载标准 Excel 导入模板（含 ImportType 列）');
  };

  const handleBeforeUpload = async (file: File) => {
    setUploadFileObj(file);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
      setPreviewRows(rows);
      message.success(`已解析文件「${file.name}」，共 ${rows.length} 行数据`);
    } catch (err: any) {
      message.error(`解析本地文件失败: ${err?.message || '请确认文件格式为 .xlsx/.csv'}`);
    }
    return false;
  };

  const handleExcelStage = async () => {
    if (!targetModel || !targetEntity) return;
    setBusy(true);
    try {
      let batch: ImportBatch;
      if (uploadFileObj && previewRows.length === 0) {
        batch = await integrationApi.uploadFile(uploadFileObj, {
          modelKey: targetModel.modelKey,
          targetEntity: targetEntity.entityKey,
          versionId: targetVersion?.id,
          operator: '张明远',
        });
      } else {
        if (previewRows.length === 0) {
          message.warning('请先上传 Excel/CSV 文件或载入演示样本');
          setBusy(false);
          return;
        }
        batch = await integrationApi.stageJson({
          modelKey: targetModel.modelKey,
          targetEntity: targetEntity.entityKey,
          versionId: targetVersion?.id,
          operator: '张明远',
          importMethod: 'EXCEL',
          fileName: uploadFileObj?.name || 'manual_upload.xlsx',
          records: previewRows,
        });
      }
      const rows = await integrationApi.listBatchRows(batch.id);
      setStagedBatch(batch);
      setStagingRows(rows);
      onCompleted(batch, false);
      setStep(2);
      message.success(`批次 ${batch.batchNo} 已写入暂存区并完成 L1+L3 预校验`);
    } catch (err: any) {
      message.error(`暂存预校验失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleInitStagingBatch = async () => {
    if (!targetModel || !targetEntity) return;
    setBusy(true);
    try {
      const res = await integrationApi.initStagingBatch({
        modelKey: targetModel.modelKey,
        targetEntity: targetEntity.entityKey,
        versionId: targetVersion?.id,
        operator: '张明远',
      });
      setStagedBatch(res.batch);
      setDdlInfo({
        stagingTableName: res.stagingTableName,
        ddlSql: res.ddlSql,
        insertSql: res.insertSql,
      });
      onCompleted(res.batch, false);
      message.success(`批次 ${res.batch.batchNo} 已预保存，请执行 INSERT SQL 后再读取暂存表`);
    } catch (err: any) {
      message.error(`预保存批次失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadFromStaging = async () => {
    if (!stagedBatch) return;
    setBusy(true);
    try {
      const loaded = await integrationApi.loadStagingBatch(stagedBatch.id);
      const rows = await integrationApi.listBatchRows(loaded.id);
      setStagedBatch(loaded);
      setStagingRows(rows);
      onCompleted(loaded, false);
      setStep(2);
      message.success(`已从暂存表读取 ${loaded.totalCount} 行数据并完成 L1+L3 预校验`);
    } catch (err: any) {
      message.error(`读取暂存表失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRevalidateBatch = async () => {
    if (!stagedBatch) return;
    setBusy(true);
    try {
      const updated = await integrationApi.revalidateBatch(stagedBatch.id);
      const rows = await integrationApi.listBatchRows(stagedBatch.id);
      setStagedBatch(updated);
      setStagingRows(rows);
      message.success('已完成全批次重验');
    } catch (err: any) {
      message.error(`重验失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRowEdit = async () => {
    if (!editingRow || !stagedBatch) return;
    const vals = await editForm.validateFields();
    const { importType, manualSkipped, ...payload } = vals;
    setBusy(true);
    try {
      await integrationApi.fixStagingRow(editingRow.id, {
        payload,
        importType,
        manualSkipped,
      });
      const [updatedBatch, rows] = await Promise.all([
        integrationApi.revalidateBatch(stagedBatch.id),
        integrationApi.listBatchRows(stagedBatch.id),
      ]);
      setStagedBatch(updatedBatch);
      setStagingRows(rows);
      setEditingRow(null);
      message.success(`第 ${editingRow.rowNo} 行已修正并重新校验`);
    } catch (err: any) {
      message.error(`修正暂存行失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleMergeNow = async () => {
    if (!stagedBatch) return;
    setBusy(true);
    try {
      const merged = await integrationApi.mergeBatch(stagedBatch.id, '张明远', includeWarnings);
      message.success(`批次 ${merged.batchNo} 合并完成（已合并 ${merged.mergedCount ?? merged.successCount} 条）`);
      onCompleted(merged, true);
      onClose();
    } catch (err: any) {
      message.error(`合并入库失败: ${err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  const isCurrentStagingBatchSaved = Boolean(
    stagedBatch &&
      stagedBatch.importMethod === 'STAGING' &&
      stagedBatch.modelKey === targetModel?.modelKey &&
      stagedBatch.targetEntity === targetEntity?.entityKey
  );
  const filteredRows = stagingRows.filter((r) => statusFilter === 'ALL' || r.importStatus === statusFilter);
  const stgTableName = targetEntity?.stagingTableName || ddlInfo?.stagingTableName || 'stg_*';

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={920}
      title={
        <Space>
          <CloudUploadOutlined className="text-blue-600" />
          <span>数据导入向导</span>
        </Space>
      }
      footer={null}
      destroyOnClose
    >
      <Steps
        size="small"
        current={step}
        className="mb-4"
        items={[
          { title: '1. 目标模型与版本' },
          { title: '2. 导入方式与数据准备' },
          { title: '3. 暂存预校验与在线修正' },
          { title: '4. 确认合并入主表' },
        ]}
      />

      {step === 0 && (
        <div className="space-y-3">
          <Card size="small" className="bg-slate-50/70">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <div className="text-xs text-gray-500 mb-1">主数据模型</div>
                <Select
                  size="small"
                  className="w-full"
                  value={targetModel?.modelKey}
                  onChange={(v) => {
                    setSelectedModelKey(v);
                    const m = models[v];
                    setSelectedEntityKey(m?.entities?.[0]?.entityKey || '');
                    const fv = versions.find((ver) => ver.modelKey === v && ver.status === 'Open') || versions.find((ver) => ver.modelKey === v);
                    if (fv) setSelectedVersionId(fv.id);
                    setStagedBatch(null);
                    setStagingRows([]);
                  }}
                  options={modelList.map((m) => ({ label: m.cnName, value: m.modelKey }))}
                />
              </div>
              <div>
                <div className="text-xs text-gray-500 mb-1">目标实体</div>
                <Select
                  size="small"
                  className="w-full"
                  value={targetEntity?.entityKey}
                  onChange={(v) => {
                    setSelectedEntityKey(v);
                    setStagedBatch(null);
                    setStagingRows([]);
                  }}
                  options={(targetModel?.entities || []).map((e) => ({
                    label: `${e.cnName} (${e.entityKey})`,
                    value: e.entityKey,
                  }))}
                />
              </div>
              <div>
                <div className="text-xs text-gray-500 mb-1">目标版本 (需为 Open)</div>
                <Select
                  size="small"
                  className="w-full"
                  value={targetVersion?.id}
                  onChange={(v) => {
                    setSelectedVersionId(v);
                    setStagedBatch(null);
                    setStagingRows([]);
                  }}
                  options={modelVersions.map((v) => ({
                    label: `${v.name} (${v.status})`,
                    value: v.id,
                  }))}
                />
              </div>
            </div>
            {targetEntity && (
              <Descriptions size="small" column={3} className="mt-3 bg-white p-2 rounded border border-gray-100">
                <Descriptions.Item label="主数据物理表">
                  <Text code>{targetEntity.tableName}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="暂存表 (Staging)">
                  <Text code>{stgTableName}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="属性字段数">{targetEntity.attributes?.length || 0}</Descriptions.Item>
              </Descriptions>
            )}
          </Card>
          {targetVersion && targetVersion.status !== 'Open' && (
            <Alert
              type="warning"
              showIcon
              message={`所选版本 ${targetVersion.name} 当前为 ${targetVersion.status} 状态，合并入库时需切换至 Open 版本。`}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" onClick={() => setStep(1)}>
              下一步：选择导入方式
            </Button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Radio.Group
              value={importMethod}
              onChange={(e) => setImportMethod(e.target.value as ImportMethod)}
              optionType="button"
              buttonStyle="solid"
            >
              <Radio.Button value="EXCEL" disabled={Boolean(resumeBatch)}>
                <FileExcelOutlined /> Excel 文件上传
              </Radio.Button>
              <Radio.Button value="API" disabled={Boolean(resumeBatch)}>
                <ApiOutlined /> API（JSON，暂缓）
              </Radio.Button>
              <Radio.Button value="STAGING">
                <DatabaseOutlined /> ETL 暂存表 ({stgTableName})
              </Radio.Button>
            </Radio.Group>
            <Text type="secondary" className="text-xs">
              目标：{targetModel?.modelKey} / {targetEntity?.entityKey}（{targetVersion?.name || '-'}）
            </Text>
          </div>

          {importMethod === 'EXCEL' && (
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs text-gray-500">
                  支持标准 .xlsx / .xls / .csv 文件，可包含 <Text code>ImportType</Text>（0/1/2/3）列实现混合增改删。
                </span>
                <Space size={8}>
                  <Button size="small" icon={<DownloadOutlined />} onClick={handleDownloadTemplate}>
                    下载实体导入模板 (.xlsx)
                  </Button>
                  <Button
                    size="small"
                    onClick={() => {
                      if (!targetEntity) return;
                      setPreviewRows([
                        {
                          ImportType: 0,
                          Code: `${targetEntity.entityKey.toUpperCase().slice(0, 3)}-DEMO-01`,
                          Name: `${targetEntity.cnName.split(' (')[0]} 批量新增示例 01`,
                        },
                        {
                          ImportType: 1,
                          Code: '',
                          Name: '缺少编码的异常行示例',
                        },
                      ]);
                      message.info('已填充 2 条演示数据（含 1 条缺编码错误行用于测试在线修正）');
                    }}
                  >
                    载入演示样本
                  </Button>
                </Space>
              </div>
              <Upload.Dragger
                accept=".xlsx,.xls,.csv"
                maxCount={1}
                beforeUpload={handleBeforeUpload}
                onRemove={() => {
                  setUploadFileObj(null);
                  setPreviewRows([]);
                }}
              >
                <p className="ant-upload-drag-icon">
                  <InboxOutlined />
                </p>
                <p className="ant-upload-text text-sm">点击或拖拽 Excel / CSV 文件至此区域解析</p>
                <p className="ant-upload-hint text-xs">
                  {uploadFileObj ? `已选择：${uploadFileObj.name}（${previewRows.length} 行）` : '服务端将执行 L1 固有约束 + L3 业务规则 + 模式 D 自动清洗预检'}
                </p>
              </Upload.Dragger>
              {previewRows.length > 0 && (
                <Alert
                  type="info"
                  showIcon
                  message={`已解析 ${previewRows.length} 行待暂存数据，点击下方按钮提交服务端暂存与预校验`}
                />
              )}
            </div>
          )}

          {importMethod === 'API' && (
            <Card size="small" className="bg-amber-50/50 border-amber-200">
              <Alert
                type="info"
                showIcon
                message="API 导入方式（JSON 数据导入）暂未开放"
                description="该方式规划用于支持导入 JSON 格式的批量数据，并非实时调用外部 API，当前版本暂缓实现。请暂时选择「Excel 文件上传」或「ETL 暂存表」方式完成数据导入。"
              />
            </Card>
          )}

          {importMethod === 'STAGING' && (
            <div className="space-y-3">
              {!isCurrentStagingBatchSaved ? (
                <Card size="small" className="bg-slate-50/70">
                  <Alert
                    type="info"
                    showIcon
                    message={`暂存表 ${stgTableName} 已由系统提前创建完成`}
                    description="无需手动执行建表 DDL。请先点击「保存批次并生成 INSERT SQL」生成本次导入批次号，然后执行 SQL 向该表插入当前批次数据，最后进入第 3 步从暂存表读取并校验。"
                  />
                  <div className="mt-3 flex justify-end">
                    <Button
                      type="primary"
                      icon={<SaveOutlined />}
                      loading={busy}
                      onClick={handleInitStagingBatch}
                    >
                      保存批次并生成 INSERT SQL
                    </Button>
                  </div>
                </Card>
              ) : (
                <div className="space-y-2">
                  <Alert
                    type="success"
                    showIcon
                    message={`批次已预保存：${stagedBatch!.batchNo}（目标暂存表：${stgTableName}）`}
                    description={`请在数据库中执行下方 INSERT SQL 插入本批次数据（batch_id 必须为 '${stagedBatch!.batchNo}'，可按需批量插入多行），完成后点击「从暂存表读取并预校验」进入第 3 步。`}
                  />
                  <div className="flex justify-between items-center">
                    <Text strong className="text-xs">
                      当前批次 INSERT SQL 模板（batch_id = {stagedBatch!.batchNo}）
                    </Text>
                    <Button
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => {
                        navigator.clipboard?.writeText(ddlInfo?.insertSql || '');
                        message.success('已复制 INSERT SQL');
                      }}
                    >
                      复制 INSERT SQL
                    </Button>
                  </div>
                  <pre className="bg-slate-900 text-slate-100 p-3 rounded text-xs overflow-x-auto max-h-56 m-0">
                    {ddlInfo?.insertSql || '正在生成 INSERT SQL...'}
                  </pre>
                  <Collapse
                    size="small"
                    items={[
                      {
                        key: 'ddl',
                        label: `查看暂存表结构 DDL 参考（${stgTableName}，系统已自动建表）`,
                        children: (
                          <pre className="bg-slate-900 text-slate-100 p-3 rounded text-xs overflow-x-auto max-h-48 m-0">
                            {ddlInfo?.ddlSql || '正在加载表结构...'}
                          </pre>
                        ),
                      },
                    ]}
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex justify-between">
            <Button disabled={Boolean(resumeBatch)} onClick={() => setStep(0)}>上一步</Button>
            <Space size={8}>
              {importMethod === 'EXCEL' && (
                <Button type="primary" loading={busy} onClick={handleExcelStage}>
                  提交并执行 L1+L3 预校验
                </Button>
              )}
              {importMethod === 'API' && (
                <Button type="primary" disabled>
                  暂未实现
                </Button>
              )}
              {importMethod === 'STAGING' && isCurrentStagingBatchSaved && (
                <>
                  <Button onClick={onClose}>保存并稍后继续</Button>
                  <Button type="primary" loading={busy} onClick={handleLoadFromStaging}>
                    从暂存表读取并预校验
                  </Button>
                </>
              )}
            </Space>
          </div>
        </div>
      )}

      {step === 2 && stagedBatch && (
        <div className="space-y-3">
          <div className="grid grid-cols-5 gap-2">
            <Card size="small"><Statistic title="总行数" value={stagedBatch.totalCount} valueStyle={{ fontSize: 18 }} /></Card>
            <Card size="small"><Statistic title="校验通过" value={stagedBatch.successCount} valueStyle={{ fontSize: 18, color: '#059669' }} /></Card>
            <Card size="small"><Statistic title="存在告警" value={stagedBatch.warningCount || 0} valueStyle={{ fontSize: 18, color: '#d97706' }} /></Card>
            <Card size="small"><Statistic title="校验失败" value={stagedBatch.errorCount} valueStyle={{ fontSize: 18, color: '#dc2626' }} /></Card>
            <Card size="small"><Statistic title="预计增/改/删" value={`${stagedBatch.createCount || 0}/${stagedBatch.updateCount || 0}/${stagedBatch.deleteCount || 0}`} valueStyle={{ fontSize: 16 }} /></Card>
          </div>

          <div className="flex justify-between items-center">
            <Space size={8}>
              <Select
                size="small"
                style={{ width: 150 }}
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { label: `全部状态 (${stagingRows.length})`, value: 'ALL' },
                  { label: '仅看失败 (ERROR)', value: 'ERROR' },
                  { label: '仅看告警 (WARN)', value: 'WARN' },
                  { label: '仅看通过 (VALID)', value: 'VALID' },
                  { label: '已跳过 (SKIPPED)', value: 'SKIPPED' },
                ]}
              />
              <Button size="small" icon={<ReloadOutlined />} loading={busy} onClick={handleRevalidateBatch}>
                重新校验全批次
              </Button>
              {stagedBatch.importMethod === 'STAGING' && (stagedBatch.mergedCount || 0) === 0 && (
                <Button size="small" loading={busy} onClick={handleLoadFromStaging}>
                  重新读取暂存表
                </Button>
              )}
            </Space>
            <Text type="secondary" className="text-xs font-mono">
              批次号: {stagedBatch.batchNo}
            </Text>
          </div>

          <Table<StagingRow>
            size="small"
            rowKey="id"
            pagination={{ pageSize: 6, size: 'small' }}
            dataSource={filteredRows}
            columns={[
              { title: '#', dataIndex: 'rowNo', width: 48 },
              {
                title: '操作类型',
                dataIndex: 'importType',
                width: 96,
                render: (t: ImportType, r) => {
                  const meta = IMPORT_TYPE_OPTIONS.find((o) => o.value === t) || IMPORT_TYPE_OPTIONS[0];
                  return (
                    <Space direction="vertical" size={0}>
                      <Tag color={meta.color} className="m-0 text-[10px]">{meta.short}</Tag>
                      {r.resolvedAction && (
                        <span className="text-[10px] text-gray-400">→ {r.resolvedAction}</span>
                      )}
                    </Space>
                  );
                },
              },
              {
                title: '编码 / 名称',
                key: 'member',
                width: 190,
                render: (_, r) => (
                  <div>
                    <div className="font-mono text-xs font-semibold">{r.memberCode || <Text type="danger">(空)</Text>}</div>
                    <div className="text-[11px] text-gray-500 truncate max-w-[175px]">{r.memberName}</div>
                  </div>
                ),
              },
              {
                title: '校验状态',
                dataIndex: 'importStatus',
                width: 92,
                render: (s: string) => {
                  const m = STAGING_STATUS_COLOR[s] || { label: s, color: 'default' };
                  return <Tag color={m.color} className="m-0">{m.label}</Tag>;
                },
              },
              {
                title: '错误 / 告警 / 模式D清洗',
                key: 'msgs',
                render: (_, r) => (
                  <div className="text-[11px] space-y-0.5">
                    {(r.errorMessages || []).map((e, i) => (
                      <div key={`e-${i}`} className="text-rose-600">• [阻断] {e}</div>
                    ))}
                    {(r.warningMessages || []).map((w, i) => (
                      <div key={`w-${i}`} className="text-amber-600">• [告警] {w}</div>
                    ))}
                    {(r.autoFillChanges || []).length > 0 && (
                      <div className="text-blue-600">• 模式 D 自动清洗 {r.autoFillChanges!.length} 项</div>
                    )}
                    {(!r.errorMessages || r.errorMessages.length === 0) &&
                      (!r.warningMessages || r.warningMessages.length === 0) && (
                        <span className="text-emerald-600">通过全部 L1+L3 预校验</span>
                      )}
                  </div>
                ),
              },
              {
                title: '修正',
                key: 'op',
                width: 72,
                align: 'right',
                render: (_, r) => (
                  <Button
                    size="small"
                    type="link"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditingRow(r);
                      editForm.setFieldsValue({
                        importType: r.importType,
                        manualSkipped: !!r.manualSkipped,
                        ...(r.rawPayload || {}),
                        Code: r.memberCode,
                        Name: r.memberName,
                      });
                    }}
                  >
                    编辑
                  </Button>
                ),
              },
            ]}
          />

          <div className="flex justify-between">
            <Button
              onClick={() => {
                onCompleted(stagedBatch, false);
                onClose();
              }}
            >
              暂存保留，稍后在批次台账处理
            </Button>
            <Button type="primary" onClick={() => setStep(3)}>
              下一步：确认合并策略
            </Button>
          </div>
        </div>
      )}

      {step === 3 && stagedBatch && (
        <div className="space-y-3">
          <Alert
            type={stagedBatch.errorCount > 0 ? 'warning' : 'success'}
            showIcon
            icon={<CheckCircleOutlined />}
            message={`批次 ${stagedBatch.batchNo} 准备合入主表`}
            description={`将跳过 ${stagedBatch.errorCount} 条错误行与 ${stagedBatch.skippedCount || 0} 条手动跳过行，合入通过校验的有效记录并写入 _tr 事务日志。`}
          />
          <Checkbox checked={includeWarnings} onChange={(e) => setIncludeWarnings(e.target.checked)}>
            允许包含业务告警（WARN）行一并合入主表（默认开启，仅拦截 ERROR 阻断行）
          </Checkbox>
          <div className="flex justify-between">
            <Button onClick={() => setStep(2)}>返回检查暂存行</Button>
            <Button type="primary" loading={busy} onClick={handleMergeNow}>
              立即执行合并入主表 (Merge)
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={!!editingRow}
        title={`在线修正暂存行 #${editingRow?.rowNo}`}
        onCancel={() => setEditingRow(null)}
        onOk={handleSaveRowEdit}
        confirmLoading={busy}
      >
        <Form form={editForm} layout="vertical" size="small">
          <div className="grid grid-cols-2 gap-2">
            <Form.Item name="importType" label="ImportType (操作类型)">
              <Select options={IMPORT_TYPE_OPTIONS.map((o) => ({ label: o.label, value: o.value }))} />
            </Form.Item>
            <Form.Item name="manualSkipped" label="跳过该行" valuePropName="checked">
              <Checkbox>标记为手动跳过 (SKIPPED)</Checkbox>
            </Form.Item>
          </div>
          <Form.Item name="Code" label="编码 (Code)">
            <Input />
          </Form.Item>
          <Form.Item name="Name" label="名称 (Name)">
            <Input />
          </Form.Item>
          {(targetEntity?.attributes || [])
            .filter((a) => a.name !== 'Code' && a.name !== 'Name')
            .slice(0, 8)
            .map((a) => (
              <Form.Item key={a.name} name={a.name} label={`${a.label || a.name} (${a.name})`}>
                <Input />
              </Form.Item>
            ))}
        </Form>
      </Modal>
    </Modal>
  );
};
