import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  CheckSquare,
  Circle,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  Link2,
  MessageSquare,
  Paperclip,
  Play,
  Plus,
  Send,
  Shield,
  Square,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AccessLevel,
  BootstrapPayload,
  ColumnDef,
  DependencyType,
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
import { formatClock, formatDurationShort, getElapsedSeconds } from '../utils/time';
import { SimpleMarkdown } from '../utils/markdown';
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
  onStartTimer: (taskId: string) => Promise<void>;
  onStopTimer: (timeLogId: string) => Promise<void>;
  onLogTime: (taskId: string, durationSeconds: number, note?: string) => Promise<void>;
  onDeleteTimeLog: (timeLogId: string) => Promise<void>;
  onSaveColumns: (columns: ColumnDef[]) => Promise<void>;
  onAddAttachment: (payload: {
    taskId: string;
    name: string;
    url: string;
    mimeType?: string;
    sizeLabel?: string;
  }) => Promise<void>;
  onUploadAttachment: (payload: {
    taskId: string;
    name: string;
    mimeType: string;
    base64Data: string;
    sizeLabel?: string;
  }) => Promise<void>;
  onDeleteAttachment: (id: string) => Promise<void>;
  onAddDependency: (payload: {
    taskId: string;
    relatedTaskId: string;
    type: DependencyType;
  }) => Promise<void>;
  onDeleteDependency: (id: string) => Promise<void>;
  onOpenTask: (taskId: string) => void;
  onDuplicateTask: (task: Task) => Promise<void>;
}

type DetailTab =
  | 'subtasks'
  | 'checklists'
  | 'time'
  | 'attachments'
  | 'dependencies'
  | 'comments'
  | 'activity'
  | 'permissions';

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
  onStartTimer,
  onStopTimer,
  onLogTime,
  onDeleteTimeLog,
  onSaveColumns,
  onAddAttachment,
  onUploadAttachment,
  onDeleteAttachment,
  onAddDependency,
  onDeleteDependency,
  onOpenTask,
  onDuplicateTask,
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

  // Custom fields / Quick Link Row state
  const [showAddLinkRow, setShowAddLinkRow] = useState(false);
  const [quickLinkPreset, setQuickLinkPreset] = useState('Google Sheet Link');
  const [quickLinkName, setQuickLinkName] = useState('');
  const [quickLinkVal, setQuickLinkVal] = useState('');

  // Attachments state
  const [attName, setAttName] = useState('');
  const [attUrl, setAttUrl] = useState('');
  const [attUploading, setAttUploading] = useState(false);
  const [attError, setAttError] = useState<string | null>(null);

  // Dependencies state
  const otherTasks = data.tasks.filter((t) => t.id !== task.id);
  const [depTaskId, setDepTaskId] = useState(otherTasks[0]?.id || '');
  const [depType, setDepType] = useState<DependencyType>('waiting_on');

  const [descPreview, setDescPreview] = useState(Boolean(task.description));
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const descTimerRef = useRef<number | null>(null);
  const customFieldTimersRef = useRef<Record<string, number>>({});
  const [customDrafts, setCustomDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setTitle(task.title);
    setDescription(task.description || '');
    setDescPreview(Boolean(task.description));
    setMentionQuery(null);
    setCustomDrafts({});
    if (descTimerRef.current) {
      window.clearTimeout(descTimerRef.current);
      descTimerRef.current = null;
    }
    Object.values(customFieldTimersRef.current).forEach((t) => window.clearTimeout(t));
    customFieldTimersRef.current = {};
  }, [task.id, task.title, task.description]);

  useEffect(() => {
    return () => {
      if (descTimerRef.current) window.clearTimeout(descTimerRef.current);
      Object.values(customFieldTimersRef.current).forEach((t) => window.clearTimeout(t));
    };
  }, []);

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

  const taskTimeLogs = (data.timeLogs || [])
    .filter((tl) => tl.taskId === task.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const taskAttachments = (data.attachments || [])
    .filter((a) => a.taskId === task.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const taskDependencies = (data.dependencies || []).filter(
    (d) => d.taskId === task.id
  );

  const customColumns = (data.workspace.columns || [])
    .filter((c) => c.kind === 'custom')
    .sort((a, b) => a.order - b.order);

  const myRunningTimer = taskTimeLogs.find(
    (tl) => tl.userId === data.currentUser.id && tl.isRunning
  );

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [manualMinutes, setManualMinutes] = useState('15');
  const [manualNote, setManualNote] = useState('');

  useEffect(() => {
    const hasRunning = taskTimeLogs.some((tl) => tl.isRunning);
    if (!hasRunning) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [taskTimeLogs.length, myRunningTimer?.id]);

  const totalTrackedSeconds = taskTimeLogs.reduce(
    (acc, tl) => acc + getElapsedSeconds(tl, nowMs),
    0
  );

  const perUserTotals = taskTimeLogs.reduce<Record<string, number>>((acc, tl) => {
    acc[tl.userId] = (acc[tl.userId] || 0) + getElapsedSeconds(tl, nowMs);
    return acc;
  }, {});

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
            {editable && (
              <button
                type="button"
                className="icon-btn"
                title="Duplicate Task"
                onClick={() => onDuplicateTask(task)}
              >
                <Copy size={15} />
              </button>
            )}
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
              <label>List</label>
              <select
                className="form-input"
                disabled={!editable}
                value={task.listId}
                onChange={(e) => {
                  const targetList = data.lists.find((l) => l.id === e.target.value);
                  if (targetList) {
                    onUpdateTask(task.id, {
                      listId: targetList.id,
                      spaceId: targetList.spaceId,
                      folderId: targetList.folderId ?? null,
                    });
                  }
                }}
              >
                {data.lists
                  .filter(
                    (l) =>
                      l.id === task.listId ||
                      canEdit(data.effectivePermissions.lists[l.id])
                  )
                  .map((l) => {
                    const sp = data.spaces.find((s) => s.id === l.spaceId);
                    return (
                      <option key={l.id} value={l.id}>
                        {sp ? `${sp.name} / ` : ''}
                        {l.name}
                      </option>
                    );
                  })}
              </select>
            </div>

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
              <label>Time Estimate (min)</label>
              <input
                type="number"
                min={0}
                className="form-input"
                disabled={!editable}
                placeholder="e.g. 60"
                defaultValue={task.timeEstimateMinutes ?? ''}
                key={`est-${task.id}-${task.timeEstimateMinutes ?? ''}`}
                onBlur={(e) => {
                  const raw = e.target.value.trim();
                  const next = raw === '' ? null : Math.max(0, Math.round(Number(raw)));
                  if (next !== task.timeEstimateMinutes) {
                    onUpdateTask(task.id, { timeEstimateMinutes: next });
                  }
                }}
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

          {/* Custom Fields & Quick Link Rows */}
          <div className="drawer-section">
            <div className="section-header-row">
              <div className="section-label">
                <Link2 size={13} />
                <span>Custom Fields &amp; Links</span>
              </div>
              {editable && (
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => setShowAddLinkRow((v) => !v)}
                >
                  <Plus size={12} />
                  <span>Add Link / Row</span>
                </button>
              )}
            </div>

            {customColumns.length > 0 && (
              <div className="custom-fields-grid">
                {customColumns.map((col) => {
                  const val = task.customFields?.[col.id];
                  const strVal = val === undefined || val === null ? '' : String(val);
                  const isUrl =
                    col.customType === 'url' ||
                    strVal.startsWith('http://') ||
                    strVal.startsWith('https://');

                  return (
                    <div key={col.id} className="custom-field-row">
                      <span className="custom-field-label">{col.name}</span>
                      <div className="custom-field-input-wrap">
                        {col.customType === 'checkbox' ? (
                          <input
                            type="checkbox"
                            disabled={!editable}
                            checked={Boolean(val)}
                            onChange={(e) =>
                              onUpdateTask(task.id, {
                                customFields: {
                                  ...(task.customFields || {}),
                                  [col.id]: e.target.checked,
                                },
                              })
                            }
                          />
                        ) : col.customType === 'select' ? (
                          <select
                            className="form-input"
                            disabled={!editable}
                            value={strVal}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              if (nextVal === '__ADD_NEW__') {
                                const raw = window.prompt(
                                  `Add new option to "${col.name}":`
                                );
                                const trimmed = raw ? raw.trim() : '';
                                if (!trimmed) return;
                                const existing = (col.options || []).find(
                                  (o) => o.toLowerCase() === trimmed.toLowerCase()
                                );
                                const chosen = existing || trimmed;
                                if (!existing) {
                                  const updatedCols = (data.workspace.columns || []).map(
                                    (c) =>
                                      c.id === col.id
                                        ? {
                                            ...c,
                                            options: [...(c.options || []), trimmed],
                                          }
                                        : c
                                  );
                                  void onSaveColumns(updatedCols);
                                }
                                void onUpdateTask(task.id, {
                                  customFields: {
                                    ...(task.customFields || {}),
                                    [col.id]: chosen,
                                  },
                                });
                                return;
                              }
                              void onUpdateTask(task.id, {
                                customFields: {
                                  ...(task.customFields || {}),
                                  [col.id]: nextVal,
                                },
                              });
                            }}
                          >
                            <option value="">—</option>
                            {strVal && !(col.options || []).includes(strVal) && (
                              <option value={strVal}>{strVal}</option>
                            )}
                            {(col.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                            {editable && (
                              <option value="__ADD_NEW__">+ Add value...</option>
                            )}
                          </select>
                        ) : (
                          <input
                            type={
                              col.customType === 'number'
                                ? 'number'
                                : col.customType === 'date'
                                ? 'date'
                                : 'text'
                            }
                            className="form-input"
                            disabled={!editable}
                            placeholder={isUrl ? 'https://...' : `Enter ${col.name}...`}
                            value={
                              customDrafts[col.id] !== undefined ? customDrafts[col.id] : strVal
                            }
                            onChange={(e) => {
                              const rawVal = e.target.value;
                              setCustomDrafts((prev) => ({ ...prev, [col.id]: rawVal }));
                              if (customFieldTimersRef.current[col.id]) {
                                window.clearTimeout(customFieldTimersRef.current[col.id]);
                              }
                              customFieldTimersRef.current[col.id] = window.setTimeout(() => {
                                delete customFieldTimersRef.current[col.id];
                                const nextVal =
                                  col.customType === 'number'
                                    ? rawVal === ''
                                      ? ''
                                      : Number(rawVal)
                                    : rawVal;
                                if (nextVal !== (val ?? '')) {
                                  onUpdateTask(task.id, {
                                    customFields: {
                                      ...(task.customFields || {}),
                                      [col.id]: nextVal,
                                    },
                                  });
                                }
                              }, 400);
                            }}
                            onBlur={(e) => {
                              if (customFieldTimersRef.current[col.id]) {
                                window.clearTimeout(customFieldTimersRef.current[col.id]);
                                delete customFieldTimersRef.current[col.id];
                              }
                              const nextVal =
                                col.customType === 'number'
                                  ? e.target.value === ''
                                    ? ''
                                    : Number(e.target.value)
                                  : e.target.value;
                              if (nextVal !== (val ?? '')) {
                                onUpdateTask(task.id, {
                                  customFields: {
                                    ...(task.customFields || {}),
                                    [col.id]: nextVal,
                                  },
                                });
                              }
                            }}
                          />
                        )}
                        {isUrl && strVal && (
                          <a
                            href={strVal}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="icon-btn-sm"
                            title="Open link in new tab"
                          >
                            <ExternalLink size={14} />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {showAddLinkRow && editable && (
              <form
                className="quick-link-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const colName =
                    quickLinkPreset === 'Custom Field'
                      ? quickLinkName.trim() || 'Custom Link'
                      : quickLinkPreset;
                  const existingCols = data.workspace.columns || [];
                  let targetCol = existingCols.find(
                    (c) => c.kind === 'custom' && c.name.toLowerCase() === colName.toLowerCase()
                  );
                  if (!targetCol) {
                    const maxOrder = existingCols.reduce((m, c) => Math.max(m, c.order), -1);
                    targetCol = {
                      id: `col-${Date.now()}`,
                      name: colName,
                      kind: 'custom',
                      customType: quickLinkPreset === 'Custom Field' ? 'text' : 'url',
                      visible: true,
                      order: maxOrder + 1,
                    };
                    await onSaveColumns([...existingCols, targetCol]);
                  }
                  if (quickLinkVal.trim()) {
                    await onUpdateTask(task.id, {
                      customFields: {
                        ...(task.customFields || {}),
                        [targetCol.id]: quickLinkVal.trim(),
                      },
                    });
                  }
                  setQuickLinkVal('');
                  setQuickLinkName('');
                  setShowAddLinkRow(false);
                }}
              >
                <select
                  className="form-input"
                  value={quickLinkPreset}
                  onChange={(e) => setQuickLinkPreset(e.target.value)}
                >
                  <option value="Google Sheet Link">Google Sheet Link</option>
                  <option value="Maps Link">Maps Link</option>
                  <option value="Tracker Sheet Link">Tracker Sheet Link</option>
                  <option value="Custom Field">Custom Field</option>
                </select>
                {quickLinkPreset === 'Custom Field' && (
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Field name..."
                    value={quickLinkName}
                    onChange={(e) => setQuickLinkName(e.target.value)}
                    required
                  />
                )}
                <input
                  type="text"
                  className="form-input"
                  placeholder={
                    quickLinkPreset === 'Custom Field' ? 'Value...' : 'https://...'
                  }
                  value={quickLinkVal}
                  onChange={(e) => setQuickLinkVal(e.target.value)}
                />
                <button type="submit" className="btn-primary-sm">
                  Save
                </button>
              </form>
            )}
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
            <div className="section-header-row">
              <div className="section-label">Description</div>
              {editable && (
                <button
                  type="button"
                  className="btn-link-sm"
                  onClick={() => setDescPreview((v) => !v)}
                >
                  {descPreview ? 'Edit Markdown' : 'Preview'}
                </button>
              )}
            </div>
            {descPreview || !editable ? (
              <div
                className={`drawer-desc-preview ${editable ? 'clickable' : ''}`}
                onClick={() => {
                  if (editable) setDescPreview(false);
                }}
                title={editable ? 'Click to edit description' : undefined}
              >
                {description.trim() ? (
                  <SimpleMarkdown content={description} />
                ) : (
                  <span className="muted-text">
                    {editable ? 'Click to add a description (supports Markdown)...' : 'No description'}
                  </span>
                )}
              </div>
            ) : (
              <textarea
                className="drawer-desc-input"
                rows={4}
                autoFocus
                placeholder="Write description (supports **bold**, *italic*, `code`, - lists, [links](url))..."
                value={description}
                onChange={(e) => {
                  const nextDesc = e.target.value;
                  setDescription(nextDesc);
                  if (!editable) return;
                  if (descTimerRef.current) {
                    window.clearTimeout(descTimerRef.current);
                  }
                  descTimerRef.current = window.setTimeout(() => {
                    descTimerRef.current = null;
                    if (nextDesc !== task.description) {
                      onUpdateTask(task.id, { description: nextDesc });
                    }
                  }, 400);
                }}
                onBlur={() => {
                  if (descTimerRef.current) {
                    window.clearTimeout(descTimerRef.current);
                    descTimerRef.current = null;
                  }
                  if (editable && description !== task.description) {
                    onUpdateTask(task.id, { description });
                  }
                  if (description.trim()) {
                    setDescPreview(true);
                  }
                }}
              />
            )}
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
              className={`drawer-tab ${activeTab === 'time' ? 'active' : ''}`}
              onClick={() => setActiveTab('time')}
            >
              <Clock size={14} />
              <span>
                Time ({formatDurationShort(totalTrackedSeconds)})
              </span>
            </button>
            <button
              type="button"
              className={`drawer-tab ${activeTab === 'attachments' ? 'active' : ''}`}
              onClick={() => setActiveTab('attachments')}
            >
              <Paperclip size={14} />
              <span>Attachments ({taskAttachments.length})</span>
            </button>
            <button
              type="button"
              className={`drawer-tab ${activeTab === 'dependencies' ? 'active' : ''}`}
              onClick={() => setActiveTab('dependencies')}
            >
              <Link2 size={14} />
              <span>Dependencies ({taskDependencies.length})</span>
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

            {activeTab === 'time' && (
              <div className="time-tracker-panel">
                <div className="time-tracker-hero">
                  <div>
                    <div className="time-hero-label">Total Tracked (All Users)</div>
                    <div className="time-hero-value">
                      {formatClock(totalTrackedSeconds)}
                    </div>
                    {task.timeEstimateMinutes != null && task.timeEstimateMinutes > 0 && (
                      <div className="time-est-compare">
                        Est: {formatDurationShort(task.timeEstimateMinutes * 60)} · Tracked:{' '}
                        {formatDurationShort(totalTrackedSeconds)} (
                        {Math.round(
                          (totalTrackedSeconds / (task.timeEstimateMinutes * 60)) * 100
                        )}
                        %)
                      </div>
                    )}
                  </div>
                  {editable && (
                    myRunningTimer ? (
                      <button
                        type="button"
                        className="btn-danger-solid"
                        onClick={() => onStopTimer(myRunningTimer.id)}
                      >
                        <Square size={13} />
                        <span>
                          Stop ({formatClock(getElapsedSeconds(myRunningTimer, nowMs))})
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => onStartTimer(task.id)}
                      >
                        <Play size={13} />
                        <span>Start My Timer</span>
                      </button>
                    )
                  )}
                </div>

                {Object.keys(perUserTotals).length > 0 && (
                  <div className="time-user-breakdown">
                    {Object.entries(perUserTotals).map(([uid, secs]) => {
                      const u = data.users.find((usr) => usr.id === uid);
                      return (
                        <span key={uid} className="time-user-chip">
                          {u && <Avatar user={u} size="xs" />}
                          <span>{u?.name.split(' ')[0] || 'User'}:</span>
                          <strong>{formatDurationShort(secs)}</strong>
                        </span>
                      );
                    })}
                  </div>
                )}

                {editable && (
                  <form
                    className="inline-create-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const mins = Number(manualMinutes);
                      if (!mins || mins <= 0) return;
                      const note = manualNote.trim();
                      setManualNote('');
                      await onLogTime(task.id, Math.round(mins * 60), note);
                    }}
                  >
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      className="form-input time-min-input"
                      value={manualMinutes}
                      onChange={(e) => setManualMinutes(e.target.value)}
                      title="Minutes"
                    />
                    <span className="muted-text">min</span>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="What did you work on?"
                      value={manualNote}
                      onChange={(e) => setManualNote(e.target.value)}
                    />
                    <button type="submit" className="btn-secondary">
                      <Plus size={14} />
                      <span>Log</span>
                    </button>
                  </form>
                )}

                <div className="time-log-list">
                  {taskTimeLogs.map((tl) => {
                    const u = data.users.find((usr) => usr.id === tl.userId);
                    const canDel =
                      fullEditable || (editable && tl.userId === data.currentUser.id);
                    return (
                      <div key={tl.id} className="comment-card">
                        <div className="comment-header">
                          <div className="comment-author">
                            {u && <Avatar user={u} size="xs" />}
                            <strong>{u?.name || 'User'}</strong>
                            {tl.isRunning ? (
                              <span className="time-running-badge">Running</span>
                            ) : (
                              <span className="time-entry-dur">
                                {formatDurationShort(tl.durationSeconds)}
                              </span>
                            )}
                            <span className="muted-time">
                              {formatRelativeTime(tl.createdAt)}
                            </span>
                          </div>
                          {canDel && !tl.isRunning && (
                            <button
                              type="button"
                              className="icon-btn-xs danger"
                              onClick={() => onDeleteTimeLog(tl.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                        {tl.note && <div className="comment-body">{tl.note}</div>}
                      </div>
                    );
                  })}
                  {taskTimeLogs.length === 0 && (
                    <div className="muted-text">No time logged yet.</div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'attachments' && (
              <div>
                {attError && <div className="alert-error">{attError}</div>}

                {taskAttachments.map((att) => {
                  const uploader = data.users.find((u) => u.id === att.uploadedBy);
                  const canDel =
                    att.uploadedBy === data.currentUser.id ? editable : fullEditable;
                  return (
                    <div key={att.id} className="subtask-item">
                      <Paperclip size={14} className="muted-icon" />
                      <a
                        href={att.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="attachment-link"
                      >
                        <span>{att.name}</span>
                        <ExternalLink size={12} />
                      </a>
                      {att.sizeLabel && (
                        <span className="meta-chip">{att.sizeLabel}</span>
                      )}
                      {uploader && (
                        <span className="muted-time">{uploader.name.split(' ')[0]}</span>
                      )}
                      {canDel && (
                        <button
                          type="button"
                          className="icon-btn-xs danger"
                          onClick={() => onDeleteAttachment(att.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
                {taskAttachments.length === 0 && (
                  <div className="muted-text">No attachments yet.</div>
                )}

                {editable && (
                  <div className="attachment-actions-box">
                    <label className="btn-secondary upload-btn-label">
                      <Upload size={14} />
                      <span>{attUploading ? 'Uploading to Drive...' : 'Upload File (max 4MB)'}</span>
                      <input
                        type="file"
                        hidden
                        disabled={attUploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          // google.script.run has a ~4-5 MB payload ceiling (and base64
                          // encoding adds ~33% overhead), so direct uploads are capped at
                          // 4 MB. Upload larger files to Google Drive and attach via link.
                          if (file.size > 4 * 1024 * 1024) {
                            setAttError('File exceeds 4MB limit for Drive upload.');
                            return;
                          }
                          setAttError(null);
                          setAttUploading(true);
                          const reader = new FileReader();
                          reader.onload = async () => {
                            try {
                              const result = String(reader.result || '');
                              const base64Data = result.includes(',')
                                ? result.split(',')[1]
                                : result;
                              const sizeLabel =
                                file.size < 1024 * 1024
                                  ? `${Math.max(1, Math.round(file.size / 1024))} KB`
                                  : `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
                              await onUploadAttachment({
                                taskId: task.id,
                                name: file.name,
                                mimeType: file.type || 'application/octet-stream',
                                base64Data,
                                sizeLabel,
                              });
                            } catch (err) {
                              setAttError(
                                err instanceof Error ? err.message : 'Upload failed'
                              );
                            } finally {
                              setAttUploading(false);
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                    </label>

                    <form
                      className="inline-create-form"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!attName.trim() || !attUrl.trim()) return;
                        setAttError(null);
                        await onAddAttachment({
                          taskId: task.id,
                          name: attName.trim(),
                          url: attUrl.trim(),
                        });
                        setAttName('');
                        setAttUrl('');
                      }}
                    >
                      <input
                        type="text"
                        className="form-input"
                        placeholder="Link name (e.g. Figma Spec)"
                        value={attName}
                        onChange={(e) => setAttName(e.target.value)}
                      />
                      <input
                        type="url"
                        className="form-input"
                        placeholder="https://drive.google.com/..."
                        value={attUrl}
                        onChange={(e) => setAttUrl(e.target.value)}
                      />
                      <button type="submit" className="btn-secondary">
                        <Plus size={14} />
                        <span>Link</span>
                      </button>
                    </form>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'dependencies' && (
              <div>
                {taskDependencies.map((dep) => {
                  const relTask = data.tasks.find((t) => t.id === dep.relatedTaskId);
                  const typeLabel =
                    dep.type === 'blocking'
                      ? 'Blocking'
                      : dep.type === 'waiting_on'
                      ? 'Waiting On'
                      : 'Linked';
                  return (
                    <div key={dep.id} className="subtask-item">
                      <span className={`dep-type-pill dep-${dep.type}`}>
                        {typeLabel}
                      </span>
                      <button
                        type="button"
                        className="dep-task-link"
                        onClick={() => relTask && onOpenTask(relTask.id)}
                      >
                        {relTask ? relTask.title : dep.relatedTaskId}
                      </button>
                      {relTask && (
                        <span className="list-origin-chip">{relTask.status}</span>
                      )}
                      {editable && (
                        <button
                          type="button"
                          className="icon-btn-xs danger"
                          onClick={() => onDeleteDependency(dep.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
                {taskDependencies.length === 0 && (
                  <div className="muted-text">No dependencies linked.</div>
                )}

                {editable && otherTasks.length > 0 && (
                  <form
                    className="inline-create-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!depTaskId) return;
                      await onAddDependency({
                        taskId: task.id,
                        relatedTaskId: depTaskId,
                        type: depType,
                      });
                    }}
                  >
                    <select
                      className="form-input"
                      value={depType}
                      onChange={(e) => setDepType(e.target.value as DependencyType)}
                    >
                      <option value="waiting_on">Waiting On</option>
                      <option value="blocking">Blocking</option>
                      <option value="linked">Linked</option>
                    </select>
                    <select
                      className="form-input"
                      value={depTaskId}
                      onChange={(e) => setDepTaskId(e.target.value)}
                    >
                      {otherTasks.map((ot) => (
                        <option key={ot.id} value={ot.id}>
                          {ot.title}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className="btn-secondary">
                      <Plus size={14} />
                      <span>Link</span>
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
                  <div className="comment-compose-wrap">
                    {mentionQuery !== null && (
                      <div className="mention-autocomplete">
                        {data.users
                          .filter((u) =>
                            u.name.toLowerCase().includes(mentionQuery.toLowerCase())
                          )
                          .slice(0, 6)
                          .map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              className="mention-option"
                              onClick={() => {
                                const replaced = newComment.replace(
                                  /@[^\s@]*$/,
                                  `@${u.name} `
                                );
                                setNewComment(replaced);
                                setMentionQuery(null);
                              }}
                            >
                              <Avatar user={u} size="xs" />
                              <span>{u.name}</span>
                            </button>
                          ))}
                      </div>
                    )}
                    <form
                      className="inline-create-form"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!newComment.trim()) return;
                        const text = newComment.trim();
                        setNewComment('');
                        setMentionQuery(null);
                        await onCreateComment(task.id, text);
                      }}
                    >
                      <input
                        type="text"
                        className="form-input"
                        placeholder="Write a comment... (type @ to mention)"
                        value={newComment}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewComment(val);
                          const m = /@([^\s@]*)$/.exec(val);
                          setMentionQuery(m ? m[1] : null);
                        }}
                      />
                      <button type="submit" className="btn-primary">
                        <Send size={13} />
                        <span>Post</span>
                      </button>
                    </form>
                  </div>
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
                    <optgroup label="Users">
                      {data.users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({roleLabel(u.workspaceRole)})
                        </option>
                      ))}
                    </optgroup>
                    {(data.teams || []).length > 0 && (
                      <optgroup label="User Groups / Teams">
                        {(data.teams || []).map((t) => (
                          <option key={t.id} value={`team:${t.id}`}>
                            Team: {t.name} ({t.memberIds.length} members)
                          </option>
                        ))}
                      </optgroup>
                    )}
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
                  const tm = p.teamId
                    ? (data.teams || []).find((t) => t.id === p.teamId)
                    : undefined;
                  const u = !p.teamId
                    ? data.users.find((x) => x.id === p.userId)
                    : undefined;
                  if (!u && !tm) return null;
                  return (
                    <div key={p.id} className="perm-row">
                      <div className="perm-user">
                        {tm ? (
                          <span
                            className="team-badge-dot"
                            style={{ backgroundColor: tm.color || '#7B68EE' }}
                          />
                        ) : (
                          <Avatar user={u!} size="sm" />
                        )}
                        <span>{tm ? `Team: ${tm.name}` : u!.name}</span>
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
