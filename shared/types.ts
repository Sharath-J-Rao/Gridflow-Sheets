export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'guest';

export type AccessLevel = 'full_edit' | 'edit' | 'comment' | 'view_only';

export type EntityType = 'space' | 'folder' | 'list' | 'task';

export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low' | 'none';

export interface User {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
  initials: string;
  workspaceRole: WorkspaceRole;
  createdAt: string;
}

export type BuiltInColumnKey =
  | 'assignee'
  | 'dueDate'
  | 'priority'
  | 'status'
  | 'timeTracked'
  | 'tags';

export type CustomColumnType = 'text' | 'number' | 'select' | 'date' | 'checkbox' | 'url';

export interface ColumnDef {
  id: string;
  name: string;
  kind: 'builtin' | 'custom';
  builtInKey?: BuiltInColumnKey;
  customType?: CustomColumnType;
  options?: string[];
  visible: boolean;
  order: number;
}

export interface Workspace {
  id: string;
  name: string;
  color: string;
  ownerId: string;
  columns?: ColumnDef[];
  createdAt: string;
}

export interface StatusDef {
  id: string;
  name: string;
  color: string;
  order: number;
  type: 'open' | 'in_progress' | 'closed';
}

export interface Space {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  icon: string;
  isPrivate: boolean;
  ownerId: string;
  statuses: StatusDef[];
  order: number;
  createdAt: string;
}

export interface Folder {
  id: string;
  spaceId: string;
  name: string;
  isPrivate: boolean;
  ownerId: string;
  order: number;
  createdAt: string;
}

export interface TaskList {
  id: string;
  spaceId: string;
  folderId: string | null;
  name: string;
  description: string;
  isPrivate: boolean;
  ownerId: string;
  order: number;
  createdAt: string;
}

export interface ChecklistItem {
  id: string;
  taskId: string;
  title: string;
  completed: boolean;
  order: number;
}

export interface Subtask {
  id: string;
  taskId: string;
  title: string;
  status: string;
  completed: boolean;
  assigneeId: string | null;
  priority: TaskPriority;
  dueDate: string | null;
  order: number;
  createdAt: string;
}

export interface Comment {
  id: string;
  taskId: string;
  userId: string;
  content: string;
  createdAt: string;
}

export interface Task {
  id: string;
  listId: string;
  spaceId: string;
  folderId: string | null;
  title: string;
  description: string;
  status: string;
  priority: TaskPriority;
  assigneeIds: string[];
  creatorId: string;
  dueDate: string | null;
  startDate: string | null;
  tags: string[];
  customFields?: Record<string, string | number | boolean>;
  timeEstimateMinutes: number | null;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface Team {
  id: string;
  name: string;
  description?: string;
  color: string;
  memberIds: string[];
  creatorId: string;
  createdAt: string;
}

export interface PermissionEntry {
  id: string;
  entityType: EntityType;
  entityId: string;
  userId: string;
  teamId?: string;
  accessLevel: AccessLevel;
  grantedBy: string;
  createdAt: string;
}

export interface ActivityEntry {
  id: string;
  taskId: string;
  userId: string;
  action: string;
  details: string;
  createdAt: string;
}

export interface TimeLog {
  id: string;
  taskId: string;
  userId: string;
  startTime: string;
  endTime: string | null;
  durationSeconds: number;
  note: string;
  isRunning: boolean;
  createdAt: string;
}

export interface TaskAttachment {
  id: string;
  taskId: string;
  name: string;
  url: string;
  mimeType: string;
  sizeLabel: string;
  uploadedBy: string;
  createdAt: string;
}

export type DependencyType = 'blocking' | 'waiting_on' | 'linked';

export interface TaskDependency {
  id: string;
  taskId: string;
  relatedTaskId: string;
  type: DependencyType;
  createdBy: string;
  createdAt: string;
}

export interface AppConfig {
  mode: 'local' | 'apps_script';
  appsScriptUrl: string;
  spreadsheetId?: string;
}

export interface BootstrapPayload {
  currentUser: User;
  users: User[];
  teams?: Team[];
  workspace: Workspace;
  spaces: Space[];
  folders: Folder[];
  lists: TaskList[];
  tasks: Task[];
  subtasks: Subtask[];
  checklists: ChecklistItem[];
  comments: Comment[];
  permissions: PermissionEntry[];
  activities: ActivityEntry[];
  timeLogs: TimeLog[];
  attachments: TaskAttachment[];
  dependencies: TaskDependency[];
  authenticatedEmail?: string;
  syncVersion?: string;
  effectivePermissions: {
    spaces: Record<string, AccessLevel | null>;
    folders: Record<string, AccessLevel | null>;
    lists: Record<string, AccessLevel | null>;
    tasks: Record<string, AccessLevel | null>;
  };
}
