import React, { useState } from 'react';
import {
  AlertOctagon,
  Calendar,
  GitBranch,
  MessageSquare,
  Plus,
} from 'lucide-react';
import {
  BootstrapPayload,
  GroupBy,
  Task,
  TaskPriority,
} from '../types';
import { formatShortDate, isOverdue } from '../utils/constants';
import { groupTasks } from '../utils/grouping';
import { canEdit } from '../utils/permissions';
import { AvatarStack } from './Avatar';
import { PriorityFlag } from './PriorityFlag';

interface BoardViewProps {
  data: BootstrapPayload;
  tasks: Task[];
  groupBy: GroupBy;
  activeSpaceId?: string;
  defaultListId: string | null;
  onSelectTask: (taskId: string) => void;
  onUpdateTask: (taskId: string, patch: Partial<Task>) => Promise<void>;
  onQuickCreateTask: (payload: {
    listId: string;
    title: string;
    status?: string;
    priority?: TaskPriority;
    assigneeIds?: string[];
  }) => Promise<void>;
}

export const BoardView: React.FC<BoardViewProps> = ({
  data,
  tasks,
  groupBy,
  activeSpaceId,
  defaultListId,
  onSelectTask,
  onUpdateTask,
  onQuickCreateTask,
}) => {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const [addingColKey, setAddingColKey] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState('');

  const columns = groupTasks(tasks, groupBy, data, activeSpaceId);
  const canCreateInDefaultList =
    Boolean(defaultListId) &&
    canEdit(defaultListId ? data.effectivePermissions.lists[defaultListId] : null);

  const isTaskBlocked = (taskId: string) => {
    const deps = (data.dependencies || []).filter(
      (d) => d.taskId === taskId && d.type === 'waiting_on'
    );
    return deps.some((d) => {
      const rel = data.tasks.find((t) => t.id === d.relatedTaskId);
      return rel && rel.status.toUpperCase() !== 'COMPLETE' && rel.status.toUpperCase() !== 'DONE';
    });
  };

  const handleDrop = async (
    e: React.DragEvent,
    col: ReturnType<typeof groupTasks>[number],
    targetTaskId?: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverKey(null);
    setDragOverTaskId(null);
    const taskId = e.dataTransfer.getData('text/plain') || draggedTaskId;
    setDraggedTaskId(null);
    if (!taskId || taskId === targetTaskId) return;

    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (!canEdit(data.effectivePermissions.tasks[task.id])) return;

    const patch: Partial<Task> = {};
    if (groupBy === 'status' && col.statusName && task.status !== col.statusName) {
      patch.status = col.statusName;
    } else if (
      groupBy === 'priority' &&
      col.priorityValue &&
      task.priority !== col.priorityValue
    ) {
      patch.priority = col.priorityValue;
    } else if (groupBy === 'assignee') {
      const nextAssignees = col.assigneeId ? [col.assigneeId] : [];
      if (JSON.stringify(task.assigneeIds) !== JSON.stringify(nextAssignees)) {
        patch.assigneeIds = nextAssignees;
      }
    }

    // Compute new order if dropped onto a specific card or into a column
    const colTasks = col.tasks.filter((t) => t.id !== taskId);
    if (targetTaskId) {
      const targetIdx = colTasks.findIndex((t) => t.id === targetTaskId);
      if (targetIdx !== -1) {
        const prevOrder = targetIdx > 0 ? colTasks[targetIdx - 1].order : colTasks[targetIdx].order - 2;
        const nextOrder = colTasks[targetIdx].order;
        patch.order = (prevOrder + nextOrder) / 2;
      }
    } else if (Object.keys(patch).length > 0 && colTasks.length > 0) {
      patch.order = colTasks[colTasks.length - 1].order + 1;
    }

    if (Object.keys(patch).length > 0) {
      await onUpdateTask(task.id, patch);
    }
  };

  const handleQuickAdd = async (
    e: React.FormEvent,
    col: ReturnType<typeof groupTasks>[number]
  ) => {
    e.preventDefault();
    if (!quickTitle.trim() || !defaultListId) return;
    const title = quickTitle.trim();
    setQuickTitle('');
    setAddingColKey(null);
    await onQuickCreateTask({
      listId: defaultListId,
      title,
      status: col.statusName,
      priority: col.priorityValue,
      assigneeIds: col.assigneeId ? [col.assigneeId] : undefined,
    });
  };

  return (
    <div className="board-view">
      <div className="board-columns">
        {columns.map((col) => {
          const isDragOver = dragOverKey === col.key;

          return (
            <div
              key={col.key}
              className={`board-column ${isDragOver ? 'drag-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverKey(col.key);
              }}
              onDragLeave={() => {
                if (dragOverKey === col.key) setDragOverKey(null);
              }}
              onDrop={(e) => handleDrop(e, col)}
            >
              <div
                className="board-col-header"
                style={{ borderTopColor: col.color }}
              >
                <div className="board-col-title-wrap">
                  <span
                    className="status-dot"
                    style={{ backgroundColor: col.color }}
                  />
                  <span className="board-col-title">{col.label}</span>
                  <span className="group-count">{col.tasks.length}</span>
                </div>
              </div>

              <div className="board-col-cards">
                {col.tasks.map((task) => {
                  const editable = canEdit(data.effectivePermissions.tasks[task.id]);
                  const listObj = data.lists.find((l) => l.id === task.listId);
                  const subtasks = data.subtasks.filter((s) => s.taskId === task.id);
                  const doneSubtasks = subtasks.filter((s) => s.completed).length;
                  const commentCount = data.comments.filter(
                    (c) => c.taskId === task.id
                  ).length;
                  const assignees = data.users.filter((u) =>
                    task.assigneeIds.includes(u.id)
                  );
                  const overdue = isOverdue(task.dueDate, task.status);
                  const blocked = isTaskBlocked(task.id);

                  return (
                    <div
                      key={task.id}
                      className={`board-card ${
                        draggedTaskId === task.id ? 'dragging' : ''
                      } ${dragOverTaskId === task.id ? 'drag-over-card' : ''}`}
                      draggable={editable}
                      onDragStart={(e) => {
                        if (!editable) return;
                        setDraggedTaskId(task.id);
                        e.dataTransfer.setData('text/plain', task.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (!draggedTaskId || draggedTaskId === task.id) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setDragOverTaskId(task.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverTaskId === task.id) setDragOverTaskId(null);
                      }}
                      onDrop={(e) => handleDrop(e, col, task.id)}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setDragOverKey(null);
                        setDragOverTaskId(null);
                      }}
                      onClick={() => onSelectTask(task.id)}
                    >
                      {listObj && (
                        <div className="board-card-breadcrumb">{listObj.name}</div>
                      )}

                      <div className="board-card-title">{task.title}</div>

                      {(task.tags.length > 0 || blocked) && (
                        <div className="board-card-tags">
                          {blocked && (
                            <span className="blocked-badge" title="Waiting on incomplete dependency">
                              <AlertOctagon size={10} />
                              Blocked
                            </span>
                          )}
                          {task.tags.map((tag) => (
                            <span key={tag} className="tag-pill">
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="board-card-footer">
                        <div className="board-card-meta">
                          <PriorityFlag priority={task.priority} />

                          {task.dueDate && (
                            <span
                              className={`due-text ${overdue ? 'overdue' : ''}`}
                            >
                              <Calendar size={11} />
                              {formatShortDate(task.dueDate)}
                            </span>
                          )}

                          {subtasks.length > 0 && (
                            <span className="meta-chip" title="Subtasks">
                              <GitBranch size={11} />
                              {doneSubtasks}/{subtasks.length}
                            </span>
                          )}

                          {commentCount > 0 && (
                            <span className="meta-chip" title="Comments">
                              <MessageSquare size={11} />
                              {commentCount}
                            </span>
                          )}
                        </div>

                        <AvatarStack users={assignees} max={2} />
                      </div>
                    </div>
                  );
                })}

                {addingColKey === col.key ? (
                  <form
                    className="board-quick-add-form"
                    onSubmit={(e) => handleQuickAdd(e, col)}
                  >
                    <input
                      type="text"
                      className="form-input"
                      autoFocus
                      placeholder="Task title..."
                      value={quickTitle}
                      onChange={(e) => setQuickTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setAddingColKey(null);
                          setQuickTitle('');
                        }
                      }}
                    />
                    <div className="board-quick-add-actions">
                      <button type="submit" className="btn-primary-sm">
                        Add
                      </button>
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        onClick={() => setAddingColKey(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  canCreateInDefaultList && (
                    <button
                      type="button"
                      className="board-add-btn"
                      onClick={() => {
                        setAddingColKey(col.key);
                        setQuickTitle('');
                      }}
                    >
                      <Plus size={14} />
                      <span>Add Task</span>
                    </button>
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
