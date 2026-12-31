'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { agrees, normalize, pick, suggest } from '../lib/address';
import { GROUPS, day, monthsOf, degrees, minutesBetween, span, whyLeftOut } from '../lib/format';
import { Pigeon } from './pigeon';
import { Ledge, capacity } from './ledge';
import type { LedgeHandle } from './ledge';
import { Building } from './proven';
import { CityMap } from './citymap';
import type { Where } from './citymap';
import type { Heat } from './proven';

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
// The whole Bronx in one small file: the totals, and which address has chains. The chains sit in one file per ZIP.
type Repeats = {
  window: { from: string; to: string };
  zips: string[];
  coverage: { rows: number; with_bbl: number; by_address: number; unmatched: number };
  counts: { headline: Count; headline_by_agency: (Count & { agency: string })[] };
  places: [address: string, borough: string, zip: string, chains: number, again: number][];
};
// chains: runs of one problem at the address. again: reports filed again after a closure, over all of them.
type Place = { label: string; zip: string; rows: number[]; chains: number; again: number };
type SurveyGroup = { agency: string; complaint_type: string; answers: number; not_corrected: number; not_corrected_pct: number };
type Survey = { years: { from: string; to: string }; groups: SurveyGroup[] };

const MIN_ANSWERS = 30;
// A stranger with no New York address gets one that has a case: closed on somebody's word, then a violation.
const EXAMPLE = '10 East 28 Street';
const num = (n: number) => n.toLocaleString('en-US');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-10-01" to "2026-11-01" reads as "Oct 2026". Any other window is written out in full.
function windowWords(w: { from: string; to: string }): string {
  const [y, m, d] = w.from.split('-').map(Number);
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
  return d === 1 && w.to === next ? `${MONTHS[m - 1]} ${y}` : `${w.from} to ${w.to}`;
}

// The ledge for the whole city: one pigeon for a fixed number of repeat complaints, the same on every screen.
// A red band is one an inspector proved. Shooed, the rest fly off and the banded ones come back.
// The rate is the smallest round number that keeps the flock at 18 pigeons or fewer.
const MOST = 18;
function rateFor(reports: number): number {
  for (let step = 1; ; step *= 10) for (const r of [step, 2 * step, 5 * step]) if (Math.round(reports / r) <= MOST) return r;
}
function cityFlock(t: Heat['totals']): boolean[] {
  const rate = rateFor(t.again);
  const n = Math.round(t.again / rate);
  const red = Math.min(n, Math.round(t.proven / rate));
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

// A file that has gone quiet counts as failed after a while, so nobody waits on it for ever.
async function load<T>(path: string, seconds = 15): Promise<T> {
  const res = await fetch(`/${path}`, { signal: AbortSignal.timeout(seconds * 1000) });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res.json();
}

export default function Page() {
  const [heat, setHeat] = useState<Heat | null>(null);
  // The Bronx list: undefined while it is on its way, null when it did not load.
  const [data, setData] = useState<Repeats | null | undefined>(undefined);
  const [survey, setSurvey] = useState<Survey | null>(null);
  // Where each building is, and its council district. Without it the page still answers, and the map is left out.
  const [where, setWhere] = useState<Where | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [openAt, setOpenAt] = useState<string | null>(null);
  // The chains at the address on screen: a list, or on their way, or not to be had.
  const [chains, setChains] = useState<Chain[] | 'loading' | 'failed'>([]);
  const asked = useRef('');
  const said = useRef<HTMLParagraphElement>(null);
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
    // The whole city's heat complaints are the page. The repeats in the Bronx and the survey are extra: without
    // them the page still answers.
    fetchHeat();
    load<Repeats>('data/repeats.json').then(setData).catch(() => setData(null));
    // The survey is a second file. If it does not load, the chains still show and the bar is hidden.
    load<Where>('data/places.json', 45).then(setWhere).catch(() => setWhere(null));
    load<Survey>('data/survey.json').then(setSurvey).catch(() => setSurvey(null));
    // Pick up an address sent by the plain form (?q=), or typed before the script was ready.
    const sent = new URLSearchParams(window.location.search).get('q');
    if (sent && box.current) { box.current.value = sent; setTyped(sent); setPending(sent); }
    else if (box.current?.value) { setTyped(box.current.value); setOpen(true); }
    const fit = () => setRoom(capacity(document.documentElement.clientWidth));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  function fetchHeat() {
    setLoadState('loading');
    load<Heat>('data/heat.json', 45).then((h) => { setHeat(h); setLoadState('ready'); }).catch(() => setLoadState('failed'));
  }

  // A search made while the records were still loading runs again as each file arrives, until it has its answer.
  useEffect(() => {
    if (pending == null || loadState === 'loading') return;
    setPending(null);
    if (loadState === 'failed') { setNote('The records could not be loaded. Check your connection and try again.'); return; }
    go(pending);
  }, [loadState, data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every building the page can answer for, under one name: "35 EAST 176 STREET, Bronx 10453".
  const places = useMemo(() => {
    const byKey = new Map<string, Place>();
    const at = (address: string, borough: string, zip: string) => {
      const key = `${normalize(address)}|${zip}`;
      if (!byKey.has(key)) byKey.set(key, { label: `${address}, ${borough} ${zip}`, zip, rows: [], chains: 0, again: 0 });
      return byKey.get(key)!;
    };
    heat?.buildings.forEach((b, i) => at(b[0], b[1], b[2]).rows.push(i));
    if (heat) data?.places.forEach(([address, borough, zip, n, again]) => { const p = at(address, borough, zip); p.chains += n; p.again += again; });
    return new Map(Array.from(byKey.values(), (p) => [p.label, p]));
  }, [heat, data]);
  const addresses = useMemo(() => Array.from(places.keys()), [places]);
  // The address on screen. It is looked up again when the Bronx list arrives, so its repeats turn up by themselves.
  const shown = (openAt && places.get(openAt)) || null;
  useEffect(() => { if (shown) fetchChains(shown); }, [shown?.label, shown?.chains]); // eslint-disable-line react-hooks/exhaustive-deps
  const options = useMemo(() => (open ? suggest(addresses, typed) : []), [open, addresses, typed]);
  const surveyFor = (c: Chain) => {
    const g = survey?.groups.find((s) => s.agency === c.agency && s.complaint_type === c.complaint_type.toUpperCase());
    return g && g.answers >= MIN_ANSWERS ? g : null;
  };

  // The address on screen is in the page's own link, so it can be shared and Back works.
  function link(address: string | null) {
    const now = new URLSearchParams(window.location.search).get('q');
    if (now === address || (!now && !address)) return;
    const url = window.location.pathname + (address ? `?q=${encodeURIComponent(address)}` : '');
    // A link typed short ("10 East 28 Street") becomes the full one. Any other address is a new step.
    if (now && address && pick(addresses, now) === address) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  }
  const step = useRef(() => {});
  step.current = () => {
    const q = new URLSearchParams(window.location.search).get('q');
    const hit = q && pick(addresses, q);
    if (hit) show(hit, false); else if (!q) wholeCity(false);
  };
  useEffect(() => {
    const back = () => step.current();
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  function show(address: string, write = true) {
    const place = places.get(address);
    if (!place) return;
    if (write) link(address);
    setTyped(address);
    if (box.current) box.current.value = address;
    setOpen(false);
    setNote('');
    setPending(null);
    setOpenAt(address);
    setRound((n) => n + 1);
    setLeft(null);
    setShoos(0);
    // Let the pigeons land on the ledge first, then bring the chains up.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.clearTimeout(scroll.current);
    scroll.current = window.setTimeout(
      () => results.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }), calm ? 50 : 2600);
  }

  // One ZIP's chains, fetched when an address in it is opened. The browser keeps the file for the next one.
  function fetchChains(place: Place) {
    asked.current = place.label;
    if (!place.chains) { setChains([]); return; }
    setChains('loading');
    load<{ chains: Chain[] }>(`data/zip/${place.zip}.json`)
      .then((f) => f.chains.filter((c) => c.address && normalize(c.address) === normalize(place.label)))
      .catch(() => 'failed' as const)
      .then((got) => { if (asked.current === place.label) setChains(got); });
  }

  function shoo(x?: number) {
    if (ledge.current?.shoo(x)) setShoos((n) => n + 1);
  }

  // A note under the box can sit below a phone's screen, so bring it up.
  useEffect(() => { if (note) said.current?.scrollIntoView({ block: 'nearest' }); }, [note]);

  function wholeCity(write = true) {
    if (write) link(null);
    window.clearTimeout(scroll.current);
    setOpenAt(null); setNote(''); setTyped(''); setOpen(false);
    if (box.current) box.current.value = '';
    setRound((n) => n + 1); setLeft(null); setShoos(0);
  }

  function go(text: string) {
    setOpen(false);
    if (!text.trim()) {
      // Nothing typed: say what the box needs. The pigeons on the ledge stay as they are.
      if (shown) wholeCity();
      setNote('Type a New York City street address to check one building. The pigeons on the ledge are the whole city.');
      box.current?.focus();
      return;
    }
    if (loadState === 'loading') { setNote('Loading the records.'); setPending(text); return; }
    // The records failed before. A press is a new try, and the search runs if it works.
    if (loadState === 'failed' || !heat) { setOpenAt(null); setNote('Loading the records.'); setPending(text); fetchHeat(); return; }
    const hit = pick(addresses, text);
    if (hit) { show(hit); return; }
    if (data === undefined) { setNote('Loading the records.'); setPending(text); return; }
    const fits = suggest(addresses, text);
    setOpenAt(null);
    if (fits.length) {
      setOpen(true);
      // The street address is here, but under another borough or ZIP than the one typed. Say so and let the person choose.
      const elsewhere = !fits.some((a) => agrees(a, text));
      setNote(elsewhere
        ? `The city files this address under another borough or ZIP. ${fits.length === 1 ? 'Is it this one? Pick it from the list.' : 'Is it one of these? Pick it from the list.'}`
        : fits.length === 1 ? 'Is it this one? Pick it from the list.' : 'More than one address fits. Pick one from the list.');
      return;
    }
    // Not finding what was typed is not proof that nothing was filed there, so the note never says so.
    setNote(`We could not find "${text.trim()}". Check the house number and street, and leave the apartment out.`
      // Without the Bronx list the page cannot tell whether this address is on it, so it says that and not "not here".
      + (data ? '' : ' The list of Bronx addresses did not load, so it may be on that one. Reload the page and try again.'));
  }

  // At one address: a pigeon for each complaint the same apartment filed again, banded when an inspector proved it.
  // An address with no heat complaint on file gets a pigeon for each repeat of another problem, none of them banded.
  const sum = (k: 3 | 4 | 5 | 6) => (shown && heat ? shown.rows.reduce((n, i) => n + heat.buildings[i][k], 0) : 0);
  const [closures, again, proven, violations] = [sum(3), sum(4), sum(5), sum(6)];
  const flock = useMemo(
    () => (!room || !heat ? [] : shown ? Array.from({ length: shown.rows.length ? Math.max(again, proven) : shown.again }, (_, i) => i < proven).slice(0, room) : cityFlock(heat.totals)),
    [room, shown?.label, shown?.again, heat], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const banded = flock.filter(Boolean).length;
  const flockKey = `${shown ? shown.label : 'city'}:${flock.length}:${round}`;
  const when = data ? windowWords(data.window) : '';
  const rate = heat ? rateFor(heat.totals.again) : 0;
  const canShoo = flock.length > 0 && (left == null || left > 0);

  return (
    <main>
      <section
        className="scene"
        onClick={(e) => { if (!(e.target as HTMLElement).closest('input, button, a, li, form, summary, .note')) shoo(e.clientX); }}
      >
        <Ledge ref={ledge} flags={flock} flockKey={flockKey} bandLate={!!shown} onSettle={setLeft}>
          <div className="words">
            <p className="name">Came Back</p>
            <h1>New York closed the heat complaint. Then its own inspector wrote a violation.</h1>
            <p className="line">Type an address and see both.</p>
          </div>
        </Ledge>
        <div className="wall">
          <div className="cornice" aria-hidden="true" />
          <div className="inner">
            <div className="tallybox">
              <div className="frieze" role="status" data-testid="tally">
                {loadState === 'loading' && <p>Reading the records.</p>}
                {loadState === 'failed' && <p>The ledge is empty. The records did not load.</p>}
                {heat && !shown && (
                  <>
                    <p>
                      <b className="count">{num(heat.totals.proven)} times</b>{' '}
                      in a year, an apartment told &ldquo;fixed&rdquo; or &ldquo;no violation&rdquo; complained again<span className="long"> within {heat.days} days</span> and got a violation.
                    </p>
                    <p className="key">
                      {left == null
                        ? <>
                          <span className="long">{flock.length} on the ledge: the {num(heat.totals.again)} times the same apartment complained again. <span className="band" /> the {num(heat.totals.proven)} an inspector confirmed.</span>
                          <span className="short">{flock.length} pigeons: {num(heat.totals.again)} repeats. <span className="band" /> {num(heat.totals.proven)} confirmed.</span>
                          {canShoo && <span className="tap"> Tap to shoo.</span>}
                        </>
                        : <><span className="band" /> {banded} of {flock.length} came back: the {num(heat.totals.proven)} an inspector confirmed, of {num(heat.totals.again)} repeats.</>}
                    </p>
                  </>
                )}
                {shown && heat && !closures && (
                  <>
                    <p><b className="count">No heat case</b> on file for an apartment here. <a href="#chains">See the repeats</a></p>
                    <p className="key">Each pigeon is a report that was closed and filed again.</p>
                  </>
                )}
                {shown && heat && closures > 0 && (
                  <>
                    <p>
                      <b className="count">{num(proven)} of {num(closures)}</b>{' '}
                      closed heat complaints here came days before a violation. <a href="#chains">See why</a>
                    </p>
                    <p className="key">{flock.length ? <>Each pigeon is one that came back. <span className="band" /> violation written.</> : 'None came back within 7 days.'}{!proven && violations > 0 && ` The city wrote ${num(violations)} heat or hot water ${violations === 1 ? 'violation' : 'violations'} here.`}</p>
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
            <form className="ask" method="get" onSubmit={(e) => { e.preventDefault(); go(box.current?.value ?? typed); }}>
              <div className="field">
                <input
                  type="text"
                  name="q"
                  ref={box}
                  aria-label="Street address in New York City"
                  placeholder="Street address"
                  autoComplete="off"
                  onKeyDown={(e) => {
                    const first = e.currentTarget.parentElement?.querySelector<HTMLElement>('[role=option]');
                    if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
                    if (e.key === 'Escape') setOpen(false);
                  }}
                  onChange={(e) => { setTyped(e.target.value); setOpen(true); setNote(''); }}
                />
                {options.length > 0 && (
                  <ul className="list" role="listbox" aria-label="Addresses that fit">
                    {options.map((a) => (
                      <li key={a} role="option" aria-selected="false" tabIndex={0}
                        onClick={() => show(a)} onKeyDown={(e) => {
                          if (e.key === 'Enter') show(a);
                          if (e.key === 'Escape') { setOpen(false); box.current?.focus(); }
                          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                          e.preventDefault();
                          const to = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling || box.current;
                          (to as HTMLElement | null)?.focus();
                        }}>
                        {a}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button type="submit" data-testid="go">Check my building</button>
            </form>
            {heat && (
              <p className="more">
                {shown ? <button type="button" className="plain" onClick={() => wholeCity()}>Back to the whole city</button>
                  : left != null ? <button type="button" className="plain" onClick={() => wholeCity()}>Put them all back</button>
                  : null}
                {!shown && <a href={`/?q=${encodeURIComponent(EXAMPLE)}`} data-testid="example" onClick={(e) => { e.preventDefault(); go(EXAMPLE); }}><span className="long">No address?&nbsp;</span>Try {EXAMPLE}</a>}
                <a href="#worst">
                  <span className="long">Buildings with the most</span><span className="short">Top buildings</span>
                </a>
              </p>
            )}
            </div>
            {note && (
              <p className="note" data-testid="note" role="status" ref={said}>
                {note}
                {note.startsWith('We could not find') && (
                  <span className="tries">Or try one of these:{' '}
                    {[EXAMPLE, '155 Linden Boulevard', '2364 Tiebout Avenue'].map((a) => <button key={a} type="button" className="plain" onClick={() => go(a)}>{a}</button>)}
                  </span>
                )}
              </p>
            )}
            {loadState === 'failed' && !note && (
              <p className="note" data-testid="note" role="status">The records could not be loaded. Check your connection and try again.</p>
            )}
          </div>
        </div>
      </section>
      {shown && (
        <section className="results" id="chains" ref={results}>
          <h2>{shown.label}</h2>
          {heat && shown.rows.length > 0 && <Building heat={heat} rows={shown.rows} district={where?.district[shown.rows[0]] ?? null} />}
          <div className="repeats" data-testid="repeats">
            {data === undefined ? <><h3>Repeats of any problem</h3><p role="status">Reading the list now.</p></>
              : !data ? <><h3>Repeats of any problem</h3><p>The list could not be loaded, so none are shown here. Reload the page to try again.</p></>
              : !data.zips.includes(shown.zip) ? (
                <>
                  <h3>Repeats of other problems are not loaded here</h3>
                  <p>
                    This page lists them, with the city&rsquo;s survey beside each, for the Bronx only ({when}). For ZIP {shown.zip} it has heat and hot
                    water complaints and nothing else, so this is not a sign that nothing else came back.
                  </p>
                </>
              ) : !shown.chains ? (
                <><h3>No other repeats, {when}</h3><p>No 311 report of any problem at this address was closed as fixed or not seen in {when} and filed again within 30 days.</p></>
              ) : (
                <>
                  <h3>All repeats, {when}: not proof</h3>
                  <p>
                    <span data-testid="again">{shown.again === 1 ? 'Once' : `${num(shown.again)} times`}</span>, a report of any problem was closed here and filed again within 30 days.{' '}
                    {shown.chains === 1 ? 'They are in one chain below.' : `They are in the ${num(shown.chains)} chains below, each one the same problem reported over and over.`} The 311 records do not say which apartment, so a busy building gets a long list even when nothing was closed wrongly.
                  </p>
                  {chains === 'loading' && <p role="status">Reading them now.</p>}
                  {chains === 'failed' && (
                    <p role="status">They could not be loaded. <button type="button" className="plain" onClick={() => fetchChains(shown)}>Try again</button></p>
                  )}
                </>
              )}
          </div>
          {Array.isArray(chains) && chains.map((c) => {
            const s = surveyFor(c);
            return (
              <article className="chain" data-testid="chain" key={c.steps[0].unique_key}>
                <header>
                  <h3>{c.complaint_type}</h3>
                  <p>
                    {c.agency}. {num(c.steps.length)} reports, {day(c.steps[0].created_date).split(',').slice(0, 2).join(',')} to{' '}
                    {day(c.steps[c.steps.length - 1].created_date).split(',').slice(0, 2).join(',')}.{' '}
                    {c.matched_by === 'bbl' ? `Same building lot (BBL ${c.bbl}).` : 'Matched by address, the record has no lot number.'}
                    {!c.headline && ` ${whyLeftOut(c)}`}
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
                        {gap != null && <p className="again">Reported again {span(gap)} after that close</p>}
                        <p className="when">
                          <Pigeon band={false} />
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
                              {st.group && mins >= 0 && GROUPS[st.group] && <>. The agency {GROUPS[st.group]}.</>}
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
                            City record {st.unique_key} (raw data)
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

      {heat && (
        <CityMap heat={heat} where={where} here={shown?.rows ?? []}
          open={(i) => { const b = heat.buildings[i]; for (const [label, p] of places) if (p.rows.includes(i) && label.startsWith(b[0])) show(label); window.scrollTo({ top: 0 }); }} />
      )}
      {heat && (
        <footer>
          <details id="how">
            <summary>What a case counts, and what it does not show</summary>
            <p>
              Tenants file about 203,920 heat complaints a year (<a href="https://comptroller.nyc.gov/reports/turn-up-the-heat-2025-update/" target="_blank" rel="noopener noreferrer">NYC
              Comptroller</a>, 2022 to 2024 heat seasons).
            </p>
            <p>
              A closure counts only when all of this is on file: an apartment&rsquo;s heat or hot water complaint was closed as fixed or &ldquo;no
              violation&rdquo;. The same apartment complained again within {heat.days} days. The city closed that one with &ldquo;Violations were
              issued&rdquo;, and the no heat or no hot water violation for that apartment is in its violation file.
            </p>
            <p>
              The {num(heat.totals.proven)} closings lead to {num(heat.totals.violations)} violations in {num(heat.totals.apartments)} apartments, because one
              violation can follow several closings.
            </p>
            {heat.test && heat.timing && (
              <p data-testid="fair-test">
                <b>A cold building can explain a case.</b> We tested it. Our first test compared each apartment with neighbors who had complained in the 30 days
                before. In November 2026 it was written up {heat.test.same_apartment_pct}% of the time and they were {heat.test.neighbour_pct}%, {heat.test.ratio} times as
                often, over the mark of 1.5 we had set. But their complaints were older, so it was not a fair test. Against neighbors who complained within the
                same {heat.timing.hours} hours it is {heat.timing.test_month.told_fixed.same_apartment_pct}% and {heat.timing.test_month.told_fixed.neighbour_pct}%:{' '}
                {heat.timing.test_month.told_fixed.ratio} times (95% range {heat.timing.test_month.told_fixed.ratio_95[0]} to {heat.timing.test_month.told_fixed.ratio_95[1]}),
                and {heat.timing.all.told_fixed.ratio} over the year. So we cannot say that being told &ldquo;fixed&rdquo; makes a violation more likely. A case shows what the
                tenant was told, and what the inspector wrote days later.
              </p>
            )}
            {heat.repeats && (
              <p>
                A plain repeat says even less. Across all problems, reports closed as fixed or &ldquo;not seen&rdquo; came back {heat.repeats.claimed_pct}% of the time,
                and reports closed with no such claim came back {heat.repeats.claimed_nothing_pct}%. That is why they are only background here.
              </p>
            )}
            <p>
              A claimed fix is not worse than no claim. Within {heat.days} days the same thing followed {(100 * heat.totals.proven / heat.totals.closures).toFixed(2)}%
              of closures that said fixed or &ldquo;no violation&rdquo;, and {heat.no_claim.pct}% of closures that said neither, such as &ldquo;no access&rdquo;.
              The difference is what the tenant was told.
            </p>
            <p>
              Heat can also fail twice, so a case does not prove the first closing was false. In {num(heat.totals.other_half)} of the {num(heat.totals.proven)} the first complaint was
              about heat and the violation about hot water, or the other way around. One began as a &ldquo;heat on in summer&rdquo; complaint. Only heat and hot water are covered.
            </p>
          </details>
          {data && (
          <details id="agencies">
            <summary>Plain repeats in the Bronx by agency, {when}</summary>
            <p>These shares mostly show how busy an address is. They do not show that a closure was wrong.</p>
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
          )}
          <details>
            <summary>What is loaded</summary>
            <p>
              Heat and hot water: all five boroughs, {num(heat.totals.closures)} complaints from single apartments at {num(heat.totals.buildings)} buildings,
              closed {monthsOf(heat.window)}. Left out, with the same closing words: {num(heat.totals.left_out.duplicates)} the city marks
              as more than one complaint about the same problem, and {num(heat.totals.left_out.no_apartment)} with no apartment on file. {num(heat.totals.proven_filed_for_whole_building)} of
              the {num(heat.totals.proven)} cases began as an &ldquo;entire building&rdquo; complaint filed from a named apartment, and the violation was written for that apartment.
            </p>
            {data && <p>
              Plain repeats, any problem: the {data.zips.length} ZIP codes of the Bronx, reports filed in {when}. No other borough. {num(data.coverage.rows)} closed
              reports: {num(data.coverage.with_bbl)} matched by building lot number, {num(data.coverage.by_address)} by address,{' '}
              {num(data.coverage.unmatched)} with neither.
            </p>}
          </details>
          <details>
            <summary>What a repeat is</summary>
            <p>
              A repeat is a report the agency closed saying it was fixed or that no problem was seen, then a new report at the same address
              for the same problem and detail within 30 days. The 311 records carry no apartment number, so two reports at one building can come from
              different apartments.
            </p>
          </details>
          <p>Sources, all NYC Open Data:</p>
          <ul className="sources">
            <li><a href="https://data.cityofnewyork.us/d/ygpa-z7cr" target="_blank" rel="noopener noreferrer">Housing Maintenance Code Complaints and Problems</a></li>
            <li><a href="https://data.cityofnewyork.us/d/wvxf-dwi5" target="_blank" rel="noopener noreferrer">Housing Maintenance Code Violations</a></li>
            <li><a href="https://data.cityofnewyork.us/d/erm2-nwe9" target="_blank" rel="noopener noreferrer">311 Service Requests</a></li>
            <li><a href="https://data.cityofnewyork.us/d/5ijn-vbdv" target="_blank" rel="noopener noreferrer">311 Customer Satisfaction Survey</a></li>
          </ul>
        </footer>
      )}
    </main>
  );
}
