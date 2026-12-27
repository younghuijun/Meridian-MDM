import React, { useMemo, useState } from 'react';
import { Button, Checkbox, Empty, Input, Space, Tag, Tooltip, Tree } from 'antd';
import type { DataNode } from 'antd/es/tree';
import {
  LeftOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  RightOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import type { MdmVersion, ModelMeta, SubscriptionView, VersionFlag } from '../../types';
import {
  normalizeSubscription,
  resolveSubscriptionVersion,
  SUBSCRIPTION_FORMAT_META,
  SUBSCRIPTION_OBJECT_META,
} from '../../utils/subscriptionEngine';

interface SubscriptionTreeTransferProps {
  subscriptions: SubscriptionView[];
  models: Record<string, ModelMeta>;
  versions: MdmVersion[];
  flags: VersionFlag[];
  targetKeys: string[];
  onChange: (nextTargetKeys: string[]) => void;
  height?: number;
}

interface BuiltTree {
  treeData: DataNode[];
  leafKeys: string[];
  expandedKeys: string[];
}

function buildSubscriptionHierarchyTree(
  items: SubscriptionView[],
  models: Record<string, ModelMeta>,
  versions: MdmVersion[],
  flags: VersionFlag[],
  keyword: string,
  sidePrefix: 'left' | 'right'
): BuiltTree {
  const kw = keyword.trim().toLowerCase();
  const normalized = items.map((s) => normalizeSubscription(s));

  const filtered = kw
    ? normalized.filter((s) => {
        const modelName = models[s.modelKey]?.cnName || s.modelKey;
        const { bindLabel } = resolveSubscriptionVersion(s, versions, flags);
        const objLabel = SUBSCRIPTION_OBJECT_META[s.objectType].label;
        const fmtLabel = SUBSCRIPTION_FORMAT_META[s.format].cnName;
        const hay = `${s.name} ${s.viewCode} ${s.modelKey} ${modelName} ${bindLabel} ${objLabel} ${fmtLabel}`.toLowerCase();
        return hay.includes(kw);
      })
    : normalized;

  // 三级分组：模型 -> 版本 -> 数据对象 -> 订阅服务
  const modelMap = new Map<
    string,
    {
      label: string;
      versions: Map<
        string,
        {
          label: string;
          objects: Map<string, { label: string; badgeColor: string; subs: typeof filtered }>;
        }
      >;
    }
  >();

  filtered.forEach((s) => {
    const mKey = s.modelKey;
    const mLabel = models[mKey]?.cnName || mKey;
    if (!modelMap.has(mKey)) {
      modelMap.set(mKey, { label: mLabel, versions: new Map() });
    }
    const mNode = modelMap.get(mKey)!;

    const { bindLabel } = resolveSubscriptionVersion(s, versions, flags);
    const vKey = `${mKey}__${bindLabel}`;
    if (!mNode.versions.has(vKey)) {
      mNode.versions.set(vKey, { label: bindLabel, objects: new Map() });
    }
    const vNode = mNode.versions.get(vKey)!;

    const objMeta = SUBSCRIPTION_OBJECT_META[s.objectType];
    const oKey = `${vKey}__${s.objectType}`;
    if (!vNode.objects.has(oKey)) {
      vNode.objects.set(oKey, {
        label: objMeta.label,
        badgeColor: objMeta.badgeColor,
        subs: [],
      });
    }
    vNode.objects.get(oKey)!.subs.push(s);
  });

  const leafKeys: string[] = [];
  const expandedKeys: string[] = [];
  const treeData: DataNode[] = [];

  modelMap.forEach((mVal, mKey) => {
    const mNodeKey = `${sidePrefix}:m:${mKey}`;
    expandedKeys.push(mNodeKey);
    const versionChildren: DataNode[] = [];

    mVal.versions.forEach((vVal, vKey) => {
      const vNodeKey = `${sidePrefix}:v:${vKey}`;
      expandedKeys.push(vNodeKey);
      const objectChildren: DataNode[] = [];

      vVal.objects.forEach((oVal, oKey) => {
        const oNodeKey = `${sidePrefix}:o:${oKey}`;
        expandedKeys.push(oNodeKey);
        const subChildren: DataNode[] = oVal.subs.map((s) => {
          leafKeys.push(s.id);
          const fmtMeta = SUBSCRIPTION_FORMAT_META[s.format];
          return {
            key: s.id,
            isLeaf: true,
            title: (
              <div className="py-0.5 leading-snug">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-medium text-gray-800 break-words">
                    {s.name}
                  </span>
                  {s.status !== 'Active' && (
                    <Tag className="m-0 text-[10px] leading-4 px-1 shrink-0">已禁用</Tag>
                  )}
                </div>
                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                  <Tag color={fmtMeta.tagColor} className="m-0 text-[10px] leading-4 px-1 shrink-0">
                    {fmtMeta.cnName}
                  </Tag>
                  <span className="text-[11px] font-mono text-gray-400 break-all">{s.viewCode}</span>
                </div>
              </div>
            ),
          };
        });

        objectChildren.push({
          key: oNodeKey,
          title: (
            <Space size={4} className="text-xs">
              <Tag color={oVal.badgeColor} className="m-0 text-[10px] leading-4 px-1">
                {oVal.label}
              </Tag>
              <span className="text-gray-400 text-[11px]">({oVal.subs.length})</span>
            </Space>
          ),
          children: subChildren,
        });
      });

      versionChildren.push({
        key: vNodeKey,
        title: <span className="text-xs text-gray-600 font-medium">{vVal.label}</span>,
        children: objectChildren,
      });
    });

    treeData.push({
      key: mNodeKey,
      title: <span className="text-xs font-semibold text-gray-800">{mVal.label}</span>,
      children: versionChildren,
    });
  });

  return { treeData, leafKeys, expandedKeys };
}

export const SubscriptionTreeTransfer: React.FC<SubscriptionTreeTransferProps> = ({
  subscriptions,
  models,
  versions,
  flags,
  targetKeys,
  onChange,
  height = 290,
}) => {
  const [leftSearch, setLeftSearch] = useState('');
  const [rightSearch, setRightSearch] = useState('');
  const [leftChecked, setLeftChecked] = useState<string[]>([]);
  const [rightChecked, setRightChecked] = useState<string[]>([]);
  const [leftExpandedKeys, setLeftExpandedKeys] = useState<string[]>([]);
  const [rightExpandedKeys, setRightExpandedKeys] = useState<string[]>([]);

  const targetSet = useMemo(() => new Set(targetKeys), [targetKeys]);

  const leftSubs = useMemo(
    () => subscriptions.filter((s) => !targetSet.has(s.id)),
    [subscriptions, targetSet]
  );
  const rightSubs = useMemo(
    () => subscriptions.filter((s) => targetSet.has(s.id)),
    [subscriptions, targetSet]
  );

  const leftTree = useMemo(
    () => buildSubscriptionHierarchyTree(leftSubs, models, versions, flags, leftSearch, 'left'),
    [leftSubs, models, versions, flags, leftSearch]
  );
  const rightTree = useMemo(
    () => buildSubscriptionHierarchyTree(rightSubs, models, versions, flags, rightSearch, 'right'),
    [rightSubs, models, versions, flags, rightSearch]
  );

  const leftLeafSet = useMemo(() => new Set(leftTree.leafKeys), [leftTree.leafKeys]);
  const rightLeafSet = useMemo(() => new Set(rightTree.leafKeys), [rightTree.leafKeys]);

  const validLeftChecked = useMemo(
    () => leftChecked.filter((k) => leftLeafSet.has(k)),
    [leftChecked, leftLeafSet]
  );
  const validRightChecked = useMemo(
    () => rightChecked.filter((k) => rightLeafSet.has(k)),
    [rightChecked, rightLeafSet]
  );

  const handleMoveRight = () => {
    if (validLeftChecked.length === 0) return;
    const next = Array.from(new Set([...targetKeys, ...validLeftChecked]));
    onChange(next);
    setLeftChecked([]);
  };

  const handleMoveLeft = () => {
    if (validRightChecked.length === 0) return;
    const removeSet = new Set(validRightChecked);
    const next = targetKeys.filter((k) => !removeSet.has(k));
    onChange(next);
    setRightChecked([]);
  };

  return (
    <div className="flex items-center gap-2.5 w-full">
      {/* 左侧：待选已定义 API（按 模型/版本/数据对象 层级展示） */}
      <div className="flex-1 min-w-0 border border-gray-200 rounded-md bg-white overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-slate-50/70">
          <Checkbox
            indeterminate={
              validLeftChecked.length > 0 && validLeftChecked.length < leftTree.leafKeys.length
            }
            checked={
              leftTree.leafKeys.length > 0 && validLeftChecked.length === leftTree.leafKeys.length
            }
            disabled={leftTree.leafKeys.length === 0}
            onChange={(e) => setLeftChecked(e.target.checked ? [...leftTree.leafKeys] : [])}
          >
            <span className="text-xs text-gray-600">
              {validLeftChecked.length > 0
                ? `${validLeftChecked.length}/${leftSubs.length} 项`
                : `${leftSubs.length} 项`}
            </span>
          </Checkbox>
          <span className="text-xs font-medium text-gray-700">待选订阅 API（模型/版本/对象）</span>
        </div>
        <div className="p-2 border-b border-gray-100 flex items-center gap-1.5">
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined className="text-gray-400" />}
            placeholder="搜索模型、版本、对象或 API 名称"
            value={leftSearch}
            onChange={(e) => setLeftSearch(e.target.value)}
          />
          <Tooltip title={leftExpandedKeys.length > 0 ? '折叠全部' : '展开全部'}>
            <Button
              size="small"
              icon={leftExpandedKeys.length > 0 ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
              disabled={leftTree.expandedKeys.length === 0}
              onClick={() =>
                setLeftExpandedKeys(leftExpandedKeys.length > 0 ? [] : leftTree.expandedKeys)
              }
            />
          </Tooltip>
        </div>
        <div className="overflow-auto p-2" style={{ height }}>
          {leftTree.treeData.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无可授权 API" className="my-8" />
          ) : (
            <Tree
              checkable
              blockNode
              selectable={false}
              expandedKeys={leftSearch.trim() ? leftTree.expandedKeys : leftExpandedKeys}
              onExpand={(keys) => setLeftExpandedKeys(keys.map(String))}
              checkedKeys={validLeftChecked}
              onCheck={(keys) => {
                const arr = (Array.isArray(keys) ? keys : keys.checked).map(String);
                setLeftChecked(arr.filter((k) => leftLeafSet.has(k)));
              }}
              treeData={leftTree.treeData}
            />
          )}
        </div>
      </div>

      {/* 中间穿梭按钮 */}
      <div className="flex flex-col gap-2 shrink-0">
        <Button
          size="small"
          type={validLeftChecked.length > 0 ? 'primary' : 'default'}
          disabled={validLeftChecked.length === 0}
          icon={<RightOutlined />}
          onClick={handleMoveRight}
          title="授权所选 API"
        />
        <Button
          size="small"
          type={validRightChecked.length > 0 ? 'primary' : 'default'}
          disabled={validRightChecked.length === 0}
          icon={<LeftOutlined />}
          onClick={handleMoveLeft}
          title="移除所选 API"
        />
      </div>

      {/* 右侧：已授权 API（按 模型/版本/数据对象 层级展示） */}
      <div className="flex-1 min-w-0 border border-gray-200 rounded-md bg-white overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-slate-50/70">
          <Checkbox
            indeterminate={
              validRightChecked.length > 0 && validRightChecked.length < rightTree.leafKeys.length
            }
            checked={
              rightTree.leafKeys.length > 0 && validRightChecked.length === rightTree.leafKeys.length
            }
            disabled={rightTree.leafKeys.length === 0}
            onChange={(e) => setRightChecked(e.target.checked ? [...rightTree.leafKeys] : [])}
          >
            <span className="text-xs text-gray-600">
              {validRightChecked.length > 0
                ? `${validRightChecked.length}/${rightSubs.length} 项`
                : `${rightSubs.length} 项`}
            </span>
          </Checkbox>
          <span className="text-xs font-medium text-gray-700">已授权 API（模型/版本/对象）</span>
        </div>
        <div className="p-2 border-b border-gray-100 flex items-center gap-1.5">
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined className="text-gray-400" />}
            placeholder="搜索已授权 API"
            value={rightSearch}
            onChange={(e) => setRightSearch(e.target.value)}
          />
          <Tooltip title={rightExpandedKeys.length > 0 ? '折叠全部' : '展开全部'}>
            <Button
              size="small"
              icon={rightExpandedKeys.length > 0 ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
              disabled={rightTree.expandedKeys.length === 0}
              onClick={() =>
                setRightExpandedKeys(rightExpandedKeys.length > 0 ? [] : rightTree.expandedKeys)
              }
            />
          </Tooltip>
        </div>
        <div className="overflow-auto p-2" style={{ height }}>
          {rightTree.treeData.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂未绑定授权 API" className="my-8" />
          ) : (
            <Tree
              checkable
              blockNode
              selectable={false}
              expandedKeys={rightSearch.trim() ? rightTree.expandedKeys : rightExpandedKeys}
              onExpand={(keys) => setRightExpandedKeys(keys.map(String))}
              checkedKeys={validRightChecked}
              onCheck={(keys) => {
                const arr = (Array.isArray(keys) ? keys : keys.checked).map(String);
                setRightChecked(arr.filter((k) => rightLeafSet.has(k)));
              }}
              treeData={rightTree.treeData}
            />
          )}
        </div>
      </div>
    </div>
  );
};
