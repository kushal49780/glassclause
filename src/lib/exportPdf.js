/**
 * exportPdf.js
 * Strictly HTML-escaped printable Client Agreement PDF export (@media print).
 *
 * Security invariants:
 *  - Strictly escapes &, <, >, ", ' in every interpolated value.
 *  - Zero dangerouslySetInnerHTML anywhere in the app.
 *  - Clean toggle: Client Agreement only vs. Include Internal Build Roadmap.
 */

export function escapeHtml(value = '') {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderListItems(items, emptyText) {
  if (!items || items.length === 0) {
    return `<li class="muted">${escapeHtml(emptyText)}</li>`;
  }
  return items
    .map((item) => {
      const freelancerTag =
        item.source === 'freelancer' || item.gateStatus === 'FREELANCER_ADDED'
          ? ' <span class="tag-amber">Freelancer Added — Needs Client OK</span>'
          : '';
      return `<li><strong>${escapeHtml(item.title)}</strong>${freelancerTag}${
        item.quote ? `<div class="quote">Quote: &ldquo;${escapeHtml(item.quote)}&rdquo;</div>` : ''
      }</li>`;
    })
    .join('');
}

/**
 * Generate a standalone, strictly escaped printable HTML document.
 */
export function buildAgreementHtml({
  projectTitle = 'GlassClause Scope Agreement',
  items = [],
  terms = { budget: 'TBC', deadline: 'TBC', revisions: 'TBC', currency: '' },
  optionCards = [],
  selectedOptions = {},
  clashes = [],
  version = 1,
  currentHash = '',
  parentHash = null,
  chainVerified = null,
  maskedText = '',
  roadmap = null,
  includeRoadmap = false,
}) {
  const confirmed = items.filter((i) => i.bucket === 'Confirmed');
  const excluded = items.filter((i) => i.bucket === 'Excluded');
  const unclear = items.filter((i) => i.bucket === 'Unclear');
  const missingTbc = items.filter((i) => i.bucket === 'Missing (TBC)');
  const askClientClashes = (clashes || []).filter((c) => c.resolution === 'ask_client');

  const chosenOptions = optionCards
    .map((card) => {
      const choice = card.choices.find((c) => c.key === selectedOptions[card.id]);
      return choice ? { cardTitle: card.title, choiceLabel: choice.label, summary: choice.summary } : null;
    })
    .filter(Boolean);

  const openOptions = optionCards.filter((card) => !selectedOptions[card.id]);

  const budgetDisplay =
    terms.budget && terms.budget !== 'TBC' && terms.currency
      ? `${terms.budget} (${terms.currency})`
      : terms.budget || 'TBC';

  let roadmapHtml = '';
  if (includeRoadmap && roadmap) {
    const stageSections = roadmap.stages
      .map((stage) => {
        const skippedHtml = (stage.skipped || [])
          .map((s) => `<li class="skipped">${escapeHtml(s.label)}</li>`)
          .join('');
        const tasksHtml = stage.tasks
          .map((t) => {
            const tagHtml = t.sourceTag
              ? ` <span class="tag-amber">${escapeHtml(t.sourceTag)}</span>`
              : '';
            return `<li>[${t.checked ? 'x' : ' '}] ${escapeHtml(t.label)}${tagHtml}</li>`;
          })
          .join('');
        return `
          <div class="stage">
            <h4>${escapeHtml(stage.title)}</h4>
            <ul>${skippedHtml}${tasksHtml}</ul>
          </div>`;
      })
      .join('');

    roadmapHtml = `
      <div class="page-break"></div>
      <section class="internal-roadmap">
        <div class="internal-banner">${escapeHtml(roadmap.title)}</div>
        <p class="muted">${escapeHtml(roadmap.disclaimer)}</p>
        ${stageSections}
      </section>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(projectTitle)} — Scope Agreement v${escapeHtml(version)}</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 32px; line-height: 1.5; }
    header { border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 8px; }
    h1 { font-size: 20px; margin: 0; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #334155; margin-top: 22px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    h4 { font-size: 14px; margin: 14px 0 6px; color: #0f172a; }
    .meta { font-size: 12px; color: #475569; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 14px 0; }
    .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .card .label { font-size: 11px; text-transform: uppercase; color: #64748b; }
    .card .val { font-size: 15px; font-weight: 700; margin-top: 2px; }
    ul { padding-left: 18px; margin: 8px 0; }
    li { margin-bottom: 8px; }
    .quote { font-size: 12px; color: #475569; font-style: italic; margin-top: 2px; }
    .muted { color: #64748b; font-size: 13px; }
    .tag-amber { display: inline-block; font-size: 10px; font-weight: 700; color: #92400e; background: #fef3c7; border: 1px solid #f59e0b; border-radius: 4px; padding: 1px 6px; margin-left: 4px; }
    .hash-box { font-family: ui-monospace, monospace; font-size: 11px; background: #f1f5f9; padding: 10px; border-radius: 6px; word-break: break-all; margin-top: 12px; border: 1px solid #cbd5e1; }
    .page-break { page-break-before: always; }
    .internal-banner { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 10px 14px; font-weight: 700; border-radius: 6px; margin-bottom: 10px; }
    .skipped { color: #b45309; font-style: italic; }
    @media print {
      body { margin: 16px; }
      .grid { grid-template-columns: repeat(3, 1fr); }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>${escapeHtml(projectTitle)} — Scope Agreement (v${escapeHtml(version)})</h1>
      <div class="meta">GlassClause by Team Code and Pitch • Quote-Backed Privacy-First Summary</div>
    </div>
    <div class="meta">Generated: ${escapeHtml(new Date().toISOString().slice(0, 10))}</div>
  </header>

  <div class="grid">
    <div class="card"><div class="label">Budget</div><div class="val">${escapeHtml(budgetDisplay)}</div></div>
    <div class="card"><div class="label">Target Deadline</div><div class="val">${escapeHtml(terms.deadline || 'TBC')}</div></div>
    <div class="card"><div class="label">Revision Rounds</div><div class="val">${escapeHtml(terms.revisions || 'TBC')}</div></div>
  </div>

  <h2>1. Confirmed Deliverables</h2>
  <ul>${renderListItems(confirmed, 'No deliverables confirmed yet.')}</ul>

  ${
    chosenOptions.length > 0
      ? `<h2>2. Selected Option Decisions</h2><ul>${chosenOptions
          .map(
            (o) =>
              `<li><strong>${escapeHtml(o.cardTitle)}: ${escapeHtml(o.choiceLabel)}</strong><div class="quote">${escapeHtml(o.summary)}</div></li>`
          )
          .join('')}</ul>`
      : ''
  }

  <h2>3. Explicitly Excluded (Out of Scope)</h2>
  <ul>${renderListItems(excluded, 'No explicit exclusions listed.')}</ul>

  <h2>4. Open / Unconfirmed Items (Client to Choose)</h2>
  <ul>
    ${renderListItems(unclear, 'No open unclear clauses.')}
    ${openOptions
      .map(
        (c) =>
          `<li><strong>${escapeHtml(c.title)} — Unconfirmed (Client to Choose)</strong><div class="quote">${escapeHtml(c.promptQuestion)}</div></li>`
      )
      .join('')}
    ${askClientClashes
      .map(
        (cl) =>
          `<li><strong>Clarification Requested (Clash):</strong> ${escapeHtml(cl.reason)}</li>`
      )
      .join('')}
  </ul>

  <h2>5. Missing Commercial Terms (TBC)</h2>
  <ul>${renderListItems(missingTbc, 'All core commercial terms provided.')}</ul>

  <h2>6. Privacy & Cryptographic Audit Trail</h2>
  <div class="quote">Masked Brief Reference (PII Scrubbed in RAM): ${escapeHtml(maskedText.slice(0, 600))}${maskedText.length > 600 ? '…' : ''}</div>
  <div class="hash-box">
    <div><strong>RFC-8785 SHA-256 Hash (v${escapeHtml(version)}):</strong> ${escapeHtml(currentHash || 'N/A')}</div>
    <div><strong>Parent Hash:</strong> ${escapeHtml(parentHash || 'genesis')}</div>
    ${chainVerified === true ? '<div><strong>Chain Integrity:</strong> Verified ✓</div>' : chainVerified === false ? '<div><strong>Chain Integrity:</strong> Tamper Alert — Verify Revision Log</div>' : ''}
  </div>

  ${roadmapHtml}
</body>
</html>`;
}

/**
 * Trigger print / Save-as-PDF via a safe Blob URL tab (zero raw HTML injection into React DOM).
 */
export function triggerAgreementPrint(params) {
  const html = buildAgreementHtml(params);
  if (typeof document === 'undefined') return html;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const printWindow = window.open(url, '_blank', 'noopener,noreferrer');
  if (printWindow) {
    printWindow.addEventListener('load', () => {
      printWindow.focus();
      printWindow.print();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });
  } else {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = url;
    iframe.onload = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        iframe.remove();
        URL.revokeObjectURL(url);
      }, 10000);
    };
    document.body.appendChild(iframe);
  }
  return html;
}
