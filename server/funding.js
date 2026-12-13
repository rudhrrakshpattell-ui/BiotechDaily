// Funding rounds extracted from news headlines ("Enveda reaps $311M series E ..."): the live newsroom feeds
// plus Google News searches for biotech financings, which reach back about a month. Rounds older than
// MAX_AGE_DAYS are dropped.
import { getLiveNews } from './news.js';
import { cachedLoader, classify, fetchAll, fetchFeed, hash, parseDate, stripHtml, text } from './rss.js';
import { categoryById } from '../src/data/categories.js';

// Verbs that on their own signal a company raising money.
const RAISE_VERBS = 'raises|raised|raise|scores|reaps|amasses|rakes in|hauls in|hauls|bags|nabs|snags|secures|lands|closes|nets|banks|pulls in|collects';
// Verbs that only count when a financing word is also present ("adds $120M series C").
const WEAK_VERBS = 'adds|gets|launches with|debuts with|emerges with|rises with|unveils|announces|completes|prices|files for';
const VERB_RE = new RegExp(`\\s(${RAISE_VERBS}|${WEAK_VERBS})\\b`, 'i');
const STRONG_RE = new RegExp(`^(${RAISE_VERBS})$`, 'i');
const FINANCING_RE = /\b(series [a-h]|seed|pre-seed|ipo|financing|funding|round|venture|private placement)\b/i;
// Headlines with money in them that are about something other than a company raising capital.
const EXCLUDE_RE = /\b(deal|pact|acqui\w*|buyout|merger|licens\w*|partnership|collaboration|contract|settle\w*|lawsuit|layoffs?|prospect|market to|fund (?:launch|close)|vc firm|biotech vc|venture builder|first close|investment fund|inaugural [\w ]{0,24}fund|new [\w ]{0,24}funds?|largest fundraise|for up to|up to \$|price target|valuation|maintains|upgrades|downgrades|stock price|to (?:back|invest in) [\w ]{0,30}(?:players|companies|startups|biotechs))\b/i;
const NOT_A_NAME = /\b(ceo|founder|former|executive|biotechs|startups|investors|firm|company)\b/i;
// Buying drugs or rights with money is a deal, not a raise: "Biossil snags Theriva's ... portfolio for up to $91M".
const ASSET_DEAL_RE = /\b(snags|buys|acquires|picks up|grabs|scoops up)\b.*\b(portfolio|assets?|rights|programs?)\b/i;
// Labels in front of a name that aren't part of it: "AI Biotech Iambic", "Cambridge's Neela Biotech".
const DESCRIPTOR = /^(ai|biotech|pharma|startup|drugmaker|unicorn|exclusive|big|british|american|chinese|china|german|french|swiss|dutch|indian|japanese|korean|israeli|danish|swedish|uk|us|eu|company|firm|[a-z]+-(?:founded|based|led)|peptide|drug|lab|robotics)$/i;

const FX_TO_USD = { $: 1, US$: 1, USD: 1, '€': 1.1, EUR: 1.1, '£': 1.3, GBP: 1.3, CHF: 1.1 };

function parseAmount(title) {
  // "NT$900 Million (approximately US$28 Million)": use the US$ figure; other dollars without one are skipped.
  const us = title.match(/US\$\s?\d/);
  if (us) title = title.slice(us.index);
  else if (/\b(?:NT|HK|S|A|C|R|NZ)\$\s?\d/.test(title)) return null;
  // "$500,000": a figure with thousands separators and no million/billion is in units, not millions.
  const units = title.match(/(?:US\$|\$|€|£)\s?(\d{1,3}(?:,\d{3})+)(?!\s?(?:million|billion|mn|bn|m|b)\b)/i);
  if (units) {
    const millions = Number(units[1].replace(/,/g, '')) / 1e6;
    if (millions < 1) return null; // too small to track
  }
  const m =
    // The unit is required: a bare "$17" is a share price ("prices IPO at $17"), not a round.
    title.match(/(US\$|USD|\$|€|EUR|£|GBP|CHF)\s?(\d+(?:[.,]\d+)?)\s?(billion|bn|b|million|mn|m)\b/i) ??
    title.match(/(\d+(?:\.\d+)?)\s?(million|m|billion|bn)\s?(euros?|dollars?|pounds?)/i);
  if (!m) return null;
  let symbol, value, unit;
  if (/^\d/.test(m[1])) {
    [value, unit] = [m[1], m[2]];
    symbol = /euro/i.test(m[3]) ? '€' : /pound/i.test(m[3]) ? '£' : '$';
  } else {
    [symbol, value, unit] = [m[1].toUpperCase() === 'US$' ? 'US$' : m[1], m[2], m[3]];
  }
  const n = Number(value.replace(',', '.'));
  const millions = /^b/i.test(unit) ? n * 1000 : n;
  if (!Number.isFinite(millions) || millions <= 0) return null;
  const rate = FX_TO_USD[symbol] ?? FX_TO_USD[symbol.toUpperCase()] ?? 1;
  const shown = millions >= 1000 ? `${+(millions / 1000).toFixed(2)}B` : `${+millions.toFixed(2)}M`;
  return { amountM: Math.round(millions * rate * 10) / 10, amountLabel: `${symbol === 'US$' || symbol === 'USD' ? '$' : symbol}${shown}`, currency: rate === 1 ? 'USD' : symbol };
}

function parseStage(text) {
  const m = text.match(/\b(pre-seed|seed|series ([a-h])|ipo)\b/i);
  if (!m) return 'Other';
  if (/^pre-seed|^seed/i.test(m[1])) return 'Seed';
  if (/^ipo/i.test(m[1])) return 'IPO';
  const letter = m[2].toUpperCase();
  return letter <= 'C' ? `Series ${letter}` : 'Series D+';
}

// Company = the run of capitalized words right before the verb: "RNAi drug specialist ADARx raises" -> "ADARx".
function parseCompany(beforeVerb) {
  // "Biogen-backed Estuary" / "OpenAI-funded Biossil" -> "Estuary" / "Biossil".
  // "Big Pharma-backed Enara" -> "Enara"; "Exclusive: Boltz" -> "Boltz".
  const cleaned = beforeVerb.replace(/^.*\b[\w.]+-(?:backed|funded)\s+/i, '').replace(/^(?:exclusive|update|breaking)\s*:\s*/i, '');
  const tokens = cleaned.replace(/[’']s$/, '').replace(/[™®]/g, '').split(/\s+/);
  const name = [];
  for (let i = tokens.length - 1; i >= 0 && name.length < 5; i--) {
    const t = tokens[i].replace(/[,:;“”"]/g, '');
    if (!/^[A-Z0-9]/.test(t) || /[’']s$/.test(t)) break; // stop at a possessive: "Cambridge's"
    name.unshift(t);
  }
  while (name.length > 1 && DESCRIPTOR.test(name[0])) name.shift();
  const result = name.join(' ');
  return result.length >= 2 && !NOT_A_NAME.test(result) ? result : null;
}

// Therapeutic/technology areas for startups, checked before the broader news topics.
const AREA_RULES = [
  ['Gene Editing', /\b(crispr|gene[- ]edit|base edit|prime edit|epigenetic edit)/i],
  ['Gene Therapy', /\bgene therap/i],
  ['RNA Therapeutics', /\b(rnai|sirna|mrna|oligo\w*|antisense|rna[- ](?:drug|focused|medicine|therap|biotech|editing))/i],
  ['Cell Therapy', /\b(car-?t|cell therap|nk cell|t[- ]cell)/i],
  ['AI Drug Discovery', /\b(ai\b|artificial intelligence|machine learning|computational)/i],
  ['Oncology', /\b(cancer|tumou?r|oncolog|leukemia|lymphoma|myeloma|carcinoma)/i],
  ['Neuroscience', /\b(alzheimer|parkinson|als\b|neuro|brain|dementia|psychiatr)/i],
  ['Immunology', /\b(autoimmun|immunolog|inflammat|lupus|arthritis|dermatitis|psoriasis)/i],
  ['Metabolic Disease', /\b(obesity|diabetes|metabolic|weight loss|cardiometabolic|liver disease|mash\b)/i],
  ['Ophthalmology', /\b(eye|retina|ophthalm|vision|thyroid eye)/i],
  ['Infectious Disease', /\b(antibiotic|antiviral|infect|vaccine|virus|bacteria)/i],
  ['Rare Disease', /\b(rare disease|orphan|genetic disease)/i],
  ['Drug Discovery', /\b(drug discovery|platform)/i],
];

// Pharma vs biotech for the sector filter: pharma when the story is about classic drug-making
// (small molecules, oral drugs, formulation, delivery, generics, manufacturing) or the company calls itself
// a pharma or drugmaker.
const PHARMA_RE = /\b(pharma\w*|drugmakers?|small[- ]molecules?|oral (?:drugs?|pills?|tablets?|therap\w*|medicines?)|pills?|tablets?|generics?|biosimilars?|formulations?|drug delivery|long-acting injectables?|api manufactur\w*|cdmo|specialty drugs?)\b/i;
export const sectorOf = (text) => (PHARMA_RE.test(text) ? 'Pharma' : 'Biotech');

const INVESTORS_RE = /\bled by ([A-Z][\w&.'’\- ]+?)(?:,| with | and (?:joined|participation)|\.|;|$)/;

export function parseRound(story) {
  const title = story.title;
  if (EXCLUDE_RE.test(title) || ASSET_DEAL_RE.test(title)) return null;
  const verb = title.match(VERB_RE);
  if (!verb) return null;
  // "TRexBio, Retension raise $161.7M in IPOs": several companies sharing one total.
  // (a lead-in clause is fine: "Targeting the dark genome, Enara raises ...").
  if (/\b[A-Z][\w-]*,\s*\S+\s*$/.test(title.slice(0, verb.index))) return null;
  if (!STRONG_RE.test(verb[1]) && !FINANCING_RE.test(title)) return null;
  const amount = parseAmount(title.slice(verb.index));
  if (!amount) return null;
  const name = parseCompany(title.slice(0, verb.index));
  if (!name) return null;

  // Strip money words first, otherwise nearly every round classifies as "funding".
  const noMoney = (t = '') => t.replace(/\b(rais\w*|fund\w*|financ\w*|series [a-h]|seed|ipo|venture|invest\w*|round|capital|backers?|deals?)\b/gi, ' ');
  const hay = `${noMoney(title)} ${noMoney(story.summary)}`;
  const topic = classify(noMoney(title), noMoney(story.summary));
  const area =
    AREA_RULES.find(([, re]) => re.test(hay))?.[0] ??
    (['funding', 'industry', 'regulatory', 'research'].includes(topic) ? 'Biotech' : categoryById[topic]?.label ?? 'Biotech');
  const investors = story.summary?.match(INVESTORS_RE)?.[1]?.trim();

  return {
    id: `round-${hash(name.toLowerCase())}`,
    name,
    sector: sectorOf(`${title} ${story.summary ?? ''}`),
    stage: parseStage(`${title} ${story.summary ?? ''}`),
    area,
    ...amount,
    date: story.date,
    headline: title,
    url: story.url,
    source: story.source,
    investors: investors ? [investors] : [],
  };
}

// Words that don't identify a company: "City Therapeutics" and "City" are the same startup.
const NAME_SUFFIX = /\b(therapeutics|therapeutic|bio|biotech|biosciences?|biotherapeutics|pharma\w*|medicines?|inc|ltd|labs?|health|sciences?)\b/gi;
const nameWords = (name) => name.toLowerCase().replace(NAME_SUFFIX, ' ').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
const coreName = (name) => nameWords(name)[0] ?? '';
const DAY = 24 * 3600 * 1000;

// Two reports of one round: the same core company name and amounts within 20% (outlets round differently,
// or count committed versus closed money).
export function sameRound(a, b) {
  const close = (pct) => Math.abs(a.amountM - b.amountM) <= pct * Math.max(a.amountM, b.amountM);
  const days = Math.abs(new Date(a.date) - new Date(b.date)) / DAY;
  const wordsB = new Set(nameWords(b.name));
  const sharedName = nameWords(a.name).some((w) => wordsB.has(w));
  // Same company: outlets round differently or count committed vs closed money (IPOs get upsized).
  if (sharedName) return close(a.stage === 'IPO' || b.stage === 'IPO' ? 0.35 : 0.2) && days <= 21;
  // Different names for one big round ("Demis Hassabis raises $5B" = Isomorphic Labs): same amount within days.
  return a.amountM >= 100 && close(0.02) && days <= 3;
}

// Folds repeat coverage of a round into its earliest report. Expects rounds oldest first.
export function mergeRounds(rounds) {
  const merged = [];
  for (const round of rounds) {
    const prev = merged.find((m) => m.id === round.id || sameRound(m, round));
    if (!prev) {
      merged.push({ ...round, sources: [round.source] });
      continue;
    }
    if (round.name.length > prev.name.length) prev.name = round.name; // "City Therapeutics" over "City"
    if (prev.stage === 'Other' && round.stage !== 'Other') prev.stage = round.stage;
    if (!prev.investors.length) prev.investors = round.investors;
    if (!prev.sources.includes(round.source)) prev.sources.push(round.source);
  }
  return merged;
}

const MAX_AGE_DAYS = 30;
const DAY_MS = 24 * 3600 * 1000;

// Google News searches for financing headlines. Titles end in " - Publisher"; links go via news.google.com.
const SEARCH_FEEDS = [
  { name: 'Google News: biotech raises', query: 'biotech (raises OR "series A" OR "series B" OR IPO) when:30d' },
  { name: 'Google News: financings', query: '(biotech OR therapeutics OR pharma) ("seed round" OR "series C" OR financing) raises when:30d' },
].map((f) => ({ ...f, url: `https://news.google.com/rss/search?q=${encodeURIComponent(f.query)}&hl=en-US&gl=US&ceid=US:en` }));

async function loadSearchStories() {
  const { values, errors } = await fetchAll(SEARCH_FEEDS, async ({ url }) => {
    const { items } = await fetchFeed(url);
    return items.map((it) => {
      const raw = stripHtml(text(it.title));
      const source = stripHtml(text(it.source)) || raw.split(' - ').at(-1);
      const date = parseDate(it.pubDate);
      const link = text(Array.isArray(it.link) ? it.link[0] : it.link);
      const title = raw.replace(/\s+-\s+[^-]+$/, '');
      if (!isLifeScience(title)) return null;
      return date && link && { title, summary: '', url: link, source, date: date.toISOString() };
    }).filter(Boolean);
  });
  return { items: values.flat(), errors };
}
const getSearchStories = cachedLoader(loadSearchStories, 30 * 60 * 1000);

// Search results have no summary and match "biotech" anywhere on the page, so a headline has to be about
// medicine or biology itself (keeps out e.g. "Ocean Atomics raises $75M for floating nuclear reactors").
const LIFE_SCIENCE_RE = /\b(bio\w*|pharma\w*|therap\w*|drugs?|medic\w*|cancer|tumou?r|vaccines?|clinic\w*|disease|genes?|genom\w*|genetic\w*|cells?|rna|dna|antibod\w*|health\w*|patients?|diagnos\w*|proteins?|molecul\w*|life sciences?|treat\w*|cures?|immun\w*|neuro\w*|cardi\w*|oncolog\w*|ADCs?|peptides?|obesity|diabetes|alzheimer\w*|parkinson\w*|rare|\w+therapeutics)\b/i;
export const isLifeScience = (title) => LIFE_SCIENCE_RE.test(title);

// Headlines saying a company launched an investment fund ("Formation Bio unveils $600M fund ..."). Another
// outlet may report the same money as "Formation raises $600 million", which isn't a funding round.
const FUND_LAUNCH_RE = /\b(launches|unveils|announces|raises|debuts|opens)\b.*\bfund\b/i;

// Drops rounds whose company is named in a fund-launch headline.
export function withoutFundLaunches(rounds, stories) {
  const fundTitles = stories.map((s) => s.title).filter((title) => FUND_LAUNCH_RE.test(title)).map((title) => title.toLowerCase());
  return rounds.filter((r) => {
    const core = coreName(r.name);
    return !core || !fundTitles.some((title) => new RegExp(`\\b${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(title));
  });
}

export async function getFundingRounds() {
  const [{ items, fetchedAt }, search] = await Promise.all([getLiveNews(), getSearchStories().then((r) => r.items, () => [])]);
  const cutoff = Date.now() - MAX_AGE_DAYS * DAY_MS;
  const stories = [...items, ...search].filter((s) => new Date(s.date).getTime() >= cutoff);
  const rounds = stories
    // Oldest first, so the earliest report of a round is kept and later coverage only fills gaps.
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map(parseRound)
    .filter(Boolean);
  return { items: withoutFundLaunches(mergeRounds(rounds), stories), fetchedAt };
}
