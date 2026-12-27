import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Drawer,
  Empty,
  Input,
  message,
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
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  HistoryOutlined,
  LockOutlined,
  PlayCircleOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import type {
  EntityMeta,
  ModelKey,
  ModelMeta,
  ValidationEntitySummary,
  ValidationHitMember,
  ValidationLaunchRequest,
  ValidationRuleSummary,
  ValidationRunReport,
  ValidationScope,
} from '../../types';
import { DIMENSION_META } from '../../utils/ruleEngine';
import { ruleApi } from '../../api/ruleApi';

const { Text } = Typography;

function sortEntitiesByDependency(entities: EntityMeta[]): EntityMeta[] {
  const byKey = new Map<string, EntityMeta>();
  entities.forEach((e) => byKey.set(e.entityKey, e));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  entities.forEach((e) => {
    inDegree.set(e.entityKey, 0);
    adj.set(e.entityKey, []);
  });

  entities.forEach((e) => {
    const deps = new Set<string>();
    (e.attributes || []).forEach((a) => {
      if ((a.dataType === 'DomainRef' || a.kind === 'domain') && a.domainEntity && a.domainEntity !== e.entityKey && byKey.has(a.domainEntity)) {
        deps.add(a.domainEntity);
      }
    });
    deps.forEach((dep) => {
      adj.get(dep)!.push(e.entityKey);
      inDegree.set(e.entityKey, (inDegree.get(e.entityKey) || 0) + 1);
    });
  });

  const queue = entities.filter((e) => (inDegree.get(e.entityKey) || 0) === 0).map((e) => e.entityKey);
  const ordered: EntityMeta[] = [];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const k = queue.shift()!;
    if (visited.has(k)) continue;
    visited.add(k);
    const ent = byKey.get(k);
    if (ent) ordered.push(ent);
    (adj.get(k) || []).forEach((next) => {
      const nextDeg = (inDegree.get(next) || 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg <= 0) queue.push(next);
    });
  }
  entities.forEach((e) => {
    if (!visited.has(e.entityKey)) ordered.push(e);
  });
  return ordered;
}

interface ValidationRunnerDrawerProps {
  open: boolean;
  onClose: () => void;
  launchRequest: ValidationLaunchRequest | null;
  modelMeta?: ModelMeta;
  reports: ValidationRunReport[];
  onReportCompleted: (report: ValidationRunReport) => void;
  onJumpToExplorer: (target: {
    modelKey: ModelKey;
    versionId: string;
    entityKey: string;
    validationFilter?: string;
    memberCode?: string;
  }) => void;
}

const SCOPE_LABEL_MAP: Record<ValidationScope, string> = {
  MODEL: '全模型全部实体',
  ENTITY: '当前实体全量成员',
  MEMBERS: '勾选成员批量重验',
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
  onReportCompleted,
  onJumpToExplorer,
}) => {
  const [includeL1, setIncludeL1] = useState(true);
  const [applyAutoFill, setApplyAutoFill] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [activeReport, setActiveReport] = useState<ValidationRunReport | null>(null);
  const [activeTab, setActiveTab] = useState<string>('members');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyReports, setHistoryReports] = useState<ValidationRunReport[]>(reports);

  const [memberStatusFilter, setMemberStatusFilter] = useState<'ALL' | 'FAILED' | 'WARNED'>('ALL');
  const [memberRuleFilter, setMemberRuleFilter] = useState<string>('ALL');
  const [memberKeyword, setMemberKeyword] = useState<string>('');

  const orderedEntities = useMemo(
    () => sortEntitiesByDependency(modelMeta?.entities || []),
    [modelMeta]
  );

  const targetEntity = useMemo(() => {
    if (!launchRequest?.entityKey || !modelMeta) return undefined;
    return modelMeta.entities.find((e) => e.entityKey === launchRequest.entityKey);
  }, [launchRequest, modelMeta]);

  useEffect(() => {
    setHistoryReports(reports);
  }, [reports]);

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

    let cancelled = false;
    setHistoryLoading(true);
    ruleApi
      .listValidationJobs({ modelKey: launchRequest.modelKey })
      .then((list) => {
        if (cancelled) return;
        setHistoryReports(list);
        if (launchRequest.initialReportId) {
          const found = list.find((r) => r.id === launchRequest.initialReportId) || list[0] || null;
          setActiveReport(found);
          setActiveTab(found?.scopeType === 'MODEL' ? 'entities' : 'members');
        } else {
          setActiveReport(null);
          setActiveTab(launchRequest.scope === 'MODEL' ? 'entities' : 'members');
        }
      })
      .catch(() => {
        if (cancelled) return;
        if (launchRequest.initialReportId) {
          const found = reports.find((r) => r.id === launchRequest.initialReportId) || null;
          setActiveReport(found);
          setActiveTab(found?.scopeType === 'MODEL' ? 'entities' : 'members');
        } else {
          setActiveReport(null);
          setActiveTab(launchRequest.scope === 'MODEL' ? 'entities' : 'members');
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, launchRequest]);

  const handleRunValidation = async () => {
    if (!launchRequest || isRunning) return;
    setIsRunning(true);
    setProgressPct(22);

    const chainPreview =
      launchRequest.scope === 'MODEL'
        ? orderedEntities.map((e) => e.name).join(' → ')
        : targetEntity?.name || launchRequest.entityKey || '';

    setProgressText(`Phase 1：准备快照与模式 D 自动清洗预检 (${chainPreview})...`);

    const timer = window.setTimeout(() => {
      setProgressPct(68);
      setProgressText(
        `Phase 2：服务端执行 ${includeL1 ? 'L1 固有约束 + ' : ''}L3 全量业务规则校验...`
      );
    }, 220);

    try {
      const report = await ruleApi.runValidationJob({
        scope: launchRequest.scope,
        modelKey: launchRequest.modelKey,
        versionId: launchRequest.version.id,
        entityKey: launchRequest.entityKey,
        memberMuids: launchRequest.memberMuids,
        includeL1,
        applyAutoFill: launchRequest.version.status === 'Open' ? applyAutoFill : false,
        triggerSource: launchRequest.triggerSource,
        operator: '张明远',
      });
      window.clearTimeout(timer);
      setProgressPct(100);
      setProgressText('校验完成，已持久化质量报告并更新版本门禁状态');
      setActiveReport(report);
      setHistoryReports((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
      setActiveTab(report.scopeType === 'MODEL' ? 'entities' : 'members');
      setMemberStatusFilter('ALL');
      setMemberRuleFilter('ALL');
      setMemberKeyword('');
      onReportCompleted(report);
      if (report.failedCount > 0) {
        message.warning(`校验完成：发现 ${report.failedCount} 条阻断失败、${report.warnedCount} 条业务告警`);
      } else if (report.warnedCount > 0) {
        message.info(`校验完成：无阻断失败，存在 ${report.warnedCount} 条业务告警`);
      } else {
        message.success(`校验通过：共扫描 ${report.totalMembers} 条有效成员，0 违规`);
      }
    } catch (err: any) {
      window.clearTimeout(timer);
      message.error(`执行全量校验失败: ${err?.message || '未知错误'}`);
    } finally {
      setIsRunning(false);
    }
  };

  const filteredHitMembers = useMemo(() => {
    if (!activeReport) return [];
    return (activeReport.hitMembers || []).filter((m) => {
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
    if (!launchRequest) return historyReports;
    return historyReports.filter((r) => r.modelKey === launchRequest.modelKey);
  }, [historyReports, launchRequest]);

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
          <span className="text-[11px] text-gray-400 font-mono ml-1.5">{r.entityKey}</span>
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
          {r.failedCount > 0 ? '去修复失败' : '浏览器查看'} <RightOutlined className="text-[10px]" />
        </Button>
      ),
    },
  ];

  const ruleColumns: ColumnsType<ValidationRuleSummary> = [
    {
      title: '层级',
      dataIndex: 'layer',
      width: 68,
      render: (l: 'L1' | 'L3') => (
        <Tag color={l === 'L1' ? 'geekblue' : 'purple'} className="m-0 font-mono text-[11px]">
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
          <div className="text-[11px] text-gray-400 font-mono">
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
          <Tag color={meta.color} className="m-0 text-[11px]">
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
        <Tag color={s === 'BLOCK' ? 'red' : 'orange'} className="m-0 text-[11px]">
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
          <div className="text-[11px] text-gray-500 truncate max-w-[195px]">
            {r.name}
            {activeReport?.scopeType === 'MODEL' && (
              <Tag className="ml-1.5 m-0 text-[10px] px-1 leading-4">{r.entityName}</Tag>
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
            className="m-0 text-[11px]"
          >
            {s === '校验失败' ? '校验失败' : '业务告警'}
          </Tag>
          <div className="text-[10px] text-gray-400 mt-0.5">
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
            <div key={idx} className="text-[11px] leading-snug text-gray-700">
              <Tag
                color={iss.severity === 'BLOCK' ? 'red' : 'orange'}
                className="m-0 mr-1 text-[10px] px-1 leading-4"
              >
                {iss.ruleId?.startsWith('L1-') ? 'L1' : iss.severity}
              </Tag>
              <span className="font-medium text-gray-800">{iss.field}: </span>
              <span>{iss.message}</span>
            </div>
          ))}
          {(r.issues || []).length > 3 && (
            <span className="text-[10px] text-gray-400">...另有 {r.issues.length - 3} 项问题</span>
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

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={860}
      destroyOnClose={false}
      title={
        <Space size={8}>
          <SafetyCertificateOutlined className="text-blue-600" />
          <span>全量业务规则校验工作台</span>
          {launchRequest && (
            <Tag color="blue" className="m-0 text-xs font-normal">
              {SCOPE_LABEL_MAP[launchRequest.scope]}
            </Tag>
          )}
        </Space>
      }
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
                    (activeReport.entitySummaries || []).find((e) => e.failedCount > 0)?.entityKey ||
                    modelMeta?.entities?.[0]?.entityKey;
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
                前往浏览器仅看失败 ({activeReport.failedCount})
              </Button>
            )}
            <Button size="small" onClick={onClose}>
              关闭
            </Button>
          </Space>
        )
      }
    >
      {!launchRequest ? (
        <Empty description="未指定校验上下文" />
      ) : (
        <div className="flex flex-col gap-3">
          <Card size="small" className="bg-slate-50/70 border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200/80">
              <Space size={8} wrap>
                <span className="text-xs text-gray-500">目标范围:</span>
                <Tag color="geekblue" className="m-0 font-medium">
                  {modelMeta?.cnName || launchRequest.modelKey}
                </Tag>
                <Tag
                  color={
                    version?.status === 'Open'
                      ? 'green'
                      : version?.status === 'Locked'
                        ? 'orange'
                        : 'default'
                  }
                  icon={version?.status !== 'Open' ? <LockOutlined /> : undefined}
                  className="m-0 font-mono"
                >
                  {version?.name} ({version?.status})
                </Tag>
                {launchRequest.scope === 'ENTITY' && targetEntity && (
                  <Tag color="cyan" className="m-0">
                    实体：{targetEntity.cnName.split(' (')[0]}
                  </Tag>
                )}
                {launchRequest.scope === 'MEMBERS' && targetEntity && (
                  <Tag color="purple" className="m-0">
                    实体：{targetEntity.cnName.split(' (')[0]} · 已勾选 {launchRequest.memberMuids?.length || 0} 条
                  </Tag>
                )}
              </Space>
              <span className="text-[11px] text-gray-400">
                入口：{TRIGGER_LABEL_MAP[launchRequest.triggerSource]}
              </span>
            </div>

            {launchRequest.scope === 'MODEL' && orderedEntities.length > 0 && (
              <div className="mb-2.5 text-[11px] text-gray-600 flex flex-wrap items-center gap-1">
                <span className="text-gray-500">依赖拓扑执行序：</span>
                {orderedEntities.map((ent, idx) => (
                  <React.Fragment key={ent.entityKey}>
                    <Tag className="m-0 text-[11px] bg-white">
                      {idx + 1}. {ent.cnName.split(' (')[0]}
                    </Tag>
                    {idx < orderedEntities.length - 1 && <span className="text-gray-400">→</span>}
                  </React.Fragment>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Space size={16} wrap>
                <Checkbox
                  checked={includeL1}
                  disabled={isRunning}
                  onChange={(e) => setIncludeL1(e.target.checked)}
                >
                  <span className="text-xs">
                    包含 L1 元数据固有约束（必填 / 唯一 / 域引用存在性）
                  </span>
                </Checkbox>
                <Tooltip
                  title={
                    !isOpenVersion
                      ? `当前版本处于 ${version?.status} 状态，禁止改写业务字段，仅输出待清洗建议数`
                      : 'Phase 1 先执行模式 D 自动补齐/清洗并写入 AUTO_FILL 事务日志，再基于最新快照执行校验'
                  }
                >
                  <Checkbox
                    checked={isOpenVersion ? applyAutoFill : false}
                    disabled={isRunning || !isOpenVersion}
                    onChange={(e) => setApplyAutoFill(e.target.checked)}
                  >
                    <span className="text-xs">
                      执行模式 D 自动补齐/清洗回写
                      {!isOpenVersion && <Text type="secondary">（只读版本已禁写）</Text>}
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
                {activeReport ? '重新运行校验' : isCommittedVersion ? '只读试跑预览 (Dry-Run)' : '开始全量校验'}
              </Button>
            </div>

            {isRunning && (
              <div className="mt-3 pt-2 border-t border-slate-200/80">
                <Progress percent={progressPct} size="small" status="active" />
                <div className="text-[11px] text-blue-600 mt-0.5">{progressText}</div>
              </div>
            )}
          </Card>

          {isCommittedVersion && (
            <Alert
              type="warning"
              showIcon
              message="已封版归档 (Committed) 只读保护"
              description="当前版本已永久冻结，本次执行仅生成只读质量试跑报告 (Dry-Run)，不会改写任何成员字段或历史校验状态。"
            />
          )}

          {activeReport ? (
            <>
              <div className="grid grid-cols-4 gap-2.5">
                <Card size="small" className="text-center">
                  <div className="text-[11px] text-gray-500">扫描有效成员</div>
                  <div className="text-xl font-bold font-mono text-gray-900 mt-0.5">
                    {activeReport.totalMembers}
                  </div>
                  <div className="text-[10px] text-gray-400">耗时 {activeReport.durationMs} ms</div>
                </Card>
                <Card size="small" className="text-center border-emerald-200 bg-emerald-50/40">
                  <div className="text-[11px] text-emerald-700">验证通过</div>
                  <div className="text-xl font-bold font-mono text-emerald-600 mt-0.5">
                    {activeReport.succeededCount}
                  </div>
                  <div className="text-[10px] text-emerald-600/80">
                    通过率{' '}
                    {activeReport.totalMembers > 0
                      ? Math.round((activeReport.succeededCount / activeReport.totalMembers) * 100)
                      : 100}
                    %
                  </div>
                </Card>
                <Card size="small" className="text-center border-amber-200 bg-amber-50/40">
                  <div className="text-[11px] text-amber-700">存在业务告警</div>
                  <div className="text-xl font-bold font-mono text-amber-600 mt-0.5">
                    {activeReport.warnedCount}
                  </div>
                  <div className="text-[10px] text-amber-600/80">允许保存与封版</div>
                </Card>
                <Card size="small" className="text-center border-rose-200 bg-rose-50/40">
                  <div className="text-[11px] text-rose-700">校验失败 (阻断)</div>
                  <div className="text-xl font-bold font-mono text-rose-600 mt-0.5">
                    {activeReport.failedCount}
                  </div>
                  <div className="text-[10px] text-rose-600/80">
                    {activeReport.failedCount > 0 ? '将拦截版本封版' : '无阻断项'}
                  </div>
                </Card>
              </div>

              {(activeReport.autoCleanedCount > 0 || activeReport.autoFillSuggestionCount > 0) && (
                <Alert
                  type={activeReport.autoCleanedCount > 0 ? 'info' : 'warning'}
                  showIcon
                  icon={<ThunderboltOutlined />}
                  message={
                    activeReport.autoCleanedCount > 0
                      ? `模式 D 自动清洗已回写 ${activeReport.autoCleanedCount} 条成员，并同步记入 AUTO_FILL 事务历史（可追溯变更前后 Diff）`
                      : `检测到 ${activeReport.autoFillSuggestionCount} 条成员存在模式 D 自动清洗/补齐建议（当前未开启回写或版本非 Open 状态，未修改业务字段）`
                  }
                />
              )}

              {activeReport.failedCount === 0 && activeReport.warnedCount === 0 && (
                <Alert
                  type="success"
                  showIcon
                  icon={<CheckCircleOutlined />}
                  message={
                    activeReport.scopeType === 'MODEL'
                      ? `全模型 ${activeReport.totalMembers} 条有效成员已全部通过校验，版本「${activeReport.versionName}」已满足提交封版 (Commit) 门禁条件！`
                      : `本次扫描的 ${activeReport.totalMembers} 条有效成员全部符合校验规范，未发现违规项。`
                  }
                />
              )}

              <Tabs
                size="small"
                activeKey={activeTab}
                onChange={setActiveTab}
                items={[
                  {
                    key: 'entities',
                    label: `按实体汇总 (${(activeReport.entitySummaries || []).length})`,
                    children: (
                      <Table<ValidationEntitySummary>
                        size="small"
                        rowKey="entityKey"
                        pagination={false}
                        columns={entityColumns}
                        dataSource={activeReport.entitySummaries || []}
                      />
                    ),
                  },
                  {
                    key: 'rules',
                    label: `按规则汇总 (${(activeReport.ruleSummaries || []).length})`,
                    children:
                      (activeReport.ruleSummaries || []).length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未命中任何违规规则" />
                      ) : (
                        <Table<ValidationRuleSummary>
                          size="small"
                          rowKey={(r) => `${r.entityKey}-${r.ruleId}`}
                          pagination={{ pageSize: 8, size: 'small' }}
                          columns={ruleColumns}
                          dataSource={activeReport.ruleSummaries || []}
                        />
                      ),
                  },
                  {
                    key: 'members',
                    label: (
                      <Space size={4}>
                        <span>违规成员明细</span>
                        <Badge
                          count={(activeReport.hitMembers || []).length}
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
                                { label: `全部 (${(activeReport.hitMembers || []).length})`, value: 'ALL' },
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
                                ...(activeReport.ruleSummaries || []).map((rs) => ({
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
                          loading={historyLoading}
                          pagination={{ pageSize: 6, size: 'small' }}
                          dataSource={modelHistoryReports}
                          columns={[
                            {
                              title: '执行时间',
                              dataIndex: 'executedAt',
                              width: 155,
                              render: (v: string, r) => (
                                <Space size={4}>
                                  <ClockCircleOutlined className="text-gray-400" />
                                  <span className="font-mono text-xs">{v}</span>
                                  {r.id === activeReport.id && (
                                    <Tag color="blue" className="m-0 text-[10px]">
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
                                  <Tag className="ml-1.5 m-0 text-[10px]">
                                    {SCOPE_LABEL_MAP[r.scopeType]}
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
                                    setActiveTab(r.scopeType === 'MODEL' ? 'entities' : 'members');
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
            <Card size="small" className="border-dashed">
              <div className="py-8 text-center text-gray-500 text-xs space-y-2">
                <SafetyCertificateOutlined className="text-3xl text-blue-500" />
                <div className="text-sm font-medium text-gray-700">
                  确认上方配置后，点击「开始全量校验」运行后端规则引擎
                </div>
                <div className="text-gray-400">
                  将按两阶段流水线执行：Phase 1 模式 D 自动清洗预检/回写 → Phase 2 L1 固有约束 + L3 全部已发布规则校验
                </div>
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
            </Card>
          )}
        </div>
      )}
    </Drawer>
  );
};
