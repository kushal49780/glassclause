import React, { useState } from 'react';
import { Download, Upload, X, Shield, Link2, HardDrive } from 'lucide-react';
import {
  exportGlassClauseVault,
  importGlassClauseVault,
  buildSafeBackupFilename,
} from '../lib/vault.js';

export default function BackupModal({
  open,
  onClose,
  activeProject,
  allProjects,
  vaultCaps,
  connectedDiskFileName,
  onConnectDiskVault,
  onApplyImportedProjects,
  onDiskBackupWritten,
}) {
  const [passphrase, setPassphrase] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [pendingImportJson, setPendingImportJson] = useState('');
  const [pendingIncomingProjects, setPendingIncomingProjects] = useState(null);
  const [duplicateIds, setDuplicateIds] = useState([]);
  const [duplicateStrategy, setDuplicateStrategy] = useState('copy');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  if (!open) return null;

  const triggerDownload = async (projectsList, scope, filenameTitle) => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const jsonStr = await exportGlassClauseVault(projectsList, passphrase, scope);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildSafeBackupFilename(filenameTitle);
      a.click();
      URL.revokeObjectURL(url);
      if (scope === 'all') {
        onDiskBackupWritten?.(new Date().toISOString());
      }
      setStatusMsg(
        passphrase.trim()
          ? `Downloaded encrypted (${scope === 'all' ? 'all projects' : 'single project'}) .glassclause.json backup.`
          : `Downloaded PII-masked (${scope === 'all' ? 'all projects' : 'single project'}) .glassclause.json backup.`
      );
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const processImportResult = (res) => {
    const existingSet = new Set(allProjects.map((p) => p.projectId));
    const dups = res.projects
      .filter((p) => existingSet.has(p.projectId))
      .map((p) => p.projectId);

    if (dups.length > 0) {
      setPendingIncomingProjects(res.projects);
      setDuplicateIds(dups);
      setDuplicateStrategy('copy');
      setStatusMsg('');
      setErrorMsg('');
      return;
    }

    onApplyImportedProjects(res.projects, 'copy');
    setPendingImportJson('');
    setPendingIncomingProjects(null);
    setDuplicateIds([]);
    setImportPassphrase('');
    onClose();
  };

  const handleFileChange = async (e) => {
    setErrorMsg('');
    setStatusMsg('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      try {
        const res = await importGlassClauseVault(text, importPassphrase);
        processImportResult(res);
      } catch (err) {
        if (err.message === 'PASSPHRASE_REQUIRED') {
          setPendingImportJson(text);
          setErrorMsg('This backup is encrypted. Enter its passphrase below to unlock.');
        } else {
          setErrorMsg(err.message);
        }
      }
    } catch (err) {
      setErrorMsg(err.message);
    }
    e.target.value = '';
  };

  const handleUnlockPending = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const res = await importGlassClauseVault(pendingImportJson, importPassphrase);
      setPendingImportJson('');
      processImportResult(res);
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleConfirmMerge = () => {
    if (!pendingIncomingProjects) return;
    onApplyImportedProjects(pendingIncomingProjects, duplicateStrategy);
    setPendingIncomingProjects(null);
    setDuplicateIds([]);
    setImportPassphrase('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-indigo-600" />
            <h2 id="backup-modal-title" className="text-base font-bold text-slate-900">
              Vault Backup &amp; Restore (.glassclause.json)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backup modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1 text-xs text-slate-600">
          Raw unmasked PII is always stripped before writing. Passphrase (salted PBKDF2-SHA256 + AES-GCM-256) is strictly optional — never locks startup.
        </p>

        {/* Layer B Disk File Picker */}
        {vaultCaps?.hasFilePicker && (
          <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
              <HardDrive className="h-3.5 w-3.5" />
              Auto-Sync Local Disk Vault File (Chrome/Edge)
            </div>
            <p className="mt-1 text-[11px] text-indigo-800">
              {connectedDiskFileName
                ? `Connected to ${connectedDiskFileName}. Saves auto-update this file on disk.`
                : 'Bind a permanent .glassclause.json file on disk so backups survive clearing browser site data.'}
            </p>
            <button
              type="button"
              onClick={onConnectDiskVault}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Link2 className="h-3.5 w-3.5" />
              {connectedDiskFileName ? 'Switch Disk Vault File' : 'Connect Local Vault File'}
            </button>
          </div>
        )}

        {/* Export Section */}
        <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="text-xs font-bold text-slate-800">Export Backup</div>
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Optional passphrase for PBKDF2 + AES-GCM-256 encryption..."
            aria-label="Optional export passphrase"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={!activeProject}
              onClick={() => triggerDownload(activeProject, 'single', activeProject?.title)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export Current Project
            </button>
            <button
              type="button"
              disabled={allProjects.length === 0}
              onClick={() => triggerDownload(allProjects, 'all', null)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export All ({allProjects.length})
            </button>
          </div>
        </div>

        {/* Import Section */}
        <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="text-xs font-bold text-slate-800">Import / Restore Backup</div>
          <p className="text-[11px] text-slate-500">
            Supports both v2 multi-project vaults and legacy v1 backups. Unrelated saved projects are never wiped.
          </p>
          <label className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
            <Upload className="h-3.5 w-3.5" />
            Choose .glassclause.json File
            <input
              type="file"
              accept=".json,.glassclause.json"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {pendingImportJson && (
            <form onSubmit={handleUnlockPending} className="flex gap-2">
              <input
                type="password"
                value={importPassphrase}
                onChange={(e) => setImportPassphrase(e.target.value)}
                placeholder="Enter backup passphrase..."
                aria-label="Import backup passphrase"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Decrypt
              </button>
            </form>
          )}

          {pendingIncomingProjects && duplicateIds.length > 0 && (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <div className="font-bold">
                Found {duplicateIds.length} duplicate project ID(s). Choose how to merge:
              </div>
              <div className="flex flex-col gap-1.5">
                {[
                  { key: 'copy', label: 'Keep Both as Copy (recommended — safe)' },
                  { key: 'skip', label: 'Skip duplicates (keep existing unchanged)' },
                  { key: 'replace', label: 'Replace only matching project IDs' },
                ].map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2 font-medium">
                    <input
                      type="radio"
                      name="dupStrategy"
                      value={opt.key}
                      checked={duplicateStrategy === opt.key}
                      onChange={() => setDuplicateStrategy(opt.key)}
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleConfirmMerge}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                >
                  Apply Merge
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingIncomingProjects(null);
                    setDuplicateIds([]);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {statusMsg && <p className="mt-3 text-xs font-semibold text-emerald-700">{statusMsg}</p>}
        {errorMsg && <p className="mt-3 text-xs font-semibold text-rose-700">{errorMsg}</p>}
      </div>
    </div>
  );
}
