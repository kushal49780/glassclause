# GlassClause
**Live Demo:** https://glassclause.navybuilds.workers.dev/

**By Team Code and Pitch**

A local-first, privacy-first freelance scope clarity and build-roadmap app that transforms messy client WhatsApp/email briefs into quote-backed agreements, neutral A/B/C option cards, clash-checked revisions, multi-project encrypted History, and an auto-revising 5-stage Internal Build Roadmap.

---

## Honest Storage & AI Boundaries
- **Default $0 Stack (Offline Rule Mode):** Runs 100% in your browser with **zero API keys**, **zero logins**, **zero cloud database**, and **zero outbound requests**.
- **Local-First Persistence (No Server Needed):**
  - **Layer A — Encrypted IndexedDB (`schemaVersion: 2`):** Uses one non-extractable Web Crypto `AES-GCM-256` key per browser profile with a fresh 12-byte random IV per write, auto-migrating legacy v1 drafts into `"Migrated Draft"`. Requests `navigator.storage.persist()` silently and supports cross-tab conflict detection via `BroadcastChannel('glassclause-sync')`.
  - **Layer B — Permanent Disk Vault File:** Supports `window.showSaveFilePicker` on desktop Chrome/Edge to auto-write `.glassclause.json` updates directly to disk, with 1-click Download/Restore fallback on Firefox/mobile. Optional passphrase encryption (salted PBKDF2-SHA256) applies strictly to portable `.glassclause.json` backups — never blocking startup.
  - **Raw PII Stays in RAM Only:** Unmasked client messages never touch IndexedDB, `localStorage`, or disk backup files.
  - **Browser Restriction Fallback:** If `crypto.subtle` or IndexedDB is unavailable (or storage quota is exceeded), GlassClause switches gracefully to session-only RAM storage with a clear amber warning banner.
- **Optional Live AI Hook:** When `VITE_WORKER_URL` is configured, masked text (`<= 16 KB`) is queued serially (max 1 active request, 10s timeout, `AbortController`) to a stateless Cloudflare Worker calling Groq (`openai/gpt-oss-20b`). On unset URL, timeout, Turnstile fail, or HTTP `429`, GlassClause surfaces any `Retry-After` countdown and seamlessly falls back to Offline Rule Mode.

---

## Core Modules & Workflow
- **Tabs:** `1. Paste Brief` | `2. Review Scope` | `3. Options & Reply` | `4. Build Roadmap` | `5. Follow-Up Clash` | `6. Proof & Tests` | `History`
- **Core Modules (`src/lib/`):**
  - `piiMasker.js` — Strict regex order (GSTIN → PAN → Aadhaar → Phone → Email → UPI → custom hidden words), WhatsApp header stripping, project-scoped `tokenCounters`, 16 KB cap, opt-in WhatsApp timestamp splitter, PII-free title helpers
  - `ruleParser.js` — Generalized English/Hinglish clause parser + FIFO Live AI hook with `Retry-After` & stale-request discard
  - `gates.js` — G1 Zod/injection/token binding, G2 verbatim masked overlap, G3 clause-first ±40-char negation + double-negation `REVIEW` flagging
  - `optionTemplates.js` — Zero-prompt A/B/C option cards + synced `1/2/3` WhatsApp/Email replies (including `"Ask Client"` clashes)
  - `buildRoadmap.js` — 5-stage auto-revising Internal Build Roadmap (`Freelancer Added — Needs Client OK` badges & Stage 1 exclusion skips)
  - `reconcile.js` — Late-reply clash detection + 3-way resolution (`Keep Original` / `Approve Change` / `Ask Client`)
  - `canonicalHash.js` — True recursive RFC-8785 (JCS) serialization + SHA-256 `parentHash` chain + `verifyChain()`
  - `vault.js` — Two-layer encrypted multi-project persistence, v1→v2 migration, safe merge imports, File System Access API
  - `exportPdf.js` — Strictly HTML-entity-escaped printable Client Agreement (`@media print`, zero `dangerouslySetInnerHTML`)

---

## Run Locally

```bash
npm install
npm test
npm run dev
```

Open `http://localhost:5173`. No `.env` file or API key is required.

---

## Deploy `dist/` to Cloudflare Pages (Direct Upload)

1. Build the static bundle:
   ```bash
   npm run build
   ```
2. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Direct Upload (Drag & Drop)** and upload the `dist/` folder (or run `npx wrangler pages deploy dist`).
3. Optional AI proxy setup: see [`README_FOR_KUSHAL.md`](./README_FOR_KUSHAL.md).

---

## Rule 08 — AI Tools Disclosure
In compliance with hackathon Rule 08 transparency guidelines, **Antigravity** and **Gemini** were used during development to assist with code scaffolding, refactoring, documentation, and unit/stress test authoring. All PII masking, verification gates (G1–G3), RFC-8785 hashing, chain verification, clash resolution, and test assertions execute deterministically in local code (`src/lib/` and `tests/stress.test.js`).
