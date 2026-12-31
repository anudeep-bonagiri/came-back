// demo: a stranger types a Bronx address and sees the chain: reported, closed in so long with
// the agency's own words, reported again, at least three reports, with the survey bar beside it.
// Runs against BASE_URL, so the same check works on this Mac and on the live link.
import { BASE, DEMO_ZIP, fail, getJson, openBrowser, pass, pickDemoChain, search, soda, squash } from './lib.mjs';

const zipFile = await getJson(`/data/zip/${DEMO_ZIP}.json`);
const chain = pickDemoChain(zipFile);
if (!chain) fail(`a headline chain with three or more reports in /data/zip/${DEMO_ZIP}.json`, `${(zipFile.chains || []).length} chains, none fit`);
const address = squash(chain.address);

const { browser, page } = await openBrowser();
try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await search(page, address);

  const card = page.locator('[data-testid=chain]').filter({ hasText: chain.complaint_type }).first();
  try {
    await card.waitFor({ state: 'visible' });
  } catch {
    fail(`a ${chain.complaint_type} chain on screen after typing "${address}"`, squash(await page.locator('body').innerText()).slice(0, 160));
  }
  const steps = await card.locator('[data-testid=step]').count();
  if (steps < 3) fail('three or more reports in the chain', `${steps} steps`);
  const text = squash(await card.innerText());

  const first = chain.steps[0];
  const words = squash(first.resolution_description).slice(0, 60);
  if (!text.includes(words)) fail(`the agency's closing words: "${words}"`, text.slice(0, 200));
  if (!/closed in [\d.,]+ (minute|hour|day)s?/i.test(text)) fail('"closed in N minutes, hours or days"', text.slice(0, 200));
  if (!/reported again/i.test(text)) fail('"reported again"', text.slice(0, 200));

  // The closing words on screen must be the city's, not ours.
  const live = await soda('erm2-nwe9', { $select: 'resolution_description', $where: `unique_key='${first.unique_key}'` });
  if (!live[0] || !text.includes(squash(live[0].resolution_description).slice(0, 60))) {
    fail(`closing words of request ${first.unique_key} as the city has them`, squash(live[0]?.resolution_description).slice(0, 80) || 'request not found');
  }

  // The bar: of survey answers for this agency and problem type, the share that said not corrected.
  const bar = page.locator('[data-testid=survey-bar]').first();
  if (!(await bar.isVisible().catch(() => false))) fail('a survey bar beside the chain', 'no [data-testid=survey-bar] on screen');
  const shown = Number(await bar.getAttribute('data-pct'));
  const barText = squash(await bar.innerText());
  if (!Number.isFinite(shown) || !barText.includes(`${Math.round(shown)}%`)) fail('the bar shows its percent as text', barText.slice(0, 120));
  // The survey writes problem types in another letter case ("Heat/Hot Water"), so compare in capitals.
  const where = `agency='${chain.agency}' and upper(complaint_type)='${chain.complaint_type.toUpperCase().replace(/'/g, "''")}'`;
  const [all] = await soda('5ijn-vbdv', { $select: 'count(*) as n', $where: where });
  const [bad] = await soda('5ijn-vbdv', { $select: 'count(*) as n', $where: `${where} and starts_with(dissatisfaction_reason,'The Agency did not correct the issue')` });
  if (!(Number(all.n) >= 30)) fail('30 or more survey answers behind the bar', `${all.n} answers for ${chain.agency} ${chain.complaint_type}`);
  const real = (100 * Number(bad.n)) / Number(all.n);
  if (Math.abs(real - shown) > 2) fail(`bar within 2 points of the survey recount ${real.toFixed(1)}%`, `${shown}%`);

  pass(`typed "${address}", saw ${steps} ${chain.complaint_type} reports with the city's closing words; survey bar ${shown}% against recount ${real.toFixed(1)}% of ${all.n} answers`);
} finally {
  await browser.close();
}
