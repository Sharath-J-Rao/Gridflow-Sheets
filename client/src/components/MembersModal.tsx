import React, { useState } from 'react';
import { UserPlus, Users, X } from 'lucide-react';
import { BootstrapPayload, WorkspaceRole } from '../types';
import { canManageUsers, roleBadgeClass, roleLabel } from '../utils/permissions';
import { Avatar } from './Avatar';

interface MembersModalProps {
  data: BootstrapPayload;
  onClose: () => void;
  onCreateUser: (payload: {
    name: string;
    email: string;
    workspaceRole: WorkspaceRole;
  }) => Promise<void>;
  onUpdateUserRole: (userId: string, role: WorkspaceRole) => Promise<void>;
}

export const MembersModal: React.FC<MembersModalProps> = ({
  data,
  onClose,
  onCreateUser,
  onUpdateUserRole,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('member');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canInvite = canManageUsers(data.currentUser.workspaceRole);
  const isOwner = data.currentUser.workspaceRole === 'owner';

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await onCreateUser({ name: name.trim(), email: email.trim(), workspaceRole: role });
      setName('');
      setEmail('');
      setRole('member');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to invite user');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <Users size={18} className="accent-icon" />
            <div>
              <h3>Workspace Members & Roles</h3>
              <p className="modal-subtitle">
                {data.workspace.name} · {data.users.length} members
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="alert-error">{error}</div>}

          {canInvite ? (
            <form className="invite-form" onSubmit={handleInvite}>
              <input
                type="text"
                className="form-input"
                placeholder="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <input
                type="email"
                className="form-input"
                placeholder="email@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <select
                className="form-input"
                value={role}
                onChange={(e) => setRole(e.target.value as WorkspaceRole)}
              >
                {isOwner && <option value="admin">Admin</option>}
                <option value="member">Member</option>
                <option value="guest">Guest</option>
              </select>
              <button type="submit" className="btn-primary" disabled={submitting}>
                <UserPlus size={14} />
                <span>{submitting ? 'Inviting...' : 'Invite'}</span>
              </button>
            </form>
          ) : (
            <div className="info-banner">
              Only Workspace Owners and Admins can invite members or change roles.
            </div>
          )}

          <div className="members-list">
            {data.users.map((u) => {
              const canChangeThisRole =
                u.id !== data.currentUser.id &&
                (isOwner ||
                  (data.currentUser.workspaceRole === 'admin' &&
                    (u.workspaceRole === 'member' || u.workspaceRole === 'guest')));

              return (
                <div key={u.id} className="member-row">
                  <div className="perm-user">
                    <Avatar user={u} size="md" />
                    <div>
                      <div className="perm-user-name">
                        {u.name} {u.id === data.currentUser.id && <span className="you-tag">(You)</span>}
                      </div>
                      <div className="perm-user-email">{u.email}</div>
                    </div>
                  </div>
                  <div className="perm-controls">
                    {canChangeThisRole ? (
                      <select
                        className="filter-select"
                        value={u.workspaceRole}
                        onChange={(e) =>
                          onUpdateUserRole(u.id, e.target.value as WorkspaceRole)
                        }
                      >
                        {isOwner && <option value="owner">Owner</option>}
                        {isOwner && <option value="admin">Admin</option>}
                        <option value="member">Member</option>
                        <option value="guest">Guest</option>
                      </select>
                    ) : (
                      <span className={`role-pill ${roleBadgeClass(u.workspaceRole)}`}>
                        {roleLabel(u.workspaceRole)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
