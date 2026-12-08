import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessLevel,
  BootstrapPayload,
  ColumnDef,
  DependencyType,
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
import { PRIORITY_CONFIG, PRIORITY_ORDER } from './utils/constants';
import { getAvailableStatuses } from './utils/grouping';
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

import { safeStorage } from './utils/storage';

const USER_STORAGE_KEY = 'gridflow_active_user_id_v1';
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
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [activeUserId, setActiveUserId] = useState<string>(
    () => safeStorage.getItem(USER_STORAGE_KEY) || ''
  );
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
  const [timesheetOpen, setTimesheetOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [createModal, setCreateModal] = useState<CreateModalKind | null>(null);
  const [backendModeLabel, setBackendModeLabel] = useState('Google Sheets (Apps Script)');
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const pendingCreatesRef = useRef<Map<string, Promise<string>>>(new Map());
  const resolvedIdsRef = useRef<Map<string, string>>(new Map());
  const lastSyncVersionRef = useRef<string | null>(null);

  const resolveEntityId = useCallback(async (id: string): Promise<string> => {
    const mapped = resolvedIdsRef.current.get(id);
    if (mapped) return mapped;
    const pending = pendingCreatesRef.current.get(id);
    if (pending) {
      return await pending;
    }
    return id;
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    safeStorage.setItem(THEME_STORAGE_KEY, theme);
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
    async (userIdOverride?: string, silent: boolean = false) => {
      const uid = userIdOverride !== undefined ? userIdOverride : activeUserId;
      try {
        if (!silent) setError(null);
        const payload = await api.getBootstrap(uid);
        setData(payload);
        if (payload.syncVersion) {
          lastSyncVersionRef.current = payload.syncVersion;
        }
        if (payload.currentUser?.id) {
          setActiveUserId(payload.currentUser.id);
          safeStorage.setItem(USER_STORAGE_KEY, payload.currentUser.id);
        }
        await refreshBackendLabel();
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to connect to Google Apps Script backend.'
          );
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeUserId, refreshBackendLabel]
  );

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // Smart visibility-aware multi-user sync via CacheService version check
  useEffect(() => {
    if (!isAppsScriptHost()) return;
    let cancelled = false;

    const checkSync = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      if (pendingCreatesRef.current.size > 0) return;
      try {
        const { version } = await api.getSyncVersion();
        if (
          !cancelled &&
          version &&
          lastSyncVersionRef.current &&
          version !== lastSyncVersionRef.current &&
          pendingCreatesRef.current.size === 0
        ) {
          await loadBootstrap(undefined, true);
        }
      } catch {
        // Ignore transient background sync errors
      }
    };

    const intervalId = window.setInterval(checkSync, 20000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadBootstrap]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (createModal) setCreateModal(null);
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
    setActiveUserId(userId);
    safeStorage.setItem(USER_STORAGE_KEY, userId);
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
    setData((prev) => (prev ? applyPatch(prev) : prev));
    try {
      await fn();
      if (successMsg) showToast(successMsg);
    } catch (err) {
      await loadBootstrap();
      showToast(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const createTaskOptimistic = async (
    payload: Partial<Task> & { listId: string; title: string }
  ) => {
    if (!data) return;
    const listObj = data.lists.find((l) => l.id === payload.listId);
    const spaceObj = listObj ? data.spaces.find((s) => s.id === listObj.spaceId) : undefined;
    const tempId = 'temp-task-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const now = new Date().toISOString();
    const tempTask: Task = {
      id: tempId,
      listId: payload.listId,
      spaceId: listObj?.spaceId || '',
      folderId: listObj?.folderId ?? null,
      title: payload.title,
      description: payload.description || '',
      status: payload.status || spaceObj?.statuses[0]?.name || 'TO DO',
      priority: payload.priority || 'normal',
      assigneeIds: payload.assigneeIds || [],
      creatorId: data.currentUser.id,
      dueDate: payload.dueDate ?? null,
      startDate: payload.startDate ?? null,
      tags: payload.tags || [],
      customFields: payload.customFields || {},
      timeEstimateMinutes: payload.timeEstimateMinutes ?? null,
      order: data.tasks.length,
      createdAt: now,
      updatedAt: now,
    };

    setData((prev) =>
      prev
        ? {
            ...prev,
            tasks: [...prev.tasks, tempTask],
            effectivePermissions: {
              ...prev.effectivePermissions,
              tasks: {
                ...prev.effectivePermissions.tasks,
                [tempId]: prev.effectivePermissions.lists[payload.listId] || 'edit',
              },
            },
          }
        : prev
    );

    const createPromise = (async () => {
      const res = (await api.createTask(data.currentUser.id, payload)) as unknown as
        | { task?: Task }
        | Task;
      const realTask = (res as { task?: Task }).task || (res as Task);
      resolvedIdsRef.current.set(tempId, realTask.id);
      setSelectedTaskId((curr) => (curr === tempId ? realTask.id : curr));
      setData((curr) =>
        curr
          ? {
              ...curr,
              tasks: curr.tasks.map((t) => (t.id === tempId ? realTask : t)),
              effectivePermissions: {
                ...curr.effectivePermissions,
                tasks: {
                  ...curr.effectivePermissions.tasks,
                  [realTask.id]:
                    curr.effectivePermissions.lists[realTask.listId] || 'edit',
                },
              },
            }
          : curr
      );
      return realTask.id;
    })();

    pendingCreatesRef.current.set(tempId, createPromise);
    try {
      await createPromise;
      showToast('Task created');
    } catch (err) {
      await loadBootstrap();
      showToast(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      pendingCreatesRef.current.delete(tempId);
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
        onSelect={(sel) => {
          setSelection(sel);
          setMobileSidebarOpen(false);
        }}
        onSwitchUser={handleSwitchUser}
        onOpenMembers={() => {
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
            selection.type === 'space' &&
            selection.spaceId === spaceId
          ) {
            setSelection({ type: 'everything' });
          } else if (
            (selection.type === 'folder' || selection.type === 'list') &&
            selection.spaceId === spaceId
          ) {
            setSelection({ type: 'everything' });
          }
          runOptimistic(
            (prev) => {
              const removedTaskIds = new Set(
                prev.tasks.filter((t) => t.spaceId === spaceId).map((t) => t.id)
              );
              return {
                ...prev,
                spaces: prev.spaces.filter((s) => s.id !== spaceId),
                folders: prev.folders.filter((f) => f.spaceId !== spaceId),
                lists: prev.lists.filter((l) => l.spaceId !== spaceId),
                tasks: prev.tasks.filter((t) => t.spaceId !== spaceId),
                subtasks: prev.subtasks.filter((st) => !removedTaskIds.has(st.taskId)),
                checklists: prev.checklists.filter((ch) => !removedTaskIds.has(ch.taskId)),
                comments: prev.comments.filter((c) => !removedTaskIds.has(c.taskId)),
              };
            },
            async () => {
              const realId = await resolveEntityId(spaceId);
              await api.deleteSpace(data.currentUser.id, realId);
            },
            'Space deleted'
          );
        }}
        onDeleteFolder={(folderId) => {
          if (
            (selection.type === 'folder' || selection.type === 'list') &&
            selection.folderId === folderId
          ) {
            setSelection({ type: 'everything' });
          }
          runOptimistic(
            (prev) => {
              const removedTaskIds = new Set(
                prev.tasks.filter((t) => t.folderId === folderId).map((t) => t.id)
              );
              return {
                ...prev,
                folders: prev.folders.filter((f) => f.id !== folderId),
                lists: prev.lists.filter((l) => l.folderId !== folderId),
                tasks: prev.tasks.filter((t) => t.folderId !== folderId),
                subtasks: prev.subtasks.filter((st) => !removedTaskIds.has(st.taskId)),
                checklists: prev.checklists.filter((ch) => !removedTaskIds.has(ch.taskId)),
                comments: prev.comments.filter((c) => !removedTaskIds.has(c.taskId)),
              };
            },
            async () => {
              const realId = await resolveEntityId(folderId);
              await api.deleteFolder(data.currentUser.id, realId);
            },
            'Folder deleted'
          );
        }}
        onDeleteList={(listId) => {
          if (selection.type === 'list' && selection.listId === listId) {
            setSelection({ type: 'everything' });
          }
          runOptimistic(
            (prev) => {
              const removedTaskIds = new Set(
                prev.tasks.filter((t) => t.listId === listId).map((t) => t.id)
              );
              return {
                ...prev,
                lists: prev.lists.filter((l) => l.id !== listId),
                tasks: prev.tasks.filter((t) => t.listId !== listId),
                subtasks: prev.subtasks.filter((st) => !removedTaskIds.has(st.taskId)),
                checklists: prev.checklists.filter((ch) => !removedTaskIds.has(ch.taskId)),
                comments: prev.comments.filter((c) => !removedTaskIds.has(c.taskId)),
              };
            },
            async () => {
              const realId = await resolveEntityId(listId);
              await api.deleteList(data.currentUser.id, realId);
            },
            'List deleted'
          );
        }}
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
          onStopTimer={(timeLogId) => {
            const now = new Date().toISOString();
            return runOptimistic(
              (prev) => ({
                ...prev,
                timeLogs: (prev.timeLogs || []).map((tl) =>
                  tl.id === timeLogId
                    ? {
                        ...tl,
                        isRunning: false,
                        endTime: now,
                        durationSeconds: Math.max(
                          1,
                          Math.round((Date.now() - new Date(tl.startTime).getTime()) / 1000)
                        ),
                      }
                    : tl
                ),
              }),
              async () => {
                const realId = await resolveEntityId(timeLogId);
                await api.stopTimer(data.currentUser.id, { id: realId });
              },
              'Timer stopped & logged'
            );
          }}
          onOpenTask={(taskId) => setSelectedTaskId(taskId)}
          onOpenStatuses={() => setStatusModalOpen(true)}
          onOpenColumns={() => setColumnsModalOpen(true)}
          onOpenTimesheet={() => setTimesheetOpen(true)}
          onToggleMobileSidebar={() => setMobileSidebarOpen((v) => !v)}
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
                  async () => {
                    const realId = await resolveEntityId(taskId);
                    await api.updateTask(data.currentUser.id, realId, patch);
                  }
                )
              }
              onDeleteTask={(taskId) =>
                runOptimistic(
                  (prev) => ({
                    ...prev,
                    tasks: prev.tasks.filter((t) => t.id !== taskId),
                  }),
                  async () => {
                    const realId = await resolveEntityId(taskId);
                    await api.deleteTask(data.currentUser.id, realId);
                  },
                  'Task deleted'
                )
              }
              onQuickCreateTask={createTaskOptimistic}
              onToggleSubtask={(subtaskId, completed) =>
                runOptimistic(
                  (prev) => ({
                    ...prev,
                    subtasks: prev.subtasks.map((s) =>
                      s.id === subtaskId ? { ...s, completed } : s
                    ),
                  }),
                  async () => {
                    const realId = await resolveEntityId(subtaskId);
                    await api.updateSubtask(data.currentUser.id, realId, { completed });
                  }
                )
              }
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
                setSelectedTaskIds((prev) => {
                  if (selected) {
                    const set = new Set([...prev, ...groupIds]);
                    return Array.from(set);
                  }
                  return prev.filter((id) => !groupIds.includes(id));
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
                  async () => {
                    const realId = await resolveEntityId(taskId);
                    await api.updateTask(data.currentUser.id, realId, patch);
                  }
                )
              }
              onQuickCreateTask={createTaskOptimistic}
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
              async () => {
                const realId = await resolveEntityId(taskId);
                await api.updateTask(data.currentUser.id, realId, patch);
              }
            )
          }
          onDeleteTask={(taskId) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                tasks: prev.tasks.filter((t) => t.id !== taskId),
              }),
              async () => {
                const realId = await resolveEntityId(taskId);
                await api.deleteTask(data.currentUser.id, realId);
              },
              'Task deleted'
            )
          }
          onCreateSubtask={(taskId, title) => {
            const tempId = 'temp-sub-' + Date.now().toString(36);
            const p = (async () => {
              const realTaskId = await resolveEntityId(taskId);
              const res = (await api.createSubtask(data.currentUser.id, {
                taskId: realTaskId,
                title,
              })) as unknown as { subtask?: typeof data.subtasks[number] };
              if (res?.subtask) {
                resolvedIdsRef.current.set(tempId, res.subtask.id);
                setData((curr) =>
                  curr
                    ? {
                        ...curr,
                        subtasks: curr.subtasks.map((s) =>
                          s.id === tempId ? res.subtask! : s
                        ),
                      }
                    : curr
                );
                return res.subtask.id;
              }
              return tempId;
            })();
            pendingCreatesRef.current.set(tempId, p);
            return runOptimistic(
              (prev) => ({
                ...prev,
                subtasks: [
                  ...prev.subtasks,
                  {
                    id: tempId,
                    taskId,
                    title,
                    status: 'TO DO',
                    completed: false,
                    assigneeId: null,
                    priority: 'normal',
                    dueDate: null,
                    order: prev.subtasks.length,
                    createdAt: new Date().toISOString(),
                  },
                ],
              }),
              async () => {
                try {
                  await p;
                } finally {
                  pendingCreatesRef.current.delete(tempId);
                }
              }
            );
          }}
          onToggleSubtask={(subtaskId, completed) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                subtasks: prev.subtasks.map((s) =>
                  s.id === subtaskId ? { ...s, completed } : s
                ),
              }),
              async () => {
                const realId = await resolveEntityId(subtaskId);
                await api.updateSubtask(data.currentUser.id, realId, { completed });
              }
            )
          }
          onDeleteSubtask={(subtaskId) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                subtasks: prev.subtasks.filter((s) => s.id !== subtaskId),
              }),
              async () => {
                const realId = await resolveEntityId(subtaskId);
                await api.deleteSubtask(data.currentUser.id, realId);
              }
            )
          }
          onCreateChecklist={(taskId, title) => {
            const tempId = 'temp-chk-' + Date.now().toString(36);
            const p = (async () => {
              const realTaskId = await resolveEntityId(taskId);
              const res = (await api.createChecklist(data.currentUser.id, {
                taskId: realTaskId,
                title,
              })) as unknown as { checklist?: typeof data.checklists[number] };
              if (res?.checklist) {
                resolvedIdsRef.current.set(tempId, res.checklist.id);
                setData((curr) =>
                  curr
                    ? {
                        ...curr,
                        checklists: curr.checklists.map((c) =>
                          c.id === tempId ? res.checklist! : c
                        ),
                      }
                    : curr
                );
                return res.checklist.id;
              }
              return tempId;
            })();
            pendingCreatesRef.current.set(tempId, p);
            return runOptimistic(
              (prev) => ({
                ...prev,
                checklists: [
                  ...prev.checklists,
                  {
                    id: tempId,
                    taskId,
                    title,
                    completed: false,
                    order: prev.checklists.length,
                  },
                ],
              }),
              async () => {
                try {
                  await p;
                } finally {
                  pendingCreatesRef.current.delete(tempId);
                }
              }
            );
          }}
          onToggleChecklist={(checklistId, completed) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                checklists: prev.checklists.map((c) =>
                  c.id === checklistId ? { ...c, completed } : c
                ),
              }),
              async () => {
                const realId = await resolveEntityId(checklistId);
                await api.updateChecklist(data.currentUser.id, realId, { completed });
              }
            )
          }
          onDeleteChecklist={(checklistId) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                checklists: prev.checklists.filter((c) => c.id !== checklistId),
              }),
              async () => {
                const realId = await resolveEntityId(checklistId);
                await api.deleteChecklist(data.currentUser.id, realId);
              }
            )
          }
          onCreateComment={(taskId, content) => {
            const tempId = 'temp-cmt-' + Date.now().toString(36);
            const p = (async () => {
              const realTaskId = await resolveEntityId(taskId);
              const res = (await api.createComment(data.currentUser.id, {
                taskId: realTaskId,
                content,
              })) as unknown as { comment?: typeof data.comments[number] };
              if (res?.comment) {
                resolvedIdsRef.current.set(tempId, res.comment.id);
                setData((curr) =>
                  curr
                    ? {
                        ...curr,
                        comments: curr.comments.map((c) =>
                          c.id === tempId ? res.comment! : c
                        ),
                      }
                    : curr
                );
                return res.comment.id;
              }
              return tempId;
            })();
            pendingCreatesRef.current.set(tempId, p);
            return runOptimistic(
              (prev) => ({
                ...prev,
                comments: [
                  ...prev.comments,
                  {
                    id: tempId,
                    taskId,
                    userId: prev.currentUser.id,
                    content,
                    createdAt: new Date().toISOString(),
                  },
                ],
              }),
              async () => {
                try {
                  await p;
                } finally {
                  pendingCreatesRef.current.delete(tempId);
                }
              }
            );
          }}
          onDeleteComment={(commentId) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                comments: prev.comments.filter((c) => c.id !== commentId),
              }),
              async () => {
                const realId = await resolveEntityId(commentId);
                await api.deleteComment(data.currentUser.id, realId);
              }
            )
          }
          onUpsertPermission={(userId, accessLevel) =>
            runMutation(async () => {
              const realTaskId = await resolveEntityId(selectedTask.id);
              await api.upsertPermission(data.currentUser.id, {
                entityType: 'task',
                entityId: realTaskId,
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
          onStartTimer={(taskId) => {
            const tempId = 'temp-tl-' + Date.now().toString(36);
            const now = new Date().toISOString();
            const p = (async () => {
              const realTaskId = await resolveEntityId(taskId);
              const res = await api.startTimer(data.currentUser.id, { taskId: realTaskId });
              if (res?.timeLog) {
                resolvedIdsRef.current.set(tempId, res.timeLog.id);
                setData((curr) =>
                  curr
                    ? {
                        ...curr,
                        timeLogs: (curr.timeLogs || []).map((tl) =>
                          tl.id === tempId ? res.timeLog : tl
                        ),
                      }
                    : curr
                );
                return res.timeLog.id;
              }
              return tempId;
            })();
            pendingCreatesRef.current.set(tempId, p);
            return runOptimistic(
              (prev) => ({
                ...prev,
                timeLogs: [
                  ...(prev.timeLogs || []).map((tl) =>
                    tl.userId === prev.currentUser.id && tl.isRunning
                      ? {
                          ...tl,
                          isRunning: false,
                          endTime: now,
                          durationSeconds: Math.max(
                            1,
                            Math.round((Date.now() - new Date(tl.startTime).getTime()) / 1000)
                          ),
                        }
                      : tl
                  ),
                  {
                    id: tempId,
                    taskId,
                    userId: prev.currentUser.id,
                    startTime: now,
                    endTime: null,
                    durationSeconds: 0,
                    note: '',
                    isRunning: true,
                    createdAt: now,
                  },
                ],
              }),
              async () => {
                try {
                  await p;
                } finally {
                  pendingCreatesRef.current.delete(tempId);
                }
              },
              'Timer started'
            );
          }}
          onStopTimer={(timeLogId) => {
            const now = new Date().toISOString();
            return runOptimistic(
              (prev) => ({
                ...prev,
                timeLogs: (prev.timeLogs || []).map((tl) =>
                  tl.id === timeLogId
                    ? {
                        ...tl,
                        isRunning: false,
                        endTime: now,
                        durationSeconds: Math.max(
                          1,
                          Math.round((Date.now() - new Date(tl.startTime).getTime()) / 1000)
                        ),
                      }
                    : tl
                ),
              }),
              async () => {
                const realId = await resolveEntityId(timeLogId);
                await api.stopTimer(data.currentUser.id, { id: realId });
              },
              'Timer stopped & logged'
            );
          }}
          onLogTime={(taskId, durationSeconds, note) => {
            const tempId = 'temp-tl-' + Date.now().toString(36);
            const now = new Date().toISOString();
            const p = (async () => {
              const realTaskId = await resolveEntityId(taskId);
              const res = await api.logTime(data.currentUser.id, {
                taskId: realTaskId,
                durationSeconds,
                note,
              });
              if (res?.timeLog) {
                resolvedIdsRef.current.set(tempId, res.timeLog.id);
                setData((curr) =>
                  curr
                    ? {
                        ...curr,
                        timeLogs: (curr.timeLogs || []).map((tl) =>
                          tl.id === tempId ? res.timeLog : tl
                        ),
                      }
                    : curr
                );
                return res.timeLog.id;
              }
              return tempId;
            })();
            pendingCreatesRef.current.set(tempId, p);
            return runOptimistic(
              (prev) => ({
                ...prev,
                timeLogs: [
                  ...(prev.timeLogs || []),
                  {
                    id: tempId,
                    taskId,
                    userId: prev.currentUser.id,
                    startTime: now,
                    endTime: now,
                    durationSeconds,
                    note: note || '',
                    isRunning: false,
                    createdAt: now,
                  },
                ],
              }),
              async () => {
                try {
                  await p;
                } finally {
                  pendingCreatesRef.current.delete(tempId);
                }
              },
              'Time logged'
            );
          }}
          onDeleteTimeLog={(timeLogId) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                timeLogs: (prev.timeLogs || []).filter((tl) => tl.id !== timeLogId),
              }),
              async () => {
                const realId = await resolveEntityId(timeLogId);
                await api.deleteTimeLog(data.currentUser.id, realId);
              },
              'Time entry deleted'
            )
          }
          onSaveColumns={(columns: ColumnDef[]) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                workspace: { ...prev.workspace, columns },
              }),
              async () => {
                await api.updateColumns(data.currentUser.id, columns);
              },
              'Custom field added'
            )
          }
          onAddAttachment={(payload) => {
            const tempId = 'temp-att-' + Date.now().toString(36);
            const now = new Date().toISOString();
            const p = (async () => {
              const realTaskId = await resolveEntityId(payload.taskId);
              const res = await api.addAttachment(data.currentUser.id, {
                ...payload,
                taskId: realTaskId,
              });
              resolvedIdsRef.current.set(tempId, res.attachment.id);
              setData((curr) =>
                curr
                  ? {
                      ...curr,
                      attachments: (curr.attachments || []).map((a) =>
                        a.id === tempId ? res.attachment : a
                      ),
                    }
                  : curr
              );
              return res.attachment.id;
            })();
            pendingCreatesRef.current.set(tempId, p);
            return runOptimistic(
              (prev) => ({
                ...prev,
                attachments: [
                  ...(prev.attachments || []),
                  {
                    id: tempId,
                    taskId: payload.taskId,
                    name: payload.name,
                    url: payload.url,
                    mimeType: payload.mimeType || 'link',
                    sizeLabel: payload.sizeLabel || '',
                    uploadedBy: prev.currentUser.id,
                    createdAt: now,
                  },
                ],
              }),
              async () => {
                try {
                  await p;
                } finally {
                  pendingCreatesRef.current.delete(tempId);
                }
              },
              'Attachment linked'
            );
          }}
          onUploadAttachment={async (payload) => {
            const realTaskId = await resolveEntityId(payload.taskId);
            const res = await api.uploadAttachment(data.currentUser.id, {
              ...payload,
              taskId: realTaskId,
            });
            setData((curr) =>
              curr
                ? {
                    ...curr,
                    attachments: [...(curr.attachments || []), res.attachment],
                  }
                : curr
            );
            showToast('File uploaded to Drive');
          }}
          onDeleteAttachment={(id) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                attachments: (prev.attachments || []).filter((a) => a.id !== id),
              }),
              async () => {
                const realId = await resolveEntityId(id);
                await api.deleteAttachment(data.currentUser.id, realId);
              },
              'Attachment removed'
            )
          }
          onAddDependency={(payload: {
            taskId: string;
            relatedTaskId: string;
            type: DependencyType;
          }) => {
            const tempId = 'temp-dep-' + Date.now().toString(36);
            const now = new Date().toISOString();
            const p = (async () => {
              const realTaskId = await resolveEntityId(payload.taskId);
              const realRelId = await resolveEntityId(payload.relatedTaskId);
              const res = await api.addDependency(data.currentUser.id, {
                taskId: realTaskId,
                relatedTaskId: realRelId,
                type: payload.type,
              });
              resolvedIdsRef.current.set(tempId, res.dependency.id);
              setData((curr) =>
                curr
                  ? {
                      ...curr,
                      dependencies: (curr.dependencies || []).map((d) =>
                        d.id === tempId ? res.dependency : d
                      ),
                    }
                  : curr
              );
              return res.dependency.id;
            })();
            pendingCreatesRef.current.set(tempId, p);
            return runOptimistic(
              (prev) => ({
                ...prev,
                dependencies: [
                  ...(prev.dependencies || []),
                  {
                    id: tempId,
                    taskId: payload.taskId,
                    relatedTaskId: payload.relatedTaskId,
                    type: payload.type,
                    createdBy: prev.currentUser.id,
                    createdAt: now,
                  },
                ],
              }),
              async () => {
                try {
                  await p;
                } finally {
                  pendingCreatesRef.current.delete(tempId);
                }
              },
              'Dependency linked'
            );
          }}
          onDeleteDependency={(id) =>
            runOptimistic(
              (prev) => ({
                ...prev,
                dependencies: (prev.dependencies || []).filter((d) => d.id !== id),
              }),
              async () => {
                const realId = await resolveEntityId(id);
                await api.deleteDependency(data.currentUser.id, realId);
              },
              'Dependency removed'
            )
          }
          onOpenTask={(id) => setSelectedTaskId(id)}
          onDuplicateTask={(srcTask) =>
            createTaskOptimistic({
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
          }) => createTaskOptimistic(payload)}
        />
      )}

      {/* Timesheet Modal */}
      {timesheetOpen && (
        <TimesheetModal
          data={data}
          onClose={() => setTimesheetOpen(false)}
          onSelectTask={(id) => setSelectedTaskId(id)}
        />
      )}

      {/* Floating Bulk Action Bar */}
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
              runOptimistic(
                (prev) => ({
                  ...prev,
                  tasks: prev.tasks.map((t) =>
                    ids.includes(t.id) ? { ...t, status } : t
                  ),
                }),
                async () => {
                  const realIds = await Promise.all(ids.map((id) => resolveEntityId(id)));
                  await api.batchUpdateTasks(data.currentUser.id, {
                    taskIds: realIds,
                    patch: { status },
                  });
                },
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
              runOptimistic(
                (prev) => ({
                  ...prev,
                  tasks: prev.tasks.map((t) =>
                    ids.includes(t.id) ? { ...t, priority } : t
                  ),
                }),
                async () => {
                  const realIds = await Promise.all(ids.map((id) => resolveEntityId(id)));
                  await api.batchUpdateTasks(data.currentUser.id, {
                    taskIds: realIds,
                    patch: { priority },
                  });
                },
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
              runOptimistic(
                (prev) => ({
                  ...prev,
                  tasks: prev.tasks.map((t) =>
                    ids.includes(t.id) ? { ...t, assigneeIds } : t
                  ),
                }),
                async () => {
                  const realIds = await Promise.all(ids.map((id) => resolveEntityId(id)));
                  await api.batchUpdateTasks(data.currentUser.id, {
                    taskIds: realIds,
                    patch: { assigneeIds },
                  });
                },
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

          <button
            type="button"
            className="btn-danger-sm"
            onClick={() => {
              const ids = [...selectedTaskIds];
              setSelectedTaskIds([]);
              runOptimistic(
                (prev) => ({
                  ...prev,
                  tasks: prev.tasks.filter((t) => !ids.includes(t.id)),
                }),
                async () => {
                  const realIds = await Promise.all(ids.map((id) => resolveEntityId(id)));
                  await api.batchDeleteTasks(data.currentUser.id, { taskIds: realIds });
                },
                `Deleted ${ids.length} tasks`
              );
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

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
};

export default App;
