'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { sameAddress, suggest } from '../lib/address';
import { GROUPS, day, degrees, minutesBetween, span } from '../lib/format';
import { Pigeon } from './pigeon';

const ZIP = '10453';

type Step = {
  unique_key: string;
  created_date: string;
  closed_date: string | null;
  minutes_to_close: number | null;
  quick_close: boolean;
  group: string | null;
  descriptor: string | null;
  resolution_description: string | null;
};
type Chain = {
  bbl: string | null;
  address: string | null;
  matched_by: string;
  agency: string;
  complaint_type: string;
  headline: boolean;
  steps: Step[];
};
type ZipFile = {
  zip: string;
  window: { from: string; to: string };
  coverage: { rows: number; with_bbl: number; by_address: number; unmatched: number };
  chains: Chain[];
};
type SurveyGroup = { agency: string; complaint_type: string; answers: number; not_corrected: number; not_corrected_pct: number };
type Survey = { years: { from: string; to: string }; groups: SurveyGroup[] };

const MIN_ANSWERS = 30;
const num = (n: number) => n.toLocaleString('en-US');

async function load<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res.json();
}

export default function Page() {
  const [data, setData] = useState<ZipFile | null>(null);
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [shown, setShown] = useState<{ address: string; chains: Chain[] } | null>(null);
  const [flight, setFlight] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const results = useRef<HTMLElement>(null);
  // The box keeps its own text, so words typed before the page's script has loaded are not wiped.
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    load<ZipFile>(`/data/zip/${ZIP}.json`)
      .then((d) => { setData(d); setLoadState('ready'); })
      .catch(() => setLoadState('failed'));
    // The survey is a second file. If it does not load, the chains still show and the bar is hidden.
    load<Survey>('/data/survey.json').then(setSurvey).catch(() => setSurvey(null));
    // Pick up an address sent by the plain form (?q=), or typed before the script was ready.
    const sent = new URLSearchParams(window.location.search).get('q');
    if (sent && box.current) { box.current.value = sent; setTyped(sent); setPending(sent); }
    else if (box.current?.value) { setTyped(box.current.value); setOpen(true); }
  }, []);

  // A search made while the records were still loading runs as soon as they arrive.
  useEffect(() => {
    if (pending == null || loadState === 'loading') return;
    setPending(null);
    go(pending);
  }, [pending, loadState]); // eslint-disable-line react-hooks/exhaustive-deps

  const addresses = useMemo(
    () => Array.from(new Set((data?.chains || []).map((c) => c.address).filter((a): a is string => !!a))),
    [data],
  );
  const options = useMemo(() => (open ? suggest(addresses, typed) : []), [open, addresses, typed]);
  const example = useMemo(() => {
    const best = (data?.chains || []).filter((c) => c.headline && c.address && c.steps.length >= 3)
      .sort((a, b) => b.steps.length - a.steps.length)[0];
    return best?.address || '';
  }, [data]);
  const surveyFor = (c: Chain) => {
    const g = survey?.groups.find((s) => s.agency === c.agency && s.complaint_type === c.complaint_type.toUpperCase());
    return g && g.answers >= MIN_ANSWERS ? g : null;
  };

  function show(address: string) {
    const chains = (data?.chains || []).filter((c) => c.address && sameAddress(c.address, address));
    setTyped(address);
    if (box.current) box.current.value = address;
    setOpen(false);
    setNote('');
    setShown({ address, chains });
    setFlight((n) => n + 1);
    setTimeout(() => results.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 900);
  }

  function go(text: string) {
    setOpen(false);
    if (!text.trim()) { setShown(null); setNote('Type a street address first, like 1955 Grand Concourse.'); return; }
    if (loadState === 'loading') { setNote('Loading the records.'); setPending(text); return; }
    if (loadState === 'failed' || !data) { setShown(null); setNote('The records could not be loaded. Check your connection and try again.'); return; }
    const fits = suggest(addresses, text);
    if (fits.length && (fits.length === 1 || sameAddress(fits[0], text))) { show(fits[0]); return; }
    setShown(null);
    if (fits.length) { setOpen(true); setNote('More than one address fits. Pick one from the list.'); return; }
    setNote(`No report that was closed and then reported again was found at "${text.trim()}" in the records loaded here. `
      + `Only ZIP ${data.zip} in the Bronx is loaded, for reports filed from ${data.window.from} to ${data.window.to}.`);
  }

  const reports = shown ? shown.chains.flatMap((c) => c.steps.map((_, i) => i > 0)) : [];
  const birds = shown ? reports.slice(0, 24) : [false, true, false, false, true, false, true];
  const back = reports.filter(Boolean).length;

  return (
    <main>
      <section className="hero">
        <div className="top">
          <h1>311 complaints that flew back to your building</h1>
          <p className="line">Public 311 records, checked for reports that were closed and then filed again.</p>
          <form className="ask" action="/" method="get" onSubmit={(e) => { e.preventDefault(); go(box.current?.value ?? typed); }}>
            <div className="field">
              <input
                type="text"
                name="q"
                ref={box}
                aria-label="Street address in the Bronx"
                placeholder="Type a Bronx address"
                autoComplete="off"
                onChange={(e) => { setTyped(e.target.value); setOpen(true); setNote(''); }}
              />
              {options.length > 0 && (
                <ul className="list" role="listbox" aria-label="Addresses that fit">
                  {options.map((a) => (
                    <li key={a} role="option" aria-selected="false" tabIndex={0}
                      onClick={() => show(a)} onKeyDown={(e) => { if (e.key === 'Enter') show(a); }}>
                      {a}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button type="submit" data-testid="go">Shoo them off</button>
          </form>
          {example && !shown && (
            <p className="try">Or try <a href="#" onClick={(e) => { e.preventDefault(); show(example); }}>{example}</a></p>
          )}
          {note && <p className="note" data-testid="note" role="status">{note}</p>}
          {loadState === 'failed' && !note && (
            <p className="note" data-testid="note" role="status">The records could not be loaded. Check your connection and try again.</p>
          )}
        </div>
        <div className="roof" aria-hidden="true">
          <div className="birds" key={flight}>
            {birds.map((band, i) => (
              <span key={i} className={flight ? (band ? 'back' : 'gone') : ''} style={{ animationDelay: `${(i % 6) * 60}ms` }}>
                <Pigeon band={band} />
              </span>
            ))}
          </div>
          <div className="ledge" />
        </div>
      </section>

      {shown && (
        <section className="results" ref={results}>
          <h2>{shown.address}</h2>
          {shown.chains.length === 0 ? (
            <p className="note" data-testid="note">No report that was closed and then reported again was found here.</p>
          ) : (
            <p className="sum">
              {num(reports.length)} reports in {num(shown.chains.length)} {shown.chains.length === 1 ? 'chain' : 'chains'}.{' '}
              <span className="band" /> {num(back)} were filed after an earlier report for the same problem had been closed.
              {reports.length > 24 && ' The ledge shows the first 24.'}
            </p>
          )}
          {shown.chains.map((c) => {
            const s = surveyFor(c);
            return (
              <article className="chain" data-testid="chain" key={c.steps[0].unique_key}>
                <header>
                  <h3>{c.complaint_type}</h3>
                  <p>
                    {c.agency}. {num(c.steps.length)} reports, {day(c.steps[0].created_date).split(',').slice(0, 2).join(',')} to{' '}
                    {day(c.steps[c.steps.length - 1].created_date).split(',').slice(0, 2).join(',')}.{' '}
                    {c.matched_by === 'bbl' ? `Same building lot (BBL ${c.bbl}).` : 'Matched by address, the record has no lot number.'}
                    {!c.headline && ' Noise and parking reports are new events, so this chain stays out of the main count.'}
                  </p>
                </header>
                <aside>
                  {s ? (
                    <div className="survey" data-testid="survey-bar" data-pct={s.not_corrected_pct}>
                      <p className="big">{Math.round(s.not_corrected_pct)}%</p>
                      <div className="track"><div className="fill" style={{ width: `${s.not_corrected_pct}%` }} /></div>
                      <p>
                        of {num(s.answers)} answers to the city's 311 survey about {c.agency} and {c.complaint_type}, across the city,
                        said the agency did not correct the issue ({survey?.years.from} to {survey?.years.to}).
                      </p>
                      <p className="small">The survey is not linked to single requests, so this is about this kind of report, not this building.</p>
                    </div>
                  ) : (
                    <p className="small">
                      {survey ? `The city's survey has fewer than ${MIN_ANSWERS} answers for ${c.agency} and ${c.complaint_type}, so no survey bar is shown.`
                        : 'The survey numbers could not be loaded, so no survey bar is shown.'}
                    </p>
                  )}
                </aside>
                <ol>
                  {c.steps.map((st, i) => {
                    const prev = c.steps[i - 1];
                    const gap = prev?.closed_date ? minutesBetween(prev.closed_date, st.created_date) : null;
                    const mins = st.minutes_to_close;
                    return (
                      <li data-testid="step" key={st.unique_key}>
                        {gap != null && <p className="again"><span className="band" /> Reported again {span(gap)} after that close</p>}
                        <p className="when">
                          <Pigeon band={i > 0} />
                          <span>
                            <b>Reported {day(st.created_date)}</b>
                            {st.descriptor && st.descriptor !== 'N/A' && `: ${st.descriptor}`}
                          </span>
                        </p>
                        {st.closed_date == null || mins == null ? (
                          <p className="closed">Still open when these records were read.</p>
                        ) : (
                          <>
                            <p className="closed">
                              {mins < 0 ? 'The record gives a close time before the report time.' : <b>Closed in {span(mins)}</b>}
                              {st.group && mins >= 0 && <>. The agency {GROUPS[st.group] || 'closed it'}.</>}
                              {st.quick_close && <span className="quick" data-testid="quick-close">Closed in under 10 minutes</span>}
                            </p>
                            {st.resolution_description
                              ? <blockquote><span className="who">The agency's own words</span>{degrees(st.resolution_description)}
                                {!/[.!?)]\s*$/.test(st.resolution_description) && <span className="who cut">The city's record cuts off here.</span>}</blockquote>
                              : <p className="small">The record has no closing words.</p>}
                          </>
                        )}
                        <p className="small">
                          <a href={`https://data.cityofnewyork.us/resource/erm2-nwe9.json?unique_key=${st.unique_key}`} target="_blank" rel="noreferrer">
                            City record {st.unique_key}
                          </a>
                        </p>
                      </li>
                    );
                  })}
                </ol>
              </article>
            );
          })}
        </section>
      )}

      {data && (
        <footer>
          <p>
            Loaded now: ZIP {data.zip} in the Bronx, reports filed from {data.window.from} to {data.window.to}. {num(data.coverage.rows)} closed
            reports: {num(data.coverage.with_bbl)} matched by building lot number, {num(data.coverage.by_address)} by address,{' '}
            {num(data.coverage.unmatched)} with neither. Other ZIP codes and months are not loaded yet.
          </p>
          <p>
            A chain is a report the agency closed saying it was fixed or that no problem was seen, then a new report at the same building
            for the same problem within 30 days. The records carry no apartment number, so two reports at one building can come from
            different apartments. A new report does not prove the first one was closed wrongly.
          </p>
          <p>
            Sources: NYC Open Data, <a href="https://data.cityofnewyork.us/d/erm2-nwe9">311 Service Requests</a> and the{' '}
            <a href="https://data.cityofnewyork.us/d/5ijn-vbdv">311 Customer Satisfaction Survey</a>.
          </p>
        </footer>
      )}
    </main>
  );
}
