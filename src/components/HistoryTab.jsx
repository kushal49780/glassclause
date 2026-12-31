import React, { useMemo, useState } from 'react';
import {
  Search,
  ShieldCheck,
  AlertTriangle,
  HardDrive,
  Download,
  Upload,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
  Trash2,
  FolderOpen,
  Sparkles,
  FilePlus2,
  Lock,
  Link2,
} from 'lucide-react';
import { verifyChain } from '../lib/canonicalHash.js';
import { detectPIIInText } from '../lib/piiMasker.js';

const STATUS_FILTERS = ['All', 'Draft', 'Awaiting Choice', 'Locked', 'Clash Found', 'Roadmap Ready'];

const STATUS_STYLES = {
  Draft: 'bg-slate-100 text-slate-700 ring-slate-200',
  'Awaiting Choice': 'bg-amber-100 text-amber-900 ring-amber-300',
  Locked: 'bg-indigo-100 text-indigo-800 ring-indigo-300',
  'Clash Found': 'bg-rose-100 text-rose-800 ring-rose-300',
  'Roadmap Ready': 'bg-emerald-100 text-emerald-800 ring-emerald-300',
};

function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function HistoryTab({
  projects,
  activeProjectId,
  vaultCaps,
  connectedDiskFileName,
  lastDiskBackupAt,
  hasUnsavedDiskChanges,
  onResumeProject,
  onRenameProject,
  onDeleteProject,
  onClearAllProjects,
  onStartBlank,
  onLoadSample,
  onExportSingle,
  onExportAll,
  onOpenBackupModal,
  onConnectDiskVault,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [expandedId, setExpandedId] = useState(null);
  const [editingTitleId, setEditingTitleId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [chainResults, setChainResults] = useState({});

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects
      .filter((p) => {
        if (statusFilter !== 'All' && p.status !== statusFilter) return false;
        if (!q) return true;
        const confirmedText = (p.scopeItems || [])
          .filter((i) => i.bucket === 'Confirmed')
          .map((i) => i.title)
          .join(' ')
          .toLowerCase();
        return (
          String(p.title || '').toLowerCase().includes(q) ||
          String(p.maskedBrief || '').toLowerCase().includes(q) ||
          confirmedText.includes(q)
        );
      })
      .sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));
  }, [projects, searchQuery, statusFilter]);

  const handleVerifyProjectChain = async (project) => {
    const res = await verifyChain(project.changeLog || []);
    setChainResults((prev) => ({ ...prev, [project.projectId]: res }));
  };

  const titlePiiCheck = editingTitleId ? detectPIIInText(draftTitle) : { hasPII: false, types: [] };

  return (
    <div className="space-y-5">
      {/* Storage Durability Banner + Layer B Disk Vault Controls */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div
          className={`flex items-start gap-3 rounded-xl border p-4 shadow-sm ${
            vaultCaps.encryptedPersistenceSupported
              ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          {vaultCaps.encryptedPersistenceSupported ? (
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">
              {vaultCaps.encryptedPersistenceSupported
                ? 'Encrypted local storage active (survives restart)'
                : 'Session-only (RAM fallback) — Export .glassclause.json to keep'}
            </div>
            <p className="mt-0.5 text-xs opacity-90">
              {vaultCaps.encryptedPersistenceSupported
                ? 'IndexedDB schemaVersion v2 with a non-extractable AES-GCM-256 profile key and fresh 12-byte IV per write. Raw unmasked text stays in RAM only.'
                : `Reason: ${vaultCaps.ramFallbackReason || 'storage unavailable'}. Your work stays safe in this tab until you export a backup file.`}
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <HardDrive className="h-4 w-4 text-indigo-600" />
              Permanent Disk Vault Backup
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                hasUnsavedDiskChanges
                  ? 'bg-amber-100 text-amber-900 ring-amber-300'
                  : lastDiskBackupAt
                    ? 'bg-emerald-100 text-emerald-800 ring-emerald-200'
                    : 'bg-slate-100 text-slate-600 ring-slate-200'
              }`}
            >
              {connectedDiskFileName
                ? `Auto-linked: ${connectedDiskFileName}`
                : lastDiskBackupAt
                  ? hasUnsavedDiskChanges
                    ? 'Changes since last backup'
                    : `Backed up ${formatTime(lastDiskBackupAt)}`
                  : 'No disk backup yet'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {vaultCaps.hasFilePicker ? (
              <button
                type="button"
                onClick={onConnectDiskVault}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <Link2 className="h-3.5 w-3.5" />
                {connectedDiskFileName ? 'Reconnect Vault File' : 'Connect Local Vault File'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onExportAll}
              disabled={projects.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-slate-500"
            >
              <Download className="h-3.5 w-3.5" />
              Download Vault Backup
            </button>
            <button
              type="button"
              onClick={onOpenBackupModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <Upload className="h-3.5 w-3.5" />
              Open / Restore Vault
            </button>
          </div>
        </div>
      </div>

      {/* Search, Filter Pills & Bulk Clear */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search project alias, masked brief, or confirmed feature..."
              aria-label="Search saved projects"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportAll}
              disabled={projects.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export All .json
            </button>

            {projects.length > 0 && !confirmClearAll && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear All Local History
              </button>
            )}
            {confirmClearAll && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs">
                <span className="font-semibold text-rose-900">Clear all?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearAllProjects();
                    setConfirmClearAll(false);
                  }}
                  className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded bg-white px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter projects by status">
          {STATUS_FILTERS.map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {status}
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State */}
      {projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm">
          <FolderOpen className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-slate-900">
            No Saved Projects Yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-600">
            Start a blank client brief or load the realistic messy bakery sample to see GlassClause encrypt and track project revisions locally.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={onStartBlank}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              Start Blank Brief
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load Sample Messy Brief
            </button>
          </div>
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          No projects match your search or status filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredProjects.map((project) => {
            const isActive = project.projectId === activeProjectId;
            const isExpanded = expandedId === project.projectId;
            const isEditing = editingTitleId === project.projectId;
            const chainCheck = chainResults[project.projectId] || null;
            const confirmedCount = (project.scopeItems || []).filter((i) => i.bucket === 'Confirmed').length;
            const excludedCount = (project.scopeItems || []).filter((i) => i.bucket === 'Excluded').length;
            const clashCount = (project.clashes || []).length;

            return (
              <div
                key={project.projectId}
                className={`rounded-xl border bg-white p-4 shadow-sm transition ${
                  isActive ? 'border-indigo-400 ring-1 ring-indigo-200' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            value={draftTitle}
                            onChange={(e) => setDraftTitle(e.target.value)}
                            aria-label="Edit project alias"
                            className="min-w-[200px] flex-1 rounded-lg border border-indigo-400 px-2.5 py-1 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const cleaned = draftTitle.trim() || project.title;
                              onRenameProject(project.projectId, cleaned);
                              setEditingTitleId(null);
                            }}
                            className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            Save Alias
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTitleId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                        {titlePiiCheck.hasPII && (
                          <div className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            <AlertTriangle className="h-3 w-3" />
                            Warning: Title contains possible {titlePiiCheck.types.join(', ')}. Use a safe alias instead.
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTitleId(project.projectId);
                            setDraftTitle(project.title);
                          }}
                          title="Click to rename safe alias"
                          className="text-left text-base font-bold text-slate-900 hover:text-indigo-700 focus:outline-none focus:underline"
                        >
                          {project.title}
                        </button>
                        {isActive && (
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-indigo-700 ring-1 ring-indigo-200">
                            Open
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${
                            STATUS_STYLES[project.status] || STATUS_STYLES.Draft
                          }`}
                        >
                          {project.status}
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                          v{project.currentVersion || 0}
                        </span>
                      </div>
                    )}

                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>Updated: {formatTime(project.updatedAt)}</span>
                      <span>{confirmedCount} Confirmed</span>
                      <span>{excludedCount} Excluded</span>
                      {clashCount > 0 && (
                        <span className="font-semibold text-rose-700">{clashCount} Clash(es)</span>
                      )}
                      {project.currentHash && (
                        <span className="font-mono text-[11px]">
                          head: {project.currentHash.slice(0, 10)}…
                        </span>
                      )}
                    </div>

                    {chainCheck && (
                      <div
                        className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 ${
                          chainCheck.valid
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : 'bg-rose-50 text-rose-800 ring-rose-300'
                        }`}
                      >
                        {chainCheck.valid ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {chainCheck.empty
                              ? 'Chain empty (lock scope to sign v1)'
                              : `Chain Verified ✓ (${chainCheck.checkedCount} revision link(s))`}
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3.5 w-3.5" />
                            Tamper Alert: {chainCheck.errors[0]?.reason}
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onResumeProject(project.projectId)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-500"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Resume
                    </button>
                    <button
                      type="button"
                      onClick={() => handleVerifyProjectChain(project)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Verify Chain
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportSingle(project)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export .json
                    </button>

                    {confirmDeleteId === project.projectId ? (
                      <div className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteProject(project.projectId);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded bg-white px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-200"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(project.projectId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : project.projectId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      Timeline ({(project.interactions || []).length})
                      {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Expandable Interaction Timeline */}
                {isExpanded && (
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                      Chronological Interaction Timeline (Masked &amp; Hash-Linked)
                    </div>
                    {(project.interactions || []).length === 0 ? (
                      <p className="text-xs italic text-slate-400">No recorded interactions yet.</p>
                    ) : (
                      <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                        {project.interactions.map((ev) => (
                          <div
                            key={ev.id}
                            className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600 ring-1 ring-slate-200">
                                  {ev.type}
                                </span>
                                {ev.summary}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {formatTime(ev.timestamp)}
                              </span>
                            </div>
                            {(ev.hash || ev.parentHash) && (
                              <div className="mt-1 font-mono text-[10px] text-slate-500">
                                v{ev.version ?? 0} · hash: {ev.hash ? `${ev.hash.slice(0, 14)}…` : '—'} · parent: {ev.parentHash ? `${ev.parentHash.slice(0, 14)}…` : 'genesis'}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
