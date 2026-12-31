// numbers: every number the entry may quote is in docs/facts.json, written by `sh scripts/facts.sh`
// from the 12 month build. This check redoes the sums and recounts what it can against the live
// city records. It does not rebuild the year (that takes longer than 90 s).
import { existsSync, readFileSync } from 'node:fs';
import { DAY, fail, pass, soda } from './lib.mjs';

if (!existsSync('docs/facts.json')) fail('docs/facts.json from `sh scripts/facts.sh`', 'no file');
const f = JSON.parse(readFileSync('docs/facts.json', 'utf8'));
const near = (a, b, pct) => Math.abs(a - b) <= (Math.abs(b) * pct) / 100;
const pctOf = (a, b) => (100 * a) / b;

// 1. The window: 12 months, with the rules set on one stretch and measured on another.
const w = f.window;
if (!w?.from || !w?.to) fail('facts.window with from and to', JSON.stringify(w));
const days = (new Date(w.to) - new Date(w.from)) / DAY;
if (days < 360 || days > 370) fail('a 12 month window', `${days.toFixed(0)} days`);
const t = f.tuned_on, m = f.measured_on;
if (!t?.to || !m?.from || new Date(m.from) < new Date(t.to)) fail('measured_on starts after tuned_on ends', JSON.stringify({ tuned_on: t, measured_on: m }));

// 2. Came-back rate, overall and per agency, beside the closed rate.
const cb = f.came_back;
if (!cb?.claimed_closures || !Array.isArray(cb.by_agency) || cb.by_agency.length < 5) fail('came_back with claimed_closures and five or more agencies', JSON.stringify(cb || null).slice(0, 120));
if (!near(cb.rate_pct, pctOf(cb.came_back, cb.claimed_closures), 0.5)) fail(`rate_pct = ${pctOf(cb.came_back, cb.claimed_closures).toFixed(2)}`, cb.rate_pct);
for (const a of cb.by_agency) {
  if (a.closed_rate_pct == null || !near(a.rate_pct, pctOf(a.came_back, a.claimed_closures), 0.5)) fail(`agency ${a.agency} with closed_rate_pct and a rate that matches its counts`, JSON.stringify(a));
}
const sumAg = cb.by_agency.reduce((n, a) => n + a.came_back, 0);
if (sumAg > cb.came_back) fail('agency counts add up to no more than the total', `${sumAg} > ${cb.came_back}`);

// 3. Coverage, said out loud.
const r = f.rows;
if (!r?.closed || r.with_bbl == null || r.by_address == null) fail('rows.closed, rows.with_bbl, rows.by_address', JSON.stringify(r || null));

// 4. Against something simpler: any repeat at the address, whatever the closing words said.
const b = f.baseline;
if (!b?.name || b.rate_pct == null || b.survey_gap_points == null) fail('baseline with name, rate_pct, survey_gap_points', JSON.stringify(b || null));

// 5. Survey: share saying "did not correct" in groups that come back often against the rest.
const s = f.survey;
for (const side of ['came_back_groups', 'other_groups']) {
  const g = s?.[side];
  if (!g?.answers || !near(g.pct, pctOf(g.not_corrected, g.answers), 0.5)) fail(`survey.${side} with answers, not_corrected and a pct that matches`, JSON.stringify(g || null));
}
if (s.gap_points == null || !near(s.gap_points, s.came_back_groups.pct - s.other_groups.pct, 1) || !(s.groups_compared >= 20)) fail('survey.gap_points matching the two shares, over 20 or more groups', JSON.stringify({ gap: s.gap_points, groups: s.groups_compared }));

// 6. The read of 100 chains. The owner decided on December 31, 2026 that two AI models may do it, so the facts and the README
// have to say that no person did, show the pass mark, and give the count both models agree on, good or bad.
const h = f.hand_read;
if (!h?.file || !existsSync(h.file)) fail('hand_read.file, a CSV of 100 chains that were read', h?.file ? `${h.file} missing` : 'no hand_read');
const lines = readFileSync(h.file, 'utf8').trim().split('\n').slice(1).map((l) => l.split(','));
const yes = lines.filter((l) => /^yes$/i.test(l[1]?.trim())).length;
const no = lines.filter((l) => /^no$/i.test(l[1]?.trim())).length;
if (yes + no !== 100 || h.chains !== 100 || h.true_repeats !== yes) fail('100 rows marked yes or no, and true_repeats equal to the yes count', `${yes} yes, ${no} no, facts say ${h.true_repeats} of ${h.chains}`);
if (!/not by a person/.test(h.state || '') || h.models?.both_yes !== yes || !existsSync(h.models?.plan || '')) fail('the facts say who read them, and the plan is in the repo', JSON.stringify(h).slice(0, 200));
const readme = readFileSync('README.md', 'utf8');
if (!/two AI models from different companies, not a person/i.test(readme) || !readme.includes(`${yes} of 100 were a repeat to both models`) || !/pass mark of 80/.test(readme)) fail('the README says two AI models read them, how many both call a repeat, and the pass mark', 'missing in README.md');

// 7. Impact: rows a person must read at one address in the city portal, against chains on the page.
const i = f.impact;
if (!i?.bbl || !i.rows_to_read_without || !i.chains_shown_with || !near(i.times_fewer, i.rows_to_read_without / i.chains_shown_with, 1)) fail('impact with bbl, rows_to_read_without, chains_shown_with and their ratio', JSON.stringify(i || null));

// 8. Recounts against the live records.
// A full year count takes about 40 s on the city's server, so the last month is recounted instead.
const span = `created_date >= '${w.from}' and created_date < '${w.to}'`;
const last = (r.by_month || []).at(-1);
if (!last?.from || !last?.to || !last.closed) fail('rows.by_month, each with from, to and closed', JSON.stringify(last || null));
const [closed] = await soda('erm2-nwe9', { $select: 'count(*) as n', $where: `created_date >= '${last.from}' and created_date < '${last.to}' and closed_date is not null` });
if (!near(last.closed, Number(closed.n), 2)) fail(`closed rows for ${last.from} within 2% of the live count ${closed.n}`, last.closed);
const [lot] = await soda('erm2-nwe9', { $select: 'count(*) as n', $where: `${span} and bbl='${i.bbl}'` });
if (!near(i.rows_to_read_without, Number(lot.n), 5)) fail(`impact rows within 5% of the live count ${lot.n} at lot ${i.bbl}`, i.rows_to_read_without);
const [sv] = await soda('5ijn-vbdv', { $select: 'count(*) as n' });
const used = s.came_back_groups.answers + s.other_groups.answers;
if (used > Number(sv.n)) fail(`no more survey answers than the survey holds (${sv.n})`, used);

pass(`${w.from} to ${w.to}: ${cb.came_back} of ${cb.claimed_closures} claimed closures came back (${cb.rate_pct}%), baseline ${b.rate_pct}%; survey not corrected ${s.came_back_groups.pct}% against ${s.other_groups.pct}% over ${used} answers; both models call ${yes} of 100 a repeat; ${i.rows_to_read_without} rows against ${i.chains_shown_with} chains; closed rows for ${last.from} recounted live ${closed.n}`);
