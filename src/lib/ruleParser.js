/**
 * ruleParser.js
 * Generalized Offline Rule Mode Parser + Optional Cloudflare Worker (Groq) AI Hook.
 *
 * Design principles:
 *  - Works 100% locally with ZERO API keys (Offline Rule Mode by default).
 *  - Parses ANY arbitrary messy client message (not just presets).
 *  - Splits strictly into clauses before classifying so negations never bleed across sentences.
 *  - Never silently drops unrecognized input (routes it to Unclear with verbatim quote).
 *  - Never invents missing budget, deadline, or revisions (keeps them TBC).
 *  - Optionally calls VITE_WORKER_URL (<= 16 KB masked text) and seamlessly falls back
 *    to Offline Rule Mode on unset env, HTTP 429, network error, Turnstile fail, or timeout.
 */

import { containsPromptInjection, runVerificationGates } from './gates.js';

const MAX_WORKER_BYTES = 16 * 1024; // 16 KB cap
const DEFAULT_WORKER_TIMEOUT_MS = 10000; // 10s timeout

// Module-level FIFO queue guaranteeing max 1 active outbound Live AI call at a time.
let workerQueueTail = Promise.resolve();
let activeWorkerCalls = 0;
let peakWorkerConcurrency = 0;

function enqueueWorkerCall(taskFn) {
  const run = async () => {
    activeWorkerCalls += 1;
    if (activeWorkerCalls > peakWorkerConcurrency) {
      peakWorkerConcurrency = activeWorkerCalls;
    }
    try {
      return await taskFn();
    } finally {
      activeWorkerCalls -= 1;
    }
  };
  const nextPromise = workerQueueTail.then(run, run);
  workerQueueTail = nextPromise.catch(() => {});
  return nextPromise;
}

export function getLiveAiQueueStats() {
  return {
    activeWorkerCalls,
    peakWorkerConcurrency,
  };
}

export function resetLiveAiQueueStats() {
  peakWorkerConcurrency = 0;
}

/**
 * Parse an HTTP Retry-After header (seconds or HTTP-date) into clamped positive seconds.
 */
export function parseRetryAfterHeader(headerValue, fallbackSeconds = 15) {
  if (headerValue === null || headerValue === undefined || String(headerValue).trim() === '') {
    return fallbackSeconds;
  }
  const raw = String(headerValue).trim();
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.min(300, Math.max(1, Math.ceil(numeric)));
  }
  const parsedDate = Date.parse(raw);
  if (Number.isFinite(parsedDate)) {
    const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
    return Math.min(300, Math.max(1, diffSec));
  }
  return fallbackSeconds;
}

/**
 * Request tracker preventing stale/out-of-order AI responses from overwriting newer state
 * when a user switches projects or submits a newer brief mid-flight.
 */
export function createRequestTracker() {
  let seq = 0;
  let activeProjectId = null;
  let activeRequestId = null;
  let activeController = null;

  return {
    begin(projectId) {
      if (activeController) {
        try {
          activeController.abort();
        } catch {
          // ignore abort errors
        }
      }
      seq += 1;
      const requestId = `req_${seq}`;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      activeProjectId = projectId;
      activeRequestId = requestId;
      activeController = controller;
      return { projectId, requestId, signal: controller?.signal || undefined };
    },
    isCurrent(projectId, requestId) {
      return activeProjectId === projectId && activeRequestId === requestId;
    },
    cancelActive() {
      activeRequestId = null;
      if (activeController) {
        try {
          activeController.abort();
        } catch {
          // ignore abort errors
        }
        activeController = null;
      }
    },
    getActive() {
      return { projectId: activeProjectId, requestId: activeRequestId };
    },
  };
}

// Words that indicate an exclusion inside a clause (English + Hinglish)
const EXCLUSION_RE =
  /\b(?:no|not|never|without|don't|dont|doesn't|doesnt|won't|wont|skip|exclude|excluded|avoid|nahi|nhi|na|mat|bina|hatao|hatana)\b/i;

// Words that indicate positive build intent inside a clause (English + Hinglish)
const INTENT_RE =
  /\b(?:need|want|add|build|include|create|make|require|must\s+have|looking\s+for|give\s+me|also|plus|chahiye|banana\s+hai|banwana\s+hai|dalna\s+hai|dalna|rakhna|lagana\s+hai|karna\s+hai|hona\s+chahiye)\b/i;

// Double-negation or ambiguous phrasing inside a single clause -> REVIEW
const AMBIGUOUS_CLAUSE_RE =
  /\b(?:not\s+without|never\s+without|don'?t\s+(?:skip|exclude|avoid|remove|omit)|do\s+not\s+(?:skip|exclude|avoid|remove|omit)|can'?t\s+not|cannot\s+not|not\s+no|maybe|not\s+sure|unsure|confused|let'?s\s+see|shayad|pata\s+nahi|dekh\s+lenge)\b|\bbina\b[^.!?;\n]{0,30}\bnahi\b|\bbina\b[^.!?;\n]{0,30}\bnhi\b|\bnahi\b[^.!?;\n]{0,20}\bnahi\b/i;

// Unspecific / unclear qualifiers that should never auto-confirm into deliverables
const UNSPECIFIC_WISH_RE =
  /\b(?:vibes?|something|stuff|things?|surprise|magic|special|ideas?|feel|etc)\b/i;

// Vague terms mapped to A/B/C option categories
const VAGUE_MAPPINGS = [
  {
    categoryId: 'online_store',
    re: /\b(?:online\s+store|e-?commerce|ecommerce|online\s+order(?:ing)?|order\s+online|web\s+shop|shopping\s+site)\b/i,
  },
  {
    categoryId: 'app_scope',
    re: /\b(?:simple\s+app|mobile\s+app|web\s+app|app|portal)\b/i,
  },
  {
    categoryId: 'delivery_speed',
    re: /\b(?:fast\s+delivery|fast|quickly|quick\s+delivery|asap|urgent|jaldi)\b/i,
  },
  {
    categoryId: 'branding_visuals',
    re: /\b(?:branding|brand\s+identity|logo\s+design|logo|nice\s+design|good\s+design|clean\s+design|achha\s+design|badhiya)\b/i,
  },
  {
    categoryId: 'website_type',
    re: /\b(?:modern\s+(?:bakery\s+)?website|simple\s+(?:bakery\s+)?website|clean\s+website|professional\s+website|nice\s+website|online\s+presence|bakery\s+website|business\s+website|portfolio\s+site|website|web\s*site|site)\b/i,
  },
];

// Concrete deliverables that can be recognized even in concise bullet lists
const CONCRETE_FEATURE_PATTERNS = [
  'landing page',
  'contact form',
  'inquiry form',
  'menu page',
  'menu display',
  'menu',
  'photo gallery',
  'gallery',
  'whatsapp button',
  'whatsapp order button',
  'whatsapp chat',
  'whatsapp integration',
  'google maps',
  'google map',
  'location map',
  'map',
  'testimonials',
  'reviews section',
  'faq',
  'pricing table',
  'blog',
  'newsletter',
  'booking form',
  'appointment booking',
  'about page',
  'catalog',
  'product catalog',
  'search bar',
  'login',
  'user login',
  'customer login',
  'user accounts',
  'signup',
  'authentication',
  'payment gateway',
  'online payments',
  'online payment',
  'checkout',
  'admin panel',
  'admin dashboard',
  'dashboard',
  'database',
  'cms',
  'custom cake form',
  'cake order form',
  'order form',
  'social links',
  'instagram feed',
  'privacy policy',
  'dark mode',
  'seo',
];

const PURE_GREETING_RE =
  /^(?:hi+|hello+|hey+|namaste|good\s+(?:morning|afternoon|evening)|thanks+|thank\s+you+|please|ji|ok|okay)[!.,\s]*$/i;

let itemIdCounter = 0;
function nextItemId(prefix = 'item') {
  itemIdCounter += 1;
  return `${prefix}_${itemIdCounter}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Split arbitrary messy masked text into isolated clauses WITHOUT breaking decimal numbers,
 * abbreviations (Rs., etc.), or placeholder tokens ([EMAIL_1]).
 * Every returned clause is a verbatim substring of maskedText.
 */
export function splitIntoClauses(maskedText = '') {
  const source = String(maskedText || '');
  if (!source.trim()) return [];

  // Protect decimal numbers and common abbreviations using equal-length marker chars (\u0001)
  // so indices map 1:1 back to original maskedText for exact verbatim substring extraction.
  const dotMasked = source
    .replace(/(?<=\d)\.(?=\d)/g, '\u0001')
    .replace(/\b(Rs|Mr|Mrs|Ms|Dr|St|No|vs|approx|e\.g|i\.e)\./gi, '$1\u0001');

  const rawSentences = [];
  let startIdx = 0;
  for (let i = 0; i < dotMasked.length; i += 1) {
    const ch = dotMasked[i];
    if (ch === '.' || ch === '!' || ch === '?' || ch === ';' || ch === '\n' || ch === '\r') {
      const slice = source.slice(startIdx, i).trim();
      if (slice) rawSentences.push(slice);
      startIdx = i + 1;
    }
  }
  const tail = source.slice(startIdx).trim();
  if (tail) rawSentences.push(tail);

  // Split each sentence at contrast conjunctions & polarity transitions while keeping verbatim slices
  const clauses = [];
  const SPLIT_BOUNDARY_RE =
    /\s+(?:but|however|lekin|par|magar|except|whereas|although)\s+|\s+and\s+(?=(?:no|not|never|without|don't|dont|skip|nahi|nhi|na|mat|bina)\b)|(?<!\d),(?!\d)\s*(?=(?:no|not|never|without|don't|dont|skip|nahi|nhi|na|mat|bina|also|plus|budget|deadline|launch|deliver|revisions?|changes?|rounds?|lekin|par|magar|but|however)\b)|(?<=\b(?:chahiye|hai|hain|karo|lagao|banao|dalo|rakhna|dalna))\s*(?<!\d),(?!\d)\s*|(?<!\d),(?!\d)\s*(?=[^,.;!?\n]{1,50}\b(?:nahi|nhi|mat|bina)\b)/gi;

  for (const sentence of rawSentences) {
    const cleanSentence = sentence.replace(/^[-•*\d.)]+\s*/, (m) => {
      // Only strip bullet markers at line start if the remainder is long enough
      return sentence.length > m.length + 2 ? '' : m;
    });

    const matches = Array.from(cleanSentence.matchAll(SPLIT_BOUNDARY_RE));
    if (matches.length === 0) {
      if (cleanSentence.trim()) clauses.push(cleanSentence.trim());
      continue;
    }

    let cursor = 0;
    for (const m of matches) {
      const end = m.index ?? 0;
      const part = cleanSentence.slice(cursor, end).trim();
      if (part) clauses.push(part);

      // Advance past separator, keeping keywords like "no", "also", "budget" in the next clause!
      const sep = m[0];
      // Check if separator is just ", " or " and " before lookahead vs " but "
      if (/^,\s*$/.test(sep)) {
        cursor = end + sep.length;
      } else if (/^\s+and\s+$/i.test(sep)) {
        cursor = end + sep.length;
      } else {
        cursor = end + sep.length;
      }
    }
    const lastPart = cleanSentence.slice(cursor).trim();
    if (lastPart) clauses.push(lastPart);
  }

  return clauses.filter(Boolean);
}

function toTitleCase(str = '') {
  const cleaned = str.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Clean conversational filler from a feature phrase while preserving meaningful terms.
 */
function cleanFeaturePhrase(phrase = '') {
  let s = phrase
    .replace(/^(?:hi+|hello+|hey+|please|pls|kindly|we|i|client|also|plus|and|aur|or|only|just|sir|team)\b[\s,:-]*/gi, '')
    .replace(/^(?:i\s+need|we\s+need|need\s+a|need\s+an|need|want\s+a|want\s+an|want|build\s+a|build|make\s+a|make|create\s+a|create|add\s+a|add|include\s+a|include|require|must\s+have|looking\s+for\s+a|looking\s+for|give\s+me\s+a|give\s+me)\b[\s,:-]*/gi, '')
    .replace(/^(?:a|an|the|some|one|free|basic|extra)\b\s+/gi, '')
    .replace(/\b(?:chahiye|banana\s+hai|banwana\s+hai|dalna\s+hai|dalna|rakhna\s+hai|rakhna|lagana\s+hai|karna\s+hai|hona\s+chahiye|nahi\s+chahiye|nhi\s+chahiye|mat\s+lagao|mat\s+rakhna|mat\s+dalo|nahi|nhi|mat|skip\s+karo|bina)\b/gi, '')
    .replace(/^(?:no|not|never|without|don't|dont|skip|exclude|avoid)\b[\s,:-]*/gi, '')
    .replace(/\b(?:for\s+now|at\s+all|right\s+now|for\s+my\s+business|for\s+our\s+shop|for\s+bakery|for\s+customers|please|pls|thanks)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '')
    .trim();

  // Strip trailing dangling prepositions
  s = s.replace(/\s+(?:with|for|in|on|at|to|of|ke|ka|ki|aur)$/i, '').trim();
  return s;
}

/**
 * Extract explicit budget, deadline, and revisions from a single clean clause.
 */
function extractTermsFromClause(clause = '', terms) {
  let foundAnyTerm = false;

  // Negated term statement (e.g. "no budget decided", "deadline nahi pata") -> keep TBC
  const isNegatedTerm = /\b(?:no|not|nahi|nhi|tbd|tbc|decided\s+yet|not\s+sure)\b/i.test(clause);

  // Budget
  if (terms.budget === 'TBC' && !/\bno\s+budget\b|\bbudget\s+(?:nahi|nhi|not)\b/i.test(clause)) {
    const budgetMatch =
      clause.match(/(?:₹|rs\.?|inr|\$|usd|eur)\s*[\d,]+(?:\.\d+)?(?:\s*(?:k|lakh|lakhs|lac|cr|crore|m)\b)?/i) ||
      clause.match(/\bbudget\s*(?:is|of|:|=|around|approx|under|max|upto|up\s+to)?\s*(?:₹|rs\.?|inr|\$)?\s*[\d,]+(?:\.\d+)?(?:\s*(?:k|lakh|lakhs|lac|cr|crore)\b)?/i) ||
      clause.match(/\b[\d,]+(?:\.\d+)?\s*(?:k|lakh|lakhs|lac|cr|crore)\s*(?:rs\.?|inr|rupees|budget)\b/i);

    if (budgetMatch) {
      const val = budgetMatch[0].replace(/^budget\s*(?:is|of|:|=)?\s*/i, '').trim();
      if (/\d/.test(val)) {
        terms.budget = val;
        foundAnyTerm = true;
      }
    }
  }

  // Deadline
  if (terms.deadline === 'TBC' && !/\bno\s+deadline\b|\bdeadline\s+(?:nahi|nhi|not)\b/i.test(clause)) {
    const deadlineMatch =
      clause.match(
        /(?:within|in|by|deadline(?:\s+is)?(?:\s+of)?|launch(?:\s+in|\s+by)?|deliver(?:y)?(?:\s+in|\s+by)?|ready\s+in|complete\s+in)\s+((?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:days?|weeks?|wks?|months?|din|hafte|mahine)|next\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|end\s+of\s+(?:this\s+)?(?:week|month)|(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)|(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*,?\s*\d{4})?)|(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{4})?))/i
      ) ||
      clause.match(/\b(\d+\s+(?:days?|weeks?|months?|din|hafte|mahine))\b/i);

    if (deadlineMatch) {
      terms.deadline = (deadlineMatch[1] || deadlineMatch[0]).trim();
      foundAnyTerm = true;
    }
  }

  // Revisions
  if (terms.revisions === 'TBC' && !/\bno\s+revisions?\b|\brevisions?\s+(?:nahi|nhi|not)\b/i.test(clause)) {
    const revMatch =
      clause.match(/\b(\d+|one|two|three|four|five|unlimited)\s+(?:free\s+)?(?:revisions?|rev|rounds?(?:\s+of\s+(?:changes|edits|revisions))?|changes|edits)\b/i) ||
      clause.match(/\brevisions?\s*(?::|=|is|are)?\s*(\d+|unlimited)\b/i);

    if (revMatch) {
      terms.revisions = `${revMatch[1]} revisions`;
      foundAnyTerm = true;
    }
  }

  if (isNegatedTerm && /\b(?:budget|deadline|timeline|revisions?)\b/i.test(clause)) {
    foundAnyTerm = true;
  }

  return foundAnyTerm;
}

/**
 * Split sub-items inside a single clause (e.g. "menu, photo gallery, and WhatsApp button"
 * or "login, payment gateway, or admin panel") while keeping exact parent clause quote.
 */
function splitSubItemsInClause(clause = '') {
  // Strip outer clause phrasing first when splitting list connectors
  return clause
    .split(/\s*(?:,|&|\band\b|\baur\b|\bor\b|\bplus\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Check if a cleaned phrase matches any vague trigger category.
 */
function matchVagueCategory(text = '') {
  for (const mapping of VAGUE_MAPPINGS) {
    const m = text.match(mapping.re);
    if (m) {
      return {
        categoryId: mapping.categoryId,
        trigger: m[0],
      };
    }
  }
  return null;
}

/**
 * Check if a phrase looks like a concrete feature/deliverable.
 */
function hasConcreteDeliverable(text = '') {
  const lower = text.toLowerCase();
  if (/\blanding\s+page\b/i.test(lower)) return true;
  return CONCRETE_FEATURE_PATTERNS.some((pat) => lower.includes(pat));
}

/**
 * Strip embedded commercial term phrases from a clause before feature extraction
 * (e.g. "Need contact form in 2 weeks for ₹25,000" -> "Need contact form").
 */
function stripTermPhrases(clause = '') {
  return clause
    .replace(/(?:budget\s*(?:is|of|:|=|around|under)?\s*)?(?:₹|rs\.?|inr|\$|usd|eur)\s*[\d,]+(?:\.\d+)?(?:\s*(?:k|lakh|lakhs|lac|cr|crore|m)\b)?/gi, ' ')
    .replace(/\b(?:within|in|by|deadline(?:\s+is)?|launch(?:\s+in|\s+by)?|deliver(?:y)?(?:\s+in|\s+by)?)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:days?|weeks?|months?|din|hafte|mahine)\b/gi, ' ')
    .replace(/\b(?:\d+|one|two|three|four|five|unlimited)\s+(?:free\s+)?(?:revisions?|rev|rounds?(?:\s+of\s+(?:changes|edits|revisions))?|changes|edits)\b/gi, ' ')
    .replace(/\b(?:budget|deadline|timeline|revisions?)\s*(?:is|are|:|=)?\s*(?:tbc|tbd)?\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure deterministic Offline Rule Mode parser.
 */
export function parseOfflineRules(maskedText = '') {
  const clauses = splitIntoClauses(maskedText);
  const items = [];
  const terms = { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' };
  const injectionsBlocked = [];

  const seenKeys = new Set();
  const pushUniqueItem = (item) => {
    const key = `${item.bucket}:${item.title.toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    items.push(item);
  };

  for (const clause of clauses) {
    if (PURE_GREETING_RE.test(clause)) continue;

    // 1. Prompt-injection guard (G1)
    if (containsPromptInjection(clause)) {
      injectionsBlocked.push(clause);
      continue;
    }

    // 2. Extract Budget / Deadline / Revisions if present
    const foundTerm = extractTermsFromClause(clause, terms);

    // Prepare feature text without term numbers
    const featureCandidateClause = stripTermPhrases(clause);
    if (!featureCandidateClause || PURE_GREETING_RE.test(featureCandidateClause)) {
      continue;
    }
    // If clause was purely a term line (e.g. "Budget is $1,500" or "2 revisions"), skip creating a duplicate item
    if (foundTerm && featureCandidateClause.replace(/[,.\-:\s]/g, '').length < 3) {
      continue;
    }
    if (foundTerm && /^(?:is|for|at|by|around|approx|only|in|of)$/i.test(featureCandidateClause)) {
      continue;
    }

    // 3. Double-negation or uncertainty -> route to Unclear + REVIEW
    if (AMBIGUOUS_CLAUSE_RE.test(clause)) {
      const cleaned = cleanFeaturePhrase(featureCandidateClause) || featureCandidateClause;
      pushUniqueItem({
        id: nextItemId('rev'),
        title: toTitleCase(cleaned),
        bucket: 'Unclear',
        quote: clause,
        clause,
        category: 'ambiguous',
        vagueTrigger: null,
        optionCategoryId: null,
        needsReview: true,
        reviewReason: 'Double negation or uncertain wording in clause — needs human check',
        gateStatus: 'REVIEW',
        gateNotes: ['Offline Rule: Flagged ambiguous/double-negation clause for human review'],
      });
      continue;
    }

    // 4. Exclusion clause (English + Hinglish)
    if (EXCLUSION_RE.test(clause)) {
      const subParts = splitSubItemsInClause(featureCandidateClause);
      let addedExcluded = false;

      for (const part of subParts) {
        const cleaned = cleanFeaturePhrase(part);
        if (!cleaned || cleaned.length < 2) continue;
        // Skip pure placeholder contact phrases if someone wrote "not sure about [EMAIL_1]"
        pushUniqueItem({
          id: nextItemId('exc'),
          title: toTitleCase(cleaned),
          bucket: 'Excluded',
          quote: clause,
          clause,
          category: 'exclusion',
          vagueTrigger: null,
          optionCategoryId: null,
          needsReview: false,
          reviewReason: null,
          gateStatus: 'VERIFIED',
          gateNotes: ['Offline Rule: Clause-scoped exclusion detected'],
        });
        addedExcluded = true;
      }

      if (!addedExcluded) {
        pushUniqueItem({
          id: nextItemId('unc'),
          title: toTitleCase(clause),
          bucket: 'Unclear',
          quote: clause,
          clause,
          category: 'unrecognized',
          vagueTrigger: null,
          optionCategoryId: null,
          needsReview: true,
          reviewReason: 'Exclusion marker present but target item unclear',
          gateStatus: 'REVIEW',
          gateNotes: ['Offline Rule: Routed unclear exclusion to Unclear'],
        });
      }
      continue;
    }

    // 5. Positive Intent / Concrete Feature / Vague Request
    const hasIntent = INTENT_RE.test(clause);
    const hasConcrete = hasConcreteDeliverable(featureCandidateClause);
    const clauseVague = matchVagueCategory(featureCandidateClause);
    const isUnspecific = UNSPECIFIC_WISH_RE.test(featureCandidateClause);

    if (!isUnspecific && (hasIntent || hasConcrete || clauseVague)) {
      // Handle "Need a modern bakery website with menu and contact form"
      // Split "with ..." or list connectors to separate vague wrapper from concrete features
      const normalizedConnectors = featureCandidateClause.replace(/\bwith\b/gi, ',');
      const subParts = splitSubItemsInClause(normalizedConnectors);

      let extractedAny = false;
      for (const part of subParts) {
        const cleaned = cleanFeaturePhrase(part);
        if (!cleaned || cleaned.length < 2) continue;

        // Check if this sub-part is concrete (e.g. "Landing page", "Contact form", "Menu")
        // vs vague (e.g. "Modern bakery website", "Fast delivery", "Online store")
        const isConcrete = hasConcreteDeliverable(cleaned);
        const vague = matchVagueCategory(cleaned);

        if (vague && !/\blanding\s+page\b/i.test(cleaned) && !isConcrete) {
          pushUniqueItem({
            id: nextItemId('vag'),
            title: `${toTitleCase(cleaned)} (Needs A/B/C Choice)`,
            bucket: 'Unclear',
            quote: clause,
            clause,
            category: 'vague',
            vagueTrigger: vague.trigger,
            optionCategoryId: vague.categoryId,
            needsReview: false,
            reviewReason: null,
            gateStatus: 'UNCONFIRMED_CHOICE',
            gateNotes: ['Offline Rule: Vague term surfaced as neutral A/B/C Option Card'],
          });
          extractedAny = true;
        } else if (vague && /\b(?:modern|simple|clean|professional|nice|bakery|business|portfolio)\s+(?:web\s*)?site\b|\bonline\s+presence\b|\bsimple\s+app\b|\bonline\s+store\b|\bfast\s+delivery\b/i.test(cleaned)) {
          // Composite vague phrase like "modern bakery website" or "online presence"
          pushUniqueItem({
            id: nextItemId('vag'),
            title: `${toTitleCase(cleaned)} (Needs A/B/C Choice)`,
            bucket: 'Unclear',
            quote: clause,
            clause,
            category: 'vague',
            vagueTrigger: vague.trigger,
            optionCategoryId: vague.categoryId,
            needsReview: false,
            reviewReason: null,
            gateStatus: 'UNCONFIRMED_CHOICE',
            gateNotes: ['Offline Rule: Vague request requires A/B/C client choice'],
          });
          extractedAny = true;
        } else if (isConcrete || hasIntent) {
          // If it contains a vague modifier like "fast delivery" mixed with concrete, keep concrete Confirmed
          if (vague && /\bfast|quickly|asap|urgent|jaldi\b/i.test(cleaned) && cleaned.split(/\s+/).length <= 3) {
            pushUniqueItem({
              id: nextItemId('vag'),
              title: `${toTitleCase(cleaned)} (Needs A/B/C Choice)`,
              bucket: 'Unclear',
              quote: clause,
              clause,
              category: 'vague',
              vagueTrigger: vague.trigger,
              optionCategoryId: vague.categoryId,
              needsReview: false,
              reviewReason: null,
              gateStatus: 'UNCONFIRMED_CHOICE',
              gateNotes: ['Offline Rule: Timeline phrasing requires A/B/C phasing confirmation'],
            });
          } else if (vague && !isConcrete) {
            pushUniqueItem({
              id: nextItemId('vag'),
              title: `${toTitleCase(cleaned)} (Needs A/B/C Choice)`,
              bucket: 'Unclear',
              quote: clause,
              clause,
              category: 'vague',
              vagueTrigger: vague.trigger,
              optionCategoryId: vague.categoryId,
              needsReview: false,
              reviewReason: null,
              gateStatus: 'UNCONFIRMED_CHOICE',
              gateNotes: ['Offline Rule: Vague phrase routed to A/B/C choices'],
            });
          } else {
            pushUniqueItem({
              id: nextItemId('cnf'),
              title: toTitleCase(cleaned),
              bucket: 'Confirmed',
              quote: clause,
              clause,
              category: 'deliverable',
              vagueTrigger: null,
              optionCategoryId: null,
              needsReview: false,
              reviewReason: null,
              gateStatus: 'VERIFIED',
              gateNotes: ['Offline Rule: Concrete intent/deliverable confirmed'],
            });
          }
          extractedAny = true;
        }
      }

      if (extractedAny) continue;
    }

    // 6. Fallback: NEVER silently drop unrecognized clauses -> route to Unclear with verbatim quote
    pushUniqueItem({
      id: nextItemId('unc'),
      title: toTitleCase(featureCandidateClause),
      bucket: 'Unclear',
      quote: clause,
      clause,
      category: 'unrecognized',
      vagueTrigger: null,
      optionCategoryId: null,
      needsReview: false,
      reviewReason: 'Unrecognized phrasing — confirm if in scope or out of scope',
      gateStatus: 'VERIFIED',
      gateNotes: ['Offline Rule: Unrecognized clause preserved in Unclear (zero silent drops)'],
    });
  }

  // 7. Always append Missing (TBC) items for unstated core terms (never invent defaults!)
  if (terms.budget === 'TBC') {
    items.push({
      id: 'tbc_budget',
      title: 'Budget / Price Range (TBC)',
      bucket: 'Missing (TBC)',
      quote: 'Not stated in client brief',
      clause: '',
      category: 'term_budget',
      vagueTrigger: null,
      optionCategoryId: null,
      needsReview: false,
      reviewReason: null,
      gateStatus: 'VERIFIED',
      gateNotes: ['Deterministic Check: Budget unstated -> kept TBC'],
    });
  }
  if (terms.deadline === 'TBC') {
    items.push({
      id: 'tbc_deadline',
      title: 'Target Launch Date / Timeline (TBC)',
      bucket: 'Missing (TBC)',
      quote: 'Not stated in client brief',
      clause: '',
      category: 'term_deadline',
      vagueTrigger: null,
      optionCategoryId: null,
      needsReview: false,
      reviewReason: null,
      gateStatus: 'VERIFIED',
      gateNotes: ['Deterministic Check: Deadline unstated -> kept TBC'],
    });
  }
  if (terms.revisions === 'TBC') {
    items.push({
      id: 'tbc_revisions',
      title: 'Included Revision Rounds (TBC)',
      bucket: 'Missing (TBC)',
      quote: 'Not stated in client brief',
      clause: '',
      category: 'term_revisions',
      vagueTrigger: null,
      optionCategoryId: null,
      needsReview: false,
      reviewReason: null,
      gateStatus: 'VERIFIED',
      gateNotes: ['Deterministic Check: Revision count unstated -> kept TBC'],
    });
  }

  return {
    items,
    terms,
    injectionsBlocked,
  };
}

/**
 * Parse masked text via optional Cloudflare Worker (Groq openai/gpt-oss-20b) if configured,
 * otherwise run 100% deterministic Offline Rule Mode.
 *
 * Outbound Live AI calls are serialized through a FIFO queue (max 1 active call, 10s timeout,
 * AbortController, { projectId, requestId }). Gracefully falls back on HTTP 429 (with retry-after
 * cooldown seconds), network errors, Turnstile failures, >16 KB payloads, or gate failures.
 */
export async function parseBrief(maskedText = '', options = {}) {
  const {
    workerUrl = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_WORKER_URL || '' : '',
    turnstileToken = '',
    simulateHttp429 = false,
    simulateRetryAfterSec = 15,
    fetchFn = typeof globalThis !== 'undefined' ? globalThis.fetch : undefined,
    timeoutMs = DEFAULT_WORKER_TIMEOUT_MS,
    signal = undefined,
    projectId = null,
    requestId = null,
  } = options;

  const trimmed = String(maskedText || '').trim();
  const offlineRaw = parseOfflineRules(trimmed);
  const offlineVerified = runVerificationGates(offlineRaw, trimmed);

  if (simulateHttp429) {
    const retryAfterSeconds = parseRetryAfterHeader(simulateRetryAfterSec, 15);
    return {
      ...offlineVerified,
      projectId,
      requestId,
      mode: 'fallback-429',
      fallbackReason: `Simulated HTTP 429 Rate Limit (retry after ${retryAfterSeconds}s)`,
      retryAfterSeconds,
      retryAfterUntil: Date.now() + retryAfterSeconds * 1000,
      repairAttempts: 0,
      aborted: false,
      statusBadge: {
        tone: 'amber',
        label: `Offline Fallback (429 · ${retryAfterSeconds}s)`,
        detail: `Worker returned HTTP 429 rate limit. Retry cooldown: ${retryAfterSeconds}s. Seamlessly fell back to local Offline Rule Mode.`,
      },
    };
  }

  if (!workerUrl || typeof fetchFn !== 'function') {
    return {
      ...offlineVerified,
      projectId,
      requestId,
      mode: 'offline',
      fallbackReason: null,
      retryAfterSeconds: 0,
      retryAfterUntil: null,
      repairAttempts: 0,
      aborted: false,
      statusBadge: {
        tone: 'amber',
        label: 'Offline Rule Mode',
        detail: '100% local deterministic rule parser + gates G1–G3. Zero API keys or external calls.',
      },
    };
  }

  const byteLen = new TextEncoder().encode(trimmed).length;
  if (byteLen > MAX_WORKER_BYTES) {
    return {
      ...offlineVerified,
      projectId,
      requestId,
      mode: 'fallback-size',
      fallbackReason: `Masked payload (${byteLen} B) exceeds 16 KB Worker cap`,
      retryAfterSeconds: 0,
      retryAfterUntil: null,
      repairAttempts: 0,
      aborted: false,
      statusBadge: {
        tone: 'amber',
        label: 'Offline Fallback (16 KB Cap)',
        detail: 'Brief exceeded 16 KB Worker payload limit; processed locally in Offline Rule Mode.',
      },
    };
  }

  // Serialized FIFO Live AI call (max 1 active call at a time) with max 1 repair retry
  return enqueueWorkerCall(async () => {
    let repairAttempts = 0;
    let lastErrorReason = null;

    if (signal?.aborted) {
      return {
        ...offlineVerified,
        projectId,
        requestId,
        mode: 'offline',
        fallbackReason: 'Request superseded',
        retryAfterSeconds: 0,
        retryAfterUntil: null,
        repairAttempts: 0,
        aborted: true,
        statusBadge: {
          tone: 'amber',
          label: 'Offline Rule Mode',
          detail: 'Superseded request discarded.',
        },
      };
    }

    for (let attempt = 0; attempt <= 1; attempt += 1) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timedOut = false;
      const timer = controller
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;

      const onCallerAbort = () => controller?.abort();
      if (signal && controller) {
        signal.addEventListener('abort', onCallerAbort, { once: true });
      }

      try {
        const response = await fetchFn(workerUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            maskedText: trimmed,
            turnstileToken,
            repairFeedback: attempt === 1 ? lastErrorReason : undefined,
          }),
          signal: controller?.signal,
        });

        if (timer) clearTimeout(timer);
        if (signal && controller) signal.removeEventListener('abort', onCallerAbort);

        if (response.status === 429) {
          const retryHeader = response.headers?.get?.('retry-after') ?? response.headers?.get?.('Retry-After');
          const retryAfterSeconds = parseRetryAfterHeader(retryHeader, 15);
          return {
            ...offlineVerified,
            projectId,
            requestId,
            mode: 'fallback-429',
            fallbackReason: `Worker HTTP 429 (retry after ${retryAfterSeconds}s)`,
            retryAfterSeconds,
            retryAfterUntil: Date.now() + retryAfterSeconds * 1000,
            repairAttempts,
            aborted: false,
            statusBadge: {
              tone: 'amber',
              label: `Offline Fallback (429 · ${retryAfterSeconds}s)`,
              detail: `Worker returned HTTP 429. Cooling down for ${retryAfterSeconds}s and running local Offline Rule Mode.`,
            },
          };
        }

        if (!response.ok) {
          lastErrorReason = `Worker HTTP ${response.status}`;
          break;
        }

        const aiJson = await response.json();
        const gated = runVerificationGates(aiJson, trimmed);

        if (gated.passed) {
          return {
            ...gated,
            projectId,
            requestId,
            mode: 'live_ai',
            fallbackReason: null,
            retryAfterSeconds: 0,
            retryAfterUntil: null,
            repairAttempts,
            aborted: false,
            statusBadge: {
              tone: 'emerald',
              label: 'Live AI (Verified)',
              detail: 'Masked text processed via Groq openai/gpt-oss-20b and verified by local gates G1–G3.',
            },
          };
        }

        lastErrorReason = gated.errors.join('; ');
        if (attempt === 0) {
          repairAttempts = 1;
          continue;
        }
      } catch (err) {
        if (timer) clearTimeout(timer);
        if (signal && controller) signal.removeEventListener('abort', onCallerAbort);

        if (signal?.aborted && !timedOut) {
          return {
            ...offlineVerified,
            projectId,
            requestId,
            mode: 'offline',
            fallbackReason: 'Cancelled (project switched or superseded)',
            retryAfterSeconds: 0,
            retryAfterUntil: null,
            repairAttempts,
            aborted: true,
            statusBadge: {
              tone: 'amber',
              label: 'Offline Rule Mode',
              detail: 'Cancelled stale AI request.',
            },
          };
        }

        lastErrorReason =
          timedOut || err?.name === 'AbortError'
            ? `Worker timed out after ${Math.round(timeoutMs / 1000)}s`
            : err?.message || 'Network error';
        break;
      }
    }

    return {
      ...offlineVerified,
      projectId,
      requestId,
      mode: 'fallback-error',
      fallbackReason: lastErrorReason || 'Worker unavailable',
      retryAfterSeconds: 0,
      retryAfterUntil: null,
      repairAttempts,
      aborted: false,
      statusBadge: {
        tone: 'amber',
        label: 'Offline Fallback (Auto)',
        detail: `Worker unavailable (${lastErrorReason || 'fallback'}). Seamlessly processed locally via Offline Rule Mode.`,
      },
    };
  });
}
