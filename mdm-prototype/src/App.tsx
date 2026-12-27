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
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { applyThemeCssVars, MDM_THEMES } from './themes';
import {
  INITIAL_ANNOTATIONS,
  INITIAL_API_KEYS,
  INITIAL_BATCHES,
  INITIAL_COLLECTIONS,
  INITIAL_DATA,
  INITIAL_FLAGS,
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
  BusinessRule,
  MdsCollectionDef,
  MemberRecord,
  ModelKey,
  ModelMeta,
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
  const [pushTargets, setPushTargets] = useState(INITIAL_PUSH_TARGETS);
  const [roles, setRoles] = useState(INITIAL_ROLES);
  const [users, setUsers] = useState(INITIAL_USERS);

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
                  企业级 MDM 平台原型
                </div>
                <div className={`text-[10px] truncate ${themeSpec.siderTheme === 'dark' ? 'text-gray-400' : 'text-gray-500'}`}>
                  {themeSpec.badge}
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
            className="px-4 flex items-center justify-between"
            style={{
              height: 54,
              lineHeight: '54px',
              background: themeSpec.headerBg,
              borderBottom: `1px solid ${themeSpec.headerBorder}`,
            }}
          >
            {navKey === 'modeling' ? (
              <Space size={10}>
                <Button
                  type="text"
                  size="middle"
                  icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={() => setCollapsed(!collapsed)}
                  className="flex items-center justify-center text-gray-600 hover:text-gray-900"
                  style={{ fontSize: 16, width: 32, height: 32 }}
                  title={collapsed ? '展开侧边导航' : '折叠侧边导航'}
                />
                {modelingViewMode === 'studio' ? (
                  <>
                    <Button
                      type="link"
                      size="small"
                      icon={<ArrowLeftOutlined />}
                      onClick={() => setModelingViewMode('overview')}
                      className="font-medium p-0 text-blue-600 hover:text-blue-700 flex items-center"
                    >
                      返回模型总览
                    </Button>
                    <span className="text-gray-300">/</span>
                    <span className="font-semibold text-sm">主数据模型管理</span>
                    <span className="text-gray-300">/</span>
                    <Space size={6}>
                      <span className="text-xs text-gray-500">主数据模型:</span>
                      <Select
                        size="small"
                        value={activeModelKey}
                        style={{ width: 220 }}
                        onChange={handleModelChange}
                        options={Object.values(models).map((m) => ({
                          label: m.cnName,
                          value: m.key,
                        }))}
                      />
                    </Space>
                    <span className="text-gray-300">|</span>
                    <Tag color="cyan" className="m-0 text-[11px]">
                      实体设计器 (Studio)
                    </Tag>
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-sm">主数据模型管理</span>
                    <span className="text-gray-300">/</span>
                    <Tag color="blue" className="m-0 text-[11px] font-medium">
                      模型总览大厅
                    </Tag>
                  </>
                )}
              </Space>
            ) : (
              <Space size={12}>
                <Button
                  type="text"
                  size="middle"
                  icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={() => setCollapsed(!collapsed)}
                  className="flex items-center justify-center text-gray-600 hover:text-gray-900"
                  style={{ fontSize: 16, width: 32, height: 32 }}
                  title={collapsed ? '展开侧边导航' : '折叠侧边导航'}
                />
                <span className="font-semibold text-sm">{currentTitle}</span>
                <span className="text-gray-300">|</span>
                <Space size={6}>
                  <span className="text-xs text-gray-500">主数据模型:</span>
                  <Select
                    size="small"
                    value={activeModelKey}
                    style={{ width: 220 }}
                    onChange={handleModelChange}
                    options={Object.values(models).map((m) => ({
                      label: m.cnName,
                      value: m.key,
                    }))}
                  />
                </Space>
                <Space size={6}>
                  <span className="text-xs text-gray-500">当前版本:</span>
                  <Select
                    size="small"
                    value={currentVersion.id}
                    style={{ width: 220 }}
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
                </Space>
              </Space>
            )}

            <Space size={14}>
              <Tooltip title={themeSpec.description}>
                <Space size={6}>
                  <BgColorsOutlined style={{ color: themeSpec.primary }} />
                  <Select
                    size="small"
                    value={themeKey}
                    style={{ width: 155 }}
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
                </Space>
              </Tooltip>
              <Space size={6}>
                <Avatar size="small" icon={<UserOutlined />} style={{ background: themeSpec.primary }} />
                <span className="text-xs font-medium">张明远</span>
              </Space>
            </Space>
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
              <SystemModule roles={roles} onUpdateRoles={setRoles} users={users} onUpdateUsers={setUsers} />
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
