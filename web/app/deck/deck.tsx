'use client';
// A 1600 x 900 stage scaled to the window, in the page's own look: sky, roof wall, one red band.
// Each slide builds itself when it opens: class "a" rises in, in the order --d gives.
// The order is the one Round 2 asks for: problem statement, proposed solution, technical architecture,
// implementation, future scope.
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { Pigeon } from '../pigeon';

const d = (n: number) => ({ '--d': n } as CSSProperties);
const printing = () => typeof window !== 'undefined' && window.location.search.includes('print');

// Counts up from 0 when its slide opens.
function N({ to, dp = 0, d: delay = 0 }: { to: number; dp?: number; d?: number }) {
  const [v, setV] = useState(to);
  useEffect(() => {
    if (printing() || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const start = performance.now() + delay * 140 + 250;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 1300));
      setV(to * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay]);
  return <span className="cnt">{v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}</span>;
}

// Ten pigeons on the ledge, as on the page: ten for the 10,383 repeats, one banded for the 1,077.
function Flock({ shoo = false }: { shoo?: boolean }) {
  return (
    <div className={`flock${shoo ? ' fly' : ''}`} aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => <span key={i} className={i === 6 ? 'stay' : 'go'} style={{ '--i': i } as CSSProperties}><Pigeon band={i === 6} /></span>)}
      <i className="ledge" />
    </div>
  );
}

function Cover() {
  return (
    <div className="pad cover">
      <p className="a kicker" style={d(0)}>BeyondTomorrow Summit, Smart Cities track</p>
      <h1 className="a" style={d(1)}>Came Back</h1>
      <p className="a sub" style={d(3)}>New York closed the heat complaint. Days later its own inspector wrote the violation.</p>
      <p className="a url" style={d(5)}>anudeepb.tech/hackathon/beyondtomorrow</p>
      <Flock shoo />
    </div>
  );
}

function Problem() {
  return (
    <div className="pad">
      <p className="a part" style={d(0)}>1. Problem statement</p>
      <h2 className="a" style={d(1)}>A closed heat complaint looks finished. Nothing on it shows what the inspector found.</h2>
      <div className="row3">
        <div className="a stat" style={d(3)}>
          <b><N to={203920} d={3} /></b>
          <p>heat complaints a year from New York tenants</p>
          <small>NYC Comptroller, average of the 2022 to 2024 heat seasons</small>
        </div>
        <div className="a stat" style={d(5)}>
          <b>2 files</b>
          <p>The closing is in HPD Complaints. The violation is in HPD Violations.</p>
          <small>NYC Open Data, ygpa-z7cr and wvxf-dwi5</small>
        </div>
        <div className="a stat" style={d(7)}>
          <b>0</b>
          <p>record numbers the two files share</p>
          <small>The violation file carries no complaint number</small>
        </div>
      </div>
    </div>
  );
}

function OneCase() {
  const steps: [string, string, string, boolean?][] = [
    ['Dec 12, 2025', 'An apartment reports no hot water', ''],
    ['Dec 15', 'Closed after 2.7 days', '"Someone at that number indicated that the condition was corrected."'],
    ['Dec 19', 'The same apartment complains again', '4.4 days after the close, this time no heat'],
    ['Dec 23', "The city's inspector writes a violation", 'PROVIDE HOT WATER. That is an official finding: the building breaks the housing code.', true],
  ];
  return (
    <div className="pad">
      <p className="a part" style={d(0)}>1. Problem statement: one apartment</p>
      <h2 className="a" style={d(1)}>10 East 28 Street, Manhattan</h2>
      <ol className="line4">
        {steps.map(([when, what, words, red], i) => (
          <li key={when} className={`a${red ? ' red' : ''}`} style={d(3 + i * 3)}>
            <span className="day">{when}</span>
            <b>{red && <i className="band" />}{what}</b>
            <span className="said">{words}</span>
          </li>
        ))}
      </ol>
      <p className="a foot" style={d(15)}>City records 67160912 and 67243044, violation 18530497. All public on NYC Open Data.</p>
    </div>
  );
}

function Product() {
  return (
    <div className="two">
      <div className="lcol">
        <p className="a part" style={d(0)}>2. Proposed solution</p>
        <h2 className="a" style={d(1)}>Type an address. Read the closing, the second report and the violation, in order.</h2>
        <p className="a body" style={d(3)}>This is the real page, running. It searches 22,513 buildings in the browser.</p>
        <p className="a body" style={d(4)}>One click copies the case with its record numbers, and the page links the council member to send it to.</p>
        <p className="a body" style={d(5)}>A council office picks its district and gets its own map and list.</p>
        <p className="a body" style={d(5)}>If nothing is on file, it says so.</p>
      </div>
      <div className="a screen" style={d(2)}>
        <iframe src={`/?q=10%20East%2028%20Street`} title="The Came Back page, open on 10 East 28 Street" tabIndex={-1} />
      </div>
    </div>
  );
}

function Rule() {
  const rules = [
    'An apartment\'s heat complaint is closed as fixed or "no violation"',
    'The same apartment complains again within 7 days',
    'The city closes that one with "Violations were issued"',
    'The violation for that apartment is in the violation file',
  ];
  return (
    <div className="pad">
      <p className="a part" style={d(0)}>2. Proposed solution: the rule</p>
      <h2 className="a" style={d(1)}>A repeat is not enough. The city&rsquo;s own inspector has to write it up.</h2>
      <div className="split">
        <ol className="rules">{rules.map((r, i) => <li key={r} className="a" style={d(3 + i * 2)}><span>{i + 1}</span>{r}</li>)}</ol>
        <div className="funnel">
          <div className="a f1" style={d(4)}><b><N to={56190} d={4} /></b> closings in a year</div>
          <div className="a f2" style={d(7)}><b><N to={10383} d={7} /></b> came back in 7 days</div>
          <div className="a f3" style={d(10)}><b><N to={1077} d={10} /></b> then a violation</div>
          <Flock shoo />
        </div>
      </div>
    </div>
  );
}

const BOXES: [number, string, string, string][] = [
  [40, 'NYC Open Data', 'Socrata API, no key', 'HPD Complaints ygpa-z7cr, HPD Violations wvxf-dwi5'],
  [345, 'Python', 'pipeline/pull_housing.py', 'One CSV per file and month. closing.py sorts the closing words'],
  [650, 'DuckDB', 'pipeline/proven.py', 'Joins on building, apartment and date. Asks the same of the neighbors'],
  [955, 'heat.json', '1.4 MB, static', '22,513 buildings and the 1,077 cases in full'],
  [1260, 'Next.js on Vercel', 'React, TypeScript', 'Searches the file in the browser. No database, no server code'],
];
const SENT = ['444,330 complaints', 'CSV files', '1,077 cases', 'one fetch'];
function Arch() {
  return (
    <div className="pad">
      <p className="a part" style={d(0)}>3. Technical architecture</p>
      <h2 className="a" style={d(1)}>Two city files in, one small file out, searched in the browser.</h2>
      <svg className="arch" viewBox="0 0 1520 430" role="img" aria-label="NYC Open Data to Python to DuckDB to heat.json to the Next.js page">
        {SENT.map((s, i) => (
          <g key={s} className="wire" style={{ '--d': 4 + i * 3 } as CSSProperties}>
            <path d={`M ${BOXES[i][0] + 260} 150 H ${BOXES[i + 1][0] - 6}`} pathLength={1} />
            <polygon points={`${BOXES[i + 1][0] - 2},150 ${BOXES[i + 1][0] - 16},142 ${BOXES[i + 1][0] - 16},158`} />
            <circle r="6" cy="150"><animate attributeName="cx" from={BOXES[i][0] + 260} to={BOXES[i + 1][0] - 8} dur="1.6s" begin={`${1 + i * 0.4}s`} repeatCount="indefinite" /></circle>
          </g>
        ))}
        {BOXES.map(([x, name, tool, job], i) => (
          <g key={name} className="a box" style={{ '--d': 2 + i * 3 } as CSSProperties}>
            <rect x={x} y="60" width="260" height="180" rx="10" />
            <text x={x + 20} y="108" className="bn">{name}</text>
            <text x={x + 20} y="140" className="bt">{tool}</text>
            <foreignObject x={x + 20} y="154" width="224" height="84"><p>{job}</p></foreignObject>
            {i < 4 && <text x={x + 282} y="290" className="sent" textAnchor="middle">{SENT[i]}</text>}
          </g>
        ))}
        <g className="a" style={{ '--d': 16 } as CSSProperties}>
          <text x="40" y="360" className="bt">One command rebuilds all of it: sh scripts/facts.sh. With the year on disk it took 39 seconds.</text>
          <text x="40" y="398" className="bt">Also read: 311 Service Requests erm2-nwe9 and the 311 Customer Satisfaction Survey 5ijn-vbdv, for the Bronx repeats.</text>
        </g>
      </svg>
    </div>
  );
}

function Test() {
  const rows: [string, string, number, number, number, boolean][] = [
    ['First test: neighbors from the 30 days before', 'It passed the mark of 1.5 I had set.', 2.78, 1.67, 1.66, false],
    ['Fair test: neighbors from the same 24 hours', 'The first group\u2019s complaints were older. That made the gap.', 2.66, 2.88, 0.92, true],
  ];
  return (
    <div className="pad">
      <p className="a part" style={d(0)}>4. Implementation: does being told &ldquo;fixed&rdquo; make it worse?</p>
      <h2 className="a" style={d(1)}>My first test said yes. The fair one says no difference.</h2>
      <div className="split">
        {rows.map(([name, why, own, near, ratio, fair], i) => (
          <div key={name} className={`a big${fair ? '' : ' old'}`} style={d(3 + i * 6)}>
            <p><strong>{name}</strong></p>
            <b><N to={ratio} dp={2} d={3 + i * 6} /> times</b>
            <p>Told &ldquo;fixed&rdquo; or &ldquo;no violation&rdquo;: {own}% got a violation. Their neighbors: {near}%.</p>
            <p>{why}</p>
          </div>
        ))}
      </div>
      <p className="a foot" style={d(14)}>DuckDB, November 2026. <code>neighbour_test()</code> and <code>timing()</code> in pipeline/proven.py. The page doesn&rsquo;t blame the closing.</p>
    </div>
  );
}

function Honest() {
  const rows: [string, string][] = [
    ['83 tests', 'pytest and Node. Eight more scripts click through the page and look cases up again in the live city files.'],
    ['No false all-clear', '155 Linden Boulevard, the building City Limits wrote about: nothing matches, so the page says the city wrote 24 heat or hot water violations there.'],
    ['1,077 closings, 951 violations', 'One violation can follow several closings. 159,262 more closings are duplicates in the city\u2019s file, and 61,843 name no apartment.'],
    ['310 of 1,077', 'began as an "entire building" complaint filed from a named apartment. The page marks them.'],
    ['Not proof of a false closing', 'Heat can fail twice in a week. The page says that under the first case at a building.'],
  ];
  return (
    <div className="pad">
      <p className="a part" style={d(0)}>4. Implementation: checked, and where it stops</p>
      <h2 className="a" style={d(1)}>Every case links to the city&rsquo;s record. The limits are on the page.</h2>
      <dl className="rows">{rows.map(([k, v], i) => <div key={k} className="a" style={d(3 + i * 2)}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div>
  );
}

function Next() {
  return (
    <div className="pad">
      <p className="a part" style={d(0)}>5. Future scope</p>
      <h2 className="a" style={d(1)}>Next, not built yet.</h2>
      <ol className="rules wide">
        <li className="a" style={d(3)}><span>1</span><div><b>The district lists, fresh every month.</b> The lists work today, on one year. The rebuild is one command, and it isn&rsquo;t on a schedule yet.</div></li>
        <li className="a" style={d(5)}><span>2</span><div><b>The next test is named already.</b> December 2026 closings, against neighbors from the same day, counted once, on or after January 12.</div></li>
        <li className="a" style={d(7)}><span>3</span><div><b>Another city</b> needs three things in its open data: the apartment, the closing words, and what the inspector wrote.</div></li>
      </ol>
    </div>
  );
}

function End() {
  return (
    <div className="pad cover">
      <h1 className="a" style={d(0)}>Came Back</h1>
      <p className="a sub" style={d(2)}>That tenant was told it was fixed. Now one page shows it came back.</p>
      <p className="a url" style={d(4)}>anudeepb.tech/hackathon/beyondtomorrow</p>
      <p className="a url small" style={d(5)}>github.com/anudeep-bonagiri/came-back</p>
      <p className="a kicker" style={d(6)}>Anudeep Bonagiri. DuckDB, Python, NYC Open Data, Next.js on Vercel.</p>
      <Flock />
    </div>
  );
}

const SLIDES: { name: string; theme: 'sky' | 'wall'; el: () => React.JSX.Element }[] = [
  { name: 'Came Back', theme: 'sky', el: Cover },
  { name: 'Problem statement', theme: 'wall', el: Problem },
  { name: 'One apartment', theme: 'sky', el: OneCase },
  { name: 'Proposed solution', theme: 'wall', el: Product },
  { name: 'The rule', theme: 'sky', el: Rule },
  { name: 'Technical architecture', theme: 'wall', el: Arch },
  { name: 'The neighbor test', theme: 'sky', el: Test },
  { name: 'Checked, and where it stops', theme: 'wall', el: Honest },
  { name: 'Future scope', theme: 'sky', el: Next },
  { name: 'End', theme: 'sky', el: End },
];

export function Deck() {
  // null until the address has been read, so opening /deck#6 is never written over with #1.
  const [at, setI] = useState<number | null>(null);
  const i = at ?? 0;
  const [scale, setScale] = useState(1);
  const [print, setPrint] = useState(false);
  const go = useCallback((n: number) => setI(Math.max(0, Math.min(SLIDES.length - 1, n))), []);
  useEffect(() => {
    setPrint(printing());
    const h = Number(location.hash.slice(1));
    setI(h >= 1 && h <= SLIDES.length ? h - 1 : 0);
    const fit = () => setScale(Math.min(window.innerWidth / 1600, window.innerHeight / 900));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  useEffect(() => { if (at != null && !printing()) window.history.replaceState(window.history.state, '', `#${at + 1}`); }, [at]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); go(i + 1); }
      else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); go(i - 1); }
      else if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [i, go]);
  if (print) {
    return (
      <div className="deck print">
        {SLIDES.map((S, n) => <section key={S.name} className={`slide t-${S.theme}`} aria-label={S.name}><S.el /><span className="count">{n + 1} / {SLIDES.length}</span></section>)}
      </div>
    );
  }
  const S = SLIDES[i];
  return (
    <div className="deck" onClick={(e) => go(e.clientX > window.innerWidth / 3 ? i + 1 : i - 1)}>
      <div className="stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <section key={i} className={`slide t-${S.theme}`} aria-label={S.name}>
          <S.el />
          <span className="count">Came Back &nbsp; {i + 1} / {SLIDES.length}</span>
        </section>
        <div className="progress"><span style={{ width: `${((i + 1) / SLIDES.length) * 100}%` }} /></div>
      </div>
    </div>
  );
}
