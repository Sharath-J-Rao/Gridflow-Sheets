import React, { useMemo, useState } from 'react';
import { Clock, Download, X } from 'lucide-react';
import { BootstrapPayload } from '../types';
import { formatDurationShort, getElapsedSeconds } from '../utils/time';
import { Avatar } from './Avatar';

interface TimesheetModalProps {
  data: BootstrapPayload;
  onClose: () => void;
  onSelectTask?: (taskId: string) => void;
}

export const TimesheetModal: React.FC<TimesheetModalProps> = ({
  data,
  onClose,
  onSelectTask,
}) => {
  const [filterUserId, setFilterUserId] = useState<string>('all');
  const [filterSpaceId, setFilterSpaceId] = useState<string>('all');

  const rows = useMemo(() => {
    return (data.timeLogs || [])
      .map((log) => {
        const task = data.tasks.find((t) => t.id === log.taskId);
        const space = task ? data.spaces.find((s) => s.id === task.spaceId) : undefined;
        const list = task ? data.lists.find((l) => l.id === task.listId) : undefined;
        const user = data.users.find((u) => u.id === log.userId);
        const seconds = getElapsedSeconds(log);
        return {
          log,
          task,
          space,
          list,
          user,
          seconds,
        };
      })
      .filter((r) => {
        if (filterUserId !== 'all' && r.log.userId !== filterUserId) return false;
        if (filterSpaceId !== 'all' && r.task?.spaceId !== filterSpaceId) return false;
        return true;
      })
      .sort((a, b) => b.log.createdAt.localeCompare(a.log.createdAt));
  }, [data, filterUserId, filterSpaceId]);

  const userSummaries = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      map.set(r.log.userId, (map.get(r.log.userId) || 0) + r.seconds);
    }
    const maxSec = Math.max(1, ...Array.from(map.values()));
    return data.users
      .filter((u) => filterUserId === 'all' || u.id === filterUserId)
      .map((user) => {
        const totalSeconds = map.get(user.id) || 0;
        return {
          user,
          totalSeconds,
          pct: Math.round((totalSeconds / maxSec) * 100),
        };
      })
      .sort((a, b) => b.totalSeconds - a.totalSeconds);
  }, [data.users, rows, filterUserId]);

  const totalSeconds = useMemo(
    () => rows.reduce((acc, r) => acc + r.seconds, 0),
    [rows]
  );

  const handleExportCsv = () => {
    const header = ['Space', 'List', 'Task', 'User', 'Duration', 'Seconds', 'Note', 'Date'];
    const csvLines = [header.join(',')];
    for (const r of rows) {
      const cells = [
        r.space?.name || '',
        r.list?.name || '',
        r.task?.title || r.log.taskId,
        r.user?.name || r.log.userId,
        formatDurationShort(r.seconds),
        String(r.seconds),
        r.log.note || '',
        r.log.startTime ? r.log.startTime.slice(0, 10) : '',
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
      csvLines.push(cells.join(','));
    }
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `timesheet-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <Clock size={18} className="accent-icon" />
            <div>
              <h3>Timesheet & Workload Report</h3>
              <p className="modal-subtitle">
                Total tracked: <strong>{formatDurationShort(totalSeconds)}</strong> across{' '}
                {rows.length} entries
              </p>
            </div>
          </div>
          <div className="drawer-topbar-actions">
            <button type="button" className="btn-secondary" onClick={handleExportCsv}>
              <Download size={14} />
              <span>Export CSV</span>
            </button>
            <button type="button" className="icon-btn" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {/* Filters */}
          <div className="timesheet-filters">
            <select
              className="filter-select"
              value={filterUserId}
              onChange={(e) => setFilterUserId(e.target.value)}
            >
              <option value="all">All Users</option>
              {data.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>

            <select
              className="filter-select"
              value={filterSpaceId}
              onChange={(e) => setFilterSpaceId(e.target.value)}
            >
              <option value="all">All Spaces</option>
              {data.spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {/* Per-User Workload Summary Cards */}
          <div className="workload-grid">
            {userSummaries.map(({ user, totalSeconds: uSec, pct }) => (
              <div key={user.id} className="workload-card">
                <div className="workload-card-top">
                  <div className="perm-user">
                    <Avatar user={user} size="sm" />
                    <span className="workload-user-name">{user.name}</span>
                  </div>
                  <span className="workload-total">{formatDurationShort(uSec)}</span>
                </div>
                <div className="progress-bar-track">
                  <div
                    className="progress-bar-fill"
                    style={{
                      width: `${uSec > 0 ? Math.max(6, pct) : 0}%`,
                      backgroundColor: user.avatarColor || 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Breakdown Table */}
          <div className="timesheet-table-wrap">
            <table className="timesheet-table">
              <thead>
                <tr>
                  <th>Space</th>
                  <th>List</th>
                  <th>Task</th>
                  <th>User</th>
                  <th>Duration</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted-text" style={{ textAlign: 'center', padding: 16 }}>
                      No time logs match the current filters.
                    </td>
                  </tr>
                ) : (
                  rows.map(({ log, task, space, list, user, seconds }) => (
                    <tr
                      key={log.id}
                      className={task && onSelectTask ? 'clickable-row' : ''}
                      onClick={() => {
                        if (task && onSelectTask) {
                          onSelectTask(task.id);
                          onClose();
                        }
                      }}
                    >
                      <td>{space?.name || '—'}</td>
                      <td>{list?.name || '—'}</td>
                      <td className="timesheet-task-cell">
                        {task?.title || log.taskId}
                        {log.isRunning && <span className="live-dot" title="Running" />}
                      </td>
                      <td>
                        {user ? (
                          <span className="perm-user">
                            <Avatar user={user} size="xs" />
                            <span>{user.name}</span>
                          </span>
                        ) : (
                          log.userId
                        )}
                      </td>
                      <td className="timesheet-dur">{formatDurationShort(seconds)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
