import React, { useCallback, useEffect, useState } from 'react';
import { Avatar, Button, ConfigProvider, Layout, Menu, message, Select, Space, Spin, Tag, Tooltip } from 'antd';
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
  INITIAL_BATCHES,
  INITIAL_COLLECTIONS,
  INITIAL_DATA,
  INITIAL_FLAGS,
  INITIAL_PUSH_TARGETS,
  INITIAL_ROLES,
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
  MdmVersion,
  ModelKey,
  ModelMeta,
  ThemeKey,
  ValidationLaunchRequest,
  ValidationRunReport,
  VersionFlag,
} from './types';
import { ExplorerModule } from './components/ExplorerModule';
import { ModelingModule } from './components/ModelingModule';
import { IntegrationModule } from './components/IntegrationModule';
import { VersionModule } from './components/VersionModule';
import { SystemModule } from './components/SystemModule';
import { ValidationRunnerDrawer } from './components/validation/ValidationRunnerDrawer';
import { modelingApi } from './api/modelingApi';
import { versionApi } from './api/versionApi';
import { ruleApi } from './api/ruleApi';
import { integrationApi } from './api/integrationApi';

const { Header, Sider, Content } = Layout;

type NavKey = 'explorer' | 'modeling' | 'integration' | 'version' | 'system';

export default function App() {
  const [themeKey, setThemeKey] = useState<ThemeKey>('gov');
  const [navKey, setNavKey] = useState<NavKey>('explorer');
  const [models, setModels] = useState<Record<string, ModelMeta>>(MODEL_META);
  const [modelKey, setModelKey] = useState<ModelKey>('Product');
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [modelingViewMode, setModelingViewMode] = useState<'overview' | 'studio'>('overview');
  const [bootLoading, setBootLoading] = useState<boolean>(true);

  const [versions, setVersions] = useState<MdmVersion[]>(INITIAL_VERSIONS);
  const [flags, setFlags] = useState<VersionFlag[]>(INITIAL_FLAGS);
  const [currentVersionId, setCurrentVersionId] = useState<string>('prd-v1');

  const [dataMap, setDataMap] = useState(INITIAL_DATA);
  const [annotations, setAnnotations] = useState(INITIAL_ANNOTATIONS);
  const [transactions, setTransactions] = useState(INITIAL_TRANSACTIONS);
  const [collections, setCollections] = useState<MdsCollectionDef[]>(INITIAL_COLLECTIONS);
  const [rules, setRules] = useState<BusinessRule[]>([]);
  const [batches, setBatches] = useState(INITIAL_BATCHES);
  const [subscriptions, setSubscriptions] = useState(INITIAL_SUBSCRIPTIONS);
  const [pushTargets, setPushTargets] = useState(INITIAL_PUSH_TARGETS);
  const [roles, setRoles] = useState(INITIAL_ROLES);
  const [users, setUsers] = useState(INITIAL_USERS);

  const [validationReports, setValidationReports] = useState<ValidationRunReport[]>([]);
  const [validationDrawerOpen, setValidationDrawerOpen] = useState(false);
  const [validationLaunchReq, setValidationLaunchReq] = useState<ValidationLaunchRequest | null>(null);
  const [validationRefreshToken, setValidationRefreshToken] = useState(0);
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

  const reloadModels = useCallback(async () => {
    const list = await modelingApi.listModels();
    const map: Record<string, ModelMeta> = {};
    list.forEach((m) => {
      map[m.modelKey] = m;
    });
    if (Object.keys(map).length > 0) {
      setModels(map);
      setModelKey((prev) => (map[prev] ? prev : list[0].modelKey));
    }
    return map;
  }, []);

  const reloadVersions = useCallback(async () => {
    const [vers, flgs] = await Promise.all([
      versionApi.listVersions(),
      versionApi.listFlags(),
    ]);
    if (vers.length > 0) {
      setVersions(vers);
    }
    setFlags(flgs);
    return { vers, flgs };
  }, []);

  const reloadRules = useCallback(async () => {
    const list = await ruleApi.listRules();
    setRules(list);
    return list;
  }, []);

  const reloadIntegration = useCallback(async () => {
    const [batchList, subList, targetList] = await Promise.all([
      integrationApi.listBatches(),
      integrationApi.listSubscriptionViews(),
      integrationApi.listPushTargets(),
    ]);
    setBatches(batchList);
    setSubscriptions(subList);
    setPushTargets(targetList);
  }, []);

  const reloadValidationReports = useCallback(async () => {
    try {
      const list = await ruleApi.listValidationJobs();
      setValidationReports(list);
    } catch {
      // ignore if empty
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      setBootLoading(true);
      try {
        const [modelList, verList, flagList, ruleList] = await Promise.all([
          modelingApi.listModels(),
          versionApi.listVersions(),
          versionApi.listFlags(),
          ruleApi.listRules(),
        ]);
        if (!mounted) return;
        const modelMap: Record<string, ModelMeta> = {};
        modelList.forEach((m) => {
          modelMap[m.modelKey] = m;
        });
        if (Object.keys(modelMap).length > 0) {
          setModels(modelMap);
          const initialMKey = modelMap['Product'] ? 'Product' : modelList[0].modelKey;
          setModelKey(initialMKey);
          const currentFlag = flagList.find(
            (f) => f.modelKey === initialMKey && f.flagName === 'Current'
          );
          const firstVer = verList.find((v) => v.modelKey === initialMKey);
          if (currentFlag?.versionId) {
            setCurrentVersionId(currentFlag.versionId);
          } else if (firstVer) {
            setCurrentVersionId(firstVer.id);
          }
        }
        if (verList.length > 0) setVersions(verList);
        setFlags(flagList);
        setRules(ruleList);
        Promise.all([
          integrationApi.listBatches().then(setBatches).catch(() => {}),
          integrationApi.listSubscriptionViews().then(setSubscriptions).catch(() => {}),
          integrationApi.listPushTargets().then(setPushTargets).catch(() => {}),
          ruleApi.listValidationJobs().then(setValidationReports).catch(() => {}),
        ]);
      } catch (err: any) {
        message.error(`初始化加载后端元数据失败: ${err?.message || '请确认后端服务(8080)已启动'}`);
      } finally {
        if (mounted) setBootLoading(false);
      }
    };
    bootstrap();
    return () => {
      mounted = false;
    };
  }, []);

  const activeModelKey = models[modelKey] ? modelKey : Object.keys(models)[0] || 'Product';

  const modelVersions = versions.filter((v) => v.modelKey === activeModelKey);
  const currentVersion =
    modelVersions.find((v) => v.id === currentVersionId) ||
    modelVersions[0] || {
      id: `${activeModelKey.toLowerCase()}-v1`,
      modelKey: activeModelKey,
      name: 'VERSION_1',
      description: '初始版本',
      status: 'Open' as const,
      createdAt: '2026-01-01',
      createdBy: 'admin',
      recordCount: 0,
    };

  const handleModelChange = (nextModel: ModelKey) => {
    setModelKey(nextModel);
    const currentFlag = flags.find((f) => f.modelKey === nextModel && f.flagName === 'Current');
    const firstVer = versions.find((v) => v.modelKey === nextModel);
    if (currentFlag?.versionId && versions.some((v) => v.id === currentFlag.versionId)) {
      setCurrentVersionId(currentFlag.versionId);
    } else if (firstVer) {
      setCurrentVersionId(firstVer.id);
    }
  };

  const handleUpdateEntityData = (mKey: ModelKey, eKey: string, records: MemberRecord[]) => {
    setDataMap((prev) => ({
      ...prev,
      [mKey]: {
        ...prev[mKey],
        [eKey]: records,
      },
    }));
  };

  const handleOpenValidation = useCallback((req: ValidationLaunchRequest) => {
    setValidationLaunchReq(req);
    setValidationDrawerOpen(true);
  }, []);

  const handleValidationReportCompleted = useCallback(
    async (report: ValidationRunReport) => {
      setValidationReports((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
      setValidationRefreshToken((n) => n + 1);
      await Promise.all([reloadVersions(), reloadRules()]).catch(() => {});
    },
    [reloadVersions, reloadRules]
  );

  const handleJumpToExplorer = useCallback(
    (target: {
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
    },
    []
  );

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
                <div className={`font-semibold text-sm truncate ${themeSpec.siderTheme === 'dark' ? 'text-white' : 'text-gray-900'}`}>
                  企业级 MDM 平台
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
                          value: m.modelKey,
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
                      value: m.modelKey,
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
            {bootLoading ? (
              <div className="h-full flex items-center justify-center">
                <Spin size="large" tip="正在连接 MDM 后端加载模型与元数据..." />
              </div>
            ) : (
              <>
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
                    onDataMutated={() => {
                      reloadVersions().catch(() => {});
                    }}
                    explorerFocusRequest={explorerFocusRequest}
                    onConsumeFocusRequest={() => setExplorerFocusRequest(null)}
                    validationRefreshToken={validationRefreshToken}
                  />
                )}
                {navKey === 'modeling' && (
                  <ModelingModule
                    models={models}
                    onUpdateModels={setModels}
                    modelKey={activeModelKey}
                    onSelectModel={handleModelChange}
                    currentVersion={currentVersion}
                    rules={rules}
                    onUpdateRules={setRules}
                    onReloadModels={reloadModels}
                    onReloadVersions={reloadVersions}
                    onReloadRules={reloadRules}
                    onUpdateVersions={setVersions}
                    onUpdateDataMap={setDataMap}
                    dataMap={dataMap}
                    viewMode={modelingViewMode}
                    onViewModeChange={setModelingViewMode}
                    onOpenValidation={handleOpenValidation}
                  />
                )}
                {navKey === 'integration' && (
                  <IntegrationModule
                    models={models}
                    modelKey={activeModelKey}
                    versions={versions}
                    currentVersion={currentVersion}
                    batches={batches}
                    onUpdateBatches={setBatches}
                    subscriptions={subscriptions}
                    onUpdateSubscriptions={setSubscriptions}
                    pushTargets={pushTargets}
                    onUpdatePushTargets={setPushTargets}
                    onReloadIntegration={reloadIntegration}
                    onDataMerged={() => {
                      setValidationRefreshToken((n) => n + 1);
                      reloadVersions().catch(() => {});
                    }}
                  />
                )}
                {navKey === 'version' && (
                  <VersionModule
                    modelKey={activeModelKey}
                    versions={versions}
                    onUpdateVersions={setVersions}
                    flags={flags}
                    onUpdateFlags={setFlags}
                    onReloadVersions={reloadVersions}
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
                <ValidationRunnerDrawer
                  open={validationDrawerOpen}
                  onClose={() => setValidationDrawerOpen(false)}
                  launchRequest={validationLaunchReq}
                  modelMeta={models[validationLaunchReq?.modelKey || activeModelKey]}
                  reports={validationReports}
                  onReportCompleted={handleValidationReportCompleted}
                  onJumpToExplorer={handleJumpToExplorer}
                />
              </>
            )}
          </Content>
        </Layout>
      </Layout>
    </ConfigProvider>
  );
}
