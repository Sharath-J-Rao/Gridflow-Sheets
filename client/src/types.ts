export * from '../../shared/types';

export type ViewMode = 'list' | 'board';

export type GroupBy = 'status' | 'priority' | 'assignee';

export type NavSelection =
  | { type: 'everything' }
  | { type: 'assigned' }
  | { type: 'space'; spaceId: string }
  | { type: 'folder'; spaceId: string; folderId: string }
  | { type: 'list'; spaceId: string; folderId: string | null; listId: string };

export type QuickFilter = 'none' | 'due_today' | 'overdue' | 'blocked' | 'high_urgent' | 'my_tasks';

export interface FilterState {
  search: string;
  priority: string; // 'all' | TaskPriority
  assigneeId: string; // 'all' | 'unassigned' | userId
  groupBy: GroupBy;
  quickFilter?: QuickFilter;
  statusFilter?: string; // 'all' | status name
  teamFilter?: string; // 'all' | teamId
}

export type DirectConnectionConfig = {
  transport: 'server' | 'direct_apps_script';
  directAppsScriptUrl: string;
};
