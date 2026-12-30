import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  Empty,
  Input,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  CaretDownOutlined,
  CaretRightOutlined,
  DatabaseOutlined,
  DoubleLeftOutlined,
  DoubleRightOutlined,
  FolderOpenOutlined,
  LeftOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  RightOutlined,
  SearchOutlined,
  TagOutlined,
} from '@ant-design/icons';
import type { MdmVersion, ModelMeta, SubscriptionView } from '../../types';

const { Text } = Typography;

const OBJECT_TYPE_META: Record<string, { label: string; color: string }> = {
  ENTITY: { label: '实体成员', color: 'blue' },
  HIERARCHY: { label: '派生层级', color: 'purple' },
  COLLECTION: { label: '集合视图', color: 'orange' },
};

export interface SubscriptionTreeTransferProps {
  subscriptions: SubscriptionView[];
  models: Record<string, ModelMeta>;
  versions: MdmVersion[];
  value?: string[];
  onChange?: (nextIds: string[]) => void;
}

interface ObjGroup {
  key: string;
  objectType: string;
  label: string;
  color: string;
  items: SubscriptionView[];
  allIds: string[];
}

interface VersionGroup {
  key: string;
  label: string;
  objects: ObjGroup[];
  allIds: string[];
}

interface ModelGroup {
  key: string;
  label: string;
  versions: VersionGroup[];
  allIds: string[];
}

function buildHierarchy(
  items: SubscriptionView[],
  models: Record<string, ModelMeta>,
  versions: MdmVersion[]
): ModelGroup[] {
  const modelMap = new Map<string, Map<string, Map<string, SubscriptionView[]>>>();

  items.forEach((sub) => {
    const mKey = sub.modelKey;
    const vLabel =
      sub.versionBindMode === 'VERSION'
        ? `版本: ${versions.find((v) => v.id === sub.versionId)?.name || sub.versionId || '未指定'}`
        : `标记: ${sub.versionFlag || 'Current'}`;
    const objType = sub.objectType || 'ENTITY';

    if (!modelMap.has(mKey)) modelMap.set(mKey, new Map());
    const vMap = modelMap.get(mKey)!;
    if (!vMap.has(vLabel)) vMap.set(vLabel, new Map());
    const oMap = vMap.get(vLabel)!;
    if (!oMap.has(objType)) oMap.set(objType, []);
    oMap.get(objType)!.push(sub);
  });

  const result: ModelGroup[] = [];
  modelMap.forEach((vMap, mKey) => {
    const mMeta = models[mKey];
    const mLabel = mMeta ? `${mMeta.cnName} (${mKey})` : mKey;
    const versionGroups: VersionGroup[] = [];
    const modelIds: string[] = [];

    vMap.forEach((oMap, vLabel) => {
      const objGroups: ObjGroup[] = [];
      const verIds: string[] = [];

      (['ENTITY', 'HIERARCHY', 'COLLECTION'] as const).forEach((ot) => {
        const list = oMap.get(ot);
        if (!list || list.length === 0) return;
        const meta = OBJECT_TYPE_META[ot] || { label: ot, color: 'default' };
        const ids = list.map((s) => s.id);
        verIds.push(...ids);
        objGroups.push({
          key: `${mKey}::${vLabel}::${ot}`,
          objectType: ot,
          label: meta.label,
          color: meta.color,
          items: list,
          allIds: ids,
        });
      });

      modelIds.push(...verIds);
      versionGroups.push({
        key: `${mKey}::${vLabel}`,
        label: vLabel,
        objects: objGroups,
        allIds: verIds,
      });
    });

    result.push({
      key: mKey,
      label: mLabel,
      versions: versionGroups,
      allIds: modelIds,
    });
  });

  return result;
}

function collectAllGroupKeys(groups: ModelGroup[]): string[] {
  const keys: string[] = [];
  groups.forEach((mg) => {
    keys.push(mg.key);
    mg.versions.forEach((vg) => {
      keys.push(vg.key);
      vg.objects.forEach((og) => keys.push(og.key));
    });
  });
  return keys;
}

const TreePane: React.FC<{
  title: string;
  count: number;
  items: SubscriptionView[];
  models: Record<string, ModelMeta>;
  versions: MdmVersion[];
  checkedIds: Set<string>;
  onToggleIds: (ids: string[], checked: boolean) => void;
  search: string;
  onSearch: (v: string) => void;
  emptyText: string;
}> = ({
  title,
  count,
  items,
  models,
  versions,
  checkedIds,
  onToggleIds,
  search,
  onSearch,
  emptyText,
}) => {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.viewCode.toLowerCase().includes(q) ||
        s.modelKey.toLowerCase().includes(q)
    );
  }, [items, search]);

  const groups = useMemo(
    () => buildHierarchy(filtered, models, versions),
    [filtered, models, versions]
  );

  const allGroupKeys = useMemo(() => collectAllGroupKeys(groups), [groups]);

  useEffect(() => {
    if (search.trim()) {
      setExpandedKeys(new Set(allGroupKeys));
    } else {
      setExpandedKeys(new Set());
    }
  }, [search, allGroupKeys]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const isAllExpanded = allGroupKeys.length > 0 && expandedKeys.size >= allGroupKeys.length;
  const allFilteredIds = filtered.map((s) => s.id);
  const checkedCount = allFilteredIds.filter((id) => checkedIds.has(id)).length;
  const allChecked = allFilteredIds.length > 0 && checkedCount === allFilteredIds.length;
  const indeterminate = checkedCount > 0 && checkedCount < allFilteredIds.length;

  const renderGroupCheck = (ids: string[]) => {
    const cnt = ids.filter((id) => checkedIds.has(id)).length;
    return {
      checked: ids.length > 0 && cnt === ids.length,
      indeterminate: cnt > 0 && cnt < ids.length,
    };
  };

  return (
    <div className="flex-1 min-w-0 border border-slate-200 rounded-lg bg-white flex flex-col overflow-hidden">
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
        <Checkbox
          checked={allChecked}
          indeterminate={indeterminate}
          disabled={allFilteredIds.length === 0}
          onChange={(e) => onToggleIds(allFilteredIds, e.target.checked)}
        >
          <span className="text-xs font-medium text-slate-700">{title}</span>
        </Checkbox>
        <Space size={6}>
          {allGroupKeys.length > 0 && (
            <Tooltip title={isAllExpanded ? '全部折叠' : '全部展开'}>
              <Button
                type="text"
                size="small"
                icon={isAllExpanded ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
                onClick={() =>
                  setExpandedKeys(isAllExpanded ? new Set() : new Set(allGroupKeys))
                }
                className="!px-1 !h-5 text-slate-500"
              />
            </Tooltip>
          )}
          <Text type="secondary" className="text-xs">
            {checkedCount > 0 ? `${checkedCount}/${count}` : `${count} 项`}
          </Text>
        </Space>
      </div>
      <div className="p-2 border-b border-slate-100">
        <Input
          size="small"
          allowClear
          prefix={<SearchOutlined className="text-slate-400" />}
          placeholder="搜索订阅名称或编码..."
          value={search}
          onChange={(e) => onSearch(e.target.value)}
        />
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5" style={{ height: 340 }}>
        {groups.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
          </div>
        ) : (
          groups.map((mg) => {
            const mCheck = renderGroupCheck(mg.allIds);
            const mExpanded = expandedKeys.has(mg.key);
            return (
              <div key={mg.key} className="border border-slate-100 rounded bg-slate-50/40">
                <div className="px-2 py-1.5 flex items-center justify-between gap-1 bg-slate-100/70 rounded-t">
                  <div className="flex items-center gap-1 min-w-0 flex-1">
                    <span
                      onClick={() => toggleExpand(mg.key)}
                      className="cursor-pointer text-slate-400 hover:text-slate-700 px-0.5 flex items-center"
                    >
                      {mExpanded ? <CaretDownOutlined className="text-[10px]" /> : <CaretRightOutlined className="text-[10px]" />}
                    </span>
                    <Checkbox
                      checked={mCheck.checked}
                      indeterminate={mCheck.indeterminate}
                      onChange={(e) => onToggleIds(mg.allIds, e.target.checked)}
                    >
                      <span className="text-xs font-semibold text-slate-800">
                        <DatabaseOutlined className="mr-1 text-blue-500" />
                        {mg.label}
                      </span>
                    </Checkbox>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">{mg.allIds.length}</span>
                </div>
                {mExpanded && (
                  <div className="pl-3 pr-1.5 py-1 space-y-1">
                    {mg.versions.map((vg) => {
                      const vCheck = renderGroupCheck(vg.allIds);
                      const vExpanded = expandedKeys.has(vg.key);
                      return (
                        <div key={vg.key} className="space-y-1">
                          <div className="flex items-center justify-between gap-1 py-0.5">
                            <div className="flex items-center gap-1 min-w-0 flex-1">
                              <span
                                onClick={() => toggleExpand(vg.key)}
                                className="cursor-pointer text-slate-400 hover:text-slate-700 px-0.5 flex items-center"
                              >
                                {vExpanded ? <CaretDownOutlined className="text-[10px]" /> : <CaretRightOutlined className="text-[10px]" />}
                              </span>
                              <Checkbox
                                checked={vCheck.checked}
                                indeterminate={vCheck.indeterminate}
                                onChange={(e) => onToggleIds(vg.allIds, e.target.checked)}
                              >
                                <span className="text-[11px] font-medium text-slate-600">
                                  <TagOutlined className="mr-1 text-emerald-600" />
                                  {vg.label}
                                </span>
                              </Checkbox>
                            </div>
                            <span className="text-[11px] text-slate-400 shrink-0">{vg.allIds.length}</span>
                          </div>
                          {vExpanded && (
                            <div className="pl-4 space-y-1">
                              {vg.objects.map((og) => {
                                const oCheck = renderGroupCheck(og.allIds);
                                const oExpanded = expandedKeys.has(og.key);
                                return (
                                  <div key={og.key} className="space-y-0.5">
                                    <div className="flex items-center justify-between gap-1 py-0.5">
                                      <div className="flex items-center gap-1 min-w-0 flex-1">
                                        <span
                                          onClick={() => toggleExpand(og.key)}
                                          className="cursor-pointer text-slate-400 hover:text-slate-700 px-0.5 flex items-center"
                                        >
                                          {oExpanded ? <CaretDownOutlined className="text-[10px]" /> : <CaretRightOutlined className="text-[10px]" />}
                                        </span>
                                        <Checkbox
                                          checked={oCheck.checked}
                                          indeterminate={oCheck.indeterminate}
                                          onChange={(e) => onToggleIds(og.allIds, e.target.checked)}
                                        >
                                          <Space size={4}>
                                            <FolderOpenOutlined className="text-slate-400 text-[11px]" />
                                            <Tag color={og.color} className="!m-0 !text-[10px] !leading-4 !px-1">
                                              {og.label}
                                            </Tag>
                                          </Space>
                                        </Checkbox>
                                      </div>
                                      <span className="text-[11px] text-slate-400 shrink-0">{og.allIds.length}</span>
                                    </div>
                                    {oExpanded && (
                                      <div className="pl-4 space-y-1 pt-0.5">
                                        {og.items.map((sub) => {
                                          const checked = checkedIds.has(sub.id);
                                          return (
                                            <div
                                              key={sub.id}
                                              onClick={() => onToggleIds([sub.id], !checked)}
                                              className={`px-2 py-1.5 rounded cursor-pointer flex items-start gap-2 transition-colors ${
                                                checked ? 'bg-blue-50 border border-blue-200' : 'hover:bg-slate-100/80 border border-transparent'
                                              }`}
                                            >
                                              <Checkbox
                                                checked={checked}
                                                onClick={(e) => e.stopPropagation()}
                                                onChange={(e) => onToggleIds([sub.id], e.target.checked)}
                                                className="mt-0.5"
                                              />
                                              <div className="min-w-0 flex-1 leading-snug">
                                                <div className="text-xs font-medium text-slate-800 break-words">
                                                  {sub.name}
                                                </div>
                                                <div className="text-[11px] font-mono text-slate-500 break-all mt-0.5">
                                                  {sub.viewCode}
                                                </div>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export const SubscriptionTreeTransfer: React.FC<SubscriptionTreeTransferProps> = ({
  subscriptions,
  models,
  versions,
  value = [],
  onChange,
}) => {
  const [leftSearch, setLeftSearch] = useState('');
  const [rightSearch, setRightSearch] = useState('');
  const [leftChecked, setLeftChecked] = useState<Set<string>>(new Set());
  const [rightChecked, setRightChecked] = useState<Set<string>>(new Set());

  const selectedSet = useMemo(() => new Set(value), [value]);
  const availableItems = useMemo(
    () => subscriptions.filter((s) => !selectedSet.has(s.id)),
    [subscriptions, selectedSet]
  );
  const authorizedItems = useMemo(
    () => subscriptions.filter((s) => selectedSet.has(s.id)),
    [subscriptions, selectedSet]
  );

  const toggleLeft = (ids: string[], checked: boolean) => {
    setLeftChecked((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next;
    });
  };

  const toggleRight = (ids: string[], checked: boolean) => {
    setRightChecked((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next;
    });
  };

  const moveRight = () => {
    if (leftChecked.size === 0) return;
    const next = Array.from(new Set([...value, ...Array.from(leftChecked)]));
    setLeftChecked(new Set());
    onChange?.(next);
  };

  const moveLeft = () => {
    if (rightChecked.size === 0) return;
    const next = value.filter((id) => !rightChecked.has(id));
    setRightChecked(new Set());
    onChange?.(next);
  };

  const moveAllRight = () => {
    setLeftChecked(new Set());
    onChange?.(subscriptions.map((s) => s.id));
  };

  const moveAllLeft = () => {
    setRightChecked(new Set());
    onChange?.([]);
  };

  return (
    <div className="flex items-stretch gap-2.5">
      <TreePane
        title="可选订阅服务 API"
        count={availableItems.length}
        items={availableItems}
        models={models}
        versions={versions}
        checkedIds={leftChecked}
        onToggleIds={toggleLeft}
        search={leftSearch}
        onSearch={setLeftSearch}
        emptyText="无可选订阅服务"
      />
      <div className="flex flex-col justify-center gap-2 shrink-0">
        <Button
          size="small"
          type="primary"
          icon={<RightOutlined />}
          disabled={leftChecked.size === 0}
          onClick={moveRight}
          title="授权所选"
        />
        <Button
          size="small"
          icon={<LeftOutlined />}
          disabled={rightChecked.size === 0}
          onClick={moveLeft}
          title="移除所选"
        />
        <Button
          size="small"
          icon={<DoubleRightOutlined />}
          disabled={availableItems.length === 0}
          onClick={moveAllRight}
          title="全部授权"
        />
        <Button
          size="small"
          icon={<DoubleLeftOutlined />}
          disabled={authorizedItems.length === 0}
          onClick={moveAllLeft}
          title="全部移除"
        />
      </div>
      <TreePane
        title="已授权订阅服务 API"
        count={authorizedItems.length}
        items={authorizedItems}
        models={models}
        versions={versions}
        checkedIds={rightChecked}
        onToggleIds={toggleRight}
        search={rightSearch}
        onSearch={setRightSearch}
        emptyText="暂未授权任何订阅服务"
      />
    </div>
  );
};
