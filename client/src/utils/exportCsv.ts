import { BootstrapPayload, Task } from '../types';
import { formatDurationShort, getElapsedSeconds } from './time';

function sanitizeCsvCell(val: string): string {
  const s = String(val ?? '');
  const safe =
    s.length > 0 && ['=', '+', '-', '@', '\t', '\r'].includes(s.charAt(0))
      ? "'" + s
      : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportTasksToCsv(tasks: Task[], data: BootstrapPayload): void {
  const header = [
    'Title',
    'Status',
    'Priority',
    'Space',
    'List',
    'Assignees',
    'Due Date',
    'Time Tracked',
    'Tags',
    'Description',
  ];
  const lines = [header.join(',')];

  for (const t of tasks) {
    const space = data.spaces.find((s) => s.id === t.spaceId);
    const list = data.lists.find((l) => l.id === t.listId);
    const assignees = t.assigneeIds
      .map((uid) => data.users.find((u) => u.id === uid)?.name || uid)
      .join('; ');
    const trackedSec = (data.timeLogs || [])
      .filter((tl) => tl.taskId === t.id)
      .reduce((acc, tl) => acc + getElapsedSeconds(tl), 0);

    const row = [
      t.title,
      t.status,
      t.priority,
      space?.name || '',
      list?.name || '',
      assignees,
      t.dueDate || '',
      trackedSec > 0 ? formatDurationShort(trackedSec) : '',
      t.tags.join('; '),
      t.description || '',
    ].map(sanitizeCsvCell);
    lines.push(row.join(','));
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gridflow-tasks-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
