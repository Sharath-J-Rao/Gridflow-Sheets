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

function buildDomainViewer_(ssoEmail) {
  var lower = String(ssoEmail || '').toLowerCase();
  var localPart = ssoEmail.split('@')[0] || 'Viewer';
  var initials = localPart.slice(0, 2).toUpperCase();
  return {
    id: 'domain-viewer-' + lower,
    name: localPart + ' (Viewer)',
    email: ssoEmail,
    avatarColor: '#64748B',
    initials: initials || 'DV',
    workspaceRole: 'guest',
    createdAt: '',
    isDomainViewer: true
  };
}

function resolveUser_(state, userId) {
  if (!state.users || state.users.length === 0) return null;

  var ssoEmail = getAuthenticatedEmail_();
  var ssoUser = null;
  if (ssoEmail) {
    var lowerSso = ssoEmail.toLowerCase();
    for (var k = 0; k < state.users.length; k++) {
      if (state.users[k].email && state.users[k].email.toLowerCase() === lowerSso) {
        ssoUser = state.users[k];
        break;
      }
    }
    // Uninvited domain user: always treat as read-only Domain Viewer (never Owner)
    if (!ssoUser) {
      return buildDomainViewer_(ssoEmail);
    }
    // Invited Member or Guest: locked to their own SSO account
    if (ssoUser.workspaceRole !== 'owner' && ssoUser.workspaceRole !== 'admin') {
      return ssoUser;
    }
    // Owner/Admin may use the sidebar switcher to preview another user's view
    if (userId) {
      var target = findById_(state.users, userId);
      if (target) return target;
    }
    return ssoUser;
  }

  if (userId) {
    var byId = findById_(state.users, userId);
    if (byId) return byId;
    return null;
  }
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

function getUserTeamIds_(state, userId) {
  var map = {};
  var teams = state.teams || [];
  for (var i = 0; i < teams.length; i++) {
    var t = teams[i];
    if (Array.isArray(t.memberIds) && t.memberIds.indexOf(userId) !== -1) {
      map[t.id] = true;
    }
  }
  return map;
}

function getExplicitPerm_(state, entityType, entityId, userId) {
  var bestTeamPerm = null;
  var teamIds = null;
  for (var i = 0; i < state.permissions.length; i++) {
    var p = state.permissions[i];
    if (p.entityType !== entityType || p.entityId !== entityId) continue;
    // Direct user override takes precedence at this entity level
    if (p.userId && p.userId === userId) {
      return p.accessLevel;
    }
    if (p.teamId) {
      if (!teamIds) teamIds = getUserTeamIds_(state, userId);
      if (teamIds[p.teamId]) {
        if (!bestTeamPerm || (ACCESS_RANK[p.accessLevel] || 0) > (ACCESS_RANK[bestTeamPerm] || 0)) {
          bestTeamPerm = p.accessLevel;
        }
      }
    }
  }
  return bestTeamPerm;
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

  // Uninvited Domain Viewer: view_only on non-private items; Private items remain hidden
  if (user.isDomainViewer) {
    var privLayer =
      (space && space.isPrivate) ||
      (folder && folder.isPrivate) ||
      (list && list.isPrivate);
    return privLayer ? null : 'view_only';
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
    teams: state.teams || [],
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

