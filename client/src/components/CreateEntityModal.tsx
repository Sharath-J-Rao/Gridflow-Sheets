import React, { useState } from 'react';
import { X } from 'lucide-react';
import { BootstrapPayload, TaskPriority } from '../types';
import { SPACE_COLORS } from '../utils/constants';
import { canEdit } from '../utils/permissions';

export type CreateModalKind =
  | { kind: 'space' }
  | { kind: 'folder'; spaceId: string }
  | { kind: 'list'; spaceId: string; folderId: string | null }
  | { kind: 'task'; defaultListId?: string };

interface CreateEntityModalProps {
  data: BootstrapPayload;
  modal: CreateModalKind;
  onClose: () => void;
  onCreateSpace: (payload: { name: string; color: string; isPrivate: boolean }) => Promise<void>;
  onCreateFolder: (payload: { spaceId: string; name: string; isPrivate: boolean }) => Promise<void>;
  onCreateList: (payload: {
    spaceId: string;
    folderId: string | null;
    name: string;
    description: string;
    isPrivate: boolean;
  }) => Promise<void>;
  onCreateTask: (payload: {
    listId: string;
    title: string;
    description: string;
    priority: TaskPriority;
    dueDate: string | null;
  }) => Promise<void>;
}

export const CreateEntityModal: React.FC<CreateEntityModalProps> = ({
  data,
  modal,
  onClose,
  onCreateSpace,
  onCreateFolder,
  onCreateList,
  onCreateTask,
}) => {
  const editableLists = data.lists.filter((l) =>
    canEdit(data.effectivePermissions.lists[l.id])
  );

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(SPACE_COLORS[0]);
  const [isPrivate, setIsPrivate] = useState(false);
  const [listId, setListId] = useState(
    modal.kind === 'task'
      ? modal.defaultListId || editableLists[0]?.id || ''
      : ''
  );
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const titleMap: Record<CreateModalKind['kind'], string> = {
    space: 'Create Space',
    folder: 'Create Folder',
    list: 'Create List',
    task: 'Create Task',
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      if (modal.kind === 'space') {
        await onCreateSpace({ name: name.trim(), color, isPrivate });
      } else if (modal.kind === 'folder') {
        await onCreateFolder({ spaceId: modal.spaceId, name: name.trim(), isPrivate });
      } else if (modal.kind === 'list') {
        await onCreateList({
          spaceId: modal.spaceId,
          folderId: modal.folderId,
          name: name.trim(),
          description: description.trim(),
          isPrivate,
        });
      } else if (modal.kind === 'task') {
        if (!listId) {
          throw new Error('Please select a target List');
        }
        await onCreateTask({
          listId,
          title: name.trim(),
          description: description.trim(),
          priority,
          dueDate: dueDate || null,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Creation failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{titleMap[modal.kind]}</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit}>
          {error && <div className="alert-error">{error}</div>}

          <div className="form-group">
            <label className="form-label">
              {modal.kind === 'task' ? 'Task Title' : 'Name'}
            </label>
            <input
              type="text"
              className="form-input"
              autoFocus
              placeholder={
                modal.kind === 'task'
                  ? 'e.g. Implement OAuth login flow'
                  : `Enter ${modal.kind} name`
              }
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          {modal.kind === 'space' && (
            <div className="form-group">
              <label className="form-label">Space Color</label>
              <div className="color-swatches">
                {SPACE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`color-swatch ${color === c ? 'selected' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
              </div>
            </div>
          )}

          {modal.kind === 'task' && (
            <>
              <div className="form-group">
                <label className="form-label">List</label>
                <select
                  className="form-input"
                  value={listId}
                  onChange={(e) => setListId(e.target.value)}
                  required
                >
                  {editableLists.map((l) => {
                    const sp = data.spaces.find((s) => s.id === l.spaceId);
                    return (
                      <option key={l.id} value={l.id}>
                        {sp ? `${sp.name} / ` : ''}
                        {l.name}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label className="form-label">Priority</label>
                  <select
                    className="form-input"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                    <option value="none">None</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Due Date</label>
                  <input
                    type="date"
                    className="form-input"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              </div>
            </>
          )}

          {(modal.kind === 'list' || modal.kind === 'task') && (
            <div className="form-group">
              <label className="form-label">Description</label>
              <textarea
                className="form-input"
                rows={3}
                placeholder="Optional description..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          )}

          {modal.kind !== 'task' && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
              />
              <span>Make private (only visible to you and explicitly shared members)</span>
            </label>
          )}

          <div className="modal-footer-actions">
            <div className="spacer" />
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Creating...' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
