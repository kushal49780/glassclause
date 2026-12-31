import React, { useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  ArrowRight,
  EyeOff,
  Eye,
  Lock,
  MessageSquareText,
  Plus,
  ListPlus,
  Trash2,
  Play,
  AlertTriangle,
} from 'lucide-react';
import { SAMPLE_ENGLISH_MESSY, SAMPLE_HINGLISH } from '../lib/samples.js';
import {
  MAX_MESSAGE_BYTES,
  validateMessageSize,
  splitWhatsAppMessages,
  detectPIIInText,
} from '../lib/piiMasker.js';

const TOKEN_SPLIT_RE = /(\[(?:GSTIN|PAN|AADHAAR|PHONE|EMAIL|UPI|HIDDEN)_\d+\])/g;
const IS_TOKEN_RE = /^\[(?:GSTIN|PAN|AADHAAR|PHONE|EMAIL|UPI|HIDDEN)_\d+\]$/;

function MaskedTextPreview({ maskedText }) {
  if (!maskedText) {
    return (
      <p className="text-sm italic text-slate-400">
        Masked output appears here live as soon as you paste or load a brief...
      </p>
    );
  }
  const parts = maskedText.split(TOKEN_SPLIT_RE);
  return (
    <div className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-700">
      {parts.map((part, idx) =>
        IS_TOKEN_RE.test(part) ? (
          <span
            key={idx}
            className="mx-0.5 inline-block rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-300"
          >
            {part}
          </span>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </div>
  );
}

export default function Step1PasteBrief({
  projectTitle,
  onChangeProjectTitle,
  rawInput,
  onChangeRawInput,
  maskResult,
  persistedMaskedBrief,
  tokenCounters,
  customWords,
  onToggleCustomWord,
  pendingQueue,
  onAddToQueue,
  onRemoveFromQueue,
  onProcessQueue,
  autoSplitWhatsApp,
  onToggleAutoSplit,
  onAnalyzeAndGo,
  onLoadSample,
  onLockSampleDemo,
  isAnalyzing,
}) {
  const [newWordInput, setNewWordInput] = useState('');
  const [queueError, setQueueError] = useState('');

  const sizeInfo = validateMessageSize(rawInput);
  const titlePii = detectPIIInText(projectTitle);

  const handleAddCustomWord = (e) => {
    e.preventDefault();
    const cleaned = newWordInput.trim();
    if (cleaned.length >= 2) {
      if (!customWords.some((w) => w.toLowerCase() === cleaned.toLowerCase())) {
        onToggleCustomWord(cleaned);
      }
      setNewWordInput('');
    }
  };

  const handleQueueCurrent = () => {
    setQueueError('');
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    if (!sizeInfo.ok) {
      setQueueError(sizeInfo.error);
      return;
    }

    if (autoSplitWhatsApp) {
      const splitMsgs = splitWhatsAppMessages(trimmed);
      for (const msg of splitMsgs) {
        const msgCheck = validateMessageSize(msg);
        if (!msgCheck.ok) {
          setQueueError(msgCheck.error);
          return;
        }
      }
      onAddToQueue(splitMsgs);
    } else {
      onAddToQueue([trimmed]);
    }
    onChangeRawInput('');
  };

  const handleAnalyzeClick = () => {
    setQueueError('');
    if (!sizeInfo.ok) {
      setQueueError(sizeInfo.error);
      return;
    }
    if (autoSplitWhatsApp && rawInput.trim()) {
      const splitMsgs = splitWhatsAppMessages(rawInput);
      if (splitMsgs.length > 1) {
        onProcessQueue(splitMsgs);
        return;
      }
    }
    onAnalyzeAndGo();
  };

  const allChips = Array.from(
    new Set([...customWords, ...(maskResult?.candidateWords || [])])
  );

  const previewText = maskResult?.maskedText || persistedMaskedBrief || '';

  return (
    <div className="space-y-5">
      {/* 1-Click Judge Shortcuts */}
      <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-sky-50 p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-700">
              <Sparkles className="h-3.5 w-3.5" />
              1-Click Judge Demo Shortcuts
            </div>
            <p className="mt-0.5 text-sm text-slate-600">
              Test PII masking, deterministic gates, A/B/C cards, and the Build Roadmap in under 60 seconds — zero API keys needed.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onLoadSample(SAMPLE_ENGLISH_MESSY, 'Bakery Website Brief')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              Try Sample Messy Brief
            </button>
            <button
              type="button"
              onClick={() => onLoadSample(SAMPLE_HINGLISH, 'Cafe Hinglish Brief')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 shadow-sm transition hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              Try Hinglish Sample
            </button>
            <button
              type="button"
              onClick={onLockSampleDemo}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock Sample &amp; View Build Roadmap
            </button>
          </div>
        </div>
      </div>

      {/* Safe Project Alias Bar */}
      <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <label htmlFor="project-alias" className="shrink-0 text-xs font-bold uppercase tracking-wider text-slate-600">
            Project Alias
          </label>
          <input
            id="project-alias"
            type="text"
            value={projectTitle}
            onChange={(e) => onChangeProjectTitle(e.target.value)}
            placeholder="Safe alias (e.g., Bakery Website Brief — avoid phone/email/UPI)"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
        {titlePii.hasPII ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900 ring-1 ring-amber-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            Contains {titlePii.types.join(', ')} — remove PII from title
          </span>
        ) : (
          <span className="shrink-0 text-[11px] font-medium text-emerald-700">
            PII-free alias ✓
          </span>
        )}
      </div>

      {/* Main Two-Column Paste + Live RAM PII Masker */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left: Raw Brief Input + Queue */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Paste Client Brief (WhatsApp / Email / Notes)
              </h2>
              <p className="text-xs text-slate-500">
                Multi-paragraph briefs stay 1 single message by default. Raw text stays strictly in RAM.
              </p>
            </div>
            {rawInput && (
              <button
                type="button"
                onClick={() => {
                  onChangeRawInput('');
                  setQueueError('');
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Clear
              </button>
            )}
          </div>

          <textarea
            value={rawInput}
            onChange={(e) => {
              onChangeRawInput(e.target.value);
              setQueueError('');
            }}
            rows={9}
            aria-label="Client brief text"
            placeholder={`Paste any messy client chat here...\n\nExample:\n[12/04/2026, 9:41 AM] Client: Need a modern website with menu and contact form. No login. Budget is ₹25,000. Call +91 98765 43210 or mail owner@shop.in`}
            className="w-full flex-1 rounded-lg border border-slate-300 bg-slate-50/50 p-3 font-sans text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2 font-medium text-slate-600">
              <input
                type="checkbox"
                checked={autoSplitWhatsApp}
                onChange={(e) => onToggleAutoSplit(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Auto-split WhatsApp Timestamps
            </label>
            <span
              className={`font-mono text-[11px] font-semibold ${
                sizeInfo.ok ? 'text-slate-500' : 'text-rose-700'
              }`}
            >
              {sizeInfo.bytes.toLocaleString()} / {MAX_MESSAGE_BYTES.toLocaleString()} bytes (16 KB cap)
            </span>
          </div>

          {(!sizeInfo.ok || queueError) && (
            <div className="mt-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              {queueError || sizeInfo.error}
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!rawInput.trim() || !sizeInfo.ok || isAnalyzing}
              onClick={handleQueueCurrent}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <ListPlus className="h-3.5 w-3.5" />
              + Queue Another Message
            </button>

            <button
              type="button"
              disabled={!rawInput.trim() || !sizeInfo.ok || isAnalyzing}
              onClick={handleAnalyzeClick}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-slate-500"
            >
              {isAnalyzing ? 'Verifying Gates...' : 'Mask PII & Review Scope'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {/* Pending Rapid-Message Queue */}
          {pendingQueue.length > 0 && (
            <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-900">
                  Queued Messages ({pendingQueue.length}) — RAM Only
                </span>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => onProcessQueue()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Play className="h-3 w-3" />
                  Process Queue Sequentially
                </button>
              </div>
              <div className="space-y-1.5">
                {pendingQueue.map((msg, idx) => (
                  <div
                    key={idx}
                    className="flex items-start justify-between gap-2 rounded-lg border border-indigo-100 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-slate-700">
                      #{idx + 1}: {msg}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveFromQueue(idx)}
                      aria-label={`Remove queued message ${idx + 1}`}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Live Local RAM PII Masking Preview */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Live In-RAM PII Sanitizer
                </h2>
                <p className="text-xs text-slate-500">
                  Order: GSTIN → PAN → Aadhaar → Phone → Email → UPI → Custom Words
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                {maskResult?.stats?.totalMasked || 0} Masked Now
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                {maskResult?.stats?.strippedHeadersCount || 0} Headers Stripped
              </span>
            </div>
          </div>

          <div className="min-h-[170px] flex-1 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <MaskedTextPreview maskedText={previewText} />
          </div>

          {/* Project-Scoped Token Counters */}
          {tokenCounters && Object.values(tokenCounters).some((n) => n > 0) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
              <span className="font-semibold text-slate-500">Project Counters:</span>
              {Object.entries(tokenCounters)
                .filter(([, count]) => count > 0)
                .map(([type, count]) => (
                  <span
                    key={type}
                    className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-700"
                  >
                    {type}: {count}
                  </span>
                ))}
            </div>
          )}

          {/* Detected PII Tokens */}
          {maskResult?.tokens?.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500">Tokens:</span>
              {maskResult.tokens.map((tok) => (
                <span
                  key={tok.token}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200"
                >
                  {tok.token}
                  <span className="font-sans font-normal text-emerald-600">
                    ({tok.type})
                  </span>
                </span>
              ))}
            </div>
          )}

          {/* Tappable Custom Sensitive Word Chips */}
          <div className="mt-4 border-t border-slate-100 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Tap Word Chips to Hide/Unhide Sensitive Brand or Client Names:
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {allChips.length === 0 ? (
                <span className="text-xs text-slate-400">
                  Detected client names / proper nouns will appear here as tappable chips.
                </span>
              ) : (
                allChips.map((word) => {
                  const isHidden = customWords.some(
                    (w) => w.toLowerCase() === word.toLowerCase()
                  );
                  return (
                    <button
                      key={word}
                      type="button"
                      onClick={() => onToggleCustomWord(word)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                        isHidden
                          ? 'bg-slate-900 text-white ring-1 ring-slate-900'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {isHidden ? (
                        <EyeOff className="h-3 w-3 text-amber-300" />
                      ) : (
                        <Eye className="h-3 w-3 text-slate-500" />
                      )}
                      {word}
                    </button>
                  );
                })
              )}
            </div>

            <form onSubmit={handleAddCustomWord} className="mt-2.5 flex gap-2">
              <input
                type="text"
                value={newWordInput}
                onChange={(e) => setNewWordInput(e.target.value)}
                placeholder="Hide another sensitive word (e.g., SweetCrumb)..."
                aria-label="Custom sensitive word to hide"
                className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Hide Word
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
