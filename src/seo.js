// Title, description and indexing rules per URL. Used by the browser (document.title on navigation)
// and by api/page.js, which writes these tags into the HTML for crawlers and link previews.
import { companies } from './data/companies.js';
import { categoryById } from './data/categories.js';
import { trendByKey, trendLabel } from './services/trending.js';

export const SITE_NAME = 'Spill the Genes';
export const FOUNDER = 'Rudhrraksh Pattell';
// Canonical origin for links in sitemaps and share tags. Override with SITE_URL for a custom domain.
export const DEFAULT_SITE_URL = 'https://spillthegenes.online';
export const OG_IMAGE_PATH = '/og-image.png';

const HOME = {
  title: 'Spill the Genes: biotech and pharma news, served hot',
  description: 'Spill the Genes, founded by Rudhrraksh Pattell: the juiciest biotech and pharma news from STAT, Fierce Biotech and BioPharma Dive, plus funding rounds, company profiles, videos and podcasts.',
};

const page = (title, description) => ({ title: `${title} | ${SITE_NAME}`, description });

// Returns { title, description, status, index } for a path like "/companies/vertex" and its query.
export function metaFor(pathname, query = {}) {
  const [section, id, ...rest] = pathname.split('/').filter(Boolean);
  const notFound = { ...page('Page not found', 'This page doesn’t exist. Head back to today’s biotech brief.'), status: 404, index: false };

  if (section === 'connect') {
    const connect = (title, description, index = false) => ({ ...page(title, description), status: 200, index });
    if (!id) return connect('Connect: the community for biotech and pharma students', 'Join Connect on Spill the Genes: create your profile, follow biotech and pharma students from universities worldwide, and share what you’re learning.', true);
    if (id === 'guidelines' && !rest.length) return connect('Connect community guidelines', 'The rules that keep Connect safe and useful for biotech and pharma students aged 13 and over.', true);
    if (id === 'join' && !rest.length) return connect('Join Connect', 'Create your free Connect profile on Spill the Genes.');
    // Member pages are never indexed: some members are under 18.
    if (id === 'u' && rest.length >= 1 && rest.length <= 2) return connect(`@${rest[0]} on Connect`, 'A biotech or pharma student on Spill the Genes Connect.');
    if (id === 'p' && rest.length === 1) return connect('Post on Connect', 'A post from Connect, the Spill the Genes community for biotech and pharma students.');
    if (id === 'messages' && rest.length <= 1) return connect('Messages', 'Your Connect messages.');
    if ((id === 'settings' || id === 'search') && !rest.length) return connect('Connect', 'Connect on Spill the Genes.');
    return notFound;
  }
  if (rest.length) return notFound;

  switch (section) {
    case undefined:
      return { ...HOME, status: 200, index: true };
    case 'news': {
      if (id) return notFound;
      const cat = categoryById[query.category];
      const trend = trendByKey[query.trend];
      if (trend) return { ...page(`${trendLabel(trend)} news`, `The latest biotech stories about ${trendLabel(trend)}, updated throughout the day.`), status: 200, index: false };
      return cat
        ? { ...page(`${cat.label} news`, `The latest ${cat.label.toLowerCase()} stories in biotech, updated throughout the day from leading newsrooms.`), status: 200, index: true }
        : { ...page('Biotech news today', 'Live biotech news from STAT, Fierce Biotech, BioPharma Dive, GEN and more: research breakthroughs, clinical readouts, approvals and deals.'), status: 200, index: !query.q };
    }
    case 'companies': {
      if (!id) return { ...page('Top biotech and pharma companies', `Profiles of ${companies.length} leading biotech and pharma companies, from Genentech, Moderna and Vertex to Pfizer, Eli Lilly and Novo Nordisk: medicines, pipelines and milestones.`), status: 200, index: true };
      const c = companies.find((x) => x.id === id);
      if (!c) return notFound;
      const products = c.products.slice(0, 3).map((p) => p.name).join(', ');
      return {
        ...page(`${c.name}: company profile, pipeline & news`, `${c.name} (${c.ticker}), founded ${c.founded} in ${c.hq}. ${c.tagline} Key medicines include ${products}.`),
        status: 200,
        index: true,
      };
    }
    case 'startups':
      if (id) return notFound;
      return { ...page('Biotech funding tracker', 'The latest biotech venture rounds and IPOs, pulled from the news with amounts, stages and therapeutic areas.'), status: 200, index: !query.q };
    case 'media':
      if (id) return notFound;
      return { ...page('Biotech videos', 'The latest videos from STAT, Endpoints News, the Broad Institute, Nature and Science, alongside today’s top biotech stories.'), status: 200, index: !query.v };
    case 'drugs':
      if (id) return notFound;
      return query.q
        ? { ...page(`${query.q.slice(0, 40)}: what it is and what it’s for`, `${query.q.slice(0, 40)} explained in plain words: what it treats, how it works and who makes it, from the official FDA label.`), status: 200, index: false }
        : { ...page('Explain a drug in plain words', 'Type any medicine and see what it’s used for, how it works and which company makes it, in simple language from official FDA labels.'), status: 200, index: true };
    case 'privacy':
      if (id) return notFound;
      return { ...page('Privacy policy', 'How Spill the Genes and Spill the Genes Connect collect, use and protect your information, and how to delete your account.'), status: 200, index: true };
    case 'podcasts':
      if (id) return notFound;
      return { ...page('Biotech podcasts', 'New episodes from The Readout Loud, Biotech Hangout, The Long Run and more, playable right in your browser.'), status: 200, index: true };
    default:
      return notFound;
  }
}

// Paths listed in sitemap.xml.
export const SITEMAP_PATHS = ['/', '/news', '/companies', ...companies.map((c) => `/companies/${c.id}`), '/startups', '/media', '/podcasts', '/connect', '/connect/guidelines', '/privacy', '/drugs'];
