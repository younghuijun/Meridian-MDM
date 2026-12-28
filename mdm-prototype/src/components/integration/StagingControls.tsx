import { Segmented } from 'antd';
import type { StagingRow, StagingRowStatus } from '../../types';

const statuses: [StagingRowStatus, string][] = [
  ['PENDING', '待校验'], ['ERROR', '错误'], ['WARN', '告警'],
  ['VALID', '通过'], ['SKIPPED', '已跳过'], ['MERGED', '已入库'],
];

export function StagingStatusFilter({ rows, value, onChange }: {
  rows: StagingRow[];
  value: string;
  onChange: (value: string) => void;
}) {
  const counts = new Map<StagingRowStatus, number>();
  for (const row of rows) counts.set(row.importStatus, (counts.get(row.importStatus) || 0) + 1);
  const options = statuses
    .filter(([key]) => !['PENDING', 'MERGED'].includes(key) || counts.has(key) || value === key)
    .map(([key, name]) => ({ value: key, label: `${name} ${counts.get(key) || 0}` }));
  return (
    <div className="max-w-full overflow-x-auto">
      <Segmented value={value} onChange={onChange} options={[{ value: 'ALL', label: `全部 ${rows.length}` }, ...options]} />
    </div>
  );
}

export function StagingMember({ row }: { row: StagingRow }) {
  return (
    <div>
      <div className="truncate" title={row.name}>{row.name || '未填写名称'}</div>
      <div className="truncate font-mono text-xs text-gray-500" title={row.code}>{row.code || '未填写编码'}</div>
    </div>
  );
}

export function StagingFeedback({ row }: { row: StagingRow }) {
  const { errorMessages, warningMessages, diffPreview = [], autoFillChanges = [] } = row;
  const first = errorMessages[0] || warningMessages[0];
  const count = errorMessages.length + warningMessages.length;
  if (!count && !diffPreview.length && !autoFillChanges.length) return <span>—</span>;
  return (
    <details className="text-xs break-words">
      <summary className="cursor-pointer">
        {[count && `问题 ${count}`, diffPreview.length && `变更 ${diffPreview.length}`,
          autoFillChanges.length && `清洗 ${autoFillChanges.length}`].filter(Boolean).join(' · ')}
        {first && <span className="block truncate text-gray-600" title={first}>{first}</span>}
      </summary>
      {errorMessages.map((m, i) => <div key={i} className="text-red-700">错误：{m}</div>)}
      {warningMessages.map((m, i) => <div key={i} className="text-amber-700">告警：{m}</div>)}
      {diffPreview.map((d) => (
        <div key={d.field}>{d.label}：<span className="diff-old">{String(d.oldValue ?? '')}</span>
          {' → '}<span className="diff-new">{String(d.newValue ?? '')}</span>
        </div>
      ))}
      {autoFillChanges.map((c, i) => (
        <div key={i}>{c.field}：{String(c.oldValue ?? '')} → {String(c.newValue ?? '')}（{c.ruleName}）</div>
      ))}
    </details>
  );
}
