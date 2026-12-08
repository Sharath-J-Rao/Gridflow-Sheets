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
  Permissions: ['id', 'entityType', 'entityId', 'userId', 'accessLevel', 'grantedBy', 'createdAt'],
  ActivityLog: ['id', 'taskId', 'userId', 'action', 'details', 'createdAt'],
  TimeLogs: ['id', 'taskId', 'userId', 'startTime', 'endTime', 'durationSeconds', 'note', 'isRunning', 'createdAt'],
  Attachments: ['id', 'taskId', 'name', 'url', 'mimeType', 'sizeLabel', 'uploadedBy', 'createdAt'],
  Dependencies: ['id', 'taskId', 'relatedTaskId', 'type', 'createdBy', 'createdAt']
};

var JSON_FIELDS = {
  Workspaces: ['columns'],
  Spaces: ['statuses'],
  Tasks: ['assigneeIds', 'tags', 'customFields']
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
// HTTP Entry Points
// ============================================================================

var SYNC_VERSION_KEY = 'gridflow_sync_version';

function getSyncVersion_() {
  try {
    var cache = CacheService.getScriptCache();
    var ver = cache.get(SYNC_VERSION_KEY);
    if (!ver) {
      ver = String(Date.now());
      cache.put(SYNC_VERSION_KEY, ver, 21600);
    }
    return ver;
  } catch (_) {
    return '0';
  }
}

function bumpSyncVersion_() {
  try {
    var next = String(Date.now()) + '-' + Math.floor(Math.random() * 10000);
    CacheService.getScriptCache().put(SYNC_VERSION_KEY, next, 21600);
    return next;
  } catch (_) {
    return String(Date.now());
  }
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action || '';

    if (!action) {
      return HtmlService.createHtmlOutputFromFile('index')
        .setTitle('GridFlow — Lists & Boards Workspace')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
        .addMetaTag('viewport', 'width=device-width, initial-scale=1');
    }

    if (action === 'getSyncVersion') {
      // Lightweight CacheService check: zero Google Sheet reads
      return jsonResponse_({ version: getSyncVersion_() });
    }

    if (action === 'getSyncVersion') {
      // Lightweight CacheService check: zero Google Sheet reads
      return JSON.stringify({ version: getSyncVersion_() });
    }

    if (action === 'health') {
      var ss = getSpreadsheet_();
      return jsonResponse_({
        ok: true,
        mode: 'apps_script',
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        timestamp: nowIso_()
      });
    }

    if (action === 'bootstrap') {
      ensureSchema_();
      var state = loadState_();
      var currentUser = resolveUser_(state, params.userId);
      if (!currentUser) {
        return jsonResponse_({ error: 'User not found', status: 404 });
      }
      var payload = buildBootstrapPayload_(state, currentUser);
      return jsonResponse_(payload);
    }

    return jsonResponse_({ error: 'Unknown GET action: ' + action, status: 400 });
  } catch (err) {
    return handleError_(err);
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);

    var body = parsePostBody_(e);
    var action = body.action;
    var userId = body.userId;
    var payload = body.payload || {};

    if (!action) {
      return jsonResponse_({ error: 'Missing required "action" field', status: 400 });
    }

    if (action === 'initSheet') {
      var initRes = handleInitSheetAction_(userId, payload);
      bumpSyncVersion_();
      return jsonResponse_(initRes);
    }

    ensureSchema_();
    var state = loadStateForAction_(action);
    var currentUser = resolveUser_(state, userId);
    if (!currentUser) {
      return jsonResponse_({ error: 'Unauthorized: user not found', status: 401 });
    }

    var result = dispatchPostAction_(state, currentUser, action, payload);
    bumpSyncVersion_();
    return jsonResponse_(result);
  } catch (err) {
    return handleError_(err);
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {
      // Lock was not held
    }
  }
}

/**
 * Entry point for HtmlService client calls via google.script.run.
 * Returns JSON string so Dates/nulls/errors serialize identically to doGet/doPost.
 */
function gasApi(action, userId, payload) {
  try {
    if (!action) {
      return JSON.stringify({ error: 'Missing required "action" field', status: 400 });
    }

    if (action === 'getSyncVersion') {
      // Lightweight CacheService check: zero Google Sheet reads
      return JSON.stringify({ version: getSyncVersion_() });
    }

    if (action === 'health') {
      var ss = getSpreadsheet_();
      return JSON.stringify({
        ok: true,
        mode: 'apps_script',
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        timestamp: nowIso_()
      });
    }

    if (action === 'bootstrap') {
      ensureSchema_();
      var bState = loadState_();
      var bUser = resolveUser_(bState, userId);
      if (!bUser) {
        return JSON.stringify({ error: 'User not found', status: 404 });
      }
      return JSON.stringify(buildBootstrapPayload_(bState, bUser));
    }

    var lock = LockService.getScriptLock();
    try {
      lock.waitLock(30000);

      if (action === 'initSheet') {
        var gasInitRes = handleInitSheetAction_(userId, payload || {});
        bumpSyncVersion_();
        return JSON.stringify(gasInitRes);
      }

      var state = loadStateForAction_(action);
      var currentUser = resolveUser_(state, userId);
      if (!currentUser) {
        return JSON.stringify({ error: 'Unauthorized: user not found', status: 401 });
      }

      var result = dispatchPostAction_(state, currentUser, action, payload || {});
      bumpSyncVersion_();
      return JSON.stringify(result);
    } finally {
      try {
        lock.releaseLock();
      } catch (_) {
        // Lock was not held
      }
    }
  } catch (err) {
    return JSON.stringify({
      error: (err && err.message) ? err.message : String(err),
      status: (err && err.status) ? err.status : 500
    });
  }
}

function handleInitSheetAction_(userId, payload) {
  var forceReset = Boolean(payload && payload.forceReset);
  var ss = getSpreadsheet_();
  var usersSheet = ss.getSheetByName('Users');
  var hasExistingUsers = usersSheet && usersSheet.getLastRow() > 1;

  if (forceReset && hasExistingUsers) {
    var existingState = loadState_();
    var actor = resolveUser_(existingState, userId);
    if (!actor || actor.workspaceRole !== 'owner') {
      throw createHttpError_('Forbidden: Only Owners can reset the Google Sheet', 403);
    }
  }

  initSheet(forceReset);
  var initState = loadState_();
  var initUser = resolveUser_(initState, userId);
  return {
    ok: true,
    seeded: true,
    bootstrap: initUser ? buildBootstrapPayload_(initState, initUser) : null
  };
}

function parsePostBody_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    return {};
  }
  try {
    return JSON.parse(e.postData.contents);
  } catch (err) {
    throw createHttpError_('Invalid JSON request body', 400);
  }
}

function dispatchPostAction_(state, currentUser, action, payload) {
  switch (action) {
    case 'createUser':
      return handleCreateUser_(state, currentUser, payload);
    case 'updateUserRole':
      return handleUpdateUserRole_(state, currentUser, payload);

    case 'createSpace':
      return handleCreateSpace_(state, currentUser, payload);
    case 'updateSpace':
      return handleUpdateSpace_(state, currentUser, payload);
    case 'deleteSpace':
      return handleDeleteSpace_(state, currentUser, payload);

    case 'createFolder':
      return handleCreateFolder_(state, currentUser, payload);
    case 'updateFolder':
      return handleUpdateFolder_(state, currentUser, payload);
    case 'deleteFolder':
      return handleDeleteFolder_(state, currentUser, payload);

    case 'createList':
      return handleCreateList_(state, currentUser, payload);
    case 'updateList':
      return handleUpdateList_(state, currentUser, payload);
    case 'deleteList':
      return handleDeleteList_(state, currentUser, payload);

    case 'createTask':
      return handleCreateTask_(state, currentUser, payload);
    case 'updateTask':
      return handleUpdateTask_(state, currentUser, payload);
    case 'deleteTask':
      return handleDeleteTask_(state, currentUser, payload);
    case 'batchUpdateTasks':
      return handleBatchUpdateTasks_(state, currentUser, payload);
    case 'batchDeleteTasks':
      return handleBatchDeleteTasks_(state, currentUser, payload);

    case 'createSubtask':
      return handleCreateSubtask_(state, currentUser, payload);
    case 'updateSubtask':
      return handleUpdateSubtask_(state, currentUser, payload);
    case 'deleteSubtask':
      return handleDeleteSubtask_(state, currentUser, payload);

    case 'createChecklist':
      return handleCreateChecklist_(state, currentUser, payload);
    case 'updateChecklist':
      return handleUpdateChecklist_(state, currentUser, payload);
    case 'deleteChecklist':
      return handleDeleteChecklist_(state, currentUser, payload);

    case 'createComment':
      return handleCreateComment_(state, currentUser, payload);
    case 'deleteComment':
      return handleDeleteComment_(state, currentUser, payload);

    case 'upsertPermission':
      return handleUpsertPermission_(state, currentUser, payload);
    case 'deletePermission':
      return handleDeletePermission_(state, currentUser, payload);

    case 'startTimer':
      return handleStartTimer_(state, currentUser, payload);
    case 'stopTimer':
      return handleStopTimer_(state, currentUser, payload);
    case 'logTime':
      return handleLogTime_(state, currentUser, payload);
    case 'deleteTimeLog':
      return handleDeleteTimeLog_(state, currentUser, payload);

    case 'updateColumns':
      return handleUpdateColumns_(state, currentUser, payload);
    case 'renameSpreadsheet':
      return handleRenameSpreadsheet_(state, currentUser, payload);

    case 'addAttachment':
      return handleAddAttachment_(state, currentUser, payload);
    case 'uploadAttachment':
      return handleUploadAttachment_(state, currentUser, payload);
    case 'deleteAttachment':
      return handleDeleteAttachment_(state, currentUser, payload);

    case 'addDependency':
      return handleAddDependency_(state, currentUser, payload);
    case 'deleteDependency':
      return handleDeleteDependency_(state, currentUser, payload);

    default:
      throw createHttpError_('Unknown POST action: ' + action, 400);
  }
}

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

// ============================================================================
// Sheet Persistence Helpers
// ============================================================================

function getSpreadsheet_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function loadState_() {
  var ss = getSpreadsheet_();
  return {
    users: readTable_(ss, 'Users'),
    workspaces: readTable_(ss, 'Workspaces'),
    spaces: readTable_(ss, 'Spaces'),
    folders: readTable_(ss, 'Folders'),
    lists: readTable_(ss, 'Lists'),
    tasks: readTable_(ss, 'Tasks'),
    subtasks: readTable_(ss, 'Subtasks'),
    checklists: readTable_(ss, 'Checklists'),
    comments: readTable_(ss, 'Comments'),
    permissions: readTable_(ss, 'Permissions'),
    activities: readTable_(ss, 'ActivityLog'),
    timeLogs: readTable_(ss, 'TimeLogs'),
    attachments: readTable_(ss, 'Attachments'),
    dependencies: readTable_(ss, 'Dependencies')
  };
}

function loadStateForAction_(action) {
  var ss = getSpreadsheet_();
  var core = {
    users: readTable_(ss, 'Users'),
    workspaces: [],
    spaces: readTable_(ss, 'Spaces'),
    folders: readTable_(ss, 'Folders'),
    lists: readTable_(ss, 'Lists'),
    tasks: [],
    subtasks: [],
    checklists: [],
    comments: [],
    permissions: readTable_(ss, 'Permissions'),
    activities: [],
    timeLogs: [],
    attachments: [],
    dependencies: []
  };

  if (action === 'updateColumns' || action === 'createSpace') {
    core.workspaces = readTable_(ss, 'Workspaces');
  }
  if (
    action === 'createTask' || action === 'updateTask' || action === 'deleteTask' ||
    action === 'batchUpdateTasks' || action === 'batchDeleteTasks' ||
    action === 'updateSpace' || action === 'deleteSpace' || action === 'deleteFolder' || action === 'deleteList' ||
    action === 'createSubtask' || action === 'createChecklist' || action === 'createComment' ||
    action === 'startTimer' || action === 'logTime' ||
    action === 'addAttachment' || action === 'uploadAttachment' ||
    action === 'upsertPermission' || action === 'deletePermission'
  ) {
    core.tasks = readTable_(ss, 'Tasks');
  }
  if (action === 'updateSubtask' || action === 'deleteSubtask' || action === 'deleteTask' || action === 'batchDeleteTasks' || action === 'deleteList' || action === 'deleteFolder' || action === 'deleteSpace') {
    core.tasks = core.tasks.length ? core.tasks : readTable_(ss, 'Tasks');
    core.subtasks = readTable_(ss, 'Subtasks');
  }
  if (action === 'updateChecklist' || action === 'deleteChecklist' || action === 'deleteTask' || action === 'batchDeleteTasks') {
    core.tasks = core.tasks.length ? core.tasks : readTable_(ss, 'Tasks');
    core.checklists = readTable_(ss, 'Checklists');
  }
  if (action === 'deleteComment' || action === 'deleteTask' || action === 'batchDeleteTasks') {
    core.tasks = core.tasks.length ? core.tasks : readTable_(ss, 'Tasks');
    core.comments = readTable_(ss, 'Comments');
  }
  if (action === 'startTimer' || action === 'stopTimer' || action === 'deleteTimeLog' || action === 'deleteTask' || action === 'batchDeleteTasks') {
    core.tasks = core.tasks.length ? core.tasks : readTable_(ss, 'Tasks');
    core.timeLogs = readTable_(ss, 'TimeLogs');
  }
  if (action === 'deleteAttachment' || action === 'deleteTask' || action === 'batchDeleteTasks') {
    core.tasks = core.tasks.length ? core.tasks : readTable_(ss, 'Tasks');
    core.attachments = readTable_(ss, 'Attachments');
  }
  if (action === 'addDependency' || action === 'deleteDependency' || action === 'deleteTask' || action === 'batchDeleteTasks') {
    core.tasks = core.tasks.length ? core.tasks : readTable_(ss, 'Tasks');
    core.dependencies = readTable_(ss, 'Dependencies');
  }
  return core;
}

function readTable_(ss, tableName) {
  var sheet = ss.getSheetByName(tableName);
  if (!sheet || sheet.getLastRow() <= 1) {
    return [];
  }
  var headers = SHEET_SCHEMAS[tableName];
  var colsToRead = Math.min(sheet.getLastColumn(), headers.length);
  if (colsToRead <= 0) return [];
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, colsToRead).getValues();
  var results = [];
  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    if (row[0] === '' || row[0] === null || row[0] === undefined) {
      continue;
    }
    results.push(rowToObject_(tableName, headers, row));
  }
  return results;
}

function rowToObject_(tableName, headers, row) {
  var obj = {};
  var jsonCols = JSON_FIELDS[tableName] || [];
  var boolCols = BOOLEAN_FIELDS[tableName] || [];
  var numCols = NUMBER_FIELDS[tableName] || [];
  var nullableCols = NULLABLE_STRING_FIELDS[tableName] || [];

  for (var i = 0; i < headers.length; i++) {
    var key = headers[i];
    var val = row[i];

    if (val instanceof Date) {
      if (key === 'dueDate' || key === 'startDate') {
        val = Utilities.formatDate(val, 'UTC', 'yyyy-MM-dd');
      } else {
        val = val.toISOString();
      }
    }

    if (jsonCols.indexOf(key) !== -1) {
      var fallback = key === 'customFields' ? {} : [];
      if (typeof val === 'string' && val.trim() !== '') {
        try {
          obj[key] = JSON.parse(val);
        } catch (_) {
          obj[key] = fallback;
        }
      } else {
        obj[key] = (val && typeof val === 'object') ? val : fallback;
      }
    } else if (boolCols.indexOf(key) !== -1) {
      obj[key] = val === true || val === 'true' || val === 'TRUE';
    } else if (numCols.indexOf(key) !== -1) {
      if (val === '' || val === null || val === undefined) {
        obj[key] = key === 'timeEstimateMinutes' ? null : 0;
      } else {
        obj[key] = Number(val);
      }
    } else if (nullableCols.indexOf(key) !== -1) {
      obj[key] = (val === '' || val === null || val === undefined) ? null : String(val);
    } else {
      obj[key] = (val === null || val === undefined) ? '' : String(val);
    }
  }
  return obj;
}

function objectToRow_(tableName, obj) {
  var headers = SHEET_SCHEMAS[tableName];
  var jsonCols = JSON_FIELDS[tableName] || [];
  var row = [];

  for (var i = 0; i < headers.length; i++) {
    var key = headers[i];
    var val = obj[key];
    if (jsonCols.indexOf(key) !== -1) {
      var jsonFallback = key === 'customFields' ? {} : [];
      row.push(JSON.stringify(val !== undefined && val !== null ? val : jsonFallback));
    } else if (val === null || val === undefined) {
      row.push('');
    } else {
      row.push(sanitizeCellValue_(val));
    }
  }
  return row;
}

function sanitizeCellValue_(val) {
  if (typeof val !== 'string' || val.length === 0) return val;
  var ch = val.charAt(0);
  if (ch === '=' || ch === '+' || ch === '-' || ch === '@' || ch === '\t' || ch === '\r') {
    return "'" + val;
  }
  return val;
}

function writeTableRows_(sheet, tableName, items) {
  var headers = SHEET_SCHEMAS[tableName];
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).clearContent();
  }
  if (!items || items.length === 0) {
    return;
  }
  var rows = [];
  for (var i = 0; i < items.length; i++) {
    rows.push(objectToRow_(tableName, items[i]));
  }
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

function appendRowObj_(tableName, obj) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(tableName);
  sheet.appendRow(objectToRow_(tableName, obj));
}

function updateRowObj_(tableName, id, updatedObj) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(tableName);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return false;
  var headers = SHEET_SCHEMAS[tableName];
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      sheet.getRange(i + 2, 1, 1, headers.length).setValues([objectToRow_(tableName, updatedObj)]);
      return true;
    }
  }
  return false;
}

function deleteRowsWhere_(tableName, predicateFn) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(tableName);
  var items = readTable_(ss, tableName);
  var remaining = [];
  var removedCount = 0;
  for (var i = 0; i < items.length; i++) {
    if (predicateFn(items[i])) {
      removedCount++;
    } else {
      remaining.push(items[i]);
    }
  }
  if (removedCount > 0) {
    writeTableRows_(sheet, tableName, remaining);
  }
  return removedCount;
}

// ============================================================================
// Role-Based Permission Engine & Domain SSO
// ============================================================================

/**
 * NOTE ON DOMAIN SSO & SHEET PRIVACY:
 * 1. Session.getActiveUser().getEmail() returns the signed-in user's email reliably
 *    for internal Google Workspace DOMAIN deployments ("access": "DOMAIN").
 *    On external ANYONE_ANONYMOUS deployments, Google strips/returns an empty email.
 * 2. Because this Web App runs as USER_DEPLOYING ("Execute as: Me"), regular
 *    Members and Guests must NOT be granted direct Editor access to the underlying
 *    Google Sheet—otherwise they can open raw Sheet tabs and bypass app permissions.
 */
function getAuthenticatedEmail_() {
  try {
    var email = Session.getActiveUser().getEmail();
    return email ? String(email).trim() : '';
  } catch (_) {
    return '';
  }
}

function resolveUser_(state, userId) {
  if (!state.users || state.users.length === 0) return null;
  if (userId) {
    for (var i = 0; i < state.users.length; i++) {
      if (state.users[i].id === userId) return state.users[i];
    }
    return null;
  }
  var ssoEmail = getAuthenticatedEmail_();
  if (ssoEmail) {
    var lowerSso = ssoEmail.toLowerCase();
    for (var k = 0; k < state.users.length; k++) {
      if (state.users[k].email && state.users[k].email.toLowerCase() === lowerSso) {
        return state.users[k];
      }
    }
  }
  // Default to workspace owner if no userId or matching SSO email
  for (var j = 0; j < state.users.length; j++) {
    if (state.users[j].workspaceRole === 'owner') return state.users[j];
  }
  return state.users[0];
}

function findById_(arr, id) {
  if (!id) return null;
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].id === id) return arr[i];
  }
  return null;
}

function getExplicitPerm_(state, entityType, entityId, userId) {
  for (var i = 0; i < state.permissions.length; i++) {
    var p = state.permissions[i];
    if (p.entityType === entityType && p.entityId === entityId && p.userId === userId) {
      return p.accessLevel;
    }
  }
  return null;
}

function hasAnyAccess_(actual, required) {
  if (!actual) return false;
  return (ACCESS_RANK[actual] || 0) >= (ACCESS_RANK[required] || 0);
}

/**
 * Computes effective role-based access level for a user on an entity.
 * Returns 'full_edit' | 'edit' | 'comment' | 'view_only' | null.
 */
function getEffectiveAccess_(state, user, entityType, entityId) {
  if (!user) return null;
  if (user.workspaceRole === 'owner') {
    return 'full_edit';
  }

  var space = null;
  var folder = null;
  var list = null;
  var task = null;

  if (entityType === 'space') {
    space = findById_(state.spaces, entityId);
    if (!space) return null;
  } else if (entityType === 'folder') {
    folder = findById_(state.folders, entityId);
    if (!folder) return null;
    space = findById_(state.spaces, folder.spaceId);
  } else if (entityType === 'list') {
    list = findById_(state.lists, entityId);
    if (!list) return null;
    space = findById_(state.spaces, list.spaceId);
    if (list.folderId) folder = findById_(state.folders, list.folderId);
  } else if (entityType === 'task') {
    task = findById_(state.tasks, entityId);
    if (!task) return null;
    list = findById_(state.lists, task.listId);
    space = findById_(state.spaces, task.spaceId);
    if (task.folderId) folder = findById_(state.folders, task.folderId);
  } else {
    return null;
  }

  var explicitTask = task ? getExplicitPerm_(state, 'task', task.id, user.id) : null;
  var explicitList = list ? getExplicitPerm_(state, 'list', list.id, user.id) : null;
  var explicitFolder = folder ? getExplicitPerm_(state, 'folder', folder.id, user.id) : null;
  var explicitSpace = space ? getExplicitPerm_(state, 'space', space.id, user.id) : null;

  // Admin: full_edit on all non-private items, and full_edit on private items they own or are shared on
  if (user.workspaceRole === 'admin') {
    var hasPrivateLayer =
      (space && space.isPrivate) ||
      (folder && folder.isPrivate) ||
      (list && list.isPrivate);

    if (!hasPrivateLayer) {
      return 'full_edit';
    }

    var ownsOrSharedPrivate =
      (space && space.isPrivate && (space.ownerId === user.id || explicitSpace !== null)) ||
      (folder && folder.isPrivate && (folder.ownerId === user.id || explicitFolder !== null)) ||
      (list && list.isPrivate && (list.ownerId === user.id || explicitList !== null)) ||
      (task && (task.creatorId === user.id || explicitTask !== null));

    if (ownsOrSharedPrivate) {
      return 'full_edit';
    }

    // If non-private item is inside a private parent, only visible if shared on the item or parent
    if (explicitTask || explicitList || explicitFolder || explicitSpace) {
      return 'full_edit';
    }
    return null;
  }

  // Guest: ONLY sees items explicitly shared with them (or inherited from a shared parent)
  if (user.workspaceRole === 'guest') {
    if (entityType === 'space') return explicitSpace;
    if (entityType === 'folder') return explicitFolder || explicitSpace;
    if (entityType === 'list') return explicitList || explicitFolder || explicitSpace;
    if (entityType === 'task') return explicitTask || explicitList || explicitFolder || explicitSpace;
    return null;
  }

  // Member:
  // 1. Explicit override at the most specific level wins
  // 2. Private items are hidden unless user is owner or explicitly shared at that level or above/below
  // 3. Default on non-private items is 'edit'
  if (entityType === 'space') {
    if (explicitSpace) return explicitSpace;
    if (space.isPrivate) {
      return space.ownerId === user.id ? 'full_edit' : null;
    }
    return space.ownerId === user.id ? 'full_edit' : 'edit';
  }

  if (entityType === 'folder') {
    if (explicitFolder) return explicitFolder;
    if (folder.isPrivate) {
      return folder.ownerId === user.id ? 'full_edit' : explicitSpace;
    }
    var spaceAccessForFolder = getEffectiveAccess_(state, user, 'space', space.id);
    if (!spaceAccessForFolder) return null;
    return folder.ownerId === user.id ? 'full_edit' : spaceAccessForFolder;
  }

  if (entityType === 'list') {
    if (explicitList) return explicitList;
    if (list.isPrivate) {
      if (list.ownerId === user.id) return 'full_edit';
      return explicitFolder || explicitSpace || null;
    }
    var parentAccess = folder
      ? getEffectiveAccess_(state, user, 'folder', folder.id)
      : getEffectiveAccess_(state, user, 'space', space.id);
    if (!parentAccess) return null;
    return list.ownerId === user.id ? 'full_edit' : parentAccess;
  }

  if (entityType === 'task') {
    if (explicitTask) return explicitTask;
    var listAccess = list ? getEffectiveAccess_(state, user, 'list', list.id) : null;
    if (!listAccess) return null;
    return listAccess;
  }

  return null;
}

function requireAccess_(state, user, entityType, entityId, requiredLevel, actionLabel) {
  var actual = getEffectiveAccess_(state, user, entityType, entityId);
  if (!hasAnyAccess_(actual, requiredLevel)) {
    throw createHttpError_(
      'Forbidden: ' + (actionLabel || 'action') + ' requires "' + requiredLevel + '" access on ' + entityType,
      403
    );
  }
  return actual;
}

// ============================================================================
// Bootstrap Payload Builder (Read Filtering)
// ============================================================================

function buildBootstrapPayload_(state, currentUser) {
  var effectiveSpaces = {};
  var effectiveFolders = {};
  var effectiveLists = {};
  var effectiveTasks = {};

  var i;
  for (i = 0; i < state.spaces.length; i++) {
    effectiveSpaces[state.spaces[i].id] = getEffectiveAccess_(state, currentUser, 'space', state.spaces[i].id);
  }
  for (i = 0; i < state.folders.length; i++) {
    effectiveFolders[state.folders[i].id] = getEffectiveAccess_(state, currentUser, 'folder', state.folders[i].id);
  }
  for (i = 0; i < state.lists.length; i++) {
    effectiveLists[state.lists[i].id] = getEffectiveAccess_(state, currentUser, 'list', state.lists[i].id);
  }
  for (i = 0; i < state.tasks.length; i++) {
    effectiveTasks[state.tasks[i].id] = getEffectiveAccess_(state, currentUser, 'task', state.tasks[i].id);
  }

  var visibleTasks = [];
  var visibleTaskIds = {};
  var neededListIds = {};
  var neededFolderIds = {};
  var neededSpaceIds = {};

  for (i = 0; i < state.tasks.length; i++) {
    var t = state.tasks[i];
    if (effectiveTasks[t.id]) {
      visibleTasks.push(t);
      visibleTaskIds[t.id] = true;
      neededListIds[t.listId] = true;
      if (t.folderId) neededFolderIds[t.folderId] = true;
      neededSpaceIds[t.spaceId] = true;
    }
  }

  var visibleLists = [];
  for (i = 0; i < state.lists.length; i++) {
    var l = state.lists[i];
    if (effectiveLists[l.id] || neededListIds[l.id]) {
      visibleLists.push(l);
      if (l.folderId) neededFolderIds[l.folderId] = true;
      neededSpaceIds[l.spaceId] = true;
    }
  }

  var visibleFolders = [];
  for (i = 0; i < state.folders.length; i++) {
    var f = state.folders[i];
    if (effectiveFolders[f.id] || neededFolderIds[f.id]) {
      visibleFolders.push(f);
      neededSpaceIds[f.spaceId] = true;
    }
  }

  var visibleSpaces = [];
  for (i = 0; i < state.spaces.length; i++) {
    var s = state.spaces[i];
    if (effectiveSpaces[s.id] || neededSpaceIds[s.id]) {
      visibleSpaces.push(s);
    }
  }

  var visibleSubtasks = state.subtasks.filter(function (st) {
    return Boolean(visibleTaskIds[st.taskId]);
  });
  var visibleChecklists = state.checklists.filter(function (c) {
    return Boolean(visibleTaskIds[c.taskId]);
  });
  var visibleComments = state.comments.filter(function (cm) {
    return Boolean(visibleTaskIds[cm.taskId]);
  });
  var visibleActivities = state.activities.filter(function (a) {
    return Boolean(visibleTaskIds[a.taskId]);
  });
  var visibleTimeLogs = state.timeLogs.filter(function (tl) {
    return Boolean(visibleTaskIds[tl.taskId]);
  });
  var visibleAttachments = (state.attachments || []).filter(function (att) {
    return Boolean(visibleTaskIds[att.taskId]);
  });
  var visibleDependencies = (state.dependencies || []).filter(function (dep) {
    return Boolean(visibleTaskIds[dep.taskId]);
  });

  var visiblePermissions = state.permissions.filter(function (p) {
    if (currentUser.workspaceRole === 'owner' || currentUser.workspaceRole === 'admin') {
      return true;
    }
    if (p.userId === currentUser.id) return true;
    var access = getEffectiveAccess_(state, currentUser, p.entityType, p.entityId);
    return access === 'full_edit';
  });

  var ws = state.workspaces[0] || {
    id: 'ws-1',
    name: 'GridFlow HQ',
    color: '#7B68EE',
    ownerId: currentUser.id,
    columns: DEFAULT_COLUMNS,
    createdAt: nowIso_()
  };
  if (!Array.isArray(ws.columns) || ws.columns.length === 0) {
    ws.columns = DEFAULT_COLUMNS;
  }

  var authEmail = getAuthenticatedEmail_();

  return {
    currentUser: currentUser,
    users: state.users,
    workspace: ws,
    spaces: visibleSpaces,
    folders: visibleFolders,
    lists: visibleLists,
    tasks: visibleTasks,
    subtasks: visibleSubtasks,
    checklists: visibleChecklists,
    comments: visibleComments,
    permissions: visiblePermissions,
    activities: visibleActivities,
    timeLogs: visibleTimeLogs,
    attachments: visibleAttachments,
    dependencies: visibleDependencies,
    authenticatedEmail: authEmail || undefined,
    syncVersion: getSyncVersion_(),
    effectivePermissions: {
      spaces: effectiveSpaces,
      folders: effectiveFolders,
      lists: effectiveLists,
      tasks: effectiveTasks
    }
  };
}

// ============================================================================
// Mutation Handlers
// ============================================================================

function handleCreateUser_(state, currentUser, payload) {
  if (currentUser.workspaceRole !== 'owner' && currentUser.workspaceRole !== 'admin') {
    throw createHttpError_('Forbidden: Only Owners and Admins can invite users', 403);
  }
  var name = String(payload.name || '').trim();
  var email = String(payload.email || '').trim().toLowerCase();
  var role = payload.workspaceRole || 'member';
  if (!name || !email) {
    throw createHttpError_('Name and email are required', 400);
  }
  if (role === 'owner' && currentUser.workspaceRole !== 'owner') {
    throw createHttpError_('Forbidden: Only Owners can create another Owner', 403);
  }
  for (var i = 0; i < state.users.length; i++) {
    if (state.users[i].email.toLowerCase() === email) {
      throw createHttpError_('A user with this email already exists', 400);
    }
  }

  var user = {
    id: 'user-' + Utilities.getUuid().slice(0, 8),
    name: name,
    email: email,
    avatarColor: payload.avatarColor || '#6366F1',
    initials: payload.initials || computeInitials_(name),
    workspaceRole: role,
    createdAt: nowIso_()
  };
  appendRowObj_('Users', user);
  return { user: user };
}

function handleUpdateUserRole_(state, currentUser, payload) {
  if (currentUser.workspaceRole !== 'owner' && currentUser.workspaceRole !== 'admin') {
    throw createHttpError_('Forbidden: Only Owners and Admins can change user roles', 403);
  }
  var targetUser = findById_(state.users, payload.id || payload.userId);
  if (!targetUser) {
    throw createHttpError_('User not found', 404);
  }
  var newRole = payload.workspaceRole;
  if (['owner', 'admin', 'member', 'guest'].indexOf(newRole) === -1) {
    throw createHttpError_('Invalid workspaceRole', 400);
  }
  if (currentUser.workspaceRole === 'admin') {
    if (targetUser.workspaceRole === 'owner' || targetUser.workspaceRole === 'admin' || newRole === 'owner' || newRole === 'admin') {
      throw createHttpError_('Forbidden: Admins can only manage Member and Guest roles', 403);
    }
  }

  targetUser.workspaceRole = newRole;
  updateRowObj_('Users', targetUser.id, targetUser);
  return { user: targetUser };
}

function handleCreateSpace_(state, currentUser, payload) {
  if (currentUser.workspaceRole === 'guest') {
    throw createHttpError_('Forbidden: Guests cannot create Spaces', 403);
  }
  var name = String(payload.name || '').trim();
  if (!name) throw createHttpError_('Space name is required', 400);

  var workspaceId = payload.workspaceId || (state.workspaces[0] ? state.workspaces[0].id : 'ws-1');
  var space = {
    id: 'space-' + Utilities.getUuid().slice(0, 8),
    workspaceId: workspaceId,
    name: name,
    color: payload.color || '#7B68EE',
    icon: payload.icon || 'folder',
    isPrivate: Boolean(payload.isPrivate),
    ownerId: currentUser.id,
    statuses: Array.isArray(payload.statuses) && payload.statuses.length > 0 ? payload.statuses : DEFAULT_STATUSES,
    order: payload.order !== undefined ? Number(payload.order) : state.spaces.length,
    createdAt: nowIso_()
  };
  appendRowObj_('Spaces', space);
  return { space: space };
}

function handleUpdateSpace_(state, currentUser, payload) {
  var space = findById_(state.spaces, payload.id);
  if (!space) throw createHttpError_('Space not found', 404);
  requireAccess_(state, currentUser, 'space', space.id, 'full_edit', 'updating space');

  var oldStatuses = Array.isArray(space.statuses) ? space.statuses : [];

  if (payload.name !== undefined) space.name = String(payload.name).trim();
  if (payload.color !== undefined) space.color = payload.color;
  if (payload.icon !== undefined) space.icon = payload.icon;
  if (payload.isPrivate !== undefined) space.isPrivate = Boolean(payload.isPrivate);
  if (payload.order !== undefined) space.order = Number(payload.order);

  if (Array.isArray(payload.statuses) && payload.statuses.length > 0) {
    space.statuses = payload.statuses;
    // Migrate task statuses if a status was renamed or deleted
    var newById = {};
    var validNames = {};
    for (var i = 0; i < space.statuses.length; i++) {
      newById[space.statuses[i].id] = space.statuses[i].name;
      validNames[space.statuses[i].name] = true;
    }
    var renameMap = {};
    for (var j = 0; j < oldStatuses.length; j++) {
      var os = oldStatuses[j];
      if (newById[os.id] && newById[os.id] !== os.name) {
        renameMap[os.name] = newById[os.id];
      }
    }
    var fallbackStatus = space.statuses[0].name;
    for (var t = 0; t < state.tasks.length; t++) {
      var task = state.tasks[t];
      if (task.spaceId !== space.id) continue;
      if (renameMap[task.status]) {
        task.status = renameMap[task.status];
        updateRowObj_('Tasks', task.id, task);
      } else if (!validNames[task.status]) {
        task.status = fallbackStatus;
        updateRowObj_('Tasks', task.id, task);
      }
    }
  }

  updateRowObj_('Spaces', space.id, space);
  return { space: space };
}

function handleDeleteSpace_(state, currentUser, payload) {
  var space = findById_(state.spaces, payload.id);
  if (!space) throw createHttpError_('Space not found', 404);
  requireAccess_(state, currentUser, 'space', space.id, 'full_edit', 'deleting space');

  var taskIds = {};
  for (var i = 0; i < state.tasks.length; i++) {
    if (state.tasks[i].spaceId === space.id) taskIds[state.tasks[i].id] = true;
  }

  deleteRowsWhere_('Spaces', function (s) { return s.id === space.id; });
  deleteRowsWhere_('Folders', function (f) { return f.spaceId === space.id; });
  deleteRowsWhere_('Lists', function (l) { return l.spaceId === space.id; });
  deleteRowsWhere_('Tasks', function (t) { return t.spaceId === space.id; });
  deleteRowsWhere_('Subtasks', function (st) { return Boolean(taskIds[st.taskId]); });
  deleteRowsWhere_('Checklists', function (c) { return Boolean(taskIds[c.taskId]); });
  deleteRowsWhere_('Comments', function (cm) { return Boolean(taskIds[cm.taskId]); });
  deleteRowsWhere_('ActivityLog', function (a) { return Boolean(taskIds[a.taskId]); });
  deleteRowsWhere_('TimeLogs', function (tl) { return Boolean(taskIds[tl.taskId]); });
  deleteRowsWhere_('Attachments', function (att) { return Boolean(taskIds[att.taskId]); });
  deleteRowsWhere_('Dependencies', function (d) { return Boolean(taskIds[d.taskId]) || Boolean(taskIds[d.relatedTaskId]); });
  deleteRowsWhere_('Permissions', function (p) {
    return (p.entityType === 'space' && p.entityId === space.id) ||
      (p.entityType === 'task' && Boolean(taskIds[p.entityId]));
  });

  return { deletedId: space.id };
}

function handleCreateFolder_(state, currentUser, payload) {
  if (currentUser.workspaceRole === 'guest') {
    throw createHttpError_('Forbidden: Guests cannot create Folders', 403);
  }
  var space = findById_(state.spaces, payload.spaceId);
  if (!space) throw createHttpError_('Parent Space not found', 404);
  requireAccess_(state, currentUser, 'space', space.id, 'edit', 'creating folder');

  var name = String(payload.name || '').trim();
  if (!name) throw createHttpError_('Folder name is required', 400);

  var folder = {
    id: 'folder-' + Utilities.getUuid().slice(0, 8),
    spaceId: space.id,
    name: name,
    isPrivate: Boolean(payload.isPrivate),
    ownerId: currentUser.id,
    order: payload.order !== undefined ? Number(payload.order) : state.folders.length,
    createdAt: nowIso_()
  };
  appendRowObj_('Folders', folder);
  return { folder: folder };
}

function handleUpdateFolder_(state, currentUser, payload) {
  var folder = findById_(state.folders, payload.id);
  if (!folder) throw createHttpError_('Folder not found', 404);
  requireAccess_(state, currentUser, 'folder', folder.id, 'full_edit', 'updating folder');

  if (payload.name !== undefined) folder.name = String(payload.name).trim();
  if (payload.isPrivate !== undefined) folder.isPrivate = Boolean(payload.isPrivate);
  if (payload.order !== undefined) folder.order = Number(payload.order);

  updateRowObj_('Folders', folder.id, folder);
  return { folder: folder };
}

function handleDeleteFolder_(state, currentUser, payload) {
  var folder = findById_(state.folders, payload.id);
  if (!folder) throw createHttpError_('Folder not found', 404);
  requireAccess_(state, currentUser, 'folder', folder.id, 'full_edit', 'deleting folder');

  var listIds = {};
  for (var i = 0; i < state.lists.length; i++) {
    if (state.lists[i].folderId === folder.id) listIds[state.lists[i].id] = true;
  }
  var taskIds = {};
  for (var j = 0; j < state.tasks.length; j++) {
    if (state.tasks[j].folderId === folder.id || listIds[state.tasks[j].listId]) {
      taskIds[state.tasks[j].id] = true;
    }
  }

  deleteRowsWhere_('Folders', function (f) { return f.id === folder.id; });
  deleteRowsWhere_('Lists', function (l) { return l.folderId === folder.id; });
  deleteRowsWhere_('Tasks', function (t) { return Boolean(taskIds[t.id]); });
  deleteRowsWhere_('Subtasks', function (st) { return Boolean(taskIds[st.taskId]); });
  deleteRowsWhere_('Checklists', function (c) { return Boolean(taskIds[c.taskId]); });
  deleteRowsWhere_('Comments', function (cm) { return Boolean(taskIds[cm.taskId]); });
  deleteRowsWhere_('ActivityLog', function (a) { return Boolean(taskIds[a.taskId]); });
  deleteRowsWhere_('TimeLogs', function (tl) { return Boolean(taskIds[tl.taskId]); });
  deleteRowsWhere_('Attachments', function (att) { return Boolean(taskIds[att.taskId]); });
  deleteRowsWhere_('Dependencies', function (d) { return Boolean(taskIds[d.taskId]) || Boolean(taskIds[d.relatedTaskId]); });
  deleteRowsWhere_('Permissions', function (p) {
    return (p.entityType === 'folder' && p.entityId === folder.id) ||
      (p.entityType === 'list' && Boolean(listIds[p.entityId])) ||
      (p.entityType === 'task' && Boolean(taskIds[p.entityId]));
  });

  return { deletedId: folder.id };
}

function handleCreateList_(state, currentUser, payload) {
  if (currentUser.workspaceRole === 'guest') {
    throw createHttpError_('Forbidden: Guests cannot create Lists', 403);
  }
  var space = findById_(state.spaces, payload.spaceId);
  if (!space) throw createHttpError_('Parent Space not found', 404);

  if (payload.folderId) {
    var folder = findById_(state.folders, payload.folderId);
    if (!folder) throw createHttpError_('Parent Folder not found', 404);
    requireAccess_(state, currentUser, 'folder', folder.id, 'edit', 'creating list');
  } else {
    requireAccess_(state, currentUser, 'space', space.id, 'edit', 'creating list');
  }

  var name = String(payload.name || '').trim();
  if (!name) throw createHttpError_('List name is required', 400);

  var list = {
    id: 'list-' + Utilities.getUuid().slice(0, 8),
    spaceId: space.id,
    folderId: payload.folderId || null,
    name: name,
    description: payload.description || '',
    isPrivate: Boolean(payload.isPrivate),
    ownerId: currentUser.id,
    order: payload.order !== undefined ? Number(payload.order) : state.lists.length,
    createdAt: nowIso_()
  };
  appendRowObj_('Lists', list);
  return { list: list };
}

function handleUpdateList_(state, currentUser, payload) {
  var list = findById_(state.lists, payload.id);
  if (!list) throw createHttpError_('List not found', 404);
  requireAccess_(state, currentUser, 'list', list.id, 'full_edit', 'updating list');

  if (payload.name !== undefined) list.name = String(payload.name).trim();
  if (payload.description !== undefined) list.description = String(payload.description);
  if (payload.isPrivate !== undefined) list.isPrivate = Boolean(payload.isPrivate);
  if (payload.order !== undefined) list.order = Number(payload.order);

  updateRowObj_('Lists', list.id, list);
  return { list: list };
}

function handleDeleteList_(state, currentUser, payload) {
  var list = findById_(state.lists, payload.id);
  if (!list) throw createHttpError_('List not found', 404);
  requireAccess_(state, currentUser, 'list', list.id, 'full_edit', 'deleting list');

  var taskIds = {};
  for (var i = 0; i < state.tasks.length; i++) {
    if (state.tasks[i].listId === list.id) taskIds[state.tasks[i].id] = true;
  }

  deleteRowsWhere_('Lists', function (l) { return l.id === list.id; });
  deleteRowsWhere_('Tasks', function (t) { return t.listId === list.id; });
  deleteRowsWhere_('Subtasks', function (st) { return Boolean(taskIds[st.taskId]); });
  deleteRowsWhere_('Checklists', function (c) { return Boolean(taskIds[c.taskId]); });
  deleteRowsWhere_('Comments', function (cm) { return Boolean(taskIds[cm.taskId]); });
  deleteRowsWhere_('ActivityLog', function (a) { return Boolean(taskIds[a.taskId]); });
  deleteRowsWhere_('TimeLogs', function (tl) { return Boolean(taskIds[tl.taskId]); });
  deleteRowsWhere_('Attachments', function (att) { return Boolean(taskIds[att.taskId]); });
  deleteRowsWhere_('Dependencies', function (d) { return Boolean(taskIds[d.taskId]) || Boolean(taskIds[d.relatedTaskId]); });
  deleteRowsWhere_('Permissions', function (p) {
    return (p.entityType === 'list' && p.entityId === list.id) ||
      (p.entityType === 'task' && Boolean(taskIds[p.entityId]));
  });

  return { deletedId: list.id };
}

function handleCreateTask_(state, currentUser, payload) {
  var list = findById_(state.lists, payload.listId);
  if (!list) throw createHttpError_('List not found', 404);
  requireAccess_(state, currentUser, 'list', list.id, 'edit', 'creating task');

  var title = String(payload.title || '').trim();
  if (!title) throw createHttpError_('Task title is required', 400);

  var now = nowIso_();
  var task = {
    id: 'task-' + Utilities.getUuid().slice(0, 8),
    listId: list.id,
    spaceId: list.spaceId,
    folderId: list.folderId,
    title: title,
    description: payload.description || '',
    status: payload.status || 'TO DO',
    priority: payload.priority || 'normal',
    assigneeIds: Array.isArray(payload.assigneeIds) ? payload.assigneeIds : [],
    creatorId: currentUser.id,
    dueDate: payload.dueDate || null,
    startDate: payload.startDate || null,
    tags: Array.isArray(payload.tags) ? payload.tags : [],
    customFields: (payload.customFields && typeof payload.customFields === 'object') ? payload.customFields : {},
    timeEstimateMinutes: payload.timeEstimateMinutes !== undefined && payload.timeEstimateMinutes !== null
      ? Number(payload.timeEstimateMinutes)
      : null,
    order: payload.order !== undefined ? Number(payload.order) : state.tasks.length,
    createdAt: now,
    updatedAt: now
  };
  appendRowObj_('Tasks', task);
  logActivity_(task.id, currentUser.id, 'created', 'Created task "' + task.title + '"');
  return { task: task };
}

function handleUpdateTask_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.id);
  if (!task) throw createHttpError_('Task not found', 404);
  requireAccess_(state, currentUser, 'task', task.id, 'edit', 'updating task');

  var oldStatus = task.status;

  if (payload.title !== undefined) task.title = String(payload.title).trim();
  if (payload.description !== undefined) task.description = String(payload.description);
  if (payload.status !== undefined) task.status = String(payload.status);
  if (payload.priority !== undefined) task.priority = payload.priority;
  if (payload.assigneeIds !== undefined) task.assigneeIds = Array.isArray(payload.assigneeIds) ? payload.assigneeIds : [];
  if (payload.dueDate !== undefined) task.dueDate = payload.dueDate || null;
  if (payload.startDate !== undefined) task.startDate = payload.startDate || null;
  if (payload.tags !== undefined) task.tags = Array.isArray(payload.tags) ? payload.tags : [];
  if (payload.customFields !== undefined && payload.customFields && typeof payload.customFields === 'object') {
    task.customFields = payload.customFields;
  }
  if (payload.timeEstimateMinutes !== undefined) {
    task.timeEstimateMinutes = payload.timeEstimateMinutes !== null ? Number(payload.timeEstimateMinutes) : null;
  }
  if (payload.order !== undefined) task.order = Number(payload.order);
  task.updatedAt = nowIso_();

  updateRowObj_('Tasks', task.id, task);

  if (payload.status !== undefined && payload.status !== oldStatus) {
    logActivity_(task.id, currentUser.id, 'status_changed', 'Changed status from ' + oldStatus + ' to ' + task.status);
  }
  return { task: task };
}

function handleDeleteTask_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.id);
  if (!task) throw createHttpError_('Task not found', 404);

  var access = getEffectiveAccess_(state, currentUser, 'task', task.id);
  var canDelete = access === 'full_edit' || (access === 'edit' && task.creatorId === currentUser.id);
  if (!canDelete) {
    throw createHttpError_('Forbidden: deleting this task requires full_edit access', 403);
  }

  deleteRowsWhere_('Tasks', function (t) { return t.id === task.id; });
  deleteRowsWhere_('Subtasks', function (st) { return st.taskId === task.id; });
  deleteRowsWhere_('Checklists', function (c) { return c.taskId === task.id; });
  deleteRowsWhere_('Comments', function (cm) { return cm.taskId === task.id; });
  deleteRowsWhere_('ActivityLog', function (a) { return a.taskId === task.id; });
  deleteRowsWhere_('TimeLogs', function (tl) { return tl.taskId === task.id; });
  deleteRowsWhere_('Attachments', function (att) { return att.taskId === task.id; });
  deleteRowsWhere_('Dependencies', function (d) { return d.taskId === task.id || d.relatedTaskId === task.id; });
  deleteRowsWhere_('Permissions', function (p) { return p.entityType === 'task' && p.entityId === task.id; });

  return { deletedId: task.id };
}

function handleBatchUpdateTasks_(state, currentUser, payload) {
  var taskIds = payload.taskIds;
  var patch = payload.patch;
  if (!Array.isArray(taskIds) || taskIds.length === 0) {
    throw createHttpError_('taskIds array is required', 400);
  }
  if (!patch || typeof patch !== 'object') {
    throw createHttpError_('patch object is required', 400);
  }

  var targetTasks = [];
  for (var i = 0; i < taskIds.length; i++) {
    var task = findById_(state.tasks, taskIds[i]);
    if (!task) {
      throw createHttpError_('Task not found: ' + taskIds[i], 404);
    }
    requireAccess_(state, currentUser, 'task', task.id, 'edit', 'batch updating task');
    targetTasks.push(task);
  }

  var now = nowIso_();
  var updatedTasks = [];
  for (var j = 0; j < targetTasks.length; j++) {
    var t = targetTasks[j];
    var oldStatus = t.status;
    if (patch.status !== undefined) t.status = String(patch.status);
    if (patch.priority !== undefined) t.priority = patch.priority;
    if (patch.assigneeIds !== undefined) t.assigneeIds = Array.isArray(patch.assigneeIds) ? patch.assigneeIds : [];
    if (patch.dueDate !== undefined) t.dueDate = patch.dueDate || null;
    t.updatedAt = now;
    updateRowObj_('Tasks', t.id, t);
    if (patch.status !== undefined && patch.status !== oldStatus) {
      logActivity_(t.id, currentUser.id, 'status_changed', 'Changed status from ' + oldStatus + ' to ' + t.status);
    }
    updatedTasks.push(t);
  }

  return { updatedTasks: updatedTasks };
}

function handleBatchDeleteTasks_(state, currentUser, payload) {
  var taskIds = payload.taskIds;
  if (!Array.isArray(taskIds) || taskIds.length === 0) {
    throw createHttpError_('taskIds array is required', 400);
  }

  var idMap = {};
  var deletedIds = [];
  for (var i = 0; i < taskIds.length; i++) {
    var task = findById_(state.tasks, taskIds[i]);
    if (!task) {
      throw createHttpError_('Task not found: ' + taskIds[i], 404);
    }
    var access = getEffectiveAccess_(state, currentUser, 'task', task.id);
    var canDelete = access === 'full_edit' || (access === 'edit' && task.creatorId === currentUser.id);
    if (!canDelete) {
      throw createHttpError_('Forbidden: deleting task "' + task.title + '" requires full_edit access', 403);
    }
    if (!idMap[task.id]) {
      idMap[task.id] = true;
      deletedIds.push(task.id);
    }
  }

  deleteRowsWhere_('Tasks', function (t) { return Boolean(idMap[t.id]); });
  deleteRowsWhere_('Subtasks', function (st) { return Boolean(idMap[st.taskId]); });
  deleteRowsWhere_('Checklists', function (c) { return Boolean(idMap[c.taskId]); });
  deleteRowsWhere_('Comments', function (cm) { return Boolean(idMap[cm.taskId]); });
  deleteRowsWhere_('ActivityLog', function (a) { return Boolean(idMap[a.taskId]); });
  deleteRowsWhere_('TimeLogs', function (tl) { return Boolean(idMap[tl.taskId]); });
  deleteRowsWhere_('Attachments', function (att) { return Boolean(idMap[att.taskId]); });
  deleteRowsWhere_('Dependencies', function (d) { return Boolean(idMap[d.taskId]) || Boolean(idMap[d.relatedTaskId]); });
  deleteRowsWhere_('Permissions', function (p) { return p.entityType === 'task' && Boolean(idMap[p.entityId]); });

  return { deletedIds: deletedIds };
}

function handleCreateSubtask_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.taskId);
  if (!task) throw createHttpError_('Parent Task not found', 404);
  requireAccess_(state, currentUser, 'task', task.id, 'edit', 'creating subtask');

  var title = String(payload.title || '').trim();
  if (!title) throw createHttpError_('Subtask title is required', 400);

  var subtask = {
    id: 'sub-' + Utilities.getUuid().slice(0, 8),
    taskId: task.id,
    title: title,
    status: payload.status || 'TO DO',
    completed: Boolean(payload.completed),
    assigneeId: payload.assigneeId || null,
    priority: payload.priority || 'normal',
    dueDate: payload.dueDate || null,
    order: payload.order !== undefined ? Number(payload.order) : state.subtasks.length,
    createdAt: nowIso_()
  };
  appendRowObj_('Subtasks', subtask);
  return { subtask: subtask };
}

function handleUpdateSubtask_(state, currentUser, payload) {
  var subtask = findById_(state.subtasks, payload.id);
  if (!subtask) throw createHttpError_('Subtask not found', 404);
  requireAccess_(state, currentUser, 'task', subtask.taskId, 'edit', 'updating subtask');

  if (payload.title !== undefined) subtask.title = String(payload.title).trim();
  if (payload.status !== undefined) subtask.status = String(payload.status);
  if (payload.completed !== undefined) subtask.completed = Boolean(payload.completed);
  if (payload.assigneeId !== undefined) subtask.assigneeId = payload.assigneeId || null;
  if (payload.priority !== undefined) subtask.priority = payload.priority;
  if (payload.dueDate !== undefined) subtask.dueDate = payload.dueDate || null;
  if (payload.order !== undefined) subtask.order = Number(payload.order);

  updateRowObj_('Subtasks', subtask.id, subtask);
  return { subtask: subtask };
}

function handleDeleteSubtask_(state, currentUser, payload) {
  var subtask = findById_(state.subtasks, payload.id);
  if (!subtask) throw createHttpError_('Subtask not found', 404);
  requireAccess_(state, currentUser, 'task', subtask.taskId, 'edit', 'deleting subtask');

  deleteRowsWhere_('Subtasks', function (st) { return st.id === subtask.id; });
  return { deletedId: subtask.id };
}

function handleCreateChecklist_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.taskId);
  if (!task) throw createHttpError_('Parent Task not found', 404);
  requireAccess_(state, currentUser, 'task', task.id, 'edit', 'creating checklist item');

  var title = String(payload.title || '').trim();
  if (!title) throw createHttpError_('Checklist title is required', 400);

  var checklist = {
    id: 'chk-' + Utilities.getUuid().slice(0, 8),
    taskId: task.id,
    title: title,
    completed: Boolean(payload.completed),
    order: payload.order !== undefined ? Number(payload.order) : state.checklists.length
  };
  appendRowObj_('Checklists', checklist);
  return { checklist: checklist };
}

function handleUpdateChecklist_(state, currentUser, payload) {
  var checklist = findById_(state.checklists, payload.id);
  if (!checklist) throw createHttpError_('Checklist item not found', 404);
  requireAccess_(state, currentUser, 'task', checklist.taskId, 'edit', 'updating checklist item');

  if (payload.title !== undefined) checklist.title = String(payload.title).trim();
  if (payload.completed !== undefined) checklist.completed = Boolean(payload.completed);
  if (payload.order !== undefined) checklist.order = Number(payload.order);

  updateRowObj_('Checklists', checklist.id, checklist);
  return { checklist: checklist };
}

function handleDeleteChecklist_(state, currentUser, payload) {
  var checklist = findById_(state.checklists, payload.id);
  if (!checklist) throw createHttpError_('Checklist item not found', 404);
  requireAccess_(state, currentUser, 'task', checklist.taskId, 'edit', 'deleting checklist item');

  deleteRowsWhere_('Checklists', function (c) { return c.id === checklist.id; });
  return { deletedId: checklist.id };
}

function handleCreateComment_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.taskId);
  if (!task) throw createHttpError_('Parent Task not found', 404);
  requireAccess_(state, currentUser, 'task', task.id, 'comment', 'posting comment');

  var content = String(payload.content || '').trim();
  if (!content) throw createHttpError_('Comment content is required', 400);

  var comment = {
    id: 'cmt-' + Utilities.getUuid().slice(0, 8),
    taskId: task.id,
    userId: currentUser.id,
    content: content,
    createdAt: nowIso_()
  };
  appendRowObj_('Comments', comment);
  logActivity_(task.id, currentUser.id, 'commented', 'Added a comment');
  return { comment: comment };
}

function handleDeleteComment_(state, currentUser, payload) {
  var comment = findById_(state.comments, payload.id);
  if (!comment) throw createHttpError_('Comment not found', 404);

  var access = getEffectiveAccess_(state, currentUser, 'task', comment.taskId);
  var canDelete = access === 'full_edit' || (hasAnyAccess_(access, 'comment') && comment.userId === currentUser.id);
  if (!canDelete) {
    throw createHttpError_('Forbidden: cannot delete this comment', 403);
  }

  deleteRowsWhere_('Comments', function (cm) { return cm.id === comment.id; });
  return { deletedId: comment.id };
}

function handleUpsertPermission_(state, currentUser, payload) {
  var entityType = payload.entityType;
  var entityId = payload.entityId;
  var targetUserId = payload.userId;
  var accessLevel = payload.accessLevel;

  if (['space', 'folder', 'list', 'task'].indexOf(entityType) === -1) {
    throw createHttpError_('Invalid entityType', 400);
  }
  if (['full_edit', 'edit', 'comment', 'view_only'].indexOf(accessLevel) === -1) {
    throw createHttpError_('Invalid accessLevel', 400);
  }
  if (!findById_(state.users, targetUserId)) {
    throw createHttpError_('Target user not found', 404);
  }

  requireAccess_(state, currentUser, entityType, entityId, 'full_edit', 'managing permissions');

  var existing = null;
  for (var i = 0; i < state.permissions.length; i++) {
    var p = state.permissions[i];
    if (p.entityType === entityType && p.entityId === entityId && p.userId === targetUserId) {
      existing = p;
      break;
    }
  }

  if (existing) {
    existing.accessLevel = accessLevel;
    existing.grantedBy = currentUser.id;
    updateRowObj_('Permissions', existing.id, existing);
    return { permission: existing };
  }

  var perm = {
    id: 'perm-' + Utilities.getUuid().slice(0, 8),
    entityType: entityType,
    entityId: entityId,
    userId: targetUserId,
    accessLevel: accessLevel,
    grantedBy: currentUser.id,
    createdAt: nowIso_()
  };
  appendRowObj_('Permissions', perm);
  return { permission: perm };
}

function handleDeletePermission_(state, currentUser, payload) {
  var perm = findById_(state.permissions, payload.id);
  if (!perm) throw createHttpError_('Permission entry not found', 404);
  requireAccess_(state, currentUser, perm.entityType, perm.entityId, 'full_edit', 'revoking permission');

  deleteRowsWhere_('Permissions', function (p) { return p.id === perm.id; });
  return { deletedId: perm.id };
}

// ============================================================================
// Per-User Time Tracking Handlers
// ============================================================================

function stopRunningTimersForUser_(state, userId, nowIso) {
  var stopped = [];
  var nowMs = new Date(nowIso).getTime();
  for (var i = 0; i < state.timeLogs.length; i++) {
    var tl = state.timeLogs[i];
    if (tl.userId === userId && tl.isRunning) {
      var startMs = new Date(tl.startTime).getTime();
      var elapsed = Math.max(1, Math.round((nowMs - startMs) / 1000));
      tl.isRunning = false;
      tl.endTime = nowIso;
      tl.durationSeconds = elapsed;
      updateRowObj_('TimeLogs', tl.id, tl);
      stopped.push(tl);
    }
  }
  return stopped;
}

function handleStartTimer_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.taskId);
  if (!task) throw createHttpError_('Task not found', 404);
  requireAccess_(state, currentUser, 'task', task.id, 'edit', 'tracking time');

  var now = nowIso_();
  stopRunningTimersForUser_(state, currentUser.id, now);

  var entry = {
    id: 'tl-' + Utilities.getUuid().slice(0, 8),
    taskId: task.id,
    userId: currentUser.id,
    startTime: now,
    endTime: null,
    durationSeconds: 0,
    note: String(payload.note || '').trim(),
    isRunning: true,
    createdAt: now
  };
  appendRowObj_('TimeLogs', entry);
  return { timeLog: entry };
}

function handleStopTimer_(state, currentUser, payload) {
  var now = nowIso_();
  var nowMs = new Date(now).getTime();
  var target = payload.id ? findById_(state.timeLogs, payload.id) : null;

  if (target) {
    if (target.userId !== currentUser.id) {
      throw createHttpError_('Forbidden: You can only stop your own running timer', 403);
    }
    if (!target.isRunning) {
      return { timeLog: target };
    }
    var startMs = new Date(target.startTime).getTime();
    target.isRunning = false;
    target.endTime = now;
    target.durationSeconds = Math.max(1, Math.round((nowMs - startMs) / 1000));
    updateRowObj_('TimeLogs', target.id, target);
    logActivity_(target.taskId, currentUser.id, 'time_logged', 'Tracked ' + Math.round(target.durationSeconds / 60) + 'm');
    return { timeLog: target };
  }

  var stopped = stopRunningTimersForUser_(state, currentUser.id, now);
  return { stopped: stopped };
}

function handleLogTime_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.taskId);
  if (!task) throw createHttpError_('Task not found', 404);
  requireAccess_(state, currentUser, 'task', task.id, 'edit', 'logging time');

  var durationSeconds = Number(payload.durationSeconds || 0);
  if (!durationSeconds || durationSeconds <= 0) {
    throw createHttpError_('Duration must be greater than 0', 400);
  }
  var now = nowIso_();
  var startIso = new Date(new Date(now).getTime() - durationSeconds * 1000).toISOString();
  var entry = {
    id: 'tl-' + Utilities.getUuid().slice(0, 8),
    taskId: task.id,
    userId: currentUser.id,
    startTime: startIso,
    endTime: now,
    durationSeconds: Math.round(durationSeconds),
    note: String(payload.note || '').trim(),
    isRunning: false,
    createdAt: now
  };
  appendRowObj_('TimeLogs', entry);
  logActivity_(task.id, currentUser.id, 'time_logged', 'Logged ' + Math.round(durationSeconds / 60) + 'm');
  return { timeLog: entry };
}

function handleDeleteTimeLog_(state, currentUser, payload) {
  var entry = findById_(state.timeLogs, payload.id);
  if (!entry) throw createHttpError_('Time log not found', 404);

  var access = getEffectiveAccess_(state, currentUser, 'task', entry.taskId);
  var canDelete = access === 'full_edit' || (hasAnyAccess_(access, 'edit') && entry.userId === currentUser.id);
  if (!canDelete) {
    throw createHttpError_('Forbidden: cannot delete this time log', 403);
  }

  deleteRowsWhere_('TimeLogs', function (tl) { return tl.id === entry.id; });
  return { deletedId: entry.id };
}

function handleUpdateColumns_(state, currentUser, payload) {
  if (currentUser.workspaceRole !== 'owner' && currentUser.workspaceRole !== 'admin') {
    throw createHttpError_('Forbidden: Only Owners and Admins can modify workspace columns', 403);
  }
  var columns = Array.isArray(payload.columns) ? payload.columns : null;
  if (!columns || columns.length === 0) {
    throw createHttpError_('Columns array is required', 400);
  }
  var ws = state.workspaces[0];
  if (!ws) {
    throw createHttpError_('Workspace not found', 404);
  }
  ws.columns = columns;
  updateRowObj_('Workspaces', ws.id, ws);
  return { columns: ws.columns };
}

function handleRenameSpreadsheet_(state, currentUser, payload) {
  if (currentUser.workspaceRole !== 'owner' && currentUser.workspaceRole !== 'admin') {
    throw createHttpError_('Forbidden: Only Owners and Admins can rename the Google Sheet', 403);
  }
  var name = String(payload.name || '').trim();
  if (!name) throw createHttpError_('Spreadsheet name is required', 400);
  var ss = getSpreadsheet_();
  ss.rename(name);
  return { spreadsheetName: ss.getName() };
}

function handleAddAttachment_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.taskId);
  if (!task) throw createHttpError_('Task not found', 404);
  requireAccess_(state, currentUser, 'task', task.id, 'edit', 'adding attachment');

  var name = String(payload.name || '').trim();
  var url = String(payload.url || '').trim();
  if (!name || !url) {
    throw createHttpError_('Attachment name and url are required', 400);
  }

  var attachment = {
    id: 'att-' + Utilities.getUuid().slice(0, 8),
    taskId: task.id,
    name: name,
    url: url,
    mimeType: String(payload.mimeType || 'link'),
    sizeLabel: String(payload.sizeLabel || 'Link'),
    uploadedBy: currentUser.id,
    createdAt: nowIso_()
  };
  appendRowObj_('Attachments', attachment);
  logActivity_(task.id, currentUser.id, 'attached', 'Attached "' + attachment.name + '"');
  return { attachment: attachment };
}

/**
 * NOTE ON <= 4 MB ATTACHMENT LIMIT:
 * google.script.run has a ~4-5 MB payload ceiling (and base64 encoding adds ~33%
 * overhead). Keep direct uploads <= 4 MB; for larger files, upload directly to
 * Google Drive and attach via link, or use a separate USER_ACCESSING Drive
 * resumable-upload script.
 */
function handleUploadAttachment_(state, currentUser, payload) {
  var task = findById_(state.tasks, payload.taskId);
  if (!task) throw createHttpError_('Task not found', 404);
  requireAccess_(state, currentUser, 'task', task.id, 'edit', 'uploading attachment');

  var name = String(payload.name || '').trim();
  var base64Data = String(payload.base64Data || '').trim();
  if (!name || !base64Data) {
    throw createHttpError_('File name and base64Data are required', 400);
  }

  var cleanBase64 = base64Data.replace(/^data:[^;]+;base64,/, '');
  var bytes = Utilities.base64Decode(cleanBase64);
  var mimeType = String(payload.mimeType || 'application/octet-stream');
  var blob = Utilities.newBlob(bytes, mimeType, name);

  var folders = DriveApp.getFoldersByName('GridFlow Attachments');
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('GridFlow Attachments');
  var file = folder.createFile(blob);
  var fileUrl = file.getUrl();

  var sizeLabel = payload.sizeLabel ? String(payload.sizeLabel) : formatByteSize_(bytes.length);
  var attachment = {
    id: 'att-' + Utilities.getUuid().slice(0, 8),
    taskId: task.id,
    name: name,
    url: fileUrl,
    mimeType: mimeType,
    sizeLabel: sizeLabel,
    uploadedBy: currentUser.id,
    createdAt: nowIso_()
  };
  appendRowObj_('Attachments', attachment);
  logActivity_(task.id, currentUser.id, 'attached', 'Uploaded "' + attachment.name + '"');
  return { attachment: attachment };
}

function handleDeleteAttachment_(state, currentUser, payload) {
  var attachment = findById_(state.attachments || [], payload.id);
  if (!attachment) throw createHttpError_('Attachment not found', 404);

  var access = getEffectiveAccess_(state, currentUser, 'task', attachment.taskId);
  var canDelete = access === 'full_edit' || (hasAnyAccess_(access, 'edit') && attachment.uploadedBy === currentUser.id);
  if (!canDelete) {
    throw createHttpError_('Forbidden: cannot delete this attachment', 403);
  }

  deleteRowsWhere_('Attachments', function (a) { return a.id === attachment.id; });
  return { deletedId: attachment.id };
}

function handleAddDependency_(state, currentUser, payload) {
  var taskId = String(payload.taskId || '').trim();
  var relatedTaskId = String(payload.relatedTaskId || '').trim();
  var type = String(payload.type || '').trim();

  if (!taskId || !relatedTaskId) {
    throw createHttpError_('taskId and relatedTaskId are required', 400);
  }
  if (taskId === relatedTaskId) {
    throw createHttpError_('A task cannot depend on itself', 400);
  }
  if (['blocking', 'waiting_on', 'linked'].indexOf(type) === -1) {
    throw createHttpError_('Invalid dependency type', 400);
  }

  var task = findById_(state.tasks, taskId);
  var relatedTask = findById_(state.tasks, relatedTaskId);
  if (!task || !relatedTask) {
    throw createHttpError_('Task or related task not found', 404);
  }
  requireAccess_(state, currentUser, 'task', task.id, 'edit', 'adding dependency');

  var existingDeps = state.dependencies || [];
  for (var i = 0; i < existingDeps.length; i++) {
    var d = existingDeps[i];
    if (d.taskId === taskId && d.relatedTaskId === relatedTaskId && d.type === type) {
      throw createHttpError_('This dependency already exists', 400);
    }
  }

  var dependency = {
    id: 'dep-' + Utilities.getUuid().slice(0, 8),
    taskId: taskId,
    relatedTaskId: relatedTaskId,
    type: type,
    createdBy: currentUser.id,
    createdAt: nowIso_()
  };
  appendRowObj_('Dependencies', dependency);
  logActivity_(taskId, currentUser.id, 'dependency_added', 'Added ' + type + ' dependency to "' + relatedTask.title + '"');
  return { dependency: dependency };
}

function handleDeleteDependency_(state, currentUser, payload) {
  var dep = findById_(state.dependencies || [], payload.id);
  if (!dep) throw createHttpError_('Dependency not found', 404);
  requireAccess_(state, currentUser, 'task', dep.taskId, 'edit', 'deleting dependency');

  deleteRowsWhere_('Dependencies', function (d) { return d.id === dep.id; });
  return { deletedId: dep.id };
}

function formatByteSize_(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// ============================================================================
// Utilities
// ============================================================================

function logActivity_(taskId, userId, action, details) {
  var entry = {
    id: 'act-' + Utilities.getUuid().slice(0, 8),
    taskId: taskId,
    userId: userId,
    action: action,
    details: details,
    createdAt: nowIso_()
  };
  appendRowObj_('ActivityLog', entry);
}

function computeInitials_(name) {
  var parts = String(name || '').trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function nowIso_() {
  return new Date().toISOString();
}

function createHttpError_(message, status) {
  var err = new Error(message);
  err.status = status || 400;
  return err;
}

function handleError_(err) {
  var status = (err && err.status) ? err.status : 500;
  var message = (err && err.message) ? err.message : String(err);
  return jsonResponse_({ error: message, status: status });
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
