// ============================================================================
// Sheet Persistence Helpers
// ============================================================================

var _ssCache = null;
var TAB_CACHE_TTL_SEC = 21600; // 6 hours; invalidated immediately on write
var TAB_CACHE_MAX_BYTES = 95000; // Stay safely under CacheService 100 KB per-key limit

function getSpreadsheet_() {
  if (!_ssCache) {
    _ssCache = SpreadsheetApp.getActiveSpreadsheet();
  }
  return _ssCache;
}

function getTabCacheKey_(ss, tableName) {
  return 'gf_tab_' + ss.getId() + '_' + tableName;
}

function invalidateTabCache_(tableName) {
  try {
    var ss = getSpreadsheet_();
    CacheService.getScriptCache().remove(getTabCacheKey_(ss, tableName));
  } catch (_) {}
}

function invalidateAllTabCaches_() {
  try {
    var ss = getSpreadsheet_();
    var keys = [];
    for (var tableName in SHEET_SCHEMAS) {
      if (Object.prototype.hasOwnProperty.call(SHEET_SCHEMAS, tableName)) {
        keys.push(getTabCacheKey_(ss, tableName));
      }
    }
    if (keys.length > 0) {
      CacheService.getScriptCache().removeAll(keys);
    }
  } catch (_) {}
}

function putTabCache_(ss, tableName, items) {
  var key = getTabCacheKey_(ss, tableName);
  try {
    var serialized = JSON.stringify(items);
    if (serialized.length < TAB_CACHE_MAX_BYTES) {
      // Remove any older entry first, then store compact new cache
      CacheService.getScriptCache().remove(key);
      CacheService.getScriptCache().put(key, serialized, TAB_CACHE_TTL_SEC);
    } else {
      // Clear stale cache if table grew past CacheService limit
      CacheService.getScriptCache().remove(key);
    }
  } catch (_) {
    try {
      CacheService.getScriptCache().remove(key);
    } catch (__) {}
  }
}

function loadState_() {
  var ss = getSpreadsheet_();
  var tableMap = {
    users: 'Users',
    workspaces: 'Workspaces',
    spaces: 'Spaces',
    folders: 'Folders',
    lists: 'Lists',
    tasks: 'Tasks',
    subtasks: 'Subtasks',
    checklists: 'Checklists',
    comments: 'Comments',
    permissions: 'Permissions',
    activities: 'ActivityLog',
    timeLogs: 'TimeLogs',
    attachments: 'Attachments',
    dependencies: 'Dependencies',
    teams: 'Teams'
  };

  var cachedByKey = {};
  try {
    var keys = [];
    for (var prop in tableMap) {
      if (Object.prototype.hasOwnProperty.call(tableMap, prop)) {
        keys.push(getTabCacheKey_(ss, tableMap[prop]));
      }
    }
    cachedByKey = CacheService.getScriptCache().getAll(keys) || {};
  } catch (_) {
    cachedByKey = {};
  }

  var state = {};
  for (var stateKey in tableMap) {
    if (!Object.prototype.hasOwnProperty.call(tableMap, stateKey)) continue;
    var tableName = tableMap[stateKey];
    var cacheKey = getTabCacheKey_(ss, tableName);
    var raw = cachedByKey[cacheKey];
    if (raw) {
      try {
        state[stateKey] = JSON.parse(raw);
        continue;
      } catch (_) {}
    }
    state[stateKey] = readTable_(ss, tableName, true);
  }
  return state;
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
    dependencies: [],
    teams: readTable_(ss, 'Teams')
  };

  if (action === 'updateColumns' || action === 'createSpace') {
    core.workspaces = readTable_(ss, 'Workspaces');
  }
  if (
    action === 'createTask' || action === 'updateTask' || action === 'deleteTask' ||
    action === 'batchUpdateTasks' || action === 'batchDeleteTasks' ||
    action === 'updateSpace' || action === 'deleteSpace' || action === 'deleteFolder' || action === 'deleteList' ||
    action === 'duplicateEntity' ||
    action === 'createSubtask' || action === 'createChecklist' || action === 'createComment' ||
    action === 'startTimer' || action === 'logTime' ||
    action === 'addAttachment' || action === 'uploadAttachment' ||
    action === 'upsertPermission' || action === 'deletePermission'
  ) {
    core.tasks = readTable_(ss, 'Tasks');
  }
  if (action === 'updateSubtask' || action === 'deleteSubtask' || action === 'deleteTask' || action === 'batchDeleteTasks' || action === 'deleteList' || action === 'deleteFolder' || action === 'deleteSpace' || action === 'duplicateEntity') {
    core.tasks = core.tasks.length ? core.tasks : readTable_(ss, 'Tasks');
    core.subtasks = readTable_(ss, 'Subtasks');
  }
  if (action === 'updateChecklist' || action === 'deleteChecklist' || action === 'deleteTask' || action === 'batchDeleteTasks' || action === 'duplicateEntity') {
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

function readTable_(ss, tableName, skipCacheLookup) {
  if (!skipCacheLookup) {
    try {
      var cached = CacheService.getScriptCache().get(getTabCacheKey_(ss, tableName));
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (_) {}
  }

  var sheet = ss.getSheetByName(tableName);
  if (!sheet || sheet.getLastRow() <= 1) {
    putTabCache_(ss, tableName, []);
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
  putTabCache_(ss, tableName, results);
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
    invalidateTabCache_(tableName);
    return;
  }
  var rows = [];
  for (var i = 0; i < items.length; i++) {
    rows.push(objectToRow_(tableName, items[i]));
  }
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  invalidateTabCache_(tableName);
}

function appendRowObj_(tableName, obj) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(tableName);
  sheet.appendRow(objectToRow_(tableName, obj));
  invalidateTabCache_(tableName);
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
      invalidateTabCache_(tableName);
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
