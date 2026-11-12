import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { PageHeader } from '../components/ui.jsx';
import { api } from '../services/api.js';
import { navigate } from '../hooks/useRoute.js';

const POPULAR = ['Ozempic', 'Paracetamol', 'Keytruda', 'Metformin', 'Humira', 'Lipitor', 'Mounjaro', 'Eliquis'];

// "Explain a drug": type any medicine and get what it's for, how it works and the company behind it,
// in plain words. The search lives in the URL (/drugs?q=ozempic) so results can be shared.
export default function Drugs({ query }) {
  const q = (query.q ?? '').trim();
  const [input, setInput] = useState(q);
  const [state, setState] = useState({ loading: false, data: null, error: null });

  useEffect(() => setInput(q), [q]);
  useEffect(() => {
    if (!q) return setState({ loading: false, data: null, error: null });
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    api.getDrug(q).then(
      (data) => !cancelled && setState({ loading: false, data, error: null }),
      () => !cancelled && setState({ loading: false, data: null, error: 'Couldn’t reach the drug database. Try again in a minute.' }),
    );
    return () => { cancelled = true; };
  }, [q]);

  const search = (name) => {
    const v = name.trim();
    if (v.length >= 2) navigate(`/drugs?q=${encodeURIComponent(v)}`);
  };

  return (
    <>
      <PageHeader eyebrow="Explain a drug" title="What is this medicine?" description="Type any medicine, brand or generic, and get what it’s used for, how it works and who makes it, in plain words." compact />
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
        <form onSubmit={(e) => { e.preventDefault(); search(input); }} className="flex gap-2">
          <label className="relative flex-1">
            <span className="sr-only">Medicine name</span>
            <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="e.g. Ozempic, paracetamol, Keytruda"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck="false"
              maxLength={60}
              className="input !py-3 pl-11 text-base"
            />
          </label>
          <button disabled={input.trim().length < 2 || state.loading} className="focus-ring shrink-0 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
            Explain
          </button>
        </form>

        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
          {POPULAR.map((name) => (
            <button key={name} onClick={() => search(name)} className="chip chip-idle focus-ring shrink-0">{name}</button>
          ))}
        </div>

        <div className="mt-8" aria-live="polite">
          {state.loading && <Loading name={q} />}
          {state.error && <p className="card p-6 text-sm text-rose-600">{state.error}</p>}
          {!state.loading && state.data && (state.data.found ? <DrugCard d={state.data} /> : <NotFound d={state.data} onPick={search} />)}
          {!q && <Intro />}
        </div>

        <p className="mt-10 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:bg-amber-400/10 dark:text-amber-200">
          <span className="font-semibold">For learning, not medical advice.</span> Details come from official US drug labels (FDA) and may differ from medicines sold in other countries. Never start, stop or change a medicine without asking a doctor or pharmacist.
        </p>
      </div>
    </>
  );
}

function Loading({ name }) {
  return (
    <div className="card space-y-4 p-6" aria-busy="true">
      <p className="text-sm text-slate-500">Reading the official label for <span className="font-semibold text-slate-700 dark:text-slate-200">{name}</span> and putting it into plain words…</p>
      <div className="skeleton h-8 w-48" />
      <div className="skeleton h-4 w-full" />
      <div className="skeleton h-4 w-5/6" />
      <div className="skeleton h-4 w-2/3" />
    </div>
  );
}

function Intro() {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {[
        ['flask', 'What it’s for', 'The illnesses it treats, without the jargon.'],
        ['sparkles', 'How it works', 'What it actually does inside your body.'],
        ['building', 'Who makes it', 'The company behind the medicine.'],
      ].map(([icon, title, text]) => (
        <div key={title} className="card p-5">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-300"><Icon name={icon} className="h-5 w-5" /></span>
          <p className="mt-3 font-semibold text-slate-900 dark:text-white">{title}</p>
          <p className="mt-1 text-sm text-slate-500">{text}</p>
        </div>
      ))}
    </div>
  );
}

function NotFound({ d, onPick }) {
  return (
    <div className="card p-6 text-center">
      <p className="font-display text-xl font-semibold text-slate-900 dark:text-white">
        {d.demo ? 'Drug lookups need the live site' : `We couldn’t find “${d.query}”`}
      </p>
      {!d.demo && (
        <p className="mt-2 text-sm text-slate-500">
          Check the spelling, or try the generic name (the ingredient) instead of a local brand. This search covers medicines approved in the US.
        </p>
      )}
      {d.suggestions?.length > 0 && (
        <p className="mt-4 flex flex-wrap items-center justify-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          Did you mean
          {d.suggestions.map((s) => <button key={s} onClick={() => onPick(s)} className="chip chip-idle focus-ring capitalize">{s}</button>)}
        </p>
      )}
    </div>
  );
}

function Section({ icon, title, items, tone = 'brand' }) {
  if (!items?.length) return null;
  const tones = { brand: 'bg-brand-500/10 text-brand-600 dark:text-brand-300', helix: 'bg-helix-500/10 text-helix-600 dark:text-helix-400', amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-300' };
  return (
    <section className="mt-6">
      <h3 className="flex items-center gap-2 font-display text-lg font-semibold text-slate-900 dark:text-white">
        <span className={`grid h-8 w-8 place-items-center rounded-lg ${tones[tone]}`}><Icon name={icon} className="h-4 w-4" /></span>
        {title}
      </h3>
      <ul className="mt-3 space-y-2 pl-1">
        {items.map((item) => (
          <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
            <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DrugCard({ d }) {
  const s = d.summary;
  const sameName = d.brand && d.generic && d.brand.toLowerCase() === d.generic.toLowerCase();
  const maker = d.makerCount > 2 ? `Many companies (it’s a generic), for example ${d.maker}` : d.maker ?? 'Not listed on the label';
  const facts = [
    ['Made by', maker],
    ['Type', d.type],
    ['Taken', d.route],
    ['Drug family', d.drugClass],
  ].filter(([, v]) => v);

  return (
    <article className="card overflow-hidden">
      <div className="bg-gradient-to-br from-brand-600 to-helix-600 p-6 text-white sm:p-8">
        {d.aliasOf && <p className="mb-2 text-sm text-white/80">“{d.query}” is sold in the US as {d.aliasOf}.</p>}
        <h2 className="font-display text-3xl font-semibold tracking-tight">{d.brand ?? d.generic}</h2>
        {!sameName && d.generic && <p className="mt-1 text-white/80">Generic name: {d.generic}</p>}
        {s.oneLiner && <p className="mt-4 text-lg leading-snug">{s.oneLiner}</p>}
      </div>

      <div className="p-6 sm:p-8">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">{k}</dt>
              <dd className="mt-0.5 text-[15px] text-slate-800 dark:text-slate-200">{v}</dd>
            </div>
          ))}
        </dl>

        <Section icon="flask" title="What it’s used for" items={s.usedFor} />
        <Section icon="sparkles" title="How it works" items={s.howItWorks} tone="helix" />
        <Section icon="shield" title="Good to know" items={s.goodToKnow} tone="amber" />

        <p className="mt-8 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500 dark:border-white/5">
          {d.simplified ? 'Explained in plain words by AI, using only the official FDA label.' : 'Quoted from the official FDA label.'}
          {d.source && <> <a href={d.source} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-600 underline dark:text-brand-300">Read the full label</a>{d.updated && ` (updated ${d.updated})`}.</>}
        </p>
      </div>
    </article>
  );
}
