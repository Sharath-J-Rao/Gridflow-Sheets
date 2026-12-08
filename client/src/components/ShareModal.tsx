import React, { useState } from 'react';
import { Lock, Shield, Trash2, UserPlus, X } from 'lucide-react';
import {
  AccessLevel,
  BootstrapPayload,
  EntityType,
} from '../types';
import { accessLevelLabel, roleLabel } from '../utils/permissions';
import { Avatar } from './Avatar';

interface ShareModalProps {
  data: BootstrapPayload;
  entityType: EntityType;
  entityId: string;
  entityName: string;
  onClose: () => void;
  onUpsertPermission: (userId: string, accessLevel: AccessLevel) => Promise<void>;
  onDeletePermission: (permissionId: string) => Promise<void>;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  data,
  entityType,
  entityId,
  entityName,
  onClose,
  onUpsertPermission,
  onDeletePermission,
}) => {
  const [selectedUserId, setSelectedUserId] = useState<string>(
    data.users.find((u) => u.id !== data.currentUser.id)?.id || ''
  );
  const [selectedLevel, setSelectedLevel] = useState<AccessLevel>('edit');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entityPerms = data.permissions.filter(
    (p) => p.entityType === entityType && p.entityId === entityId
  );

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    setSaving(true);
    setError(null);
    try {
      await onUpsertPermission(selectedUserId, selectedLevel);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update permission');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <Shield size={18} className="accent-icon" />
            <div>
              <h3>Share {entityType}: {entityName}</h3>
              <p className="modal-subtitle">
                Manage role-based access levels (`Full Edit`, `Edit`, `Comment`, `View Only`)
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="alert-error">{error}</div>}

          <form className="share-add-form" onSubmit={handleGrant}>
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="form-input"
            >
              <optgroup label="Users">
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({roleLabel(u.workspaceRole)})
                  </option>
                ))}
              </optgroup>
              {(data.teams || []).length > 0 && (
                <optgroup label="User Groups / Teams">
                  {(data.teams || []).map((t) => (
                    <option key={t.id} value={`team:${t.id}`}>
                      Team: {t.name} ({t.memberIds.length} members)
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <select
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value as AccessLevel)}
              className="form-input"
            >
              <option value="full_edit">Full Edit</option>
              <option value="edit">Edit</option>
              <option value="comment">Comment</option>
              <option value="view_only">View Only</option>
            </select>

            <button type="submit" className="btn-primary" disabled={saving || !selectedUserId}>
              <UserPlus size={14} />
              <span>{saving ? 'Saving...' : 'Grant'}</span>
            </button>
          </form>

          <div className="perm-list">
            <div className="perm-list-header">Explicit Access Overrides</div>
            {entityPerms.length === 0 ? (
              <div className="perm-empty">
                <Lock size={14} />
                <span>
                  No explicit overrides on this {entityType}. Access is inherited from parent
                  container or workspace role.
                </span>
              </div>
            ) : (
              entityPerms.map((perm) => {
                const team = perm.teamId
                  ? (data.teams || []).find((t) => t.id === perm.teamId)
                  : undefined;
                const user = !perm.teamId
                  ? data.users.find((u) => u.id === perm.userId)
                  : undefined;
                if (!user && !team) return null;
                const targetKey = team ? `team:${team.id}` : user!.id;
                return (
                  <div key={perm.id} className="perm-row">
                    <div className="perm-user">
                      {team ? (
                        <span
                          className="team-badge-dot"
                          style={{ backgroundColor: team.color || '#7B68EE' }}
                        />
                      ) : (
                        <Avatar user={user!} size="sm" />
                      )}
                      <div>
                        <div className="perm-user-name">
                          {team ? `Team: ${team.name}` : user!.name}
                        </div>
                        <div className="perm-user-email">
                          {team
                            ? `${team.memberIds.length} members · User Group`
                            : `${user!.email} · ${roleLabel(user!.workspaceRole)}`}
                        </div>
                      </div>
                    </div>
                    <div className="perm-controls">
                      <select
                        className="filter-select"
                        value={perm.accessLevel}
                        onChange={(e) =>
                          onUpsertPermission(targetKey, e.target.value as AccessLevel)
                        }
                      >
                        <option value="full_edit">Full Edit</option>
                        <option value="edit">Edit</option>
                        <option value="comment">Comment</option>
                        <option value="view_only">View Only</option>
                      </select>
                      <button
                        className="icon-btn danger"
                        title={`Revoke ${accessLevelLabel(perm.accessLevel)}`}
                        onClick={() => onDeletePermission(perm.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
