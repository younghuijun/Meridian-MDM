import React, { useMemo } from 'react';
import { Button, Dropdown, Modal, Tree } from 'antd';
import type { MenuProps } from 'antd';
import { BranchesOutlined, DatabaseOutlined, MoreOutlined, TableOutlined } from '@ant-design/icons';
import type { EntityMeta } from '../types';

interface DirectoryProps {
  entities: EntityMeta[];
  selected: string;
  onSelect: (key: string) => void;
}

export function EntityDirectory({ entities, selected, onSelect }: DirectoryProps) {
  const groups = useMemo(() => {
    const groups = [
      { key: 'group-main', type: 'Main', label: '主实体', icon: <DatabaseOutlined /> },
      { key: 'group-extend', type: 'Extend', label: '扩展实体', icon: <BranchesOutlined /> },
      { key: 'group-domain', type: 'Domain', label: '字典', icon: <TableOutlined /> },
    ];
    return groups.map(({ key, type, label, icon }) => {
      const children = entities.filter((e) => e.entityType === type).map((e) => ({
        key: e.key,
        title: <span title={e.cnName || e.name}>{(e.cnName || e.name).split(' (')[0]}</span>,
        icon,
      }));
      return {
        key, children, selectable: false,
        title: <span className="font-medium text-xs text-gray-600">{label} ({children.length})</span>,
      };
    }).filter((group) => group.children.length > 0);
  }, [entities]);
  return (
    <Tree
      showIcon
      defaultExpandAll
      treeData={groups}
      selectedKeys={[selected]}
      onSelect={([key]) => { if (key != null) onSelect(String(key)); }}
    />
  );
}

export function MoreActions({ items, label = '更多操作' }: { items: MenuProps['items']; label?: string }) {
  return (
    <Dropdown trigger={['click']} menu={{ items }}>
      <Button type="text" size="small" aria-label={label} title="更多操作" icon={<MoreOutlined />} />
    </Dropdown>
  );
}

export function confirmRemoval(title: string, content: string, onOk: () => void) {
  Modal.confirm({
    title, content, onOk,
    okText: '删除', cancelText: '取消', okButtonProps: { danger: true },
  });
}

interface SectionProps {
  title: React.ReactNode;
  extra?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function FormSection({ title, extra, children, className = '' }: SectionProps) {
  return (
    <section className={`mdm-form-section ${className}`}>
      <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
        <h3 className="m-0 text-sm font-semibold break-all">{title}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}
