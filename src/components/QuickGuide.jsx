import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const TOUR_STORAGE_KEY = "glassclause_guide_seen_v1";

const GUIDE_STEPS = [
  {
    step: 1,
    tab: "Paste Brief",
    title: "Paste the messy chat",
    action:
      'Paste a client’s WhatsApp, email, or rough notes—or click "Try Sample Messy Brief" to test it. Then press the dark "Mask PII & Review Scope →" button.',
    why: "Phone numbers, emails, UPI IDs, PAN, Aadhaar, and GST numbers are automatically hidden right on your device. Nothing is uploaded anywhere."
  },
  {
    step: 2,
    tab: "Review Scope",
    title: "Sort what’s in, out, and still open",
    action:
      "Check Confirmed, Excluded, Unclear, and Missing (TBC). You can rename items, move them between lists, or fill in the budget, deadline, and revisions anytime.",
    why: "Every line stays tied to the client’s exact words—so nothing gets guessed, forgotten, or slipped in by mistake."
  },
  {
    step: 3,
    tab: "Options & Reply",
    title: "Turn vague asks into clear choices",
    action:
      "Pick an option card (A, B, or C) to build a ready-to-send 1/2/3 message, then copy and send it to your client.",
    why: "Choices stay out of your agreed list until the client picks one—no awkward misunderstandings later."
  },
  {
    step: 4,
    tab: "Build Roadmap",
    title: "Lock the plan & start work",
    action:
      'Lock your agreed list to get a simple 5-step checklist you can tick off as you go. Click "PDF" at the top anytime to save or send the agreement.',
    why: "Anything you and the client left out is skipped automatically, so you only spend time on what you’re paid to do."
  },
  {
    step: 5,
    tab: "Follow-Up Clash",
    title: "Catch late extra requests",
    action:
      'When a client asks for "just one small change" later, paste it here (or try the sample late message) and choose whether to keep your original plan or accept the update.',
    why: "Spots requests that contradict what you already agreed—before unpaid extras eat up your week."
  },
  {
    step: 6,
    tab: "History & Proof",
    title: "Keep safe records of every project",
    action:
      'Open "History" to switch between clients, click "Verify Chain" to confirm your records haven’t changed, or click "Backup" above to save a copy. Want to see how well it handles tricky chats? Check "Proof & Tests".',
    why: "Gives you a clear, unchangeable trail of what was agreed and when—helpful if a project ever goes off track."
  }
];

function readSeen() {
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function saveSeen() {
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, "1");
  } catch {
    // Safe to ignore in restricted browsing windows
  }
}

export default function QuickGuide() {
  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("tour");
  const [showCoach, setShowCoach] = useState(() => !readSeen());
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen]);

  const current = GUIDE_STEPS[stepIndex];
  const progressPct = Math.round(((stepIndex + 1) / GUIDE_STEPS.length) * 100);

  const dismissCoach = () => {
    saveSeen();
    setShowCoach(false);
  };

  const restartTour = () => {
    setStepIndex(0);
    setShowCoach(true);
    setModalOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setModalOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
        title="Open Quick Tour & Guide"
      >
        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
          ?
        </span>
        Guide
      </button>

      {showCoach &&
        !modalOpen &&
        createPortal(
          <aside
            aria-label="Quick guide"
            className="fixed bottom-3 left-3 right-3 z-40 rounded-xl border border-slate-700 bg-slate-900 p-3 text-white shadow-xl sm:left-1/2 sm:right-auto sm:w-full sm:max-w-2xl sm:-translate-x-1/2"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-indigo-500 px-2 py-0.5 text-xs font-semibold">
                  Step {current.step} of {GUIDE_STEPS.length}
                </span>
                <span className="text-xs font-semibold text-emerald-300">{current.tab}</span>
                <span className="text-sm font-semibold text-white">{current.title}</span>
              </div>
              <button
                type="button"
                onClick={dismissCoach}
                className="rounded px-1.5 py-0.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
                aria-label="Close guide bar"
              >
                ×
              </button>
            </div>

            <p className="text-xs text-slate-200 sm:text-sm">{current.action}</p>

            <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-slate-700">
              <div
                className="h-full bg-emerald-400 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("manual");
                    setModalOpen(true);
                  }}
                  className="text-xs font-medium text-indigo-300 underline hover:text-indigo-200"
                >
                  Open Manual
                </button>
                <button
                  type="button"
                  onClick={dismissCoach}
                  className="text-xs text-slate-400 hover:text-slate-200"
                >
                  Skip tour
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={stepIndex === 0}
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="rounded-lg border border-slate-600 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                >
                  Back
                </button>
                {stepIndex < GUIDE_STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setStepIndex((i) => Math.min(GUIDE_STEPS.length - 1, i + 1))}
                    className="rounded-lg bg-indigo-500 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-400"
                  >
                    Next →
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={dismissCoach}
                    className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                  >
                    Got it ✓
                  </button>
                )}
              </div>
            </div>
          </aside>,
          document.body
        )}

      {modalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            onClick={() => setModalOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="GlassClause Quick Guide"
          >
            <div
              className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">GlassClause Guide</h2>
                  <p className="text-xs text-slate-500">
                    Private by design · Works right in your browser · No account needed
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg px-2 py-1 text-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  aria-label="Close guide"
                >
                  ×
                </button>
              </div>

              <div className="flex gap-4 border-b border-slate-100 px-5 pt-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("tour")}
                  className={`border-b-2 pb-2 text-sm font-semibold ${
                    activeTab === "tour"
                      ? "border-indigo-600 text-indigo-600"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Quick Tour
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("manual")}
                  className={`border-b-2 pb-2 text-sm font-semibold ${
                    activeTab === "manual"
                      ? "border-indigo-600 text-indigo-600"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Manual & Privacy
                </button>
              </div>

              <div className="space-y-3 p-5">
                {activeTab === "tour" ? (
                  <>
                    {GUIDE_STEPS.map((item) => (
                      <div
                        key={item.step}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                            {item.step}
                          </span>
                          <span className="text-xs font-semibold text-emerald-700">{item.tab}</span>
                          <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                        </div>
                        <p className="mt-1.5 text-sm text-slate-700">{item.action}</p>
                        <p className="mt-1 text-xs text-slate-500">{item.why}</p>
                      </div>
                    ))}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                      <button
                        type="button"
                        onClick={restartTour}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        Show Bottom Guide Again
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalOpen(false)}
                        className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Done
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-4 text-sm text-slate-700">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                      <p className="font-semibold text-emerald-900">Your client chats stay yours</p>
                      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-emerald-800">
                        <li>Client messages are cleaned right on your screen and never leave your device.</li>
                        <li>Only the safe, name-hidden version is saved in this browser—original pasted text clears when you close the tab.</li>
                        <li>No accounts, no passwords, no monthly fees, and no outside service reading your work.</li>
                      </ul>
                    </div>

                    <div>
                      <h3 className="font-semibold text-slate-900">Everyday Tips</h3>
                      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-slate-600">
                        <li><strong>Hide client or shop names:</strong> On Paste Brief, tap any suggested word—or type a name and click <strong>+ Hide Word</strong>.</li>
                        <li><strong>Long WhatsApp chats:</strong> Tick <strong>Auto-split WhatsApp Timestamps</strong>, or split big threads into smaller parts with <strong>+ Queue Another Message</strong>.</li>
                        <li><strong>Message too long?</strong> If a single paste fills the size bar, break it into two messages and queue the second one.</li>
                        <li><strong>Save a safety copy:</strong> Click <strong>Backup</strong> at the top to download a copy you can bring to another device later.</li>
                        <li><strong>Share a clean summary:</strong> Click <strong>PDF</strong> at the top once your brief is sorted to print or save the agreed list.</li>
                        <li><strong>Browser storage pop-up:</strong> Clicking Allow stops your browser from clearing saved projects when your device runs low on space.</li>
                      </ul>
                    </div>

                    <div>
                      <h3 className="font-semibold text-slate-900">Good to Know</h3>
                      <p className="mt-1 text-xs text-slate-600">
                        Your saved projects live inside this browser only. Opening a different browser, switching devices, or using a private window starts fresh—download a Backup first if you want to take your work with you.
                      </p>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => setModalOpen(false)}
                        className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Close Guide
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}