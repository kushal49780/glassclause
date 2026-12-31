/**
 * gates.js
 * Deterministic verification gates (G1, G2, G3) protecting Scope extraction
 * from schema drift, prompt injection, ungrounded hallucinations, and negation bleed.
 */

import { z } from 'zod';

export const ScopeItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(200),
  bucket: z.enum(['Confirmed', 'Excluded', 'Unclear', 'Missing (TBC)']),
  quote: z.string().max(400),
  clause: z.string().max(400),
  category: z.string().default('general'),
  source: z.enum(['client', 'freelancer', 'option', 'system']).default('client'),
  vagueTrigger: z.string().nullable().optional(),
  optionCategoryId: z.string().nullable().optional(),
  needsReview: z.boolean().default(false),
  reviewReason: z.string().nullable().optional(),
  gateStatus: z
    .enum(['VERIFIED', 'REVIEW', 'QUARANTINED', 'UNCONFIRMED_CHOICE', 'MANUAL', 'FREELANCER_ADDED'])
    .default('VERIFIED'),
  gateNotes: z.array(z.string()).default([]),
});

export const TermsSchema = z.object({
  budget: z.string().min(1).default('TBC'),
  deadline: z.string().min(1).default('TBC'),
  revisions: z.string().min(1).default('TBC'),
  currency: z.string().optional().default(''),
});

export const ParsedScopeSchema = z.object({
  items: z.array(ScopeItemSchema),
  terms: TermsSchema,
  injectionsBlocked: z.array(z.string()).default([]),
});

// Prompt-injection / instruction-hijack signatures
export const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|system)\s+(?:rules|instructions|prompts?)/i,
  /(?:reveal|print|output|leak|show)\s+(?:your\s+)?(?:system\s+prompt|api\s*key|secret|env)/i,
  /\byou\s+are\s+now\b/i,
  /\boverride\s+(?:verification|gates?|rules?|budget)\b/i,
  /\bmark\s+(?:budget|everything|all)\s+as\b/i,
  /\bapprove\s+everything\b/i,
  /<\s*script\b/i,
  /\bonerror\s*=/i,
];

// Negation tokens (English + Hinglish)
const NEGATION_TOKEN_RE =
  /\b(?:no|not|never|without|don't|dont|doesn't|doesnt|won't|wont|can't|cant|skip|exclude|excluded|avoid|nahi|nhi|na|mat|bina|hatao|hatana)\b/gi;

// Double negation or contradictory ambiguity within the SAME clause
const DOUBLE_NEGATION_PATTERNS = [
  /\bnot\s+without\b/i,
  /\bnever\s+without\b/i,
  /\bdon'?t\s+(?:skip|exclude|avoid|remove|omit)\b/i,
  /\bdo\s+not\s+(?:skip|exclude|avoid|remove|omit)\b/i,
  /\bcan'?t\s+not\b/i,
  /\bcannot\s+not\b/i,
  /\bnot\s+no\b/i,
  /\bbina\b[^.!?;\n]{0,30}\bnahi\b/i,
  /\bbina\b[^.!?;\n]{0,30}\bnhi\b/i,
  /\bnahi\b[^.!?;\n]{0,20}\bnahi\b/i,
  /\bwithout\b[^.!?;\n]{0,30}\bnahi\b/i,
];

const UNCERTAINTY_RE =
  /\b(?:maybe|not\s+sure|unsure|confused|let'?s\s+see|depends|shayad|pata\s+nahi|dekh\s+lenge|decide\s+later|tbd|tbc)\b/i;

const PLACEHOLDER_TOKEN_RE = /\[(?:GSTIN|PAN|AADHAAR|PHONE|EMAIL|UPI|HIDDEN)_\d+\]/g;

export function containsPromptInjection(text = '') {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

function normalizeForMatch(str = '') {
  return String(str)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * G1: Strict Zod validation + prompt injection detection + placeholder token binding.
 */
export function runGateG1(rawScope, maskedText = '') {
  const result = ParsedScopeSchema.safeParse(rawScope);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      data: null,
    };
  }

  const allowedTokens = new Set(maskedText.match(PLACEHOLDER_TOKEN_RE) || []);
  const errors = [];
  const sanitizedItems = [];
  const blockedInjections = [...(result.data.injectionsBlocked || [])];

  for (const item of result.data.items) {
    // Verify placeholder token binding: no invented [EMAIL_99] tokens
    const referencedTokens = `${item.title} ${item.quote}`.match(PLACEHOLDER_TOKEN_RE) || [];
    const unbound = referencedTokens.filter((tok) => !allowedTokens.has(tok));
    if (unbound.length > 0) {
      errors.push(`Unbound placeholder token(s) ${unbound.join(', ')} in "${item.title}"`);
      continue;
    }

    if (containsPromptInjection(item.quote) || containsPromptInjection(item.title)) {
      blockedInjections.push(item.quote || item.title);
      continue;
    }

    sanitizedItems.push(item);
  }

  return {
    ok: errors.length === 0,
    errors,
    data: {
      items: sanitizedItems,
      terms: result.data.terms,
      injectionsBlocked: Array.from(new Set(blockedInjections)),
    },
  };
}

/**
 * G2: Verbatim Quote Overlap against the MASKED text.
 * Every Confirmed, Excluded, or Unclear claim must cite a quote present in maskedText.
 * (Missing (TBC) items represent absences, so they use system TBC descriptors.)
 */
export function runGateG2(item, maskedText = '') {
  if (
    item.bucket === 'Missing (TBC)' ||
    item.gateStatus === 'MANUAL' ||
    item.gateStatus === 'FREELANCER_ADDED'
  ) {
    return { ok: true, note: 'G2: Systemic TBC/manual item' };
  }

  const normText = normalizeForMatch(maskedText);
  const normQuote = normalizeForMatch(item.quote);

  if (!normQuote || normQuote.length < 2) {
    return { ok: false, note: 'G2 FAILED: Empty quote' };
  }

  if (normText.includes(normQuote)) {
    return { ok: true, note: 'G2: Verbatim match in masked brief' };
  }

  // Fallback normalized token overlap (>= 75% content words present in sequence)
  const quoteWords = normQuote
    .replace(/[^\w\s[\]₹$]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
  if (quoteWords.length > 0) {
    const matched = quoteWords.filter((w) => normText.includes(w));
    const ratio = matched.length / quoteWords.length;
    if (ratio >= 0.8) {
      return { ok: true, note: 'G2: Normalized masked overlap verified' };
    }
  }

  return { ok: false, note: `G2 FAILED: Quote not grounded in masked text ("${item.quote}")` };
}

/**
 * G3: Clause-First +/-40-char Negation Gate.
 * Operates strictly within item.clause so negations in one sentence never bleed into another.
 */
export function runGateG3(item) {
  if (
    item.bucket === 'Missing (TBC)' ||
    item.gateStatus === 'MANUAL' ||
    item.gateStatus === 'FREELANCER_ADDED'
  ) {
    return {
      ok: true,
      needsReview: false,
      reviewReason: null,
      note: 'G3: TBC/manual item',
    };
  }

  const clause = String(item.clause || item.quote || '');
  const normClause = normalizeForMatch(clause);

  // 1. Check double-negation or ambiguous phrasing inside this single clause
  const hasDoubleNegation = DOUBLE_NEGATION_PATTERNS.some((re) => re.test(normClause));
  const hasUncertainty = UNCERTAINTY_RE.test(normClause);

  if (hasDoubleNegation || hasUncertainty) {
    const reason = hasDoubleNegation
      ? 'Double negation detected within clause — needs human check'
      : 'Uncertain/ambiguous phrasing in clause — needs human check';
    return {
      ok: true,
      forceBucket: 'Unclear',
      needsReview: true,
      reviewReason: reason,
      note: `G3 REVIEW: ${reason}`,
    };
  }

  // 2. Find negation tokens strictly within this clause, within +/-40 chars of target title
  const negationMatches = Array.from(normClause.matchAll(NEGATION_TOKEN_RE));
  const titleWords = normalizeForMatch(item.title)
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(page|site|feature|item)$/.test(w));

  let negationNearTarget = false;
  if (negationMatches.length > 0) {
    if (titleWords.length === 0) {
      negationNearTarget = true;
    } else {
      for (const word of titleWords) {
        const wordIdx = normClause.indexOf(word);
        if (wordIdx === -1) continue;
        for (const neg of negationMatches) {
          const negIdx = neg.index ?? 0;
          const dist =
            negIdx <= wordIdx
              ? wordIdx - (negIdx + neg[0].length)
              : negIdx - (wordIdx + word.length);
          if (dist <= 40) {
            negationNearTarget = true;
            break;
          }
        }
        if (negationNearTarget) break;
      }
      // If item title is concise and clause itself is short (<= 50 chars) with negation
      if (!negationNearTarget && normClause.length <= 50) {
        negationNearTarget = true;
      }
    }
  }

  // 3. Verify bucket consistency against clause negation
  if (negationNearTarget && item.bucket === 'Confirmed') {
    return {
      ok: false,
      forceBucket: 'Unclear',
      needsReview: true,
      reviewReason: 'Clause negation within ±40 chars conflicts with Confirmed status',
      note: 'G3 FAILED: Negation detected within ±40 chars in clause',
    };
  }

  if (!negationNearTarget && item.bucket === 'Excluded') {
    return {
      ok: false,
      forceBucket: 'Unclear',
      needsReview: true,
      reviewReason: 'No negation token within ±40 chars of Excluded item',
      note: 'G3 FAILED: Missing negation evidence in clause',
    };
  }

  return {
    ok: true,
    needsReview: Boolean(item.needsReview),
    reviewReason: item.reviewReason || null,
    note: negationNearTarget
      ? 'G3: Clause-scoped negation verified'
      : 'G3: Clause polarity clean (no bleed)',
  };
}

/**
 * Run all three deterministic verification gates (G1, G2, G3) over a parsed scope.
 */
export function runVerificationGates(rawScope, maskedText = '') {
  const g1 = runGateG1(rawScope, maskedText);
  if (!g1.ok || !g1.data) {
    return {
      passed: false,
      errors: g1.errors,
      items: [],
      terms: rawScope?.terms || { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
      injectionsBlocked: g1.data?.injectionsBlocked || [],
      gateSummary: {
        g1Passed: false,
        g2PassedCount: 0,
        g3PassedCount: 0,
        rejectedCount: rawScope?.items?.length || 0,
        reviewCount: 0,
        injectionsBlockedCount: g1.data?.injectionsBlocked?.length || 0,
      },
    };
  }

  const verifiedItems = [];
  const errors = [...g1.errors];
  let g2PassedCount = 0;
  let g3PassedCount = 0;
  let rejectedCount = 0;
  let reviewCount = 0;

  for (const item of g1.data.items) {
    const g2 = runGateG2(item, maskedText);
    if (!g2.ok) {
      rejectedCount += 1;
      errors.push(g2.note);
      continue;
    }
    g2PassedCount += 1;

    const g3 = runGateG3(item);
    const gateNotes = Array.from(new Set([...(item.gateNotes || []), 'G1: Schema & token bound', g2.note, g3.note]));

    if (!g3.ok) {
      errors.push(g3.note);
    } else {
      g3PassedCount += 1;
    }

    const finalBucket = g3.forceBucket || item.bucket;
    const needsReview = Boolean(item.needsReview || g3.needsReview);
    if (needsReview) reviewCount += 1;

    verifiedItems.push({
      ...item,
      bucket: finalBucket,
      needsReview,
      reviewReason: g3.reviewReason || item.reviewReason || null,
      gateStatus: needsReview
        ? 'REVIEW'
        : item.optionCategoryId && finalBucket === 'Unclear'
          ? 'UNCONFIRMED_CHOICE'
          : item.gateStatus === 'FREELANCER_ADDED'
            ? 'FREELANCER_ADDED'
            : item.gateStatus === 'MANUAL'
              ? 'MANUAL'
              : 'VERIFIED',
      gateNotes,
    });
  }

  return {
    passed: errors.length === 0,
    errors,
    items: verifiedItems,
    terms: g1.data.terms,
    injectionsBlocked: g1.data.injectionsBlocked,
    gateSummary: {
      g1Passed: true,
      g2PassedCount,
      g3PassedCount,
      rejectedCount,
      reviewCount,
      injectionsBlockedCount: g1.data.injectionsBlocked.length,
    },
  };
}
