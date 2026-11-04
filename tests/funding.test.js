import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRounds, parseRound, withoutFundLaunches } from '../server/funding.js';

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
