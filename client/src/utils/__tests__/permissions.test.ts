import { describe, expect, it } from 'vitest';
import {
  accessLevelLabel,
  canComment,
  canEdit,
  canFullEdit,
  canManageUsers,
} from '../permissions';

describe('permissions utilities', () => {
  it('evaluates canEdit correctly', () => {
    expect(canEdit('full_edit')).toBe(true);
    expect(canEdit('edit')).toBe(true);
    expect(canEdit('comment')).toBe(false);
    expect(canEdit('view_only')).toBe(false);
    expect(canEdit(null)).toBe(false);
    expect(canEdit(undefined)).toBe(false);
  });

  it('evaluates canFullEdit correctly', () => {
    expect(canFullEdit('full_edit')).toBe(true);
    expect(canFullEdit('edit')).toBe(false);
    expect(canFullEdit('comment')).toBe(false);
    expect(canFullEdit('view_only')).toBe(false);
    expect(canFullEdit(null)).toBe(false);
  });

  it('evaluates canComment correctly', () => {
    expect(canComment('full_edit')).toBe(true);
    expect(canComment('edit')).toBe(true);
    expect(canComment('comment')).toBe(true);
    expect(canComment('view_only')).toBe(false);
    expect(canComment(null)).toBe(false);
  });

  it('evaluates canManageUsers and labels', () => {
    expect(canManageUsers('owner')).toBe(true);
    expect(canManageUsers('admin')).toBe(true);
    expect(canManageUsers('member')).toBe(false);
    expect(canManageUsers('guest')).toBe(false);
    expect(accessLevelLabel('full_edit')).toBe('Full Edit');
    expect(accessLevelLabel('view_only')).toBe('View Only');
    expect(accessLevelLabel(null)).toBe('No Access');
  });
});
