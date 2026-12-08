import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AccessLevel,
  BootstrapPayload,
  EntityType,
  FilterState,
  NavSelection,
  Task,
  TaskPriority,
  ViewMode,
  WorkspaceRole,
} from './types';
import { api, getDirectConnectionConfig, isAppsScriptHost } from './api/client';
import { canEdit } from './utils/permissions';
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

const USER_STORAGE_KEY = 'gridflow_active_user_id_v1';
const THEME_STORAGE_KEY = 'gridflow_theme';

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore storage/matchMedia errors
  }
  return 'light';
}

export const App: React.FC = () => {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [activeUserId, setActiveUserId] = useState<string>(() => {
    try {
      return localStorage.getItem(USER_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [selection, setSelection] = useState<NavSelection>({ type: 'everything' });
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [filters, setFilters] = useState<FilterState>({
    search: '',
    priority: 'all',
    assigneeId: 'all',
    groupBy: 'status',
  });

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<{
    entityType: EntityType;
    entityId: string;
    name: string;
  } | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [backendModalOpen, setBackendModalOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [createModal, setCreateModal] = useState<CreateModalKind | null>(null);
  const [backendModeLabel, setBackendModeLabel] = useState('Google Sheets (Apps Script)');
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const refreshBackendLabel = useCallback(async () => {
    if (isAppsScriptHost()) {
      setBackendModeLabel('Google Sheets (Apps Script)');
      return;
    }
    const direct = getDirectConnectionConfig();
    if (direct.directAppsScriptUrl.trim()) {
      setBackendModeLabel('Apps Script (Web App)');
      return;
    }
    setBackendModeLabel('Not Connected');
  }, []);

  const loadBootstrap = useCallback(
    async (userIdOverride?: string) => {
      const uid = userIdOverride !== undefined ? userIdOverride : activeUserId;
      try {
        setError(null);
        const payload = await api.getBootstrap(uid);
        setData(payload);
        if (payload.currentUser?.id) {
          setActiveUserId(payload.currentUser.id);
          localStorage.setItem(USER_STORAGE_KEY, payload.currentUser.id);
        }
        await refreshBackendLabel();
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to connect to backend. Is the server running on port 4000?'
        );
      } finally {
        setLoading(false);
      }
    },
    [activeUserId, refreshBackendLabel]
  );

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  const handleSwitchUser = async (userId: string) => {
    setActiveUserId(userId);
    localStorage.setItem(USER_STORAGE_KEY, userId);
    setSelectedTaskId(null);
    setSelection({ type: 'everything' });
    await loadBootstrap(userId);
  };

  // Determine tasks visible in current navigation selection + filters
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

    return [...list].sort((a, b) => a.order - b.order);
  }, [data, selection, filters]);

  const currentAccess: AccessLevel | null = useMemo(() => {
    if (!data) return null;
    if (selection.type === 'space') {
      return data.effectivePermissions.spaces[selection.spaceId] || null;
    }
    if (selection.type === 'folder') {
      return data.effectivePermissions.folders[selection.folderId] || null;
    }
    if (selection.type === 'list') {
      return data.effectivePermissions.lists[selection.listId] || null;
    }
    return null;
  }, [data, selection]);

  const defaultListId: string | null = useMemo(() => {
    if (!data) return null;
    if (selection.type === 'list') return selection.listId;
    if (selection.type === 'folder') {
      const l = data.lists.find(
        (x) =>
          x.folderId === selection.folderId &&
          canEdit(data.effectivePermissions.lists[x.id])
      );
      return l?.id || null;
    }
    if (selection.type === 'space') {
      const l = data.lists.find(
        (x) =>
          x.spaceId === selection.spaceId &&
          canEdit(data.effectivePermissions.lists[x.id])
      );
      return l?.id || null;
    }
    const editable = data.lists.find((x) =>
      canEdit(data.effectivePermissions.lists[x.id])
    );
    return editable?.id || null;
  }, [data, selection]);

  const canCreateTaskInView = Boolean(
    defaultListId &&
      data &&
      canEdit(data.effectivePermissions.lists[defaultListId])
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

  const runMutation = async (fn: () => Promise<void>, successMsg?: string) => {
    try {
      await fn();
      await loadBootstrap();
      if (successMsg) showToast(successMsg);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const runOptimistic = async (
    applyPatch: (prev: BootstrapPayload) => BootstrapPayload,
    fn: () => Promise<unknown>,
    successMsg?: string
  ) => {
    const snapshot = data;
    if (snapshot) {
      setData(applyPatch(snapshot));
    }
    try {
      await fn();
      if (successMsg) showToast(successMsg);
    } catch (err) {
      if (snapshot) setData(snapshot);
      showToast(err instanceof Error ? err.message : 'Action failed');
    }
  };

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
        onSelect={setSelection}
        onSwitchUser={handleSwitchUser}
        onOpenMembers={() => setMembersOpen(true)}
        onOpenCreateSpace={() => setCreateModal({ kind: 'space' })}
        onOpenCreateFolder={(spaceId) => setCreateModal({ kind: 'folder', spaceId })}
        onOpenCreateList={(spaceId, folderId) =>
          setCreateModal({ kind: 'list', spaceId, folderId })
        }
        onOpenShare={(entityType, entityId, name) =>
          setShareTarget({ entityType, entityId, name })
        }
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
          onStopTimer={(timeLogId) =>
            runMutation(async () => {
              await api.stopTimer(data.currentUser.id, { id: timeLogId });
            }, 'Timer stopped & logged')
          }
          onOpenTask={(taskId) => setSelectedTaskId(taskId)}
          onOpenStatuses={() => setStatusModalOpen(true)}
          onOpenColumns={() => setColumnsModalOpen(true)}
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
              onUpdateTask={(taskId, patch) =>
                runOptimistic(
                  (prev) => ({
                    ...prev,
                    tasks: prev.tasks.map((t) =>
                      t.id === taskId ? { ...t, ...patch } : t
                    ),
                  }),
                  () => api.updateTask(data.currentUser.id, taskId, patch)
                )
              }
              onDeleteTask={(taskId) =>
                runOptimistic(
                  (prev) => ({
                    ...prev,
                    tasks: prev.tasks.filter((t) => t.id !== taskId),
                  }),
                  () => api.deleteTask(data.currentUser.id, taskId),
                  'Task deleted'
                )
              }
              onQuickCreateTask={(payload) =>
                runMutation(async () => {
                  await api.createTask(data.currentUser.id, payload);
                }, 'Task created')
              }
              onToggleSubtask={(subtaskId, completed) =>
                runOptimistic(
                  (prev) => ({
                    ...prev,
                    subtasks: prev.subtasks.map((s) =>
                      s.id === subtaskId ? { ...s, completed } : s
                    ),
                  }),
                  () => api.updateSubtask(data.currentUser.id, subtaskId, { completed })
                )
              }
              onOpenShareTask={(task) =>
                setShareTarget({
                  entityType: 'task',
                  entityId: task.id,
                  name: task.title,
                })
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
              onUpdateTask={(taskId, patch) =>
                runOptimistic(
                  (prev) => ({
                    ...prev,
                    tasks: prev.tasks.map((t) =>
                      t.id === taskId ? { ...t, ...patch } : t
                    ),
                  }),
                  () => api.updateTask(data.currentUser.id, taskId, patch)
                )
              }
              onQuickCreateTask={(payload) =>
                runMutation(async () => {
                  await api.createTask(data.currentUser.id, payload);
                }, 'Task created')
              }
            />
          )}
        </main>
      </div>

      {/* Task Detail Drawer */}
      {selectedTask && (
        <TaskDetailModal
          data={data}
          task={selectedTask}
          onClose={() => setSelectedTaskId(null)}
          onUpdateTask={(taskId, patch) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                tasks: prev.tasks.map((t) =>
                  t.id === taskId ? { ...t, ...patch } : t
                ),
              }),
              () => api.updateTask(data.currentUser.id, taskId, patch)
            )
          }
          onDeleteTask={(taskId) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                tasks: prev.tasks.filter((t) => t.id !== taskId),
              }),
              () => api.deleteTask(data.currentUser.id, taskId),
              'Task deleted'
            )
          }
          onCreateSubtask={(taskId, title) =>
            runMutation(async () => {
              await api.createSubtask(data.currentUser.id, { taskId, title });
            })
          }
          onToggleSubtask={(subtaskId, completed) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                subtasks: prev.subtasks.map((s) =>
                  s.id === subtaskId ? { ...s, completed } : s
                ),
              }),
              () => api.updateSubtask(data.currentUser.id, subtaskId, { completed })
            )
          }
          onDeleteSubtask={(subtaskId) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                subtasks: prev.subtasks.filter((s) => s.id !== subtaskId),
              }),
              () => api.deleteSubtask(data.currentUser.id, subtaskId)
            )
          }
          onCreateChecklist={(taskId, title) =>
            runMutation(async () => {
              await api.createChecklist(data.currentUser.id, { taskId, title });
            })
          }
          onToggleChecklist={(checklistId, completed) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                checklists: prev.checklists.map((c) =>
                  c.id === checklistId ? { ...c, completed } : c
                ),
              }),
              () => api.updateChecklist(data.currentUser.id, checklistId, { completed })
            )
          }
          onDeleteChecklist={(checklistId) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                checklists: prev.checklists.filter((c) => c.id !== checklistId),
              }),
              () => api.deleteChecklist(data.currentUser.id, checklistId)
            )
          }
          onCreateComment={(taskId, content) =>
            runMutation(async () => {
              await api.createComment(data.currentUser.id, { taskId, content });
            })
          }
          onDeleteComment={(commentId) =>
            runMutation(async () => {
              await api.deleteComment(data.currentUser.id, commentId);
            })
          }
          onUpsertPermission={(userId, accessLevel) =>
            runMutation(async () => {
              await api.upsertPermission(data.currentUser.id, {
                entityType: 'task',
                entityId: selectedTask.id,
                userId,
                accessLevel,
              });
            }, 'Permission updated')
          }
          onDeletePermission={(permissionId) =>
            runMutation(async () => {
              await api.deletePermission(data.currentUser.id, permissionId);
            }, 'Permission revoked')
          }
          onStartTimer={(taskId) =>
            runMutation(async () => {
              await api.startTimer(data.currentUser.id, { taskId });
            }, 'Timer started')
          }
          onStopTimer={(timeLogId) =>
            runMutation(async () => {
              await api.stopTimer(data.currentUser.id, { id: timeLogId });
            }, 'Timer stopped & logged')
          }
          onLogTime={(taskId, durationSeconds, note) =>
            runMutation(async () => {
              await api.logTime(data.currentUser.id, { taskId, durationSeconds, note });
            }, 'Time logged')
          }
          onDeleteTimeLog={(timeLogId) =>
            runMutation(async () => {
              await api.deleteTimeLog(data.currentUser.id, timeLogId);
            }, 'Time entry deleted')
          }
        />
      )}

      {/* Share Modal */}
      {shareTarget && (
        <ShareModal
          data={data}
          entityType={shareTarget.entityType}
          entityId={shareTarget.entityId}
          entityName={shareTarget.name}
          onClose={() => setShareTarget(null)}
          onUpsertPermission={(userId, accessLevel) =>
            runMutation(async () => {
              await api.upsertPermission(data.currentUser.id, {
                entityType: shareTarget.entityType,
                entityId: shareTarget.entityId,
                userId,
                accessLevel,
              });
            }, 'Permission updated')
          }
          onDeletePermission={(permissionId) =>
            runMutation(async () => {
              await api.deletePermission(data.currentUser.id, permissionId);
            }, 'Permission revoked')
          }
        />
      )}

      {/* Members Modal */}
      {membersOpen && (
        <MembersModal
          data={data}
          onClose={() => setMembersOpen(false)}
          onCreateUser={(payload) =>
            runMutation(async () => {
              await api.createUser(data.currentUser.id, payload);
            }, 'Member invited')
          }
          onUpdateUserRole={(targetId, role: WorkspaceRole) =>
            runMutation(async () => {
              await api.updateUserRole(data.currentUser.id, targetId, role);
            }, 'Role updated')
          }
        />
      )}

      {statusModalOpen && (
        <StatusManagerModal
          data={data}
          initialSpaceId={activeSpaceId}
          onClose={() => setStatusModalOpen(false)}
          onSaveStatuses={(spaceId, statuses) =>
            runMutation(async () => {
              await api.updateSpace(data.currentUser.id, spaceId, { statuses });
            }, 'Statuses updated')
          }
        />
      )}

      {columnsModalOpen && (
        <ColumnsModal
          data={data}
          onClose={() => setColumnsModalOpen(false)}
          onSaveColumns={(columns) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                workspace: { ...prev.workspace, columns },
              }),
              () => api.updateColumns(data.currentUser.id, columns),
              'Columns updated'
            )
          }
        />
      )}

      {/* Backend Settings Modal */}
      {backendModalOpen && (
        <BackendSettingsModal
          currentUserId={data.currentUser.id}
          onClose={() => setBackendModalOpen(false)}
          onApplied={() => loadBootstrap()}
        />
      )}

      {/* Create Space / Folder / List / Task Modal */}
      {createModal && (
        <CreateEntityModal
          data={data}
          modal={createModal}
          onClose={() => setCreateModal(null)}
          onCreateSpace={(payload) =>
            runMutation(async () => {
              await api.createSpace(data.currentUser.id, payload);
            }, 'Space created')
          }
          onCreateFolder={(payload) =>
            runMutation(async () => {
              await api.createFolder(data.currentUser.id, payload);
            }, 'Folder created')
          }
          onCreateList={(payload) =>
            runMutation(async () => {
              await api.createList(data.currentUser.id, payload);
            }, 'List created')
          }
          onCreateTask={(payload: {
            listId: string;
            title: string;
            description: string;
            priority: TaskPriority;
            dueDate: string | null;
          }) =>
            runMutation(async () => {
              await api.createTask(data.currentUser.id, payload);
            }, 'Task created')
          }
        />
      )}

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
};

export default App;
