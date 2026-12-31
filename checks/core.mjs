// core: one command pulls one month of real closed 311 rows for one Bronx ZIP and finds the
// chains: closed as fixed or did not observe, then filed again at the same lot for the same
// problem within 30 days. This check runs that command, then rechecks chains against the
// live city records so a chain cannot be made up.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLAIMED, DAY, DEMO_ZIP, NOT_HEADLINE, fail, pass, soda, squash } from './lib.mjs';

const FROM = '2026-10-01';
const TO = '2026-11-01';
const py = '.venv/bin/python';
const script = 'pipeline/run.py';
if (!existsSync(py) || !existsSync(script)) {
  fail(`${py} ${script} --zip ${DEMO_ZIP} --from ${FROM} --to ${TO} --out DIR writes DIR/zip/${DEMO_ZIP}.json`,
    `${existsSync(script) ? py : script} does not exist`);
}

const out = mkdtempSync(join(tmpdir(), 'cameback-core-'));
const env = { ...process.env };
delete env.SOCRATA_APP_TOKEN; // the one-ZIP path must work with no key
const run = spawnSync(py, [script, '--zip', DEMO_ZIP, '--from', FROM, '--to', TO, '--out', out],
  { encoding: 'utf8', timeout: 70000, env });
if (run.status !== 0) fail('the pipeline exits 0 inside 70 s', `exit ${run.status} ${run.signal || ''} ${squash(run.stderr).slice(-200)}`);

const file = join(out, 'zip', `${DEMO_ZIP}.json`);
if (!existsSync(file)) fail(`${file} is written`, 'no file');
const data = JSON.parse(readFileSync(file, 'utf8'));
rmSync(out, { recursive: true, force: true });

const cov = data.coverage || {};
const matched = (cov.with_bbl || 0) + (cov.by_address || 0);
if (!(cov.rows >= 1000)) fail('at least 1000 closed rows for the month', `coverage.rows = ${cov.rows}`);
if (matched / cov.rows < 0.5) fail('half or more rows matched by lot number or address', `${matched} of ${cov.rows}`);

const chains = data.chains || [];
if (chains.length < 20) fail('at least 20 chains', `${chains.length} chains`);

let fast = 0;
for (const c of chains) {
  const s = c.steps || [];
  if (s.length < 2) fail('every chain has two or more reports', `chain at ${c.address} has ${s.length}`);
  if (!c.bbl && !c.address) fail('every chain has a lot number or an address', JSON.stringify(c).slice(0, 120));
  if (c.headline && NOT_HEADLINE.test(c.complaint_type)) fail('noise and parking stay out of the headline', `${c.complaint_type} marked headline`);
  for (let i = 0; i + 1 < s.length; i++) {
    const gap = new Date(s[i + 1].created_date) - new Date(s[i].closed_date);
    if (!CLAIMED.includes(s[i].group)) fail(`a closure before a repeat is one of ${CLAIMED}`, `${s[i].unique_key} group ${s[i].group}`);
    if (!(gap > 0 && gap <= 30 * DAY)) fail('next report 0 to 30 days after the close', `${s[i].unique_key} -> ${s[i + 1].unique_key} gap ${(gap / DAY).toFixed(2)} days`);
    if (i === 0 && gap < 3600000) fast++;
  }
}
if (fast / chains.length >= 0.5) fail('most chains are returns, not refiles inside the hour', `${fast} of ${chains.length} came back in under 60 minutes`);

// Recheck three chains against the live records.
const sample = [chains[0], chains[Math.floor(chains.length / 2)], chains[chains.length - 1]];
const keys = sample.flatMap((c) => c.steps.map((s) => String(s.unique_key))).slice(0, 60);
const live = await soda('erm2-nwe9', {
  $select: 'unique_key,created_date,closed_date,complaint_type,bbl,resolution_description',
  $where: `unique_key in(${keys.map((k) => `'${k}'`).join(',')})`,
  $limit: '100',
});
const byKey = new Map(live.map((r) => [r.unique_key, r]));
let seen = 0;
for (const c of sample) {
  for (const s of c.steps) {
    const r = byKey.get(String(s.unique_key));
    if (!keys.includes(String(s.unique_key))) continue;
    if (!r) fail(`request ${s.unique_key} exists in the city's records`, 'not found');
    if (r.complaint_type !== c.complaint_type) fail(`${s.unique_key} is a ${c.complaint_type} report`, r.complaint_type);
    if (c.bbl && r.bbl !== String(c.bbl)) fail(`${s.unique_key} is at lot ${c.bbl}`, r.bbl);
    if (r.created_date.slice(0, 16) !== String(s.created_date).slice(0, 16)) fail(`${s.unique_key} created ${r.created_date}`, s.created_date);
    if (squash(r.resolution_description) !== squash(s.resolution_description)) fail(`${s.unique_key} carries the agency's own closing words`, squash(s.resolution_description).slice(0, 80));
    seen++;
  }
}

pass(`${cov.rows} rows in ${DEMO_ZIP} for ${FROM} to ${TO}, ${matched} matched (${cov.with_bbl} by lot, ${cov.by_address} by address), ${chains.length} chains, ${fast} came back inside an hour, ${seen} reports rechecked live`);
