import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  GitBranch,
  GripVertical,
  MessageSquare,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  BootstrapPayload,
  ColumnDef,
  GroupBy,
  Task,
  TaskPriority,
} from '../types';
import {
  formatShortDate,
  isOverdue,
  PRIORITY_CONFIG,
  PRIORITY_ORDER,
} from '../utils/constants';
import { getAvailableStatuses, groupTasks } from '../utils/grouping';
import { canEdit, canFullEdit } from '../utils/permissions';
import { formatDurationShort, getElapsedSeconds } from '../utils/time';
import { AvatarStack } from './Avatar';
import { PriorityFlag } from './PriorityFlag';

interface ListViewProps {
  data: BootstrapPayload;
  tasks: Task[];
  groupBy: GroupBy;
  activeSpaceId?: string;
  defaultListId: string | null;
  onSelectTask: (taskId: string) => void;
  onUpdateTask: (taskId: string, patch: Partial<Task>) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onQuickCreateTask: (payload: {
    listId: string;
    title: string;
    status?: string;
    priority?: TaskPriority;
    assigneeIds?: string[];
  }) => Promise<void>;
  onToggleSubtask: (subtaskId: string, completed: boolean) => Promise<void>;
  onOpenShareTask: (task: Task) => void;
  selectedTaskIds: string[];
  onToggleSelectTask: (taskId: string) => void;
  onToggleSelectGroup: (taskIds: string[], selected: boolean) => void;
  onSaveColumns?: (columns: ColumnDef[]) => Promise<void>;
}

export const ListView: React.FC<ListViewProps> = ({
  data,
  tasks,
  groupBy,
  activeSpaceId,
  defaultListId,
  onSelectTask,
  onUpdateTask,
  onDeleteTask,
  onQuickCreateTask,
  onToggleSubtask,
  onOpenShareTask,
  selectedTaskIds,
  onToggleSelectTask,
  onToggleSelectGroup,
  onSaveColumns,
}) => {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [expandedTasks, setExpandedTasks] = useState<Record<string, boolean>>({});
  const [addingGroupKey, setAddingGroupKey] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [assigneePopoverTaskId, setAssigneePopoverTaskId] = useState<string | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);

  useEffect(() => {
    if (!assigneePopoverTaskId) return;
    const close = () => setAssigneePopoverTaskId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [assigneePopoverTaskId]);

  const groups = groupTasks(tasks, groupBy, data, activeSpaceId);
  const allStatuses = getAvailableStatuses(data, activeSpaceId);
  const visibleColumns: ColumnDef[] = (
    data.workspace.columns && data.workspace.columns.length > 0
      ? data.workspace.columns
      : [
          { id: 'col-assignee', name: 'Assignee', kind: 'builtin', builtInKey: 'assignee', visible: true, order: 0 },
          { id: 'col-dueDate', name: 'Due Date', kind: 'builtin', builtInKey: 'dueDate', visible: true, order: 1 },
          { id: 'col-priority', name: 'Priority', kind: 'builtin', builtInKey: 'priority', visible: true, order: 2 },
          { id: 'col-status', name: 'Status', kind: 'builtin', builtInKey: 'status', visible: true, order: 3 },
          { id: 'col-timeTracked', name: 'Time', kind: 'builtin', builtInKey: 'timeTracked', visible: true, order: 4 },
        ] as ColumnDef[]
  )
    .filter((c) => c.visible)
    .sort((a, b) => a.order - b.order);

  const isGroupCollapsed = (key: string): boolean => {
    if (collapsedGroups[key] !== undefined) {
      return collapsedGroups[key];
    }
    if (groupBy === 'status') {
      const upper = key.toUpperCase();
      return upper === 'COMPLETE' || upper === 'DONE';
    }
    return false;
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !isGroupCollapsed(key) }));
  };

  const toggleTaskExpand = (taskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedTasks((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const canCreateInDefaultList =
    Boolean(defaultListId) &&
    canEdit(defaultListId ? data.effectivePermissions.lists[defaultListId] : null);

  const handleQuickAdd = async (
    e: React.FormEvent,
    group: ReturnType<typeof groupTasks>[number]
  ) => {
    e.preventDefault();
    if (!quickTitle.trim() || !defaultListId) return;
    const title = quickTitle.trim();
    setQuickTitle('');
    setAddingGroupKey(null);
    await onQuickCreateTask({
      listId: defaultListId,
      title,
      status: group.statusName,
      priority: group.priorityValue,
      assigneeIds: group.assigneeId ? [group.assigneeId] : undefined,
    });
  };

  const isTaskBlocked = (taskId: string) => {
    const deps = (data.dependencies || []).filter(
      (d) => d.taskId === taskId && d.type === 'waiting_on'
    );
    return deps.some((d) => {
      const rel = data.tasks.find((t) => t.id === d.relatedTaskId);
      return rel && rel.status.toUpperCase() !== 'COMPLETE' && rel.status.toUpperCase() !== 'DONE';
    });
  };

  return (
    <div className="list-view">
      {groups.map((group) => {
        const isCollapsed = isGroupCollapsed(group.key);
        const groupTaskIds = group.tasks.map((t) => t.id);
        const allGroupSelected =
          groupTaskIds.length > 0 &&
          groupTaskIds.every((id) => selectedTaskIds.includes(id));

        return (
          <section key={group.key} className="list-group">
            <div className="list-group-header" onClick={() => toggleGroup(group.key)}>
              <button className="tree-chevron" type="button">
                {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              </button>
              <span
                className="status-pill"
                style={{ backgroundColor: group.color }}
              >
                {group.label}
              </span>
              <span className="group-count">{group.tasks.length}</span>
              {canCreateInDefaultList && (
                <button
                  type="button"
                  className="group-add-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCollapsedGroups((p) => ({ ...p, [group.key]: false }));
                    setAddingGroupKey(group.key);
                    setQuickTitle('');
                  }}
                >
                  <Plus size={13} />
                  <span>Add Task</span>
                </button>
              )}
            </div>

            {!isCollapsed && (
              <div className="list-table">
                <div className="list-table-head">
                  <div className="col-name">
                    <input
                      type="checkbox"
                      className="row-checkbox"
                      aria-label={`Select all in ${group.label}`}
                      checked={allGroupSelected}
                      onChange={(e) =>
                        onToggleSelectGroup(groupTaskIds, e.target.checked)
                      }
                    />
                    <span>NAME</span>
                  </div>
                  {visibleColumns.map((col) => (
                    <div key={col.id} className="col-dyn">
                      {col.name.toUpperCase()}
                    </div>
                  ))}
                  <div className="col-actions"></div>
                </div>

                {group.tasks.map((task) => {
                  const taskAccess = data.effectivePermissions.tasks[task.id];
                  const editable = canEdit(taskAccess);
                  const fullEditable = canFullEdit(taskAccess);

                  const taskSubtasks = data.subtasks.filter((s) => s.taskId === task.id);
                  const completedSubs = taskSubtasks.filter((s) => s.completed).length;
                  const commentCount = data.comments.filter((c) => c.taskId === task.id).length;
                  const assignees = data.users.filter((u) => task.assigneeIds.includes(u.id));
                  const overdue = isOverdue(task.dueDate, task.status);
                  const isExpanded = Boolean(expandedTasks[task.id]);

                  const statusDef = allStatuses.find(
                    (s) => s.name.toUpperCase() === task.status.toUpperCase()
                  );
                  const listObj = data.lists.find((l) => l.id === task.listId);
                  const isSelected = selectedTaskIds.includes(task.id);
                  const blocked = isTaskBlocked(task.id);
                  const isDragTarget = dragOverTaskId === task.id && draggedTaskId !== task.id;

                  return (
                    <React.Fragment key={task.id}>
                      <div
                        className={`list-row ${isSelected ? 'row-selected' : ''} ${
                          isDragTarget ? 'row-drag-over' : ''
                        }`}
                        draggable={editable && editingTaskId !== task.id}
                        onDragStart={(e) => {
                          if (!editable) return;
                          setDraggedTaskId(task.id);
                          e.dataTransfer.setData('text/plain', task.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => {
                          if (!draggedTaskId || draggedTaskId === task.id) return;
                          e.preventDefault();
                          setDragOverTaskId(task.id);
                        }}
                        onDragLeave={() => {
                          if (dragOverTaskId === task.id) setDragOverTaskId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedTaskId(null);
                          setDragOverTaskId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const srcId = e.dataTransfer.getData('text/plain') || draggedTaskId;
                          setDraggedTaskId(null);
                          setDragOverTaskId(null);
                          if (!srcId || srcId === task.id) return;
                          const srcTask = tasks.find((t) => t.id === srcId);
                          if (!srcTask || !canEdit(data.effectivePermissions.tasks[srcTask.id])) {
                            return;
                          }
                          const groupList = group.tasks.filter((t) => t.id !== srcId);
                          const targetIdx = groupList.findIndex((t) => t.id === task.id);
                          if (targetIdx === -1) return;
                          const prevOrder =
                            targetIdx > 0
                              ? groupList[targetIdx - 1].order
                              : groupList[targetIdx].order - 2;
                          const nextOrder = groupList[targetIdx].order;
                          const patch: Partial<Task> = {
                            order: (prevOrder + nextOrder) / 2,
                          };
                          if (groupBy === 'status' && group.statusName && srcTask.status !== group.statusName) {
                            patch.status = group.statusName;
                          } else if (
                            groupBy === 'priority' &&
                            group.priorityValue &&
                            srcTask.priority !== group.priorityValue
                          ) {
                            patch.priority = group.priorityValue;
                          }
                          onUpdateTask(srcTask.id, patch);
                        }}
                        onClick={() => onSelectTask(task.id)}
                      >
                        <div className="col-name">
                          {editable && (
                            <span
                              className="row-drag-handle"
                              title="Drag to reorder"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <GripVertical size={12} />
                            </span>
                          )}
                          <input
                            type="checkbox"
                            className="row-checkbox"
                            aria-label={`Select ${task.title}`}
                            checked={isSelected}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => onToggleSelectTask(task.id)}
                          />
                          {taskSubtasks.length > 0 ? (
                            <button
                              type="button"
                              className="tree-chevron"
                              onClick={(e) => toggleTaskExpand(task.id, e)}
                              title="Show subtasks"
                            >
                              {isExpanded ? (
                                <ChevronDown size={13} />
                              ) : (
                                <ChevronRight size={13} />
                              )}
                            </button>
                          ) : (
                            <span className="chevron-spacer" />
                          )}

                          <span
                            className="status-dot"
                            style={{ backgroundColor: statusDef?.color || '#87909E' }}
                          />

                          {editingTaskId === task.id ? (
                            <input
                              type="text"
                              className="inline-title-input"
                              autoFocus
                              value={editingTitle}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  const next = editingTitle.trim();
                                  setEditingTaskId(null);
                                  if (next && next !== task.title) {
                                    onUpdateTask(task.id, { title: next });
                                  }
                                } else if (e.key === 'Escape') {
                                  setEditingTaskId(null);
                                }
                              }}
                              onBlur={() => {
                                const next = editingTitle.trim();
                                setEditingTaskId(null);
                                if (next && next !== task.title) {
                                  onUpdateTask(task.id, { title: next });
                                }
                              }}
                            />
                          ) : (
                            <span
                              className="task-title-text"
                              title={editable ? 'Click to open, double-click to rename' : task.title}
                              onDoubleClick={(e) => {
                                if (!editable) return;
                                e.stopPropagation();
                                setEditingTaskId(task.id);
                                setEditingTitle(task.title);
                              }}
                            >
                              {task.title}
                            </span>
                          )}

                          {(() => {
                            const wsCols = data.workspace.columns || [];
                            const findCf = (name: string) => {
                              const col = wsCols.find(
                                (c) => c.kind === 'custom' && c.name.trim().toLowerCase() === name
                              );
                              return col ? String(task.customFields?.[col.id] || '').trim() : '';
                            };
                            const sheetUrl = findCf('sheet link');
                            const mapUrl = findCf('map link');
                            const trackerUrl = findCf('tracker sheet link');
                            return (
                              <>
                                {sheetUrl && sheetUrl.startsWith('http') && (
                                  <a
                                    href={sheetUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="sheet-link-chip"
                                    onClick={(e) => e.stopPropagation()}
                                    title={sheetUrl}
                                  >
                                    Sheet ↗
                                  </a>
                                )}
                                {mapUrl && mapUrl.startsWith('http') && (
                                  <a
                                    href={mapUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="sheet-link-chip"
                                    onClick={(e) => e.stopPropagation()}
                                    title={mapUrl}
                                  >
                                    Map ↗
                                  </a>
                                )}
                                {trackerUrl && trackerUrl.startsWith('http') && (
                                  <a
                                    href={trackerUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="sheet-link-chip"
                                    onClick={(e) => e.stopPropagation()}
                                    title={trackerUrl}
                                  >
                                    Tracker ↗
                                  </a>
                                )}
                              </>
                            );
                          })()}

                          {blocked && (
                            <span className="blocked-badge" title="Waiting on incomplete dependency">
                              <AlertOctagon size={10} />
                              Blocked
                            </span>
                          )}

                          {listObj && (
                            <span className="list-origin-chip">{listObj.name}</span>
                          )}

                          {taskSubtasks.length > 0 && (
                            <span className="meta-chip" title="Subtasks">
                              <GitBranch size={11} />
                              {completedSubs}/{taskSubtasks.length}
                            </span>
                          )}

                          {commentCount > 0 && (
                            <span className="meta-chip" title="Comments">
                              <MessageSquare size={11} />
                              {commentCount}
                            </span>
                          )}

                          {task.tags.map((tag) => (
                            <span key={tag} className="tag-pill">
                              {tag}
                            </span>
                          ))}
                        </div>

                        {visibleColumns.map((col) => {
                          if (col.kind === 'builtin') {
                            switch (col.builtInKey) {
                              case 'assignee':
                                return (
                                  <div
                                    key={col.id}
                                    className="col-dyn col-assignee-cell"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (editable) {
                                        setAssigneePopoverTaskId((curr) =>
                                          curr === task.id ? null : task.id
                                        );
                                      }
                                    }}
                                  >
                                    <div
                                      className={editable ? 'assignee-trigger' : undefined}
                                      title={editable ? 'Click to assign/unassign' : undefined}
                                    >
                                      <AvatarStack users={assignees} />
                                    </div>
                                    {assigneePopoverTaskId === task.id && editable && (
                                      <div
                                        className="inline-assignee-popover"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <div className="inline-popover-head">
                                          <span>Assignees</span>
                                          <button
                                            type="button"
                                            className="icon-btn-xs"
                                            onClick={() => setAssigneePopoverTaskId(null)}
                                          >
                                            ×
                                          </button>
                                        </div>
                                        {data.users.map((u) => {
                                          const checked = task.assigneeIds.includes(u.id);
                                          return (
                                            <label key={u.id} className="inline-popover-item">
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => {
                                                  const next = checked
                                                    ? task.assigneeIds.filter((id) => id !== u.id)
                                                    : [...task.assigneeIds, u.id];
                                                  onUpdateTask(task.id, { assigneeIds: next });
                                                }}
                                              />
                                              <span>{u.name}</span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              case 'dueDate':
                                return (
                                  <div
                                    key={col.id}
                                    className="col-dyn"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {editable ? (
                                      <input
                                        type="date"
                                        className={`inline-date-input ${overdue ? 'overdue' : ''}`}
                                        value={task.dueDate || ''}
                                        onChange={(e) =>
                                          onUpdateTask(task.id, {
                                            dueDate: e.target.value || null,
                                          })
                                        }
                                      />
                                    ) : task.dueDate ? (
                                      <span className={`due-text ${overdue ? 'overdue' : ''}`}>
                                        <Calendar size={12} />
                                        {formatShortDate(task.dueDate)}
                                      </span>
                                    ) : (
                                      <span className="muted-dash">—</span>
                                    )}
                                  </div>
                                );
                              case 'priority':
                                return (
                                  <div
                                    key={col.id}
                                    className="col-dyn"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {editable ? (
                                      <select
                                        className="inline-select"
                                        aria-label="Task priority"
                                        value={task.priority}
                                        style={{
                                          color:
                                            PRIORITY_CONFIG[task.priority]?.color || '#64748B',
                                        }}
                                        onChange={(e) =>
                                          onUpdateTask(task.id, {
                                            priority: e.target.value as TaskPriority,
                                          })
                                        }
                                      >
                                        {PRIORITY_ORDER.map((p) => (
                                          <option key={p} value={p}>
                                            {PRIORITY_CONFIG[p].label}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <PriorityFlag priority={task.priority} showLabel />
                                    )}
                                  </div>
                                );
                              case 'status':
                                return (
                                  <div
                                    key={col.id}
                                    className="col-dyn"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {editable ? (
                                      <select
                                        className="inline-status-select"
                                        aria-label="Task status"
                                        value={task.status}
                                        style={{
                                          backgroundColor: statusDef?.color || '#87909E',
                                        }}
                                        onChange={(e) =>
                                          onUpdateTask(task.id, { status: e.target.value })
                                        }
                                      >
                                        {(() => {
                                          const rowStatuses = getAvailableStatuses(data, task.spaceId);
                                          const hasCurrent = rowStatuses.some(
                                            (s) => s.name.toUpperCase() === task.status.toUpperCase()
                                          );
                                          return (
                                            <>
                                              {!hasCurrent && task.status && (
                                                <option value={task.status}>{task.status}</option>
                                              )}
                                              {rowStatuses.map((s) => (
                                                <option key={s.id} value={s.name}>
                                                  {s.name}
                                                </option>
                                              ))}
                                            </>
                                          );
                                        })()}
                                      </select>
                                    ) : (
                                      <span
                                        className="status-pill-sm"
                                        style={{
                                          backgroundColor: statusDef?.color || '#87909E',
                                        }}
                                      >
                                        {task.status}
                                      </span>
                                    )}
                                  </div>
                                );
                              case 'timeTracked': {
                                const secs = (data.timeLogs || [])
                                  .filter((tl) => tl.taskId === task.id)
                                  .reduce((acc, tl) => acc + getElapsedSeconds(tl), 0);
                                return (
                                  <div key={col.id} className="col-dyn">
                                    {secs > 0 ? (
                                      <span className="meta-chip">
                                        <Clock size={11} />
                                        {formatDurationShort(secs)}
                                      </span>
                                    ) : (
                                      <span className="muted-dash">—</span>
                                    )}
                                  </div>
                                );
                              }
                              case 'tags':
                                return (
                                  <div key={col.id} className="col-dyn">
                                    {task.tags.length > 0 ? (
                                      <span className="tag-pill">{task.tags.join(', ')}</span>
                                    ) : (
                                      <span className="muted-dash">—</span>
                                    )}
                                  </div>
                                );
                              default:
                                return <div key={col.id} className="col-dyn">—</div>;
                            }
                          }

                          const cfVal = task.customFields?.[col.id];
                          const updateCf = (val: string | number | boolean) =>
                            onUpdateTask(task.id, {
                              customFields: {
                                ...(task.customFields || {}),
                                [col.id]: val,
                              },
                            });

                          return (
                            <div
                              key={col.id}
                              className="col-dyn"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {col.customType === 'checkbox' ? (
                                <input
                                  type="checkbox"
                                  disabled={!editable}
                                  checked={Boolean(cfVal)}
                                  onChange={(e) => updateCf(e.target.checked)}
                                />
                              ) : col.customType === 'select' ? (
                                <select
                                  className="inline-select"
                                  disabled={!editable}
                                  value={String(cfVal || '')}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === '__ADD_NEW__') {
                                      const raw = window.prompt(
                                        `Add new option to "${col.name}":`
                                      );
                                      const trimmed = raw ? raw.trim() : '';
                                      if (!trimmed) return;
                                      const existing = (col.options || []).find(
                                        (o) => o.toLowerCase() === trimmed.toLowerCase()
                                      );
                                      const chosen = existing || trimmed;
                                      if (!existing && onSaveColumns) {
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
                                      void updateCf(chosen);
                                      return;
                                    }
                                    void updateCf(val);
                                  }}
                                >
                                  <option value="">—</option>
                                  {cfVal &&
                                    !(col.options || []).includes(String(cfVal)) && (
                                      <option value={String(cfVal)}>{String(cfVal)}</option>
                                    )}
                                  {(col.options || []).map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                  {editable && onSaveColumns && (
                                    <option value="__ADD_NEW__">+ Add value...</option>
                                  )}
                                </select>
                              ) : (col.customType === 'url' ||
                                  (typeof cfVal === 'string' && cfVal.startsWith('http'))) &&
                                cfVal ? (
                                <a
                                  href={String(cfVal)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="sheet-link-chip"
                                  title={String(cfVal)}
                                >
                                  Open ↗
                                </a>
                              ) : (
                                <input
                                  type={
                                    col.customType === 'number'
                                      ? 'number'
                                      : col.customType === 'date'
                                      ? 'date'
                                      : 'text'
                                  }
                                  className="inline-custom-input"
                                  disabled={!editable}
                                  placeholder="—"
                                  defaultValue={
                                    cfVal !== undefined && cfVal !== null ? String(cfVal) : ''
                                  }
                                  onBlur={(e) => {
                                    const next =
                                      col.customType === 'number'
                                        ? Number(e.target.value || 0)
                                        : e.target.value;
                                    if (next !== cfVal) updateCf(next);
                                  }}
                                />
                              )}
                            </div>
                          );
                        })}

                        <div
                          className="col-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {fullEditable && (
                            <>
                              <button
                                type="button"
                                className="icon-btn-xs"
                                title="Share Task"
                                onClick={() => onOpenShareTask(task)}
                              >
                                <Share2 size={13} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn-xs danger"
                                title="Delete Task"
                                onClick={() => onDeleteTask(task.id)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Expandable Subtasks */}
                      {isExpanded &&
                        taskSubtasks.map((sub) => (
                          <div
                            key={sub.id}
                            className="list-subtask-row"
                            onClick={() => onSelectTask(task.id)}
                          >
                            <div className="col-name subtask-indent">
                              <button
                                type="button"
                                className="subtask-check-btn"
                                disabled={!editable}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleSubtask(sub.id, !sub.completed);
                                }}
                              >
                                {sub.completed ? (
                                  <CheckCircle2 size={14} className="check-done" />
                                ) : (
                                  <Circle size={14} className="muted-icon" />
                                )}
                              </button>
                              <span
                                className={
                                  sub.completed ? 'subtask-title done' : 'subtask-title'
                                }
                              >
                                {sub.title}
                              </span>
                            </div>
                            <div className="col-assignee" />
                            <div className="col-due">
                              {sub.dueDate ? formatShortDate(sub.dueDate) : ''}
                            </div>
                            <div className="col-priority">
                              <PriorityFlag priority={sub.priority} />
                            </div>
                            <div className="col-status">
                              <span className="subtask-status-text">
                                {sub.completed ? 'DONE' : sub.status}
                              </span>
                            </div>
                            <div className="col-actions" />
                          </div>
                        ))}
                    </React.Fragment>
                  );
                })}

                {/* Inline + Add Task row */}
                {addingGroupKey === group.key && (
                  <form
                    className="inline-add-row"
                    onSubmit={(e) => handleQuickAdd(e, group)}
                  >
                    <input
                      type="text"
                      className="inline-add-input"
                      autoFocus
                      placeholder="Task name... (Press Enter to save, Esc to cancel)"
                      value={quickTitle}
                      onChange={(e) => setQuickTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setAddingGroupKey(null);
                          setQuickTitle('');
                        }
                      }}
                    />
                    <button type="submit" className="btn-primary-sm">
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => setAddingGroupKey(null)}
                    >
                      Cancel
                    </button>
                  </form>
                )}

                {group.tasks.length === 0 && addingGroupKey !== group.key && (
                  <div className="group-empty-row">No tasks in {group.label}</div>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
