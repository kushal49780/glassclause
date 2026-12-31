/**
 * piiMasker.js
 * 100% browser-RAM PII & WhatsApp metadata sanitizer.
 *
 * Strict masking order prevents cross-pattern collisions (especially Email vs UPI):
 *   1. GSTIN
 *   2. PAN
 *   3. Aadhaar
 *   4. Phone (+91 / 10-digit starting 6-9, avoiding budgets/prices/years)
 *   5. Email (must contain dot TLD like .com, .in)
 *   6. UPI ID (name@bankhandle without dot TLD)
 *   7. User-toggled custom word chips
 *
 * Supports project-scoped tokenCounters so follow-up messages increment tokens
 * (e.g., [EMAIL_1] -> [EMAIL_2]) without colliding. Raw values stay strictly in RAM.
 */

export const MAX_MESSAGE_BYTES = 16 * 1024; // 16 KB UTF-8 cap

// Placeholder token guard so later regexes never touch already-masked tokens.
const TOKEN_SPLIT_RE = /(\[(?:GSTIN|PAN|AADHAAR|PHONE|EMAIL|UPI|HIDDEN)_\d+\])/g;
const IS_TOKEN_RE = /^\[(?:GSTIN|PAN|AADHAAR|PHONE|EMAIL|UPI|HIDDEN)_\d+\]$/;

// WhatsApp header formats at start of line, e.g.:
// "[12/04/2026, 9:41 AM] Rahul Bakery: "
// "[10:14 AM] Name: "
// "12/04/26, 21:41 - +91 98765 43210: "
// "4/12/2026, 9:41 pm - Sweet Crumb: "
export const WHATSAPP_HEADER_RE =
  /^(?:\[\s*(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?\s*\]|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?\s*[-–])\s*[^:\n]{1,60}:\s*/;

const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/gi;
const PAN_RE = /\b[A-Z]{5}\d{4}[A-Z]\b/gi;
const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const PHONE_RE =
  /(?:\+91[\s.-]?|0091[\s.-]?)?(?:[6-9]\d{4}[\s.-]?\d{5}|[6-9]\d{3}[\s.-]?\d{3}[\s.-]?\d{3}|[6-9]\d{9})\b/g;
const EMAIL_RE =
  /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}\b/g;
const UPI_RE = /\b[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9]{1,}\b/g;

export const EMPTY_TOKEN_COUNTERS = {
  GSTIN: 0,
  PAN: 0,
  AADHAAR: 0,
  PHONE: 0,
  EMAIL: 0,
  UPI: 0,
  HIDDEN: 0,
};

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'have', 'need', 'want',
  'build', 'make', 'create', 'include', 'skip', 'without', 'please', 'hello',
  'team', 'client', 'budget', 'deadline', 'revisions', 'modern', 'simple',
  'clean', 'fast', 'website', 'page', 'pages', 'form', 'login', 'payment',
  'whatsapp', 'email', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday',
  'saturday', 'sunday', 'january', 'february', 'march', 'april', 'june', 'july',
  'august', 'september', 'october', 'november', 'december', 'chahiye', 'nahi',
  'lekin', 'magar', 'banana', 'dalna', 'bina', 'hindi', 'english', 'maybe',
  'also', 'bhai', 'quick', 'update', 'notes', 'brief', 'project', 'draft',
]);

export function getUtf8ByteLength(text = '') {
  return new TextEncoder().encode(String(text || '')).length;
}

export function validateMessageSize(text = '', maxBytes = MAX_MESSAGE_BYTES) {
  const bytes = getUtf8ByteLength(text);
  if (bytes > maxBytes) {
    return {
      ok: false,
      bytes,
      maxBytes,
      error: `Message is ${bytes.toLocaleString()} bytes, exceeding the 16 KB (${maxBytes.toLocaleString()} bytes) cap. Split it into queued messages instead.`,
    };
  }
  return { ok: true, bytes, maxBytes, error: null };
}

/**
 * Opt-in splitter strictly on WhatsApp timestamp headers.
 * Multi-paragraph messages WITHOUT timestamp headers stay 1 single message.
 */
export function splitWhatsAppMessages(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return [];

  const lines = text.split(/\r?\n/);
  const messages = [];
  let currentLines = [];
  let sawTimestampHeader = false;

  for (const line of lines) {
    if (WHATSAPP_HEADER_RE.test(line)) {
      sawTimestampHeader = true;
      if (currentLines.length > 0) {
        const joined = currentLines.join('\n').trim();
        if (joined) messages.push(joined);
        currentLines = [];
      }
      currentLines.push(line);
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.length > 0) {
    const joined = currentLines.join('\n').trim();
    if (joined) messages.push(joined);
  }

  if (!sawTimestampHeader) {
    return [text];
  }
  return messages;
}

/**
 * Strip WhatsApp timestamp + sender prefixes line by line.
 */
export function stripWhatsAppHeaders(rawText = '') {
  const lines = String(rawText).split(/\r?\n/);
  const strippedHeaders = [];
  const cleanedLines = lines.map((line) => {
    const match = line.match(WHATSAPP_HEADER_RE);
    if (match) {
      strippedHeaders.push(match[0].trim());
      return line.slice(match[0].length);
    }
    return line;
  });

  return {
    cleanedText: cleanedLines.join('\n'),
    strippedHeaders,
  };
}

/**
 * Replace regex matches only in segments that are NOT already placeholder tokens.
 */
function replaceOutsideTokens(text, regex, replacer) {
  const parts = text.split(TOKEN_SPLIT_RE);
  return parts
    .map((part) => {
      if (IS_TOKEN_RE.test(part)) return part;
      return part.replace(regex, (...args) => replacer(...args, part));
    })
    .join('');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extract tappable candidate words (brand names, personal names, custom identifiers)
 * from masked text so users can 1-click hide/unhide sensitive words.
 */
export function extractCandidateWords(maskedText = '') {
  const words = new Set();
  const parts = maskedText.split(TOKEN_SPLIT_RE);
  for (const part of parts) {
    if (IS_TOKEN_RE.test(part)) continue;
    const matches = part.match(/\b[A-Za-z][A-Za-z0-9'&-]{2,}\b/g) || [];
    for (const rawWord of matches) {
      const cleaned = rawWord.replace(/^['-]+|['-]+$/g, '');
      if (cleaned.length < 3) continue;
      if (STOPWORDS.has(cleaned.toLowerCase())) continue;
      if (/^[A-Z]/.test(cleaned) || /[A-Z].*[a-z]/.test(cleaned)) {
        words.add(cleaned);
      }
    }
  }
  return Array.from(words).slice(0, 18);
}

/**
 * Mask PII in-memory with deterministic placeholder tokens.
 *
 * @param {string} rawText
 * @param {object} [options]
 * @param {string[]} [options.customWords] - Words manually toggled by user to hide.
 * @param {object|null} [options.initialCounters] - Project-scoped starting counters (e.g., EMAIL: 1 -> next is [EMAIL_2]).
 * @returns {object} Masked output + updated nextCounters (no raw PII stored on exported records).
 */
export function maskPII(rawText = '', options = {}) {
  const { customWords = [], initialCounters = null } = options;
  const { cleanedText, strippedHeaders } = stripWhatsAppHeaders(String(rawText || ''));

  const counters = {
    GSTIN: Number(initialCounters?.GSTIN) || 0,
    PAN: Number(initialCounters?.PAN) || 0,
    AADHAAR: Number(initialCounters?.AADHAAR) || 0,
    PHONE: Number(initialCounters?.PHONE) || 0,
    EMAIL: Number(initialCounters?.EMAIL) || 0,
    UPI: Number(initialCounters?.UPI) || 0,
    HIDDEN: Number(initialCounters?.HIDDEN) || 0,
  };

  // Value -> Token cache guarantees identical values inside this masking pass share one token
  const valueToToken = new Map();
  const tokens = [];

  const getToken = (type, rawValue) => {
    const normalized =
      type === 'EMAIL' || type === 'UPI' || type === 'GSTIN' || type === 'PAN'
        ? rawValue.toLowerCase()
        : rawValue.replace(/\s+/g, ' ').trim();
    const key = `${type}:${normalized}`;
    if (valueToToken.has(key)) {
      const existing = valueToToken.get(key);
      const entry = tokens.find((t) => t.token === existing);
      if (entry) entry.count += 1;
      return existing;
    }
    counters[type] += 1;
    const token = `[${type}_${counters[type]}]`;
    valueToToken.set(key, token);
    tokens.push({
      token,
      type,
      maskedPreview: rawValue.length > 4 ? `${rawValue.slice(0, 2)}***${rawValue.slice(-2)}` : '***',
      count: 1,
    });
    return token;
  };

  let text = cleanedText;

  // 1. GSTIN
  text = replaceOutsideTokens(text, GSTIN_RE, (match) => getToken('GSTIN', match));

  // 2. PAN
  text = replaceOutsideTokens(text, PAN_RE, (match) => getToken('PAN', match));

  // 3. Aadhaar (skip unspaced 12-digit numbers prefixed directly with a currency mark)
  text = replaceOutsideTokens(text, AADHAAR_RE, (match, offset, segment) => {
    const prefix = segment.slice(Math.max(0, offset - 8), offset);
    if (!/[\s-]/.test(match) && /(?:₹|\$|rs\.?|inr)\s*$/i.test(prefix)) {
      return match;
    }
    return getToken('AADHAAR', match);
  });

  // 4. Phone (+91 or 10-digit numbers starting 6-9, avoiding prices/budgets/years)
  text = replaceOutsideTokens(text, PHONE_RE, (match, offset, segment) => {
    const hasCountryPrefix = /^(?:\+91|0091)/.test(match);
    const prefix = segment.slice(Math.max(0, offset - 14), offset);
    const suffix = segment.slice(offset + match.length, offset + match.length + 10);

    if (!hasCountryPrefix) {
      if (/(?:₹|\$|rs\.?|inr|budget|price|cost|quote)\s*(?:is|of|:|=)?\s*$/i.test(prefix)) {
        return match;
      }
      if (/^\s*(?:\/-|rs\b|inr\b|k\b|lakh|lakhs|lac|cr|crore)/i.test(suffix)) {
        return match;
      }
      const prevChar = offset > 0 ? segment[offset - 1] : '';
      const nextChar = segment[offset + match.length] || '';
      if (/\d/.test(prevChar) || /\d/.test(nextChar)) {
        return match;
      }
    }
    return getToken('PHONE', match);
  });

  // 5. Email (must contain dot TLD)
  text = replaceOutsideTokens(text, EMAIL_RE, (match) => getToken('EMAIL', match));

  // 6. UPI ID (no dot TLD; skip only if followed by a domain suffix like .com / .in)
  text = replaceOutsideTokens(text, UPI_RE, (match, offset, segment) => {
    const trailing = segment.slice(offset + match.length);
    if (/^\.[a-zA-Z]{2,}/.test(trailing)) {
      return match;
    }
    return getToken('UPI', match);
  });

  // 7. User-toggled custom word chips (sorted longest-first to avoid partial overwrites)
  const uniqueCustom = Array.from(
    new Set(customWords.map((w) => String(w || '').trim()).filter((w) => w.length >= 2))
  ).sort((a, b) => b.length - a.length);

  for (const word of uniqueCustom) {
    const wordRe = new RegExp(`\\b${escapeRegExp(word)}\\b`, 'gi');
    text = replaceOutsideTokens(text, wordRe, (match) => getToken('HIDDEN', match));
  }

  const candidateWords = extractCandidateWords(text);

  return {
    maskedText: text,
    rawCleanedText: cleanedText,
    strippedHeaders,
    tokens,
    candidateWords,
    nextCounters: counters,
    stats: {
      totalMasked: tokens.reduce((acc, t) => acc + t.count, 0),
      uniqueTokens: tokens.length,
      strippedHeadersCount: strippedHeaders.length,
      byType: counters,
    },
  };
}

/**
 * Check if a user-entered string (like a project alias/title) appears to contain raw PII.
 */
export function detectPIIInText(text = '') {
  const sample = String(text || '');
  const foundTypes = [];
  if (new RegExp(GSTIN_RE.source, 'i').test(sample)) foundTypes.push('GSTIN');
  if (new RegExp(PAN_RE.source, 'i').test(sample)) foundTypes.push('PAN');
  if (new RegExp(AADHAAR_RE.source).test(sample)) foundTypes.push('Aadhaar');

  const phoneMatch = sample.match(new RegExp(PHONE_RE.source, 'g')) || [];
  if (
    phoneMatch.some((m) => {
      const idx = sample.indexOf(m);
      const prefix = sample.slice(Math.max(0, idx - 10), idx);
      return /^(?:\+91|0091)/.test(m) || !/(?:₹|\$|rs\.?|inr)\s*$/i.test(prefix);
    })
  ) {
    foundTypes.push('Phone');
  }

  if (new RegExp(EMAIL_RE.source).test(sample)) foundTypes.push('Email');
  const withoutEmail = sample.replace(new RegExp(EMAIL_RE.source, 'g'), ' ');
  if (new RegExp(UPI_RE.source).test(withoutEmail)) foundTypes.push('UPI');

  return {
    hasPII: foundTypes.length > 0,
    types: Array.from(new Set(foundTypes)),
  };
}

/**
 * Derive a safe, PII-free project title from masked brief text & parsed scope items.
 * Never includes raw phone, email, UPI, PAN, GSTIN, or Aadhaar strings.
 */
export function deriveSafeProjectTitle(maskedBrief = '', scopeItems = [], fallback = 'Untitled Brief') {
  const lower = String(maskedBrief || '').toLowerCase();

  // Prefer crisp category-style aliases that avoid leaking client names or PII
  const categoryPatterns = [
    { re: /\bbakery\b/, label: 'Bakery Website Brief' },
    { re: /\bcafe\b|\bchai\b|\bbistro\b|\brestaurant\b/, label: 'Cafe & Food Site Brief' },
    { re: /\be-?commerce\b|\bonline\s+store\b|\bshop\b/, label: 'Online Store Brief' },
    { re: /\bportfolio\b/, label: 'Portfolio Website Brief' },
    { re: /\bdashboard\b|\bportal\b/, label: 'Web Portal Brief' },
    { re: /\bmobile\s+app\b|\bweb\s+app\b|\bapp\b/, label: 'App Scope Brief' },
    { re: /\blanding\s+page\b/, label: 'Landing Page Brief' },
    { re: /\bwebsite\b|\bweb\s*site\b|\bsite\b/, label: 'Website Scope Brief' },
  ];

  for (const cat of categoryPatterns) {
    if (cat.re.test(lower)) {
      return cat.label;
    }
  }

  const firstConfirmed = scopeItems.find((i) => i.bucket === 'Confirmed' && i.title);
  if (firstConfirmed) {
    const scrubbed = maskPII(firstConfirmed.title).maskedText
      .replace(/\[(?:GSTIN|PAN|AADHAAR|PHONE|EMAIL|UPI|HIDDEN)_\d+\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 38);
    if (scrubbed.length >= 3) return `${scrubbed} Brief`;
  }

  const cleanText = maskPII(maskedBrief).maskedText
    .replace(/\[(?:GSTIN|PAN|AADHAAR|PHONE|EMAIL|UPI|HIDDEN)_\d+\]/g, '')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanText.length >= 3) {
    const words = cleanText
      .split(' ')
      .filter((w) => w.length > 2 && !STOPWORDS.has(w.toLowerCase()))
      .slice(0, 4)
      .join(' ');
    if (words.length >= 3) {
      return words.charAt(0).toUpperCase() + words.slice(1).slice(0, 35);
    }
  }

  return fallback;
}
