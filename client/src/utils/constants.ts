import { StatusDef, TaskPriority } from '../types';

export const DEFAULT_STATUSES: StatusDef[] = [
  { id: 'to-do', name: 'TO DO', color: '#87909E', order: 0, type: 'open' },
  { id: 'in-progress', name: 'IN PROGRESS', color: '#4169E1', order: 1, type: 'in_progress' },
  { id: 'in-review', name: 'IN REVIEW', color: '#F59E0B', order: 2, type: 'in_progress' },
  { id: 'complete', name: 'COMPLETE', color: '#2ECD6F', order: 3, type: 'closed' },
];

export const PRIORITY_CONFIG: Record<
  TaskPriority,
  { label: string; color: string; bg: string; order: number }
> = {
  urgent: { label: 'Urgent', color: '#E11D48', bg: '#FFE4E6', order: 0 },
  high: { label: 'High', color: '#D97706', bg: '#FEF3C7', order: 1 },
  normal: { label: 'Normal', color: '#2563EB', bg: '#DBEAFE', order: 2 },
  low: { label: 'Low', color: '#64748B', bg: '#F1F5F9', order: 3 },
  none: { label: 'No Priority', color: '#94A3B8', bg: '#F8FAFC', order: 4 },
};

export const PRIORITY_ORDER: TaskPriority[] = ['urgent', 'high', 'normal', 'low', 'none'];

export const SPACE_COLORS = [
  '#7B68EE',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#8B5CF6',
  '#06B6D4',
];

export function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function isOverdue(dateStr: string | null, statusName: string): boolean {
  if (!dateStr) return false;
  const upper = statusName.toUpperCase();
  if (
    upper === 'COMPLETE' ||
    upper === 'DONE' ||
    upper === 'FINISHED' ||
    upper === 'CLOSED'
  ) {
    return false;
  }
  const due = new Date(dateStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due < today;
}

export function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
