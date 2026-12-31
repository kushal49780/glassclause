import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  HelpCircle,
  AlertTriangle,
  Copy,
  Check,
  Plus,
  Trash2,
  Pencil,
  ShieldAlert,
  ArrowRight,
  Lock,
} from 'lucide-react';

const BUCKETS = [
  {
    key: 'Confirmed',
    label: 'Confirmed',
    desc: 'Concrete, verified deliverables backed by verbatim client quotes.',
    icon: CheckCircle2,
    border: 'border-emerald-200',
    headerBg: 'bg-emerald-50/80',
    badgeClass: 'bg-emerald-100 text-emerald-800',
  },
  {
    key: 'Excluded',
    label: 'Excluded',
    desc: 'Explicitly out of scope (negations isolated strictly per clause).',
    icon: XCircle,
    border: 'border-rose-200',
    headerBg: 'bg-rose-50/80',
    badgeClass: 'bg-rose-100 text-rose-800',
  },
  {
    key: 'Unclear',
    label: 'Unclear',
    desc: 'Vague wishes, double-negation REVIEW flags, or unrecognized clauses.',
    icon: HelpCircle,
    border: 'border-amber-200',
    headerBg: 'bg-amber-50/80',
    badgeClass: 'bg-amber-100 text-amber-800',
  },
  {
    key: 'Missing (TBC)',
    label: 'Missing (TBC)',
    desc: 'Unstated terms — never guessed or invented by AI.',
    icon: AlertTriangle,
    border: 'border-slate-300',
    headerBg: 'bg-slate-100/90',
    badgeClass: 'bg-slate-200 text-slate-800',
  },
];

function GateChip({ status, needsReview, source }) {
  if (source === 'freelancer' || status === 'FREELANCER_ADDED') {
    return (
      <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 ring-1 ring-amber-300">
        Freelancer Added — Needs Client OK
      </span>
    );
  }
  if (needsReview || status === 'REVIEW') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900 ring-1 ring-amber-300">
        <AlertTriangle className="h-3 w-3" />
        REVIEW
      </span>
    );
  }
  if (status === 'UNCONFIRMED_CHOICE') {
    return (
      <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
        Needs A/B/C Choice
      </span>
    );
  }
  if (status === 'MANUAL') {
    return (
      <span className="inline-flex items-center rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
        Manual Edit
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
      G1–G3 Verified
    </span>
  );
}

export default function Step2ReviewScope({
  items,
  terms,
  maskedText,
  parseMeta,
  cooldownSeconds,
  onEditItem,
  onMoveItem,
  onDeleteItem,
  onAddItem,
  onUpdateTerm,
  onGoOptions,
  onLockRoadmap,
}) {
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newBucket, setNewBucket] = useState('Confirmed');
  const [copiedChecklist, setCopiedChecklist] = useState(false);
  const [showMaskedBrief, setShowMaskedBrief] = useState(true);

  const handleCopyChecklist = async () => {
    const budgetStr =
      terms.budget !== 'TBC' && terms.currency
        ? `${terms.budget} (${terms.currency})`
        : terms.budget;
    const lines = [
      'GLASSCLAUSE — STRUCTURED SCOPE & DELIVERABLES',
      `Budget: ${budgetStr} | Deadline: ${terms.deadline} | Revisions: ${terms.revisions}`,
      '',
    ];
    for (const b of BUCKETS) {
      const bItems = items.filter((i) => i.bucket === b.key);
      lines.push(`${b.label.toUpperCase()} (${bItems.length}):`);
      if (bItems.length === 0) lines.push('- (none)');
      bItems.forEach((i) => {
        const tag = i.source === 'freelancer' ? ' [Freelancer Added — Needs Client OK]' : '';
        lines.push(`- ${i.title}${tag}${i.quote ? ` [Quote: "${i.quote}"]` : ''}`);
      });
      lines.push('');
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedChecklist(true);
      setTimeout(() => setCopiedChecklist(false), 2000);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  const handleAddSubmit = (e) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onAddItem({ title: newTitle.trim(), bucket: newBucket });
    setNewTitle('');
  };

  if (!maskedText?.trim() && items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="text-sm font-medium text-slate-600">
          No brief analyzed yet. Go to <strong>1. Paste Brief</strong> and click{' '}
          <strong>Try Sample Messy Brief</strong> or paste your own message.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Mode + Gate Status + Injection Alerts */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
              parseMeta?.mode === 'live_ai'
                ? 'bg-emerald-100 text-emerald-900 ring-emerald-300'
                : 'bg-amber-100 text-amber-900 ring-amber-300'
            }`}
          >
            {cooldownSeconds > 0
              ? `Offline Fallback (429 · ${cooldownSeconds}s)`
              : parseMeta?.statusBadge?.label || 'Offline Rule Mode'}
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
            G1 Schema &amp; Tokens ✓
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
            G2 Verbatim ({parseMeta?.gateSummary?.g2PassedCount ?? items.length}) ✓
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
            G3 Clause Isolation ✓
          </span>
          {parseMeta?.injectionsBlocked?.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800 ring-1 ring-rose-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              {parseMeta.injectionsBlocked.length} Prompt Injection Blocked
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCopyChecklist}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copiedChecklist ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedChecklist ? 'Copied Checklist!' : 'Copy Brief & Checklist'}
          </button>
          <button
            type="button"
            onClick={onGoOptions}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            3. Options &amp; Reply
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onLockRoadmap}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Lock className="h-3.5 w-3.5" />
            Lock Scope &amp; Build Roadmap
          </button>
        </div>
      </div>

      {/* Blocked Prompt Injection Warning */}
      {parseMeta?.injectionsBlocked?.length > 0 && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-900">
          <div className="font-bold">Gate G1 Prompt Injection Neutralized:</div>
          <ul className="mt-1 list-disc pl-5">
            {parseMeta.injectionsBlocked.map((inj, idx) => (
              <li key={idx} className="font-mono">
                Quarantined: "{inj}"
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Commercial Terms Bar (Editable, TBC highlighted, Currency selector) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { key: 'budget', label: 'Budget' },
          { key: 'currency', label: 'Currency Label', isCurrency: true },
          { key: 'deadline', label: 'Target Deadline' },
          { key: 'revisions', label: 'Revision Rounds' },
        ].map((field) => {
          const val = terms[field.key] ?? (field.isCurrency ? '' : 'TBC');
          const isTbc = !field.isCurrency && val === 'TBC';
          return (
            <div
              key={field.key}
              className={`rounded-xl border p-3.5 shadow-sm ${
                isTbc ? 'border-amber-300 bg-amber-50/50' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {field.label}
                </span>
                {!field.isCurrency && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      isTbc ? 'bg-amber-200 text-amber-900' : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {isTbc ? 'TBC' : 'Stated'}
                  </span>
                )}
              </div>
              {field.isCurrency ? (
                <select
                  aria-label="Currency label"
                  value={val}
                  onChange={(e) => onUpdateTerm('currency', e.target.value)}
                  className="mt-1.5 w-full rounded border border-slate-200 bg-white px-2 py-1 text-sm font-semibold text-slate-900 focus:border-indigo-400 focus:outline-none"
                >
                  <option value="">Unstated (TBC)</option>
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={val}
                  onChange={(e) => onUpdateTerm(field.key, e.target.value)}
                  aria-label={field.label}
                  className="mt-1.5 w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-bold text-slate-900 focus:border-indigo-400 focus:bg-white focus:outline-none"
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Collapsible Masked Original Brief Reference */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Masked Original Brief (Quote Verification Source)
          </span>
          <button
            type="button"
            onClick={() => setShowMaskedBrief((s) => !s)}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            {showMaskedBrief ? 'Hide' : 'Show'}
          </button>
        </div>
        {showMaskedBrief && (
          <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 font-mono text-xs text-slate-700">
            {maskedText}
          </pre>
        )}
      </div>

      {/* Add Manual Scope Item Bar */}
      <form
        onSubmit={handleAddSubmit}
        className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm sm:flex-row sm:items-center"
      >
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add a scope item manually (e.g., Store hours footer, No blog)..."
          aria-label="New scope item title"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
        <select
          value={newBucket}
          onChange={(e) => setNewBucket(e.target.value)}
          aria-label="New scope item bucket"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          {BUCKETS.map((b) => (
            <option key={b.key} value={b.key}>
              {b.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          Add Item
        </button>
      </form>

      {/* 4 Scope Buckets Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {BUCKETS.map((bucket) => {
          const Icon = bucket.icon;
          const bucketItems = items.filter((i) => i.bucket === bucket.key);
          return (
            <div
              key={bucket.key}
              className={`flex flex-col rounded-xl border ${bucket.border} bg-white shadow-sm`}
            >
              <div className={`flex items-center justify-between rounded-t-xl ${bucket.headerBg} px-4 py-3`}>
                <div className="flex items-center gap-2">
                  <Icon className="h-4 w-4 text-slate-800" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{bucket.label}</h3>
                    <p className="text-[11px] text-slate-600">{bucket.desc}</p>
                  </div>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${bucket.badgeClass}`}>
                  {bucketItems.length}
                </span>
              </div>

              <div className="divide-y divide-slate-100 p-3">
                {bucketItems.length === 0 ? (
                  <p className="py-4 text-center text-xs italic text-slate-400">
                    No items in {bucket.label}.
                  </p>
                ) : (
                  bucketItems.map((item) => {
                    const isEditing = editingId === item.id;
                    return (
                      <div key={item.id} className="py-2.5 first:pt-1 last:pb-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            {isEditing ? (
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={editTitle}
                                  onChange={(e) => setEditTitle(e.target.value)}
                                  className="w-full rounded border border-indigo-400 px-2 py-1 text-sm font-semibold focus:outline-none"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    onEditItem(item.id, editTitle.trim() || item.title);
                                    setEditingId(null);
                                  }}
                                  className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white"
                                >
                                  Save
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="break-words text-sm font-semibold text-slate-900">
                                  {item.title}
                                </span>
                                <GateChip
                                  status={item.gateStatus}
                                  needsReview={item.needsReview}
                                  source={item.source}
                                />
                              </div>
                            )}

                            {item.quote && (
                              <p className="mt-1 break-words rounded bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600">
                                Quote: "{item.quote}"
                              </p>
                            )}
                            {item.reviewReason && (
                              <p className="mt-1 text-[11px] font-medium text-amber-800">
                                Human Check: {item.reviewReason}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <select
                              aria-label={`Move ${item.title}`}
                              value={item.bucket}
                              onChange={(e) => onMoveItem(item.id, e.target.value)}
                              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] font-medium text-slate-700"
                            >
                              {BUCKETS.map((b) => (
                                <option key={b.key} value={b.key}>
                                  {b.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              title="Edit title"
                              aria-label={`Edit ${item.title}`}
                              onClick={() => {
                                setEditingId(item.id);
                                setEditTitle(item.title);
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete item"
                              aria-label={`Delete ${item.title}`}
                              onClick={() => onDeleteItem(item.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
