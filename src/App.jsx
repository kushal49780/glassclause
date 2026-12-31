import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Shield,
  ShieldCheck,
  Printer,
  Archive,
  RotateCcw,
  Plus,
  AlertTriangle,
  CheckCircle2,
  X,
  History,
  Lock,
} from 'lucide-react';

import {
  maskPII,
  deriveSafeProjectTitle,
  EMPTY_TOKEN_COUNTERS,
  validateMessageSize,
} from './lib/piiMasker.js';
import { parseBrief } from './lib/ruleParser.js';
import { detectApplicableOptionCards } from './lib/optionTemplates.js';
import { generateBuildRoadmap } from './lib/buildRoadmap.js';
import {
  checkFeatureClash,
  reconcileReply,
  resolveClashInState,
} from './lib/reconcile.js';
import { buildRevisionEntry, hashCanonicalSync } from './lib/canonicalHash.js';
import {
  getVaultCapabilities,
  requestPersistentStorageSilently,
  computeProjectStatus,
  createEmptyProject,
  buildSafeBackupFilename,
  mergeImportedProjects,
  subscribeToCrossTabSync,
  loadAllProjectsFromVault,
  loadProjectFromVault,
  saveProjectToVault,
  deleteProjectFromVault,
  clearAllProjectsFromVault,
  saveMetaValue,
  exportGlassClauseVault,
  connectLocalVaultFile,
  writeConnectedVaultFile,
} from './lib/vault.js';
import { triggerAgreementPrint } from './lib/exportPdf.js';
import { SAMPLE_ENGLISH_MESSY } from './lib/samples.js';

import ErrorBoundary from './components/ErrorBoundary.jsx';
import Step1PasteBrief from './components/Step1PasteBrief.jsx';
import Step2ReviewScope from './components/Step2ReviewScope.jsx';
import Step3OptionsReply from './components/Step3OptionsReply.jsx';
import Step4BuildRoadmap from './components/Step4BuildRoadmap.jsx';
import Step5FollowUpClash from './components/Step5FollowUpClash.jsx';
import Step6ProofTests from './components/Step6ProofTests.jsx';
import HistoryTab from './components/HistoryTab.jsx';
import BackupModal from './components/BackupModal.jsx';
import QuickGuide from "./components/QuickGuide";

const TABS = [
  { id: 'step1', label: '1. Paste Brief' },
  { id: 'step2', label: '2. Review Scope' },
  { id: 'step3', label: '3. Options & Reply' },
  { id: 'step4', label: '4. Build Roadmap' },
  { id: 'step5', label: '5. Follow-Up Clash' },
  { id: 'step6', label: '6. Proof & Tests' },
  { id: 'history', label: 'History' },
];

const DEFAULT_TERMS = { budget: 'TBC', deadline: 'TBC', revisions: 'TBC', currency: '' };

function normalizeTerms(terms = {}) {
  return {
    budget: terms.budget || 'TBC',
    deadline: terms.deadline || 'TBC',
    revisions: terms.revisions || 'TBC',
    currency: terms.currency || '',
  };
}

function syncTermsWithMissingBucket(items = [], terms = DEFAULT_TERMS) {
  const safeTerms = normalizeTerms(terms);
  const nonMissing = (items || []).filter((i) => i.bucket !== 'Missing (TBC)');
  const missing = [];
  const defs = [
    { key: 'budget', title: 'Project Budget / Price' },
    { key: 'deadline', title: 'Delivery Deadline / Launch Date' },
    { key: 'revisions', title: 'Included Revision Rounds' },
  ];

  for (const def of defs) {
    if (!safeTerms[def.key] || safeTerms[def.key] === 'TBC') {
      missing.push({
        id: `tbc_${def.key}`,
        title: def.title,
        bucket: 'Missing (TBC)',
        quote: 'Not stated in brief (TBC)',
        gateStatus: 'VERIFIED',
        source: 'system',
        gateNotes: ['Preserved as TBC instead of inventing terms'],
      });
    }
  }
  return [...nonMissing, ...missing];
}

function makeInteraction({ type, summary, detail = '', version = null, hash = null }) {
  return {
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    label: summary,
    title: summary,
    summary,
    detail,
    version,
    hash,
    timestamp: new Date().toISOString(),
  };
}

function downloadTextFile(text, filename) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function hasPersistableContent(project) {
  if (!project) return false;
  return Boolean(
    (project.maskedBrief && project.maskedBrief.trim().length > 0) ||
      (project.scopeItems && project.scopeItems.length > 0) ||
      (project.changeLog && project.changeLog.length > 0) ||
      project.isLocked ||
      (project.clashes && project.clashes.length > 0)
  );
}

function prefixIncomingItems(items = [], tag = 'fu') {
  const stamp = `${tag}_${Date.now()}`;
  return items.map((item, idx) => ({
    ...item,
    id: `${stamp}_${idx}_${String(item.id || 'item').replace(/[^a-zA-Z0-9_]/g, '')}`,
  }));
}

function GlassClauseShell() {
  const [activeTab, setActiveTab] = useState('step1');
  const [projects, setProjects] = useState([]);
  const [activeProject, setActiveProject] = useState(() => createEmptyProject());
  const [vaultCaps, setVaultCaps] = useState(() => getVaultCapabilities());
  const [storageWarning, setStorageWarning] = useState('');
  const [lastDiskBackupAt, setLastDiskBackupAt] = useState(null);
  const [connectedDiskFileName, setConnectedDiskFileName] = useState('');
  const [hasUnsavedDiskChanges, setHasUnsavedDiskChanges] = useState(false);

  // Ephemeral RAM-only input state (NEVER persisted to IndexedDB, localStorage, or disk)
  const [rawInput, setRawInput] = useState('');
  const [pendingQueue, setPendingQueue] = useState([]);
  const [autoSplitWhatsApp, setAutoSplitWhatsApp] = useState(false);
  const [lastReconcile, setLastReconcile] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [parseMetaMap, setParseMetaMap] = useState({});

  // UI overlays & notifications (zero window.alert/confirm/prompt)
  const [backupOpen, setBackupOpen] = useState(false);
  const [banner, setBanner] = useState(null); // { tone, text }
  const [crossTabConflict, setCrossTabConflict] = useState(null); // { projectId }
  const [undoToast, setUndoToast] = useState(null); // { label, onUndo }
  const [initialized, setInitialized] = useState(false);

  const projectsRef = useRef([]);
  const activeProjectRef = useRef(activeProject);
  const persistedUpdatedAtRef = useRef({});
  const diskHandleRef = useRef(null);
  const reqTrackerRef = useRef({ seq: 0, projectId: null, controller: null });
  const undoTimerRef = useRef(null);
  const bannerTimerRef = useRef(null);

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    activeProjectRef.current = activeProject;
  }, [activeProject]);

  const showBanner = useCallback((tone, text, durationMs = 4500) => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setBanner({ tone, text });
    if (durationMs > 0) {
      bannerTimerRef.current = setTimeout(() => setBanner(null), durationMs);
    }
  }, []);

  const showUndoToast = useCallback((label, onUndo) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast({ label, onUndo });
    undoTimerRef.current = setTimeout(() => setUndoToast(null), 8000);
  }, []);

  const abortInFlightRequest = useCallback(() => {
    if (reqTrackerRef.current.controller) {
      try {
        reqTrackerRef.current.controller.abort();
      } catch {
        // ignore abort error
      }
      reqTrackerRef.current.controller = null;
    }
  }, []);

  const clearEphemeralInputs = useCallback(() => {
    abortInFlightRequest();
    setRawInput('');
    setPendingQueue([]);
    setLastReconcile(null);
    setIsAnalyzing(false);
    setCrossTabConflict(null);
  }, [abortInFlightRequest]);

  // Initial load from AES-GCM-256 IndexedDB vault
  useEffect(() => {
    let mounted = true;
    requestPersistentStorageSilently();

    loadAllProjectsFromVault().then((res) => {
      if (!mounted) return;
      const caps = getVaultCapabilities();
      setVaultCaps(caps);
      setLastDiskBackupAt(res.lastDiskBackupAt || null);

      if (res.mode === 'memory-only') {
        const msg =
          res.reason === 'quota_exceeded'
            ? 'Browser storage quota exceeded. Switched to session-only RAM mode — download a .glassclause.json backup to keep your work.'
            : 'Encrypted browser storage is unavailable in this context. Running in session-only RAM mode — download a .glassclause.json backup to keep your work.';
        setStorageWarning(msg);
      }

      if (Array.isArray(res.projects) && res.projects.length > 0) {
        const updatedMap = {};
        for (const p of res.projects) {
          updatedMap[p.projectId] = p.updatedAt;
        }
        persistedUpdatedAtRef.current = updatedMap;
        setProjects(res.projects);
        setActiveProject(res.projects[0]);
        if (res.migrated) {
          showBanner('emerald', 'Migrated your previous draft cleanly into History (v2 multi-project vault).');
        }
      } else {
        setProjects([]);
        setActiveProject(createEmptyProject());
      }
      setInitialized(true);
    });

    const unsubscribe = subscribeToCrossTabSync((evt) => {
      if (!mounted) return;
      if (evt?.type === 'PROJECT_UPDATED' && evt.projectId === activeProjectRef.current?.projectId) {
        setCrossTabConflict({ projectId: evt.projectId });
      } else if (
        evt?.type === 'PROJECT_UPDATED' ||
        evt?.type === 'PROJECT_DELETED' ||
        evt?.type === 'VAULT_CLEARED'
      ) {
        loadAllProjectsFromVault().then((res) => {
          if (!mounted) return;
          const nextMap = { ...persistedUpdatedAtRef.current };
          for (const p of res.projects || []) {
            if (p.projectId !== activeProjectRef.current?.projectId) {
              nextMap[p.projectId] = p.updatedAt;
            }
          }
          persistedUpdatedAtRef.current = nextMap;
          setProjects(res.projects || []);
        });
      }
    });

    return () => {
      mounted = false;
      abortInFlightRequest();
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      unsubscribe();
    };
  }, [abortInFlightRequest, showBanner]);

  // Persist a project update atomically with optimistic conflict checking & optional disk vault sync
  const commitProjectUpdate = useCallback(
    async (draftProject, { forceWrite = false, silent = false } = {}) => {
      const nowIso = new Date().toISOString();
      const next = {
        ...draftProject,
        updatedAt: nowIso,
      };
      next.status = computeProjectStatus(next);

      setActiveProject(next);

      if (!forceWrite && !hasPersistableContent(next)) {
        return next;
      }

      const prevUpdatedAt = persistedUpdatedAtRef.current[next.projectId] || null;
      const saveRes = await saveProjectToVault(next, { expectedUpdatedAt: prevUpdatedAt });
      const caps = getVaultCapabilities();
      setVaultCaps(caps);

      if (saveRes.conflict) {
        setCrossTabConflict({ projectId: next.projectId });
        showBanner(
          'amber',
          'This project was updated in another tab. Click "Reload Latest" so neither revision is lost.',
          0
        );
        return next;
      }

      persistedUpdatedAtRef.current[next.projectId] = saveRes.project.updatedAt;

      setProjects((prev) => {
        const filtered = prev.filter((p) => p.projectId !== saveRes.project.projectId);
        return [saveRes.project, ...filtered].sort(
          (a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0)
        );
      });

      if (saveRes.mode === 'memory-only') {
        setStorageWarning(
          saveRes.reason === 'quota_exceeded'
            ? 'Browser storage quota exceeded. Changes are kept in RAM only — download a .glassclause.json backup.'
            : 'Session-only RAM fallback active. Export .glassclause.json to preserve your work.'
        );
      }

      setHasUnsavedDiskChanges(true);

      // Layer B auto-write if desktop Chrome/Edge vault file is connected
      if (diskHandleRef.current) {
        const allForDisk = [
          saveRes.project,
          ...projectsRef.current.filter((p) => p.projectId !== saveRes.project.projectId),
        ];
        const diskRes = await writeConnectedVaultFile(diskHandleRef.current, allForDisk, '');
        if (diskRes.written) {
          setLastDiskBackupAt(diskRes.lastDiskBackupAt);
          setHasUnsavedDiskChanges(false);
        }
      }

      if (!silent && !saveRes.saved && saveRes.mode === 'memory-only') {
        showBanner('amber', 'Kept in session RAM only — export a backup before closing this tab.');
      }

      return saveRes.project;
    },
    [showBanner]
  );

  // Live in-RAM PII preview for Step 1 (raw text never enters IndexedDB)
  const maskResult = useMemo(() => {
    return maskPII(rawInput, {
      customWords: activeProject.customHiddenWords || [],
      initialCounters: activeProject.tokenCounters || EMPTY_TOKEN_COUNTERS,
    });
  }, [rawInput, activeProject.customHiddenWords, activeProject.tokenCounters]);

  const effectiveMaskedText = maskResult.maskedText || activeProject.maskedBrief || '';

  const optionCards = useMemo(() => {
    return detectApplicableOptionCards(activeProject.scopeItems || [], effectiveMaskedText);
  }, [activeProject.scopeItems, effectiveMaskedText]);

  const revisions = activeProject.changeLog || [];
  const headRevision = revisions.length > 0 ? revisions[revisions.length - 1] : null;

  const roadmap = useMemo(() => {
    if (!activeProject.isLocked && !activeProject.buildRoadmap) return null;
    return generateBuildRoadmap({
      items: activeProject.scopeItems || [],
      terms: normalizeTerms(activeProject.tbcEdits),
      optionCards,
      selectedOptions: activeProject.optionSelections || {},
      version: activeProject.currentVersion || headRevision?.version || 1,
      parentHash: headRevision?.parentHash || null,
      currentHash: headRevision?.hash || activeProject.currentHash || null,
      changelog: revisions,
      completedStepIds: activeProject.completedStepIds || [],
    });
  }, [activeProject, optionCards, headRevision, revisions]);

  const activeParseMeta = useMemo(() => {
    const saved = parseMetaMap[activeProject.projectId];
    return {
      mode: 'offline',
      fallbackReason: null,
      statusBadge: {
        tone: 'green',
        label: 'Offline Rule Mode (Local · No API Key)',
        detail: '100% browser-local deterministic parsing. Zero external API calls.',
      },
      ...(saved || {}),
    };
  }, [parseMetaMap, activeProject.projectId]);

  const appendRevision = (proj, { items, terms, selectedOptions, summary, eventType = 'revision' }) => {
    const prevRevs = proj.changeLog || [];
    const prevHead = prevRevs.length > 0 ? prevRevs[prevRevs.length - 1] : null;
    const nextVersion = (proj.currentVersion || prevHead?.version || 0) + 1;
    const entry = buildRevisionEntry({
      version: nextVersion,
      parentHash: prevHead?.hash || null,
      items,
      terms: normalizeTerms(terms),
      selectedOptions,
      summary,
    });
    const interaction = makeInteraction({
      type: eventType,
      summary,
      detail: `Saved v${nextVersion} (${entry.hash.slice(0, 10)}...)`,
      version: nextVersion,
      hash: entry.hash,
    });
    return {
      entry,
      changeLog: [...prevRevs, entry],
      interactions: [...(proj.interactions || []), interaction],
      currentVersion: nextVersion,
      parentHash: entry.parentHash,
      currentHash: entry.hash,
    };
  };

  // --- Navigation & Project Lifecycle ---
  const handleNewProject = useCallback(() => {
    clearEphemeralInputs();
    const fresh = createEmptyProject({ title: 'New Brief Draft' });
    setActiveProject(fresh);
    setActiveTab('step1');
    showBanner('emerald', 'Started a fresh isolated project workspace.');
  }, [clearEphemeralInputs, showBanner]);

  const handleResumeProject = useCallback(
    (projectId) => {
      const target = projectsRef.current.find((p) => p.projectId === projectId);
      if (!target) return;
      clearEphemeralInputs();
      setActiveProject(target);
      setActiveTab(target.isLocked ? 'step4' : target.scopeItems?.length ? 'step2' : 'step1');
      showBanner('emerald', `Resumed "${target.title}" (v${target.currentVersion || 0}).`);
    },
    [clearEphemeralInputs, showBanner]
  );

  const handleReloadConflict = useCallback(async () => {
    const pid = crossTabConflict?.projectId || activeProjectRef.current?.projectId;
    if (!pid) return;
    const latest = await loadProjectFromVault(pid);
    if (latest) {
      persistedUpdatedAtRef.current[pid] = latest.updatedAt;
      setActiveProject(latest);
      setProjects((prev) =>
        [latest, ...prev.filter((p) => p.projectId !== pid)].sort(
          (a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0)
        )
      );
      setCrossTabConflict(null);
      showBanner('emerald', 'Reloaded latest revision from local vault.');
    }
  }, [crossTabConflict, showBanner]);

  const handleRenameProject = useCallback(
    async (projectId, newTitle) => {
      const cleaned = String(newTitle || '').trim() || 'Untitled Brief';
      if (projectId === activeProjectRef.current.projectId) {
        await commitProjectUpdate({ ...activeProjectRef.current, title: cleaned }, { forceWrite: true });
        return;
      }
      const target = projectsRef.current.find((p) => p.projectId === projectId);
      if (!target) return;
      const updated = { ...target, title: cleaned, updatedAt: new Date().toISOString() };
      updated.status = computeProjectStatus(updated);
      const res = await saveProjectToVault(updated, {
        expectedUpdatedAt: persistedUpdatedAtRef.current[projectId] || null,
      });
      if (res.saved || res.mode === 'memory-only') {
        persistedUpdatedAtRef.current[projectId] = res.project.updatedAt;
        setProjects((prev) =>
          [res.project, ...prev.filter((p) => p.projectId !== projectId)].sort(
            (a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0)
          )
        );
      }
    },
    [commitProjectUpdate]
  );

  const handleDeleteProject = useCallback(
    async (projectId) => {
      const deleted = projectsRef.current.find((p) => p.projectId === projectId);
      if (!deleted) return;

      await deleteProjectFromVault(projectId);
      delete persistedUpdatedAtRef.current[projectId];

      const remaining = projectsRef.current.filter((p) => p.projectId !== projectId);
      setProjects(remaining);
      setHasUnsavedDiskChanges(true);

      if (activeProjectRef.current.projectId === projectId) {
        clearEphemeralInputs();
        setActiveProject(remaining[0] || createEmptyProject());
      }

      if (diskHandleRef.current) {
        const diskRes = await writeConnectedVaultFile(diskHandleRef.current, remaining, '');
        if (diskRes.written) {
          setLastDiskBackupAt(diskRes.lastDiskBackupAt);
          setHasUnsavedDiskChanges(false);
        }
      }

      showUndoToast(`Deleted "${deleted.title}"`, async () => {
        const res = await saveProjectToVault(deleted);
        persistedUpdatedAtRef.current[deleted.projectId] = res.project.updatedAt;
        setProjects((prev) =>
          [res.project, ...prev.filter((p) => p.projectId !== deleted.projectId)].sort(
            (a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0)
          )
        );
        setActiveProject(res.project);
        setUndoToast(null);
        showBanner('emerald', `Restored "${deleted.title}".`);
      });
    },
    [clearEphemeralInputs, showUndoToast, showBanner]
  );

  const handleClearAllProjects = useCallback(async () => {
    const snapshot = [...projectsRef.current];
    await clearAllProjectsFromVault();
    persistedUpdatedAtRef.current = {};
    clearEphemeralInputs();
    setProjects([]);
    setActiveProject(createEmptyProject());
    setHasUnsavedDiskChanges(true);

    if (snapshot.length > 0) {
      showUndoToast(`Cleared ${snapshot.length} project(s) from this browser`, async () => {
        for (const p of snapshot) {
          const res = await saveProjectToVault(p);
          persistedUpdatedAtRef.current[p.projectId] = res.project.updatedAt;
        }
        setProjects(snapshot);
        setActiveProject(snapshot[0]);
        setUndoToast(null);
        showBanner('emerald', 'Restored cleared local history.');
      });
    } else {
      showBanner('emerald', 'Local history cleared.');
    }
  }, [clearEphemeralInputs, showUndoToast, showBanner]);

  // --- Step 1 Actions (Offline Rule Mode Only — Zero API Keys) ---
  const handleToggleCustomWord = useCallback(
    async (word) => {
      const cleaned = String(word || '').trim();
      if (!cleaned) return;
      const proj = activeProjectRef.current;
      const currentWords = proj.customHiddenWords || [];
      const exists = currentWords.some((w) => w.toLowerCase() === cleaned.toLowerCase());
      const nextWords = exists
        ? currentWords.filter((w) => w.toLowerCase() !== cleaned.toLowerCase())
        : [...currentWords, cleaned];
      await commitProjectUpdate({ ...proj, customHiddenWords: nextWords });
    },
    [commitProjectUpdate]
  );

  const handleAddToQueue = useCallback((messages) => {
    const cleanList = (messages || []).map((m) => String(m || '').trim()).filter(Boolean);
    if (cleanList.length === 0) return;
    setPendingQueue((prev) => [...prev, ...cleanList]);
    showBanner('emerald', `Queued ${cleanList.length} message(s) for sequential processing.`);
  }, [showBanner]);

  const handleRemoveFromQueue = useCallback((index) => {
    setPendingQueue((prev) => prev.filter((_, idx) => idx !== index));
  }, []);

  const parseMessageListSequentially = useCallback(
    async (messages, options = {}) => {
      const cleanMsgs = (messages || []).map((m) => String(m || '').trim()).filter(Boolean);
      if (cleanMsgs.length === 0) return;

      for (const msg of cleanMsgs) {
        const size = validateMessageSize(msg);
        if (!size.ok) {
          showBanner('amber', size.error);
          return;
        }
      }

      abortInFlightRequest();
      const targetProjectId = activeProjectRef.current.projectId;
      reqTrackerRef.current.seq += 1;
      const mySeq = reqTrackerRef.current.seq;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      reqTrackerRef.current.projectId = targetProjectId;
      reqTrackerRef.current.controller = controller;

      setIsAnalyzing(true);
      try {
        let working = options.baseProject || { ...activeProjectRef.current };
        let lastParsedMeta = null;

        for (let idx = 0; idx < cleanMsgs.length; idx += 1) {
          const msg = cleanMsgs[idx];
          const masked = maskPII(msg, {
            customWords: working.customHiddenWords || [],
            initialCounters: working.tokenCounters || EMPTY_TOKEN_COUNTERS,
          });

          // Zero-API-key lock: always pass workerUrl: '' (100% local Offline Rule Mode)
          const parsed = await parseBrief(masked.maskedText, {
            workerUrl: '',
            projectId: targetProjectId,
            requestId: `req_${mySeq}_${idx}`,
            signal: controller?.signal,
          });

          // Discard stale response if user switched projects or started a newer run
          if (
            reqTrackerRef.current.seq !== mySeq ||
            activeProjectRef.current.projectId !== targetProjectId
          ) {
            return;
          }

          lastParsedMeta = {
            mode: 'offline',
            fallbackReason: null,
            gateSummary: parsed.gateSummary,
            injectionsBlocked: parsed.injectionsBlocked,
            statusBadge: {
              tone: 'green',
              label: 'Offline Rule Mode (Local · No API Key)',
              detail: 'Parsed locally with zero external API calls.',
            },
          };

          const isFirstEver = !options.forceReconcile && idx === 0 && (working.scopeItems || []).length === 0;

          if (isFirstEver) {
            const nextItems = syncTermsWithMissingBucket(parsed.items, parsed.terms);
            const safeTitle =
              working.title === 'New Brief Draft' || !working.title
                ? deriveSafeProjectTitle(masked.maskedText, nextItems, 'Client Brief')
                : working.title;

            const revData = appendRevision(working, {
              items: nextItems,
              terms: parsed.terms,
              selectedOptions: working.optionSelections || {},
              summary: 'Initial brief parsed and verified (Gates G1-G3, Offline Rule Mode)',
              eventType: 'brief_parsed',
            });

            working = {
              ...working,
              title: safeTitle,
              mode: 'offline',
              lastFallbackReason: null,
              maskedBrief: masked.maskedText,
              tokenCounters: masked.nextCounters,
              scopeItems: nextItems,
              tbcEdits: normalizeTerms(parsed.terms),
              ...revData,
            };
          } else {
            const taggedIncoming = prefixIncomingItems(parsed.items, `q${idx + 1}`);
            const reconciled = reconcileReply({
              previousItems: working.scopeItems || [],
              previousTerms: normalizeTerms(working.tbcEdits),
              incomingItems: taggedIncoming,
              incomingTerms: parsed.terms,
            });
            const mergedItems = syncTermsWithMissingBucket(
              [...(working.scopeItems || []), ...reconciled.added, ...reconciled.newUnclear],
              reconciled.mergedTerms
            );
            const combinedBrief = working.maskedBrief
              ? `${working.maskedBrief}\n\n---\n${masked.maskedText}`
              : masked.maskedText;
            const revData = appendRevision(working, {
              items: mergedItems,
              terms: reconciled.mergedTerms,
              selectedOptions: working.optionSelections || {},
              summary: `Follow-up #${idx + 1}: ${reconciled.summary}`,
              eventType: reconciled.hasClashes ? 'clash_detected' : 'follow_up_parsed',
            });

            working = {
              ...working,
              maskedBrief: combinedBrief,
              tokenCounters: masked.nextCounters,
              scopeItems: mergedItems,
              tbcEdits: normalizeTerms(reconciled.mergedTerms),
              clashes: [...(working.clashes || []), ...reconciled.clashes],
              ...revData,
            };
            setLastReconcile({ maskedReply: masked.maskedText, reconciled });
          }
        }

        if (options.autoLockDemo) {
          const cards = detectApplicableOptionCards(working.scopeItems, working.maskedBrief);
          const demoSelections = {};
          for (const card of cards) {
            if (card.choices?.[0]?.key) {
              demoSelections[card.id] = card.choices[0].key;
            }
          }
          const builtRoadmap = generateBuildRoadmap({
            items: working.scopeItems,
            terms: working.tbcEdits,
            optionCards: cards,
            selectedOptions: demoSelections,
            version: working.currentVersion,
            parentHash: working.parentHash,
            currentHash: working.currentHash,
            changelog: working.changeLog,
            completedStepIds: [],
          });
          working = {
            ...working,
            isLocked: true,
            optionSelections: demoSelections,
            buildRoadmap: builtRoadmap,
          };
        }

        if (lastParsedMeta) {
          setParseMetaMap((prev) => ({ ...prev, [targetProjectId]: lastParsedMeta }));
        }

        await commitProjectUpdate(working, { forceWrite: true });
        setRawInput('');
        setPendingQueue([]);
        setActiveTab(options.targetTab || 'step2');
        showBanner(
          'emerald',
          `Processed ${cleanMsgs.length} message(s) locally in Offline Rule Mode.`
        );
      } finally {
        if (reqTrackerRef.current.seq === mySeq) {
          setIsAnalyzing(false);
        }
      }
    },
    [abortInFlightRequest, commitProjectUpdate, showBanner]
  );

  const handleAnalyzeAndGo = useCallback(() => {
    const msgs = rawInput.trim() ? [rawInput] : pendingQueue;
    if (msgs.length === 0) return;
    parseMessageListSequentially(msgs, { targetTab: 'step2' });
  }, [rawInput, pendingQueue, parseMessageListSequentially]);

  const handleProcessQueue = useCallback(
    (explicitMessages = null) => {
      const msgs = Array.isArray(explicitMessages) && explicitMessages.length > 0
        ? explicitMessages
        : pendingQueue;
      if (msgs.length === 0) return;
      parseMessageListSequentially(msgs, { targetTab: 'step2' });
    },
    [pendingQueue, parseMessageListSequentially]
  );

  const handleLoadSample = useCallback(
    (sampleText, sampleTitle) => {
      const text =
        typeof sampleText === 'string' && sampleText.trim() ? sampleText : SAMPLE_ENGLISH_MESSY;
      const title =
        typeof sampleTitle === 'string' && sampleTitle.trim()
          ? sampleTitle
          : 'Bakery Website Brief';
      clearEphemeralInputs();
      const fresh = createEmptyProject({ title });
      setActiveProject(fresh);
      setRawInput(text);
      setActiveTab('step1');
    },
    [clearEphemeralInputs]
  );

  const handleLockSampleDemo = useCallback(async () => {
    clearEphemeralInputs();
    const fresh = createEmptyProject({ title: 'Bakery Website Brief' });
    setActiveProject(fresh);
    await parseMessageListSequentially([SAMPLE_ENGLISH_MESSY], {
      baseProject: fresh,
      autoLockDemo: true,
      targetTab: 'step4',
    });
  }, [clearEphemeralInputs, parseMessageListSequentially]);

  // --- Step 2 Scope Board Mutations ---
  const handleEditItem = useCallback(
    async (id, newTitle) => {
      const proj = activeProjectRef.current;
      const nextItems = (proj.scopeItems || []).map((i) =>
        i.id === id ? { ...i, title: newTitle } : i
      );
      let updated = { ...proj, scopeItems: nextItems };
      if (proj.isLocked) {
        const revData = appendRevision(proj, {
          items: nextItems,
          terms: proj.tbcEdits,
          selectedOptions: proj.optionSelections,
          summary: `Edited scope item: "${newTitle}"`,
          eventType: 'scope_edited',
        });
        updated = { ...updated, ...revData };
      }
      await commitProjectUpdate(updated);
    },
    [commitProjectUpdate]
  );

  const handleMoveItem = useCallback(
    async (id, newBucket) => {
      const proj = activeProjectRef.current;
      const movedItem = (proj.scopeItems || []).find((i) => i.id === id);
      const nextItems = (proj.scopeItems || []).map((i) =>
        i.id === id ? { ...i, bucket: newBucket } : i
      );
      let updated = { ...proj, scopeItems: nextItems };
      if (proj.isLocked && movedItem) {
        const revData = appendRevision(proj, {
          items: nextItems,
          terms: proj.tbcEdits,
          selectedOptions: proj.optionSelections,
          summary: `Moved "${movedItem.title}" to ${newBucket}`,
          eventType: 'scope_moved',
        });
        updated = { ...updated, ...revData };
      }
      await commitProjectUpdate(updated);
    },
    [commitProjectUpdate]
  );

  const handleDeleteItem = useCallback(
    async (id) => {
      const proj = activeProjectRef.current;
      const prevItems = [...(proj.scopeItems || [])];
      const removed = prevItems.find((i) => i.id === id);
      if (!removed) return;

      const nextItems = prevItems.filter((i) => i.id !== id);
      await commitProjectUpdate({ ...proj, scopeItems: nextItems });

      showUndoToast(`Removed "${removed.title}"`, async () => {
        await commitProjectUpdate({ ...activeProjectRef.current, scopeItems: prevItems });
        setUndoToast(null);
      });
    },
    [commitProjectUpdate, showUndoToast]
  );

  const handleAddItem = useCallback(
    async ({ title, bucket }) => {
      const cleaned = String(title || '').trim();
      if (!cleaned) return;
      const proj = activeProjectRef.current;
      const newItem = {
        id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: cleaned,
        bucket: bucket || 'Confirmed',
        quote: cleaned,
        gateStatus: 'MANUAL',
        source: 'freelancer',
        gateNotes: ['Added manually in Scope Board'],
      };
      const nextItems = [...(proj.scopeItems || []), newItem];
      await commitProjectUpdate({ ...proj, scopeItems: nextItems });
    },
    [commitProjectUpdate]
  );

  const handleUpdateTerm = useCallback(
    async (key, value) => {
      const proj = activeProjectRef.current;
      const nextTerms = normalizeTerms({
        ...(proj.tbcEdits || DEFAULT_TERMS),
        [key]: key === 'currency' ? value : value.trim() || 'TBC',
      });
      const nextItems = syncTermsWithMissingBucket(proj.scopeItems || [], nextTerms);
      let updated = { ...proj, tbcEdits: nextTerms, scopeItems: nextItems };
      if (proj.isLocked) {
        const revData = appendRevision(proj, {
          items: nextItems,
          terms: nextTerms,
          selectedOptions: proj.optionSelections,
          summary: `Updated ${key} to "${nextTerms[key] || 'TBC'}"`,
          eventType: 'term_updated',
        });
        updated = { ...updated, ...revData };
      }
      await commitProjectUpdate(updated);
    },
    [commitProjectUpdate]
  );

  // --- Step 3 Options ---
  const handleSelectOption = useCallback(
    async (cardId, choiceKey) => {
      const proj = activeProjectRef.current;
      const nextSelections = { ...(proj.optionSelections || {}) };
      if (choiceKey === null) {
        delete nextSelections[cardId];
      } else {
        nextSelections[cardId] = choiceKey;
      }
      const revData = appendRevision(proj, {
        items: proj.scopeItems || [],
        terms: proj.tbcEdits,
        selectedOptions: nextSelections,
        summary: choiceKey
          ? `Selected option ${choiceKey} for ${cardId}`
          : `Cleared option selection for ${cardId}`,
        eventType: 'option_selected',
      });
      await commitProjectUpdate({
        ...proj,
        optionSelections: nextSelections,
        ...revData,
      });
    },
    [commitProjectUpdate]
  );

  // --- Step 4 Lock & Build Roadmap ---
  const handleLockRoadmap = useCallback(async () => {
    const proj = activeProjectRef.current;
    const revData = appendRevision(proj, {
      items: proj.scopeItems || [],
      terms: proj.tbcEdits,
      selectedOptions: proj.optionSelections || {},
      summary: 'Scope locked — generated deterministic 5-stage Internal Build Roadmap',
      eventType: 'scope_locked',
    });
    const builtRoadmap = generateBuildRoadmap({
      items: proj.scopeItems || [],
      terms: normalizeTerms(proj.tbcEdits),
      optionCards,
      selectedOptions: proj.optionSelections || {},
      version: revData.currentVersion,
      parentHash: revData.parentHash,
      currentHash: revData.currentHash,
      changelog: revData.changeLog,
      completedStepIds: proj.completedStepIds || [],
    });
    await commitProjectUpdate(
      {
        ...proj,
        isLocked: true,
        buildRoadmap: builtRoadmap,
        ...revData,
      },
      { forceWrite: true }
    );
    setActiveTab('step4');
    showBanner('emerald', `Scope locked at v${revData.currentVersion}. Build Roadmap ready.`);
  }, [optionCards, commitProjectUpdate, showBanner]);

  const handleToggleTask = useCallback(
    async (taskId) => {
      const proj = activeProjectRef.current;
      const set = new Set(proj.completedStepIds || []);
      if (set.has(taskId)) set.delete(taskId);
      else set.add(taskId);
      await commitProjectUpdate({ ...proj, completedStepIds: Array.from(set) });
    },
    [commitProjectUpdate]
  );

  const handleAddFeatureOrEdit = useCallback(
    async (featureTitle, overrideClash = false) => {
      const cleaned = String(featureTitle || '').trim();
      if (!cleaned) return;
      const proj = activeProjectRef.current;
      let nextItems = [...(proj.scopeItems || [])];

      if (overrideClash) {
        const clash = checkFeatureClash(cleaned, nextItems);
        if (clash.hasClash && clash.conflictingItem) {
          nextItems = nextItems.filter((i) => i.id !== clash.conflictingItem.id);
        }
      }

      nextItems.push({
        id: `fr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: cleaned,
        bucket: 'Confirmed',
        quote: cleaned,
        gateStatus: 'FREELANCER_ADDED',
        source: 'freelancer',
        gateNotes: ['Freelancer Added — Needs Client OK'],
      });

      const revData = appendRevision(proj, {
        items: nextItems,
        terms: proj.tbcEdits,
        selectedOptions: proj.optionSelections || {},
        summary: overrideClash
          ? `Freelancer override added "${cleaned}" (needs client OK)`
          : `Freelancer added "${cleaned}" (needs client OK)`,
        eventType: 'freelancer_edit',
      });

      const builtRoadmap = generateBuildRoadmap({
        items: nextItems,
        terms: normalizeTerms(proj.tbcEdits),
        optionCards,
        selectedOptions: proj.optionSelections || {},
        version: revData.currentVersion,
        parentHash: revData.parentHash,
        currentHash: revData.currentHash,
        changelog: revData.changeLog,
        completedStepIds: proj.completedStepIds || [],
      });

      await commitProjectUpdate({
        ...proj,
        scopeItems: nextItems,
        buildRoadmap: builtRoadmap,
        ...revData,
      });
      showBanner('emerald', `Added "${cleaned}" and updated Build Roadmap to v${revData.currentVersion}.`);
    },
    [optionCards, commitProjectUpdate, showBanner]
  );

  // --- Step 5 Follow-Up Clash Detection & Resolution ---
  const handleRunReconcile = useCallback(
    async (replyText) => {
      const text = String(replyText || '').trim();
      if (!text) return;
      const size = validateMessageSize(text);
      if (!size.ok) {
        showBanner('amber', size.error);
        return;
      }

      const proj = activeProjectRef.current;
      const masked = maskPII(text, {
        customWords: proj.customHiddenWords || [],
        initialCounters: proj.tokenCounters || EMPTY_TOKEN_COUNTERS,
      });

      const parsed = await parseBrief(masked.maskedText, {
        workerUrl: '',
        projectId: proj.projectId,
        requestId: `reconcile_${Date.now()}`,
      });

      const taggedIncoming = prefixIncomingItems(parsed.items, 'reply');
      const reconciled = reconcileReply({
        previousItems: proj.scopeItems || [],
        previousTerms: normalizeTerms(proj.tbcEdits),
        incomingItems: taggedIncoming,
        incomingTerms: parsed.terms,
      });

      const nextItems = syncTermsWithMissingBucket(
        [...(proj.scopeItems || []), ...reconciled.added, ...reconciled.newUnclear],
        reconciled.mergedTerms
      );
      const nextClashes = [...(proj.clashes || []), ...reconciled.clashes];

      const revData = appendRevision(proj, {
        items: nextItems,
        terms: reconciled.mergedTerms,
        selectedOptions: proj.optionSelections || {},
        summary: `Follow-up reply: ${reconciled.summary}`,
        eventType: reconciled.hasClashes ? 'clash_detected' : 'follow_up_parsed',
      });

      const nextRoadmap = proj.isLocked
        ? generateBuildRoadmap({
            items: nextItems,
            terms: normalizeTerms(reconciled.mergedTerms),
            optionCards,
            selectedOptions: proj.optionSelections || {},
            version: revData.currentVersion,
            parentHash: revData.parentHash,
            currentHash: revData.currentHash,
            changelog: revData.changeLog,
            completedStepIds: proj.completedStepIds || [],
          })
        : proj.buildRoadmap;

      setLastReconcile({ maskedReply: masked.maskedText, reconciled });
      await commitProjectUpdate({
        ...proj,
        tokenCounters: masked.nextCounters,
        maskedBrief: proj.maskedBrief
          ? `${proj.maskedBrief}\n\n---\n${masked.maskedText}`
          : masked.maskedText,
        scopeItems: nextItems,
        tbcEdits: normalizeTerms(reconciled.mergedTerms),
        clashes: nextClashes,
        buildRoadmap: nextRoadmap,
        ...revData,
      });

      if (reconciled.hasClashes) {
        showBanner('amber', `Detected ${reconciled.clashes.length} scope clash(es) — choose how to resolve below.`);
      } else {
        showBanner('emerald', `Follow-up reconciled cleanly at v${revData.currentVersion}.`);
      }
    },
    [optionCards, commitProjectUpdate, showBanner]
  );

  const handleResolveClash = useCallback(
    async (clashId, rawResolution) => {
      // Map Step5FollowUpClash labels to reconcile.js canonical keys
      const normalized =
        rawResolution === 'keep_excluded'
          ? 'keep_original'
          : rawResolution === 'accept_change'
            ? 'approve_change'
            : rawResolution;

      const proj = activeProjectRef.current;
      const target =
        (proj.clashes || []).find((c) => c.id === clashId) ||
        lastReconcile?.reconciled?.clashes?.find((c) => c.id === clashId);
      if (!target) return;

      const { nextItems: rawNextItems, nextTerms, summary } = resolveClashInState({
        items: proj.scopeItems || [],
        terms: normalizeTerms(proj.tbcEdits),
        clash: target,
        resolution: normalized,
      });

      const nextItems = syncTermsWithMissingBucket(rawNextItems, nextTerms);
      const nextClashes = (proj.clashes || []).map((c) =>
        c.id === clashId ? { ...c, resolution: normalized } : c
      );

      const revData = appendRevision(proj, {
        items: nextItems,
        terms: nextTerms,
        selectedOptions: proj.optionSelections || {},
        summary,
        eventType: 'clash_resolved',
      });

      const nextRoadmap = proj.isLocked
        ? generateBuildRoadmap({
            items: nextItems,
            terms: normalizeTerms(nextTerms),
            optionCards,
            selectedOptions: proj.optionSelections || {},
            version: revData.currentVersion,
            parentHash: revData.parentHash,
            currentHash: revData.currentHash,
            changelog: revData.changeLog,
            completedStepIds: proj.completedStepIds || [],
          })
        : proj.buildRoadmap;

      setLastReconcile((prev) => {
        if (!prev?.reconciled?.clashes) return prev;
        return {
          ...prev,
          reconciled: {
            ...prev.reconciled,
            clashes: prev.reconciled.clashes.map((c) =>
              c.id === clashId ? { ...c, resolution: normalized } : c
            ),
          },
        };
      });

      await commitProjectUpdate({
        ...proj,
        scopeItems: nextItems,
        tbcEdits: normalizeTerms(nextTerms),
        clashes: nextClashes,
        buildRoadmap: nextRoadmap,
        ...revData,
      });
      showBanner('emerald', summary);
    },
    [lastReconcile, optionCards, commitProjectUpdate, showBanner]
  );

  // --- Exports, Disk Vault & Backups ---
  const handlePrintAgreement = useCallback(
    (includeRoadmap = false) => {
      const proj = activeProjectRef.current;
      const hashNow =
        proj.currentHash ||
        hashCanonicalSync({
          items: proj.scopeItems || [],
          terms: proj.tbcEdits || DEFAULT_TERMS,
          selectedOptions: proj.optionSelections || {},
        }).hash;

      triggerAgreementPrint({
        projectTitle: proj.title || 'GlassClause Scope Agreement',
        items: proj.scopeItems || [],
        terms: normalizeTerms(proj.tbcEdits),
        optionCards,
        selectedOptions: proj.optionSelections || {},
        clashes: proj.clashes || [],
        version: proj.currentVersion || 1,
        currentHash: hashNow,
        parentHash: proj.parentHash || null,
        maskedText: effectiveMaskedText,
        roadmap,
        includeRoadmap: Boolean(includeRoadmap && roadmap),
      });
    },
    [optionCards, effectiveMaskedText, roadmap]
  );

  const handleExportSingle = useCallback(async (project) => {
    const jsonStr = await exportGlassClauseVault([project], '', 'single');
    downloadTextFile(jsonStr, buildSafeBackupFilename(project?.title || 'Project'));
  }, []);

  const handleExportAll = useCallback(async () => {
    const list = projectsRef.current.length > 0 ? projectsRef.current : [activeProjectRef.current];
    const jsonStr = await exportGlassClauseVault(list, '', 'all');
    downloadTextFile(jsonStr, buildSafeBackupFilename(null));
    const ts = new Date().toISOString();
    await saveMetaValue('lastDiskBackupAt', ts);
    setLastDiskBackupAt(ts);
    setHasUnsavedDiskChanges(false);
    showBanner('emerald', 'Downloaded PII-masked .glassclause.json vault backup.');
  }, [showBanner]);

  const handleConnectDiskVault = useCallback(async () => {
    const list = projectsRef.current.length > 0 ? projectsRef.current : [activeProjectRef.current];
    const res = await connectLocalVaultFile(list, '');
    if (res.connected) {
      diskHandleRef.current = res.handle;
      setConnectedDiskFileName(res.fileName);
      setLastDiskBackupAt(res.lastDiskBackupAt);
      setHasUnsavedDiskChanges(false);
      showBanner('emerald', `Connected local vault file "${res.fileName}".`);
    } else if (res.unsupported) {
      await handleExportAll();
    } else if (!res.canceled && res.error) {
      showBanner('amber', res.error);
    }
  }, [handleExportAll, showBanner]);

  const handleApplyImportedProjects = useCallback(
    async (incomingProjects, duplicateStrategy = 'copy') => {
      const { merged, stats } = mergeImportedProjects(
        projectsRef.current,
        incomingProjects || [],
        duplicateStrategy
      );
      for (const proj of merged) {
        const res = await saveProjectToVault(proj);
        persistedUpdatedAtRef.current[proj.projectId] = res.project.updatedAt;
      }
      setProjects(merged);
      if (merged.length > 0) {
        setActiveProject(merged[0]);
      }
      setHasUnsavedDiskChanges(false);
      showBanner(
        'emerald',
        `Import complete: ${stats.added} added, ${stats.copied} copied, ${stats.replaced} replaced, ${stats.skipped} skipped.`
      );
    },
    [showBanner]
  );

  const handleDiskBackupWritten = useCallback(async (isoTs) => {
    const ts = isoTs || new Date().toISOString();
    await saveMetaValue('lastDiskBackupAt', ts);
    setLastDiskBackupAt(ts);
    setHasUnsavedDiskChanges(false);
  }, []);

  const handleEmergencyExport = useCallback(async () => {
    try {
      const list = projectsRef.current.length > 0 ? projectsRef.current : [activeProjectRef.current];
      const jsonStr = await exportGlassClauseVault(list, '', 'all');
      downloadTextFile(jsonStr, buildSafeBackupFilename(null));
    } catch {
      // safe recovery best-effort
    }
  }, []);

  return (
    <ErrorBoundary
      onExportBackup={handleEmergencyExport}
      onResetView={() => {
        clearEphemeralInputs();
        setActiveTab('step1');
      }}
    >
      <div className="min-h-screen bg-slate-50 text-slate-900">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-slate-900">
                    GlassClause
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-300">
                    <ShieldCheck className="h-3 w-3" />
                    Offline Rule Mode · No API Key
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {activeProject.title || 'New Brief Draft'}
                  {activeProject.currentVersion > 0 ? ` · v${activeProject.currentVersion}` : ''}
                  {activeProject.isLocked ? ' · Locked' : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleNewProject}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                New Project
              </button>
              <button
                type="button"
                onClick={() => handlePrintAgreement(Boolean(roadmap))}
                disabled={(activeProject.scopeItems || []).length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5" />
                PDF
              </button>
              <button
                type="button"
                onClick={() => setBackupOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Archive className="h-3.5 w-3.5" />
                Backup
              </button>
              <QuickGuide />
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav
            aria-label="GlassClause workflow steps"
            className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {tab.id === 'history' && <History className="h-3.5 w-3.5" />}
                  {tab.id === 'step4' && activeProject.isLocked && <Lock className="h-3 w-3" />}
                  {tab.label}
                  {tab.id === 'history' && projects.length > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {projects.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Main Workspace */}
        <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
          {/* Storage Warning (shown only if RAM fallback active) */}
          {storageWarning && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>{storageWarning}</span>
              </div>
              <button
                type="button"
                onClick={() => setBackupOpen(true)}
                className="shrink-0 rounded-lg bg-amber-200 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-300"
              >
                Export Backup
              </button>
            </div>
          )}

          {/* Cross-Tab Optimistic Conflict Banner */}
          {crossTabConflict && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <span>
                This project was updated in another browser tab. Reload to stay synced without overwriting.
              </span>
              <button
                type="button"
                onClick={handleReloadConflict}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-700 px-3 py-1 font-semibold text-white hover:bg-amber-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reload Latest
              </button>
            </div>
          )}

          {/* Status Banner */}
          {banner && (
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                banner.tone === 'amber'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {banner.tone === 'amber' ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <span>{banner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setBanner(null)}
                aria-label="Dismiss notification"
                className="rounded p-1 hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!initialized ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Unlocking local encrypted vault...
            </div>
          ) : (
            <>
              {activeTab === 'step1' && (
                <Step1PasteBrief
                  projectTitle={activeProject.title || ''}
                  onChangeProjectTitle={(title) =>
                    commitProjectUpdate({ ...activeProjectRef.current, title })
                  }
                  rawInput={rawInput}
                  onChangeRawInput={setRawInput}
                  maskResult={maskResult}
                  persistedMaskedBrief={activeProject.maskedBrief || ''}
                  tokenCounters={activeProject.tokenCounters || EMPTY_TOKEN_COUNTERS}
                  customWords={activeProject.customHiddenWords || []}
                  onToggleCustomWord={handleToggleCustomWord}
                  pendingQueue={pendingQueue}
                  onAddToQueue={handleAddToQueue}
                  onRemoveFromQueue={handleRemoveFromQueue}
                  onProcessQueue={handleProcessQueue}
                  autoSplitWhatsApp={autoSplitWhatsApp}
                  onToggleAutoSplit={setAutoSplitWhatsApp}
                  onAnalyzeAndGo={handleAnalyzeAndGo}
                  onLoadSample={handleLoadSample}
                  onLockSampleDemo={handleLockSampleDemo}
                  isAnalyzing={isAnalyzing}
                />
              )}

              {activeTab === 'step2' && (
                <Step2ReviewScope
                  items={activeProject.scopeItems || []}
                  terms={normalizeTerms(activeProject.tbcEdits)}
                  maskedText={effectiveMaskedText}
                  parseMeta={activeParseMeta}
                  cooldownSeconds={0}
                  onEditItem={handleEditItem}
                  onMoveItem={handleMoveItem}
                  onDeleteItem={handleDeleteItem}
                  onAddItem={handleAddItem}
                  onUpdateTerm={handleUpdateTerm}
                  onGoOptions={() => setActiveTab('step3')}
                  onLockRoadmap={handleLockRoadmap}
                />
              )}

              {activeTab === 'step3' && (
                <Step3OptionsReply
                  items={activeProject.scopeItems || []}
                  terms={normalizeTerms(activeProject.tbcEdits)}
                  optionCards={optionCards}
                  selectedOptions={activeProject.optionSelections || {}}
                  onSelectOption={handleSelectOption}
                  onLockRoadmap={handleLockRoadmap}
                />
              )}

              {activeTab === 'step4' && (
                <Step4BuildRoadmap
                  isLocked={Boolean(activeProject.isLocked)}
                  roadmap={roadmap}
                  items={activeProject.scopeItems || []}
                  onLockNow={handleLockRoadmap}
                  onLockSampleDemo={handleLockSampleDemo}
                  onToggleTask={handleToggleTask}
                  onAddFeatureOrEdit={handleAddFeatureOrEdit}
                  onPrintAgreement={handlePrintAgreement}
                />
              )}

              {activeTab === 'step5' && (
                <Step5FollowUpClash
                  items={activeProject.scopeItems || []}
                  revisions={revisions}
                  lastReconcile={lastReconcile}
                  onRunReconcile={handleRunReconcile}
                  onResolveClash={handleResolveClash}
                  onGoRoadmap={() => setActiveTab('step4')}
                />
              )}

              {activeTab === 'step6' && (
                <Step6ProofTests
                  items={activeProject.scopeItems || []}
                  terms={normalizeTerms(activeProject.tbcEdits)}
                  selectedOptions={activeProject.optionSelections || {}}
                  currentVersion={activeProject.currentVersion || 1}
                />
              )}

              {activeTab === 'history' && (
                <HistoryTab
                  projects={projects}
                  activeProjectId={activeProject.projectId}
                  vaultCaps={vaultCaps}
                  connectedDiskFileName={connectedDiskFileName}
                  lastDiskBackupAt={lastDiskBackupAt}
                  hasUnsavedDiskChanges={hasUnsavedDiskChanges}
                  onResumeProject={handleResumeProject}
                  onRenameProject={handleRenameProject}
                  onDeleteProject={handleDeleteProject}
                  onClearAllProjects={handleClearAllProjects}
                  onStartBlank={handleNewProject}
                  onLoadSample={handleLoadSample}
                  onExportSingle={handleExportSingle}
                  onExportAll={handleExportAll}
                  onOpenBackupModal={() => setBackupOpen(true)}
                  onConnectDiskVault={handleConnectDiskVault}
                />
              )}
            </>
          )}
        </main>

        {/* Inline Undo Toast */}
        {undoToast && (
          <div className="fixed bottom-4 right-4 z-40 flex items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-lg">
            <span>{undoToast.label}</span>
            <button
              type="button"
              onClick={undoToast.onUndo}
              className="rounded-lg bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={() => setUndoToast(null)}
              aria-label="Close toast"
              className="rounded p-0.5 text-slate-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <BackupModal
          open={backupOpen}
          onClose={() => setBackupOpen(false)}
          activeProject={activeProject}
          allProjects={projects.length > 0 ? projects : [activeProject]}
          vaultCaps={vaultCaps}
          connectedDiskFileName={connectedDiskFileName}
          onConnectDiskVault={handleConnectDiskVault}
          onApplyImportedProjects={handleApplyImportedProjects}
          onDiskBackupWritten={handleDiskBackupWritten}
        />
      </div>
    </ErrorBoundary>
  );
}

export default function App() {
  return <GlassClauseShell />;
}