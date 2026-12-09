import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessLevel,
  BootstrapPayload,
  ChecklistItem,
  ColumnDef,
  Comment,
  DependencyType,
  EntityType,
  StatusDef,
  Subtask,
  Task,
  TaskAttachment,
  TaskDependency,
  TaskPriority,
  TimeLog,
  WorkspaceRole,
} from '../types';
import { api, getDirectConnectionConfig, isAppsScriptHost } from '../api/client';
import { safeStorage } from '../utils/storage';

const USER_STORAGE_KEY = 'gridflow_active_user_id_v1';
const BOOTSTRAP_CACHE_KEY = 'gridflow_bootstrap_cache_v3';
const LEGACY_CACHE_PREFIXES = ['gridflow_bootstrap_cache_', 'taskflow_'];

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface ToastState {
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

function clearOldBootstrapCaches() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || k === BOOTSTRAP_CACHE_KEY) continue;
      if (LEGACY_CACHE_PREFIXES.some((p) => k.startsWith(p))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage access errors
  }
}

function readCachedBootstrap(expectedUserId?: string): BootstrapPayload | null {
  try {
    clearOldBootstrapCaches();
    const raw = safeStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BootstrapPayload;
    if (!parsed || !parsed.currentUser || !Array.isArray(parsed.tasks)) return null;
    if (expectedUserId && parsed.currentUser.id !== expectedUserId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedBootstrap(payload: BootstrapPayload) {
  try {
    clearOldBootstrapCaches();
    // Keep only recent activity entries in localStorage cache to minimize footprint
    const compactPayload: BootstrapPayload = {
      ...payload,
      activities: (payload.activities || []).slice(0, 40),
    };
    safeStorage.removeItem(BOOTSTRAP_CACHE_KEY);
    safeStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(compactPayload));
  } catch {
    // If quota is tight, clear the cache slot rather than keeping stale data
    safeStorage.removeItem(BOOTSTRAP_CACHE_KEY);
  }
}

export function useWorkspace() {
  const initialUserId = safeStorage.getItem(USER_STORAGE_KEY) || '';
  const [initialCache] = useState<BootstrapPayload | null>(() =>
    readCachedBootstrap(initialUserId)
  );
  const [data, setData] = useState<BootstrapPayload | null>(initialCache);
  const [activeUserId, setActiveUserId] = useState<string>(initialUserId);
  const [loading, setLoading] = useState(!initialCache);
  const [isRefreshing, setIsRefreshing] = useState(Boolean(initialCache));
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [backendModeLabel, setBackendModeLabel] = useState('Google Sheets (Apps Script)');

  const pendingCreatesRef = useRef<Map<string, Promise<string>>>(new Map());
  const resolvedIdsRef = useRef<Map<string, string>>(new Map());
  const lastSyncVersionRef = useRef<string | null>(initialCache?.syncVersion || null);
  const pendingSavesRef = useRef(0);
  const savedResetTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pendingDeleteTimersRef = useRef<Map<string, number>>(new Map());

  const beginSave = useCallback(() => {
    pendingSavesRef.current += 1;
    if (savedResetTimerRef.current) {
      window.clearTimeout(savedResetTimerRef.current);
      savedResetTimerRef.current = null;
    }
    setSaveStatus('saving');
  }, []);

  const endSave = useCallback((ok: boolean) => {
    pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
    if (pendingSavesRef.current === 0) {
      setSaveStatus(ok ? 'saved' : 'error');
      if (savedResetTimerRef.current) {
        window.clearTimeout(savedResetTimerRef.current);
      }
      savedResetTimerRef.current = window.setTimeout(() => {
        setSaveStatus((curr) => (curr === 'saving' ? curr : 'idle'));
      }, ok ? 2500 : 4500);
    }
  }, []);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingSavesRef.current > 0 || pendingDeleteTimersRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const resolveEntityId = useCallback(async (id: string): Promise<string> => {
    const mapped = resolvedIdsRef.current.get(id);
    if (mapped) return mapped;
    const pending = pendingCreatesRef.current.get(id);
    if (pending) {
      return await pending;
    }
    return id;
  }, []);

  const showToast = useCallback(
    (msg: string, options?: { undoLabel?: string; onUndo?: () => void; durationMs?: number }) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      const next: ToastState = {
        message: msg,
        undoLabel: options?.undoLabel,
        onUndo: options?.onUndo,
      };
      setToast(next);
      toastTimerRef.current = window.setTimeout(() => {
        setToast((curr) => (curr === next ? null : curr));
      }, options?.durationMs ?? (options?.onUndo ? 5500 : 3200));
    },
    []
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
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
        if (!silent) {
          setError(null);
          setIsRefreshing(true);
        }
        const payload = await api.getBootstrap(uid);
        setData(payload);
        writeCachedBootstrap(payload);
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
        setLoading(false);
        setIsRefreshing(false);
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

  const switchUser = useCallback(
    async (userId: string) => {
      safeStorage.removeItem(BOOTSTRAP_CACHE_KEY);
      setActiveUserId(userId);
      safeStorage.setItem(USER_STORAGE_KEY, userId);
      await loadBootstrap(userId);
    },
    [loadBootstrap]
  );

  const runMutation = useCallback(
    async (fn: () => Promise<void>, successMsg?: string) => {
      beginSave();
      try {
        await fn();
        await loadBootstrap(undefined, true);
        endSave(true);
        if (successMsg) showToast(successMsg);
      } catch (err) {
        endSave(false);
        showToast(err instanceof Error ? err.message : 'Action failed');
      }
    },
    [beginSave, endSave, loadBootstrap, showToast]
  );

  const runOptimistic = useCallback(
    async (
      applyPatch: (prev: BootstrapPayload) => BootstrapPayload,
      fn: () => Promise<unknown>,
      successMsg?: string
    ) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = applyPatch(prev);
        writeCachedBootstrap(next);
        return next;
      });
      beginSave();
      try {
        await fn();
        endSave(true);
        if (successMsg) showToast(successMsg);
      } catch (err) {
        endSave(false);
        await loadBootstrap(undefined, true);
        showToast(err instanceof Error ? err.message : 'Action failed');
      }
    },
    [beginSave, endSave, loadBootstrap, showToast]
  );

  const createOptimisticEntity = useCallback(
    async <T extends { id: string }>(opts: {
      prefix: string;
      tempItem: T;
      insert: (prev: BootstrapPayload, item: T) => BootstrapPayload;
      replace: (prev: BootstrapPayload, tempId: string, realItem: T) => BootstrapPayload;
      remoteCall: () => Promise<T | null>;
      successMsg?: string;
      onResolved?: (tempId: string, realId: string) => void;
    }): Promise<void> => {
      const tempId = opts.tempItem.id;
      const p = (async () => {
        const realItem = await opts.remoteCall();
        if (realItem) {
          resolvedIdsRef.current.set(tempId, realItem.id);
          opts.onResolved?.(tempId, realItem.id);
          setData((curr) => (curr ? opts.replace(curr, tempId, realItem) : curr));
          return realItem.id;
        }
        return tempId;
      })();

      pendingCreatesRef.current.set(tempId, p);
      await runOptimistic(
        (prev) => opts.insert(prev, opts.tempItem),
        async () => {
          try {
            await p;
          } finally {
            pendingCreatesRef.current.delete(tempId);
          }
        },
        opts.successMsg
      );
    },
    [runOptimistic]
  );

  const uid = data?.currentUser.id || '';

  const actions = {
    // Tasks
    createTask: async (
      payload: Partial<Task> & { listId: string; title: string },
      onResolved?: (tempId: string, realId: string) => void
    ) => {
      if (!data) return;
      const listObj = data.lists.find((l) => l.id === payload.listId);
      const spaceObj = listObj ? data.spaces.find((s) => s.id === listObj.spaceId) : undefined;
      const tempId =
        'temp-task-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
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
        creatorId: uid,
        dueDate: payload.dueDate ?? null,
        startDate: payload.startDate ?? null,
        tags: payload.tags || [],
        customFields: payload.customFields || {},
        timeEstimateMinutes: payload.timeEstimateMinutes ?? null,
        order: data.tasks.length,
        createdAt: now,
        updatedAt: now,
      };

      await createOptimisticEntity<Task>({
        prefix: 'temp-task-',
        tempItem: tempTask,
        insert: (prev, item) => ({
          ...prev,
          tasks: [...prev.tasks, item],
          effectivePermissions: {
            ...prev.effectivePermissions,
            tasks: {
              ...prev.effectivePermissions.tasks,
              [item.id]: prev.effectivePermissions.lists[payload.listId] || 'edit',
            },
          },
        }),
        replace: (prev, tId, real) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === tId ? real : t)),
          effectivePermissions: {
            ...prev.effectivePermissions,
            tasks: {
              ...prev.effectivePermissions.tasks,
              [real.id]: prev.effectivePermissions.lists[real.listId] || 'edit',
            },
          },
        }),
        remoteCall: async () => {
          const res = (await api.createTask(uid, payload)) as unknown as
            | { task?: Task }
            | Task;
          return (res as { task?: Task }).task || (res as Task);
        },
        successMsg: 'Task created',
        onResolved,
      });
    },

    updateTask: (taskId: string, patch: Partial<Task>) =>
      runOptimistic(
        (prev) => {
          const targetList = patch.listId
            ? prev.lists.find((l) => l.id === patch.listId)
            : undefined;
          const enrichedPatch: Partial<Task> = targetList
            ? {
                ...patch,
                spaceId: targetList.spaceId,
                folderId: targetList.folderId ?? null,
              }
            : patch;
          return {
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === taskId ? { ...t, ...enrichedPatch } : t
            ),
          };
        },
        async () => {
          const realId = await resolveEntityId(taskId);
          await api.updateTask(uid, realId, patch);
        }
      ),

    deleteTask: async (taskId: string) => {
      if (!data) return;
      const snapshotTask = data.tasks.find((t) => t.id === taskId);
      if (!snapshotTask) return;
      const snapshotSubtasks = data.subtasks.filter((s) => s.taskId === taskId);
      const snapshotChecklists = data.checklists.filter((c) => c.taskId === taskId);
      const snapshotComments = data.comments.filter((c) => c.taskId === taskId);
      const snapshotTimeLogs = (data.timeLogs || []).filter((tl) => tl.taskId === taskId);
      const snapshotAttachments = (data.attachments || []).filter((a) => a.taskId === taskId);
      const snapshotDeps = (data.dependencies || []).filter(
        (d) => d.taskId === taskId || d.relatedTaskId === taskId
      );

      setData((prev) => {
        if (!prev) return prev;
        const next: BootstrapPayload = {
          ...prev,
          tasks: prev.tasks.filter((t) => t.id !== taskId),
          subtasks: prev.subtasks.filter((s) => s.taskId !== taskId),
          checklists: prev.checklists.filter((c) => c.taskId !== taskId),
          comments: prev.comments.filter((c) => c.taskId !== taskId),
          timeLogs: (prev.timeLogs || []).filter((tl) => tl.taskId !== taskId),
          attachments: (prev.attachments || []).filter((a) => a.taskId !== taskId),
          dependencies: (prev.dependencies || []).filter(
            (d) => d.taskId !== taskId && d.relatedTaskId !== taskId
          ),
        };
        writeCachedBootstrap(next);
        return next;
      });

      const timerKey = 'del-' + taskId + '-' + Date.now();
      const timerId = window.setTimeout(async () => {
        pendingDeleteTimersRef.current.delete(timerKey);
        beginSave();
        try {
          const realId = await resolveEntityId(taskId);
          await api.deleteTask(uid, realId);
          endSave(true);
        } catch (err) {
          endSave(false);
          await loadBootstrap(undefined, true);
          showToast(err instanceof Error ? err.message : 'Failed to delete task');
        }
      }, 5000);
      pendingDeleteTimersRef.current.set(timerKey, timerId);

      showToast(`Deleted "${snapshotTask.title}"`, {
        undoLabel: 'Undo',
        durationMs: 5200,
        onUndo: () => {
          const activeTimer = pendingDeleteTimersRef.current.get(timerKey);
          if (activeTimer) {
            window.clearTimeout(activeTimer);
            pendingDeleteTimersRef.current.delete(timerKey);
          }
          setData((prev) => {
            if (!prev) return prev;
            if (prev.tasks.some((t) => t.id === snapshotTask.id)) return prev;
            const next: BootstrapPayload = {
              ...prev,
              tasks: [...prev.tasks, snapshotTask],
              subtasks: [...prev.subtasks, ...snapshotSubtasks],
              checklists: [...prev.checklists, ...snapshotChecklists],
              comments: [...prev.comments, ...snapshotComments],
              timeLogs: [...(prev.timeLogs || []), ...snapshotTimeLogs],
              attachments: [...(prev.attachments || []), ...snapshotAttachments],
              dependencies: [...(prev.dependencies || []), ...snapshotDeps],
            };
            writeCachedBootstrap(next);
            return next;
          });
          showToast('Task restored');
        },
      });
    },

    batchUpdateTasks: (taskIds: string[], patch: Partial<Task>, msg?: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (taskIds.includes(t.id) ? { ...t, ...patch } : t)),
        }),
        async () => {
          const realIds = await Promise.all(taskIds.map((id) => resolveEntityId(id)));
          await api.batchUpdateTasks(uid, { taskIds: realIds, patch });
        },
        msg
      ),

    batchDeleteTasks: async (taskIds: string[]) => {
      if (!data || taskIds.length === 0) return;
      const idSet = new Set(taskIds);
      const snapshotTasks = data.tasks.filter((t) => idSet.has(t.id));
      const snapshotSubtasks = data.subtasks.filter((s) => idSet.has(s.taskId));
      const snapshotChecklists = data.checklists.filter((c) => idSet.has(c.taskId));
      const snapshotComments = data.comments.filter((c) => idSet.has(c.taskId));
      const snapshotTimeLogs = (data.timeLogs || []).filter((tl) => idSet.has(tl.taskId));
      const snapshotAttachments = (data.attachments || []).filter((a) => idSet.has(a.taskId));
      const snapshotDeps = (data.dependencies || []).filter(
        (d) => idSet.has(d.taskId) || idSet.has(d.relatedTaskId)
      );

      setData((prev) => {
        if (!prev) return prev;
        const next: BootstrapPayload = {
          ...prev,
          tasks: prev.tasks.filter((t) => !idSet.has(t.id)),
          subtasks: prev.subtasks.filter((s) => !idSet.has(s.taskId)),
          checklists: prev.checklists.filter((c) => !idSet.has(c.taskId)),
          comments: prev.comments.filter((c) => !idSet.has(c.taskId)),
          timeLogs: (prev.timeLogs || []).filter((tl) => !idSet.has(tl.taskId)),
          attachments: (prev.attachments || []).filter((a) => !idSet.has(a.taskId)),
          dependencies: (prev.dependencies || []).filter(
            (d) => !idSet.has(d.taskId) && !idSet.has(d.relatedTaskId)
          ),
        };
        writeCachedBootstrap(next);
        return next;
      });

      const timerKey = 'bdel-' + Date.now();
      const timerId = window.setTimeout(async () => {
        pendingDeleteTimersRef.current.delete(timerKey);
        beginSave();
        try {
          const realIds = await Promise.all(taskIds.map((id) => resolveEntityId(id)));
          await api.batchDeleteTasks(uid, { taskIds: realIds });
          endSave(true);
        } catch (err) {
          endSave(false);
          await loadBootstrap(undefined, true);
          showToast(err instanceof Error ? err.message : 'Failed to delete tasks');
        }
      }, 5000);
      pendingDeleteTimersRef.current.set(timerKey, timerId);

      showToast(`Deleted ${snapshotTasks.length} tasks`, {
        undoLabel: 'Undo',
        durationMs: 5200,
        onUndo: () => {
          const activeTimer = pendingDeleteTimersRef.current.get(timerKey);
          if (activeTimer) {
            window.clearTimeout(activeTimer);
            pendingDeleteTimersRef.current.delete(timerKey);
          }
          setData((prev) => {
            if (!prev) return prev;
            const existingIds = new Set(prev.tasks.map((t) => t.id));
            const tasksToRestore = snapshotTasks.filter((t) => !existingIds.has(t.id));
            const next: BootstrapPayload = {
              ...prev,
              tasks: [...prev.tasks, ...tasksToRestore],
              subtasks: [...prev.subtasks, ...snapshotSubtasks],
              checklists: [...prev.checklists, ...snapshotChecklists],
              comments: [...prev.comments, ...snapshotComments],
              timeLogs: [...(prev.timeLogs || []), ...snapshotTimeLogs],
              attachments: [...(prev.attachments || []), ...snapshotAttachments],
              dependencies: [...(prev.dependencies || []), ...snapshotDeps],
            };
            writeCachedBootstrap(next);
            return next;
          });
          showToast(`Restored ${snapshotTasks.length} tasks`);
        },
      });
    },

    // Subtasks
    createSubtask: (taskId: string, title: string) => {
      const tempId = 'temp-sub-' + Date.now().toString(36);
      const tempSub: Subtask = {
        id: tempId,
        taskId,
        title,
        status: 'TO DO',
        completed: false,
        assigneeId: null,
        priority: 'normal',
        dueDate: null,
        order: data?.subtasks.filter((s) => s.taskId === taskId).length || 0,
        createdAt: new Date().toISOString(),
      };
      return createOptimisticEntity<Subtask>({
        prefix: 'temp-sub-',
        tempItem: tempSub,
        insert: (prev, item) => ({ ...prev, subtasks: [...prev.subtasks, item] }),
        replace: (prev, tId, real) => ({
          ...prev,
          subtasks: prev.subtasks.map((s) => (s.id === tId ? real : s)),
        }),
        remoteCall: async () => {
          const realTaskId = await resolveEntityId(taskId);
          const res = (await api.createSubtask(uid, {
            taskId: realTaskId,
            title,
          })) as unknown as { subtask?: Subtask } | Subtask;
          return (res as { subtask?: Subtask }).subtask || (res as Subtask);
        },
      });
    },

    toggleSubtask: (subtaskId: string, completed: boolean) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          subtasks: prev.subtasks.map((s) =>
            s.id === subtaskId ? { ...s, completed } : s
          ),
        }),
        async () => {
          const realId = await resolveEntityId(subtaskId);
          await api.updateSubtask(uid, realId, { completed });
        }
      ),

    deleteSubtask: (subtaskId: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          subtasks: prev.subtasks.filter((s) => s.id !== subtaskId),
        }),
        async () => {
          const realId = await resolveEntityId(subtaskId);
          await api.deleteSubtask(uid, realId);
        }
      ),

    // Checklists
    createChecklist: (taskId: string, title: string) => {
      const tempId = 'temp-chk-' + Date.now().toString(36);
      const tempChk: ChecklistItem = {
        id: tempId,
        taskId,
        title,
        completed: false,
        order: data?.checklists.filter((c) => c.taskId === taskId).length || 0,
      };
      return createOptimisticEntity<ChecklistItem>({
        prefix: 'temp-chk-',
        tempItem: tempChk,
        insert: (prev, item) => ({ ...prev, checklists: [...prev.checklists, item] }),
        replace: (prev, tId, real) => ({
          ...prev,
          checklists: prev.checklists.map((c) => (c.id === tId ? real : c)),
        }),
        remoteCall: async () => {
          const realTaskId = await resolveEntityId(taskId);
          const res = (await api.createChecklist(uid, {
            taskId: realTaskId,
            title,
          })) as unknown as { checklist?: ChecklistItem } | ChecklistItem;
          return (res as { checklist?: ChecklistItem }).checklist || (res as ChecklistItem);
        },
      });
    },

    toggleChecklist: (checklistId: string, completed: boolean) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          checklists: prev.checklists.map((c) =>
            c.id === checklistId ? { ...c, completed } : c
          ),
        }),
        async () => {
          const realId = await resolveEntityId(checklistId);
          await api.updateChecklist(uid, realId, { completed });
        }
      ),

    deleteChecklist: (checklistId: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          checklists: prev.checklists.filter((c) => c.id !== checklistId),
        }),
        async () => {
          const realId = await resolveEntityId(checklistId);
          await api.deleteChecklist(uid, realId);
        }
      ),

    // Comments
    createComment: (taskId: string, content: string) => {
      const tempId = 'temp-cmt-' + Date.now().toString(36);
      const tempCmt: Comment = {
        id: tempId,
        taskId,
        userId: uid,
        content,
        createdAt: new Date().toISOString(),
      };
      return createOptimisticEntity<Comment>({
        prefix: 'temp-cmt-',
        tempItem: tempCmt,
        insert: (prev, item) => ({ ...prev, comments: [...prev.comments, item] }),
        replace: (prev, tId, real) => ({
          ...prev,
          comments: prev.comments.map((c) => (c.id === tId ? real : c)),
        }),
        remoteCall: async () => {
          const realTaskId = await resolveEntityId(taskId);
          const res = (await api.createComment(uid, {
            taskId: realTaskId,
            content,
          })) as unknown as { comment?: Comment } | Comment;
          return (res as { comment?: Comment }).comment || (res as Comment);
        },
      });
    },

    deleteComment: (commentId: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          comments: prev.comments.filter((c) => c.id !== commentId),
        }),
        async () => {
          const realId = await resolveEntityId(commentId);
          await api.deleteComment(uid, realId);
        }
      ),

    // Permissions
    upsertPermission: (
      entityType: EntityType,
      entityId: string,
      targetKey: string,
      accessLevel: AccessLevel
    ) =>
      runMutation(async () => {
        const realId = await resolveEntityId(entityId);
        const isTeam = targetKey.startsWith('team:');
        await api.upsertPermission(uid, {
          entityType,
          entityId: realId,
          ...(isTeam ? { teamId: targetKey.slice(5) } : { userId: targetKey }),
          accessLevel,
        });
      }, 'Permission updated'),

    deletePermission: (permissionId: string) =>
      runMutation(async () => {
        await api.deletePermission(uid, permissionId);
      }, 'Permission revoked'),

    // Time Tracking
    startTimer: (taskId: string) => {
      const tempId = 'temp-tl-' + Date.now().toString(36);
      const now = new Date().toISOString();
      const tempLog: TimeLog = {
        id: tempId,
        taskId,
        userId: uid,
        startTime: now,
        endTime: null,
        durationSeconds: 0,
        note: '',
        isRunning: true,
        createdAt: now,
      };
      return createOptimisticEntity<TimeLog>({
        prefix: 'temp-tl-',
        tempItem: tempLog,
        insert: (prev, item) => ({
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
            item,
          ],
        }),
        replace: (prev, tId, real) => ({
          ...prev,
          timeLogs: (prev.timeLogs || []).map((tl) => (tl.id === tId ? real : tl)),
        }),
        remoteCall: async () => {
          const realTaskId = await resolveEntityId(taskId);
          const res = await api.startTimer(uid, { taskId: realTaskId });
          return res?.timeLog || null;
        },
        successMsg: 'Timer started',
      });
    },

    stopTimer: (timeLogId: string) => {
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
          await api.stopTimer(uid, { id: realId });
        },
        'Timer stopped & logged'
      );
    },

    logTime: (taskId: string, durationSeconds: number, note?: string) => {
      const tempId = 'temp-tl-' + Date.now().toString(36);
      const now = new Date().toISOString();
      const tempLog: TimeLog = {
        id: tempId,
        taskId,
        userId: uid,
        startTime: now,
        endTime: now,
        durationSeconds,
        note: note || '',
        isRunning: false,
        createdAt: now,
      };
      return createOptimisticEntity<TimeLog>({
        prefix: 'temp-tl-',
        tempItem: tempLog,
        insert: (prev, item) => ({
          ...prev,
          timeLogs: [...(prev.timeLogs || []), item],
        }),
        replace: (prev, tId, real) => ({
          ...prev,
          timeLogs: (prev.timeLogs || []).map((tl) => (tl.id === tId ? real : tl)),
        }),
        remoteCall: async () => {
          const realTaskId = await resolveEntityId(taskId);
          const res = await api.logTime(uid, {
            taskId: realTaskId,
            durationSeconds,
            note,
          });
          return res?.timeLog || null;
        },
        successMsg: 'Time logged',
      });
    },

    deleteTimeLog: (timeLogId: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          timeLogs: (prev.timeLogs || []).filter((tl) => tl.id !== timeLogId),
        }),
        async () => {
          const realId = await resolveEntityId(timeLogId);
          await api.deleteTimeLog(uid, realId);
        },
        'Time entry deleted'
      ),

    // Columns & Statuses
    saveStatuses: (spaceId: string, statuses: StatusDef[]) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          spaces: prev.spaces.map((s) =>
            s.id === spaceId ? { ...s, statuses } : s
          ),
        }),
        async () => {
          const realId = await resolveEntityId(spaceId);
          await api.updateSpace(uid, realId, { statuses });
        },
        'Statuses updated'
      ),

    saveColumns: (columns: ColumnDef[], msg: string = 'Columns updated') =>
      runOptimistic(
        (prev) => ({
          ...prev,
          workspace: { ...prev.workspace, columns },
        }),
        async () => {
          await api.updateColumns(uid, columns);
        },
        msg
      ),

    // Attachments
    addAttachment: (payload: {
      taskId: string;
      name: string;
      url: string;
      mimeType?: string;
      sizeLabel?: string;
    }) => {
      const tempId = 'temp-att-' + Date.now().toString(36);
      const tempAtt: TaskAttachment = {
        id: tempId,
        taskId: payload.taskId,
        name: payload.name,
        url: payload.url,
        mimeType: payload.mimeType || 'link',
        sizeLabel: payload.sizeLabel || '',
        uploadedBy: uid,
        createdAt: new Date().toISOString(),
      };
      return createOptimisticEntity<TaskAttachment>({
        prefix: 'temp-att-',
        tempItem: tempAtt,
        insert: (prev, item) => ({
          ...prev,
          attachments: [...(prev.attachments || []), item],
        }),
        replace: (prev, tId, real) => ({
          ...prev,
          attachments: (prev.attachments || []).map((a) => (a.id === tId ? real : a)),
        }),
        remoteCall: async () => {
          const realTaskId = await resolveEntityId(payload.taskId);
          const res = await api.addAttachment(uid, { ...payload, taskId: realTaskId });
          return res.attachment;
        },
        successMsg: 'Attachment linked',
      });
    },

    uploadAttachment: async (payload: {
      taskId: string;
      name: string;
      mimeType: string;
      base64Data: string;
      sizeLabel?: string;
    }) => {
      const realTaskId = await resolveEntityId(payload.taskId);
      const res = await api.uploadAttachment(uid, { ...payload, taskId: realTaskId });
      setData((curr) =>
        curr
          ? { ...curr, attachments: [...(curr.attachments || []), res.attachment] }
          : curr
      );
      showToast('File uploaded to Drive');
    },

    deleteAttachment: (id: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          attachments: (prev.attachments || []).filter((a) => a.id !== id),
        }),
        async () => {
          const realId = await resolveEntityId(id);
          await api.deleteAttachment(uid, realId);
        },
        'Attachment removed'
      ),

    // Dependencies
    addDependency: (payload: {
      taskId: string;
      relatedTaskId: string;
      type: DependencyType;
    }) => {
      const tempId = 'temp-dep-' + Date.now().toString(36);
      const tempDep: TaskDependency = {
        id: tempId,
        taskId: payload.taskId,
        relatedTaskId: payload.relatedTaskId,
        type: payload.type,
        createdBy: uid,
        createdAt: new Date().toISOString(),
      };
      return createOptimisticEntity<TaskDependency>({
        prefix: 'temp-dep-',
        tempItem: tempDep,
        insert: (prev, item) => ({
          ...prev,
          dependencies: [...(prev.dependencies || []), item],
        }),
        replace: (prev, tId, real) => ({
          ...prev,
          dependencies: (prev.dependencies || []).map((d) => (d.id === tId ? real : d)),
        }),
        remoteCall: async () => {
          const realTaskId = await resolveEntityId(payload.taskId);
          const realRelId = await resolveEntityId(payload.relatedTaskId);
          const res = await api.addDependency(uid, {
            taskId: realTaskId,
            relatedTaskId: realRelId,
            type: payload.type,
          });
          return res.dependency;
        },
        successMsg: 'Dependency linked',
      });
    },

    deleteDependency: (id: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          dependencies: (prev.dependencies || []).filter((d) => d.id !== id),
        }),
        async () => {
          const realId = await resolveEntityId(id);
          await api.deleteDependency(uid, realId);
        },
        'Dependency removed'
      ),

    // Spaces, Folders, Lists, Users
    createSpace: (payload: { name: string; color: string; isPrivate: boolean }) =>
      runMutation(async () => {
        await api.createSpace(uid, payload);
      }, 'Space created'),

    deleteSpace: (spaceId: string) =>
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
          await api.deleteSpace(uid, realId);
        },
        'Space deleted'
      ),

    renameSpace: (spaceId: string, name: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          spaces: prev.spaces.map((s) => (s.id === spaceId ? { ...s, name } : s)),
        }),
        async () => {
          const realId = await resolveEntityId(spaceId);
          await api.updateSpace(uid, realId, { name });
        },
        'Space renamed'
      ),

    duplicateSpace: (spaceId: string) =>
      runMutation(async () => {
        const realId = await resolveEntityId(spaceId);
        await api.duplicateEntity(uid, 'space', realId);
      }, 'Space duplicated'),

    duplicateFolder: (folderId: string) =>
      runMutation(async () => {
        const realId = await resolveEntityId(folderId);
        await api.duplicateEntity(uid, 'folder', realId);
      }, 'Folder duplicated'),

    duplicateList: (listId: string) =>
      runMutation(async () => {
        const realId = await resolveEntityId(listId);
        await api.duplicateEntity(uid, 'list', realId);
      }, 'List duplicated'),

    createFolder: (payload: { spaceId: string; name: string; isPrivate: boolean }) =>
      runMutation(async () => {
        await api.createFolder(uid, payload);
      }, 'Folder created'),

    deleteFolder: (folderId: string) =>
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
          await api.deleteFolder(uid, realId);
        },
        'Folder deleted'
      ),

    renameFolder: (folderId: string, name: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          folders: prev.folders.map((f) => (f.id === folderId ? { ...f, name } : f)),
        }),
        async () => {
          const realId = await resolveEntityId(folderId);
          await api.updateFolder(uid, realId, { name });
        },
        'Folder renamed'
      ),

    createList: (payload: {
      spaceId: string;
      folderId: string | null;
      name: string;
      description: string;
      isPrivate: boolean;
    }) =>
      runMutation(async () => {
        await api.createList(uid, payload);
      }, 'List created'),

    deleteList: (listId: string) =>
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
          await api.deleteList(uid, realId);
        },
        'List deleted'
      ),

    renameList: (listId: string, name: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          lists: prev.lists.map((l) => (l.id === listId ? { ...l, name } : l)),
        }),
        async () => {
          const realId = await resolveEntityId(listId);
          await api.updateList(uid, realId, { name });
        },
        'List renamed'
      ),

    createUser: (payload: { name: string; email: string; workspaceRole: WorkspaceRole }) =>
      runMutation(async () => {
        await api.createUser(uid, payload);
      }, 'Member invited'),

    updateUserRole: (targetId: string, role: WorkspaceRole) =>
      runMutation(async () => {
        await api.updateUserRole(uid, targetId, role);
      }, 'Role updated'),

    // Teams (User Groups)
    createTeam: (payload: { name: string; description?: string; color?: string; memberIds: string[] }) =>
      runMutation(async () => {
        await api.createTeam(uid, payload);
      }, 'Team created'),

    updateTeam: (
      teamId: string,
      payload: { name?: string; description?: string; color?: string; memberIds?: string[] }
    ) =>
      runMutation(async () => {
        await api.updateTeam(uid, teamId, payload);
      }, 'Team updated'),

    deleteTeam: (teamId: string) =>
      runMutation(async () => {
        await api.deleteTeam(uid, teamId);
      }, 'Team deleted'),

    importFromSheet: async (payload: {
      spreadsheetUrlOrId: string;
      sheetName?: string;
      targetListId: string;
    }) => {
      const res = await api.importFromSheet(uid, payload);
      await loadBootstrap(undefined, true);
      showToast(`Imported ${res.importedCount} tasks`);
      return res;
    },
  };

  return {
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
  };
}
