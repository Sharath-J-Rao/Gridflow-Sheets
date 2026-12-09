import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  Clock,
  Columns,
  Command,
  Database,
  Download,
  FileSpreadsheet,
  Kanban,
  List as ListIcon,
  Loader2,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Share2,
  Square,
  Sun,
  Tag,
} from 'lucide-react';
import { SaveStatus } from '../hooks/useWorkspace';
import { safeStorage } from '../utils/storage';
import { formatClock, getElapsedSeconds } from '../utils/time';
import {
  AccessLevel,
  BootstrapPayload,
  EntityType,
  FilterState,
  GroupBy,
  NavSelection,
  QuickFilter,
  ViewMode,
} from '../types';
import {
  accessLevelBadgeClass,
  accessLevelLabel,
  canEdit,
  canFullEdit,
} from '../utils/permissions';

interface HeaderProps {
  data: BootstrapPayload;
  selection: NavSelection;
  viewMode: ViewMode;
  onChangeView: (v: ViewMode) => void;
  filters: FilterState;
  onChangeFilters: (f: FilterState) => void;
  currentAccess: AccessLevel | null;
  canCreateTaskInView: boolean;
  onOpenNewTask: () => void;
  onOpenShareCurrent: (entityType: EntityType, entityId: string, name: string) => void;
  backendModeLabel: string;
  onOpenBackendSettings: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onStopTimer: (timeLogId: string) => Promise<void>;
  onOpenTask: (taskId: string) => void;
  onOpenStatuses: () => void;
  onOpenColumns: () => void;
  onOpenTimesheet: () => void;
  onToggleMobileSidebar: () => void;
  saveStatus: SaveStatus;
  isRefreshing: boolean;
  onOpenCommandPalette: () => void;
  onExportCsv: () => void;
  onOpenImportSheet: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  data,
  selection,
  viewMode,
  onChangeView,
  filters,
  onChangeFilters,
  currentAccess,
  canCreateTaskInView,
  onOpenNewTask,
  onOpenShareCurrent,
  backendModeLabel,
  onOpenBackendSettings,
  theme,
  onToggleTheme,
  onStopTimer,
  onOpenTask,
  onOpenStatuses,
  onOpenColumns,
  onOpenTimesheet,
  onToggleMobileSidebar,
  saveStatus,
  isRefreshing,
  onOpenCommandPalette,
  onExportCsv,
  onOpenImportSheet,
}) => {
  const notifKey = `gridflow_notif_seen_${data.currentUser.id}`;
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifSeenAt, setNotifSeenAt] = useState<string>(
    () => safeStorage.getItem(notifKey) || ''
  );

  useEffect(() => {
    setNotifSeenAt(safeStorage.getItem(notifKey) || '');
  }, [notifKey]);

  useEffect(() => {
    if (!notifOpen) return;
    const close = () => setNotifOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [notifOpen]);

  const notifications = React.useMemo(() => {
    const me = data.currentUser;
    const mentionNeedle = `@${me.name.toLowerCase()}`;
    const firstWordNeedle = `@${me.name.split(' ')[0].toLowerCase()}`;
    const items: {
      id: string;
      taskId: string;
      title: string;
      subtitle: string;
      time: string;
    }[] = [];

    for (const c of data.comments) {
      if (c.userId === me.id) continue;
      const lower = c.content.toLowerCase();
      if (lower.includes(mentionNeedle) || lower.includes(firstWordNeedle)) {
        const task = data.tasks.find((t) => t.id === c.taskId);
        const author = data.users.find((u) => u.id === c.userId);
        if (task) {
          items.push({
            id: `m-${c.id}`,
            taskId: task.id,
            title: `${author?.name || 'Someone'} mentioned you in "${task.title}"`,
            subtitle: c.content.slice(0, 80),
            time: c.createdAt,
          });
        }
      }
    }

    for (const t of data.tasks) {
      if (t.assigneeIds.includes(me.id) && t.creatorId !== me.id) {
        items.push({
          id: `a-${t.id}`,
          taskId: t.id,
          title: `Assigned to you: ${t.title}`,
          subtitle: t.status,
          time: t.updatedAt || t.createdAt,
        });
      }
    }

    return items.sort((a, b) => b.time.localeCompare(a.time)).slice(0, 20);
  }, [data]);

  const unreadCount = notifications.filter(
    (n) => !notifSeenAt || n.time > notifSeenAt
  ).length;

  const markAllRead = () => {
    const now = new Date().toISOString();
    safeStorage.setItem(notifKey, now);
    setNotifSeenAt(now);
  };
  const activeTimer = (data.timeLogs || []).find(
    (tl) => tl.userId === data.currentUser.id && tl.isRunning
  );
  const activeTimerTask = activeTimer
    ? data.tasks.find((t) => t.id === activeTimer.taskId)
    : null;
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!activeTimer) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeTimer?.id, activeTimer?.startTime]);
  const getBreadcrumb = (): {
    parts: string[];
    shareTarget: { type: EntityType; id: string; name: string } | null;
  } => {
    if (selection.type === 'everything') {
      return { parts: ['Everything'], shareTarget: null };
    }
    if (selection.type === 'assigned') {
      return { parts: ['Assigned to me'], shareTarget: null };
    }
    const space = data.spaces.find((s) => s.id === selection.spaceId);
    if (selection.type === 'space') {
      return {
        parts: [space?.name || 'Space'],
        shareTarget: space ? { type: 'space', id: space.id, name: space.name } : null,
      };
    }
    if (selection.type === 'folder') {
      const folder = data.folders.find((f) => f.id === selection.folderId);
      return {
        parts: [space?.name || 'Space', folder?.name || 'Folder'],
        shareTarget: folder ? { type: 'folder', id: folder.id, name: folder.name } : null,
      };
    }
    const folder = selection.folderId
      ? data.folders.find((f) => f.id === selection.folderId)
      : null;
    const list = data.lists.find((l) => l.id === selection.listId);
    const parts = [space?.name || 'Space'];
    if (folder) parts.push(folder.name);
    parts.push(list?.name || 'List');
    return {
      parts,
      shareTarget: list ? { type: 'list', id: list.id, name: list.name } : null,
    };
  };

  const { parts, shareTarget } = getBreadcrumb();

  return (
    <header className="top-header">
      {/* Row 1: Breadcrumb + Access Badge + View Switcher + Backend Pill */}
      <div className="header-top-row">
        <div className="header-left">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={onToggleMobileSidebar}
            aria-label="Toggle sidebar"
            title="Toggle navigation"
          >
            <Menu size={18} />
          </button>
          <nav className="breadcrumb" aria-label="Breadcrumb">
            {parts.map((part, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && <span className="breadcrumb-sep">/</span>}
                <span
                  className={
                    idx === parts.length - 1 ? 'breadcrumb-current' : 'breadcrumb-parent'
                  }
                >
                  {part}
                </span>
              </React.Fragment>
            ))}
          </nav>

          {currentAccess && (
            <span
              className={`access-badge ${accessLevelBadgeClass(currentAccess)}`}
              title={`Your effective permission here: ${accessLevelLabel(currentAccess)}`}
            >
              {accessLevelLabel(currentAccess)}
            </span>
          )}

          {shareTarget && canFullEdit(currentAccess) && (
            <button
              className="btn-ghost-sm"
              onClick={() =>
                onOpenShareCurrent(shareTarget.type, shareTarget.id, shareTarget.name)
              }
              title="Manage permissions"
            >
              <Share2 size={13} />
              <span>Share</span>
            </button>
          )}
        </div>

        <div className="header-right">
          {/* Background Save / Sync Indicator */}
          {(saveStatus !== 'idle' || isRefreshing) && (
            <span
              className={`save-status-pill save-${saveStatus !== 'idle' ? saveStatus : 'refreshing'}`}
              title={
                saveStatus === 'saving'
                  ? 'Saving changes to Google Sheets...'
                  : saveStatus === 'saved'
                  ? 'All changes saved to Google Sheets'
                  : saveStatus === 'error'
                  ? 'Could not sync last change'
                  : 'Refreshing workspace in background...'
              }
            >
              {saveStatus === 'saving' || (saveStatus === 'idle' && isRefreshing) ? (
                <Loader2 size={12} className="spin-icon" />
              ) : saveStatus === 'saved' ? (
                <Check size={12} />
              ) : (
                <AlertCircle size={12} />
              )}
              <span>
                {saveStatus === 'saving'
                  ? 'Saving...'
                  : saveStatus === 'saved'
                  ? 'Saved'
                  : saveStatus === 'error'
                  ? 'Sync error'
                  : 'Syncing...'}
              </span>
            </span>
          )}

          {/* Command Palette Trigger */}
          <button
            type="button"
            className="btn-ghost-sm cmd-trigger-btn"
            onClick={onOpenCommandPalette}
            title="Command Palette (Ctrl+K / Cmd+K)"
          >
            <Command size={13} />
            <span>Ctrl+K</span>
          </button>

          {/* Mentions & Assignments Bell */}
          <div className="notif-wrap" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn-ghost-sm notif-btn"
              onClick={() => setNotifOpen((v) => !v)}
              title="Mentions & Assignments"
              aria-label="Notifications"
            >
              <Bell size={14} />
              {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
            </button>
            {notifOpen && (
              <div className="notif-popover" onClick={(e) => e.stopPropagation()}>
                <div className="notif-header">
                  <span>Mentions & Assigned</span>
                  {unreadCount > 0 && (
                    <button type="button" className="btn-link-sm" onClick={markAllRead}>
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="notif-list">
                  {notifications.length === 0 ? (
                    <div className="notif-empty">No mentions or assignments yet.</div>
                  ) : (
                    notifications.map((n) => {
                      const isUnread = !notifSeenAt || n.time > notifSeenAt;
                      return (
                        <button
                          key={n.id}
                          type="button"
                          className={`notif-item ${isUnread ? 'unread' : ''}`}
                          onClick={() => {
                            setNotifOpen(false);
                            onOpenTask(n.taskId);
                          }}
                        >
                          <div className="notif-item-title">{n.title}</div>
                          <div className="notif-item-sub">{n.subtitle}</div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* View Tabs: ONLY List and Board */}
          <div className="view-tabs" role="tablist" aria-label="Views">
            <button
              role="tab"
              aria-selected={viewMode === 'list'}
              className={`view-tab ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => onChangeView('list')}
            >
              <ListIcon size={14} />
              <span>List</span>
            </button>
            <button
              role="tab"
              aria-selected={viewMode === 'board'}
              className={`view-tab ${viewMode === 'board' ? 'active' : ''}`}
              onClick={() => onChangeView('board')}
            >
              <Kanban size={14} />
              <span>Board</span>
            </button>
          </div>

          {/* Active Per-User Running Timer Pill */}
          {activeTimer && (
            <div className="active-timer-pill" title="Your running timer">
              <button
                type="button"
                className="active-timer-link"
                onClick={() => onOpenTask(activeTimer.taskId)}
              >
                <span className="timer-dot" />
                <Clock size={13} />
                <span className="timer-clock">
                  {formatClock(getElapsedSeconds(activeTimer, nowMs))}
                </span>
                <span className="timer-task-name">
                  {activeTimerTask?.title || 'Task'}
                </span>
              </button>
              <button
                type="button"
                className="active-timer-stop"
                onClick={() => onStopTimer(activeTimer.id)}
                title="Stop timer"
              >
                <Square size={11} />
              </button>
            </div>
          )}

          {/* Timesheet Report */}
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={onOpenTimesheet}
            title="View Timesheet & Workload Report"
          >
            <Clock size={13} />
            <span>Timesheet</span>
          </button>

          {/* Google Sheets / Apps Script Status Pill + Settings */}
          <button
            className="backend-pill"
            onClick={onOpenBackendSettings}
            title="Configure Local Demo Backend or Google Sheets / Apps Script"
          >
            <Database size={13} />
            <span>{backendModeLabel}</span>
            <Settings size={13} className="muted-icon" />
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            className="theme-toggle-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </div>

      {/* Row 2: Filter Bar + Group By + Add Task */}
      <div className="header-filter-row">
        <div className="filter-controls">
          <div className="search-box">
            <Search size={14} className="muted-icon" />
            <input
              id="global-task-search"
              type="text"
              placeholder="Search tasks, tags... (Press /)"
              value={filters.search}
              onChange={(e) =>
                onChangeFilters({ ...filters, search: e.target.value })
              }
            />
          </div>

          <select
            className="filter-select"
            aria-label="Filter by priority"
            value={filters.priority}
            onChange={(e) =>
              onChangeFilters({ ...filters, priority: e.target.value })
            }
          >
            <option value="all">Priority: All</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
            <option value="none">None</option>
          </select>

          <select
            className="filter-select"
            aria-label="Filter by assignee"
            value={filters.assigneeId}
            onChange={(e) =>
              onChangeFilters({ ...filters, assigneeId: e.target.value })
            }
          >
            <option value="all">Assignee: All</option>
            <option value="unassigned">Unassigned</option>
            {data.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>

          <div className="group-by-wrap">
            <span className="group-by-label">Group by:</span>
            <select
              className="filter-select"
              aria-label="Group by"
              value={filters.groupBy}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  groupBy: e.target.value as GroupBy,
                })
              }
            >
              <option value="status">Status</option>
              <option value="priority">Priority</option>
              <option value="assignee">Assignee</option>
            </select>
          </div>

          <button
            type="button"
            className="btn-ghost-sm"
            onClick={onOpenStatuses}
            title="Add, edit, or remove status tags"
          >
            <Tag size={13} />
            <span>Statuses</span>
          </button>

          <button
            type="button"
            className="btn-ghost-sm"
            onClick={onOpenColumns}
            title="Customize columns & add custom fields"
          >
            <Columns size={13} />
            <span>Columns</span>
          </button>

          <button
            type="button"
            className="btn-ghost-sm"
            onClick={onExportCsv}
            title="Export filtered tasks to CSV"
          >
            <Download size={13} />
            <span>Export CSV</span>
          </button>

          {canCreateTaskInView && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={onOpenImportSheet}
              title="Import tasks from another Google Sheet"
            >
              <FileSpreadsheet size={13} />
              <span>Import Sheet</span>
            </button>
          )}

          <div className="quick-filter-chips" role="group" aria-label="Quick filters">
            {(
              [
                { id: 'due_today', label: 'Due Today' },
                { id: 'overdue', label: 'Overdue' },
                { id: 'blocked', label: 'Blocked' },
                { id: 'high_urgent', label: 'High / Urgent' },
                { id: 'my_tasks', label: 'My Tasks' },
              ] as { id: QuickFilter; label: string }[]
            ).map((chip) => {
              const active = (filters.quickFilter || 'none') === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  className={`quick-chip ${active ? 'active' : ''}`}
                  onClick={() =>
                    onChangeFilters({
                      ...filters,
                      quickFilter: active ? 'none' : chip.id,
                    })
                  }
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>

        <button
          className="btn-primary"
          disabled={!canCreateTaskInView}
          title={
            canCreateTaskInView
              ? 'Create a new task'
              : canEdit(currentAccess)
              ? 'No writable list in current view'
              : 'You need Edit or Full Edit permission to create tasks'
          }
          onClick={onOpenNewTask}
        >
          <Plus size={15} />
          <span>Add Task</span>
        </button>
      </div>
    </header>
  );
};
