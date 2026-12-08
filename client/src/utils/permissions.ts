import { AccessLevel, WorkspaceRole } from '../types';

export function canEdit(level: AccessLevel | null | undefined): boolean {
  return level === 'edit' || level === 'full_edit';
}

export function canFullEdit(level: AccessLevel | null | undefined): boolean {
  return level === 'full_edit';
}

export function canComment(level: AccessLevel | null | undefined): boolean {
  return level === 'comment' || level === 'edit' || level === 'full_edit';
}

export function canManageUsers(role: WorkspaceRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function accessLevelLabel(level: AccessLevel | null | undefined): string {
  switch (level) {
    case 'full_edit':
      return 'Full Edit';
    case 'edit':
      return 'Edit';
    case 'comment':
      return 'Comment';
    case 'view_only':
      return 'View Only';
    default:
      return 'No Access';
  }
}

export function accessLevelBadgeClass(level: AccessLevel | null | undefined): string {
  switch (level) {
    case 'full_edit':
      return 'badge-full-edit';
    case 'edit':
      return 'badge-edit';
    case 'comment':
      return 'badge-comment';
    case 'view_only':
      return 'badge-view-only';
    default:
      return 'badge-none';
  }
}

export function roleLabel(role: WorkspaceRole): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'admin':
      return 'Admin';
    case 'member':
      return 'Member';
    case 'guest':
      return 'Guest';
  }
}

export function roleBadgeClass(role: WorkspaceRole): string {
  switch (role) {
    case 'owner':
      return 'role-owner';
    case 'admin':
      return 'role-admin';
    case 'member':
      return 'role-member';
    case 'guest':
      return 'role-guest';
  }
}
