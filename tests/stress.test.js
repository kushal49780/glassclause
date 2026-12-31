import { describe, it, expect } from 'vitest';
import { STRESS_CORPUS } from '../src/lib/stressRunner.js';
import { maskPII } from '../src/lib/piiMasker.js';
import { parseBrief, parseOfflineRules } from '../src/lib/ruleParser.js';
import { runVerificationGates } from '../src/lib/gates.js';
import { detectApplicableOptionCards, generateClientReply } from '../src/lib/optionTemplates.js';
import { generateBuildRoadmap } from '../src/lib/buildRoadmap.js';
import { canonicalize, hashCanonical } from '../src/lib/canonicalHash.js';
import { getVaultCapabilities, sanitizeProjectForPersistence, exportGlassClauseVault, importGlassClauseVault } from '../src/lib/vault.js';

describe('GlassClause 15-Case Synthetic Stress Corpus', () => {
  for (const testCase of STRESS_CORPUS) {
    it(`[${testCase.id}] ${testCase.title}`, () => {
      const result = testCase.run();
      expect(result.pass, result.summary).toBe(true);
    });
  }
});

describe('Optional Worker Fallback, Gates & Repair Retry', () => {
  it('seamlessly falls back to Offline Rule Mode on HTTP 429 rate limit', async () => {
    const masked = maskPII('Need contact form and menu. No login. Budget is ₹20,000.');
    const mockFetch429 = async () => ({ status: 429, ok: false });

    const res = await parseBrief(masked.maskedText, {
      workerUrl: 'https://example.workers.dev',
      fetchFn: mockFetch429,
    });

    expect(res.mode).toBe('fallback-429');
    expect(res.statusBadge.tone).toBe('amber');
    expect(res.statusBadge.label).toContain('429');
    expect(res.items.some((i) => i.bucket === 'Confirmed' && /contact form/i.test(i.title))).toBe(true);
    expect(res.items.some((i) => i.bucket === 'Excluded' && /login/i.test(i.title))).toBe(true);
  });

  it('falls back cleanly when Worker payload exceeds 16 KB cap', async () => {
    const huge = 'Need contact form. '.repeat(1200);
    const res = await parseBrief(huge, {
      workerUrl: 'https://example.workers.dev',
      fetchFn: async () => {
        throw new Error('Should not call fetch when >16KB');
      },
    });
    expect(res.mode).toBe('fallback-size');
    expect(res.statusBadge.tone).toBe('amber');
  });

  it('runs max 1 repair retry when AI Worker returns ungrounded quote first, then succeeds', async () => {
    const masked = maskPII('Need contact form. No login.');
    let calls = 0;
    const mockFetchRepair = async () => {
      calls += 1;
      if (calls === 1) {
        return {
          status: 200,
          ok: true,
          json: async () => ({
            items: [
              {
                id: 'ai_bad',
                title: 'Hallucinated Crypto Wallet',
                bucket: 'Confirmed',
                quote: 'Build a crypto wallet',
                clause: 'Build a crypto wallet',
              },
            ],
            terms: { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
          }),
        };
      }
      return {
        status: 200,
        ok: true,
        json: async () => ({
          items: [
            {
              id: 'ai_1',
              title: 'Contact form',
              bucket: 'Confirmed',
              quote: 'Need contact form',
              clause: 'Need contact form',
            },
            {
              id: 'ai_2',
              title: 'Login',
              bucket: 'Excluded',
              quote: 'No login',
              clause: 'No login',
            },
          ],
          terms: { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
        }),
      };
    };

    const res = await parseBrief(masked.maskedText, {
      workerUrl: 'https://example.workers.dev',
      fetchFn: mockFetchRepair,
    });

    expect(calls).toBe(2);
    expect(res.repairAttempts).toBe(1);
    expect(res.mode).toBe('live_ai');
  });

  it('blocks unbound placeholder tokens in Gate G1', () => {
    const masked = maskPII('Need contact form.');
    const g1Result = runVerificationGates(
      {
        items: [
          {
            id: 'x1',
            title: 'Send to [EMAIL_99]',
            bucket: 'Confirmed',
            quote: 'Need contact form',
            clause: 'Need contact form',
          },
        ],
        terms: { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
      },
      masked.maskedText
    );
    expect(g1Result.passed).toBe(false);
    expect(g1Result.errors[0]).toContain('[EMAIL_99]');
  });
});

describe('A/B/C Option Cards, Build Roadmap, RFC-8785 & Vault Safety', () => {
  it('keeps unselected option cards out of Confirmed and syncs 1/2/3 reply', () => {
    const text = 'Need a modern bakery website and contact form.';
    const raw = parseOfflineRules(text);
    const gated = runVerificationGates(raw, text);
    const cards = detectApplicableOptionCards(gated.items, text);

    expect(cards.some((c) => c.id === 'website_type')).toBe(true);
    expect(gated.items.some((i) => i.bucket === 'Confirmed' && /modern/i.test(i.title))).toBe(false);

    const reply = generateClientReply({
      items: gated.items,
      terms: gated.terms,
      optionCards: cards,
      selectedOptions: {},
      channel: 'whatsapp',
    });

    expect(reply).toContain('Budget range? (Currently TBC)');
    expect(reply).toContain('Website Architecture');
  });

  it('builds 5-stage roadmap skipping excluded items in Stage 1 and updates on revision', () => {
    const text = 'Need a modern bakery website with menu and contact form. No login and no payment gateway.';
    const gated = runVerificationGates(parseOfflineRules(text), text);
    const cards = detectApplicableOptionCards(gated.items, text);

    const v1 = generateBuildRoadmap({
      items: gated.items,
      terms: gated.terms,
      optionCards: cards,
      selectedOptions: { website_type: 'A' },
      version: 1,
    });

    expect(v1.title).toBe('Internal Build Roadmap (Derived from Locked Scope v1)');
    expect(v1.stages).toHaveLength(5);
    expect(v1.stages[0].skipped.some((s) => s.label.includes('Skipped:') && /login/i.test(s.label))).toBe(true);
    expect(v1.stages[1].tasks.some((t) => t.label.includes('Home (Single-Page Sections)'))).toBe(true);

    const v2 = generateBuildRoadmap({
      items: gated.items,
      terms: gated.terms,
      optionCards: cards,
      selectedOptions: { website_type: 'B' },
      version: 2,
    });

    expect(v2.title).toBe('Internal Build Roadmap (Derived from Locked Scope v2)');
    expect(v2.stages[1].tasks.some((t) => t.label.includes('Gallery'))).toBe(true);
  });

  it('masks custom toggled word chips deterministically', () => {
    const masked = maskPII('SweetCrumb bakery needs menu for SweetCrumb customers.', {
      customWords: ['SweetCrumb'],
    });
    expect(masked.maskedText).toBe('[HIDDEN_1] bakery needs menu for [HIDDEN_1] customers.');
  });

  it('computes identical async Web Crypto SHA-256 hash regardless of nested key order', async () => {
    const a = { z: { b: -0, a: 1 }, m: [1, { y: 2, x: 3 }] };
    const b = { m: [1, { x: 3, y: 2 }], z: { a: 1, b: 0 } };
    expect(canonicalize(a)).toBe(canonicalize(b));
    const ha = await hashCanonical(a);
    const hb = await hashCanonical(b);
    expect(ha.hash).toBe(hb.hash);
  });

  it('safely detects vault capabilities and strips rawInput before persistence/backup', async () => {
    const caps = getVaultCapabilities();
    expect(typeof caps.encryptedPersistenceSupported).toBe('boolean');

    const sanitized = sanitizeProjectForPersistence({
      rawInput: 'secret phone +91 98765 43210',
      maskedText: 'secret phone [PHONE_1]',
    });
    expect(sanitized.rawInput).toBeUndefined();
    expect(sanitized.maskedText).toBe('secret phone [PHONE_1]');

   const json = await exportGlassClauseVault({ maskedText: 'ok', items: [] }, '', 'single');
const restored = await importGlassClauseVault(json, '');
expect(restored.wasEncrypted).toBe(false);
expect(restored.projects[0].maskedText).toBe('ok');
  });
});
