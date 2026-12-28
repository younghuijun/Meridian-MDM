import { VERSION_STATUS_LABELS } from '../../types';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Drawer,
  Empty,
  Input,
  Progress,
  Segmented,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  HistoryOutlined,
  PlayCircleOutlined,
  RightOutlined,
  SearchOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import type {
  ModelKey,
  ModelMeta,
  ValidationEntitySummary,
  ValidationHitMember,
  ValidationLaunchRequest,
  ValidationRuleSummary,
  ValidationRunReport,
} from '../../types';
import { DIMENSION_META, sortEntitiesByDependency } from '../../utils/ruleEngine';

const { Text } = Typography;

interface ValidationRunnerDrawerProps {
  open: boolean;
  onClose: () => void;
  launchRequest: ValidationLaunchRequest | null;
  modelMeta: ModelMeta;
  reports: ValidationRunReport[];
  onExecute: (options: { includeL1: boolean; applyAutoFill: boolean }) => ValidationRunReport;
  onJumpToExplorer: (target: {
    modelKey: ModelKey;
    versionId: string;
    entityKey: string;
    validationFilter?: string;
    memberCode?: string;
  }) => void;
}

const SCOPE_LABEL_MAP = {
  MODEL: '全模型',
  ENTITY: '当前实体',
  MEMBERS: '已选成员',
};

const TRIGGER_LABEL_MAP = {
  EXPLORER_ENTITY: '主数据浏览器 · 全量校验',
  EXPLORER_BATCH: '主数据浏览器 · 批量重验',
  RULE_STUDIO: '规则工作室 · 存量扫描',
  VERSION_MODEL: '版本管理 · 全模型校验',
};

export const ValidationRunnerDrawer: React.FC<ValidationRunnerDrawerProps> = ({
  open,
  onClose,
  launchRequest,
  modelMeta,
  reports,
  onExecute,
  onJumpToExplorer,
}) => {
  const [includeL1, setIncludeL1] = useState(true);
  const [applyAutoFill, setApplyAutoFill] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [activeReport, setActiveReport] = useState<ValidationRunReport | null>(null);
  const [activeTab, setActiveTab] = useState<string>('members');

  // 违规成员明细筛选
  const [memberStatusFilter, setMemberStatusFilter] = useState<'ALL' | 'FAILED' | 'WARNED'>('ALL');
  const [memberRuleFilter, setMemberRuleFilter] = useState<string>('ALL');
  const [memberKeyword, setMemberKeyword] = useState<string>('');

  const orderedEntities = useMemo(
    () => sortEntitiesByDependency(modelMeta?.entities || []),
    [modelMeta]
  );

  const targetEntity = useMemo(() => {
    if (!launchRequest?.entityKey) return undefined;
    return modelMeta.entities.find((e) => e.key === launchRequest.entityKey);
  }, [launchRequest, modelMeta]);

  useEffect(() => {
    if (!open || !launchRequest) return;
    setIsRunning(false);
    setProgressPct(0);
    setProgressText('');
    setMemberStatusFilter('ALL');
    setMemberRuleFilter('ALL');
    setMemberKeyword('');
    setIncludeL1(true);
    setApplyAutoFill(launchRequest.version.status === 'Open');

    if (launchRequest.initialReportId) {
      const found = reports.find((r) => r.id === launchRequest.initialReportId) || null;
      setActiveReport(found);
      setActiveTab(found?.scope === 'MODEL' ? 'entities' : 'members');
    } else {
      setActiveReport(null);
      setActiveTab(launchRequest.scope === 'MODEL' ? 'entities' : 'members');
    }
  }, [open, launchRequest]);

  const handleRunValidation = () => {
    if (!launchRequest || isRunning) return;
    setIsRunning(true);
    setProgressPct(18);

    const chainPreview =
      launchRequest.scope === 'MODEL'
        ? orderedEntities.map((e) => e.name).join(' → ')
        : targetEntity?.name || launchRequest.entityKey || '';

    setProgressText(`正在准备快照并检查清洗建议（${chainPreview}）`);

    setTimeout(() => {
      setProgressPct(65);
      setProgressText(`正在校验${includeL1 ? '内置约束和' : ''}已发布的业务规则`);
    }, 180);

    setTimeout(() => {
      const report = onExecute({
        includeL1,
        applyAutoFill: launchRequest.version.status === 'Open' ? applyAutoFill : false,
      });
      setProgressPct(100);
      setProgressText('校验完成，已生成多维质量报告');
      setActiveReport(report);
      setActiveTab(report.scope === 'MODEL' ? 'entities' : 'members');
      setMemberStatusFilter('ALL');
      setMemberRuleFilter('ALL');
      setMemberKeyword('');
      setIsRunning(false);
    }, 420);
  };

  const filteredHitMembers = useMemo(() => {
    if (!activeReport) return [];
    return activeReport.hitMembers.filter((m) => {
      if (memberStatusFilter === 'FAILED' && m.validationStatus !== '校验失败') return false;
      if (memberStatusFilter === 'WARNED' && m.validationStatus !== '存在业务规则告警') return false;
      if (memberRuleFilter !== 'ALL') {
        const hitRule = (m.issues || []).some((iss: any) => iss.ruleId === memberRuleFilter);
        if (!hitRule) return false;
      }
      if (memberKeyword.trim()) {
        const kw = memberKeyword.trim().toLowerCase();
        const text = `${m.code} ${m.name} ${m.entityName}`.toLowerCase();
        if (!text.includes(kw)) return false;
      }
      return true;
    });
  }, [activeReport, memberStatusFilter, memberRuleFilter, memberKeyword]);

  const modelHistoryReports = useMemo(() => {
    if (!launchRequest) return reports;
    return reports.filter((r) => r.modelKey === launchRequest.modelKey);
  }, [reports, launchRequest]);

  const entityColumns: ColumnsType<ValidationEntitySummary> = [
    {
      title: '拓扑序',
      dataIndex: 'orderIndex',
      width: 68,
      align: 'center',
      render: (idx: number) => <Tag className="font-mono m-0">#{idx}</Tag>,
    },
    {
      title: '实体',
      key: 'entity',
      render: (_, r) => (
        <div>
          <span className="font-medium text-xs text-gray-900">{r.entityName}</span>
          <span className="text-xs text-gray-400 font-mono ml-1.5">{r.entityKey}</span>
        </div>
      ),
    },
    {
      title: '扫描成员',
      dataIndex: 'totalMembers',
      width: 82,
      align: 'right',
      render: (v: number) => <span className="font-mono font-medium">{v}</span>,
    },
    {
      title: '生效规则',
      dataIndex: 'activeRuleCount',
      width: 78,
      align: 'right',
      render: (v: number) => <span className="font-mono text-gray-500">{v}</span>,
    },
    {
      title: '通过 / 告警 / 失败',
      key: 'counts',
      width: 175,
      render: (_, r) => (
        <Space size={4}>
          <Tag color="success" className="m-0 font-mono">
            {r.succeededCount}
          </Tag>
          <Tag color={r.warnedCount > 0 ? 'warning' : 'default'} className="m-0 font-mono">
            {r.warnedCount}
          </Tag>
          <Tag color={r.failedCount > 0 ? 'error' : 'default'} className="m-0 font-mono">
            {r.failedCount}
          </Tag>
        </Space>
      ),
    },
    {
      title: '自动清洗',
      key: 'clean',
      width: 86,
      align: 'right',
      render: (_, r) =>
        r.autoCleanedCount > 0 ? (
          <Tag color="blue" className="m-0">
            已洗 {r.autoCleanedCount}
          </Tag>
        ) : r.autoFillSuggestionCount > 0 ? (
          <Tag color="gold" className="m-0">
            建议 {r.autoFillSuggestionCount}
          </Tag>
        ) : (
          <span className="text-xs text-gray-400">—</span>
        ),
    },
    {
      title: '操作',
      key: 'ops',
      width: 120,
      align: 'right',
      render: (_, r) => (
        <Space size={4}>
          <Button
            size="small"
            type="link"
            className="px-1 text-xs"
            onClick={() => {
              if (!activeReport) return;
              onJumpToExplorer({
                modelKey: activeReport.modelKey,
                versionId: activeReport.versionId,
                entityKey: r.entityKey,
                validationFilter: r.failedCount > 0 ? '校验失败' : r.warnedCount > 0 ? '存在业务规则告警' : 'ALL',
              });
              onClose();
            }}
          >
            {r.failedCount > 0 ? '去修复失败' : '浏览器查看'} <RightOutlined className="text-xs" />
          </Button>
        </Space>
      ),
    },
  ];

  const ruleColumns: ColumnsType<ValidationRuleSummary> = [
    {
      title: '层级',
      dataIndex: 'layer',
      width: 68,
      render: (l: 'L1' | 'L3') => (
        <Tag color={l === 'L1' ? 'geekblue' : 'purple'} className="m-0 font-mono text-xs">
          {l}
        </Tag>
      ),
    },
    {
      title: '规则 / 约束名称',
      key: 'ruleName',
      render: (_, r) => (
        <div>
          <div className="text-xs font-medium text-gray-900">{r.ruleName}</div>
          <div className="text-xs text-gray-400 font-mono">
            {r.ruleId} · {r.entityName}
          </div>
        </div>
      ),
    },
    {
      title: '质量维度',
      dataIndex: 'dimension',
      width: 92,
      render: (dim: ValidationRuleSummary['dimension']) => {
        const meta = DIMENSION_META[dim];
        return meta ? (
          <Tag color={meta.color} className="m-0 text-xs">
            {meta.shortLabel}
          </Tag>
        ) : (
          <Tag className="m-0">{dim}</Tag>
        );
      },
    },
    {
      title: '级别',
      dataIndex: 'severity',
      width: 74,
      render: (s: 'BLOCK' | 'WARN') => (
        <Tag color={s === 'BLOCK' ? 'red' : 'orange'} className="m-0 text-xs">
          {s === 'BLOCK' ? '阻断' : '告警'}
        </Tag>
      ),
    },
    {
      title: '影响成员',
      dataIndex: 'affectedMemberCount',
      width: 82,
      align: 'right',
      render: (v: number) => <span className="font-mono font-semibold text-rose-600">{v}</span>,
    },
    {
      title: '下钻',
      key: 'drill',
      width: 84,
      align: 'right',
      render: (_, r) => (
        <Button
          size="small"
          type="link"
          className="px-1 text-xs"
          onClick={() => {
            setMemberRuleFilter(r.ruleId);
            setMemberStatusFilter('ALL');
            setActiveTab('members');
          }}
        >
          看明细
        </Button>
      ),
    },
  ];

  const memberColumns: ColumnsType<ValidationHitMember> = [
    {
      title: '成员编码 / 名称',
      key: 'member',
      width: 210,
      render: (_, r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-gray-900">{r.code}</div>
          <div className="text-xs text-gray-500 truncate max-w-[195px]">
            {r.name}
            {activeReport?.scope === 'MODEL' && (
              <Tag className="ml-1.5 m-0 text-xs px-1 leading-4">{r.entityName}</Tag>
            )}
          </div>
        </div>
      ),
    },
    {
      title: '校验状态',
      dataIndex: 'validationStatus',
      width: 118,
      render: (s: ValidationHitMember['validationStatus'], r) => (
        <div>
          <Tag
            color={s === '校验失败' ? 'error' : 'warning'}
            icon={s === '校验失败' ? <ExclamationCircleOutlined /> : <WarningOutlined />}
            className="m-0 text-xs"
          >
            {s === '校验失败' ? '校验失败' : '业务告警'}
          </Tag>
          <div className="text-xs text-gray-400 mt-0.5">
            阻断 {r.blockCount} · 告警 {r.warnCount}
          </div>
        </div>
      ),
    },
    {
      title: '未通过规则与原因明细',
      key: 'issues',
      render: (_, r) => (
        <div className="flex flex-col gap-1">
          {(r.issues || []).slice(0, 3).map((iss: any, idx: number) => (
            <div key={idx} className="text-xs leading-snug text-gray-700">
              <Tag
                color={iss.severity === 'BLOCK' ? 'red' : 'orange'}
                className="m-0 mr-1 text-xs px-1 leading-4"
              >
                {iss.ruleId?.startsWith('L1-') ? 'L1' : iss.severity}
              </Tag>
              <span className="font-medium text-gray-800">{iss.field}: </span>
              <span>{iss.message}</span>
            </div>
          ))}
          {(r.issues || []).length > 3 && (
            <span className="text-xs text-gray-400">...另有 {r.issues.length - 3} 项问题</span>
          )}
        </div>
      ),
    },
    {
      title: '修复',
      key: 'fix',
      width: 82,
      align: 'right',
      render: (_, r) => (
        <Button
          size="small"
          type="link"
          className="px-1 text-xs"
          onClick={() => {
            if (!activeReport) return;
            onJumpToExplorer({
              modelKey: activeReport.modelKey,
              versionId: activeReport.versionId,
              entityKey: r.entityKey,
              validationFilter: r.validationStatus,
              memberCode: r.code,
            });
            onClose();
          }}
        >
          前往修复
        </Button>
      ),
    },
  ];

  const version = launchRequest?.version;
  const isOpenVersion = version?.status === 'Open';
  const isCommittedVersion = version?.status === 'Committed';

  const showViolations = (status: 'FAILED' | 'WARNED') => {
    setMemberRuleFilter('ALL');
    setMemberKeyword('');
    setMemberStatusFilter(status);
    setActiveTab('members');
  };
  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={860}
      destroyOnClose={false}
      title={launchRequest ? `数据校验 · ${SCOPE_LABEL_MAP[launchRequest.scope]}` : '数据校验'}
      extra={
        activeReport && (
          <Space size={8}>
            {activeReport.failedCount > 0 && (
              <Button
                size="small"
                danger
                onClick={() => {
                  const jumpEnt =
                    activeReport.targetEntityKey ||
                    activeReport.entitySummaries.find((e) => e.failedCount > 0)?.entityKey ||
                    modelMeta.entities[0]?.key;
                  if (jumpEnt) {
                    onJumpToExplorer({
                      modelKey: activeReport.modelKey,
                      versionId: activeReport.versionId,
                      entityKey: jumpEnt,
                      validationFilter: '校验失败',
                    });
                    onClose();
                  }
                }}
              >
                在浏览器查看失败成员 ({activeReport.failedCount})
              </Button>
            )}
          </Space>
        )
      }
    >
      {!launchRequest ? (
        <Empty description="未指定校验上下文" />
      ) : (
        <div className="flex flex-col gap-3">
          <section>
            <div className="flex flex-wrap justify-between gap-2 mb-3">
              <Space size={12} wrap>
                <strong>{modelMeta.cnName}</strong>
                {version && <span>{version.name}（{VERSION_STATUS_LABELS[version.status]}）</span>}
                {launchRequest.scope !== 'MODEL' && targetEntity?.cnName.split(' (')[0]}
                {launchRequest.scope === 'MEMBERS' && `已选 ${launchRequest.memberMuids?.length || 0} 条`}
              </Space>
              <span className="text-xs text-gray-500">入口：{TRIGGER_LABEL_MAP[launchRequest.triggerSource]}</span>
            </div>
            {launchRequest.scope === 'MODEL' && (
              <details className="mb-3 text-xs text-gray-600">
                <summary className="cursor-pointer">实体校验顺序 ({orderedEntities.length})</summary>
                {orderedEntities.map((ent) => ent.cnName.split(' (')[0]).join(' → ')}
              </details>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Space size={16} wrap>
                <Checkbox
                  checked={includeL1}
                  disabled={isRunning}
                  onChange={(e) => setIncludeL1(e.target.checked)}
                >
                  <span className="text-xs">
                    校验内置约束（必填、唯一、引用存在）
                  </span>
                </Checkbox>
                <Tooltip
                  title={
                    !isOpenVersion
                      ? '只读版本仅显示建议，不改写成员字段。'
                      : '先补齐并清洗字段，记录事务历史，再校验更新后的数据。'
                  }
                >
                  <Checkbox
                    checked={isOpenVersion ? applyAutoFill : false}
                    disabled={isRunning || !isOpenVersion}
                    onChange={(e) => setApplyAutoFill(e.target.checked)}
                  >
                    <span className="text-xs">
                      回写自动清洗结果
                      {!isOpenVersion && <Text type="secondary">（版本只读）</Text>}
                    </span>
                  </Checkbox>
                </Tooltip>
              </Space>

              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                loading={isRunning}
                onClick={handleRunValidation}
              >
                {isCommittedVersion ? '只读试跑' : activeReport ? '重新校验' : '开始校验'}
              </Button>
            </div>

            {isRunning && (
              <div className="mt-3 pt-2 border-t border-slate-200/80">
                <Progress percent={progressPct} size="small" status="active" />
                <div className="text-xs text-blue-600 mt-0.5">{progressText}</div>
              </div>
            )}
          </section>

          {isCommittedVersion && (
            <Alert
              type="warning"
              showIcon
              message="版本已封版。试跑仅生成报告，不修改成员字段和历史校验状态。"
            />
          )}

          {/* 2. 结果报告展示区 */}
          {activeReport ? (
            <>
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-sm">
                <strong>扫描 {activeReport.totalMembers} 条</strong>
                <span>通过 {activeReport.succeededCount}（通过率 {activeReport.totalMembers
                  ? `${Math.round(activeReport.succeededCount / activeReport.totalMembers * 100)}%` : '—'}）</span>
                <Button type="link" size="small" disabled={!activeReport.warnedCount} onClick={() => showViolations('WARNED')}>
                  告警 {activeReport.warnedCount}
                </Button>
                <Button type="link" size="small" danger disabled={!activeReport.failedCount} onClick={() => showViolations('FAILED')}>
                  失败 {activeReport.failedCount}
                </Button>
                <span className="text-xs text-gray-500">{activeReport.versionName} · {activeReport.targetEntityName || SCOPE_LABEL_MAP[activeReport.scope]}{activeReport.readOnlyDryRun && ' · 只读试跑'} · {activeReport.durationMs} ms</span>
              </div>

              {(activeReport.autoCleanedCount > 0 || activeReport.autoFillSuggestionCount > 0) && (
                <div className="text-xs text-gray-600">
                  {activeReport.autoCleanedCount > 0
                    ? `已回写 ${activeReport.autoCleanedCount} 条清洗结果，变更已记入事务历史。`
                    : `有 ${activeReport.autoFillSuggestionCount} 条清洗建议，未修改成员字段。`}
                </div>
              )}


              <Tabs
                size="small"
                activeKey={activeTab}
                onChange={setActiveTab}
                items={[
                  {
                    key: 'entities',
                    label: `按实体汇总 (${activeReport.entitySummaries.length})`,
                    children: (
                      <Table<ValidationEntitySummary>
                        size="small"
                        rowKey="entityKey"
                        pagination={false}
                        columns={entityColumns}
                        dataSource={activeReport.entitySummaries}
                      />
                    ),
                  },
                  {
                    key: 'rules',
                    label: `按规则汇总 (${activeReport.ruleSummaries.length})`,
                    children:
                      activeReport.ruleSummaries.length === 0 ? (
                        <Empty
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                          description="未命中任何违规规则"
                        />
                      ) : (
                        <Table<ValidationRuleSummary>
                          size="small"
                          rowKey={(r) => `${r.entityKey}-${r.ruleId}`}
                          pagination={{ pageSize: 8, size: 'small' }}
                          columns={ruleColumns}
                          dataSource={activeReport.ruleSummaries}
                        />
                      ),
                  },
                  {
                    key: 'members',
                    label: (
                      <Space size={4}>
                        <span>违规成员明细</span>
                        <Badge
                          count={activeReport.hitMembers.length}
                          overflowCount={999}
                          color={activeReport.failedCount > 0 ? '#ef4444' : '#f59e0b'}
                        />
                      </Space>
                    ),
                    children: (
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Space size={8} wrap>
                            <Segmented
                              size="small"
                              value={memberStatusFilter}
                              onChange={(v) => setMemberStatusFilter(v as any)}
                              options={[
                                { label: `全部 (${activeReport.hitMembers.length})`, value: 'ALL' },
                                { label: `仅失败 (${activeReport.failedCount})`, value: 'FAILED' },
                                { label: `仅告警 (${activeReport.warnedCount})`, value: 'WARNED' },
                              ]}
                            />
                            <Select
                              size="small"
                              style={{ width: 220 }}
                              value={memberRuleFilter}
                              onChange={setMemberRuleFilter}
                              options={[
                                { label: '全部命中规则', value: 'ALL' },
                                ...activeReport.ruleSummaries.map((rs) => ({
                                  label: `[${rs.layer}] ${rs.ruleName} (${rs.affectedMemberCount})`,
                                  value: rs.ruleId,
                                })),
                              ]}
                            />
                          </Space>
                          <Input
                            size="small"
                            allowClear
                            prefix={<SearchOutlined className="text-gray-400" />}
                            placeholder="检索编码 / 名称..."
                            style={{ width: 180 }}
                            value={memberKeyword}
                            onChange={(e) => setMemberKeyword(e.target.value)}
                          />
                        </div>
                        <Table<ValidationHitMember>
                          size="small"
                          rowKey={(r) => `${r.entityKey}-${r.muid}`}
                          pagination={{ pageSize: 8, size: 'small', showTotal: (t) => `共 ${t} 条违规成员` }}
                          columns={memberColumns}
                          dataSource={filteredHitMembers}
                          locale={{ emptyText: '当前筛选条件下无违规成员' }}
                        />
                      </div>
                    ),
                  },
                  {
                    key: 'history',
                    label: (
                      <Space size={4}>
                        <HistoryOutlined />
                        <span>校验历史 ({modelHistoryReports.length})</span>
                      </Space>
                    ),
                    children:
                      modelHistoryReports.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史校验记录" />
                      ) : (
                        <Table<ValidationRunReport>
                          size="small"
                          rowKey="id"
                          pagination={{ pageSize: 6, size: 'small' }}
                          dataSource={modelHistoryReports}
                          columns={[
                            {
                              title: '执行时间',
                              dataIndex: 'executedAt',
                              width: 135,
                              render: (v: string, r) => (
                                <Space size={4}>
                                  <ClockCircleOutlined className="text-gray-400" />
                                  <span className="font-mono text-xs">{v}</span>
                                  {r.id === activeReport.id && (
                                    <Tag color="blue" className="m-0 text-xs">
                                      当前
                                    </Tag>
                                  )}
                                </Space>
                              ),
                            },
                            {
                              title: '版本 / 范围',
                              key: 'scope',
                              render: (_, r) => (
                                <div className="text-xs">
                                  <span className="font-mono font-medium">{r.versionName}</span>
                                  <Tag className="ml-1.5 m-0 text-xs">
                                    {SCOPE_LABEL_MAP[r.scope]}
                                    {r.targetEntityName ? ` · ${r.targetEntityName}` : ''}
                                  </Tag>
                                </div>
                              ),
                            },
                            {
                              title: '结果 (通过/告警/失败)',
                              key: 'res',
                              width: 155,
                              render: (_, r) => (
                                <Space size={4}>
                                  <Tag color="success" className="m-0 font-mono">
                                    {r.succeededCount}
                                  </Tag>
                                  <Tag color={r.warnedCount > 0 ? 'warning' : 'default'} className="m-0 font-mono">
                                    {r.warnedCount}
                                  </Tag>
                                  <Tag color={r.failedCount > 0 ? 'error' : 'default'} className="m-0 font-mono">
                                    {r.failedCount}
                                  </Tag>
                                </Space>
                              ),
                            },
                            {
                              title: '操作',
                              key: 'view',
                              width: 68,
                              align: 'right',
                              render: (_, r) => (
                                <Button
                                  size="small"
                                  type="link"
                                  className="px-0 text-xs"
                                  onClick={() => {
                                    setActiveReport(r);
                                    setActiveTab(r.scope === 'MODEL' ? 'entities' : 'members');
                                  }}
                                >
                                  查看
                                </Button>
                              ),
                            },
                          ]}
                        />
                      ),
                  },
                ]}
              />
            </>
          ) : (
            <div className="text-sm text-gray-500">尚未运行校验。
                {modelHistoryReports.length > 0 && (
                  <div className="pt-2">
                    <Button
                      size="small"
                      type="link"
                      icon={<HistoryOutlined />}
                      onClick={() => {
                        setActiveReport(modelHistoryReports[0]);
                        setActiveTab('history');
                      }}
                    >
                      查看最近一次校验报告 ({modelHistoryReports[0].executedAt})
                    </Button>
                  </div>
                )}
              </div>
          )}
        </div>
      )}
    </Drawer>
  );
};
