import React from 'react';
import { User } from '../types';

interface AvatarProps {
  user: User;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  title?: string;
}

export const Avatar: React.FC<AvatarProps> = ({ user, size = 'sm', title }) => {
  return (
    <span
      className={`avatar avatar-${size}`}
      style={{ backgroundColor: user.avatarColor || '#7B68EE' }}
      title={title || `${user.name} (${user.workspaceRole})`}
    >
      {user.initials}
    </span>
  );
};

interface AvatarStackProps {
  users: User[];
  max?: number;
}

export const AvatarStack: React.FC<AvatarStackProps> = ({ users, max = 3 }) => {
  if (users.length === 0) {
    return <span className="unassigned-dot" title="Unassigned">—</span>;
  }
  const visible = users.slice(0, max);
  const extra = users.length - max;
  return (
    <div className="avatar-stack">
      {visible.map((u) => (
        <Avatar key={u.id} user={u} size="xs" />
      ))}
      {extra > 0 && <span className="avatar avatar-xs avatar-extra">+{extra}</span>}
    </div>
  );
};
