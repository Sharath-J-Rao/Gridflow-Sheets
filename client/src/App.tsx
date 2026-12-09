import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AccessLevel,
  ColumnDef,
  EntityType,
  FilterState,
  NavSelection,
  TaskPriority,
  ViewMode,
} from './types';
import { canEdit } from './utils/permissions';
import { isOverdue, PRIORITY_CONFIG, PRIORITY_ORDER } from './utils/constants';
import { getAvailableStatuses } from './utils/grouping';
import { exportTasksToCsv } from './utils/exportCsv';
import { safeStorage } from './utils/storage';
import { useWorkspace } from './hooks/useWorkspace';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { ListView } from './components/ListView';
import { BoardView } from './components/BoardView';
import { TaskDetailModal } from './components/TaskDetailModal';
import { ShareModal } from './components/ShareModal';
import { MembersModal } from './components/MembersModal';
import { BackendSettingsModal } from './components/BackendSettingsModal';
import { CreateEntityModal, CreateModalKind } from './components/CreateEntityModal';
import { StatusManagerModal } from './components/StatusManagerModal';
import { ColumnsModal } from './components/ColumnsModal';
import { TimesheetModal } from './components/TimesheetModal';
import { CommandPalette } from './components/CommandPalette';
import { ImportSheetModal } from './components/ImportSheetModal';

const THEME_STORAGE_KEY = 'gridflow_theme';

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = safeStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore matchMedia errors
  }
  return 'light';
}

export const App: React.FC = () => {
  const {
    data,
    activeUserId,
    loading,
    isRefreshing,
    saveStatus,
    error,
    toast,
    dismissToast,
    backendModeLabel,
    loadBootstrap,
    switchUser,
    actions,
  } = useWorkspace();

  const [selection, setSelection] = useState<NavSelection>({ type: 'everything' });
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [filters, setFilters] = useState<FilterState>({
    search: '',
    priority: 'all',
    assigneeId: 'all',
    groupBy: 'status',
    quickFilter: 'none',
    statusFilter: 'all',
    teamFilter: 'all',
  });

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<{
    entityType: EntityType;
    entityId: string;
    name: string;
  } | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [membersTab, setMembersTab] = useState<'members' | 'teams'>('members');
  const [backendModalOpen, setBackendModalOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [timesheetOpen, setTimesheetOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [createModal, setCreateModal] = useState<CreateModalKind | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    safeStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (commandPaletteOpen) setCommandPaletteOpen(false);
        else if (createModal) setCreateModal(null);
        else if (shareTarget) setShareTarget(null);
        else if (membersOpen) setMembersOpen(false);
        else if (backendModalOpen) setBackendModalOpen(false);
        else if (statusModalOpen) setStatusModalOpen(false);
        else if (columnsModalOpen) setColumnsModalOpen(false);
        else if (timesheetOpen) setTimesheetOpen(false);
        else if (selectedTaskId) setSelectedTaskId(null);
        else if (mobileSidebarOpen) setMobileSidebarOpen(false);
        return;
      }

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        const isEditable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          (e.target as HTMLElement | null)?.isContentEditable;
        if (!isEditable) {
          e.preventDefault();
          const el = document.getElementById('global-task-search') as HTMLInputElement | null;
          el?.focus();
          el?.select();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    commandPaletteOpen,
    createModal,
    shareTarget,
    membersOpen,
    backendModalOpen,
    statusModalOpen,
    columnsModalOpen,
    timesheetOpen,
    selectedTaskId,
    mobileSidebarOpen,
  ]);

  const handleSwitchUser = async (userId: string) => {
    setSelectedTaskId(null);
    setSelection({ type: 'everything' });
    await switchUser(userId);
  };

  const filteredTasks = useMemo(() => {
    if (!data) return [];
    let list = data.tasks;

    if (selection.type === 'assigned') {
      list = list.filter((t) => t.assigneeIds.includes(data.currentUser.id));
    } else if (selection.type === 'space') {
      list = list.filter((t) => t.spaceId === selection.spaceId);
    } else if (selection.type === 'folder') {
      list = list.filter((t) => t.folderId === selection.folderId);
    } else if (selection.type === 'list') {
      list = list.filter((t) => t.listId === selection.listId);
    }

    if (filters.priority !== 'all') {
      list = list.filter((t) => t.priority === filters.priority);
    }

    if (filters.statusFilter && filters.statusFilter !== 'all') {
      const targetStatus = filters.statusFilter.toUpperCase();
      list = list.filter((t) => t.status.toUpperCase() === targetStatus);
    }

    if (filters.teamFilter && filters.teamFilter !== 'all') {
      const team = (data.teams || []).find((tm) => tm.id === filters.teamFilter);
      if (team) {
        const memSet = new Set(team.memberIds);
        list = list.filter((t) => t.assigneeIds.some((id) => memSet.has(id)));
      }
    }

    if (filters.assigneeId === 'unassigned') {
      list = list.filter((t) => t.assigneeIds.length === 0);
    } else if (filters.assigneeId !== 'all') {
      list = list.filter((t) => t.assigneeIds.includes(filters.assigneeId));
    }

    if (filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    }

    const qf = filters.quickFilter || 'none';
    if (qf === 'due_today') {
      const today = new Date().toISOString().slice(0, 10);
      list = list.filter((t) => t.dueDate && t.dueDate.slice(0, 10) === today);
    } else if (qf === 'overdue') {
      list = list.filter((t) => isOverdue(t.dueDate, t.status));
    } else if (qf === 'high_urgent') {
      list = list.filter((t) => t.priority === 'urgent' || t.priority === 'high');
    } else if (qf === 'my_tasks') {
      list = list.filter((t) => t.assigneeIds.includes(data.currentUser.id));
    } else if (qf === 'blocked') {
      const deps = data.dependencies || [];
      list = list.filter((t) =>
        deps.some((d) => {
          if (d.taskId !== t.id || d.type !== 'waiting_on') return false;
          const rel = data.tasks.find((other) => other.id === d.relatedTaskId);
          return (
            rel &&
            rel.status.toUpperCase() !== 'COMPLETE' &&
            rel.status.toUpperCase() !== 'DONE'
          );
        })
      );
    }

    return [...list].sort((a, b) => a.order - b.order);
  }, [data, selection, filters]);

  const currentAccess: AccessLevel | null = useMemo(() => {
    if (!data) return null;
    if (selection.type === 'space') return data.effectivePermissions.spaces[selection.spaceId] || null;
    if (selection.type === 'folder') return data.effectivePermissions.folders[selection.folderId] || null;
    if (selection.type === 'list') return data.effectivePermissions.lists[selection.listId] || null;
    return null;
  }, [data, selection]);

  const defaultListId: string | null = useMemo(() => {
    if (!data) return null;
    if (selection.type === 'list') return selection.listId;
    if (selection.type === 'folder') {
      return (
        data.lists.find(
          (x) =>
            x.folderId === selection.folderId &&
            canEdit(data.effectivePermissions.lists[x.id])
        )?.id || null
      );
    }
    if (selection.type === 'space') {
      return (
        data.lists.find(
          (x) =>
            x.spaceId === selection.spaceId &&
            canEdit(data.effectivePermissions.lists[x.id])
        )?.id || null
      );
    }
    return (
      data.lists.find((x) => canEdit(data.effectivePermissions.lists[x.id]))?.id || null
    );
  }, [data, selection]);

  const canCreateTaskInView = Boolean(
    defaultListId && data && canEdit(data.effectivePermissions.lists[defaultListId])
  );

  const activeSpaceId =
    selection.type === 'space' ||
    selection.type === 'folder' ||
    selection.type === 'list'
      ? selection.spaceId
      : undefined;

  const selectedTask = useMemo(
    () => (data && selectedTaskId ? data.tasks.find((t) => t.id === selectedTaskId) || null : null),
    [data, selectedTaskId]
  );

  if (loading && !data) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <p>Loading GridFlow Workspace...</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="error-screen">
        <h2>Unable to load workspace</h2>
        <p>{error}</p>
        <div className="error-actions">
          <button className="btn-primary" onClick={() => loadBootstrap()}>
            Retry
          </button>
          <button className="btn-secondary" onClick={() => setBackendModalOpen(true)}>
            Backend Settings
          </button>
        </div>
        {backendModalOpen && (
          <BackendSettingsModal
            currentUserId={activeUserId}
            onClose={() => setBackendModalOpen(false)}
            onApplied={() => loadBootstrap()}
          />
        )}
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="app-shell">
      <Sidebar
        data={data}
        selection={selection}
        filters={filters}
        onChangeFilters={setFilters}
        onSelect={(sel) => {
          setSelection(sel);
          setMobileSidebarOpen(false);
        }}
        onSwitchUser={handleSwitchUser}
        onOpenMembers={() => {
          setMembersTab('members');
          setMembersOpen(true);
          setMobileSidebarOpen(false);
        }}
        onOpenTeams={() => {
          setMembersTab('teams');
          setMembersOpen(true);
          setMobileSidebarOpen(false);
        }}
        onOpenCreateSpace={() => setCreateModal({ kind: 'space' })}
        onOpenCreateFolder={(spaceId) => setCreateModal({ kind: 'folder', spaceId })}
        onOpenCreateList={(spaceId, folderId) =>
          setCreateModal({ kind: 'list', spaceId, folderId })
        }
        onOpenShare={(entityType, entityId, name) =>
          setShareTarget({ entityType, entityId, name })
        }
        onDeleteSpace={(spaceId) => {
          if (
            (selection.type === 'space' ||
              selection.type === 'folder' ||
              selection.type === 'list') &&
            selection.spaceId === spaceId
          ) {
            setSelection({ type: 'everything' });
          }
          actions.deleteSpace(spaceId);
        }}
        onDeleteFolder={(folderId) => {
          if (
            (selection.type === 'folder' || selection.type === 'list') &&
            selection.folderId === folderId
          ) {
            setSelection({ type: 'everything' });
          }
          actions.deleteFolder(folderId);
        }}
        onDeleteList={(listId) => {
          if (selection.type === 'list' && selection.listId === listId) {
            setSelection({ type: 'everything' });
          }
          actions.deleteList(listId);
        }}
        onRenameSpace={(spaceId, name) => actions.renameSpace(spaceId, name)}
        onRenameFolder={(folderId, name) => actions.renameFolder(folderId, name)}
        onRenameList={(listId, name) => actions.renameList(listId, name)}
        onDuplicateSpace={(spaceId) => actions.duplicateSpace(spaceId)}
        onDuplicateFolder={(folderId) => actions.duplicateFolder(folderId)}
        onDuplicateList={(listId) => actions.duplicateList(listId)}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="main-area">
        <Header
          data={data}
          selection={selection}
          viewMode={viewMode}
          onChangeView={setViewMode}
          filters={filters}
          onChangeFilters={setFilters}
          currentAccess={currentAccess}
          canCreateTaskInView={canCreateTaskInView}
          onOpenNewTask={() =>
            setCreateModal({
              kind: 'task',
              defaultListId: defaultListId || undefined,
            })
          }
          onOpenShareCurrent={(entityType, entityId, name) =>
            setShareTarget({ entityType, entityId, name })
          }
          backendModeLabel={backendModeLabel}
          onOpenBackendSettings={() => setBackendModalOpen(true)}
          theme={theme}
          onToggleTheme={toggleTheme}
          onStopTimer={actions.stopTimer}
          onOpenTask={(taskId) => setSelectedTaskId(taskId)}
          onOpenStatuses={() => setStatusModalOpen(true)}
          onOpenColumns={() => setColumnsModalOpen(true)}
          onOpenTimesheet={() => setTimesheetOpen(true)}
          onToggleMobileSidebar={() => setMobileSidebarOpen((v) => !v)}
          saveStatus={saveStatus}
          isRefreshing={isRefreshing}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onExportCsv={() => exportTasksToCsv(filteredTasks, data)}
          onOpenImportSheet={() => setImportSheetOpen(true)}
        />

        <main className="workspace-content">
          {viewMode === 'list' ? (
            <ListView
              data={data}
              tasks={filteredTasks}
              groupBy={filters.groupBy}
              activeSpaceId={activeSpaceId}
              defaultListId={defaultListId}
              onSelectTask={(id) => setSelectedTaskId(id)}
              onUpdateTask={actions.updateTask}
              onDeleteTask={actions.deleteTask}
              onQuickCreateTask={(payload) =>
                actions.createTask(payload, (tempId, realId) =>
                  setSelectedTaskId((curr) => (curr === tempId ? realId : curr))
                )
              }
              onToggleSubtask={actions.toggleSubtask}
              onOpenShareTask={(task) =>
                setShareTarget({
                  entityType: 'task',
                  entityId: task.id,
                  name: task.title,
                })
              }
              selectedTaskIds={selectedTaskIds}
              onToggleSelectTask={(taskId) =>
                setSelectedTaskIds((prev) =>
                  prev.includes(taskId)
                    ? prev.filter((id) => id !== taskId)
                    : [...prev, taskId]
                )
              }
              onToggleSelectGroup={(groupIds, selected) =>
                setSelectedTaskIds((prev) =>
                  selected
                    ? Array.from(new Set([...prev, ...groupIds]))
                    : prev.filter((id) => !groupIds.includes(id))
                )
              }
              onSaveColumns={(columns: ColumnDef[]) =>
                actions.saveColumns(columns, 'Dropdown options updated')
              }
            />
          ) : (
            <BoardView
              data={data}
              tasks={filteredTasks}
              groupBy={filters.groupBy}
              activeSpaceId={activeSpaceId}
              defaultListId={defaultListId}
              onSelectTask={(id) => setSelectedTaskId(id)}
              onUpdateTask={actions.updateTask}
              onQuickCreateTask={(payload) =>
                actions.createTask(payload, (tempId, realId) =>
                  setSelectedTaskId((curr) => (curr === tempId ? realId : curr))
                )
              }
            />
          )}
        </main>
      </div>

      {selectedTask && (
        <TaskDetailModal
          data={data}
          task={selectedTask}
          onClose={() => setSelectedTaskId(null)}
          onUpdateTask={actions.updateTask}
          onDeleteTask={actions.deleteTask}
          onCreateSubtask={actions.createSubtask}
          onToggleSubtask={actions.toggleSubtask}
          onDeleteSubtask={actions.deleteSubtask}
          onCreateChecklist={actions.createChecklist}
          onToggleChecklist={actions.toggleChecklist}
          onDeleteChecklist={actions.deleteChecklist}
          onCreateComment={actions.createComment}
          onDeleteComment={actions.deleteComment}
          onUpsertPermission={(targetUserId, accessLevel) =>
            actions.upsertPermission('task', selectedTask.id, targetUserId, accessLevel)
          }
          onDeletePermission={actions.deletePermission}
          onStartTimer={actions.startTimer}
          onStopTimer={actions.stopTimer}
          onLogTime={actions.logTime}
          onDeleteTimeLog={actions.deleteTimeLog}
          onSaveColumns={(columns: ColumnDef[]) =>
            actions.saveColumns(columns, 'Custom field added')
          }
          onAddAttachment={actions.addAttachment}
          onUploadAttachment={actions.uploadAttachment}
          onDeleteAttachment={actions.deleteAttachment}
          onAddDependency={actions.addDependency}
          onDeleteDependency={actions.deleteDependency}
          onOpenTask={(id) => setSelectedTaskId(id)}
          onDuplicateTask={(srcTask) =>
            actions.createTask({
              listId: srcTask.listId,
              title: `${srcTask.title} (Copy)`,
              description: srcTask.description,
              status: srcTask.status,
              priority: srcTask.priority,
              assigneeIds: srcTask.assigneeIds,
              dueDate: srcTask.dueDate,
              tags: srcTask.tags,
              customFields: srcTask.customFields,
              timeEstimateMinutes: srcTask.timeEstimateMinutes,
            })
          }
        />
      )}

      {shareTarget && (
        <ShareModal
          data={data}
          entityType={shareTarget.entityType}
          entityId={shareTarget.entityId}
          entityName={shareTarget.name}
          onClose={() => setShareTarget(null)}
          onUpsertPermission={(userId, accessLevel) =>
            actions.upsertPermission(
              shareTarget.entityType,
              shareTarget.entityId,
              userId,
              accessLevel
            )
          }
          onDeletePermission={actions.deletePermission}
        />
      )}

      {membersOpen && (
        <MembersModal
          data={data}
          initialTab={membersTab}
          onClose={() => setMembersOpen(false)}
          onCreateUser={actions.createUser}
          onUpdateUserRole={actions.updateUserRole}
          onCreateTeam={actions.createTeam}
          onUpdateTeam={actions.updateTeam}
          onDeleteTeam={actions.deleteTeam}
        />
      )}

      {backendModalOpen && (
        <BackendSettingsModal
          currentUserId={data.currentUser.id}
          onClose={() => setBackendModalOpen(false)}
          onApplied={() => loadBootstrap()}
        />
      )}

      {statusModalOpen && (
        <StatusManagerModal
          data={data}
          initialSpaceId={activeSpaceId}
          onClose={() => setStatusModalOpen(false)}
          onSaveStatuses={actions.saveStatuses}
        />
      )}

      {columnsModalOpen && (
        <ColumnsModal
          data={data}
          onClose={() => setColumnsModalOpen(false)}
          onSaveColumns={(cols) => actions.saveColumns(cols)}
        />
      )}

      {createModal && (
        <CreateEntityModal
          data={data}
          modal={createModal}
          onClose={() => setCreateModal(null)}
          onCreateSpace={actions.createSpace}
          onCreateFolder={actions.createFolder}
          onCreateList={actions.createList}
          onCreateTask={(payload) =>
            actions.createTask(payload, (tempId, realId) =>
              setSelectedTaskId((curr) => (curr === tempId ? realId : curr))
            )
          }
        />
      )}

      {timesheetOpen && (
        <TimesheetModal
          data={data}
          onClose={() => setTimesheetOpen(false)}
          onSelectTask={(id) => setSelectedTaskId(id)}
        />
      )}

      {selectedTaskIds.length > 0 && (
        <div className="bulk-action-bar">
          <span className="bulk-count">{selectedTaskIds.length} selected</span>

          <select
            className="filter-select"
            value=""
            aria-label="Bulk set status"
            onChange={(e) => {
              const status = e.target.value;
              if (!status) return;
              const ids = [...selectedTaskIds];
              actions.batchUpdateTasks(
                ids,
                { status },
                `Updated status for ${ids.length} tasks`
              );
            }}
          >
            <option value="">Set Status...</option>
            {getAvailableStatuses(data, activeSpaceId).map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            className="filter-select"
            value=""
            aria-label="Bulk set priority"
            onChange={(e) => {
              const priority = e.target.value as TaskPriority;
              if (!priority) return;
              const ids = [...selectedTaskIds];
              actions.batchUpdateTasks(
                ids,
                { priority },
                `Updated priority for ${ids.length} tasks`
              );
            }}
          >
            <option value="">Set Priority...</option>
            {PRIORITY_ORDER.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_CONFIG[p].label}
              </option>
            ))}
          </select>

          <select
            className="filter-select"
            value=""
            aria-label="Bulk set assignee"
            onChange={(e) => {
              const uid = e.target.value;
              if (!uid) return;
              const assigneeIds = uid === '__none__' ? [] : [uid];
              const ids = [...selectedTaskIds];
              actions.batchUpdateTasks(
                ids,
                { assigneeIds },
                `Updated assignee for ${ids.length} tasks`
              );
            }}
          >
            <option value="">Assign to...</option>
            <option value="__none__">Unassigned</option>
            {data.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>

          <select
            className="filter-select"
            value=""
            aria-label="Bulk move to list"
            onChange={(e) => {
              const targetListId = e.target.value;
              if (!targetListId) return;
              const targetList = data.lists.find((l) => l.id === targetListId);
              const ids = [...selectedTaskIds];
              actions.batchUpdateTasks(
                ids,
                {
                  listId: targetListId,
                  spaceId: targetList?.spaceId,
                  folderId: targetList?.folderId ?? null,
                },
                `Moved ${ids.length} tasks to ${targetList?.name || 'list'}`
              );
            }}
          >
            <option value="">Move to list...</option>
            {data.lists
              .filter((l) => canEdit(data.effectivePermissions.lists[l.id]))
              .map((l) => {
                const sp = data.spaces.find((s) => s.id === l.spaceId);
                return (
                  <option key={l.id} value={l.id}>
                    {sp ? `${sp.name} / ` : ''}
                    {l.name}
                  </option>
                );
              })}
          </select>

          <button
            type="button"
            className="btn-danger-sm"
            onClick={() => {
              const ids = [...selectedTaskIds];
              setSelectedTaskIds([]);
              actions.batchDeleteTasks(ids);
            }}
          >
            Delete
          </button>

          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => setSelectedTaskIds([])}
          >
            Clear
          </button>
        </div>
      )}

      {importSheetOpen && (
        <ImportSheetModal
          data={data}
          defaultListId={defaultListId}
          onClose={() => setImportSheetOpen(false)}
          onImport={actions.importFromSheet}
        />
      )}

      {commandPaletteOpen && (
        <CommandPalette
          data={data}
          viewMode={viewMode}
          theme={theme}
          canCreateTask={canCreateTaskInView}
          onClose={() => setCommandPaletteOpen(false)}
          onSelectNav={(nav) => setSelection(nav)}
          onOpenTask={(taskId) => setSelectedTaskId(taskId)}
          onChangeView={setViewMode}
          onToggleTheme={toggleTheme}
          onOpenNewTask={() =>
            setCreateModal({
              kind: 'task',
              defaultListId: defaultListId || undefined,
            })
          }
          onOpenTimesheet={() => setTimesheetOpen(true)}
          onOpenColumns={() => setColumnsModalOpen(true)}
          onOpenStatuses={() => setStatusModalOpen(true)}
          onOpenMembers={() => setMembersOpen(true)}
        />
      )}

      {toast && (
        <div className="toast-banner">
          <span>{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              className="toast-undo-btn"
              onClick={() => {
                toast.onUndo?.();
              }}
            >
              {toast.undoLabel || 'Undo'}
            </button>
          )}
          <button
            type="button"
            className="toast-close-btn"
            onClick={dismissToast}
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
};

export default App;
