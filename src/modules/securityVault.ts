/**
 * GlassClause — Module M1: Security & Encrypted Local Vault
 * Owner: Kushal (Team Leader)
 * Guarantees: Zero server chat storage, local RAM PII redaction, AES-GCM-256 encryption.
 */

export interface MaskLogEntry {
  type: 'PHONE' | 'EMAIL' | 'UPI' | 'PAN' | 'AADHAAR';
  preview: string;
  token: string;
}

export interface MaskedPayload {
  sanitizedText: string;
  strippedHeaders: number;
  redactions: MaskLogEntry[];
}

// 1. Local Device-RAM PII Masking (runs strictly in browser RAM before any API call)
export function maskPiiInRam(rawChat: string): MaskedPayload {
  const redactions: MaskLogEntry[] = [];
  let strippedHeaders = 0;

  // Strip WhatsApp export timestamps & sender names
  const cleanedLines = rawChat.split('\n').map((line) => {
    const waHeader =
      /^\[?\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM|am|pm)?\]?\s*[-–]?\s*([^:]+):\s*/;
    if (waHeader.test(line)) {
      strippedHeaders++;
      return line.replace(waHeader, '');
    }
    return line;
  });

  let text = cleanedLines.join('\n');

  const redact = (
    pattern: RegExp,
    type: MaskLogEntry['type'],
    label: string
  ) => {
    let idx = 1;
    text = text.replace(pattern, (match) => {
      const token = `[${label}_${idx++}]`;
      const preview =
        match.length > 6 ? `${match.slice(0, 3)}***${match.slice(-2)}` : '***';
      redactions.push({ type, preview, token });
      return token;
    });
  };

  redact(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, 'AADHAAR', 'AADHAAR');
  redact(/\b[A-Z]{5}[0-9]{4}[A-Z]{1}\b/g, 'PAN', 'PAN');
  redact(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, 'EMAIL', 'EMAIL');
  redact(
    /\b[a-zA-Z0-9._-]{2,}@(?:okaxis|oksbi|okicici|okhdfcbank|ybl|paytm|upi|ibl|axl|apl)\b/gi,
    'UPI',
    'UPI_ID'
  );
  redact(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, 'PHONE', 'PHONE');

  return {
    sanitizedText: text.trim(),
    strippedHeaders,
    redactions,
  };
}

// 2. Canonical SHA-256 Integrity Hash
export async function generateBriefHash(payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// 3. PBKDF2 + AES-GCM-256 Encrypted Local Vault
const VAULT_KEY = 'glassclause_aes256_vault';

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptVaultData<T>(data: T, passphrase: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(data))
  );

  const envelope = JSON.stringify({
    cipher: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
    salt: Array.from(salt),
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(encrypted)),
    savedAt: new Date().toISOString(),
  });

  localStorage.setItem(VAULT_KEY, envelope);
  return envelope;
}

export async function decryptVaultData<T>(passphrase: string): Promise<T | null> {
  const raw = localStorage.getItem(VAULT_KEY);
  if (!raw) return null;

  const parsed = JSON.parse(raw);
  const key = await deriveKey(passphrase, new Uint8Array(parsed.salt));
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(parsed.iv) },
    key,
    new Uint8Array(parsed.ciphertext)
  );

  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}
