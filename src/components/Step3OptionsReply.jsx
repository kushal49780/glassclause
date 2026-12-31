import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Check,
  Lock,
  MessageSquare,
  Mail,
  AlertTriangle,
  SlidersHorizontal,
} from 'lucide-react';
import { generateClientReply } from '../lib/optionTemplates.js';

export default function Step3OptionsReply({
  items,
  terms,
  optionCards,
  selectedOptions,
  onSelectOption,
  onLockRoadmap,
}) {
  const [channel, setChannel] = useState('whatsapp');
  const [copiedReply, setCopiedReply] = useState(false);

  const replyText = generateClientReply({
    items,
    terms,
    optionCards,
    selectedOptions,
    channel,
  });

  const handleCopyReply = async () => {
    try {
      await navigator.clipboard.writeText(replyText);
      setCopiedReply(true);
      setTimeout(() => setCopiedReply(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left 7 cols: Zero-Prompt A/B/C Option Cards */}
      <div className="space-y-4 lg:col-span-7">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-bold text-slate-900">
                Zero-Prompt A/B/C Clarification Cards
              </h2>
            </div>
            <span className="text-xs font-medium text-slate-500">
              {optionCards.length} category card(s) detected
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Unselected cards remain stamped <strong>&ldquo;Unconfirmed — Client to Choose&rdquo;</strong> and never sneak into Confirmed scope or pricing.
          </p>
        </div>

        {optionCards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            No vague requests detected in the current brief. You can jump straight to copying your reply or locking the Build Roadmap.
          </div>
        ) : (
          optionCards.map((card) => {
            const chosenKey = selectedOptions[card.id] || null;
            return (
              <div
                key={card.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{card.title}</h3>
                    <p className="mt-0.5 text-xs text-slate-600">{card.promptQuestion}</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Triggered by: <span className="font-mono">"{card.matchedTrigger}"</span>
                    </p>
                  </div>
                  {chosenKey ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Selected: Option {chosenKey}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900 ring-1 ring-amber-300">
                      Unconfirmed — Client to Choose
                    </span>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5">
                  {card.choices.map((choice) => {
                    const isSelected = chosenKey === choice.key;
                    return (
                      <button
                        key={choice.key}
                        type="button"
                        onClick={() => onSelectOption(card.id, isSelected ? null : choice.key)}
                        className={`w-full rounded-lg border p-3 text-left transition ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                            : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-slate-900">
                            {choice.label}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-white text-slate-500 ring-1 ring-slate-200'
                            }`}
                          >
                            {isSelected ? 'Confirmed Pick' : 'Choose'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">{choice.summary}</p>
                        {choice.excludedWarning && (
                          <div className="mt-2 inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200">
                            <AlertTriangle className="h-3 w-3" />
                            {choice.excludedWarning}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Right 5 cols: 1/2/3 Client Reply Generator */}
      <div className="space-y-4 lg:col-span-5">
        <div className="sticky top-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                1/2/3 Client Reply Generator
              </h2>
              <p className="text-xs text-slate-500">
                Synced live with open A/B/C cards &amp; missing TBC terms. Zero client login required.
              </p>
            </div>
          </div>

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => setChannel('whatsapp')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                channel === 'whatsapp'
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              WhatsApp Format
            </button>
            <button
              type="button"
              onClick={() => setChannel('email')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                channel === 'email'
                  ? 'bg-indigo-600 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Email Format
            </button>
          </div>

          <textarea
            readOnly
            value={replyText}
            rows={15}
            className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 focus:outline-none"
          />

          <div className="mt-3 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleCopyReply}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              {copiedReply ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copiedReply ? 'Copied 1/2/3 Reply!' : 'Copy 1/2/3 Reply'}
            </button>

            <button
              type="button"
              onClick={onLockRoadmap}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
            >
              <Lock className="h-4 w-4" />
              Lock Scope &amp; Generate Build Roadmap
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
