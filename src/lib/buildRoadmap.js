/**
 * buildRoadmap.js
 * Deterministic, 100% offline 5-stage Internal Build Roadmap generator.
 *
 * Visually and structurally separated from the quote-backed Client Agreement:
 *   "Internal Build Roadmap (Derived from Locked Scope vX)"
 *
 * Auto-revises whenever scope items, A/B/C options, or late replies change.
 * Automatically omits Excluded backend/auth/payment items in Stage 1 and explicitly
 * surfaces "Skipped: <Item> — Excluded by client".
 */

function makeTaskId(stageKey, slug) {
  return `${stageKey}:${slug.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
}

function mapConfirmedFeatureToTask(item) {
  const title = item.title;
  const lower = title.toLowerCase();
  const freelancerAdded = item.source === 'freelancer' || item.gateStatus === 'FREELANCER_ADDED';
  const baseTag = freelancerAdded ? 'Freelancer Added — Needs Client OK' : null;

  let label = `Build modular "${title}" feature component & hook into navigation`;
  if (/contact\s*form|inquiry\s*form/.test(lower)) {
    label = `Implement ${title} with validation & spam-safe submission feedback`;
  } else if (/whatsapp/.test(lower)) {
    label = `Wire ${title} with pre-filled business inquiry/order message link`;
  } else if (/menu|catalog/.test(lower)) {
    label = `Build structured ${title} section/page with scannable categories & items`;
  } else if (/gallery|photo/.test(lower)) {
    label = `Implement responsive ${title} grid with optimized image loading`;
  } else if (/map|location/.test(lower)) {
    label = `Embed ${title} with direct Google Maps directions CTA`;
  } else if (/login|auth|account/.test(lower)) {
    label = `Build ${title} flow & protected session state (confirmed in scope)`;
  } else if (/payment|checkout|gateway/.test(lower)) {
    label = `Integrate ${title} with verified success/failure confirmation states`;
  }

  return {
    id: makeTaskId('s3', `feat_${item.id}`),
    label,
    sourceItem: title,
    sourceTag: baseTag,
    checked: false,
  };
}

/**
 * Generate the 5-stage deterministic Internal Build Roadmap from locked/current scope.
 */
export function generateBuildRoadmap({
  items = [],
  terms = { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
  optionCards = [],
  selectedOptions = {},
  version = 1,
  parentHash = null,
  currentHash = null,
  changelog = [],
  completedStepIds = null,
  prevCheckedMap = {},
}) {
  const checkedSet = new Set(
    Array.isArray(completedStepIds)
      ? completedStepIds
      : Object.keys(prevCheckedMap || {}).filter((k) => Boolean(prevCheckedMap[k]))
  );

  const confirmed = items.filter((i) => i.bucket === 'Confirmed');
  const excluded = items.filter((i) => i.bucket === 'Excluded');
  const unclear = items.filter((i) => i.bucket === 'Unclear');

  const excludedText = excluded.map((e) => e.title.toLowerCase()).join(' ');
  const confirmedText = confirmed.map((c) => c.title.toLowerCase()).join(' ');

  const authExcluded = /\b(login|auth|account|signup|sign in)\b/.test(excludedText);
  const paymentExcluded = /\b(payment|gateway|checkout|stripe|razorpay|upi gateway)\b/.test(excludedText);
  const backendExcluded = /\b(backend|database|admin|cms)\b/.test(excludedText);

  const selectedChoices = optionCards
    .map((card) => {
      const chosenKey = selectedOptions[card.id];
      const choice = card.choices.find((c) => c.key === chosenKey);
      return choice ? { card, choice } : null;
    })
    .filter(Boolean);

  const needsBackend =
    /\b(login|auth|payment|checkout|database|admin)\b/.test(confirmedText) ||
    selectedChoices.some((s) => s.choice.key === 'C' && s.card.id === 'online_store');

  const applyChecked = (task) => ({
    ...task,
    checked: checkedSet.has(task.id),
  });

  // Stage 1: Project Setup & Stack Choice
  const stage1Tasks = [
    applyChecked({
      id: 's1:init_repo',
      label: needsBackend && !backendExcluded
        ? 'Initialize frontend + lightweight API/backend workspace with environment templates'
        : 'Initialize static-first frontend project (React + Vite + Tailwind) with zero unnecessary backend bloat',
      checked: false,
    }),
    applyChecked({
      id: 's1:design_tokens',
      label: 'Set up typography, responsive layout grid, and accessible color tokens',
      checked: false,
    }),
  ];

  if (!authExcluded && /\b(login|auth|account)\b/.test(confirmedText)) {
    stage1Tasks.push(
      applyChecked({
        id: 's1:auth_setup',
        label: 'Configure authentication provider & session handling',
        checked: false,
      })
    );
  }
  if (!paymentExcluded && /\b(payment|checkout)\b/.test(confirmedText)) {
    stage1Tasks.push(
      applyChecked({
        id: 's1:payment_setup',
        label: 'Configure merchant payment gateway sandbox keys & callback route',
        checked: false,
      })
    );
  }

  const stage1Skipped = excluded.map((ex) => ({
    id: `skip:${ex.id}`,
    label: `Skipped: ${ex.title} — Excluded by client`,
    quote: ex.quote,
  }));

  // Stage 2: Pages / Screens / UI Structure (from chosen A/B/C option)
  const pagesFromOptions = Array.from(
    new Set(selectedChoices.flatMap((s) => s.choice.pages || []))
  );

  const stage2Tasks = [];
  if (pagesFromOptions.length > 0) {
    pagesFromOptions.forEach((pageName) => {
      stage2Tasks.push(
        applyChecked({
          id: makeTaskId('s2', `page_${pageName}`),
          label: `Scaffold "${pageName}" screen/view and wire navigation route`,
          checked: false,
        })
      );
    });
  } else {
    stage2Tasks.push(
      applyChecked({
        id: 's2:core_shell',
        label: 'Create base layout shell (Header, Hero, Core Sections, Footer)',
        checked: false,
      })
    );
    confirmed.forEach((item) => {
      stage2Tasks.push(
        applyChecked({
          id: makeTaskId('s2', `sec_${item.id}`),
          label: `Reserve dedicated UI block/section for "${item.title}"`,
          checked: false,
        })
      );
    });
  }

  if (unclear.length > 0) {
    stage2Tasks.push(
      applyChecked({
        id: 's2:tbc_placeholders',
        label: `Keep ${unclear.length} unconfirmed option(s) out of final build until client selects A/B/C`,
        checked: false,
      })
    );
  }

  // Stage 3: Feature Implementation (modular tasks mapped to each Confirmed item)
  const stage3Tasks = confirmed.map((item) => applyChecked(mapConfirmedFeatureToTask(item)));
  selectedChoices.forEach(({ card, choice }) => {
    (choice.deliverables || []).forEach((deliv) => {
      stage3Tasks.push(
        applyChecked({
          id: makeTaskId('s3', `${card.id}_${choice.key}_${deliv}`),
          label: `Deliver [${card.title} — ${choice.label}]: ${deliv}`,
          checked: false,
        })
      );
    });
  });

  if (stage3Tasks.length === 0) {
    stage3Tasks.push(
      applyChecked({
        id: 's3:awaiting_confirmations',
        label: 'Await client selection on Step 3 A/B/C cards before coding optional features',
        checked: false,
      })
    );
  }

  // Stage 4: Testing & QA
  const stage4Tasks = [
    applyChecked({
      id: 's4:responsive_qa',
      label: 'Test mobile (375px), tablet, and desktop layouts for zero overflow or broken UI',
      checked: false,
    }),
    applyChecked({
      id: 's4:feature_qa',
      label: `Verify all ${confirmed.length} Confirmed deliverable(s) work end-to-end`,
      checked: false,
    }),
  ];
  if (excluded.length > 0) {
    stage4Tasks.push(
      applyChecked({
        id: 's4:exclusion_boundary',
        label: `Confirm Excluded items (${excluded.map((e) => e.title).join(', ')}) are NOT present in shipped build`,
        checked: false,
      })
    );
  }

  // Stage 5: Deployment & Handover
  const stage5Tasks = [
    applyChecked({
      id: 's5:prod_build',
      label: 'Run production build & verify zero console errors / broken assets',
      checked: false,
    }),
    applyChecked({
      id: 's5:deploy_preview',
      label: `Deploy preview link for client review (Deadline: ${terms.deadline})`,
      checked: false,
    }),
    applyChecked({
      id: 's5:handover',
      label: `Complete revision pass (${terms.revisions}) & final handover (Budget: ${terms.budget})`,
      checked: false,
    }),
  ];

  const stages = [
    {
      stageNumber: 1,
      key: 'stage_1',
      title: 'Stage 1: Project Setup & Stack Choice',
      subtitle: 'Lean architecture respecting client exclusions',
      tasks: stage1Tasks,
      skipped: stage1Skipped,
    },
    {
      stageNumber: 2,
      key: 'stage_2',
      title: 'Stage 2: Pages / Screens / UI Structure',
      subtitle: selectedChoices.length > 0
        ? `Derived from ${selectedChoices.map((s) => `${s.card.title}: ${s.choice.label}`).join('; ')}`
        : 'Baseline structure (awaiting optional A/B/C picks)',
      tasks: stage2Tasks,
      skipped: [],
    },
    {
      stageNumber: 3,
      key: 'stage_3',
      title: 'Stage 3: Feature Implementation',
      subtitle: 'Modular build tasks mapped 1:1 to Confirmed scope',
      tasks: stage3Tasks,
      skipped: [],
    },
    {
      stageNumber: 4,
      key: 'stage_4',
      title: 'Stage 4: Testing & QA',
      subtitle: 'Responsive + functional + exclusion boundary verification',
      tasks: stage4Tasks,
      skipped: [],
    },
    {
      stageNumber: 5,
      key: 'stage_5',
      title: 'Stage 5: Deployment & Handover',
      subtitle: 'Ship, review within agreed terms, and hand over',
      tasks: stage5Tasks,
      skipped: [],
    },
  ];

  const allTasks = stages.flatMap((s) => s.tasks);
  const completedCount = allTasks.filter((t) => t.checked).length;
  const totalCount = allTasks.length;

  return {
    title: `Internal Build Roadmap (Derived from Locked Scope v${version})`,
    disclaimer: 'INTERNAL DEVELOPER SPEC ONLY — Separate from the quote-backed Client Agreement. Unstated budgets/dates remain TBC.',
    version,
    parentHash,
    currentHash,
    terms,
    stages,
    progress: {
      completed: completedCount,
      total: totalCount,
      percent: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0,
    },
    changelog,
  };
}

/**
 * Format the Internal Build Roadmap as copyable plain-text Markdown for Copy Build Spec.
 */
export function formatBuildSpecText(roadmap) {
  if (!roadmap) return '';
  const lines = [
    `# ${roadmap.title}`,
    `> ${roadmap.disclaimer}`,
    `> Terms: Budget = ${roadmap.terms.budget} | Deadline = ${roadmap.terms.deadline} | Revisions = ${roadmap.terms.revisions}`,
    `> Revision Hash: ${roadmap.currentHash || 'pending'} (Parent: ${roadmap.parentHash || 'genesis'})`,
    '',
  ];

  for (const stage of roadmap.stages) {
    lines.push(`## ${stage.title}`);
    if (stage.skipped?.length > 0) {
      stage.skipped.forEach((sk) => lines.push(`- [SKIPPED] ${sk.label}`));
    }
    stage.tasks.forEach((t) => {
      const tag = t.sourceTag ? ` [${t.sourceTag}]` : '';
      lines.push(`- [${t.checked ? 'x' : ' '}] ${t.label}${tag}`);
    });
    lines.push('');
  }

  return lines.join('\n');
}
