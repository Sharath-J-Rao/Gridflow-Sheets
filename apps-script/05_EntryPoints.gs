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
    case 'duplicateEntity':
      return handleDuplicateEntity_(state, currentUser, payload);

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

    case 'createTeam':
      return handleCreateTeam_(state, currentUser, payload);
    case 'updateTeam':
      return handleUpdateTeam_(state, currentUser, payload);
    case 'deleteTeam':
      return handleDeleteTeam_(state, currentUser, payload);
    case 'importFromSheet':
      return handleImportFromSheet_(state, currentUser, payload);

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

