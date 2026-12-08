export * from '../../shared/types';

export type ViewMode = 'list' | 'board';

export type GroupBy = 'status' | 'priority' | 'assignee';

export type NavSelection =
  | { type: 'everything' }
  | { type: 'assigned' }
  | { type: 'space'; spaceId: string }
  | { type: 'folder'; spaceId: string; folderId: string }
  | { type: 'list'; spaceId: string; folderId: string | null; listId: string };

export interface FilterState {
  search: string;
  priority: string; // 'all' | TaskPriority
  assigneeId: string; // 'all' | 'unassigned' | userId
  groupBy: GroupBy;
}

export type DirectConnectionConfig = {
  transport: 'server' | 'direct_apps_script';
  directAppsScriptUrl: string;
};
