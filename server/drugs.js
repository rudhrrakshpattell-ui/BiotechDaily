// Drug lookup: official US drug labels from openFDA, explained in plain language.
//
// Facts come only from the FDA label (brand, generic name, maker, what it's approved for, warnings). When an
// Anthropic API key is configured (ANTHROPIC_API_KEY), Claude rewrites those label sections as short bullet
// points for readers with no medical background, told to use nothing but the label text. Without a key the
// lookup still works, showing trimmed sentences from the label itself.
import Anthropic from '@anthropic-ai/sdk';
import { cachedLoader } from './rss.js';

const FDA = 'https://api.fda.gov/drug/label.json';
const RXNAV_SPELLING = 'https://rxnav.nlm.nih.gov/REST/spellingsuggestions.json';
const TIMEOUT_MS = 8000;
const SECTION_CHARS = 2500; // per label section sent to Claude

// Common names used outside the US (mostly India and the UK) mapped to the US generic name the FDA uses.
const ALIASES = {
  paracetamol: 'acetaminophen', crocin: 'acetaminophen', dolo: 'acetaminophen', 'dolo 650': 'acetaminophen', calpol: 'acetaminophen', panadol: 'acetaminophen',
  salbutamol: 'albuterol', adrenaline: 'epinephrine', frusemide: 'furosemide', glibenclamide: 'glyburide',
  combiflam: 'ibuprofen', brufen: 'ibuprofen', disprin: 'aspirin', ecosprin: 'aspirin',
};

const fetchJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) return null; // openFDA answers "no matches" with a 404
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
};

// Repackagers and relabelers file their own copies of a label; they didn't make the medicine.
const REPACKAGER = /repack|medication solutions|proficient rx|bryant ranch|direct[_ ]?rx|preferred pharmaceuticals|quality care|nucare|henry schein|aphena|lake erie|stat rx|pd-rx|rebel distributors|unit dose|asclemed|enovachem|northwind|medsource|cardinal health|major pharmaceuticals|denton|golden state medical|a-s medication|safecor|american health packaging|avkare|avpak|chartwell rx|marlex|mckesson|precision dose|h\.j\. harkins|blenheim|clinical solutions|coupler|physicians total care|st\. mary|altura|contract pharmacy|redpharm|liberty pharmaceuticals|keltman|lifestar/i;

const first = (v) => (Array.isArray(v) ? v[0] : v) ?? null;
// Label text without section numbers ("1 INDICATIONS AND USAGE") and cross-references ("( 1.1 )").
const clean = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^\s*\d+(\.\d+)?\s+[A-Z][A-Z ,&/-]+?(?=\s+[A-Z][a-z]|\s+[A-Z]{2,}[a-z]?\b(?! [A-Z]{3}))/, '')
    .replace(/\(\s*\d+(\.\d+)*\s*(,\s*\d+(\.\d+)*\s*)*\)/g, '')
    .replace(/^\d+(\.\d+)*\s+(Mechanism of Action|Indications and Usage|Boxed Warning|Warnings and Precautions|Contraindications|Adverse Reactions)\s+/i, '')
    .replace(/^(Uses|Purpose)\s+/i, '')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
const titleCase = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// Prefer exact brand, then exact generic name, then any label mentioning it; among matches, single-ingredient
// labels with an "indications" section.
async function findLabel(name) {
  const q = name.replace(/"/g, '').toUpperCase();
  const searches = [
    `openfda.brand_name.exact:"${q}"`,
    `openfda.generic_name.exact:"${q}"`,
    `openfda.substance_name:"${q}"`,
    `openfda.brand_name:"${q}"+openfda.generic_name:"${q}"`,
  ];
  for (const search of searches) {
    const data = await fetchJson(`${FDA}?search=${encodeURIComponent(search).replace(/%2B/g, '+')}&limit=20`);
    const results = data?.results ?? [];
    if (!results.length) continue;
    const score = (r) =>
      (/ AND /.test(first(r.openfda?.generic_name) ?? '') ? 0 : 8) +
      ((r.openfda?.brand_name ?? []).length === 1 && first(r.openfda?.brand_name) === q ? 4 : 0) +
      (REPACKAGER.test(first(r.openfda?.manufacturer_name) ?? '') ? 0 : 1) +
      (r.indications_and_usage || r.purpose ? 2 : 0) +
      (first(r.openfda?.product_type) === 'HUMAN PRESCRIPTION DRUG' ? 1 : 0);
    const best = [...results].sort((a, b) => score(b) - score(a))[0];
    const makers = new Set(results.map((r) => first(r.openfda?.manufacturer_name)).filter((m) => m && !REPACKAGER.test(m)));
    return { label: best, makers: makers.size };
  }
  return null;
}

async function spellingSuggestions(name) {
  try {
    const data = await fetchJson(`${RXNAV_SPELLING}?name=${encodeURIComponent(name)}`);
    return (data?.suggestionGroup?.suggestionList?.suggestion ?? []).slice(0, 4);
  } catch {
    return [];
  }
}

// The company behind the medicine. The openFDA manufacturer field is right unless it's a repackager (who
// files a copy of someone else's label); then use what the label text says ("Manufactured by: AbbVie Inc.").
function makerFrom(label) {
  const listed = first(label.openfda?.manufacturer_name);
  if (listed && !REPACKAGER.test(listed)) return listed;
  const counts = new Map();
  for (const [key, value] of Object.entries(label)) {
    if (key === 'openfda') continue;
    for (const m of String(value).matchAll(/\b(?:[Mm]anufactured|[Mm]arketed|[Dd]istributed) (?:by|for)[:\s]+([A-Z][A-Za-z0-9&.\- ]{2,50}?)(?=,|\.\s|\s(?:\d|[A-Z]{2}\b|U\.?S\.?A|for\b|located)|$)/g)) {
      // Stop after the company suffix: "Viatris Specialty LLC Morgantown" -> "Viatris Specialty LLC".
      const name = m[1].replace(/^(.*?\b(?:Inc|LLC|Ltd|Limited|Corp|Corporation|Company|A\/S|GmbH|AG|LP|plc)\b\.?).*$/, '$1').trim();
      if (name.length >= 3 && !REPACKAGER.test(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function factsFrom(label, makers) {
  const o = label.openfda ?? {};
  const generic = first(o.generic_name);
  const brand = first(o.brand_name);
  return {
    brand: brand ? titleCase(brand) : null,
    generic: generic ? titleCase(generic) : null,
    maker: makerFrom(label),
    // A generic sold by several companies: say so instead of crediting one of them.
    makerCount: makers,
    type: first(o.product_type) === 'HUMAN OTC DRUG' ? 'Over the counter (no prescription needed in the US)' : 'Prescription medicine',
    route: (o.route ?? []).map(titleCase).join(', ') || null, // how it's taken: Oral, Subcutaneous...
    drugClass: (o.pharm_class_epc ?? []).map((c) => c.replace(/\s*\[EPC\]$/, '')).join(', ') || null,
    updated: label.effective_time ? `${label.effective_time.slice(0, 4)}-${label.effective_time.slice(4, 6)}-${label.effective_time.slice(6, 8)}` : null,
    source: label.set_id ? `https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=${label.set_id}` : null,
  };
}

// The label sections Claude may use, trimmed.
function labelText(label) {
  const sections = {
    'What it is for (indications)': label.indications_and_usage ?? label.purpose,
    'How it works': label.mechanism_of_action,
    'Boxed warning': label.boxed_warning,
    'Who should not take it': label.contraindications ?? label.do_not_use,
    'Warnings': label.warnings_and_cautions ?? label.warnings,
    'Common side effects': label.adverse_reactions,
  };
  return Object.entries(sections)
    .filter(([, v]) => v)
    .map(([title, v]) => `## ${title}\n${clean(first(v)).slice(0, SECTION_CHARS)}`)
    .join('\n\n');
}

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    oneLiner: { type: 'string', description: 'One short sentence: what this medicine is, in everyday words.' },
    usedFor: { type: 'array', items: { type: 'string' }, description: 'What it treats or prevents. 2-5 bullets, everyday words.' },
    howItWorks: { type: 'array', items: { type: 'string' }, description: '1-2 bullets on how it works, simple analogy if helpful. Empty if the label does not say.' },
    goodToKnow: { type: 'array', items: { type: 'string' }, description: 'The most important warnings and common side effects. 2-5 bullets.' },
  },
  required: ['oneLiner', 'usedFor', 'howItWorks', 'goodToKnow'],
  additionalProperties: false,
};

const SYSTEM = `You explain medicines to people with no medical background, like a friendly pharmacist talking to a curious teenager.

Use only the FDA label text you are given. Do not add facts, doses, or uses that are not in it. If a section is missing, leave that list empty rather than guessing.

Write each bullet as one short sentence (under 20 words) in everyday language. Replace medical terms with plain words, or explain them in brackets the first time (for example "type 2 diabetes (high blood sugar)"). Do not give dosing instructions or tell anyone to start or stop a medicine.`;

let client = null;
const anthropic = () => (client ??= new Anthropic());

async function explain(name, facts, text) {
  const response = await anthropic().beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SUMMARY_SCHEMA } },
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: `Medicine: ${facts.brand ?? name}${facts.generic ? ` (${facts.generic})` : ''}\n\nFDA label:\n${text}`,
    }],
  });
  if (response.stop_reason !== 'end_turn') return null; // refusal or cut off: fall back to label sentences
  const out = response.content.find((b) => b.type === 'text');
  return out ? JSON.parse(out.text) : null;
}

// Without Claude: the first couple of sentences of each section, straight from the label.
const sentences = (v, n) => {
  if (!v) return [];
  const text = clean(first(v));
  const found = (text.match(/[^.•]+[.]/g) ?? []).map((s) => s.trim()).filter((s) => s.length > 12);
  return (found.length ? found : [text.slice(0, 220)]).slice(0, n);
};
const plainFallback = (label) => ({
  oneLiner: null,
  usedFor: sentences(label.indications_and_usage ?? label.purpose, 3),
  howItWorks: sentences(label.mechanism_of_action, 1),
  goodToKnow: sentences(label.boxed_warning ?? label.warnings_and_cautions ?? label.warnings, 2),
});

async function lookup(rawName) {
  const name = rawName.trim().toLowerCase().replace(/\s+/g, ' ');
  const searchName = ALIASES[name] ?? name;
  const match = await findLabel(searchName);
  if (!match) return { found: false, query: rawName, suggestions: await spellingSuggestions(searchName) };

  const { label, makers } = match;
  const facts = factsFrom(label, makers);
  let summary = null;
  let simplified = false;
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      summary = await explain(name, facts, labelText(label));
      simplified = Boolean(summary);
    } catch (err) {
      console.error('drug summary:', err.message);
    }
  }
  return { found: true, query: rawName, aliasOf: ALIASES[name] ? titleCase(ALIASES[name]) : null, ...facts, summary: summary ?? plainFallback(label), simplified };
}

// One cached loader per drug name, so repeat lookups don't re-ask openFDA or Claude for a day.
const loaders = new Map();
export function getDrug(name) {
  const key = name.trim().toLowerCase();
  if (!loaders.has(key)) {
    if (loaders.size > 500) loaders.clear();
    loaders.set(key, cachedLoader(async () => ({ items: [await lookup(name)] }), 24 * 3600 * 1000));
  }
  return loaders.get(key)().then((r) => r.items[0]);
}
