import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLifeScience, mergeRounds, parseRound, withoutFundLaunches } from '../server/funding.js';

// [headline, expected "name|amount|stage"] — null means it must NOT be read as a funding round.
const cases = [
  ['AusperBio adds $120M series C to advance hep B oligo therapy through phase 3', 'AusperBio|$120M|Series C'],
  ['Kasvu Therapeutics raises 30M euros in Series A financing round', 'Kasvu Therapeutics|€30M|Series A'],
  ['Basecamp Research Raise $140M Series C Financing Toward Advancing AI-Designed Drugs', 'Basecamp Research|$140M|Series C'],
  ['TwoStep Therapeutics Announces Oversubscribed $62.5 Million Series A Financing', 'TwoStep Therapeutics|$62.5M|Series A'],
  ['AQ Biotech raises €2.5M seed to scale urine cancer test', 'AQ Biotech|€2.5M|Seed'],
  ['Solstice rises with $225M series A to advance next-gen CTLA-4 immunotherapy', 'Solstice|$225M|Series A'],
  ['Dementia biotech Kinoxis raises $6.75 million with a $2.5m grant', 'Kinoxis|$6.75M|Other'],
  ['BigHat Bio raises USD 75m Series C as AI-designed protein therapeutics advance', 'BigHat Bio|$75M|Series C'],
  ['Novo inks $1.3B Nanexa deal to unlock long-acting obesity injectables', null],
  ['Former Mural Oncology CEO launches new cancer biotech with $225M in venture capital', null],
  ['Trump’s Department of War bets $47M on Flagship biotechs', null],
  ['Lexeo takes up the Mantle in $8M acquisition for Friedreich ataxia assets', null],
  ['Growth mode: 3 biotechs that are staffing up after series B raises', null],
  ['Merck sees pivotal victory for $3B eye disease prospect', null],
  // Investors raising their own funds.
  ['OrbiMed raises $3B in new life sciences funds, including $1B+ for Asia', null],
  ['Forbion raises $2.6 billion, its largest fundraise to date', null],
  ['OrbiMed raises $3bn to back global life science players', null],
  ['Biotech VC Forbion raises record $2.6B to support 30 ‘high-potential’ companies', null],
  ['Venture builder NeoSci Ventures raises S$70 million for inaugural biotech fund', null],
  // Not funding: analyst price targets, valuations, credit lines.
  ['RBC Capital maintains Krystal Biotech at Outperform, raises price target to $385', null],
  ['H.C. Wainwright raises Moleculin Biotech stock price target to $56 By Investing.com', null],
  ['Exclusive: Leash Bio raises seed round at $30M valuation', null],
  ['Ro secures up to $2B from General Catalyst to get more customers', null],
  // Currencies and units.
  ['Onward Therapeutics Closes NT$900 Million (approximately US$28 Million) Series B', 'Onward Therapeutics|$28M|Series B'],
  ['CPR Therapeutics Closes $500,000 Seed-B Round to Advance Cardiac Arrest Device', null],
  // Names with labels in front.
  ['Big Pharma-backed Enara raises $117M to search for T cell engager targets', 'Enara|$117M|Other'],
  ['Exclusive: Boltz raises $110M as usage of its AI drug design software jumps 50-fold', 'Boltz|$110M|Other'],
  ['British Biotech Enara Bio Raises $117m in Upsized Series C Round', 'Enara Bio|$117M|Series C'],
  ['Novo Holdings-backed Windward Bio raises $175 million in US IPO', 'Windward Bio|$175M|IPO'],
  ['Patient-Founded Biotech Company Amatica Raises $3.7 Million', 'Amatica|$3.7M|Other'],
  ['China AI Biotech Firm Raises $200 Million in Oman-Backed Round', null],
  ['Windward Bio prices IPO at $17, shares jump 68% on first day', null],
  ['AI Peptide Drug Lab Capable Raises $38M Seed to Automate Drug Discovery', 'Capable|$38M|Seed'],
  // Buying assets is a deal, not a raise.
  ["OpenAI-funded Biossil snags Theriva's unwanted antibiotic degrader portfolio for up to $91M", null],
  // Several companies sharing one total.
  ['TRexBio, Retension raise $161.7M in IPOs; City, Iambic set proposed offering terms', null],
  // Labels and marks around names.
  ['AI Biotech Iambic Gets $150M in IPO Cash for ‘Molecular Superintelligence’ Drug R&D', 'Iambic|$150M|IPO'],
  ["Cambridge's Neela Biotech Raises £2.1 Million (€1.8 Million) to Turn Waste Into SAF", 'Neela Biotech|£2.1M|Other'],
  ['Soufflé Therapeutics™ Announces Oversubscribed $135 Million Series B Financing', 'Soufflé Therapeutics|$135M|Series B'],
  ['Syncona portfolio company OMass Therapeutics raises $310 million', 'OMass Therapeutics|$310M|Other'],
];

for (const [title, want] of cases) {
  test(title, () => {
    const r = parseRound({ title, summary: '', date: new Date().toISOString(), url: 'https://example.com', source: 'test' });
    assert.equal(r ? `${r.name}|${r.amountLabel}|${r.stage}` : null, want);
  });
}

// [headline, expected sector] for the Startups sector filter.
const sectors = [
  ['Corvane Pharma raises $120M series B for oral degraders', 'Pharma'],
  ['Dosera adds $45M series A to build long-acting injectables', 'Pharma'],
  ['Kinetix lands $11M seed for small-molecule kinase inhibitors', 'Pharma'],
  ['Corsera raises $80M series B to take its weight-loss pill into phase 2', 'Pharma'],
  ['Verdiva Bio raises $411M series A for once-weekly oral obesity pills', 'Pharma'],
  ['Indian drugmaker Zenara secures $40M series B', 'Pharma'],
  ['AusperBio adds $120M series C to advance hep B oligo therapy through phase 3', 'Biotech'],
  ['BigHat Bio raises USD 75m Series C as AI-designed protein therapeutics advance', 'Biotech'],
];

for (const [title, want] of sectors) {
  test(`sector: ${title}`, () => {
    const r = parseRound({ title, summary: '', date: new Date().toISOString(), url: 'https://example.com', source: 'test' });
    assert.equal(r?.sector, want);
  });
}

test('repeat coverage of one round is merged', () => {
  const round = (title, source) => parseRound({ title, summary: '', date: '2026-10-16T00:00:00Z', url: 'https://example.com', source });
  const merged = mergeRounds([
    round('City raises $200M in IPO to take RNAi drugs forward', 'a'),
    round('City Therapeutics raises $200M in upsized IPO', 'b'),
    round('Biogen-backed Estuary raises $93M for kidney gene therapies', 'a'),
    round('Estuary secures $103m to advance kidney disease gene therapies', 'c'),
    round('Estuary Labs raises $10M seed', 'd'),
  ]);
  assert.deepEqual(merged.map((r) => `${r.name}|${r.amountLabel}|${r.sources.join(',')}`), [
    'City Therapeutics|$200M|a,b',
    'Estuary|$93M|a,c',
    'Estuary Labs|$10M|d',
  ]);
});

test("money for a company's own investment fund is not a funding round", () => {
  const story = (title) => ({ title, summary: '', date: '2026-10-29T00:00:00Z', url: 'https://example.com', source: 's' });
  const stories = [
    story("Formation raises $600 million to fix AI's biotech bottleneck"),
    story('In a Twist, Venture-Backed Biotech Formation Bio Raises Its Own Investment Fund'),
    story('Dren Bio Raises $350M to Advance Antibody Therapeutics'),
  ];
  const rounds = stories.map(parseRound).filter(Boolean);
  assert.deepEqual(withoutFundLaunches(rounds, stories).map((r) => r.name), ['Dren Bio']);
});

test('one round reported under different names or currencies is merged', () => {
  const round = (title, date) => parseRound({ title, summary: '', date, url: 'https://example.com', source: 's' });
  const merged = mergeRounds([
    round('Isomorphic Labs raises $5B series C months after $2.1B round', '2026-11-17T00:00:00Z'),
    round('Demis Hassabis Raises $5 Billion in His Quest to Solve All Disease', '2026-11-18T00:00:00Z'),
    round('Pheno raises $24M as race to develop myelin-repair drugs gathers pace', '2026-12-09T00:00:00Z'),
    round('Pheno Therapeutics Raises £18M in Series A Funding', '2026-12-09T00:00:00Z'),
    round('Sanofi-backed Windward Bio raises $225 million in its Nasdaq IPO', '2026-11-13T00:00:00Z'),
    round('Windward nets $175M IPO, bringing 2026 biotech debuts to 35', '2026-11-13T00:00:00Z'),
    round('Targeting the dark genome, Enara raises $117M for new cancer drugs', '2026-12-09T00:00:00Z'),
    round('British Biotech Enara Bio Raises $117m in Upsized Series C Round', '2026-12-11T00:00:00Z'),
  ]);
  assert.deepEqual(merged.map((r) => r.name), ['Isomorphic Labs', 'Pheno Therapeutics', 'Windward Bio', 'Enara Bio']);
});

test('search headlines must be about life sciences', () => {
  assert.equal(isLifeScience('Ocean Atomics raises $75M seed round to build floating nuclear reactors'), false);
  assert.equal(isLifeScience('Enara raises $117M for new cancer drugs'), true);
  assert.equal(isLifeScience('Altay Therapeutics Closes $37 Million Series A'), true);
});
