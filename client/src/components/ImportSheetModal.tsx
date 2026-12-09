import React, { useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import { BootstrapPayload } from '../types';
import { canEdit } from '../utils/permissions';

interface ImportSheetModalProps {
  data: BootstrapPayload;
  defaultListId: string | null;
  onClose: () => void;
  onImport: (payload: {
    spreadsheetUrlOrId: string;
    sheetName?: string;
    targetListId: string;
  }) => Promise<{ importedCount: number }>;
}

export const ImportSheetModal: React.FC<ImportSheetModalProps> = ({
  data,
  defaultListId,
  onClose,
  onImport,
}) => {
  const writableLists = data.lists.filter((l) =>
    canEdit(data.effectivePermissions.lists[l.id])
  );
  const [urlOrId, setUrlOrId] = useState('');
  const [sheetName, setSheetName] = useState('');
  const [targetListId, setTargetListId] = useState(
    defaultListId || writableLists[0]?.id || ''
  );
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlOrId.trim() || !targetListId) return;
    setImporting(true);
    setError(null);
    try {
      await onImport({
        spreadsheetUrlOrId: urlOrId.trim(),
        sheetName: sheetName.trim() || undefined,
        targetListId,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import from Google Sheet');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <FileSpreadsheet size={18} className="accent-icon" />
            <div>
              <h3>Import Tasks from Google Sheet</h3>
              <p className="modal-subtitle">
                Reads rows from any Google Sheet you have access to and imports them into a List
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit}>
          {error && <div className="alert-error">{error}</div>}

          <div className="form-field">
            <label>Google Sheet URL or Spreadsheet ID</label>
            <input
              type="text"
              className="form-input"
              placeholder="https://docs.google.com/spreadsheets/d/..."
              value={urlOrId}
              onChange={(e) => setUrlOrId(e.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <label>Tab Name (optional — defaults to first tab)</label>
            <input
              type="text"
              className="form-input"
              placeholder="e.g. Sheet1 or Tasks"
              value={sheetName}
              onChange={(e) => setSheetName(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label>Destination List</label>
            <select
              className="form-input"
              value={targetListId}
              onChange={(e) => setTargetListId(e.target.value)}
              required
            >
              {writableLists.map((l) => {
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

          <div className="modal-footer-actions">
            <div className="spacer" />
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={importing || !urlOrId.trim() || !targetListId}
            >
              {importing ? 'Importing...' : 'Import Tasks'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
