// One building's heat complaints: the closures the city's own inspector then contradicted, or a plain line
// that says nothing here does. Everything comes from /data/heat.json, made by pipeline/proven.py.

import { minutesBetween, day, degrees, span } from '../lib/format';

export type Row = [address: string, borough: string, zip: string, closures: number, again: number, proven: number];
export type Case = {
  at: number; first: string | null; made: string; closed: string; said: number; second: string | null; made2: string;
  violation: string; seen: string; class: string; wrote: string; neighbours: number; neighbours_hit: number; whole?: 1;
};
export type Heat = {
  window: { from: string; to: string };
  days: number;
  totals: { closures: number; again: number; proven: number; proven_filed_for_whole_building: number; buildings: number; buildings_proven: number };
  test: { closed_from: string; closed_to: string; closures: number; compared: number; same_apartment_pct: number; neighbour_pct: number;
    ratio: number; ratio_95: [number, number] } | null;
  no_claim: { closures: number; proven: number; pct: number };
  repeats: { window: string; claimed_pct: number; claimed_nothing_pct: number } | null;
  buildings: Row[];
  said: string[];
  cases: Case[];
};

const num = (n: number) => n.toLocaleString('en-US');
const many = (n: number, one: string, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`;
const record = (key: string) => `https://data.cityofnewyork.us/resource/erm2-nwe9.json?unique_key=${key}`;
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

export function Building({ heat, rows }: { heat: Heat; rows: number[] }) {
  const mine = rows.map((i) => heat.buildings[i]);
  const total = (k: 3 | 4 | 5) => mine.reduce((n, r) => n + r[k], 0);
  const [closures, again, proven] = [total(3), total(4), total(5)];
  const cases = heat.cases.filter((c) => rows.includes(c.at));
  const city = heat.totals;
  if (!proven) {
    return (
      <div className="verdict" data-testid="verdict" data-proven="0">
        <h3>No closed heat complaint here was contradicted by an inspector.</h3>
        <p>
          {many(closures, 'heat or hot water complaint')} from apartments here {closures === 1 ? 'was' : 'were'} closed as fixed or
          &ldquo;no violation&rdquo;. {again ? <>{num(again)} came back from the same apartment within {heat.days} days, and the city has no
          matching violation on file. That can be a busy building, not a wrong closure.</>
            : <>None came back from the same apartment within {heat.days} days.</>}
        </p>
      </div>
    );
  }
  return (
    <>
      <div className="verdict" data-testid="verdict" data-proven={proven}>
        <h3>{proven === 1 ? 'Once' : `${num(proven)} times`}, the city closed it and its own inspector then found it.</h3>
        <p>
          {num(proven)} of {many(closures, 'closed heat or hot water complaint')} from apartments here. Across the city it is 1 in{' '}
          {Math.round(city.closures / city.proven)}. Heat can fail twice, so this does not prove the first close was false.
        </p>
      </div>
      {cases.map((c) => (
        <article className="chain case" data-testid="case" key={`${c.first}-${c.closed}-${c.violation}`}>
          <header><h3>Closed {day(c.closed).split(',').slice(0, 2).join(',')}</h3></header>
          <aside><div className="survey"><p><Neighbours c={c} days={heat.days} /></p></div></aside>
          <ol>
            <li>
              <p><b>Reported {day(c.made)}</b>: no heat or hot water</p>
              {c.whole && <p className="small" data-testid="whole">Filed as a whole-building problem, from this apartment.</p>}
              <p className="closed"><b>Closed in {span(minutesBetween(c.made, c.closed))}</b></p>
              <blockquote><span className="who">The agency&rsquo;s own words</span>{degrees(heat.said[c.said])}</blockquote>
              {c.first && <p className="small"><a href={record(c.first)} target="_blank" rel="noopener noreferrer">City record {c.first} (raw data)</a></p>}
            </li>
            <li>
              <p className="again">The same apartment reported it again {span(minutesBetween(c.closed, c.made2))} after that close</p>
              <p><b>Reported {day(c.made2)}</b></p>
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
      ))}
    </>
  );
}

// The buildings a council office would call first. Ten or more closures, so no small house is singled out.
export function Worst({ heat, open }: { heat: Heat; open: (row: number) => void }) {
  const top = heat.buildings.map((r, i) => ({ r, i })).filter((x) => x.r[5] > 1 && x.r[3] >= 10)
    .sort((a, b) => b.r[5] - a.r[5] || a.r[3] - b.r[3]).slice(0, 10);
  return (
    <table>
      <thead><tr><th scope="col">Building</th><th scope="col">Closed as fixed or no violation</th><th scope="col">Inspector then found it</th></tr></thead>
      <tbody>
        {top.map(({ r, i }) => (
          <tr key={i}>
            <th scope="row"><button type="button" className="plain" onClick={() => open(i)}>{r[0]}, {r[1]}</button></th><td>{num(r[3])}</td><td>{num(r[5])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
