// One building's heat complaints: the closures the city's own inspector then contradicted, or a plain line
// that says nothing here does. Everything comes from /data/heat.json, made by pipeline/proven.py.

import { useState } from 'react';
import { caseInWords, minutesBetween, day, degrees, monthsOf, span } from '../lib/format';

export type Row = [address: string, borough: string, zip: string, closures: number, again: number, proven: number, violations: number];
export type Case = {
  at: number; first: string | null; made: string; closed: string; said: number; second: string | null; made2: string;
  violation: string; seen: string; class: string; wrote: string; about: [number | null, number | null]; neighbours: number; neighbours_hit: number; whole?: 1;
};
// The neighbor test again, with neighbors who complained at the same time as the closed complaint.
type Rate = { compared: number; same_apartment_pct: number; neighbour_pct: number; ratio: number; ratio_95: [number, number] };
type Timed = { told_fixed: Rate; claimed_nothing_30_days: Rate };
export type Heat = {
  window: { from: string; to: string };
  days: number;
  totals: { closures: number; again: number; proven: number; proven_filed_for_whole_building: number; buildings: number; buildings_proven: number;
    violations: number; apartments: number; same_problem: number; other_half: number; no_case_but_violations: number; left_out: { duplicates: number; no_apartment: number } };
  timing: { hours: number; all: Timed; test_month: Timed } | null;
  test: { closed_from: string; closed_to: string; closures: number; compared: number; same_apartment_pct: number; neighbour_pct: number;
    ratio: number; ratio_95: [number, number] } | null;
  no_claim: { closures: number; proven: number; pct: number };
  repeats: { window: string; claimed_pct: number; claimed_nothing_pct: number } | null;
  buildings: Row[];
  said: string[];
  codes: string[];
  cases: Case[];
};

const num = (n: number) => n.toLocaleString('en-US');
const many = (n: number, one: string, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`;
const record = (key: string) => `https://data.cityofnewyork.us/resource/erm2-nwe9.json?unique_key=${key}`;
const label = (r: Row) => `${r[0]}, ${r[1]} ${r[2]}`;
const onDay = (d: string) => day(`${d}T00:00`).split(',').slice(0, 2).join(',');
const CLASS: Record<string, string> = { A: 'non-hazardous', B: 'hazardous', C: 'immediately hazardous' };

function Neighbours({ c, days }: { c: Case; days: number }) {
  if (!c.neighbours) return <>No other apartment here had reported no heat or hot water in the 30 days before, so there is no neighbor to compare with.</>;
  if (!c.neighbours_hit) {
    return <><b>The violation was written for one apartment.</b> {many(c.neighbours, 'other apartment')} here had also complained in the 30 days
      before. {c.neighbours === 1 ? 'It was not' : 'None of them was'} written up in the same {days} days.</>;
  }
  return <><b>More than one apartment.</b> {num(c.neighbours_hit)} of {many(c.neighbours, 'other apartment')} here that had also complained
    {c.neighbours_hit === 1 ? ' was' : ' were'} written up in the same {days} days.</>;
}

// Hands the case over in words. The text is shown as well, so it still works where a browser blocks copying.
function CopyCase({ text: words, where }: { text: string; where: string }) {
  const [said, setSaid] = useState('');
  // The link opens this building again. It is built on the click, from the address the page is really at.
  const [text, setText] = useState('');
  const copy = () => {
    const text = `${words} ${window.location.origin}${window.location.pathname}?q=${encodeURIComponent(where)}`;
    setText(text);
    return navigator.clipboard.writeText(text).then(() => setSaid('Copied:'), () => setSaid('Select and copy this:'));
  };
  return (
    <div className="copy">
      <button type="button" className="do" data-testid="copy" onClick={copy}>Copy this case to send</button>
      {said && <p className="small" role="status" data-testid="copied"><b>{said}</b> {text}</p>}
    </div>
  );
}

// What the city's own pages tell a tenant to do. Read on December 31, 2026.
function NextStep({ proven, district }: { proven: number; district: number | null }) {
  const out = { target: '_blank', rel: 'noopener noreferrer' };
  return (
    <div className="repeats next" id="next" data-testid="next">
      <h3>What a tenant here can do next</h3>
      <ol>
        <li><b>Still no heat or hot water? Report it again.</b> Call 311 or use{' '}
          <a href="https://portal.311.nyc.gov/article/?kanumber=KA-01036" {...out}>the city&rsquo;s heat complaint page</a>. The city&rsquo;s own
          closing notes ask for a new report if the problem is still there.</li>
        {(proven > 0 || district != null) && (
          <li data-testid="council">
            {district != null ? <><b>Tell your council member.</b> This building is in <a href={`https://council.nyc.gov/district-${district}/`} {...out}>City Council District {district}</a>.</> : <b>Bring the record numbers.</b>}
            {proven > 0 && <> &ldquo;Copy this case to send&rdquo; above puts the reports and the violation in a few sentences with their record numbers.</>}
          </li>
        )}
        <li><b>No repair from the owner?</b> A tenant can start an HP case in Housing Court, which asks a judge to order the repairs. It does not
          take a lawyer. Housing Court Answers explains how: <a href="tel:+12129624795">212-962-4795</a>. See <a
            href="https://www.nyc.gov/site/hpd/services-and-information/housing-court.page" {...out}>HPD on Housing Court</a>.</li>
      </ol>
      <p className="small">
        The law: hot water of at least 120&deg;F all year. From October 1 to May 31, at least 62&deg;F inside at night, and 68&deg;F by day when it is below
        55&deg;F outside (<a href="https://www.nyc.gov/site/hpd/services-and-information/heat-and-hot-water-information.page" {...out}>HPD</a>). This is
        general information, not legal advice.
      </p>
    </div>
  );
}

const Meaning = () => <p className="small">A violation is the housing department&rsquo;s official finding that the building breaks the housing code. The owner has to fix it.</p>;

function OneCase({ heat, c }: { heat: Heat; c: Case }) {
  // What was reported, in the city's own words: "no heat", "no hot water", or both.
  const what = (n: 0 | 1) => { const i = c.about[n]; return i == null ? 'no heat or hot water' : heat.codes[i].toLowerCase(); };
  return (
    <article className="chain case" data-testid="case">
      <header><h3>Closed {day(c.closed).split(',').slice(0, 2).join(',')}</h3></header>
      <aside><div className="survey"><p><Neighbours c={c} days={heat.days} /></p></div>
        <CopyCase where={label(heat.buildings[c.at])} text={caseInWords(label(heat.buildings[c.at]), heat.said[c.said], { ...c, first_about: what(0), second_about: what(1) })} /></aside>
      <ol>
        <li>
          <p><b>Reported {day(c.made)}</b>: {what(0)}</p>
          {c.whole && <p className="small" data-testid="whole">Filed as a whole-building problem, from this apartment.</p>}
          <p className="closed"><b>Closed in {span(minutesBetween(c.made, c.closed))}</b></p>
          <blockquote><span className="who">The agency&rsquo;s own words</span>{degrees(heat.said[c.said])}</blockquote>
          {c.first && <p className="small"><a href={record(c.first)} target="_blank" rel="noopener noreferrer">City record {c.first} (raw data)</a></p>}
        </li>
        <li>
          <p className="again">The same apartment reported {c.about[0] === c.about[1] ? 'it again' : 'again'} {span(minutesBetween(c.closed, c.made2))} after that close{c.about[0] !== c.about[1] && `, this time ${what(1)}`}</p>
          <p><b>Reported {day(c.made2)}</b>: {what(1)}</p>
          {c.second && <p className="small"><a href={record(c.second)} target="_blank" rel="noopener noreferrer">City record {c.second} (raw data)</a></p>}
        </li>
        <li className="found">
          <p><span className="band" /> <b>Inspector&rsquo;s visit, {onDay(c.seen)}: violation written</b></p>
          <blockquote><span className="who">The violation&rsquo;s own words</span>{c.wrote}</blockquote>
          <p className="small">
            {CLASS[c.class] && <>Class {c.class}, {CLASS[c.class]}. </>}
            <a href={`https://data.cityofnewyork.us/resource/wvxf-dwi5.json?violationid=${c.violation}`} target="_blank" rel="noopener noreferrer">
              City violation {c.violation} (raw data)
            </a>
          </p>
        </li>
      </ol>
    </article>
  );
}

export function Building({ heat, rows, district }: { heat: Heat; rows: number[]; district: number | null }) {
  const mine = rows.map((i) => heat.buildings[i]);
  const total = (k: 3 | 4 | 5 | 6) => mine.reduce((n, r) => n + r[k], 0);
  const [closures, again, proven, violations] = [total(3), total(4), total(5), total(6)];
  const cases = heat.cases.filter((c) => rows.includes(c.at));
  const city = heat.totals;
  const different = new Set(cases.map((c) => c.violation)).size;
  if (!proven) {
    return (
      <>
      <div className="verdict" data-testid="verdict" data-proven="0">
        <h3>No closed heat complaint here matches a later violation.{violations > 0 && ' But inspectors did find problems.'}</h3>
        <p data-testid="violations">
          {violations ? <><b>The city wrote {many(violations, 'heat or hot water violation')} at this building from {monthsOf(heat.window)}.</b> This page
            only matches a violation to a complaint that was closed as fixed or &ldquo;no violation&rdquo; in the same apartment days before.</>
            : <>The city has no heat or hot water violation on file for this building from {monthsOf(heat.window)} either.</>}
        </p>
        <p>
          {many(closures, 'heat or hot water complaint')} from apartments here {closures === 1 ? 'was' : 'were'} closed as fixed or
          &ldquo;no violation&rdquo;. {again ? <>{num(again)} came back from the same apartment within {heat.days} days with no violation to match. This
          page cannot tell why: it can be one home that keeps calling, or a repair that did not last.</>
            : <>None came back from the same apartment within {heat.days} days.</>}
        </p>
        <Meaning />
      </div>
      <NextStep proven={0} district={district} />
      </>
    );
  }
  return (
    <>
      <div className="verdict" data-testid="verdict" data-proven={proven}>
        <h3>{proven === 1 ? 'Once' : proven === 2 ? 'Twice' : `${num(proven)} times`}, the city closed it and its own inspector then wrote a violation.</h3>
        <p>
          {num(proven)} of {many(closures, 'closed heat or hot water complaint')} from apartments here. Across the city it is 1 in{' '}
          {Math.round(city.closures / city.proven)}.{different < proven && <> They lead to {many(different, 'violation')}: one violation can follow several closings.</>}
          {violations > different && <> The city wrote {num(violations)} heat or hot water violations at this building in the same 12 months.</>}{' '}
          <a href="#next">What a tenant can do next</a>
        </p>
        <Meaning />
      </div>
      {/* The next step sits under the first case, so nobody has to pass ten of them to reach it. */}
      <OneCase heat={heat} c={cases[0]} />
      <p className="limit small">Heat can fail twice, so a case does not prove the first closing was false. It shows what the tenant was told, and what the inspector wrote days later.</p>
      <NextStep proven={proven} district={district} />
      {cases.length > 1 && <h3 className="others">{cases.length === 2 ? 'The other case here' : `The other ${num(cases.length - 1)} cases here`}</h3>}
      {cases.slice(1).map((c) => <OneCase heat={heat} c={c} key={`${c.first}-${c.closed}-${c.violation}`} />)}
    </>
  );
}
