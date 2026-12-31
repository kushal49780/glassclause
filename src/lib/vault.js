/**
 * vault.js
 * Two-layer zero-server local-first multi-project encrypted persistence:
 *
 *   Layer A — Encrypted IndexedDB (schemaVersion: 2):
 *     - Auto-migrates legacy v1 single-brief record into a project labeled "Migrated Draft".
 *     - One non-extractable Web Crypto AES-GCM-256 CryptoKey per browser profile stored in
 *       IndexedDB `keystore` via structured clone (zero startup passphrase prompt).
 *     - Every saved project record is encrypted with a fresh random 12-byte IV on every write.
 *     - Silently calls navigator.storage?.persist?.() on init.
 *     - Atomic readwrite transactions with optimistic updatedAt/currentVersion checks +
 *       BroadcastChannel('glassclause-sync') multi-tab conflict detection.
 *     - Graceful RAM-only fallback when crypto.subtle/IndexedDB unavailable or QuotaExceededError.
 *
 *   Layer B — Permanent Disk Vault File:
 *     - Tracks lastDiskBackupAt across saves.
 *     - Feature-detects window.showSaveFilePicker (desktop Chrome/Edge) to bind and auto-write
 *       a real .glassclause.json file on disk (handling cancel/permission denial gracefully).
 *     - Firefox/mobile fallback via Download Vault Backup / Open & Restore Vault.
 *     - Optional user passphrase encryption (salted PBKDF2-SHA256 + AES-GCM-256) strictly for
 *       portable .glassclause.json export/import — never locking startup.
 *
 * Strict privacy invariant: RAW unmasked client text stays strictly in RAM and is NEVER
 * written to IndexedDB, localStorage, or disk backup files.
 */

import { EMPTY_TOKEN_COUNTERS, detectPIIInText } from './piiMasker.js';

export const SCHEMA_VERSION = 2;
const DB_NAME = 'glassclause-local-vault';
const DB_VERSION = 2;
const STORE_KEYSTORE = 'keystore';
const STORE_PROJECTS = 'projects';
const STORE_META = 'meta';
// Legacy v1 stores retained solely for seamless read-only auto-migration
const LEGACY_STORE_KEYS = 'vault_keys';
const LEGACY_STORE_STATE = 'vault_state';
const SESSION_KEY_ID = 'profile_aes_gcm_key_v2';
const LEGACY_KEY_ID = 'active_aes_gcm_key';
const LEGACY_STATE_ID = 'workspace_v1';
const BROADCAST_CHANNEL_NAME = 'glassclause-sync';

// Unique per-tab identifier so BroadcastChannel ignores self-sent events
export const CURRENT_TAB_ID = `tab_${Math.random().toString(36).slice(2, 10)}_${Date.now()}`;

// Safe session-only RAM fallback store (used when IndexedDB/WebCrypto blocked or quota exceeded)
const memoryProjects = new Map();
const memoryMeta = new Map();
let ramFallbackReason = null; // null | 'unsupported' | 'quota_exceeded' | 'error'
let storagePersistRequested = false;

export function getVaultCapabilities() {
  const hasCryptoSubtle = Boolean(
    typeof globalThis !== 'undefined' &&
      globalThis.crypto?.subtle?.generateKey &&
      globalThis.crypto?.subtle?.encrypt &&
      globalThis.crypto?.subtle?.decrypt &&
      globalThis.crypto?.getRandomValues
  );
  const hasIndexedDB = Boolean(typeof globalThis !== 'undefined' && globalThis.indexedDB);
  const hasFilePicker = Boolean(
    typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function'
  );
  const hasBroadcastChannel = Boolean(
    typeof globalThis !== 'undefined' && typeof globalThis.BroadcastChannel === 'function'
  );
  const hasStoragePersist = Boolean(
    typeof navigator !== 'undefined' && typeof navigator.storage?.persist === 'function'
  );

  return {
    hasCryptoSubtle,
    hasIndexedDB,
    hasFilePicker,
    hasBroadcastChannel,
    hasStoragePersist,
    encryptedPersistenceSupported: hasCryptoSubtle && hasIndexedDB && !ramFallbackReason,
    ramFallbackReason:
      ramFallbackReason || (!hasCryptoSubtle || !hasIndexedDB ? 'unsupported' : null),
  };
}

export function requestPersistentStorageSilently() {
  if (storagePersistRequested) return;
  storagePersistRequested = true;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.storage?.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }
  } catch {
    // Never throw in restricted contexts
  }
}

export function createProjectId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `proj_${Date.now()}_${rand}`;
}

export function computeProjectStatus(project = {}) {
  const clashes = project.clashes || [];
  if (clashes.some((c) => c.resolution === 'pending' || c.resolution === 'ask_client')) {
    return 'Clash Found';
  }
  if (project.isLocked && project.buildRoadmap) {
    return 'Roadmap Ready';
  }
  if (project.isLocked) {
    return 'Locked';
  }
  const hasUnselectedVague = (project.scopeItems || []).some(
    (i) => i.bucket === 'Unclear' && i.optionCategoryId && !project.optionSelections?.[i.optionCategoryId]
  );
  if (hasUnselectedVague) {
    return 'Awaiting Choice';
  }
  return 'Draft';
}

export function createEmptyProject(overrides = {}) {
  const now = new Date().toISOString();
  const base = {
    schemaVersion: SCHEMA_VERSION,
    projectId: overrides.projectId || createProjectId(),
    title: overrides.title || 'New Brief Draft',
    status: 'Draft',
    currentVersion: 0,
    createdAt: now,
    updatedAt: now,
    isLocked: false,
    mode: 'offline',
    lastFallbackReason: null,
    maskedBrief: '',
    tokenCounters: { ...EMPTY_TOKEN_COUNTERS },
    customHiddenWords: [],
    scopeItems: [],
    tbcEdits: { budget: 'TBC', deadline: 'TBC', revisions: 'TBC', currency: '' },
    optionSelections: {},
    whatsappReplyState: { channel: 'whatsapp', lastCopiedAt: null },
    clashes: [],
    buildRoadmap: null,
    completedStepIds: [],
    changeLog: [],
    currentHash: null,
    parentHash: null,
    interactions: [],
    ...overrides,
  };
  base.status = overrides.status || computeProjectStatus(base);
  return base;
}

/**
 * Recursively strip raw unmasked text fields so PII never touches IndexedDB, localStorage, or disk.
 */
export function sanitizeProjectForPersistence(project) {
  if (!project || typeof project !== 'object') return project;
  const copy = { ...project };
  delete copy.rawInput;
  delete copy.rawReplyInput;
  delete copy.rawQueue;
  delete copy.rawQueuedMessages;
  delete copy.rawReplyQueue;
  delete copy.rawText;

  // Enforce schemaVersion: 2
  copy.schemaVersion = SCHEMA_VERSION;
  if (!copy.tokenCounters || typeof copy.tokenCounters !== 'object') {
    copy.tokenCounters = { ...EMPTY_TOKEN_COUNTERS };
  }
  if (!Array.isArray(copy.completedStepIds)) {
    copy.completedStepIds = [];
  }
  if (!Array.isArray(copy.interactions)) {
    copy.interactions = [];
  }
  if (!Array.isArray(copy.clashes)) {
    copy.clashes = [];
  }
  if (!Array.isArray(copy.changeLog)) {
    copy.changeLog = [];
  }
  copy.status = computeProjectStatus(copy);
  return copy;
}

/**
 * Build a sanitized PII-free .glassclause.json download filename.
 */
export function buildSafeBackupFilename(projectTitle = null) {
  const datePart = new Date().toISOString().slice(0, 10);
  if (!projectTitle) {
    return `glassclause-all-projects-${datePart}.glassclause.json`;
  }
  const hasPii = detectPIIInText(projectTitle).hasPII;
  const safeSlug = hasPii
    ? 'project-backup'
    : String(projectTitle)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32) || 'project-backup';
  return `glassclause-${safeSlug}-${datePart}.glassclause.json`;
}

/**
 * Convert a legacy v1 single-brief IndexedDB / backup state into a full v2 project object.
 */
export function migrateLegacyV1State(legacyState = {}, options = {}) {
  const now = new Date().toISOString();
  const revisions = Array.isArray(legacyState.revisions) ? legacyState.revisions : [];
  const head = revisions[revisions.length - 1] || null;
  const checkedTaskMap = legacyState.checkedTaskMap || {};
  const completedStepIds = Object.keys(checkedTaskMap).filter((k) => Boolean(checkedTaskMap[k]));

  return sanitizeProjectForPersistence(
    createEmptyProject({
      projectId: options.projectId || `proj_migrated_${Date.now()}`,
      title: options.title || 'Migrated Draft',
      currentVersion: head?.version || (legacyState.isLocked ? 1 : 0),
      createdAt: legacyState.createdAt || now,
      updatedAt: legacyState.updatedAt || now,
      isLocked: Boolean(legacyState.isLocked),
      mode: legacyState.parseMeta?.mode === 'live_ai' ? 'live_ai' : 'offline',
      lastFallbackReason: legacyState.parseMeta?.fallbackReason || null,
      maskedBrief: legacyState.maskedText || legacyState.maskedBrief || '',
      tokenCounters: legacyState.tokenCounters || { ...EMPTY_TOKEN_COUNTERS },
      customHiddenWords: legacyState.customWords || legacyState.customHiddenWords || [],
      scopeItems: legacyState.items || legacyState.scopeItems || [],
      tbcEdits: {
        budget: legacyState.terms?.budget || legacyState.tbcEdits?.budget || 'TBC',
        deadline: legacyState.terms?.deadline || legacyState.tbcEdits?.deadline || 'TBC',
        revisions: legacyState.terms?.revisions || legacyState.tbcEdits?.revisions || 'TBC',
        currency: legacyState.terms?.currency || legacyState.tbcEdits?.currency || '',
      },
      optionSelections: legacyState.selectedOptions || legacyState.optionSelections || {},
      whatsappReplyState: { channel: 'whatsapp', lastCopiedAt: null },
      clashes: [],
      buildRoadmap: null,
      completedStepIds,
      changeLog: revisions,
      currentHash: head?.hash || null,
      parentHash: head?.parentHash || null,
      interactions: [
        {
          id: `int_mig_${Date.now()}`,
          type: 'migration',
          summary: 'Auto-migrated legacy v1 single-brief draft into v2 encrypted vault.',
          timestamp: now,
          version: head?.version || 0,
          hash: head?.hash || null,
          parentHash: head?.parentHash || null,
        },
      ],
    })
  );
}

/**
 * Pure merge helper for backup imports.
 * Never wipes unrelated saved projects.
 * Duplicate projectId strategy: 'skip' | 'copy' | 'replace'.
 */
export function mergeImportedProjects(
  existingProjects = [],
  incomingProjects = [],
  duplicateStrategy = 'copy'
) {
  const byId = new Map(existingProjects.map((p) => [p.projectId, sanitizeProjectForPersistence(p)]));
  const stats = { added: 0, copied: 0, replaced: 0, skipped: 0 };

  for (const rawIncoming of incomingProjects) {
    if (!rawIncoming || typeof rawIncoming !== 'object') continue;
    const incoming = sanitizeProjectForPersistence(
      rawIncoming.schemaVersion === 2
        ? rawIncoming
        : migrateLegacyV1State(rawIncoming, {
            projectId: rawIncoming.projectId,
            title: rawIncoming.title || 'Migrated Draft',
          })
    );

    if (!byId.has(incoming.projectId)) {
      byId.set(incoming.projectId, incoming);
      stats.added += 1;
      continue;
    }

    if (duplicateStrategy === 'skip') {
      stats.skipped += 1;
    } else if (duplicateStrategy === 'replace') {
      byId.set(incoming.projectId, incoming);
      stats.replaced += 1;
    } else {
      // 'copy': keep both as separate copy with a fresh projectId
      const copyId = createProjectId();
      byId.set(copyId, {
        ...incoming,
        projectId: copyId,
        title: `${incoming.title} (Copy)`.slice(0, 60),
        updatedAt: new Date().toISOString(),
      });
      stats.copied += 1;
    }
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0)
  );
  return { merged, stats };
}

function toBase64(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(arr).toString('base64');
}

function fromBase64(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function openVaultDB() {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KEYSTORE)) {
        db.createObjectStore(STORE_KEYSTORE);
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'projectId' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      // Retain legacy v1 stores if upgrading an existing DB
      if (!db.objectStoreNames.contains(LEGACY_STORE_KEYS)) {
        db.createObjectStore(LEGACY_STORE_KEYS);
      }
      if (!db.objectStoreNames.contains(LEGACY_STORE_STATE)) {
        db.createObjectStore(LEGACY_STORE_STATE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, storeName, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = key === undefined ? store.put(value) : store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function idbDelete(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function idbClear(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function getOrCreateProfileAesKey(db) {
  const existing = await idbGet(db, STORE_KEYSTORE, SESSION_KEY_ID);
  if (existing) return existing;

  const key = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable key stored via IndexedDB structured clone
    ['encrypt', 'decrypt']
  );
  await idbPut(db, STORE_KEYSTORE, SESSION_KEY_ID, key);
  return key;
}

async function encryptObjectWithKey(key, obj) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(obj));
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(cipherBuf)),
  };
}

async function decryptObjectWithKey(key, record) {
  const iv = fromBase64(record.iv);
  const ciphertext = fromBase64(record.ciphertext);
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );
  return JSON.parse(new TextDecoder().decode(plainBuf));
}

function broadcastSyncEvent(message) {
  try {
    if (typeof globalThis !== 'undefined' && typeof globalThis.BroadcastChannel === 'function') {
      const ch = new globalThis.BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.postMessage({ ...message, tabId: CURRENT_TAB_ID, sentAt: Date.now() });
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel restriction
  }
}

export function subscribeToCrossTabSync(onEvent) {
  if (typeof globalThis === 'undefined' || typeof globalThis.BroadcastChannel !== 'function') {
    return () => {};
  }
  const ch = new globalThis.BroadcastChannel(BROADCAST_CHANNEL_NAME);
  ch.onmessage = (evt) => {
    const data = evt?.data;
    if (!data || data.tabId === CURRENT_TAB_ID) return;
    onEvent(data);
  };
  return () => {
    try {
      ch.close();
    } catch {
      // ignore
    }
  };
}

function handleVaultWriteError(err) {
  if (err?.name === 'QuotaExceededError' || /quota/i.test(err?.message || '')) {
    ramFallbackReason = 'quota_exceeded';
  } else {
    ramFallbackReason = 'error';
  }
  return ramFallbackReason;
}

async function migrateLegacyV1IfPresent(db, v2Key) {
  try {
    const alreadyMigrated = await idbGet(db, STORE_META, 'migrated_v1_done');
    if (alreadyMigrated) return null;

    const legacyRecord = await idbGet(db, LEGACY_STORE_STATE, LEGACY_STATE_ID);
    const legacyKey = await idbGet(db, LEGACY_STORE_KEYS, LEGACY_KEY_ID);
    if (!legacyRecord || !legacyKey) {
      await idbPut(db, STORE_META, 'migrated_v1_done', true);
      return null;
    }

    const legacyPlain = await decryptObjectWithKey(legacyKey, legacyRecord);
    const migratedProject = migrateLegacyV1State(legacyPlain, { title: 'Migrated Draft' });
    const encrypted = await encryptObjectWithKey(v2Key, migratedProject);

    await idbPut(db, STORE_PROJECTS, undefined, {
      projectId: migratedProject.projectId,
      schemaVersion: SCHEMA_VERSION,
      updatedAt: migratedProject.updatedAt,
      currentVersion: migratedProject.currentVersion,
      ...encrypted,
    });
    await idbDelete(db, LEGACY_STORE_STATE, LEGACY_STATE_ID);
    await idbPut(db, STORE_META, 'migrated_v1_done', true);
    return migratedProject;
  } catch {
    return null;
  }
}

/**
 * Load all saved v2 projects (auto-migrating legacy v1 draft if found).
 */
export async function loadAllProjectsFromVault() {
  requestPersistentStorageSilently();
  const caps = getVaultCapabilities();
  if (!caps.encryptedPersistenceSupported) {
    const projects = Array.from(memoryProjects.values()).sort(
      (a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0)
    );
    return {
      projects,
      mode: 'memory-only',
      reason: caps.ramFallbackReason,
      migrated: false,
      lastDiskBackupAt: memoryMeta.get('lastDiskBackupAt') || null,
    };
  }

  let db;
  try {
    db = await openVaultDB();
    const key = await getOrCreateProfileAesKey(db);
    const migratedProject = await migrateLegacyV1IfPresent(db, key);
    const records = await idbGetAll(db, STORE_PROJECTS);
    const lastDiskBackupAt = (await idbGet(db, STORE_META, 'lastDiskBackupAt')) || null;

    const decrypted = [];
    for (const rec of records) {
      try {
        const plain = await decryptObjectWithKey(key, rec);
        decrypted.push(sanitizeProjectForPersistence(plain));
      } catch {
        // Skip unreadable corrupt record without crashing whole vault
      }
    }
    db.close();

    decrypted.sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));
    return {
      projects: decrypted,
      mode: 'indexeddb-aes-gcm-256',
      reason: null,
      migrated: Boolean(migratedProject),
      lastDiskBackupAt,
    };
  } catch (err) {
    try {
      db?.close();
    } catch {
      // ignore
    }
    const reason = handleVaultWriteError(err);
    return {
      projects: Array.from(memoryProjects.values()),
      mode: 'memory-only',
      reason,
      migrated: false,
      lastDiskBackupAt: memoryMeta.get('lastDiskBackupAt') || null,
    };
  }
}

export async function loadProjectFromVault(projectId) {
  const caps = getVaultCapabilities();
  if (!caps.encryptedPersistenceSupported) {
    return memoryProjects.get(projectId) || null;
  }
  let db;
  try {
    db = await openVaultDB();
    const key = await getOrCreateProfileAesKey(db);
    const rec = await idbGet(db, STORE_PROJECTS, projectId);
    db.close();
    if (!rec) return null;
    return sanitizeProjectForPersistence(await decryptObjectWithKey(key, rec));
  } catch {
    try {
      db?.close();
    } catch {
      // ignore
    }
    return memoryProjects.get(projectId) || null;
  }
}

/**
 * Atomically save a sanitized project with optimistic concurrency check (multi-tab safety)
 * and fresh random 12-byte AES-GCM-256 IV.
 */
export async function saveProjectToVault(project, { expectedUpdatedAt = null } = {}) {
  const safeProject = sanitizeProjectForPersistence(project);
  const caps = getVaultCapabilities();

  if (!caps.encryptedPersistenceSupported) {
    memoryProjects.set(safeProject.projectId, safeProject);
    broadcastSyncEvent({
      type: 'PROJECT_UPDATED',
      projectId: safeProject.projectId,
      updatedAt: safeProject.updatedAt,
      currentVersion: safeProject.currentVersion,
    });
    return {
      saved: false,
      conflict: false,
      mode: 'memory-only',
      reason: caps.ramFallbackReason,
      project: safeProject,
    };
  }

  let db;
  try {
    db = await openVaultDB();
    const key = await getOrCreateProfileAesKey(db);
    // Encrypt before opening the write transaction so IDB transaction stays alive synchronously
    const encrypted = await encryptObjectWithKey(key, safeProject);

    const txResult = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      const store = tx.objectStore(STORE_PROJECTS);
      const getReq = store.get(safeProject.projectId);

      getReq.onsuccess = () => {
        const existing = getReq.result;
        if (
          existing &&
          expectedUpdatedAt &&
          Date.parse(existing.updatedAt || 0) > Date.parse(expectedUpdatedAt)
        ) {
          tx.abort();
          resolve({ conflict: true, existingRecord: existing });
          return;
        }
        const putReq = store.put({
          projectId: safeProject.projectId,
          schemaVersion: SCHEMA_VERSION,
          updatedAt: safeProject.updatedAt,
          currentVersion: safeProject.currentVersion,
          ...encrypted,
        });
        putReq.onerror = () => reject(putReq.error);
      };
      getReq.onerror = () => reject(getReq.error);

      tx.oncomplete = () => resolve({ conflict: false });
      tx.onabort = () => resolve({ conflict: true });
      tx.onerror = () => reject(tx.error);
    });

    db.close();

    if (txResult.conflict) {
      return {
        saved: false,
        conflict: true,
        mode: 'indexeddb-aes-gcm-256',
        project: safeProject,
      };
    }

    memoryProjects.set(safeProject.projectId, safeProject);
    broadcastSyncEvent({
      type: 'PROJECT_UPDATED',
      projectId: safeProject.projectId,
      updatedAt: safeProject.updatedAt,
      currentVersion: safeProject.currentVersion,
    });

    return {
      saved: true,
      conflict: false,
      mode: 'indexeddb-aes-gcm-256',
      reason: null,
      project: safeProject,
    };
  } catch (err) {
    try {
      db?.close();
    } catch {
      // ignore
    }
    const reason = handleVaultWriteError(err);
    memoryProjects.set(safeProject.projectId, safeProject);
    return {
      saved: false,
      conflict: false,
      mode: 'memory-only',
      reason,
      project: safeProject,
    };
  }
}

export async function deleteProjectFromVault(projectId) {
  memoryProjects.delete(projectId);
  const caps = getVaultCapabilities();
  if (!caps.encryptedPersistenceSupported) return;
  try {
    const db = await openVaultDB();
    await idbDelete(db, STORE_PROJECTS, projectId);
    db.close();
    broadcastSyncEvent({ type: 'PROJECT_DELETED', projectId });
  } catch {
    // ignore
  }
}

export async function clearAllProjectsFromVault() {
  memoryProjects.clear();
  const caps = getVaultCapabilities();
  if (!caps.encryptedPersistenceSupported) return;
  try {
    const db = await openVaultDB();
    await idbClear(db, STORE_PROJECTS);
    db.close();
    broadcastSyncEvent({ type: 'VAULT_CLEARED' });
  } catch {
    // ignore
  }
}

export async function saveMetaValue(key, value) {
  memoryMeta.set(key, value);
  const caps = getVaultCapabilities();
  if (!caps.encryptedPersistenceSupported) return;
  try {
    const db = await openVaultDB();
    await idbPut(db, STORE_META, key, value);
    db.close();
  } catch {
    // ignore
  }
}

export async function loadMetaValue(key) {
  const caps = getVaultCapabilities();
  if (!caps.encryptedPersistenceSupported) {
    return memoryMeta.get(key) ?? null;
  }
  try {
    const db = await openVaultDB();
    const val = await idbGet(db, STORE_META, key);
    db.close();
    return val;
  } catch {
    return memoryMeta.get(key) ?? null;
  }
}

async function deriveKeyFromPassphrase(passphrase, salt, usages) {
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  );
}

/**
 * Export single project or all projects as portable .glassclause.json (v2 format).
 * Optional passphrase applies salted PBKDF2-SHA256 + AES-GCM-256 encryption.
 */
export async function exportGlassClauseVault(projectsInput, passphrase = '', scope = 'all') {
  const list = Array.isArray(projectsInput) ? projectsInput : [projectsInput];
  const safeProjects = list.filter(Boolean).map(sanitizeProjectForPersistence);
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    scope,
    projects: safeProjects,
  };

  if (passphrase && passphrase.trim().length > 0) {
    const caps = getVaultCapabilities();
    if (!caps.hasCryptoSubtle) {
      throw new Error('Encrypted passphrase export requires Web Crypto (HTTPS or localhost).');
    }
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const aesKey = await deriveKeyFromPassphrase(passphrase, salt, ['encrypt']);
    const plaintext = new TextEncoder().encode(JSON.stringify(payload));
    const cipherBuf = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      plaintext
    );

    return JSON.stringify(
      {
        format: 'glassclause-vault-v2',
        schemaVersion: SCHEMA_VERSION,
        encrypted: true,
        cipher: 'AES-GCM-256',
        kdf: 'PBKDF2-SHA256',
        iterations: 100000,
        salt: toBase64(salt),
        iv: toBase64(iv),
        ciphertext: toBase64(new Uint8Array(cipherBuf)),
        exportedAt: new Date().toISOString(),
      },
      null,
      2
    );
  }

  return JSON.stringify(
    {
      format: 'glassclause-vault-v2',
      schemaVersion: SCHEMA_VERSION,
      encrypted: false,
      exportedAt: new Date().toISOString(),
      payload,
    },
    null,
    2
  );
}

/**
 * Import portable .glassclause.json backup (supports v2 multi/single AND legacy v1 files).
 */
export async function importGlassClauseVault(jsonText, passphrase = '') {
  const parsed = JSON.parse(jsonText);
  if (parsed?.format !== 'glassclause-vault-v2' && parsed?.format !== 'glassclause-backup-v1') {
    throw new Error('Invalid .glassclause.json backup format.');
  }

  let rawPayload = parsed.payload;
  let wasEncrypted = false;

  if (parsed.encrypted) {
    const caps = getVaultCapabilities();
    if (!caps.hasCryptoSubtle) {
      throw new Error('Cannot decrypt backup: Web Crypto API is unavailable in this context.');
    }
    if (!passphrase) {
      throw new Error('PASSPHRASE_REQUIRED');
    }
    const salt = fromBase64(parsed.salt);
    const iv = fromBase64(parsed.iv);
    const ciphertext = fromBase64(parsed.ciphertext);
    const aesKey = await deriveKeyFromPassphrase(passphrase, salt, ['decrypt']);

    try {
      const plainBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        aesKey,
        ciphertext
      );
      rawPayload = JSON.parse(new TextDecoder().decode(plainBuf));
      wasEncrypted = true;
    } catch {
      throw new Error('Wrong passphrase or corrupted backup file.');
    }
  }

  if (parsed.format === 'glassclause-backup-v1') {
    return {
      projects: [migrateLegacyV1State(rawPayload, { title: 'Imported Draft' })],
      wasEncrypted,
      format: 'v1-migrated',
    };
  }

  const projects = Array.isArray(rawPayload?.projects)
    ? rawPayload.projects.map(sanitizeProjectForPersistence)
    : [];

  return {
    projects,
    wasEncrypted,
    format: 'v2',
  };
}

/**
 * Layer B — File System Access API disk vault file connector (Chrome/Edge desktop).
 */
export async function connectLocalVaultFile(projects = [], passphrase = '') {
  if (typeof window === 'undefined' || typeof window.showSaveFilePicker !== 'function') {
    return { connected: false, unsupported: true, error: 'File picker not supported in this browser.' };
  }
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName: buildSafeBackupFilename(null),
      types: [
        {
          description: 'GlassClause Vault Backup',
          accept: { 'application/json': ['.glassclause.json', '.json'] },
        },
      ],
    });
    const jsonText = await exportGlassClauseVault(projects, passphrase, 'all');
    const writable = await handle.createWritable();
    await writable.write(jsonText);
    await writable.close();
    const backedUpAt = new Date().toISOString();
    await saveMetaValue('lastDiskBackupAt', backedUpAt);
    return {
      connected: true,
      handle,
      fileName: handle.name || 'glassclause-vault.glassclause.json',
      lastDiskBackupAt: backedUpAt,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { connected: false, canceled: true };
    }
    return { connected: false, error: err?.message || 'Permission denied while binding vault file.' };
  }
}

export async function writeConnectedVaultFile(handle, projects = [], passphrase = '') {
  if (!handle) return { written: false, reason: 'no_handle' };
  try {
    if (typeof handle.queryPermission === 'function') {
      let perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && typeof handle.requestPermission === 'function') {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (perm !== 'granted') {
        return { written: false, reason: 'permission_denied' };
      }
    }
    const jsonText = await exportGlassClauseVault(projects, passphrase, 'all');
    const writable = await handle.createWritable();
    await writable.write(jsonText);
    await writable.close();
    const backedUpAt = new Date().toISOString();
    await saveMetaValue('lastDiskBackupAt', backedUpAt);
    return { written: true, lastDiskBackupAt: backedUpAt };
  } catch (err) {
    return { written: false, reason: err?.message || 'write_failed' };
  }
}
