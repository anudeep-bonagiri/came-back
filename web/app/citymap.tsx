// The whole city from above. Every dot is a building from heat.json, drawn at the place the city's own file gives it
// (places.json, made by pipeline/proven.py). There are no map tiles: 22,513 buildings are enough to draw New York.
// Pick a council district and the map goes there, with that district's own list beside it.

import { useEffect, useMemo, useRef, useState } from 'react';
import { districtInWords, monthsOf } from '../lib/format';
import type { Heat, Row } from './proven';

export type Where = { corner: [number, number]; step: number; district: (number | null)[]; lat: (number | null)[]; lon: (number | null)[] };

const num = (n: number) => n.toLocaleString('en-US');
const NAMED = 3;      // a building with fewer closed complaints than this is drawn, and not named, so no small house is singled out
const CITY_LIST = 10; // the same idea for the city's own top ten, where bigger buildings are compared
const RED = '#B02A06', SKY = '#9BBDD4', PALE = '#D3E3EE', PALE_RED = '#E0B5A8', INK = '#14222E', PAPER = '#F2F8FC';
const BOROUGHS: [string, number, number][] = [['Manhattan', 40.803, -74.035], ['Bronx', 40.898, -73.800], ['Queens', 40.785, -73.760], ['Brooklyn', 40.562, -74.045], ['Staten Island', 40.655, -74.200]];
const NARROW = Math.cos((40.7 * Math.PI) / 180); // a degree of longitude is this much shorter than one of latitude here

type View = { x: number; y: number; size: number }; // the middle, and how much of the city fits across, in steps

export function CityMap({ heat, where, here, open }: { heat: Heat; where: Where | null; here: number[]; open: (row: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const home = here.length && where ? where.district[here[0]] : null;
  const [district, setDistrict] = useState<number | null>(null);
  const [over, setOver] = useState<{ i: number; x: number; y: number } | null>(null);
  const [copied, setCopied] = useState('');
  // An address on screen brings the map to its own district. Going back to the city brings the city back.
  useEffect(() => { setDistrict(home); }, [home]);
  useEffect(() => { setCopied(''); setOver(null); }, [district]);

  const at = useMemo(() => {
    if (!where) return null;
    const x = where.lon.map((v) => (v == null ? NaN : v * NARROW)), y = where.lat.map((v) => (v == null ? NaN : -v));
    return { x, y };
  }, [where]);
  const red = useMemo(() => heat.buildings.flatMap((r, i) => (r[5] > 0 ? [i] : [])), [heat]);

  const sums = useMemo(() => {
    const inside = (i: number) => district == null || where?.district[i] === district;
    const rows = heat.buildings.flatMap((r, i) => (inside(i) ? [{ r, i }] : []));
    return {
      closings: rows.reduce((n, x) => n + x.r[3], 0),
      cases: rows.reduce((n, x) => n + x.r[5], 0),
      buildings: rows.filter((x) => x.r[5] > 0).length,
      violations: new Set(heat.cases.filter((c) => inside(c.at)).map((c) => c.violation)).size,
      top: rows.filter((x) => (district == null ? x.r[5] > 1 && x.r[3] >= CITY_LIST : x.r[5] > 0 && x.r[3] >= NAMED))
        .sort((a, b) => b.r[5] - a.r[5] || a.r[3] - b.r[3]).slice(0, 10),
    };
  }, [heat, where, district]);

  // Where the map has to look: the whole city, or one district with some air around it.
  const goal = useMemo<View | null>(() => {
    if (!at || !where) return null;
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i < at.x.length; i++) if (at.x[i] === at.x[i] && (district == null || where.district[i] === district)) { xs.push(at.x[i]); ys.push(at.y[i]); }
    if (!xs.length) return null;
    const low = (v: number[]) => v.reduce((a, b) => Math.min(a, b)), high = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
    const [x0, x1, y0, y1] = [low(xs), high(xs), low(ys), high(ys)];
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) * (district == null ? 1.06 : 1.35) };
  }, [at, where, district]);

  const place = (v: View, w: number, i: number) => [((at!.x[i] - v.x) / v.size + 0.5) * w, ((at!.y[i] - v.y) / v.size + 0.5) * w];

  useEffect(() => {
    const el = canvas.current;
    if (!el || !at || !where || !goal) return;
    const draw = (v: View) => {
      const w = el.clientWidth, k = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(w * k)) { el.width = Math.round(w * k); el.height = Math.round(w * k); }
      const g = el.getContext('2d')!;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, w, w);
      const near = Math.min(3, 400 / v.size * 3); // dots grow a little as the map comes closer
      const dot = Math.max(1.3, 1.1 + near);
      for (let i = 0; i < at.x.length; i++) {
        const [x, y] = place(v, w, i);
        if (!(x > -4 && x < w + 4 && y > -4 && y < w + 4)) continue;
        g.fillStyle = district == null || where.district[i] === district ? SKY : PALE;
        g.fillRect(x - dot / 2, y - dot / 2, dot, dot);
      }
      const r = Math.max(2.4, 1.8 + near);
      for (const own of [false, true]) for (const i of red) {
        if ((district == null || where.district[i] === district) !== own) continue;
        const [x, y] = place(v, w, i);
        g.beginPath(); g.arc(x, y, r + 1, 0, 7); g.fillStyle = PAPER; g.fill();
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = own ? RED : PALE_RED; g.fill();
      }
      for (const i of here) {
        const [x, y] = place(v, w, i);
        g.lineWidth = 3; g.strokeStyle = INK; g.beginPath(); g.arc(x, y, r + 6, 0, 7); g.stroke();
      }
      g.font = `700 ${w < 420 ? 13 : 16}px 'Familjen Grotesk', system-ui, sans-serif`;
      g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = PAPER; g.fillStyle = INK;
      if (district == null) for (const [name, lat, lon] of BOROUGHS) {
        const x = (((lon - where.corner[1]) / where.step * NARROW - v.x) / v.size + 0.5) * w, y = ((-(lat - where.corner[0]) / where.step - v.y) / v.size + 0.5) * w;
        g.strokeText(name, x, y); g.fillText(name, x, y);
      }
    };
    const from = view.current, calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = !from || calm ? 1 : Math.min(1, (now - start) / 450), e = 1 - Math.pow(1 - t, 3);
      const v = t === 1 || !from ? goal : { x: from.x + (goal.x - from.x) * e, y: from.y + (goal.y - from.y) * e, size: from.size + (goal.size - from.size) * e };
      view.current = v;
      draw(v);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    const again = () => view.current && draw(view.current);
    window.addEventListener('resize', again);
    // The typeface can arrive after the first drawing.
    document.fonts?.ready.then(again);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', again); };
  }, [at, where, goal, here.join(), red]); // eslint-disable-line react-hooks/exhaustive-deps

  // The red dot nearest the pointer, if one is close. A finger gets more room than a mouse.
  function nearest(e: React.PointerEvent | React.MouseEvent, room: number) {
    const el = canvas.current;
    if (!el || !view.current || !at) return null;
    const box = el.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
    let best: { i: number; x: number; y: number } | null = null, d = room * room;
    for (const i of red) {
      if (district != null && where!.district[i] !== district) continue;
      const [x, y] = place(view.current, box.width, i), q = (x - px) ** 2 + (y - py) ** 2;
      if (q < d) { d = q; best = { i, x, y }; }
    }
    return best;
  }
  const b: Row | null = over ? heat.buildings[over.i] : null;
  const words = () => districtInWords(district!, sums, monthsOf(heat.window), sums.top.map(({ r }) => ({ address: `${r[0]}, ${r[1]} ${r[2]}`, closings: r[3], cases: r[5] })),
    `${window.location.origin}${window.location.pathname}`);
  const copy = () => { const t = words(); navigator.clipboard.writeText(t).then(() => setCopied(`Copied: ${t}`), () => setCopied(t)); };

  return (
    <section className="results city" id="worst" data-testid="city">
      <h2>{district == null ? 'Where in the city' : `Council District ${district}`}</h2>
      <p className="lead">
        Every dot is a building with a closed heat complaint. <span className="spot" /> {num(sums.buildings)} of them had one closed days before a violation.
      </p>
      <div className="citygrid">
        {where && (
          <div className="mapbox">
            <canvas ref={canvas} data-testid="map" role="img" aria-label={`Map of ${district == null ? 'New York City' : `Council District ${district}`}: ${num(sums.buildings)} buildings where a closed heat complaint came days before a violation. The list has the same buildings.`}
              onPointerMove={(e) => { if (e.pointerType === 'mouse') setOver(nearest(e, 14)); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOver(null); }}
              onClick={(e) => { const hit = nearest(e, 22); if (hit && over?.i === hit.i && heat.buildings[hit.i][3] >= NAMED) open(hit.i); else setOver(hit); }} style={{ cursor: over ? 'pointer' : 'default' }} />
            {over && b && (
              <p className="tip" role="status" style={{ left: `clamp(110px, ${over.x}px, calc(100% - 110px))`, top: over.y, transform: `translate(-50%, ${over.y < 110 ? '16px' : 'calc(-100% - 14px)'})` }}>
                {b[3] >= NAMED ? <><b>{b[0]}</b><br />{num(b[5])} of {num(b[3])} closings came days before a violation. <button type="button" className="plain" onClick={() => open(over.i)}>Open it</button></>
                  : <>A building with only {b[3] === 1 ? 'one closed complaint' : 'two closed complaints'}, so it is not named here.</>}
              </p>
            )}
          </div>
        )}
        <div className="side">
          {where && (
            <p className="pickd">
              <label htmlFor="district">Council district</label>
              <select id="district" data-testid="district" value={district ?? ''} onChange={(e) => setDistrict(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Whole city</option>
                {Array.from({ length: 51 }, (_, i) => <option key={i} value={i + 1}>District {i + 1}</option>)}
              </select>
            </p>
          )}
          <p data-testid="sums"><b>{num(sums.cases)}</b> of {num(sums.closings)} closings came days before a violation. They lead to {num(sums.violations)} {sums.violations === 1 ? 'violation' : 'violations'}.</p>
          {sums.top.length > 0 ? (
            <table>
              <thead><tr><th scope="col">{district == null ? 'Buildings with the most' : 'Buildings to call about first'}</th><th scope="col">Closed</th><th scope="col">Then a violation</th></tr></thead>
              <tbody>
                {sums.top.map(({ r, i }) => (
                  <tr key={i}><th scope="row"><button type="button" className="plain" onClick={() => open(i)}>{r[0]}{district == null && `, ${r[1]}`}</button></th><td>{num(r[3])}</td><td>{num(r[5])}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <p>No building here has one.</p>}
          {district != null && (
            <p className="acts">
              {sums.top.length > 0 && <button type="button" className="plain" data-testid="copylist" onClick={copy}>Copy this list</button>}
              <a href={`https://council.nyc.gov/district-${district}/`} target="_blank" rel="noopener noreferrer">District {district}&rsquo;s council member</a>
            </p>
          )}
          {copied && <p className="small" role="status" data-testid="copiedlist">{copied}</p>}
          <p className="small">
            Closed {monthsOf(heat.window)}, in buildings with {district == null ? CITY_LIST : NAMED} or more closed heat complaints. One violation can follow several closings. This is a record, not a forecast.
          </p>
        </div>
      </div>
    </section>
  );
}
