'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { sameAddress, suggest } from '../lib/address';
import { GROUPS, day, degrees, minutesBetween, span } from '../lib/format';
import { Pigeon } from './pigeon';
import { Ledge, capacity } from './ledge';
import type { LedgeHandle } from './ledge';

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
type Count = { claimed_closures: number; came_back: number; came_back_pct: number };
type ZipFile = {
  zip: string;
  window: { from: string; to: string };
  coverage: { rows: number; with_bbl: number; by_address: number; unmatched: number };
  counts: { headline: Count; headline_by_agency: (Count & { agency: string })[] };
  chains: Chain[];
};
type SurveyGroup = { agency: string; complaint_type: string; answers: number; not_corrected: number; not_corrected_pct: number };
type Survey = { years: { from: string; to: string }; groups: SurveyGroup[] };

const MIN_ANSWERS = 30;
const num = (n: number) => n.toLocaleString('en-US');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-10-01" to "2026-11-01" reads as "Oct 2026". Any other window is written out in full.
function windowWords(w: { from: string; to: string }): string {
  const [y, m, d] = w.from.split('-').map(Number);
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
  return d === 1 && w.to === next ? `${MONTHS[m - 1]} ${y}` : `${w.from} to ${w.to}`;
}

// The ledge for the whole ZIP: one pigeon for a fixed number of reports, the same on every screen.
// The rate is the smallest round number that keeps the flock at 18 pigeons or fewer.
const MOST = 18;
function rateFor(reports: number): number {
  for (let step = 1; ; step *= 10) for (const r of [step, 2 * step, 5 * step]) if (Math.round(reports / r) <= MOST) return r;
}
function zipFlock(c: Count): boolean[] {
  const rate = rateFor(c.claimed_closures);
  const n = Math.round(c.claimed_closures / rate);
  const red = Math.min(n, Math.round(c.came_back / rate));
  // A fixed shuffle, so the banded pigeons sit in the same mixed places on every visit.
  const order = Array.from({ length: n }, (_, i) => i);
  let seed = 311;
  for (let i = n - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const flags = Array(n).fill(false);
  order.slice(0, red).forEach((i) => { flags[i] = true; });
  return flags;
}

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
  const [room, setRoom] = useState(0);
  const [round, setRound] = useState(0);
  const [shoos, setShoos] = useState(0);
  const [left, setLeft] = useState<number | null>(null);
  const ledge = useRef<LedgeHandle>(null);
  const scroll = useRef(0);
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
    const fit = () => setRoom(capacity(document.documentElement.clientWidth));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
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
    setRound((n) => n + 1);
    setLeft(null);
    setShoos(0);
    // Let the pigeons land on the ledge first, then bring the chains up.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.clearTimeout(scroll.current);
    scroll.current = window.setTimeout(
      () => results.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }), calm ? 50 : 2600);
  }

  function shoo(x?: number) {
    if (ledge.current?.shoo(x)) setShoos((n) => n + 1);
  }

  function wholeZip() {
    window.clearTimeout(scroll.current);
    setShown(null); setNote(''); setTyped(''); setOpen(false);
    if (box.current) box.current.value = '';
    setRound((n) => n + 1); setLeft(null); setShoos(0);
  }

  function go(text: string) {
    setOpen(false);
    if (!text.trim()) {
      // Nothing typed: say what the box needs. The pigeons on the ledge stay as they are.
      if (shown) wholeZip();
      setNote(data ? `Type a street address in Bronx ZIP ${data.zip} to check one building. The pigeons on the ledge are the whole ZIP.`
        : 'Type a street address first.');
      box.current?.focus();
      return;
    }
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
  const back = reports.filter(Boolean).length;
  const head = data?.counts.headline;
  const flock = useMemo(
    () => (!room ? [] : shown ? reports.slice(0, room) : head ? zipFlock(head) : []),
    [room, shown, head], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const banded = flock.filter(Boolean).length;
  const flockKey = `${shown ? shown.address : 'zip'}:${flock.length}:${round}`;
  const when = data ? windowWords(data.window) : '';
  const rate = head ? rateFor(head.claimed_closures) : 0;
  const canShoo = flock.length > 0 && (left == null || left > 0);

  return (
    <main>
      <section
        className="scene"
        onClick={(e) => { if (!(e.target as HTMLElement).closest('input, button, a, li, form, summary, .note')) shoo(e.clientX); }}
      >
        <Ledge ref={ledge} flags={flock} flockKey={flockKey} bandLate={!!shown} onSettle={setLeft}>
          <div className="words">
            <h1>311 complaints that flew back to your building</h1>
            <p className="line">Bronx 311 reports that were closed, then filed again within 30 days.</p>
          </div>
        </Ledge>
        <div className="wall">
          <div className="cornice" aria-hidden="true" />
          <div className="inner">
            <div className="tallybox">
              <div className="frieze" role="status" data-testid="tally">
                {loadState === 'loading' && <p>Reading the records.</p>}
                {loadState === 'failed' && <p>The ledge is empty. The records did not load.</p>}
                {data && head && !shown && (
                  <>
                    <p>
                      <b className="count">{num(head.came_back)} of {num(head.claimed_closures)}</b>{' '}
                      reports closed as fixed or &ldquo;no problem seen&rdquo; were filed again.
                    </p>
                    <p className="key">
                      {left == null
                        ? <>Each pigeon is about {num(rate)} reports. <span className="band" /> filed again. </>
                        : <><span className="band" /> {left} of {flock.length} pigeons came back. Each is about {num(rate)} reports. </>}
                      ZIP {data.zip}, {when}.
                    </p>
                  </>
                )}
                {shown && shown.chains.length > 0 && (
                  <>
                    <p>
                      <b className="count">{num(back)} of {num(reports.length)}</b>{' '}
                      reports here were filed after a close. <a href="#chains">See the chains</a>
                    </p>
                    <p className="key">Each pigeon is one report. <span className="band" /> filed after a close.</p>
                  </>
                )}
              </div>
              {canShoo && (
                <button type="button" className="shoo" data-testid="shoo" onClick={() => shoo()}>
                  {shoos > 0 ? 'Shoo them again' : 'Shoo them off'}
                </button>
              )}
            </div>
            <div className="askbox">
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
              <button type="submit" data-testid="go">Check my building</button>
            </form>
            {data && (
              <p className="more">
                {shown ? <button type="button" className="plain" onClick={wholeZip}>Back to all of ZIP {data.zip}</button>
                  : left != null ? <button type="button" className="plain" onClick={wholeZip}>Put them all back</button>
                  : null}
                <a href="#agencies" onClick={() => { const d = document.getElementById('agencies') as HTMLDetailsElement | null; if (d) d.open = true; }}>
                  ZIP {data.zip} by agency
                </a>
              </p>
            )}
            </div>
            {note && <p className="note" data-testid="note" role="status">{note}</p>}
            {loadState === 'failed' && !note && (
              <p className="note" data-testid="note" role="status">The records could not be loaded. Check your connection and try again.</p>
            )}
          </div>
        </div>
      </section>
      {shown && (
        <section className="results" id="chains" ref={results}>
          <h2>{shown.address}</h2>
          {shown.chains.length === 0 ? (
            <p className="note" data-testid="note">No report that was closed and then reported again was found here.</p>
          ) : (
            <p className="sum">
              {num(reports.length)} reports in {num(shown.chains.length)} {shown.chains.length === 1 ? 'chain' : 'chains'}.{' '}
              <span className="band" /> {num(back)} were filed after an earlier report for the same problem had been closed.
              {reports.length > flock.length && ` The ledge shows the first ${flock.length}.`}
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
                          <a href={`https://data.cityofnewyork.us/resource/erm2-nwe9.json?unique_key=${st.unique_key}`} target="_blank" rel="noopener noreferrer">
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

      {data && head && (
        <footer>
          <details id="agencies">
            <summary>ZIP {data.zip} by agency, {when}</summary>
            <table>
              <thead><tr><th scope="col">Agency</th><th scope="col">Closed as fixed or not seen</th><th scope="col">Reported again</th><th scope="col">Share</th></tr></thead>
              <tbody>
                {data.counts.headline_by_agency.map((a) => (
                  <tr key={a.agency}>
                    <th scope="row">{a.agency}</th><td>{num(a.claimed_closures)}</td><td>{num(a.came_back)}</td>
                    <td>{a.claimed_closures >= MIN_ANSWERS ? `${a.came_back_pct}%` : 'too few to say'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>Noise and parking reports are new events, so they are left out of these counts. A share is shown only for {MIN_ANSWERS} closures or more.</p>
          </details>
          <details>
            <summary>What is loaded</summary>
            <p>
              Loaded now: ZIP {data.zip} in the Bronx, reports filed from {data.window.from} to {data.window.to}. {num(data.coverage.rows)} closed
              reports: {num(data.coverage.with_bbl)} matched by building lot number, {num(data.coverage.by_address)} by address,{' '}
              {num(data.coverage.unmatched)} with neither. Other ZIP codes and months are not loaded yet.
            </p>
          </details>
          <details>
            <summary>What a chain is</summary>
            <p>
              A chain is a report the agency closed saying it was fixed or that no problem was seen, then a new report at the same building
              for the same problem within 30 days. The records carry no apartment number, so two reports at one building can come from
              different apartments.
            </p>
          </details>
          <p className="limit">A new report does not prove the first one was closed wrongly.</p>
          <p>
            Sources: NYC Open Data,{' '}
            <a href="https://data.cityofnewyork.us/d/erm2-nwe9" target="_blank" rel="noopener noreferrer">311 Service Requests</a> and the{' '}
            <a href="https://data.cityofnewyork.us/d/5ijn-vbdv" target="_blank" rel="noopener noreferrer">311 Customer Satisfaction Survey</a>.
          </p>
        </footer>
      )}
    </main>
  );
}
