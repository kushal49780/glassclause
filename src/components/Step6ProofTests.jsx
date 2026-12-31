import React, { useState } from 'react';
import {
  Play,
  CheckCircle2,
  XCircle,
  Zap,
  ShieldCheck,
  FileCode2,
} from 'lucide-react';
import { runAllStressCases, runHttp429FallbackSimulation } from '../lib/stressRunner.js';
import { canonicalize, hashCanonicalSync } from '../lib/canonicalHash.js';
import { SAMPLE_ENGLISH_MESSY } from '../lib/samples.js';

export default function Step6ProofTests({ items, terms, selectedOptions, currentVersion }) {
  const [results, setResults] = useState(() => runAllStressCases());
  const [fallbackSim, setFallbackSim] = useState(null);
  const [simLoading, setSimLoading] = useState(false);

  const passedCount = results.filter((r) => r.pass).length;

  const handleRunAll = () => {
    setResults(runAllStressCases());
  };

  const handleSimulate429 = async () => {
    setSimLoading(true);
    const out = await runHttp429FallbackSimulation(SAMPLE_ENGLISH_MESSY);
    setFallbackSim(out);
    setSimLoading(false);
  };

  const canonicalSnapshot = {
    version: currentVersion || 1,
    terms,
    selectedOptions,
    items: items.map((i) => ({ id: i.id, title: i.title, bucket: i.bucket, quote: i.quote })),
  };
  const { canonicalJson, hash } = hashCanonicalSync(canonicalSnapshot);

  return (
    <div className="space-y-6">
      {/* Top Scoreboard + Actions */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              15-Case Synthetic Stress Corpus &amp; Offline Fallback Proof
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            9 Core English + 6 Hinglish &amp; security edge cases executed live in your browser using the exact same functions tested by Vitest.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              passedCount === results.length
                ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300'
                : 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
            }`}
          >
            {passedCount} / {results.length} Passed
          </span>
          <button
            type="button"
            onClick={handleRunAll}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Play className="h-3.5 w-3.5" />
            Re-Run 15 Tests
          </button>
          <button
            type="button"
            onClick={handleSimulate429}
            disabled={simLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <Zap className="h-3.5 w-3.5 text-amber-700" />
            {simLoading ? 'Simulating...' : 'Simulate HTTP 429 Fallback'}
          </button>
        </div>
      </div>

      {/* HTTP 429 Simulation Output */}
      {fallbackSim && (
        <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-200 px-3 py-1 text-xs font-bold text-amber-950">
              {fallbackSim.statusBadge?.label}
            </span>
            <span className="text-xs font-medium text-amber-900">
              Mode: <code className="font-mono">{fallbackSim.mode}</code> •{' '}
              {fallbackSim.items.filter((i) => i.bucket === 'Confirmed').length} Confirmed,{' '}
              {fallbackSim.items.filter((i) => i.bucket === 'Excluded').length} Excluded,{' '}
              Terms kept TBC
            </span>
          </div>
          <p className="mt-2 text-xs text-amber-900">{fallbackSim.statusBadge?.detail}</p>
        </div>
      )}

      {/* 15 Stress Cases Table */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {results.map((res) => (
          <div
            key={res.id}
            className={`rounded-xl border p-4 shadow-sm ${
              res.pass ? 'border-emerald-200 bg-white' : 'border-rose-300 bg-rose-50'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                {res.pass ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                  {res.id}
                </span>
                <span className="text-xs font-semibold text-slate-500">{res.group}</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">{res.durationMs} ms</span>
            </div>

            <h3 className="mt-1.5 text-sm font-bold text-slate-900">{res.title}</h3>
            <p className="mt-1 line-clamp-2 rounded bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600">
              {res.input}
            </p>
            <p className="mt-1.5 text-xs font-medium text-emerald-800">
              {res.summary}
            </p>
          </div>
        ))}
      </div>

      {/* Live RFC-8785 Canonical JSON Inspector */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-2 flex items-center gap-2">
          <FileCode2 className="h-4 w-4 text-indigo-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Live RFC-8785 Canonical JSON &amp; SHA-256 Digest
          </h3>
        </div>
        <div className="mb-2 font-mono text-xs text-indigo-700">SHA-256: {hash}</div>
        <pre className="max-h-40 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-emerald-300">
          {canonicalJson}
        </pre>
      </div>
    </div>
  );
}
