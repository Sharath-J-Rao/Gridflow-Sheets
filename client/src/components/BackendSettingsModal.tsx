import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Database, RefreshCw, X } from 'lucide-react';
import { DirectConnectionConfig } from '../types';
import {
  api,
  getDirectConnectionConfig,
  isAppsScriptHost,
  saveDirectConnectionConfig,
} from '../api/client';

interface BackendSettingsModalProps {
  currentUserId: string;
  onClose: () => void;
  onApplied: () => Promise<void>;
}

export const BackendSettingsModal: React.FC<BackendSettingsModalProps> = ({
  currentUserId,
  onClose,
  onApplied,
}) => {
  const hostedInAppsScript = isAppsScriptHost();
  const [directCfg, setDirectCfg] = useState<DirectConnectionConfig>(() =>
    getDirectConnectionConfig()
  );
  const [sheetName, setSheetName] = useState('GridFlow Database');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const handleTest = async () => {
    if (!hostedInAppsScript && !directCfg.directAppsScriptUrl.trim()) {
      setStatusMsg({ type: 'err', text: 'Enter a Google Apps Script Web App URL first.' });
      return;
    }
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await api.testConnection(directCfg.directAppsScriptUrl.trim());
      if (res.ok) {
        setStatusMsg({
          type: 'ok',
          text: res.message || 'Successfully connected to Google Apps Script!',
        });
      } else {
        setStatusMsg({ type: 'err', text: res.error || 'Connection test failed.' });
      }
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      saveDirectConnectionConfig(directCfg);
      await onApplied();
      setStatusMsg({ type: 'ok', text: 'Google Apps Script settings saved & data reloaded.' });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to connect to Google Apps Script.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDemo = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      await api.resetDemo(currentUserId);
      await onApplied();
      setStatusMsg({ type: 'ok', text: 'Google Sheet tabs reset & re-seeded.' });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to reset Google Sheet data.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRenameSheet = async () => {
    if (!sheetName.trim()) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await api.renameSpreadsheet(currentUserId, sheetName.trim());
      setStatusMsg({
        type: 'ok',
        text: `Google Sheet renamed to "${res.spreadsheetName}".`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to rename Google Sheet.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <Database size={18} className="accent-icon" />
            <div>
              <h3>Google Sheets & Apps Script Backend</h3>
              <p className="modal-subtitle">
                {hostedInAppsScript
                  ? 'Running natively inside Google Apps Script HtmlService'
                  : 'Connect directly to your deployed Google Apps Script Web App URL'}
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {hostedInAppsScript ? (
            <>
              <div className="alert-success">
                <CheckCircle2 size={15} />
                <span>
                  Connected directly to your bound Google Sheet via <code>google.script.run</code>.
                </span>
              </div>
              <div className="form-group">
                <label className="form-label">Google Sheet Name</label>
                <div className="url-test-row">
                  <input
                    type="text"
                    className="form-input"
                    value={sheetName}
                    onChange={(e) => setSheetName(e.target.value)}
                    placeholder="GridFlow Database"
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleRenameSheet}
                    disabled={saving}
                  >
                    Rename Sheet
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="form-group">
              <label className="form-label">Google Apps Script Web App URL</label>
              <div className="url-test-row">
                <input
                  type="url"
                  className="form-input"
                  placeholder="https://script.google.com/macros/s/.../exec"
                  value={directCfg.directAppsScriptUrl}
                  onChange={(e) =>
                    setDirectCfg({
                      transport: 'direct_apps_script',
                      directAppsScriptUrl: e.target.value,
                    })
                  }
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleTest}
                  disabled={testing}
                >
                  {testing ? 'Testing...' : 'Test Connection'}
                </button>
              </div>
            </div>
          )}

          {statusMsg && (
            <div className={statusMsg.type === 'ok' ? 'alert-success' : 'alert-error'}>
              {statusMsg.type === 'ok' ? (
                <CheckCircle2 size={15} />
              ) : (
                <AlertCircle size={15} />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          <div className="setup-instructions">
            <h4>Google Sheets / Apps Script Setup</h4>
            <ol>
              <li>Create a Google Sheet and bind <code>apps-script/Code.gs</code> + <code>apps-script/appsscript.json</code> (or push via <code>clasp</code>).</li>
              <li>Build the single-file UI with <code>npm run build:gas</code> and push <code>apps-script/index.html</code>.</li>
              <li>Deploy as a Web App and open the <code>/exec</code> URL directly in your browser.</li>
            </ol>
          </div>

          <div className="modal-footer-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={handleResetDemo}
              disabled={saving}
            >
              <RefreshCw size={14} />
              <span>Reset / Seed Sheet</span>
            </button>
            <div className="spacer" />
            <button type="button" className="btn-secondary" onClick={onClose}>
              Close
            </button>
            {!hostedInAppsScript && (
              <button
                type="button"
                className="btn-primary"
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? 'Applying...' : 'Save & Apply'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
