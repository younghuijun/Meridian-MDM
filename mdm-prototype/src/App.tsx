import React, { useEffect, useState } from 'react';
import { Avatar, Button, ConfigProvider, Layout, Menu, Select, Space, Tag, Tooltip } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import {
  ApartmentOutlined,
  ArrowLeftOutlined,
  BgColorsOutlined,
  BranchesOutlined,
  CloudSyncOutlined,
  DatabaseOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SafetyOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { applyThemeCssVars, MDM_THEMES } from './themes';
import {
  INITIAL_ANNOTATIONS,
  INITIAL_API_KEYS,
  INITIAL_AUDIT_LOGS,
  INITIAL_BATCHES,
  INITIAL_COLLECTIONS,
  INITIAL_DATA,
  INITIAL_FLAGS,
  INITIAL_MQ_CONNECTORS,
  INITIAL_PUSH_TARGETS,
  INITIAL_ROLES,
  INITIAL_RULES,
  INITIAL_SUBSCRIPTIONS,
  INITIAL_TRANSACTIONS,
  INITIAL_USERS,
  INITIAL_VERSIONS,
  MODEL_META,
} from './data/mdmStore';
import type {
  AuditLogItem,
  BusinessRule,
  MdsCollectionDef,
  MemberRecord,
  ModelKey,
  ModelMeta,
  MqConnector,
  SubscriptionApiKey,
  ThemeKey,
  ValidationLaunchRequest,
  ValidationRunReport,
} from './types';
import { ExplorerModule } from './components/ExplorerModule';
import { ModelingModule } from './components/ModelingModule';
import { IntegrationModule } from './components/IntegrationModule';
import { VersionModule } from './components/VersionModule';
import { SystemModule } from './components/SystemModule';
import { ValidationRunnerDrawer } from './components/validation/ValidationRunnerDrawer';
import { runBatchValidation } from './utils/ruleEngine';

const { Header, Sider, Content } = Layout;

type NavKey = 'explorer' | 'modeling' | 'integration' | 'version' | 'system';

export default function App() {
  const [themeKey, setThemeKey] = useState<ThemeKey>('gov');
  const [navKey, setNavKey] = useState<NavKey>('explorer');
  const [models, setModels] = useState<Record<string, ModelMeta>>(MODEL_META);
  const [modelKey, setModelKey] = useState<ModelKey>('Product');
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [modelingViewMode, setModelingViewMode] = useState<'overview' | 'studio'>('overview');

  const [versions, setVersions] = useState(INITIAL_VERSIONS);
  const [flags, setFlags] = useState(INITIAL_FLAGS);
  const [currentVersionId, setCurrentVersionId] = useState<string>('prd-v1');

  const [dataMap, setDataMap] = useState(INITIAL_DATA);
  const [annotations, setAnnotations] = useState(INITIAL_ANNOTATIONS);
  const [transactions, setTransactions] = useState(INITIAL_TRANSACTIONS);
  const [collections, setCollections] = useState<MdsCollectionDef[]>(INITIAL_COLLECTIONS);
  const [rules, setRules] = useState(INITIAL_RULES);
  const [batches, setBatches] = useState(INITIAL_BATCHES);
  const [subscriptions, setSubscriptions] = useState(INITIAL_SUBSCRIPTIONS);
  const [apiKeys, setApiKeys] = useState<SubscriptionApiKey[]>(INITIAL_API_KEYS);
  const [mqConnectors, setMqConnectors] = useState<MqConnector[]>(INITIAL_MQ_CONNECTORS);
  const [pushTargets, setPushTargets] = useState(INITIAL_PUSH_TARGETS);
  const [roles, setRoles] = useState(INITIAL_ROLES);
  const [users, setUsers] = useState(INITIAL_USERS);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(INITIAL_AUDIT_LOGS);
  const [currentUserId, setCurrentUserId] = useState<string>(INITIAL_USERS[0]?.id || 'u1');

  const currentUser = users.find((u) => u.id === currentUserId) || users[0];
  const currentRole =
    roles.find((r) => currentUser?.roleIds?.includes(r.id)) || roles[0];

  const handleAddAuditLog = (log: AuditLogItem) => {
    setAuditLogs((prev) => [log, ...prev]);
  };

  // 统一全量业务规则校验工作台状态
  const [validationReports, setValidationReports] = useState<ValidationRunReport[]>([]);
  const [validationDrawerOpen, setValidationDrawerOpen] = useState(false);
  const [validationLaunchRequest, setValidationLaunchRequest] = useState<ValidationLaunchRequest | null>(null);
  const [explorerFocusRequest, setExplorerFocusRequest] = useState<{
    id: number;
    entityKey: string;
    validationFilter?: string;
    memberCode?: string;
  } | null>(null);

  const themeSpec = MDM_THEMES[themeKey];

  useEffect(() => {
    applyThemeCssVars(themeSpec);
  }, [themeSpec]);

  const activeModelKey = models[modelKey] ? modelKey : Object.keys(models)[0] || 'Product';

  const modelVersions = versions.filter((v) => v.modelKey === activeModelKey);
  const currentVersion =
    modelVersions.find((v) => v.id === currentVersionId) ||
    modelVersions[0] || {
      id: `${activeModelKey}-v1`,
      modelKey: activeModelKey,
      name: 'VERSION_1',
      description: '初始版本',
      status: 'Open' as const,
      createdAt: '2025-01-01',
      createdBy: 'admin',
      recordCount: 0,
    };

  const handleModelChange = (nextModel: ModelKey) => {
    setModelKey(nextModel);
    const firstVer = versions.find((v) => v.modelKey === nextModel);
    if (firstVer) setCurrentVersionId(firstVer.id);
  };

  const markModelVersionsAwaitingRevalidation = (mKey: ModelKey) => {
    setVersions((prev) =>
      prev.map((v) =>
        v.modelKey === mKey &&
        v.status !== 'Committed' &&
        (v.validationStatus === 'Succeeded' || v.validationStatus === 'Failed')
          ? { ...v, validationStatus: 'Awaiting Revalidation' }
          : v
      )
    );
  };

  const handleUpdateEntityData = (mKey: ModelKey, eKey: string, records: MemberRecord[]) => {
    setDataMap((prev) => ({
      ...prev,
      [mKey]: {
        ...prev[mKey],
        [eKey]: records,
      },
    }));
    markModelVersionsAwaitingRevalidation(mKey);
  };

  const handleUpdateRulesWithInvalidation = (nextRules: BusinessRule[]) => {
    setRules(nextRules);
    markModelVersionsAwaitingRevalidation(activeModelKey);
  };

  const handleOpenValidation = (req: ValidationLaunchRequest) => {
    setValidationLaunchRequest(req);
    setValidationDrawerOpen(true);
  };

  const handleExecuteValidation = (options: {
    includeL1: boolean;
    applyAutoFill: boolean;
  }): ValidationRunReport => {
    const req = validationLaunchRequest!;
    const targetModelMeta = models[req.modelKey] || Object.values(models)[0];
    const latestVersion =
      versions.find((v) => v.id === req.version.id) || req.version;

    const result = runBatchValidation({
      scope: req.scope,
      modelMeta: targetModelMeta,
      version: latestVersion,
      dataMap,
      rules,
      targetEntityKey: req.entityKey,
      targetMemberMuids: req.memberMuids,
      includeL1: options.includeL1,
      applyAutoFill: options.applyAutoFill,
      triggerSource: req.triggerSource,
    });

    const { report, updatedDataMap, ruleViolationUpdates, newTransactions } = result;

    if (!report.readOnlyDryRun) {
      setDataMap(updatedDataMap);
      if (Object.keys(ruleViolationUpdates).length > 0) {
        setRules((prev) =>
          prev.map((r) =>
            Object.prototype.hasOwnProperty.call(ruleViolationUpdates, r.id)
              ? { ...r, violationCount: ruleViolationUpdates[r.id] }
              : r
          )
        );
      }
      if (newTransactions.length > 0) {
        setTransactions((prev) => [...newTransactions, ...prev]);
      }
      if (report.scope === 'MODEL') {
        setVersions((prev) =>
          prev.map((v) =>
            v.id === latestVersion.id
              ? {
                  ...v,
                  validationStatus: report.failedCount === 0 ? 'Succeeded' : 'Failed',
                  lastValidatedAt: report.executedAt,
                  lastValidationSummary: {
                    total: report.totalMembers,
                    succeeded: report.succeededCount,
                    warned: report.warnedCount,
                    failed: report.failedCount,
                  },
                }
              : v
          )
        );
      }
    }

    setValidationReports((prev) => [report, ...prev]);
    return report;
  };

  const handleJumpToExplorer = (target: {
    modelKey: ModelKey;
    versionId: string;
    entityKey: string;
    validationFilter?: string;
    memberCode?: string;
  }) => {
    setModelKey(target.modelKey);
    setCurrentVersionId(target.versionId);
    setNavKey('explorer');
    setExplorerFocusRequest({
      id: Date.now(),
      entityKey: target.entityKey,
      validationFilter: target.validationFilter,
      memberCode: target.memberCode,
    });
  };

  const navItems = [
    { key: 'explorer', icon: <DatabaseOutlined />, label: '主数据浏览器' },
    { key: 'modeling', icon: <ApartmentOutlined />, label: '主数据模型管理' },
    { key: 'integration', icon: <CloudSyncOutlined />, label: '数据集成管理' },
    { key: 'version', icon: <BranchesOutlined />, label: '数据版本管理' },
    { key: 'system', icon: <SettingOutlined />, label: '系统管理与安全' },
  ];

  const currentTitle = navItems.find((i) => i.key === navKey)?.label || '';

  return (
    <ConfigProvider locale={zhCN} theme={themeSpec.antdTheme}>
      <Layout className="h-screen overflow-hidden">
        <Sider
          collapsible
          collapsed={collapsed}
          onCollapse={(value) => setCollapsed(value)}
          trigger={null}
          collapsedWidth={60}
          width={210}
          theme={themeSpec.siderTheme}
          style={{
            background: themeSpec.siderBg,
            borderRight: themeKey === 'private' ? '1px solid #e5e7eb' : undefined,
            transition: 'all 0.2s',
          }}
        >
          <div
            className={`h-14 flex items-center ${collapsed ? 'justify-center px-0' : 'px-4 gap-2.5'} border-b border-white/10 overflow-hidden transition-all`}
          >
            <div
              className="w-7 h-7 rounded flex items-center justify-center text-white font-bold text-sm shrink-0"
              style={{ background: themeSpec.primary }}
            >
              M
            </div>
            {!collapsed && (
              <div className="leading-tight overflow-hidden whitespace-nowrap">
                <div className={`font-semibold text-[13px] truncate ${themeSpec.siderTheme === 'dark' ? 'text-white' : 'text-gray-900'}`}>
                  Meridian
                </div>
                <div className={`text-[10px] truncate ${themeSpec.siderTheme === 'dark' ? 'text-gray-400' : 'text-gray-500'}`}>
                  主数据管理
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-col justify-between" style={{ height: 'calc(100vh - 56px)' }}>
            <Menu
              theme={themeSpec.siderTheme}
              mode="inline"
              inlineCollapsed={collapsed}
              selectedKeys={[navKey]}
              items={navItems}
              style={{ background: 'transparent', borderRight: 0 }}
              onClick={(e) => setNavKey(e.key as NavKey)}
            />
            <div className={`p-2 border-t border-white/10 flex ${collapsed ? 'justify-center' : 'justify-end'}`}>
              <Button
                type="text"
                size="small"
                icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                onClick={() => setCollapsed(!collapsed)}
                className={`flex items-center justify-center ${themeSpec.siderTheme === 'dark' ? 'text-gray-400 hover:text-white' : 'text-gray-600 hover:text-gray-900'}`}
                title={collapsed ? '展开侧边栏' : '折叠侧边栏'}
              >
                {!collapsed && <span className="text-xs ml-1">折叠导航</span>}
              </Button>
            </div>
          </div>
        </Sider>

        <Layout>
          <Header
            className="px-3 flex items-center justify-between gap-2 overflow-hidden"
            style={{
              height: 54,
              lineHeight: 'normal',
              background: themeSpec.headerBg,
              borderBottom: `1px solid ${themeSpec.headerBorder}`,
            }}
          >
            {navKey === 'modeling' ? (
              <div className="flex items-center gap-2 min-w-0 whitespace-nowrap">
                <Button
                  type="text"
                  size="middle"
                  icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={() => setCollapsed(!collapsed)}
                  className="flex items-center justify-center text-gray-600 hover:text-gray-900 shrink-0"
                  style={{ fontSize: 16, width: 30, height: 30 }}
                  title={collapsed ? '展开侧边导航' : '折叠侧边导航'}
                />
                {modelingViewMode === 'studio' ? (
                  <>
                    <Button
                      type="link"
                      size="small"
                      icon={<ArrowLeftOutlined />}
                      onClick={() => setModelingViewMode('overview')}
                      className="font-medium p-0 text-blue-600 hover:text-blue-700 flex items-center shrink-0"
                    >
                      返回模型列表
                    </Button>
                    <span className="text-gray-300">/</span>
                    <span className="font-semibold text-sm whitespace-nowrap">主数据模型管理</span>
                    <span className="text-gray-300">/</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-500 whitespace-nowrap">模型:</span>
                      <Select
                        size="small"
                        value={activeModelKey}
                        style={{ width: 195 }}
                        onChange={handleModelChange}
                        options={Object.values(models).map((m) => ({
                          label: m.cnName,
                          value: m.key,
                        }))}
                      />
                    </div>
                    <span className="text-gray-300">|</span>
                    <Tag color="cyan" className="m-0 text-[11px]">
                      实体设计器 (Studio)
                    </Tag>
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-sm whitespace-nowrap">主数据模型管理</span>
                    <span className="text-gray-300">/</span>
                    <Tag color="blue" className="m-0 text-[11px] font-medium">
                      模型列表
                    </Tag>
                  </>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2.5 min-w-0 whitespace-nowrap">
                <Button
                  type="text"
                  size="middle"
                  icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={() => setCollapsed(!collapsed)}
                  className="flex items-center justify-center text-gray-600 hover:text-gray-900 shrink-0"
                  style={{ fontSize: 16, width: 30, height: 30 }}
                  title={collapsed ? '展开侧边导航' : '折叠侧边导航'}
                />
                <span className="font-semibold text-sm whitespace-nowrap shrink-0">{currentTitle}</span>
                <span className="text-gray-300 shrink-0">|</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs text-gray-500 whitespace-nowrap">模型:</span>
                  <Select
                    size="small"
                    value={activeModelKey}
                    style={{ width: 195 }}
                    onChange={handleModelChange}
                    options={Object.values(models).map((m) => ({
                      label: m.cnName,
                      value: m.key,
                    }))}
                  />
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs text-gray-500 whitespace-nowrap">版本:</span>
                  <Select
                    size="small"
                    value={currentVersion.id}
                    style={{ width: 165 }}
                    onChange={setCurrentVersionId}
                    options={modelVersions.map((v) => ({
                      label: (
                        <Space size={4}>
                          <span className="font-mono text-xs">{v.name}</span>
                          <Tag
                            className="m-0 text-[10px]"
                            color={v.status === 'Open' ? 'green' : v.status === 'Locked' ? 'orange' : 'default'}
                          >
                            {v.status}
                          </Tag>
                        </Space>
                      ),
                      value: v.id,
                    }))}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2.5 shrink-0 whitespace-nowrap">
              <Tooltip title={themeSpec.description}>
                <div className="flex items-center gap-1.5">
                  <BgColorsOutlined style={{ color: themeSpec.primary }} />
                  <Select
                    size="small"
                    value={themeKey}
                    style={{ width: 148 }}
                    onChange={(v) => setThemeKey(v as ThemeKey)}
                    options={Object.values(MDM_THEMES).map((t) => ({
                      label: (
                        <Space size={6}>
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full"
                            style={{ background: t.primary }}
                          />
                          <span>{t.name} ({t.badge})</span>
                        </Space>
                      ),
                      value: t.key,
                    }))}
                  />
                </div>
              </Tooltip>
              <Tooltip title="切换当前登录用户/角色视角，实时验证 RBAC 列级动态脱敏、防回写与单次揭秘审计">
                <div className="flex items-center gap-1.5">
                  <Avatar size={24} icon={<UserOutlined />} style={{ background: themeSpec.primary }} className="shrink-0" />
                  <Select
                    size="small"
                    value={currentUser?.id}
                    style={{ width: 196 }}
                    onChange={(uid) => setCurrentUserId(uid)}
                    options={users
                      .filter((u) => u.status === 'ACTIVE')
                      .map((u) => {
                        const r = roles.find((item) => u.roleIds.includes(item.id));
                        return {
                          value: u.id,
                          label: (
                            <Space size={4}>
                              <span className="font-medium text-xs">{u.displayName}</span>
                              <Tag
                                color={
                                  r?.code === 'ROLE_SUPER_ADMIN'
                                    ? 'blue'
                                    : r?.buttonPerms.includes('unmask_view')
                                      ? 'purple'
                                      : 'orange'
                                }
                                className="m-0 text-[10px]"
                              >
                                {r?.name.split(' (')[0] || '访客'}
                              </Tag>
                            </Space>
                          ),
                        };
                      })}
                  />
                </div>
              </Tooltip>
            </div>
          </Header>

          <Content className="p-3 overflow-hidden" style={{ background: themeSpec.bodyBg }}>
            {navKey === 'explorer' && (
              <ExplorerModule
                models={models}
                modelKey={activeModelKey}
                currentVersion={currentVersion}
                dataMap={dataMap}
                onUpdateEntityData={handleUpdateEntityData}
                annotations={annotations}
                onAddAnnotation={(a) => setAnnotations((prev) => [a, ...prev])}
                transactions={transactions}
                onAddTransaction={(tx) => setTransactions((prev) => [tx, ...prev])}
                collections={collections}
                onUpdateCollections={setCollections}
                rules={rules}
                currentRole={currentRole}
                currentUser={currentUser}
                onAddAuditLog={handleAddAuditLog}
                onOpenValidation={handleOpenValidation}
                explorerFocusRequest={explorerFocusRequest}
                onConsumeFocusRequest={() => setExplorerFocusRequest(null)}
              />
            )}
            {navKey === 'modeling' && (
              <ModelingModule
                models={models}
                onUpdateModels={setModels}
                modelKey={activeModelKey}
                onSelectModel={handleModelChange}
                rules={rules}
                onUpdateRules={handleUpdateRulesWithInvalidation}
                onUpdateVersions={setVersions}
                onUpdateDataMap={setDataMap}
                dataMap={dataMap}
                viewMode={modelingViewMode}
                onViewModeChange={setModelingViewMode}
                currentVersion={currentVersion}
                onOpenValidation={handleOpenValidation}
              />
            )}
            {navKey === 'integration' && (
              <IntegrationModule
                models={models}
                modelKey={activeModelKey}
                versions={versions}
                flags={flags}
                currentVersion={currentVersion}
                dataMap={dataMap}
                transactions={transactions}
                collections={collections}
                rules={rules}
                onUpdateEntityData={handleUpdateEntityData}
                onAddTransactions={(txs) => setTransactions((prev) => [...txs, ...prev])}
                batches={batches}
                onUpdateBatches={setBatches}
                subscriptions={subscriptions}
                onUpdateSubscriptions={setSubscriptions}
                apiKeys={apiKeys}
                onUpdateApiKeys={setApiKeys}
                mqConnectors={mqConnectors}
                onUpdateMqConnectors={setMqConnectors}
                pushTargets={pushTargets}
                onUpdatePushTargets={setPushTargets}
              />
            )}
            {navKey === 'version' && (
              <VersionModule
                modelKey={activeModelKey}
                versions={versions}
                onUpdateVersions={setVersions}
                flags={flags}
                onUpdateFlags={setFlags}
                currentVersionId={currentVersion.id}
                onSelectVersion={(id) => {
                  setCurrentVersionId(id);
                  setNavKey('explorer');
                }}
                validationReports={validationReports}
                onOpenValidation={handleOpenValidation}
              />
            )}
            {navKey === 'system' && (
              <SystemModule
                models={models}
                roles={roles}
                onUpdateRoles={setRoles}
                users={users}
                onUpdateUsers={setUsers}
                auditLogs={auditLogs}
                onAddAuditLog={handleAddAuditLog}
                currentUser={currentUser}
              />
            )}
          </Content>
        </Layout>
      </Layout>

      <ValidationRunnerDrawer
        open={validationDrawerOpen}
        onClose={() => setValidationDrawerOpen(false)}
        launchRequest={validationLaunchRequest}
        modelMeta={
          (validationLaunchRequest && models[validationLaunchRequest.modelKey]) ||
          models[activeModelKey] ||
          Object.values(models)[0]
        }
        reports={validationReports}
        onExecute={handleExecuteValidation}
        onJumpToExplorer={handleJumpToExplorer}
      />
    </ConfigProvider>
  );
}
