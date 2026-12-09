import {
  AccessLevel,
  BootstrapPayload,
  ChecklistItem,
  ColumnDef,
  Comment,
  DependencyType,
  DirectConnectionConfig,
  EntityType,
  Folder,
  PermissionEntry,
  Space,
  StatusDef,
  Subtask,
  Task,
  TaskAttachment,
  TaskDependency,
  TaskList,
  TimeLog,
  User,
  WorkspaceRole,
} from '../types';
import { safeStorage } from '../utils/storage';

const DIRECT_CONFIG_KEY = 'gridflow_direct_config_v1';

interface GasRunner {
  withSuccessHandler: (cb: (res: unknown) => void) => {
    withFailureHandler: (errCb: (err: unknown) => void) => {
      gasApi: (action: string, userId: string, payload: Record<string, unknown>) => void;
    };
  };
}

function getGasRunner(): GasRunner | null {
  if (typeof window === 'undefined') return null;
  const g = (window as unknown as { google?: { script?: { run?: GasRunner } } }).google;
  return g?.script?.run ?? null;
}

export function isAppsScriptHost(): boolean {
  return getGasRunner() !== null;
}

function gasRun<T>(
  action: string,
  userId: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  const runner = getGasRunner();
  if (!runner) {
    return Promise.reject(new Error('Not running inside Google Apps Script HtmlService.'));
  }
  return new Promise<T>((resolve, reject) => {
    runner
      .withSuccessHandler((res: unknown) => {
        try {
          const parsed = typeof res === 'string' ? JSON.parse(res) : res;
          const errObj = parsed as { error?: string } | null;
          if (errObj?.error) {
            reject(new Error(errObj.error));
            return;
          }
          resolve(parsed as T);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      })
      .withFailureHandler((err: unknown) => {
        reject(err instanceof Error ? err : new Error(String(err)));
      })
      .gasApi(action, userId, payload);
  });
}

export function getDirectConnectionConfig(): DirectConnectionConfig {
  try {
    const raw = safeStorage.getItem(DIRECT_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DirectConnectionConfig;
      return {
        transport: 'direct_apps_script',
        directAppsScriptUrl: parsed.directAppsScriptUrl || '',
      };
    }
  } catch {
    // ignore storage/JSON errors
  }
  return { transport: 'direct_apps_script', directAppsScriptUrl: '' };
}

export function saveDirectConnectionConfig(cfg: DirectConnectionConfig): void {
  safeStorage.setItem(DIRECT_CONFIG_KEY, JSON.stringify(cfg));
}

async function appsScriptGet<T>(
  baseUrl: string,
  action: string,
  params: Record<string, string> = {}
): Promise<T> {
  const url = new URL(baseUrl);
  url.searchParams.set('action', action);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString(), { method: 'GET' });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Invalid response from Apps Script: ${text.slice(0, 160)}`);
  }
  const errObj = data as { error?: string; status?: number } | null;
  if (!res.ok || errObj?.error) {
    throw new Error(errObj?.error || `Apps Script error (${res.status})`);
  }
  return data as T;
}

async function appsScriptPost<T>(
  baseUrl: string,
  action: string,
  userId: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  const res = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, userId, payload }),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Invalid response from Apps Script: ${text.slice(0, 160)}`);
  }
  const errObj = data as { error?: string; status?: number } | null;
  if (!res.ok || errObj?.error) {
    throw new Error(errObj?.error || `Apps Script error (${res.status})`);
  }
  return data as T;
}

function getDirectUrlOrThrow(): string {
  const cfg = getDirectConnectionConfig();
  const url = cfg.directAppsScriptUrl.trim();
  if (!url) {
    throw new Error(
      'Not connected to Google Sheets. Open this app from your Google Apps Script Web App URL or configure a Web App URL in Backend Settings.'
    );
  }
  return url;
}

async function callAction<T>(
  action: string,
  userId: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  if (isAppsScriptHost()) {
    return gasRun<T>(action, userId, payload);
  }
  return appsScriptPost<T>(getDirectUrlOrThrow(), action, userId, payload);
}

export const api = {
  async getHealth(): Promise<{ ok: boolean; mode?: string }> {
    if (isAppsScriptHost()) {
      return gasRun('health', '');
    }
    return appsScriptGet(getDirectUrlOrThrow(), 'health');
  },

  async getSyncVersion(): Promise<{ version: string }> {
    if (isAppsScriptHost()) {
      return gasRun<{ version: string }>('getSyncVersion', '');
    }
    return appsScriptGet<{ version: string }>(getDirectUrlOrThrow(), 'getSyncVersion');
  },

  async testConnection(appsScriptUrl: string): Promise<{ ok: boolean; message?: string; error?: string }> {
    if (isAppsScriptHost()) {
      try {
        await gasRun('health', '');
        return { ok: true, message: 'Connected natively inside Google Apps Script HtmlService.' };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Connection failed' };
      }
    }
    try {
      await appsScriptGet(appsScriptUrl, 'health');
      return { ok: true, message: 'Connected to Google Apps Script Web App.' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Connection failed' };
    }
  },

  async resetDemo(userId: string): Promise<{ ok: boolean }> {
    return callAction('initSheet', userId, { forceReset: true });
  },

  async getBootstrap(userId: string): Promise<BootstrapPayload> {
    if (isAppsScriptHost()) {
      return gasRun<BootstrapPayload>('bootstrap', userId);
    }
    return appsScriptGet<BootstrapPayload>(
      getDirectUrlOrThrow(),
      'bootstrap',
      userId ? { userId } : {}
    );
  },

  // Users
  async createUser(
    userId: string,
    payload: { name: string; email: string; workspaceRole: WorkspaceRole; avatarColor?: string }
  ): Promise<User> {
    return callAction('createUser', userId, payload);
  },

  async updateUserRole(
    userId: string,
    targetUserId: string,
    workspaceRole: WorkspaceRole
  ): Promise<User> {
    return callAction('updateUserRole', userId, { id: targetUserId, workspaceRole });
  },

  // Spaces
  async createSpace(
    userId: string,
    payload: { name: string; color: string; icon?: string; isPrivate: boolean }
  ): Promise<Space> {
    return callAction('createSpace', userId, payload);
  },

  async updateSpace(
    userId: string,
    spaceId: string,
    payload: Partial<Pick<Space, 'name' | 'color' | 'isPrivate' | 'statuses'>>
  ): Promise<{ space: Space }> {
    return callAction('updateSpace', userId, { id: spaceId, ...payload });
  },

  async deleteSpace(userId: string, spaceId: string): Promise<void> {
    await callAction('deleteSpace', userId, { id: spaceId });
  },

  async duplicateEntity(
    userId: string,
    entityType: 'space' | 'folder' | 'list',
    id: string
  ): Promise<unknown> {
    return callAction('duplicateEntity', userId, { entityType, id });
  },

  // Folders
  async createFolder(
    userId: string,
    payload: { spaceId: string; name: string; isPrivate: boolean }
  ): Promise<Folder> {
    return callAction('createFolder', userId, payload);
  },

  async updateFolder(
    userId: string,
    folderId: string,
    payload: Partial<Pick<Folder, 'name' | 'isPrivate'>>
  ): Promise<Folder> {
    return callAction('updateFolder', userId, { id: folderId, ...payload });
  },

  async deleteFolder(userId: string, folderId: string): Promise<void> {
    await callAction('deleteFolder', userId, { id: folderId });
  },

  // Lists
  async createList(
    userId: string,
    payload: {
      spaceId: string;
      folderId: string | null;
      name: string;
      description?: string;
      isPrivate: boolean;
    }
  ): Promise<TaskList> {
    return callAction('createList', userId, payload);
  },

  async updateList(
    userId: string,
    listId: string,
    payload: Partial<Pick<TaskList, 'name' | 'description' | 'isPrivate'>>
  ): Promise<TaskList> {
    return callAction('updateList', userId, { id: listId, ...payload });
  },

  async deleteList(userId: string, listId: string): Promise<void> {
    await callAction('deleteList', userId, { id: listId });
  },

  // Tasks
  async createTask(
    userId: string,
    payload: Partial<Task> & { listId: string; title: string }
  ): Promise<Task> {
    return callAction('createTask', userId, payload);
  },

  async updateTask(userId: string, taskId: string, payload: Partial<Task>): Promise<Task> {
    return callAction('updateTask', userId, { id: taskId, ...payload });
  },

  async deleteTask(userId: string, taskId: string): Promise<void> {
    await callAction('deleteTask', userId, { id: taskId });
  },

  // Subtasks
  async createSubtask(
    userId: string,
    payload: { taskId: string; title: string; assigneeId?: string | null }
  ): Promise<Subtask> {
    return callAction('createSubtask', userId, payload);
  },

  async updateSubtask(
    userId: string,
    subtaskId: string,
    payload: Partial<Subtask>
  ): Promise<Subtask> {
    return callAction('updateSubtask', userId, { id: subtaskId, ...payload });
  },

  async deleteSubtask(userId: string, subtaskId: string): Promise<void> {
    await callAction('deleteSubtask', userId, { id: subtaskId });
  },

  // Checklists
  async createChecklist(
    userId: string,
    payload: { taskId: string; title: string }
  ): Promise<ChecklistItem> {
    return callAction('createChecklist', userId, payload);
  },

  async updateChecklist(
    userId: string,
    checklistId: string,
    payload: Partial<ChecklistItem>
  ): Promise<ChecklistItem> {
    return callAction('updateChecklist', userId, { id: checklistId, ...payload });
  },

  async deleteChecklist(userId: string, checklistId: string): Promise<void> {
    await callAction('deleteChecklist', userId, { id: checklistId });
  },

  // Comments
  async createComment(
    userId: string,
    payload: { taskId: string; content: string }
  ): Promise<Comment> {
    return callAction('createComment', userId, payload);
  },

  async deleteComment(userId: string, commentId: string): Promise<void> {
    await callAction('deleteComment', userId, { id: commentId });
  },

  // Teams (User Groups)
  async createTeam(
    userId: string,
    payload: { name: string; description?: string; color?: string; memberIds: string[] }
  ): Promise<{ team: import('../types').Team }> {
    return callAction('createTeam', userId, payload);
  },

  async updateTeam(
    userId: string,
    teamId: string,
    payload: { name?: string; description?: string; color?: string; memberIds?: string[] }
  ): Promise<{ team: import('../types').Team }> {
    return callAction('updateTeam', userId, { id: teamId, ...payload });
  },

  async deleteTeam(userId: string, teamId: string): Promise<void> {
    await callAction('deleteTeam', userId, { id: teamId });
  },

  async importFromSheet(
    userId: string,
    payload: { spreadsheetUrlOrId: string; sheetName?: string; targetListId: string }
  ): Promise<{ importedCount: number }> {
    return callAction('importFromSheet', userId, payload);
  },

  // Permissions
  async upsertPermission(
    userId: string,
    payload: {
      entityType: EntityType;
      entityId: string;
      userId?: string;
      teamId?: string;
      accessLevel: AccessLevel;
    }
  ): Promise<PermissionEntry> {
    return callAction('upsertPermission', userId, payload);
  },

  async deletePermission(userId: string, permissionId: string): Promise<void> {
    await callAction('deletePermission', userId, { id: permissionId });
  },

  // Time Tracking (per-user)
  async startTimer(
    userId: string,
    payload: { taskId: string; note?: string }
  ): Promise<{ timeLog: TimeLog }> {
    return callAction('startTimer', userId, payload);
  },

  async stopTimer(
    userId: string,
    payload: { id?: string } = {}
  ): Promise<{ timeLog?: TimeLog; stopped?: TimeLog[] }> {
    return callAction('stopTimer', userId, payload);
  },

  async logTime(
    userId: string,
    payload: { taskId: string; durationSeconds: number; note?: string }
  ): Promise<{ timeLog: TimeLog }> {
    return callAction('logTime', userId, payload);
  },

  async deleteTimeLog(userId: string, timeLogId: string): Promise<void> {
    await callAction('deleteTimeLog', userId, { id: timeLogId });
  },

  // Workspace Columns & Sheet Name
  async updateColumns(
    userId: string,
    columns: ColumnDef[]
  ): Promise<{ columns: ColumnDef[] }> {
    return callAction('updateColumns', userId, { columns });
  },

  async renameSpreadsheet(
    userId: string,
    name: string
  ): Promise<{ spreadsheetName: string }> {
    return callAction('renameSpreadsheet', userId, { name });
  },

  // Batch Operations
  async batchUpdateTasks(
    userId: string,
    payload: { taskIds: string[]; patch: Partial<Task> }
  ): Promise<{ updatedTasks: Task[] }> {
    return callAction('batchUpdateTasks', userId, payload);
  },

  async batchDeleteTasks(
    userId: string,
    payload: { taskIds: string[] }
  ): Promise<{ deletedIds: string[] }> {
    return callAction('batchDeleteTasks', userId, payload);
  },

  // Attachments
  async addAttachment(
    userId: string,
    payload: {
      taskId: string;
      name: string;
      url: string;
      mimeType?: string;
      sizeLabel?: string;
    }
  ): Promise<{ attachment: TaskAttachment }> {
    return callAction('addAttachment', userId, payload);
  },

  async uploadAttachment(
    userId: string,
    payload: {
      taskId: string;
      name: string;
      mimeType: string;
      base64Data: string;
      sizeLabel?: string;
    }
  ): Promise<{ attachment: TaskAttachment }> {
    return callAction('uploadAttachment', userId, payload);
  },

  async deleteAttachment(userId: string, id: string): Promise<void> {
    await callAction('deleteAttachment', userId, { id });
  },

  // Dependencies
  async addDependency(
    userId: string,
    payload: {
      taskId: string;
      relatedTaskId: string;
      type: DependencyType;
    }
  ): Promise<{ dependency: TaskDependency }> {
    return callAction('addDependency', userId, payload);
  },

  async deleteDependency(userId: string, id: string): Promise<void> {
    await callAction('deleteDependency', userId, { id });
  },
};
