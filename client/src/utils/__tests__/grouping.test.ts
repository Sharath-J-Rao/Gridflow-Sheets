import { describe, expect, it } from 'vitest';
import { BootstrapPayload, Task } from '../../types';
import { groupTasks } from '../grouping';

const baseUser = {
  id: 'u1',
  name: 'Alice',
  email: 'alice@test.com',
  avatarColor: '#7B68EE',
  initials: 'AL',
  workspaceRole: 'owner' as const,
  createdAt: '2026-01-01T00:00:00Z',
};

const mockData = {
  currentUser: baseUser,
  users: [baseUser],
  workspace: { id: 'w1', name: 'HQ', color: '#7B68EE', ownerId: 'u1', createdAt: '' },
  spaces: [
    {
      id: 's1',
      workspaceId: 'w1',
      name: 'Eng',
      color: '#7B68EE',
      icon: 'code',
      isPrivate: false,
      ownerId: 'u1',
      statuses: [
        { id: 'st1', name: 'TO DO', color: '#87909E', order: 0, type: 'open' as const },
        { id: 'st2', name: 'COMPLETE', color: '#2ECD6F', order: 1, type: 'closed' as const },
      ],
      order: 0,
      createdAt: '',
    },
  ],
  folders: [],
  lists: [],
  tasks: [],
  subtasks: [],
  checklists: [],
  comments: [],
  permissions: [],
  activities: [],
  timeLogs: [],
  attachments: [],
  dependencies: [],
  effectivePermissions: { spaces: {}, folders: {}, lists: {}, tasks: {} },
} as unknown as BootstrapPayload;

const tasks: Task[] = [
  {
    id: 't1',
    listId: 'l1',
    spaceId: 's1',
    folderId: null,
    title: 'Task 1',
    description: '',
    status: 'TO DO',
    priority: 'urgent',
    assigneeIds: ['u1'],
    creatorId: 'u1',
    dueDate: null,
    startDate: null,
    tags: [],
    timeEstimateMinutes: null,
    order: 0,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 't2',
    listId: 'l1',
    spaceId: 's1',
    folderId: null,
    title: 'Task 2',
    description: '',
    status: 'COMPLETE',
    priority: 'low',
    assigneeIds: [],
    creatorId: 'u1',
    dueDate: null,
    startDate: null,
    tags: [],
    timeEstimateMinutes: null,
    order: 1,
    createdAt: '',
    updatedAt: '',
  },
];

describe('groupTasks', () => {
  it('groups tasks by status', () => {
    const groups = groupTasks(tasks, 'status', mockData, 's1');
    expect(groups.find((g) => g.key === 'TO DO')?.tasks.map((t) => t.id)).toEqual(['t1']);
    expect(groups.find((g) => g.key === 'COMPLETE')?.tasks.map((t) => t.id)).toEqual(['t2']);
  });

  it('groups tasks by priority', () => {
    const groups = groupTasks(tasks, 'priority', mockData);
    expect(groups.find((g) => g.key === 'urgent')?.tasks.map((t) => t.id)).toEqual(['t1']);
    expect(groups.find((g) => g.key === 'low')?.tasks.map((t) => t.id)).toEqual(['t2']);
  });

  it('groups tasks by assignee including unassigned', () => {
    const groups = groupTasks(tasks, 'assignee', mockData);
    expect(groups.find((g) => g.key === 'u1')?.tasks.map((t) => t.id)).toEqual(['t1']);
    expect(groups.find((g) => g.key === 'unassigned')?.tasks.map((t) => t.id)).toEqual(['t2']);
  });
});
