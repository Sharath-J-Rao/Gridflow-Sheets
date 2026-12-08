import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Tag, Trash2, X } from 'lucide-react';
import { BootstrapPayload, Space, StatusDef } from '../types';
import { canFullEdit } from '../utils/permissions';

interface StatusManagerModalProps {
  data: BootstrapPayload;
  initialSpaceId?: string;
  onClose: () => void;
  onSaveStatuses: (spaceId: string, statuses: StatusDef[]) => Promise<void>;
}

const COLOR_SWATCHES = [
  '#87909E',
  '#7B68EE',
  '#3B82F6',
  '#F59E0B',
  '#10B981',
  '#E11D48',
  '#EC4899',
  '#06B6D4',
];

export const StatusManagerModal: React.FC<StatusManagerModalProps> = ({
  data,
  initialSpaceId,
  onClose,
  onSaveStatuses,
}) => {
  const editableSpaces = data.spaces.filter((s) =>
    canFullEdit(data.effectivePermissions.spaces[s.id])
  );
  const defaultSpace: Space | undefined =
    editableSpaces.find((s) => s.id === initialSpaceId) || editableSpaces[0];

  const [selectedSpaceId, setSelectedSpaceId] = useState<string>(defaultSpace?.id || '');
  const currentSpace = editableSpaces.find((s) => s.id === selectedSpaceId) || defaultSpace;

  const [statuses, setStatuses] = useState<StatusDef[]>(() =>
    currentSpace ? [...currentSpace.statuses].sort((a, b) => a.order - b.order) : []
  );
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#7B68EE');
  const [newType, setNewType] = useState<StatusDef['type']>('in_progress');
  const [saving, setSaving] = useState(false);

  const handleSpaceChange = (spaceId: string) => {
    setSelectedSpaceId(spaceId);
    const sp = editableSpaces.find((s) => s.id === spaceId);
    setStatuses(sp ? [...sp.statuses].sort((a, b) => a.order - b.order) : []);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim().toUpperCase();
    if (!trimmed) return;
    if (statuses.some((s) => s.name.toUpperCase() === trimmed)) return;
    setStatuses((prev) => [
      ...prev,
      {
        id: 'status-' + Date.now().toString(36),
        name: trimmed,
        color: newColor,
        order: prev.length,
        type: newType,
      },
    ]);
    setNewName('');
  };

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= statuses.length) return;
    setStatuses((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next.map((s, i) => ({ ...s, order: i }));
    });
  };

  const handleSave = async () => {
    if (!currentSpace || statuses.length === 0) return;
    setSaving(true);
    try {
      const normalized = statuses.map((s, i) => ({
        ...s,
        name: s.name.trim() || 'STATUS',
        order: i,
      }));
      await onSaveStatuses(currentSpace.id, normalized);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <Tag size={18} className="accent-icon" />
            <div>
              <h3>Manage Status Tags</h3>
              <p className="modal-subtitle">
                Add, rename, recolor, reorder, or remove statuses per Space
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {editableSpaces.length === 0 ? (
            <div className="muted-text">
              You need Full Edit permission on a Space to modify its statuses.
            </div>
          ) : (
            <>
              <div className="form-group">
                <label className="form-label">Space</label>
                <select
                  className="form-input"
                  value={selectedSpaceId}
                  onChange={(e) => handleSpaceChange(e.target.value)}
                >
                  {editableSpaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="config-list">
                {statuses.map((st, idx) => (
                  <div key={st.id} className="config-row">
                    <input
                      type="color"
                      className="color-dot-input"
                      value={st.color}
                      onChange={(e) =>
                        setStatuses((prev) =>
                          prev.map((x) =>
                            x.id === st.id ? { ...x, color: e.target.value } : x
                          )
                        )
                      }
                      title="Status color"
                    />
                    <input
                      type="text"
                      className="form-input"
                      value={st.name}
                      onChange={(e) =>
                        setStatuses((prev) =>
                          prev.map((x) =>
                            x.id === st.id ? { ...x, name: e.target.value } : x
                          )
                        )
                      }
                    />
                    <select
                      className="filter-select"
                      value={st.type}
                      onChange={(e) =>
                        setStatuses((prev) =>
                          prev.map((x) =>
                            x.id === st.id
                              ? { ...x, type: e.target.value as StatusDef['type'] }
                              : x
                          )
                        )
                      }
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="closed">Closed</option>
                    </select>
                    <button
                      type="button"
                      className="icon-btn-xs"
                      disabled={idx === 0}
                      onClick={() => move(idx, -1)}
                      title="Move up"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn-xs"
                      disabled={idx === statuses.length - 1}
                      onClick={() => move(idx, 1)}
                      title="Move down"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn-xs danger"
                      disabled={statuses.length <= 1}
                      onClick={() =>
                        setStatuses((prev) => prev.filter((x) => x.id !== st.id))
                      }
                      title="Remove status"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>

              <form className="inline-create-form" onSubmit={handleAdd}>
                <select
                  className="filter-select"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  aria-label="New status color"
                >
                  {COLOR_SWATCHES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  className="form-input"
                  placeholder="New status name (e.g. QA READY)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                <select
                  className="filter-select"
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as StatusDef['type'])}
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="closed">Closed</option>
                </select>
                <button type="submit" className="btn-secondary">
                  <Plus size={14} />
                  <span>Add</span>
                </button>
              </form>

              <div className="modal-footer-actions">
                <div className="spacer" />
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleSave}
                  disabled={saving || statuses.length === 0}
                >
                  {saving ? 'Saving...' : 'Save Statuses'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
