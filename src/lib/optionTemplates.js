/**
 * optionTemplates.js
 * Deterministic Zero-Prompt A/B/C Option Cards & 1/2/3 WhatsApp/Email Reply Generator.
 *
 * When vague terms are detected (e.g., "modern website", "simple app", "fast delivery",
 * "online store", "branding"), GlassClause surfaces neutral A/B/C template cards.
 * Every unselected card is stamped "Unconfirmed — Client to Choose".
 * Nothing enters Confirmed scope until explicitly selected.
 */

export const OPTION_CATEGORIES = {
  website_type: {
    id: 'website_type',
    title: 'Website Architecture',
    triggers: ['website', 'modern', 'online presence', 'web site', 'site', 'clean', 'professional', 'nice', 'simple'],
    promptQuestion: 'Which website structure matches your business goal?',
    choices: [
      {
        key: 'A',
        label: 'A. Single-Page Landing Page',
        summary: '1 scrollable page (Hero, About, Menu/Services, Contact/Map). Fastest to launch.',
        deliverables: ['Responsive Landing Page', 'Hero & Services Section', 'Contact / Inquiry Section'],
        pages: ['Home (Single-Page Sections)'],
      },
      {
        key: 'B',
        label: 'B. Multi-Page Business Site',
        summary: '3–5 structured pages (Home, About, Menu/Catalog, Gallery, Contact).',
        deliverables: ['Home Page', 'About Page', 'Catalog / Menu Page', 'Contact & Map Page'],
        pages: ['Home', 'About', 'Menu / Services', 'Gallery', 'Contact'],
      },
      {
        key: 'C',
        label: 'C. E-Commerce Storefront',
        summary: 'Product catalog with cart & checkout flow (requires payment/shipping confirmation).',
        deliverables: ['Product Catalog Grid', 'Shopping Cart', 'Order Checkout Flow'],
        pages: ['Home', 'Shop Catalog', 'Product Detail', 'Cart & Checkout', 'Contact'],
      },
    ],
  },

  app_scope: {
    id: 'app_scope',
    title: 'App Platform & Format',
    triggers: ['app', 'simple app', 'mobile app', 'web app', 'portal'],
    promptQuestion: 'Which platform should we build for?',
    choices: [
      {
        key: 'A',
        label: 'A. Mobile-Friendly Web App (PWA)',
        summary: 'Runs in browser on phones & desktops with zero App Store approval wait.',
        deliverables: ['Responsive Web App Shell', 'Mobile Navigation', 'Installable PWA Manifest'],
        pages: ['App Home', 'Core Action View', 'Details / Summary View'],
      },
      {
        key: 'B',
        label: 'B. Cross-Platform Mobile App',
        summary: 'Android & iOS app wrapper/build (requires store developer accounts).',
        deliverables: ['iOS & Android Build Config', 'Mobile Screen Navigation', 'Store Metadata Prep'],
        pages: ['Onboarding / Home', 'Main Feature Screen', 'Settings / Info'],
      },
      {
        key: 'C',
        label: 'C. Internal Web Portal / Tool',
        summary: 'Desktop-first web interface for staff/operations workflows.',
        deliverables: ['Workspace Layout', 'Data Entry / Action Forms', 'Exportable Summary View'],
        pages: ['Dashboard Overview', 'Workflow Screen', 'Reports'],
      },
    ],
  },

  delivery_speed: {
    id: 'delivery_speed',
    title: 'Delivery Speed & Phasing',
    triggers: ['fast', 'quickly', 'asap', 'urgent', 'jaldi', 'quick'],
    promptQuestion: 'What does "fast delivery" mean for your launch schedule?',
    choices: [
      {
        key: 'A',
        label: 'A. Express Core MVP (Phase 1 First)',
        summary: 'Launch essential core pages first; optional extras move to Phase 2.',
        deliverables: ['Phase 1 MVP Launch Package', 'Phase 2 Backlog List'],
        pages: [],
      },
      {
        key: 'B',
        label: 'B. Standard Full Scope Timeline',
        summary: 'Deliver all confirmed features together with full QA before launch.',
        deliverables: ['Full Scope Milestone Schedule', 'Pre-Launch QA Sign-off'],
        pages: [],
      },
    ],
  },

  online_store: {
    id: 'online_store',
    title: 'Online Ordering / Store Flow',
    triggers: ['online store', 'ecommerce', 'e-commerce', 'shop', 'online order', 'order online', 'cart'],
    promptQuestion: 'How should customers place orders?',
    choices: [
      {
        key: 'A',
        label: 'A. Catalog + WhatsApp Inquiry Order',
        summary: 'Customers browse items and send pre-filled order message to WhatsApp (zero gateway needed).',
        deliverables: ['Catalog Display', 'Pre-filled WhatsApp Order Builder'],
        pages: ['Catalog', 'Order Summary'],
      },
      {
        key: 'B',
        label: 'B. Cart + Order Request Form (Pay on Delivery/UPI)',
        summary: 'Cart collects customer items and sends order confirmation without online card gateway.',
        deliverables: ['Local Cart State', 'Order Request Form'],
        pages: ['Catalog', 'Cart', 'Order Confirmation'],
      },
      {
        key: 'C',
        label: 'C. Full Checkout + Payment Gateway',
        summary: 'Requires payment gateway account, merchant KYC, and backend webhook handling.',
        deliverables: ['Cart & Checkout UI', 'Payment Gateway Integration'],
        pages: ['Catalog', 'Cart', 'Checkout & Payment Status'],
      },
    ],
  },

  branding_visuals: {
    id: 'branding_visuals',
    title: 'Branding & Visual Assets',
    triggers: ['branding', 'logo', 'brand identity', 'theme', 'design', 'achha', 'badhiya'],
    promptQuestion: 'Do you already have brand assets, or do we need to create them?',
    choices: [
      {
        key: 'A',
        label: 'A. Use Client-Provided Logo & Colors',
        summary: 'Client supplies existing logo, photos, and color palette.',
        deliverables: ['Brand Style Token Setup (Using Client Assets)'],
        pages: [],
      },
      {
        key: 'B',
        label: 'B. Minimal Palette + Typography Preset',
        summary: 'Developer applies clean curated font + color pair with text wordmark.',
        deliverables: ['Curated Color & Typography System', 'Text Wordmark Header'],
        pages: [],
      },
      {
        key: 'C',
        label: 'C. Custom Logo & Brand Kit Add-On',
        summary: 'Includes custom logo design concepts and social/print brand guidelines.',
        deliverables: ['Custom Logo Concepts', 'Mini Brand Style Guide'],
        pages: [],
      },
    ],
  },
};

/**
 * Determine which A/B/C option cards should be shown based on vague items or brief text.
 */
export function detectApplicableOptionCards(items = [], maskedText = '') {
  const haystack = [
    ...items.filter((i) => i.bucket !== 'Excluded').map((i) => `${i.title} ${i.vagueTrigger || ''} ${i.quote}`),
    maskedText,
  ]
    .join(' ')
    .toLowerCase();

  // Check if user explicitly excluded online payments/ecommerce so we annotate options honestly
  const excludedText = items
    .filter((i) => i.bucket === 'Excluded')
    .map((i) => i.title.toLowerCase())
    .join(' ');

  const cards = [];

  for (const category of Object.values(OPTION_CATEGORIES)) {
    const matchedItem = items.find(
      (i) => i.bucket === 'Unclear' && i.optionCategoryId === category.id
    );
    const triggerMatch = category.triggers.find((t) => haystack.includes(t));

    if (matchedItem || triggerMatch) {
      // Filter or flag choices if they conflict with an Excluded item (e.g., No payment gateway)
      const choices = category.choices.map((choice) => {
        const mentionsPayment = /payment gateway/i.test(choice.summary) || /payment gateway/i.test(choice.deliverables.join(' '));
        const paymentExcluded = /payment|gateway|checkout|stripe|razorpay/.test(excludedText);
        return {
          ...choice,
          excludedWarning: mentionsPayment && paymentExcluded
            ? 'Conflicts with Excluded payment gateway — would require scope change'
            : null,
        };
      });

      cards.push({
        ...category,
        choices,
        matchedTrigger: matchedItem?.vagueTrigger || triggerMatch || category.id,
        sourceQuote: matchedItem?.quote || null,
      });
    }
  }

  return cards;
}

/**
 * Build the 1/2/3 Client Reply message (WhatsApp & Email variants) synced live
 * with open option cards, missing TBC terms, confirmed deliverables, exclusions,
 * and any "Ask Client" clash items.
 */
export function generateClientReply({
  items = [],
  terms = { budget: 'TBC', deadline: 'TBC', revisions: 'TBC' },
  optionCards = [],
  selectedOptions = {},
  clashes = [],
  channel = 'whatsapp',
}) {
  const confirmed = items.filter((i) => i.bucket === 'Confirmed');
  const excluded = items.filter((i) => i.bucket === 'Excluded');
  const missingTbc = items.filter((i) => i.bucket === 'Missing (TBC)');
  const openReview = items.filter((i) => i.bucket === 'Unclear' && !i.optionCategoryId);
  const askClientClashes = (clashes || []).filter((c) => c.resolution === 'ask_client');

  const lines = [];
  let qNum = 1;

  if (channel === 'email') {
    lines.push('Subject: Quick Scope & Questions Before We Start');
    lines.push('');
    lines.push('Hi,');
    lines.push('');
    lines.push('Thanks for sharing your project brief! Here is what I have noted down so far, plus a few quick questions to lock everything clearly:');
  } else {
    lines.push('Hi! Thanks for sending the brief. Quick 1-2-3 check so we align on exact scope before starting:');
  }

  lines.push('');
  lines.push(channel === 'whatsapp' ? '*Confirmed Deliverables:*' : 'Confirmed Deliverables:');
  if (confirmed.length > 0) {
    confirmed.forEach((item) => {
      const okTag =
        item.source === 'freelancer' || item.gateStatus === 'FREELANCER_ADDED'
          ? ' (Proposed addition — please confirm OK)'
          : '';
      lines.push(`- ${item.title}${okTag}`);
    });
  } else {
    lines.push('- (Pending your A/B/C choices below)');
  }

  // Include selected A/B/C choices if already chosen
  const chosenCards = optionCards.filter((card) => selectedOptions[card.id]);
  if (chosenCards.length > 0) {
    chosenCards.forEach((card) => {
      const choice = card.choices.find((c) => c.key === selectedOptions[card.id]);
      if (choice) {
        lines.push(`- ${card.title}: ${choice.label}`);
      }
    });
  }

  if (excluded.length > 0) {
    lines.push('');
    lines.push(channel === 'whatsapp' ? '*Explicitly Excluded (Not Included):*' : 'Explicitly Excluded (Not Included):');
    excluded.forEach((item) => lines.push(`- Not included: ${item.title}`));
  }

  lines.push('');
  lines.push(channel === 'whatsapp' ? '*Please reply with 1 / 2 / 3:*' : 'Quick Questions (Reply 1 / 2 / 3):');

  // "Ask Client" clash clarifications
  askClientClashes.forEach((clash) => {
    lines.push(`${qNum}. Clarification on scope clash: ${clash.reason} Should we keep the original decision or approve this as a scope change?`);
    qNum += 1;
  });

  // Unselected Option Cards
  const openCards = optionCards.filter((card) => !selectedOptions[card.id]);
  openCards.forEach((card) => {
    const choiceSummary = card.choices.map((c) => c.label).join(' | ');
    lines.push(`${qNum}. ${card.title}: ${card.promptQuestion} (${choiceSummary})`);
    qNum += 1;
  });

  // Unclear review items
  openReview.forEach((item) => {
    lines.push(`${qNum}. Please clarify "${item.quote || item.title}" — should this be included or skipped?`);
    qNum += 1;
  });

  // Missing TBC terms
  if (terms.budget === 'TBC') {
    lines.push(`${qNum}. Budget range? (Currently TBC)`);
    qNum += 1;
  }
  if (terms.deadline === 'TBC') {
    lines.push(`${qNum}. Target launch date / timeline? (Currently TBC)`);
    qNum += 1;
  }
  if (terms.revisions === 'TBC') {
    lines.push(`${qNum}. How many revision rounds do you expect? (Currently TBC — e.g. 2 rounds)`);
    qNum += 1;
  }

  // Any extra missing TBC items
  missingTbc
    .filter((m) => !/budget|deadline|timeline|revision/i.test(m.title))
    .forEach((m) => {
      lines.push(`${qNum}. ${m.title} (Currently TBC)`);
      qNum += 1;
    });

  if (qNum === 1) {
    lines.push('1. All details look clear! Please confirm "Approved" so I can lock Scope v1 and start building.');
  }

  lines.push('');
  lines.push(
    channel === 'email'
      ? 'Once you reply with your choices, I will lock the Scope Agreement and start right away.\n\nBest regards,'
      : 'Once you reply with your picks, I will lock the scope and start!'
  );

  return lines.join('\n');
}
