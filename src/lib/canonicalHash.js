/**
 * canonicalHash.js
 * True recursive RFC-8785 (JCS) JSON Canonicalization + SHA-256 revision chaining + verifyChain().
 *
 * Key guarantees:
 *  - Recursively sorts object keys by UTF-16 code units (not localeCompare).
 *  - Preserves array order, strips all insignificant whitespace.
 *  - Normalizes -0 to 0.
 *  - Uses Web Crypto SHA-256 when available, with pure-JS SHA-256 fallback
 *    for non-HTTPS / restricted contexts so hashing & verification never crash.
 */

/**
 * Recursive RFC-8785 canonical JSON serializer.
 * @param {*} value
 * @returns {string}
 */
export function canonicalize(value) {
  if (value === null) return 'null';

  const type = typeof value;
  if (type === 'boolean') return value ? 'true' : 'false';

  if (type === 'number') {
    if (!Number.isFinite(value)) return 'null';
    // Explicitly convert -0 to "0" per RFC 8785
    if (value === 0) return '0';
    return JSON.stringify(value);
  }

  if (type === 'string') {
    return JSON.stringify(value);
  }

  if (type === 'object') {
    if (typeof value.toJSON === 'function') {
      return canonicalize(value.toJSON());
    }

    if (Array.isArray(value)) {
      const serializedItems = value.map((item) => {
        if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
          return 'null';
        }
        return canonicalize(item);
      });
      return `[${serializedItems.join(',')}]`;
    }

    // Sort object keys strictly by UTF-16 code unit order
    const keys = Object.keys(value)
      .filter((key) => {
        const propVal = value[key];
        return propVal !== undefined && typeof propVal !== 'function' && typeof propVal !== 'symbol';
      })
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`);
    return `{${entries.join(',')}}`;
  }

  return 'null';
}

// Pure-JS SHA-256 fallback (FIPS 180-4) for environments where crypto.subtle is unavailable
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

export function sha256FallbackHex(input) {
  const bytes = new TextEncoder().encode(String(input));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Compute SHA-256 hex digest of a string using Web Crypto or pure-JS fallback.
 */
export async function sha256Hex(str) {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle?.digest) {
    try {
      const encoded = new TextEncoder().encode(String(str));
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      return sha256FallbackHex(str);
    }
  }
  return sha256FallbackHex(str);
}

/**
 * Produce RFC-8785 canonical JSON string and its SHA-256 digest.
 */
export async function hashCanonical(payload) {
  const canonicalJson = canonicalize(payload);
  const hash = await sha256Hex(canonicalJson);
  return { canonicalJson, hash };
}

/**
 * Synchronous variant useful for instant UI state transitions and tests.
 */
export function hashCanonicalSync(payload) {
  const canonicalJson = canonicalize(payload);
  const hash = sha256FallbackHex(canonicalJson);
  return { canonicalJson, hash };
}

/**
 * Build a deterministic, canonical hash payload for a scope revision node.
 */
export function buildRevisionEntry({
  version,
  parentHash = null,
  items = [],
  terms = { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
  selectedOptions = {},
  summary = '',
  timestamp = new Date().toISOString(),
}) {
  const payload = {
    version,
    parentHash: parentHash || null,
    terms: {
      budget: terms.budget || 'TBC',
      deadline: terms.deadline || 'TBC',
      revisions: terms.revisions || 'TBC',
      ...(terms.currency ? { currency: terms.currency } : {}),
    },
    selectedOptions: { ...selectedOptions },
    items: items.map((i) => ({
      id: i.id,
      title: i.title,
      bucket: i.bucket,
      quote: i.quote || '',
      gateStatus: i.gateStatus || 'VERIFIED',
      source: i.source || 'client',
    })),
  };
  const { hash, canonicalJson } = hashCanonicalSync(payload);
  return {
    version,
    parentHash: parentHash || null,
    hash,
    canonicalSize: canonicalJson.length,
    payload,
    summary,
    timestamp,
  };
}

/**
 * Verify an entire revision hash chain (RFC-8785 + SHA-256 + parentHash linking).
 * Works cleanly with async Web Crypto or pure-JS fallback.
 */
export async function verifyChain(revisions = []) {
  if (!Array.isArray(revisions) || revisions.length === 0) {
    return {
      valid: true,
      empty: true,
      checkedCount: 0,
      errors: [],
      genesisHash: null,
      headHash: null,
    };
  }

  const errors = [];
  for (let i = 0; i < revisions.length; i += 1) {
    const entry = revisions[i];
    if (!entry || typeof entry !== 'object') {
      errors.push({ index: i, version: null, reason: `Entry #${i} is invalid or missing.` });
      continue;
    }

    if (i === 0) {
      if (entry.parentHash !== null && entry.parentHash !== undefined) {
        errors.push({
          index: i,
          version: entry.version,
          reason: `Genesis entry v${entry.version} must have parentHash = null (found ${entry.parentHash}).`,
        });
      }
    } else {
      const prev = revisions[i - 1];
      if (entry.parentHash !== prev.hash) {
        errors.push({
          index: i,
          version: entry.version,
          reason: `Broken parentHash link at v${entry.version}: expected ${String(prev.hash).slice(0, 12)}…, got ${String(entry.parentHash).slice(0, 12)}….`,
        });
      }
      if (Number(entry.version) <= Number(prev.version)) {
        errors.push({
          index: i,
          version: entry.version,
          reason: `Non-monotonic version sequence: v${prev.version} -> v${entry.version}.`,
        });
      }
    }

    if (!entry.payload) {
      errors.push({
        index: i,
        version: entry.version,
        reason: `Missing canonical payload snapshot at v${entry.version}; cannot re-verify digest.`,
      });
      continue;
    }

    // Ensure embedded payload parentHash & version match wrapper metadata
    if (
      entry.payload.parentHash !== (entry.parentHash || null) ||
      entry.payload.version !== entry.version
    ) {
      errors.push({
        index: i,
        version: entry.version,
        reason: `Metadata mismatch at v${entry.version}: wrapper version/parentHash differs from signed payload.`,
      });
    }

    const { hash: recomputed } = await hashCanonical(entry.payload);
    if (recomputed !== entry.hash) {
      errors.push({
        index: i,
        version: entry.version,
        reason: `Hash mismatch at v${entry.version} (possible tamper): expected ${String(entry.hash).slice(0, 12)}…, recomputed ${recomputed.slice(0, 12)}….`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    empty: false,
    checkedCount: revisions.length,
    errors,
    genesisHash: revisions[0]?.hash || null,
    headHash: revisions[revisions.length - 1]?.hash || null,
  };
}

/**
 * Synchronous chain verifier (uses pure-JS SHA-256) for instant card rendering / tests.
 */
export function verifyChainSync(revisions = []) {
  if (!Array.isArray(revisions) || revisions.length === 0) {
    return { valid: true, empty: true, checkedCount: 0, errors: [], genesisHash: null, headHash: null };
  }
  const errors = [];
  for (let i = 0; i < revisions.length; i += 1) {
    const entry = revisions[i];
    if (i === 0 && entry?.parentHash !== null && entry?.parentHash !== undefined) {
      errors.push({ index: i, version: entry?.version, reason: 'Genesis parentHash must be null.' });
    } else if (i > 0 && entry?.parentHash !== revisions[i - 1]?.hash) {
      errors.push({ index: i, version: entry?.version, reason: `Broken parentHash link at v${entry?.version}.` });
    }
    if (!entry?.payload) {
      errors.push({ index: i, version: entry?.version, reason: `Missing payload snapshot at v${entry?.version}.` });
      continue;
    }
    const { hash: recomputed } = hashCanonicalSync(entry.payload);
    if (recomputed !== entry.hash) {
      errors.push({ index: i, version: entry?.version, reason: `Hash mismatch at v${entry?.version} (tampered payload).` });
    }
  }
  return {
    valid: errors.length === 0,
    empty: false,
    checkedCount: revisions.length,
    errors,
    genesisHash: revisions[0]?.hash || null,
    headHash: revisions[revisions.length - 1]?.hash || null,
  };
}
