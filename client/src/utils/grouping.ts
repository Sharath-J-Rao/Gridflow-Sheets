import {
  BootstrapPayload,
  GroupBy,
  StatusDef,
  Task,
  TaskPriority,
} from '../types';
import { DEFAULT_STATUSES, PRIORITY_CONFIG, PRIORITY_ORDER } from './constants';

export interface TaskGroup {
  key: string;
  label: string;
  color: string;
  tasks: Task[];
  statusName?: string;
  priorityValue?: TaskPriority;
  assigneeId?: string | null;
}

export function getAvailableStatuses(data: BootstrapPayload, spaceId?: string): StatusDef[] {
  if (spaceId) {
    const sp = data.spaces.find((s) => s.id === spaceId);
    if (sp && sp.statuses && sp.statuses.length > 0) {
      return [...sp.statuses].sort((a, b) => a.order - b.order);
    }
  }
  const seen = new Map<string, StatusDef>();
  for (const sp of data.spaces) {
    for (const st of sp.statuses || []) {
      const key = st.name.toUpperCase();
      if (!seen.has(key)) {
        seen.set(key, st);
      }
    }
  }
  if (seen.size === 0) {
    for (const st of DEFAULT_STATUSES) {
      seen.set(st.name.toUpperCase(), st);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.order - b.order);
}

export function groupTasks(
  tasks: Task[],
  groupBy: GroupBy,
  data: BootstrapPayload,
  activeSpaceId?: string
): TaskGroup[] {
  if (groupBy === 'status') {
    const statuses = getAvailableStatuses(data, activeSpaceId);
    const groups: TaskGroup[] = statuses.map((st) => ({
      key: st.name,
      label: st.name,
      color: st.color,
      statusName: st.name,
      tasks: [],
    }));

    const byKey = new Map<string, TaskGroup>();
    for (const g of groups) {
      byKey.set(g.key.toUpperCase(), g);
    }

    for (const task of tasks) {
      const k = (task.status || 'TO DO').toUpperCase();
      let grp = byKey.get(k);
      if (!grp) {
        grp = {
          key: task.status,
          label: task.status,
          color: '#87909E',
          statusName: task.status,
          tasks: [],
        };
        byKey.set(k, grp);
        groups.push(grp);
      }
      grp.tasks.push(task);
    }
    return groups;
  }

  if (groupBy === 'priority') {
    return PRIORITY_ORDER.map((p) => ({
      key: p,
      label: PRIORITY_CONFIG[p].label,
      color: PRIORITY_CONFIG[p].color,
      priorityValue: p,
      tasks: tasks.filter((t) => (t.priority || 'none') === p),
    }));
  }

  // Group by assignee
  const groups: TaskGroup[] = data.users.map((u) => ({
    key: u.id,
    label: u.name,
    color: u.avatarColor || '#7B68EE',
    assigneeId: u.id,
    tasks: tasks.filter((t) => t.assigneeIds.includes(u.id)),
  }));
  groups.push({
    key: 'unassigned',
    label: 'Unassigned',
    color: '#94A3B8',
    assigneeId: null,
    tasks: tasks.filter((t) => t.assigneeIds.length === 0),
  });
  return groups;
}
