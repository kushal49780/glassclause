import React, { useState } from 'react';
import {
  Lock,
  CheckSquare,
  Square,
  Copy,
  Check,
  Plus,
  AlertOctagon,
  History,
  Ban,
  Printer,
} from 'lucide-react';
import { formatBuildSpecText } from '../lib/buildRoadmap.js';
import { checkFeatureClash } from '../lib/reconcile.js';

export default function Step4BuildRoadmap({
  isLocked,
  roadmap,
  items,
  onLockNow,
  onLockSampleDemo,
  onToggleTask,
  onAddFeatureOrEdit,
  onPrintAgreement,
}) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newFeatureText, setNewFeatureText] = useState('');
  const [pendingClash, setPendingClash] = useState(null);
  const [copiedSpec, setCopiedSpec] = useState(false);
  const [includeRoadmapInPdf, setIncludeRoadmapInPdf] = useState(true);

  if (!isLocked || !roadmap) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <Lock className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="mt-3 text-lg font-bold text-slate-900">
          Internal Build Roadmap Unlocks After Scope Lock
        </h2>
        <p className="mx-auto mt-1 max-w-lg text-sm text-slate-600">
          Lock your clarified scope to generate a 5-stage deterministic product-making roadmap (100% offline, omitting client-excluded items automatically).
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={onLockNow}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Lock className="h-4 w-4" />
            Lock Current Scope &amp; Generate Roadmap
          </button>
          <button
            type="button"
            onClick={onLockSampleDemo}
            className="inline-flex items-center gap-2 rounded-lg border border-indigo-300 bg-indigo-50 px-5 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Load &amp; Lock Sample Bakery Demo
          </button>
        </div>
      </div>
    );
  }

  const handleProposeFeature = (e) => {
    e.preventDefault();
    const cleaned = newFeatureText.trim();
    if (!cleaned) return;

    const clashCheck = checkFeatureClash(cleaned, items);
    if (clashCheck.hasClash) {
      setPendingClash({
        featureTitle: cleaned,
        ...clashCheck,
      });
      return;
    }

    onAddFeatureOrEdit(cleaned, false);
    setNewFeatureText('');
    setShowAddForm(false);
    setPendingClash(null);
  };

  const handleCopySpec = async () => {
    try {
      await navigator.clipboard.writeText(formatBuildSpecText(roadmap));
      setCopiedSpec(true);
      setTimeout(() => setCopiedSpec(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-5">
      {/* Internal Build Roadmap Header + Separation Stamp */}
      <div className="rounded-xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 via-white to-emerald-50 p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-200 px-3 py-0.5 text-xs font-bold text-amber-950">
              {roadmap.title}
            </div>
            <p className="mt-2 text-xs font-medium text-slate-700">
              {roadmap.disclaimer}
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600">
              <span className="rounded bg-white px-2 py-0.5 font-semibold ring-1 ring-slate-200">
                Budget: {roadmap.terms.budget}
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-semibold ring-1 ring-slate-200">
                Deadline: {roadmap.terms.deadline}
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-semibold ring-1 ring-slate-200">
                Revisions: {roadmap.terms.revisions}
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-slate-200">
                Hash: {roadmap.currentHash ? `${roadmap.currentHash.slice(0, 12)}…` : 'pending'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
            >
              <Plus className="h-3.5 w-3.5" />
              + Add Feature / Edit Scope
            </button>
            <button
              type="button"
              onClick={handleCopySpec}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              {copiedSpec ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedSpec ? 'Copied Build Spec!' : 'Copy Build Spec'}
            </button>
            <button
              type="button"
              onClick={() => onPrintAgreement(includeRoadmapInPdf)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Agreement PDF
            </button>
          </div>
        </div>

        {/* Progress Bar + PDF toggle */}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1">
            <div className="mb-1 flex justify-between text-xs font-semibold text-slate-700">
              <span>Build Completion Progress</span>
              <span>
                {roadmap.progress.completed} / {roadmap.progress.total} tasks ({roadmap.progress.percent}%)
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${roadmap.progress.percent}%` }}
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={includeRoadmapInPdf}
              onChange={(e) => setIncludeRoadmapInPdf(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            Include Internal Roadmap in PDF Print
          </label>
        </div>
      </div>

      {/* Auto-Revision Add Feature / Edit Scope Drawer */}
      {showAddForm && (
        <div className="rounded-xl border border-indigo-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900">
            Auto-Revising Scope Update (Checks Exclusions &amp; Bumps v{roadmap.version} → v{roadmap.version + 1})
          </h3>
          <form onSubmit={handleProposeFeature} className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newFeatureText}
              onChange={(e) => {
                setNewFeatureText(e.target.value);
                setPendingClash(null);
              }}
              placeholder='Try adding "Customer login" to trigger CLASH check, or "Instagram feed"'
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Check &amp; Auto-Revise Roadmap
            </button>
          </form>

          {pendingClash && (
            <div className="mt-3 rounded-lg border border-rose-300 bg-rose-50 p-3.5">
              <div className="flex items-start gap-2 text-rose-900">
                <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                <div>
                  <div className="text-sm font-bold">CLASH Detected Against Excluded Scope!</div>
                  <p className="mt-0.5 text-xs">{pendingClash.message}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingClash(null);
                        setNewFeatureText('');
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel (Keep Excluded)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onAddFeatureOrEdit(pendingClash.featureTitle, true);
                        setPendingClash(null);
                        setNewFeatureText('');
                        setShowAddForm(false);
                      }}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      Override as Approved Scope Change &amp; Bump to v{roadmap.version + 1}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5 Stages */}
      <div className="space-y-4">
        {roadmap.stages.map((stage) => (
          <div
            key={stage.key}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{stage.title}</h3>
                <p className="text-xs text-slate-500">{stage.subtitle}</p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {stage.tasks.filter((t) => t.checked).length} / {stage.tasks.length} done
              </span>
            </div>

            {stage.skipped?.length > 0 && (
              <div className="mb-3 space-y-1.5">
                {stage.skipped.map((sk) => (
                  <div
                    key={sk.id}
                    className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
                  >
                    <Ban className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span>{sk.label}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              {stage.tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className={`flex w-full items-start gap-2.5 rounded-lg border p-2.5 text-left text-sm transition ${
                    task.checked
                      ? 'border-emerald-200 bg-emerald-50/50 text-slate-500 line-through'
                      : 'border-slate-200 bg-slate-50/40 text-slate-800 hover:bg-white'
                  }`}
                >
                  {task.checked ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span>{task.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Change Log & Parent Hash Chain */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
          <History className="h-4 w-4" />
          Auto-Revision Change Log (RFC-8785 SHA-256 Chain)
        </div>
        <div className="space-y-2">
          {roadmap.changelog.map((entry) => (
            <div
              key={entry.version}
              className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
                <span>
                  v{entry.version} — {entry.summary}
                </span>
                <span className="text-[11px] font-normal text-slate-500">
                  {entry.timestamp}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500">
                hash: {entry.hash} | parentHash: {entry.parentHash || 'genesis'}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
