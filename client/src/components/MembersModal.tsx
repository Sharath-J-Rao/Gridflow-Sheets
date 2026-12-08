import React, { useState } from 'react';
import { Trash2, UserPlus, Users, X } from 'lucide-react';
import { BootstrapPayload, WorkspaceRole } from '../types';
import { canManageUsers, roleBadgeClass, roleLabel } from '../utils/permissions';
import { Avatar } from './Avatar';

interface MembersModalProps {
  data: BootstrapPayload;
  initialTab?: 'members' | 'teams';
  onClose: () => void;
  onCreateUser: (payload: {
    name: string;
    email: string;
    workspaceRole: WorkspaceRole;
  }) => Promise<void>;
  onUpdateUserRole: (userId: string, role: WorkspaceRole) => Promise<void>;
  onCreateTeam: (payload: {
    name: string;
    description?: string;
    color?: string;
    memberIds: string[];
  }) => Promise<void>;
  onUpdateTeam: (
    teamId: string,
    payload: { name?: string; description?: string; color?: string; memberIds?: string[] }
  ) => Promise<void>;
  onDeleteTeam: (teamId: string) => Promise<void>;
}

const TEAM_COLORS = ['#7B68EE', '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#EC4899'];

export const MembersModal: React.FC<MembersModalProps> = ({
  data,
  initialTab = 'members',
  onClose,
  onCreateUser,
  onUpdateUserRole,
  onCreateTeam,
  onUpdateTeam,
  onDeleteTeam,
}) => {
  const [tab, setTab] = useState<'members' | 'teams'>(initialTab);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('member');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Team creation state
  const [teamName, setTeamName] = useState('');
  const [teamColor, setTeamColor] = useState(TEAM_COLORS[0]);
  const [teamMemberIds, setTeamMemberIds] = useState<string[]>([data.currentUser.id]);

  const canInvite = canManageUsers(data.currentUser.workspaceRole);
  const isOwner = data.currentUser.workspaceRole === 'owner';
  const teams = data.teams || [];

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
              <h3>Workspace Members &amp; User Groups</h3>
              <p className="modal-subtitle">
                {data.workspace.name} · {data.users.length} members · {teams.length} teams
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="drawer-tabs" style={{ padding: '0 20px' }}>
          <button
            type="button"
            className={`drawer-tab ${tab === 'members' ? 'active' : ''}`}
            onClick={() => setTab('members')}
          >
            Members ({data.users.length})
          </button>
          <button
            type="button"
            className={`drawer-tab ${tab === 'teams' ? 'active' : ''}`}
            onClick={() => setTab('teams')}
          >
            User Groups / Teams ({teams.length})
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="alert-error">{error}</div>}

          {tab === 'members' ? (
            <>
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
            </>
          ) : (
            <div className="teams-tab-body">
              {canInvite ? (
                <form
                  className="team-create-box"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!teamName.trim()) return;
                    setSubmitting(true);
                    setError(null);
                    try {
                      await onCreateTeam({
                        name: teamName.trim(),
                        color: teamColor,
                        memberIds: teamMemberIds,
                      });
                      setTeamName('');
                      setTeamMemberIds([data.currentUser.id]);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to create team');
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                >
                  <div className="team-create-row">
                    <input
                      type="text"
                      className="form-input"
                      placeholder="New group name (e.g. Operations, QC Team)"
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      required
                    />
                    <div className="color-swatches-row">
                      {TEAM_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`color-dot-btn ${teamColor === c ? 'active' : ''}`}
                          style={{ backgroundColor: c }}
                          onClick={() => setTeamColor(c)}
                          aria-label={`Select color ${c}`}
                        />
                      ))}
                    </div>
                    <button type="submit" className="btn-primary" disabled={submitting}>
                      Create Team
                    </button>
                  </div>
                  <div className="team-members-picker">
                    {data.users.map((u) => {
                      const checked = teamMemberIds.includes(u.id);
                      return (
                        <label key={u.id} className="team-member-chip">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setTeamMemberIds((prev) =>
                                checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                              )
                            }
                          />
                          <span>{u.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </form>
              ) : (
                <div className="info-banner">
                  Only Workspace Owners and Admins can create or edit User Groups / Teams.
                </div>
              )}

              <div className="members-list" style={{ marginTop: 12 }}>
                {teams.length === 0 ? (
                  <div className="muted-text" style={{ padding: '12px 0' }}>
                    No user groups yet. Create a Team to share Spaces, Folders, Lists, or Tasks with multiple people at once.
                  </div>
                ) : (
                  teams.map((t) => (
                    <div key={t.id} className="team-card">
                      <div className="team-card-head">
                        <div className="perm-user">
                          <span
                            className="team-badge-dot"
                            style={{ backgroundColor: t.color || '#7B68EE' }}
                          />
                          <div>
                            <div className="perm-user-name">{t.name}</div>
                            <div className="perm-user-email">
                              {t.memberIds.length} member{t.memberIds.length === 1 ? '' : 's'}
                            </div>
                          </div>
                        </div>
                        {canInvite && (
                          <button
                            type="button"
                            className="icon-btn danger"
                            title="Delete Team"
                            onClick={() => {
                              if (window.confirm(`Delete team "${t.name}"?`)) {
                                onDeleteTeam(t.id);
                              }
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                      <div className="team-members-picker">
                        {data.users.map((u) => {
                          const isMem = t.memberIds.includes(u.id);
                          return (
                            <label key={u.id} className="team-member-chip">
                              <input
                                type="checkbox"
                                disabled={!canInvite}
                                checked={isMem}
                                onChange={() => {
                                  const next = isMem
                                    ? t.memberIds.filter((id) => id !== u.id)
                                    : [...t.memberIds, u.id];
                                  onUpdateTeam(t.id, { memberIds: next });
                                }}
                              />
                              <span>{u.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
