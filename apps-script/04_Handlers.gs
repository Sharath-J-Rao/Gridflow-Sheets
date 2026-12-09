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

function handleDuplicateEntity_(state, currentUser, payload) {
  if (currentUser.workspaceRole === 'guest') {
    throw createHttpError_('Forbidden: Guests cannot duplicate containers', 403);
  }
  var entityType = String(payload.entityType || '').trim();
  var entityId = String(payload.id || '').trim();
  if (!entityType || !entityId) {
    throw createHttpError_('entityType and id are required', 400);
  }

  function cloneTaskIntoList_(srcTask, targetSpaceId, targetFolderId, targetListId) {
    var newTaskId = 'task-' + Utilities.getUuid().slice(0, 8);
    var clonedTask = {
      id: newTaskId,
      listId: targetListId,
      spaceId: targetSpaceId,
      folderId: targetFolderId,
      title: srcTask.title,
      description: srcTask.description || '',
      status: srcTask.status,
      priority: srcTask.priority || 'normal',
      assigneeIds: Array.isArray(srcTask.assigneeIds) ? srcTask.assigneeIds.slice() : [],
      dueDate: srcTask.dueDate || null,
      startDate: srcTask.startDate || null,
      timeEstimateMinutes: srcTask.timeEstimateMinutes || 0,
      tags: Array.isArray(srcTask.tags) ? srcTask.tags.slice() : [],
      customFields: srcTask.customFields && typeof srcTask.customFields === 'object'
        ? JSON.parse(JSON.stringify(srcTask.customFields))
        : {},
      creatorId: currentUser.id,
      order: srcTask.order || 0,
      createdAt: nowIso_(),
      updatedAt: nowIso_()
    };
    appendRowObj_('Tasks', clonedTask);

    for (var s = 0; s < state.subtasks.length; s++) {
      var st = state.subtasks[s];
      if (st.taskId !== srcTask.id) continue;
      appendRowObj_('Subtasks', {
        id: 'sub-' + Utilities.getUuid().slice(0, 8),
        taskId: newTaskId,
        title: st.title,
        completed: Boolean(st.completed),
        assigneeId: st.assigneeId || null,
        dueDate: st.dueDate || null,
        order: st.order || 0
      });
    }
    for (var c = 0; c < state.checklists.length; c++) {
      var ch = state.checklists[c];
      if (ch.taskId !== srcTask.id) continue;
      appendRowObj_('Checklists', {
        id: 'chk-' + Utilities.getUuid().slice(0, 8),
        taskId: newTaskId,
        title: ch.title,
        completed: Boolean(ch.completed),
        order: ch.order || 0
      });
    }
  }

  function cloneListIntoTarget_(srcList, targetSpaceId, targetFolderId, copyName) {
    var newList = {
      id: 'list-' + Utilities.getUuid().slice(0, 8),
      spaceId: targetSpaceId,
      folderId: targetFolderId,
      name: copyName || (srcList.name + ' (Copy)'),
      description: srcList.description || '',
      isPrivate: Boolean(srcList.isPrivate),
      ownerId: currentUser.id,
      order: state.lists.length,
      createdAt: nowIso_()
    };
    appendRowObj_('Lists', newList);
    for (var t = 0; t < state.tasks.length; t++) {
      if (state.tasks[t].listId === srcList.id) {
        cloneTaskIntoList_(state.tasks[t], targetSpaceId, targetFolderId, newList.id);
      }
    }
    return newList;
  }

  if (entityType === 'list') {
    var srcList = findById_(state.lists, entityId);
    if (!srcList) throw createHttpError_('List not found', 404);
    requireAccess_(state, currentUser, 'list', srcList.id, 'edit', 'duplicating list');
    var duplicatedList = cloneListIntoTarget_(srcList, srcList.spaceId, srcList.folderId, srcList.name + ' (Copy)');
    return { list: duplicatedList };
  }

  if (entityType === 'folder') {
    var srcFolder = findById_(state.folders, entityId);
    if (!srcFolder) throw createHttpError_('Folder not found', 404);
    requireAccess_(state, currentUser, 'folder', srcFolder.id, 'edit', 'duplicating folder');
    var newFolder = {
      id: 'folder-' + Utilities.getUuid().slice(0, 8),
      spaceId: srcFolder.spaceId,
      name: srcFolder.name + ' (Copy)',
      isPrivate: Boolean(srcFolder.isPrivate),
      ownerId: currentUser.id,
      order: state.folders.length,
      createdAt: nowIso_()
    };
    appendRowObj_('Folders', newFolder);
    for (var fl = 0; fl < state.lists.length; fl++) {
      if (state.lists[fl].folderId === srcFolder.id) {
        cloneListIntoTarget_(state.lists[fl], srcFolder.spaceId, newFolder.id, state.lists[fl].name);
      }
    }
    return { folder: newFolder };
  }

  if (entityType === 'space') {
    var srcSpace = findById_(state.spaces, entityId);
    if (!srcSpace) throw createHttpError_('Space not found', 404);
    requireAccess_(state, currentUser, 'space', srcSpace.id, 'edit', 'duplicating space');
    var newSpace = {
      id: 'space-' + Utilities.getUuid().slice(0, 8),
      workspaceId: srcSpace.workspaceId,
      name: srcSpace.name + ' (Copy)',
      color: srcSpace.color || '#7B68EE',
      icon: srcSpace.icon || 'folder',
      isPrivate: Boolean(srcSpace.isPrivate),
      ownerId: currentUser.id,
      statuses: Array.isArray(srcSpace.statuses) ? JSON.parse(JSON.stringify(srcSpace.statuses)) : DEFAULT_STATUSES,
      order: state.spaces.length,
      createdAt: nowIso_()
    };
    appendRowObj_('Spaces', newSpace);

    var folderIdMap = {};
    for (var f = 0; f < state.folders.length; f++) {
      var sf = state.folders[f];
      if (sf.spaceId !== srcSpace.id) continue;
      var clonedFolder = {
        id: 'folder-' + Utilities.getUuid().slice(0, 8),
        spaceId: newSpace.id,
        name: sf.name,
        isPrivate: Boolean(sf.isPrivate),
        ownerId: currentUser.id,
        order: sf.order || 0,
        createdAt: nowIso_()
      };
      appendRowObj_('Folders', clonedFolder);
      folderIdMap[sf.id] = clonedFolder.id;
    }

    for (var l = 0; l < state.lists.length; l++) {
      var sl = state.lists[l];
      if (sl.spaceId !== srcSpace.id) continue;
      var mappedFolderId = sl.folderId ? (folderIdMap[sl.folderId] || null) : null;
      cloneListIntoTarget_(sl, newSpace.id, mappedFolderId, sl.name);
    }
    return { space: newSpace };
  }

  throw createHttpError_('Unsupported entityType: ' + entityType, 400);
}

function handleCreateTask_(state, currentUser, payload) {
  var list = findById_(state.lists, payload.listId);
  if (!list) throw createHttpError_('List not found', 404);
  requireAccess_(state, currentUser, 'list', list.id, 'edit', 'creating task');

  var title = String(payload.title || '').trim();
  if (!title) throw createHttpError_('Task title is required', 400);

  var space = findById_(state.spaces, list.spaceId);
  var defaultStatus = (space && Array.isArray(space.statuses) && space.statuses.length > 0)
    ? space.statuses[0].name
    : 'TO DO';

  var now = nowIso_();
  var task = {
    id: 'task-' + Utilities.getUuid().slice(0, 8),
    listId: list.id,
    spaceId: list.spaceId,
    folderId: list.folderId,
    title: title,
    description: payload.description || '',
    status: payload.status || defaultStatus,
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

  if (payload.listId !== undefined && payload.listId !== task.listId) {
    var targetList = findById_(state.lists, payload.listId);
    if (!targetList) throw createHttpError_('Target list not found', 404);
    requireAccess_(state, currentUser, 'list', targetList.id, 'edit', 'moving task to list');
    task.listId = targetList.id;
    task.spaceId = targetList.spaceId;
    task.folderId = targetList.folderId || null;
    logActivity_(task.id, currentUser.id, 'moved_list', 'Moved task to list ' + targetList.name);
  }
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

  var targetMoveList = null;
  if (patch.listId !== undefined) {
    targetMoveList = findById_(state.lists, patch.listId);
    if (!targetMoveList) throw createHttpError_('Target list not found', 404);
    requireAccess_(state, currentUser, 'list', targetMoveList.id, 'edit', 'moving tasks to list');
  }

  var now = nowIso_();
  var updatedTasks = [];
  for (var j = 0; j < targetTasks.length; j++) {
    var t = targetTasks[j];
    var oldStatus = t.status;
    if (targetMoveList && t.listId !== targetMoveList.id) {
      t.listId = targetMoveList.id;
      t.spaceId = targetMoveList.spaceId;
      t.folderId = targetMoveList.folderId || null;
      logActivity_(t.id, currentUser.id, 'moved_list', 'Moved task to list ' + targetMoveList.name);
    }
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
  var targetUserId = payload.userId || '';
  var targetTeamId = payload.teamId || '';
  var accessLevel = payload.accessLevel;

  if (['space', 'folder', 'list', 'task'].indexOf(entityType) === -1) {
    throw createHttpError_('Invalid entityType', 400);
  }
  if (['full_edit', 'edit', 'comment', 'view_only'].indexOf(accessLevel) === -1) {
    throw createHttpError_('Invalid accessLevel', 400);
  }
  if (!targetUserId && !targetTeamId) {
    throw createHttpError_('userId or teamId is required', 400);
  }
  if (targetUserId && !findById_(state.users, targetUserId)) {
    throw createHttpError_('Target user not found', 404);
  }
  if (targetTeamId && !findById_(state.teams || [], targetTeamId)) {
    throw createHttpError_('Target team not found', 404);
  }

  requireAccess_(state, currentUser, entityType, entityId, 'full_edit', 'managing permissions');

  var existing = null;
  for (var i = 0; i < state.permissions.length; i++) {
    var p = state.permissions[i];
    var matchesTarget = targetTeamId
      ? (p.teamId === targetTeamId)
      : (p.userId === targetUserId && !p.teamId);
    if (p.entityType === entityType && p.entityId === entityId && matchesTarget) {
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
    teamId: targetTeamId || undefined,
    accessLevel: accessLevel,
    grantedBy: currentUser.id,
    createdAt: nowIso_()
  };
  appendRowObj_('Permissions', perm);
  return { permission: perm };
}

function handleCreateTeam_(state, currentUser, payload) {
  if (currentUser.workspaceRole !== 'owner' && currentUser.workspaceRole !== 'admin') {
    throw createHttpError_('Forbidden: only Workspace Owner or Admin can create teams', 403);
  }
  var name = String(payload.name || '').trim();
  if (!name) throw createHttpError_('Team name is required', 400);

  var team = {
    id: 'team-' + Utilities.getUuid().slice(0, 8),
    name: name,
    description: String(payload.description || '').trim(),
    color: String(payload.color || '#7B68EE'),
    memberIds: Array.isArray(payload.memberIds) ? payload.memberIds : [],
    creatorId: currentUser.id,
    createdAt: nowIso_()
  };
  appendRowObj_('Teams', team);
  return { team: team };
}

function handleUpdateTeam_(state, currentUser, payload) {
  if (currentUser.workspaceRole !== 'owner' && currentUser.workspaceRole !== 'admin') {
    throw createHttpError_('Forbidden: only Workspace Owner or Admin can update teams', 403);
  }
  var team = findById_(state.teams || [], payload.id);
  if (!team) throw createHttpError_('Team not found', 404);

  if (payload.name !== undefined) team.name = String(payload.name).trim() || team.name;
  if (payload.description !== undefined) team.description = String(payload.description || '').trim();
  if (payload.color !== undefined) team.color = String(payload.color);
  if (payload.memberIds !== undefined) {
    team.memberIds = Array.isArray(payload.memberIds) ? payload.memberIds : [];
  }
  updateRowObj_('Teams', team.id, team);
  return { team: team };
}

function handleDeleteTeam_(state, currentUser, payload) {
  if (currentUser.workspaceRole !== 'owner' && currentUser.workspaceRole !== 'admin') {
    throw createHttpError_('Forbidden: only Workspace Owner or Admin can delete teams', 403);
  }
  var team = findById_(state.teams || [], payload.id);
  if (!team) throw createHttpError_('Team not found', 404);

  deleteRowsWhere_('Teams', function (t) { return t.id === team.id; });
  deleteRowsWhere_('Permissions', function (p) { return p.teamId === team.id; });
  return { deletedId: team.id };
}

function handleImportFromSheet_(state, currentUser, payload) {
  var rawUrlOrId = String(payload.spreadsheetUrlOrId || '').trim();
  var targetListId = String(payload.targetListId || '').trim();
  var tabName = String(payload.sheetName || '').trim();

  if (!rawUrlOrId) throw createHttpError_('Spreadsheet URL or ID is required', 400);
  if (!targetListId) throw createHttpError_('Target List is required', 400);

  var targetList = findById_(state.lists, targetListId);
  if (!targetList) throw createHttpError_('Target List not found', 404);
  requireAccess_(state, currentUser, 'list', targetList.id, 'edit', 'importing tasks');

  var idMatch = /\/d\/([a-zA-Z0-9-_]+)/.exec(rawUrlOrId);
  var srcId = idMatch ? idMatch[1] : rawUrlOrId;

  var srcSs;
  try {
    srcSs = SpreadsheetApp.openById(srcId);
  } catch (err) {
    throw createHttpError_('Unable to open Google Sheet. Make sure you have access to it.', 403);
  }

  var srcSheet = tabName ? srcSs.getSheetByName(tabName) : srcSs.getSheets()[0];
  if (!srcSheet) throw createHttpError_('Sheet tab not found: ' + tabName, 404);

  var values = srcSheet.getDataRange().getValues();
  if (!values || values.length <= 1) {
    return { importedCount: 0 };
  }

  var headers = values[0].map(function (h) { return String(h || '').trim(); });
  var lowerHeaders = headers.map(function (h) { return h.toLowerCase(); });

  var ws = (state.workspaces && state.workspaces[0]) || {};
  var wsCols = Array.isArray(ws.columns) ? ws.columns : [];
  var customColByName = {};
  for (var c = 0; c < wsCols.length; c++) {
    if (wsCols[c].kind === 'custom' && wsCols[c].name) {
      customColByName[String(wsCols[c].name).toLowerCase()] = wsCols[c].id;
    }
  }

  var userByNameOrEmail = {};
  for (var u = 0; u < state.users.length; u++) {
    var usr = state.users[u];
    if (usr.email) userByNameOrEmail[usr.email.toLowerCase()] = usr.id;
    if (usr.name) userByNameOrEmail[usr.name.toLowerCase()] = usr.id;
  }

  var now = nowIso_();
  var baseOrder = state.tasks.length;
  var importedCount = 0;

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var hasAny = false;
    for (var k = 0; k < row.length; k++) {
      if (row[k] !== '' && row[k] !== null && row[k] !== undefined) {
        hasAny = true;
        break;
      }
    }
    if (!hasAny) continue;

    var targetSpace = findById_(state.spaces, targetList.spaceId);
    var defaultImpStatus = (targetSpace && Array.isArray(targetSpace.statuses) && targetSpace.statuses.length > 0)
      ? targetSpace.statuses[0].name
      : 'TO DO';

    var title = '';
    var status = defaultImpStatus;
    var priority = 'normal';
    var dueDate = null;
    var description = '';
    var assigneeIds = [];
    var customFields = {};

    for (var colIdx = 0; colIdx < headers.length; colIdx++) {
      var hLower = lowerHeaders[colIdx];
      var cellVal = row[colIdx];
      if (cellVal instanceof Date) {
        cellVal = Utilities.formatDate(cellVal, 'UTC', 'yyyy-MM-dd');
      }
      var strVal = (cellVal === null || cellVal === undefined) ? '' : String(cellVal).trim();
      if (!strVal || strVal === '-') continue;

      if (!title && (hLower === 'title' || hLower === 'task' || hLower === 'task name' || hLower === 'name' || hLower === 'form name' || hLower === 'project' || hLower === 'subject')) {
        title = strVal;
      } else if (hLower === 'status' || hLower === 'project status' || hLower === 'state') {
        status = strVal;
      } else if (hLower === 'priority') {
        var pLower = strVal.toLowerCase();
        if (['urgent', 'high', 'normal', 'low', 'none'].indexOf(pLower) !== -1) {
          priority = pLower;
        }
      } else if (hLower === 'due date' || hLower === 'duedate' || hLower === 'deadline') {
        dueDate = strVal.slice(0, 10);
      } else if (hLower === 'description' || hLower === 'notes' || hLower === 'comments') {
        description = description ? (description + '\n' + strVal) : strVal;
      } else if (hLower === 'assignee' || hLower === 'assignees' || hLower === 'owner') {
        var parts = strVal.split(',');
        for (var p = 0; p < parts.length; p++) {
          var key = parts[p].trim().toLowerCase();
          if (userByNameOrEmail[key] && assigneeIds.indexOf(userByNameOrEmail[key]) === -1) {
            assigneeIds.push(userByNameOrEmail[key]);
          }
        }
      }

      if (customColByName[hLower]) {
        customFields[customColByName[hLower]] = strVal;
      }
    }

    if (!title) {
      title = String(row[0] || '').trim() || ('Imported Task ' + r);
    }

    var task = {
      id: 'task-' + Utilities.getUuid().slice(0, 8),
      listId: targetList.id,
      spaceId: targetList.spaceId,
      folderId: targetList.folderId || null,
      title: title,
      description: description,
      status: status,
      priority: priority,
      assigneeIds: assigneeIds,
      creatorId: currentUser.id,
      dueDate: dueDate,
      startDate: null,
      tags: [],
      customFields: customFields,
      timeEstimateMinutes: null,
      order: baseOrder + importedCount,
      createdAt: now,
      updatedAt: now
    };
    appendRowObj_('Tasks', task);
    importedCount++;
  }

  return { importedCount: importedCount };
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

