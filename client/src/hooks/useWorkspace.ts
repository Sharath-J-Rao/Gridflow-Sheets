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

export function useWorkspace() {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [activeUserId, setActiveUserId] = useState<string>(
    () => safeStorage.getItem(USER_STORAGE_KEY) || ''
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [backendModeLabel, setBackendModeLabel] = useState('Google Sheets (Apps Script)');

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

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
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

  const switchUser = useCallback(
    async (userId: string) => {
      setActiveUserId(userId);
      safeStorage.setItem(USER_STORAGE_KEY, userId);
      await loadBootstrap(userId);
    },
    [loadBootstrap]
  );

  const runMutation = useCallback(
    async (fn: () => Promise<void>, successMsg?: string) => {
      try {
        await fn();
        await loadBootstrap();
        if (successMsg) showToast(successMsg);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Action failed');
      }
    },
    [loadBootstrap, showToast]
  );

  const runOptimistic = useCallback(
    async (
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
    },
    [loadBootstrap, showToast]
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
        (prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
        }),
        async () => {
          const realId = await resolveEntityId(taskId);
          await api.updateTask(uid, realId, patch);
        }
      ),

    deleteTask: (taskId: string) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          tasks: prev.tasks.filter((t) => t.id !== taskId),
        }),
        async () => {
          const realId = await resolveEntityId(taskId);
          await api.deleteTask(uid, realId);
        },
        'Task deleted'
      ),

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

    batchDeleteTasks: (taskIds: string[]) =>
      runOptimistic(
        (prev) => ({
          ...prev,
          tasks: prev.tasks.filter((t) => !taskIds.includes(t.id)),
        }),
        async () => {
          const realIds = await Promise.all(taskIds.map((id) => resolveEntityId(id)));
          await api.batchDeleteTasks(uid, { taskIds: realIds });
        },
        `Deleted ${taskIds.length} tasks`
      ),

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
      targetUserId: string,
      accessLevel: AccessLevel
    ) =>
      runMutation(async () => {
        const realId = await resolveEntityId(entityId);
        await api.upsertPermission(uid, {
          entityType,
          entityId: realId,
          userId: targetUserId,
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

    createUser: (payload: { name: string; email: string; workspaceRole: WorkspaceRole }) =>
      runMutation(async () => {
        await api.createUser(uid, payload);
      }, 'Member invited'),

    updateUserRole: (targetId: string, role: WorkspaceRole) =>
      runMutation(async () => {
        await api.updateUserRole(uid, targetId, role);
      }, 'Role updated'),
  };

  return {
    data,
    activeUserId,
    loading,
    error,
    toast,
    backendModeLabel,
    loadBootstrap,
    switchUser,
    actions,
  };
}
