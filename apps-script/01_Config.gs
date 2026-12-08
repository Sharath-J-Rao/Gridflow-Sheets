/**
 * GridFlow — Google Apps Script Backend for Lists & Boards Workspace
 *
 * Turns a Google Spreadsheet into a multi-user REST-like backend with:
 *  - Auto-provisioned & seeded Sheet tabs
 *  - Role-based Workspace Roles (owner, admin, member, guest)
 *  - Item-level Access Control (full_edit, edit, comment, view_only) with inheritance
 *  - LockService concurrency protection on all write operations
 */

var SHEET_SCHEMAS = {
  Users: ['id', 'name', 'email', 'avatarColor', 'initials', 'workspaceRole', 'createdAt'],
  Workspaces: ['id', 'name', 'color', 'ownerId', 'createdAt', 'columns'],
  Spaces: ['id', 'workspaceId', 'name', 'color', 'icon', 'isPrivate', 'ownerId', 'statuses', 'order', 'createdAt'],
  Folders: ['id', 'spaceId', 'name', 'isPrivate', 'ownerId', 'order', 'createdAt'],
  Lists: ['id', 'spaceId', 'folderId', 'name', 'description', 'isPrivate', 'ownerId', 'order', 'createdAt'],
  Tasks: [
    'id', 'listId', 'spaceId', 'folderId', 'title', 'description', 'status',
    'priority', 'assigneeIds', 'creatorId', 'dueDate', 'startDate', 'tags',
    'timeEstimateMinutes', 'order', 'createdAt', 'updatedAt', 'customFields'
  ],
  Subtasks: ['id', 'taskId', 'title', 'status', 'completed', 'assigneeId', 'priority', 'dueDate', 'order', 'createdAt'],
  Checklists: ['id', 'taskId', 'title', 'completed', 'order'],
  Comments: ['id', 'taskId', 'userId', 'content', 'createdAt'],
  Permissions: ['id', 'entityType', 'entityId', 'userId', 'accessLevel', 'grantedBy', 'createdAt', 'teamId'],
  ActivityLog: ['id', 'taskId', 'userId', 'action', 'details', 'createdAt'],
  TimeLogs: ['id', 'taskId', 'userId', 'startTime', 'endTime', 'durationSeconds', 'note', 'isRunning', 'createdAt'],
  Attachments: ['id', 'taskId', 'name', 'url', 'mimeType', 'sizeLabel', 'uploadedBy', 'createdAt'],
  Dependencies: ['id', 'taskId', 'relatedTaskId', 'type', 'createdBy', 'createdAt'],
  Teams: ['id', 'name', 'description', 'color', 'memberIds', 'creatorId', 'createdAt']
};

var JSON_FIELDS = {
  Workspaces: ['columns'],
  Spaces: ['statuses'],
  Tasks: ['assigneeIds', 'tags', 'customFields'],
  Teams: ['memberIds']
};

var DEFAULT_COLUMNS = [
  { id: 'col-assignee', name: 'Assignee', kind: 'builtin', builtInKey: 'assignee', visible: true, order: 0 },
  { id: 'col-dueDate', name: 'Due Date', kind: 'builtin', builtInKey: 'dueDate', visible: true, order: 1 },
  { id: 'col-priority', name: 'Priority', kind: 'builtin', builtInKey: 'priority', visible: true, order: 2 },
  { id: 'col-status', name: 'Status', kind: 'builtin', builtInKey: 'status', visible: true, order: 3 },
  { id: 'col-timeTracked', name: 'Time', kind: 'builtin', builtInKey: 'timeTracked', visible: true, order: 4 },
  { id: 'col-tags', name: 'Tags', kind: 'builtin', builtInKey: 'tags', visible: false, order: 5 }
];

var BOOLEAN_FIELDS = {
  Spaces: ['isPrivate'],
  Folders: ['isPrivate'],
  Lists: ['isPrivate'],
  Subtasks: ['completed'],
  Checklists: ['completed'],
  TimeLogs: ['isRunning']
};

var NUMBER_FIELDS = {
  Spaces: ['order'],
  Folders: ['order'],
  Lists: ['order'],
  Tasks: ['order', 'timeEstimateMinutes'],
  Subtasks: ['order'],
  Checklists: ['order'],
  TimeLogs: ['durationSeconds']
};

var NULLABLE_STRING_FIELDS = {
  Lists: ['folderId'],
  Tasks: ['folderId', 'dueDate', 'startDate'],
  Subtasks: ['assigneeId', 'dueDate'],
  TimeLogs: ['endTime']
};

var ACCESS_RANK = {
  view_only: 1,
  comment: 2,
  edit: 3,
  full_edit: 4
};

var DEFAULT_STATUSES = [
  { id: 'status-todo', name: 'TO DO', color: '#87909E', order: 0, type: 'open' },
  { id: 'status-in-progress', name: 'IN PROGRESS', color: '#7B68EE', order: 1, type: 'in_progress' },
  { id: 'status-in-review', name: 'IN REVIEW', color: '#F59E0B', order: 2, type: 'in_progress' },
  { id: 'status-complete', name: 'COMPLETE', color: '#10B981', order: 3, type: 'closed' }
];


// ============================================================================
// Schema Initialization & Seeding
// ============================================================================

/**
 * Can also be run manually from the Apps Script editor to initialize/seed tabs.
 */
function initSheet(forceReset) {
  var ss = getSpreadsheet_();
  var sheetNames = Object.keys(SHEET_SCHEMAS);

  for (var i = 0; i < sheetNames.length; i++) {
    var name = sheetNames[i];
    var headers = SHEET_SCHEMAS[name];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    } else if (forceReset) {
      sheet.clearContents();
    }

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  }

  // Remove default "Sheet1" if empty and unused
  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() <= 1) {
    var val = defaultSheet.getRange(1, 1).getValue();
    if (!val) {
      ss.deleteSheet(defaultSheet);
    }
  }

  var usersSheet = ss.getSheetByName('Users');
  if (forceReset || usersSheet.getLastRow() <= 1) {
    seedDatabase_(ss);
  }
  invalidateAllTabCaches_();
}

function ensureSchema_() {
  var ss = getSpreadsheet_();
  var usersSheet = ss.getSheetByName('Users');
  if (!usersSheet || usersSheet.getLastRow() <= 1) {
    initSheet(false);
    return;
  }
  // Ensure any missing tabs or missing trailing columns are created
  var existingSheets = {};
  var allSheets = ss.getSheets();
  for (var s = 0; s < allSheets.length; s++) {
    existingSheets[allSheets[s].getName()] = allSheets[s];
  }
  var sheetNames = Object.keys(SHEET_SCHEMAS);
  for (var i = 0; i < sheetNames.length; i++) {
    var name = sheetNames[i];
    var headers = SHEET_SCHEMAS[name];
    var sheet = existingSheets[name];
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    } else if (sheet.getLastColumn() < headers.length) {
      var startCol = sheet.getLastColumn() + 1;
      var missing = headers.slice(startCol - 1);
      if (missing.length > 0) {
        var rng = sheet.getRange(1, startCol, 1, missing.length);
        rng.setValues([missing]);
        rng.setFontWeight('bold');
      }
    }
  }
}

function seedDatabase_(ss) {
  var now = '2026-12-01T09:00:00.000Z';

  var users = [
    {
      id: 'user-owner',
      name: 'Alice Chen',
      email: 'alice@gridflow.io',
      avatarColor: '#7B68EE',
      initials: 'AC',
      workspaceRole: 'owner',
      createdAt: now
    },
    {
      id: 'user-admin',
      name: 'Bob Martinez',
      email: 'bob@gridflow.io',
      avatarColor: '#3B82F6',
      initials: 'BM',
      workspaceRole: 'admin',
      createdAt: now
    },
    {
      id: 'user-member',
      name: 'Charlie Kim',
      email: 'charlie@gridflow.io',
      avatarColor: '#10B981',
      initials: 'CK',
      workspaceRole: 'member',
      createdAt: now
    },
    {
      id: 'user-guest',
      name: 'Dana Patel',
      email: 'dana@partner-agency.com',
      avatarColor: '#F59E0B',
      initials: 'DP',
      workspaceRole: 'guest',
      createdAt: now
    }
  ];

  var workspaces = [
    {
      id: 'ws-1',
      name: 'GridFlow HQ',
      color: '#7B68EE',
      ownerId: 'user-owner',
      createdAt: now
    }
  ];

  var spaces = [
    {
      id: 'space-eng',
      workspaceId: 'ws-1',
      name: 'Product Engineering',
      color: '#7B68EE',
      icon: 'code',
      isPrivate: false,
      ownerId: 'user-owner',
      statuses: DEFAULT_STATUSES,
      order: 0,
      createdAt: now
    },
    {
      id: 'space-design',
      workspaceId: 'ws-1',
      name: 'Design & Brand',
      color: '#EC4899',
      icon: 'palette',
      isPrivate: false,
      ownerId: 'user-admin',
      statuses: DEFAULT_STATUSES,
      order: 1,
      createdAt: now
    },
    {
      id: 'space-exec',
      workspaceId: 'ws-1',
      name: 'Executive Ops',
      color: '#EF4444',
      icon: 'shield',
      isPrivate: true,
      ownerId: 'user-owner',
      statuses: DEFAULT_STATUSES,
      order: 2,
      createdAt: now
    }
  ];

  var folders = [
    {
      id: 'folder-core',
      spaceId: 'space-eng',
      name: 'Core Platform',
      isPrivate: false,
      ownerId: 'user-owner',
      order: 0,
      createdAt: now
    },
    {
      id: 'folder-brand',
      spaceId: 'space-design',
      name: 'Brand Refresh 2026',
      isPrivate: false,
      ownerId: 'user-admin',
      order: 0,
      createdAt: now
    },
    {
      id: 'folder-finance',
      spaceId: 'space-exec',
      name: 'Board & Finance',
      isPrivate: true,
      ownerId: 'user-owner',
      order: 0,
      createdAt: now
    }
  ];

  var lists = [
    {
      id: 'list-api',
      spaceId: 'space-eng',
      folderId: 'folder-core',
      name: 'API & Permissions',
      description: 'Backend API endpoints, Google Sheets sync, and RBAC engine.',
      isPrivate: false,
      ownerId: 'user-owner',
      order: 0,
      createdAt: now
    },
    {
      id: 'list-ui',
      spaceId: 'space-eng',
      folderId: 'folder-core',
      name: 'Frontend Workspace',
      description: 'List & Board views, sidebar hierarchy, and task detail drawer.',
      isPrivate: false,
      ownerId: 'user-admin',
      order: 1,
      createdAt: now
    },
    {
      id: 'list-bugs',
      spaceId: 'space-eng',
      folderId: null,
      name: 'Bug Triage',
      description: 'Customer-reported defects and hotfixes.',
      isPrivate: false,
      ownerId: 'user-member',
      order: 2,
      createdAt: now
    },
    {
      id: 'list-campaign',
      spaceId: 'space-design',
      folderId: 'folder-brand',
      name: 'Q4 Launch Assets',
      description: 'Landing page illustrations, social banners, and pitch deck.',
      isPrivate: false,
      ownerId: 'user-admin',
      order: 0,
      createdAt: now
    },
    {
      id: 'list-sec-audit',
      spaceId: 'space-eng',
      folderId: null,
      name: 'Security & Compliance',
      description: 'SOC2 controls and penetration test findings.',
      isPrivate: false,
      ownerId: 'user-owner',
      order: 3,
      createdAt: now
    },
    {
      id: 'list-board',
      spaceId: 'space-exec',
      folderId: 'folder-finance',
      name: 'Q4 Board Deck',
      description: 'Confidential board materials and ARR projections.',
      isPrivate: true,
      ownerId: 'user-owner',
      order: 0,
      createdAt: now
    }
  ];

  var tasks = [
    {
      id: 'task-1',
      listId: 'list-api',
      spaceId: 'space-eng',
      folderId: 'folder-core',
      title: 'Implement role-based permission inheritance',
      description: 'Resolve effective access across Space -> Folder -> List -> Task with explicit overrides.',
      status: 'COMPLETE',
      priority: 'urgent',
      assigneeIds: ['user-owner', 'user-member'],
      creatorId: 'user-owner',
      dueDate: '2026-12-10',
      startDate: '2026-12-01',
      tags: ['security', 'rbac'],
      timeEstimateMinutes: 240,
      order: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-2',
      listId: 'list-api',
      spaceId: 'space-eng',
      folderId: 'folder-core',
      title: 'Add LockService concurrency guard to Apps Script',
      description: 'Wrap all doPost mutations in LockService.getScriptLock().waitLock(30000).',
      status: 'IN PROGRESS',
      priority: 'high',
      assigneeIds: ['user-admin'],
      creatorId: 'user-owner',
      dueDate: '2026-12-14',
      startDate: '2026-12-05',
      tags: ['apps-script', 'backend'],
      timeEstimateMinutes: 120,
      order: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-3',
      listId: 'list-api',
      spaceId: 'space-eng',
      folderId: 'folder-core',
      title: 'Benchmark Google Sheets bootstrap latency',
      description: 'Measure cold-start and warm-start response times for 500+ task rows.',
      status: 'TO DO',
      priority: 'normal',
      assigneeIds: ['user-member'],
      creatorId: 'user-admin',
      dueDate: '2026-12-18',
      startDate: null,
      tags: ['performance'],
      timeEstimateMinutes: 90,
      order: 2,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-4',
      listId: 'list-ui',
      spaceId: 'space-eng',
      folderId: 'folder-core',
      title: 'Build Kanban Board drag-and-drop status updates',
      description: 'Support dragging task cards across status columns with optimistic UI updates.',
      status: 'IN REVIEW',
      priority: 'high',
      assigneeIds: ['user-member'],
      creatorId: 'user-admin',
      dueDate: '2026-12-12',
      startDate: '2026-12-04',
      tags: ['frontend', 'board'],
      timeEstimateMinutes: 180,
      order: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-5',
      listId: 'list-ui',
      spaceId: 'space-eng',
      folderId: 'folder-core',
      title: 'Add inline subtask expansion in List View',
      description: 'Allow users to expand/collapse subtasks directly under parent task rows.',
      status: 'IN PROGRESS',
      priority: 'normal',
      assigneeIds: ['user-admin', 'user-member'],
      creatorId: 'user-owner',
      dueDate: '2026-12-16',
      startDate: null,
      tags: ['frontend', 'list'],
      timeEstimateMinutes: 150,
      order: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-6',
      listId: 'list-ui',
      spaceId: 'space-eng',
      folderId: 'folder-core',
      title: 'Create Role Switcher for permission testing',
      description: 'Instant dropdown in sidebar to impersonate Owner, Admin, Member, or Guest.',
      status: 'COMPLETE',
      priority: 'low',
      assigneeIds: ['user-owner'],
      creatorId: 'user-owner',
      dueDate: '2026-12-09',
      startDate: null,
      tags: ['dx', 'rbac'],
      timeEstimateMinutes: 60,
      order: 2,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-7',
      listId: 'list-bugs',
      spaceId: 'space-eng',
      folderId: null,
      title: 'Fix Safari date picker clipping inside Task Modal',
      description: 'Ensure calendar popover renders above modal overflow container.',
      status: 'TO DO',
      priority: 'high',
      assigneeIds: ['user-member'],
      creatorId: 'user-member',
      dueDate: '2026-12-13',
      startDate: null,
      tags: ['bug', 'ui'],
      timeEstimateMinutes: 45,
      order: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-8',
      listId: 'list-bugs',
      spaceId: 'space-eng',
      folderId: null,
      title: 'Prevent duplicate comment submission on double-click',
      description: 'Disable comment submit button while request is in flight.',
      status: 'IN REVIEW',
      priority: 'normal',
      assigneeIds: ['user-admin'],
      creatorId: 'user-member',
      dueDate: '2026-12-15',
      startDate: null,
      tags: ['bug'],
      timeEstimateMinutes: 30,
      order: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-9',
      listId: 'list-campaign',
      spaceId: 'space-design',
      folderId: 'folder-brand',
      title: 'Design hero illustration for Q4 release page',
      description: 'Deliver SVG + dark/light variants for product launch.',
      status: 'IN PROGRESS',
      priority: 'high',
      assigneeIds: ['user-guest', 'user-admin'],
      creatorId: 'user-admin',
      dueDate: '2026-12-17',
      startDate: '2026-12-06',
      tags: ['design', 'launch'],
      timeEstimateMinutes: 300,
      order: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-10',
      listId: 'list-campaign',
      spaceId: 'space-design',
      folderId: 'folder-brand',
      title: 'Review social media kit copy with agency',
      description: 'Finalize headlines and CTA copy for LinkedIn and X campaigns.',
      status: 'TO DO',
      priority: 'normal',
      assigneeIds: ['user-guest'],
      creatorId: 'user-admin',
      dueDate: '2026-12-20',
      startDate: null,
      tags: ['marketing', 'external'],
      timeEstimateMinutes: 120,
      order: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-11',
      listId: 'list-sec-audit',
      spaceId: 'space-eng',
      folderId: null,
      title: 'Rotate Apps Script deployment secrets',
      description: 'Audit Web App access settings and document deployment checklist.',
      status: 'TO DO',
      priority: 'urgent',
      assigneeIds: ['user-owner'],
      creatorId: 'user-owner',
      dueDate: '2026-12-11',
      startDate: null,
      tags: ['security', 'compliance'],
      timeEstimateMinutes: 60,
      order: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'task-12',
      listId: 'list-board',
      spaceId: 'space-exec',
      folderId: 'folder-finance',
      title: 'Prepare Q4 ARR & retention slide deck',
      description: 'Compile cohort retention metrics and 2027 hiring plan.',
      status: 'IN PROGRESS',
      priority: 'urgent',
      assigneeIds: ['user-owner'],
      creatorId: 'user-owner',
      dueDate: '2026-12-19',
      startDate: '2026-12-02',
      tags: ['confidential', 'board'],
      timeEstimateMinutes: 360,
      order: 0,
      createdAt: now,
      updatedAt: now
    }
  ];

  var subtasks = [
    {
      id: 'sub-1',
      taskId: 'task-1',
      title: 'Write unit tests for Guest container visibility',
      status: 'COMPLETE',
      completed: true,
      assigneeId: 'user-member',
      priority: 'high',
      dueDate: '2026-12-09',
      order: 0,
      createdAt: now
    },
    {
      id: 'sub-2',
      taskId: 'task-2',
      title: 'Test concurrent doPost calls with 5 parallel requests',
      status: 'TO DO',
      completed: false,
      assigneeId: 'user-admin',
      priority: 'normal',
      dueDate: '2026-12-14',
      order: 0,
      createdAt: now
    },
    {
      id: 'sub-3',
      taskId: 'task-9',
      title: 'Export SVG sprites at 2x resolution',
      status: 'IN PROGRESS',
      completed: false,
      assigneeId: 'user-guest',
      priority: 'normal',
      dueDate: '2026-12-16',
      order: 0,
      createdAt: now
    }
  ];

  var checklists = [
    { id: 'chk-1', taskId: 'task-1', title: 'Owner bypasses private space restrictions', completed: true, order: 0 },
    { id: 'chk-2', taskId: 'task-1', title: 'Guests blocked from creating spaces/lists', completed: true, order: 1 },
    { id: 'chk-3', taskId: 'task-9', title: 'Light mode hero SVG approved', completed: true, order: 0 },
    { id: 'chk-4', taskId: 'task-9', title: 'Dark mode hero SVG approved', completed: false, order: 1 }
  ];

  var comments = [
    {
      id: 'cmt-1',
      taskId: 'task-1',
      userId: 'user-owner',
      content: 'Verified all four roles against the permission matrix.',
      createdAt: now
    },
    {
      id: 'cmt-2',
      taskId: 'task-9',
      userId: 'user-guest',
      content: 'Uploaded first draft of the hero illustration for review!',
      createdAt: now
    },
    {
      id: 'cmt-3',
      taskId: 'task-9',
      userId: 'user-admin',
      content: 'Looks great Dana — let us tweak the purple accent to #7B68EE.',
      createdAt: now
    }
  ];

  var permissions = [
    // Guest Dana only has access to Q4 Launch Assets list
    {
      id: 'perm-1',
      entityType: 'list',
      entityId: 'list-campaign',
      userId: 'user-guest',
      accessLevel: 'edit',
      grantedBy: 'user-admin',
      createdAt: now
    },
    // Member Charlie has view_only on Security & Compliance list
    {
      id: 'perm-2',
      entityType: 'list',
      entityId: 'list-sec-audit',
      userId: 'user-member',
      accessLevel: 'view_only',
      grantedBy: 'user-owner',
      createdAt: now
    }
  ];

  var activities = [
    {
      id: 'act-1',
      taskId: 'task-1',
      userId: 'user-owner',
      action: 'status_changed',
      details: 'Changed status from IN REVIEW to COMPLETE',
      createdAt: now
    },
    {
      id: 'act-2',
      taskId: 'task-9',
      userId: 'user-admin',
      action: 'assigned',
      details: 'Assigned Dana Patel to task',
      createdAt: now
    }
  ];

  writeTableRows_(ss.getSheetByName('Users'), 'Users', users);
  writeTableRows_(ss.getSheetByName('Workspaces'), 'Workspaces', workspaces);
  writeTableRows_(ss.getSheetByName('Spaces'), 'Spaces', spaces);
  writeTableRows_(ss.getSheetByName('Folders'), 'Folders', folders);
  writeTableRows_(ss.getSheetByName('Lists'), 'Lists', lists);
  writeTableRows_(ss.getSheetByName('Tasks'), 'Tasks', tasks);
  writeTableRows_(ss.getSheetByName('Subtasks'), 'Subtasks', subtasks);
  writeTableRows_(ss.getSheetByName('Checklists'), 'Checklists', checklists);
  writeTableRows_(ss.getSheetByName('Comments'), 'Comments', comments);
  writeTableRows_(ss.getSheetByName('Permissions'), 'Permissions', permissions);
  writeTableRows_(ss.getSheetByName('ActivityLog'), 'ActivityLog', activities);
}

