import React, { useState } from 'react';
import {
  AlertOctagon,
  GitCompare,
  Sparkles,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { SAMPLE_LATE_CLASH } from '../lib/samples.js';

export default function Step5FollowUpClash({
  items,
  revisions,
  lastReconcile,
  onRunReconcile,
  onResolveClash,
  onGoRoadmap,
}) {
  const [replyText, setReplyText] = useState('');

  const handleSimulateClash = () => {
    setReplyText(SAMPLE_LATE_CLASH);
    onRunReconcile(SAMPLE_LATE_CLASH);
  };

  const handleAnalyzeReply = (e) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    onRunReconcile(replyText);
  };

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
        First parse a brief on <strong>1. Paste Brief</strong> (or load a sample), then paste any follow-up client reply here to check for scope clashes and update the RFC-8785 revision chain.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Input Panel + 1-Click Simulate Clash */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Late Client Reply &amp; Clash Detector
            </h2>
            <p className="text-xs text-slate-600">
              Re-runs PII masking + parser + Gates G1–G3, diffs against prior scope, flags contradictions, and updates the SHA-256 revision chain.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSimulateClash}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Simulate Late Clash Reply
          </button>
        </div>

        <form onSubmit={handleAnalyzeReply} className="mt-4 space-y-3">
          <textarea
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            rows={4}
            placeholder='Paste a follow-up client message (e.g., "Also add a free customer login" or "Budget is ₹30,000, launch in 2 weeks, 2 revisions")...'
            className="w-full rounded-lg border border-slate-300 bg-slate-50/50 p-3 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
              <ShieldCheck className="h-4 w-4" />
              Incoming reply is PII-masked in RAM before reconciliation
            </span>
            <button
              type="submit"
              disabled={!replyText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <GitCompare className="h-4 w-4" />
              Check Clashes &amp; Reconcile
            </button>
          </div>
        </form>
      </div>

      {/* Reconciliation Results */}
      {lastReconcile && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Masked Incoming Reply
            </div>
            <p className="mt-1 rounded bg-slate-50 p-2.5 font-mono text-xs text-slate-700">
              {lastReconcile.maskedReply}
            </p>
            <div className="mt-2 text-xs font-semibold text-slate-800">
              Diff Summary: {lastReconcile.reconciled.summary}
            </div>
          </div>

          {/* CLASH Cards */}
          {lastReconcile.reconciled.clashes.length > 0 && (
            <div className="space-y-3">
              {lastReconcile.reconciled.clashes.map((clash) => (
                <div
                  key={clash.id}
                  className={`rounded-xl border-2 p-4 shadow-sm ${
                    clash.resolution === 'pending'
                      ? 'border-rose-400 bg-rose-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="flex items-start gap-2.5">
                      <AlertOctagon
                        className={`mt-0.5 h-5 w-5 shrink-0 ${
                          clash.resolution === 'pending' ? 'text-rose-600' : 'text-slate-500'
                        }`}
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                            CLASH
                          </span>
                          <span className="text-xs font-semibold text-slate-700">
                            {clash.resolution === 'pending'
                              ? 'Pending Decision'
                              : clash.resolution === 'keep_excluded'
                                ? 'Resolved: Kept Excluded'
                                : 'Resolved: Accepted Scope Change'}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-slate-900">
                          {clash.reason}
                        </p>
                      </div>
                    </div>

                    {clash.resolution === 'pending' && (
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onResolveClash(clash.id, 'keep_excluded')}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                          Keep Excluded
                        </button>
                        <button
                          type="button"
                          onClick={() => onResolveClash(clash.id, 'accept_change')}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Accept Scope Change &amp; Revise
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onGoRoadmap}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              View Auto-Revised Build Roadmap
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* RFC-8785 Hash Revision Chain */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900">
          Tamper-Evident Revision Chain (RFC-8785 + SHA-256)
        </h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Every locked scope &amp; late reply revision recursively canonicalizes keys per RFC-8785 and links via <code className="font-mono">parentHash</code>.
        </p>

        {revisions.length === 0 ? (
          <p className="mt-3 text-xs italic text-slate-400">
            No revisions locked yet. Lock scope on Step 2/3/4 or resolve a reply above to record v1.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {revisions.map((rev) => (
              <div
                key={rev.version}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    Version v{rev.version} — {rev.summary}
                  </span>
                  <span className="text-slate-500">{rev.timestamp}</span>
                </div>
                <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-slate-600">
                  <div>hash: {rev.hash}</div>
                  <div>parentHash: {rev.parentHash || 'genesis'}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
