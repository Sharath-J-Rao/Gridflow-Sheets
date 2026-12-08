import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  CheckSquare,
  Circle,
  GitBranch,
  MessageSquare,
  Plus,
  Send,
  Shield,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  AccessLevel,
  BootstrapPayload,
  Task,
  TaskPriority,
} from '../types';
import {
  formatRelativeTime,
  PRIORITY_CONFIG,
  PRIORITY_ORDER,
} from '../utils/constants';
import { getAvailableStatuses } from '../utils/grouping';
import {
  accessLevelBadgeClass,
  accessLevelLabel,
  canComment,
  canEdit,
  canFullEdit,
  roleLabel,
} from '../utils/permissions';
import { Avatar } from './Avatar';

interface TaskDetailModalProps {
  data: BootstrapPayload;
  task: Task;
  onClose: () => void;
  onUpdateTask: (taskId: string, patch: Partial<Task>) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onCreateSubtask: (taskId: string, title: string) => Promise<void>;
  onToggleSubtask: (subtaskId: string, completed: boolean) => Promise<void>;
  onDeleteSubtask: (subtaskId: string) => Promise<void>;
  onCreateChecklist: (taskId: string, title: string) => Promise<void>;
  onToggleChecklist: (checklistId: string, completed: boolean) => Promise<void>;
  onDeleteChecklist: (checklistId: string) => Promise<void>;
  onCreateComment: (taskId: string, content: string) => Promise<void>;
  onDeleteComment: (commentId: string) => Promise<void>;
  onUpsertPermission: (userId: string, accessLevel: AccessLevel) => Promise<void>;
  onDeletePermission: (permissionId: string) => Promise<void>;
}

type DetailTab = 'subtasks' | 'checklists' | 'comments' | 'activity' | 'permissions';

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  data,
  task,
  onClose,
  onUpdateTask,
  onDeleteTask,
  onCreateSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onCreateChecklist,
  onToggleChecklist,
  onDeleteChecklist,
  onCreateComment,
  onDeleteComment,
  onUpsertPermission,
  onDeletePermission,
}) => {
  const access = data.effectivePermissions.tasks[task.id];
  const editable = canEdit(access);
  const fullEditable = canFullEdit(access);
  const commentable = canComment(access);

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description || '');
  const [newTag, setNewTag] = useState('');
  const [newSubtask, setNewSubtask] = useState('');
  const [newChecklist, setNewChecklist] = useState('');
  const [newComment, setNewComment] = useState('');
  const [activeTab, setActiveTab] = useState<DetailTab>('subtasks');
  const [shareUserId, setShareUserId] = useState(
    data.users.find((u) => u.id !== data.currentUser.id)?.id || ''
  );
  const [shareLevel, setShareLevel] = useState<AccessLevel>('edit');

  useEffect(() => {
    setTitle(task.title);
    setDescription(task.description || '');
  }, [task.id, task.title, task.description]);

  const space = data.spaces.find((s) => s.id === task.spaceId);
  const folder = task.folderId
    ? data.folders.find((f) => f.id === task.folderId)
    : null;
  const list = data.lists.find((l) => l.id === task.listId);
  const statuses = getAvailableStatuses(data, task.spaceId);

  const subtasks = data.subtasks
    .filter((s) => s.taskId === task.id)
    .sort((a, b) => a.order - b.order);
  const checklists = data.checklists
    .filter((c) => c.taskId === task.id)
    .sort((a, b) => a.order - b.order);
  const completedChecks = checklists.filter((c) => c.completed).length;
  const checklistPct =
    checklists.length > 0 ? Math.round((completedChecks / checklists.length) * 100) : 0;

  const comments = data.comments
    .filter((c) => c.taskId === task.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const activities = data.activities
    .filter((a) => a.taskId === task.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const taskPerms = data.permissions.filter(
    (p) => p.entityType === 'task' && p.entityId === task.id
  );

  const toggleAssignee = (uid: string) => {
    if (!editable) return;
    const exists = task.assigneeIds.includes(uid);
    const next = exists
      ? task.assigneeIds.filter((id) => id !== uid)
      : [...task.assigneeIds, uid];
    onUpdateTask(task.id, { assigneeIds: next });
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editable || !newTag.trim()) return;
    const tag = newTag.trim().toLowerCase();
    if (!task.tags.includes(tag)) {
      onUpdateTask(task.id, { tags: [...task.tags, tag] });
    }
    setNewTag('');
  };

  const handleRemoveTag = (tag: string) => {
    if (!editable) return;
    onUpdateTask(task.id, { tags: task.tags.filter((t) => t !== tag) });
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="task-drawer" onClick={(e) => e.stopPropagation()}>
        {/* Top Bar */}
        <div className="drawer-topbar">
          <div className="drawer-breadcrumb">
            <span>{space?.name || 'Space'}</span>
            {folder && (
              <>
                <span className="breadcrumb-sep">/</span>
                <span>{folder.name}</span>
              </>
            )}
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">{list?.name || 'List'}</span>
          </div>

          <div className="drawer-topbar-actions">
            <span className={`access-badge ${accessLevelBadgeClass(access)}`}>
              {accessLevelLabel(access)}
            </span>
            {fullEditable && (
              <button
                type="button"
                className="icon-btn danger"
                title="Delete Task"
                onClick={async () => {
                  await onDeleteTask(task.id);
                  onClose();
                }}
              >
                <Trash2 size={16} />
              </button>
            )}
            <button type="button" className="icon-btn" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="drawer-content">
          {/* Title */}
          <input
            type="text"
            className="drawer-title-input"
            value={title}
            disabled={!editable}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (editable && title.trim() && title.trim() !== task.title) {
                onUpdateTask(task.id, { title: title.trim() });
              }
            }}
          />

          {/* Metadata Grid */}
          <div className="drawer-meta-grid">
            <div className="meta-field">
              <label>Status</label>
              <select
                className="form-input"
                disabled={!editable}
                value={task.status}
                onChange={(e) => onUpdateTask(task.id, { status: e.target.value })}
              >
                {statuses.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="meta-field">
              <label>Priority</label>
              <select
                className="form-input"
                disabled={!editable}
                value={task.priority}
                onChange={(e) =>
                  onUpdateTask(task.id, { priority: e.target.value as TaskPriority })
                }
              >
                {PRIORITY_ORDER.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_CONFIG[p].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="meta-field">
              <label>Due Date</label>
              <input
                type="date"
                className="form-input"
                disabled={!editable}
                value={task.dueDate ? task.dueDate.slice(0, 10) : ''}
                onChange={(e) =>
                  onUpdateTask(task.id, { dueDate: e.target.value || null })
                }
              />
            </div>

            <div className="meta-field">
              <label>Assignees</label>
              <div className="assignee-chips">
                {data.users.map((u) => {
                  const selected = task.assigneeIds.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={!editable}
                      className={`assignee-chip ${selected ? 'selected' : ''}`}
                      onClick={() => toggleAssignee(u.id)}
                      title={`${u.name} (${roleLabel(u.workspaceRole)})`}
                    >
                      <Avatar user={u} size="xs" />
                      <span>{u.name.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Tags */}
          <div className="drawer-section">
            <div className="section-label">
              <Tag size={13} />
              <span>Tags</span>
            </div>
            <div className="tags-editor">
              {task.tags.map((tag) => (
                <span key={tag} className="tag-pill tag-removable">
                  {tag}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      aria-label={`Remove ${tag}`}
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
              {editable && (
                <form className="tag-add-form" onSubmit={handleAddTag}>
                  <input
                    type="text"
                    placeholder="+ Add tag"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                  />
                </form>
              )}
            </div>
          </div>

          {/* Description */}
          <div className="drawer-section">
            <div className="section-label">Description</div>
            <textarea
              className="drawer-desc-input"
              rows={4}
              disabled={!editable}
              placeholder={
                editable
                  ? 'Add a detailed description...'
                  : 'Read-only description'
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => {
                if (editable && description !== task.description) {
                  onUpdateTask(task.id, { description });
                }
              }}
            />
          </div>

          {/* Tabs */}
          <div className="drawer-tabs">
            <button
              type="button"
              className={`drawer-tab ${activeTab === 'subtasks' ? 'active' : ''}`}
              onClick={() => setActiveTab('subtasks')}
            >
              <GitBranch size={14} />
              <span>Subtasks ({subtasks.length})</span>
            </button>
            <button
              type="button"
              className={`drawer-tab ${activeTab === 'checklists' ? 'active' : ''}`}
              onClick={() => setActiveTab('checklists')}
            >
              <CheckSquare size={14} />
              <span>Checklists ({completedChecks}/{checklists.length})</span>
            </button>
            <button
              type="button"
              className={`drawer-tab ${activeTab === 'comments' ? 'active' : ''}`}
              onClick={() => setActiveTab('comments')}
            >
              <MessageSquare size={14} />
              <span>Comments ({comments.length})</span>
            </button>
            <button
              type="button"
              className={`drawer-tab ${activeTab === 'activity' ? 'active' : ''}`}
              onClick={() => setActiveTab('activity')}
            >
              <Activity size={14} />
              <span>Activity ({activities.length})</span>
            </button>
            {fullEditable && (
              <button
                type="button"
                className={`drawer-tab ${activeTab === 'permissions' ? 'active' : ''}`}
                onClick={() => setActiveTab('permissions')}
              >
                <Shield size={14} />
                <span>Share ({taskPerms.length})</span>
              </button>
            )}
          </div>

          {/* Tab Panels */}
          <div className="drawer-tabpanel">
            {activeTab === 'subtasks' && (
              <div>
                {subtasks.map((sub) => (
                  <div key={sub.id} className="subtask-item">
                    <button
                      type="button"
                      className="subtask-check-btn"
                      disabled={!editable}
                      onClick={() => onToggleSubtask(sub.id, !sub.completed)}
                    >
                      {sub.completed ? (
                        <CheckCircle2 size={16} className="check-done" />
                      ) : (
                        <Circle size={16} className="muted-icon" />
                      )}
                    </button>
                    <span className={sub.completed ? 'subtask-title done' : 'subtask-title'}>
                      {sub.title}
                    </span>
                    {editable && (
                      <button
                        type="button"
                        className="icon-btn-xs danger"
                        onClick={() => onDeleteSubtask(sub.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
                {subtasks.length === 0 && (
                  <div className="muted-text">No subtasks yet.</div>
                )}
                {editable && (
                  <form
                    className="inline-create-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newSubtask.trim()) return;
                      const t = newSubtask.trim();
                      setNewSubtask('');
                      await onCreateSubtask(task.id, t);
                    }}
                  >
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Add a subtask..."
                      value={newSubtask}
                      onChange={(e) => setNewSubtask(e.target.value)}
                    />
                    <button type="submit" className="btn-secondary">
                      <Plus size={14} />
                      <span>Add</span>
                    </button>
                  </form>
                )}
              </div>
            )}

            {activeTab === 'checklists' && (
              <div>
                {checklists.length > 0 && (
                  <div className="checklist-progress">
                    <div className="progress-bar-track">
                      <div
                        className="progress-bar-fill"
                        style={{ width: `${checklistPct}%` }}
                      />
                    </div>
                    <span className="progress-label">{checklistPct}%</span>
                  </div>
                )}
                {checklists.map((item) => (
                  <div key={item.id} className="subtask-item">
                    <button
                      type="button"
                      className="subtask-check-btn"
                      disabled={!editable}
                      onClick={() => onToggleChecklist(item.id, !item.completed)}
                    >
                      {item.completed ? (
                        <CheckCircle2 size={16} className="check-done" />
                      ) : (
                        <Circle size={16} className="muted-icon" />
                      )}
                    </button>
                    <span className={item.completed ? 'subtask-title done' : 'subtask-title'}>
                      {item.title}
                    </span>
                    {editable && (
                      <button
                        type="button"
                        className="icon-btn-xs danger"
                        onClick={() => onDeleteChecklist(item.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
                {checklists.length === 0 && (
                  <div className="muted-text">No checklist items yet.</div>
                )}
                {editable && (
                  <form
                    className="inline-create-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newChecklist.trim()) return;
                      const t = newChecklist.trim();
                      setNewChecklist('');
                      await onCreateChecklist(task.id, t);
                    }}
                  >
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Add checklist item..."
                      value={newChecklist}
                      onChange={(e) => setNewChecklist(e.target.value)}
                    />
                    <button type="submit" className="btn-secondary">
                      <Plus size={14} />
                      <span>Add</span>
                    </button>
                  </form>
                )}
              </div>
            )}

            {activeTab === 'comments' && (
              <div>
                <div className="comments-list">
                  {comments.map((c) => {
                    const author = data.users.find((u) => u.id === c.userId);
                    const canDel =
                      c.userId === data.currentUser.id || fullEditable;
                    return (
                      <div key={c.id} className="comment-card">
                        <div className="comment-header">
                          <div className="comment-author">
                            {author && <Avatar user={author} size="xs" />}
                            <strong>{author?.name || 'User'}</strong>
                            <span className="muted-time">
                              {formatRelativeTime(c.createdAt)}
                            </span>
                          </div>
                          {canDel && (
                            <button
                              type="button"
                              className="icon-btn-xs danger"
                              onClick={() => onDeleteComment(c.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                        <div className="comment-body">{c.content}</div>
                      </div>
                    );
                  })}
                  {comments.length === 0 && (
                    <div className="muted-text">No comments yet.</div>
                  )}
                </div>

                {commentable ? (
                  <form
                    className="inline-create-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newComment.trim()) return;
                      const text = newComment.trim();
                      setNewComment('');
                      await onCreateComment(task.id, text);
                    }}
                  >
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Write a comment..."
                      value={newComment}
                      onChange={(e) => setNewComment(e.target.value)}
                    />
                    <button type="submit" className="btn-primary">
                      <Send size={13} />
                      <span>Post</span>
                    </button>
                  </form>
                ) : (
                  <div className="info-banner">
                    You have View Only access on this task and cannot post comments.
                  </div>
                )}
              </div>
            )}

            {activeTab === 'activity' && (
              <div className="activity-list">
                {activities.map((a) => {
                  const actor = data.users.find((u) => u.id === a.userId);
                  return (
                    <div key={a.id} className="activity-row">
                      <span className="activity-dot" />
                      <div className="activity-text">
                        <strong>{actor?.name || 'System'}</strong> {a.details}
                      </div>
                      <span className="muted-time">
                        {formatRelativeTime(a.createdAt)}
                      </span>
                    </div>
                  );
                })}
                {activities.length === 0 && (
                  <div className="muted-text">No activity recorded yet.</div>
                )}
              </div>
            )}

            {activeTab === 'permissions' && fullEditable && (
              <div>
                <form
                  className="share-add-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!shareUserId) return;
                    await onUpsertPermission(shareUserId, shareLevel);
                  }}
                >
                  <select
                    className="form-input"
                    value={shareUserId}
                    onChange={(e) => setShareUserId(e.target.value)}
                  >
                    {data.users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({roleLabel(u.workspaceRole)})
                      </option>
                    ))}
                  </select>
                  <select
                    className="form-input"
                    value={shareLevel}
                    onChange={(e) => setShareLevel(e.target.value as AccessLevel)}
                  >
                    <option value="full_edit">Full Edit</option>
                    <option value="edit">Edit</option>
                    <option value="comment">Comment</option>
                    <option value="view_only">View Only</option>
                  </select>
                  <button type="submit" className="btn-primary">
                    Grant
                  </button>
                </form>

                {taskPerms.map((p) => {
                  const u = data.users.find((x) => x.id === p.userId);
                  if (!u) return null;
                  return (
                    <div key={p.id} className="perm-row">
                      <div className="perm-user">
                        <Avatar user={u} size="sm" />
                        <span>{u.name}</span>
                      </div>
                      <div className="perm-controls">
                        <span className={`access-badge ${accessLevelBadgeClass(p.accessLevel)}`}>
                          {accessLevelLabel(p.accessLevel)}
                        </span>
                        <button
                          type="button"
                          className="icon-btn-xs danger"
                          onClick={() => onDeletePermission(p.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
