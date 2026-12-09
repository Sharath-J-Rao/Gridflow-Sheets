import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Columns, Eye, EyeOff, Plus, Trash2, X } from 'lucide-react';
import { BootstrapPayload, ColumnDef, CustomColumnType } from '../types';

interface ColumnsModalProps {
  data: BootstrapPayload;
  onClose: () => void;
  onSaveColumns: (columns: ColumnDef[]) => Promise<void>;
}

export const ColumnsModal: React.FC<ColumnsModalProps> = ({
  data,
  onClose,
  onSaveColumns,
}) => {
  const canManage =
    data.currentUser.workspaceRole === 'owner' ||
    data.currentUser.workspaceRole === 'admin';

  const [columns, setColumns] = useState<ColumnDef[]>(() =>
    [...(data.workspace.columns || [])].sort((a, b) => a.order - b.order)
  );
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<CustomColumnType>('text');
  const [newOptions, setNewOptions] = useState('');
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [csvHeaderText, setCsvHeaderText] = useState('');
  const [saving, setSaving] = useState(false);

  const handleImportCsvHeaders = () => {
    const rawNames = csvHeaderText
      .split(',')
      .map((s) => s.trim().replace(/^"|"$/g, ''))
      .filter(Boolean);
    if (rawNames.length === 0) return;

    setColumns((prev) => {
      const existing = new Set(prev.map((c) => c.name.toLowerCase()));
      const additions: ColumnDef[] = [];
      let idx = 0;
      for (const raw of rawNames) {
        const lower = raw.toLowerCase();
        // Skip duplicates and built-ins already represented
        if (
          existing.has(lower) ||
          lower === 'assignees' ||
          lower === 'due date' ||
          lower === 'status'
        ) {
          continue;
        }
        existing.add(lower);
        const inferredType: CustomColumnType = lower.includes('date')
          ? 'date'
          : lower.includes('url') || lower.includes('link') || lower === 'documents'
          ? 'url'
          : 'text';
        additions.push({
          id: 'col-' + Date.now().toString(36) + '-' + idx++,
          name: raw,
          kind: 'custom',
          customType: inferredType,
          visible: true,
          order: prev.length + additions.length,
        });
      }
      return [...prev, ...additions];
    });
    setCsvHeaderText('');
    setCsvImportOpen(false);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const opts =
      newType === 'select'
        ? newOptions
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    setColumns((prev) => [
      ...prev,
      {
        id: 'col-' + Date.now().toString(36),
        name: trimmed,
        kind: 'custom',
        customType: newType,
        options: opts && opts.length > 0 ? opts : undefined,
        visible: true,
        order: prev.length,
      },
    ]);
    setNewName('');
    setNewOptions('');
  };

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= columns.length) return;
    setColumns((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next.map((c, i) => ({ ...c, order: i }));
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const normalized = columns.map((c, i) => ({
        ...c,
        name: c.name.trim() || 'Column',
        order: i,
      }));
      await onSaveColumns(normalized);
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
            <Columns size={18} className="accent-icon" />
            <div>
              <h3>Customize List Columns</h3>
              <p className="modal-subtitle">
                Show, hide, rename, reorder built-in columns or add custom fields
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {!canManage && (
            <div className="muted-text">
              Only Owners and Admins can save workspace column changes.
            </div>
          )}

          <div className="config-list">
            {columns.map((col, idx) => (
              <div key={col.id} className="config-row">
                <button
                  type="button"
                  className="icon-btn-xs"
                  disabled={!canManage}
                  onClick={() =>
                    setColumns((prev) =>
                      prev.map((x) =>
                        x.id === col.id ? { ...x, visible: !x.visible } : x
                      )
                    )
                  }
                  title={col.visible ? 'Hide column' : 'Show column'}
                >
                  {col.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <input
                  type="text"
                  className="form-input"
                  disabled={!canManage}
                  value={col.name}
                  onChange={(e) =>
                    setColumns((prev) =>
                      prev.map((x) =>
                        x.id === col.id ? { ...x, name: e.target.value } : x
                      )
                    )
                  }
                />
                {col.kind === 'builtin' ? (
                  <span className="col-type-pill">Built-in</span>
                ) : (
                  <>
                    <select
                      className="filter-select"
                      style={{ width: 110 }}
                      disabled={!canManage}
                      value={col.customType || 'text'}
                      onChange={(e) => {
                        const nextType = e.target.value as CustomColumnType;
                        setColumns((prev) =>
                          prev.map((x) =>
                            x.id === col.id ? { ...x, customType: nextType } : x
                          )
                        );
                      }}
                    >
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                      <option value="select">Dropdown</option>
                      <option value="date">Date</option>
                      <option value="checkbox">Checkbox</option>
                      <option value="url">URL</option>
                    </select>
                    {col.customType === 'select' && (
                      <input
                        type="text"
                        className="form-input"
                        style={{ minWidth: 150 }}
                        disabled={!canManage}
                        placeholder="Options (comma separated)"
                        value={(col.options || []).join(', ')}
                        onChange={(e) => {
                          const opts = e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          setColumns((prev) =>
                            prev.map((x) =>
                              x.id === col.id ? { ...x, options: opts } : x
                            )
                          );
                        }}
                      />
                    )}
                  </>
                )}
                <button
                  type="button"
                  className="icon-btn-xs"
                  disabled={!canManage || idx === 0}
                  onClick={() => move(idx, -1)}
                  title="Move up"
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn-xs"
                  disabled={!canManage || idx === columns.length - 1}
                  onClick={() => move(idx, 1)}
                  title="Move down"
                >
                  <ArrowDown size={13} />
                </button>
                {col.kind === 'custom' && canManage && (
                  <button
                    type="button"
                    className="icon-btn-xs danger"
                    onClick={() =>
                      setColumns((prev) => prev.filter((x) => x.id !== col.id))
                    }
                    title="Delete custom column"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>

          {canManage && (
            <form className="inline-create-form" onSubmit={handleAdd}>
              <input
                type="text"
                className="form-input"
                placeholder="New column name (e.g. Story Points, Sprint)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <select
                className="filter-select"
                value={newType}
                onChange={(e) => setNewType(e.target.value as CustomColumnType)}
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="select">Dropdown</option>
                <option value="date">Date</option>
                <option value="checkbox">Checkbox</option>
                <option value="url">URL</option>
              </select>
              {newType === 'select' && (
                <input
                  type="text"
                  className="form-input"
                  placeholder="Options (comma separated)"
                  value={newOptions}
                  onChange={(e) => setNewOptions(e.target.value)}
                />
              )}
              <button type="submit" className="btn-secondary">
                <Plus size={14} />
                <span>Add</span>
              </button>
            </form>
          )}

          {canManage && (
            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn-link-sm"
                onClick={() => setCsvImportOpen((v) => !v)}
              >
                {csvImportOpen ? 'Hide CSV Header Import' : '+ Import multiple columns from CSV header'}
              </button>
              {csvImportOpen && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <textarea
                    className="form-input"
                    rows={3}
                    placeholder="Paste comma-separated column names (e.g. ID, Category, Region, Due Date...)"
                    value={csvHeaderText}
                    onChange={(e) => setCsvHeaderText(e.target.value)}
                  />
                  <div>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleImportCsvHeaders}
                    >
                      Import Columns
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="modal-footer-actions">
            <div className="spacer" />
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            {canManage && (
              <button
                type="button"
                className="btn-primary"
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? 'Saving...' : 'Save Columns'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
