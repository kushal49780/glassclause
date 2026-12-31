/**
 * reconcile.js
 * Late-Reply Clash Detection & Scope Reconciliation Engine.
 *
 * Compares incoming client replies or manual freelancer scope edits against
 * prior Confirmed & Excluded items to catch contradictions (CLASH) before
 * regenerating the Build Roadmap and bumping the SHA-256-linked revision chain.
 */

const CONCEPT_GROUPS = [
  {
    concept: 'auth_login',
    re: /\b(?:login|log\s*in|sign\s*in|signup|sign\s*up|account|accounts|auth|authentication|registration|customer\s+portal)\b/i,
  },
  {
    concept: 'payments',
    re: /\b(?:payment|payments|payment\s+gateway|gateway|checkout|stripe|razorpay|paytm|card\s+payment|online\s+pay)\b/i,
  },
  {
    concept: 'admin_panel',
    re: /\b(?:admin|admin\s+panel|admin\s+dashboard|cms|backoffice|backend\s+panel)\b/i,
  },
  {
    concept: 'database',
    re: /\b(?:database|db|sql|mongo|supabase|firebase)\b/i,
  },
  {
    concept: 'blog',
    re: /\b(?:blog|articles|news\s+feed)\b/i,
  },
  {
    concept: 'ecommerce_cart',
    re: /\b(?:cart|shopping\s+cart|e-?commerce|ecommerce)\b/i,
  },
  {
    concept: 'contact_form',
    re: /\b(?:contact\s+form|inquiry\s+form|enquiry\s+form)\b/i,
  },
  {
    concept: 'whatsapp',
    re: /\b(?:whatsapp|wa\s+button)\b/i,
  },
  {
    concept: 'gallery',
    re: /\b(?:gallery|photo\s+gallery|photos|images)\b/i,
  },
  {
    concept: 'menu',
    re: /\b(?:menu|price\s+list|catalog)\b/i,
  },
];

function extractConceptKeys(title = '') {
  const keys = new Set();
  const lower = String(title).toLowerCase();
  for (const group of CONCEPT_GROUPS) {
    if (group.re.test(lower)) {
      keys.add(group.concept);
    }
  }
  const tokens = lower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !/^(free|new|add|also|user|customer|client|page|feature|online|basic)$/.test(t));
  return { concepts: keys, tokens };
}

/**
 * Determine whether two feature titles refer to the same capability.
 */
export function featuresMatch(titleA = '', titleB = '') {
  const a = extractConceptKeys(titleA);
  const b = extractConceptKeys(titleB);

  for (const c of a.concepts) {
    if (b.concepts.has(c)) return true;
  }

  if (a.tokens.length === 0 || b.tokens.length === 0) return false;
  const bSet = new Set(b.tokens);
  const shared = a.tokens.filter((t) => bSet.has(t));
  const minLen = Math.min(a.tokens.length, b.tokens.length);
  return shared.length / minLen >= 0.65;
}

/**
 * Check a single proposed addition (e.g. from "+ Add Feature / Edit Scope" on Step 4)
 * against existing Excluded items.
 */
export function checkFeatureClash(featureTitle = '', existingItems = []) {
  const excluded = existingItems.filter((i) => i.bucket === 'Excluded');
  const conflict = excluded.find((ex) => featuresMatch(featureTitle, ex.title));
  if (!conflict) {
    return { hasClash: false, conflictingItem: null, message: null };
  }
  return {
    hasClash: true,
    conflictingItem: conflict,
    message: `CLASH: "${featureTitle}" conflicts with previously Excluded item "${conflict.title}" (Quote: "${conflict.quote}").`,
  };
}

/**
 * Reconcile a new incoming client reply (already parsed & verified by Gates G1-G3)
 * against prior scope items and terms.
 */
export function reconcileReply({
  previousItems = [],
  previousTerms = { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
  incomingItems = [],
  incomingTerms = { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
}) {
  const clashes = [];
  const added = [];
  const alreadyPresent = [];
  const newUnclear = [];
  const termUpdates = [];

  const prevConfirmed = previousItems.filter((i) => i.bucket === 'Confirmed');
  const prevExcluded = previousItems.filter((i) => i.bucket === 'Excluded');

  for (const incoming of incomingItems) {
    if (incoming.bucket === 'Missing (TBC)') continue;

    if (incoming.bucket === 'Confirmed') {
      const conflict = prevExcluded.find((ex) => featuresMatch(incoming.title, ex.title));
      if (conflict) {
        clashes.push({
          id: `clash_${incoming.id}`,
          type: 'EXCLUDED_TO_CONFIRMED',
          incomingItem: incoming,
          conflictingItem: conflict,
          reason: `Late reply asks for "${incoming.title}" ("${incoming.quote}"), which clashes with earlier Excluded item "${conflict.title}" ("${conflict.quote}").`,
          resolution: 'pending', // 'pending' | 'keep_original' | 'approve_change' | 'ask_client'
        });
        continue;
      }

      const duplicate = prevConfirmed.find((c) => featuresMatch(incoming.title, c.title));
      if (duplicate) {
        alreadyPresent.push(incoming);
      } else {
        added.push(incoming);
      }
      continue;
    }

    if (incoming.bucket === 'Excluded') {
      const conflict = prevConfirmed.find((c) => featuresMatch(incoming.title, c.title));
      if (conflict) {
        clashes.push({
          id: `clash_${incoming.id}`,
          type: 'CONFIRMED_TO_EXCLUDED',
          incomingItem: incoming,
          conflictingItem: conflict,
          reason: `Late reply excludes "${incoming.title}" ("${incoming.quote}"), which clashes with previously Confirmed item "${conflict.title}" ("${conflict.quote}").`,
          resolution: 'pending',
        });
        continue;
      }
      const dupExcluded = prevExcluded.find((e) => featuresMatch(incoming.title, e.title));
      if (!dupExcluded) {
        added.push(incoming);
      }
      continue;
    }

    if (incoming.bucket === 'Unclear') {
      newUnclear.push(incoming);
    }
  }

  // Reconcile commercial terms without overwriting valid prior terms with TBC
  const mergedTerms = { ...previousTerms };
  for (const field of ['budget', 'deadline', 'revisions']) {
    const prevVal = previousTerms[field] || 'TBC';
    const nextVal = incomingTerms[field] || 'TBC';
    if (nextVal !== 'TBC' && nextVal !== prevVal) {
      if (prevVal === 'TBC') {
        mergedTerms[field] = nextVal;
        termUpdates.push({ field, from: prevVal, to: nextVal, isClash: false });
      } else {
        clashes.push({
          id: `clash_term_${field}`,
          type: 'TERM_CHANGED',
          field,
          from: prevVal,
          to: nextVal,
          reason: `Late reply states ${field} "${nextVal}", conflicting with prior ${field} "${prevVal}".`,
          resolution: 'pending',
        });
      }
    }
  }

  const changelogLines = [];
  if (added.length > 0) {
    changelogLines.push(`Added ${added.map((a) => `${a.bucket}: ${a.title}`).join(', ')}`);
  }
  if (termUpdates.length > 0) {
    changelogLines.push(
      `Updated terms: ${termUpdates.map((u) => `${u.field} ${u.from} -> ${u.to}`).join(', ')}`
    );
  }
  if (clashes.length > 0) {
    changelogLines.push(`Flagged ${clashes.length} CLASH contradiction(s) requiring decision`);
  }
  if (newUnclear.length > 0) {
    changelogLines.push(`Captured ${newUnclear.length} Unclear item(s) for review`);
  }

  return {
    clashes,
    added,
    alreadyPresent,
    newUnclear,
    termUpdates,
    mergedTerms,
    hasClashes: clashes.length > 0,
    summary: changelogLines.join(' • ') || 'No net scope changes detected',
  };
}

/**
 * Pure clash-resolution state transition shared by UI & tests.
 * Supports: 'keep_original' | 'approve_change' | 'ask_client'.
 */
export function resolveClashInState({ items = [], terms = {}, clash, resolution }) {
  let nextItems = [...items];
  const nextTerms = { ...terms };
  let summary = '';

  if (resolution === 'keep_original') {
    summary = `Kept original scope — rejected conflicting "${clash.incomingItem?.title || clash.field}"`;
  } else if (resolution === 'ask_client') {
    summary = `Marked clash "${clash.incomingItem?.title || clash.field}" as Ask Client (synced to Step 3 reply)`;
  } else if (resolution === 'approve_change') {
    if (clash.type === 'EXCLUDED_TO_CONFIRMED') {
      nextItems = nextItems.filter((i) => i.id !== clash.conflictingItem.id);
      nextItems.push({ ...clash.incomingItem, gateStatus: 'VERIFIED' });
      summary = `Approved scope change: superseded "${clash.conflictingItem.title}" with Confirmed "${clash.incomingItem.title}"`;
    } else if (clash.type === 'CONFIRMED_TO_EXCLUDED') {
      nextItems = nextItems.filter((i) => i.id !== clash.conflictingItem.id);
      nextItems.push({ ...clash.incomingItem, gateStatus: 'VERIFIED' });
      summary = `Approved exclusion: superseded "${clash.conflictingItem.title}" with Excluded "${clash.incomingItem.title}"`;
    } else if (clash.type === 'TERM_CHANGED') {
      nextTerms[clash.field] = clash.to;
      summary = `Approved term update: ${clash.field} ${clash.from} -> ${clash.to}`;
    }
  }

  return { nextItems, nextTerms, summary };
}
