// proven: the page tells a contradicted closure from a busy building, and the cases are in the city's live records.
// 1. An address with a proven case shows it. 2. A building with many repeats and none proven says so.
// 3. Ten cases, picked by a fixed rule, are looked up again in the city's violation and complaint files.
import { fail, getJson, openBrowser, pass, search, soda, squash } from './lib.mjs';

const heat = await getJson('/data/heat.json');
const label = (r) => `${r[0]}, ${r[1]} ${r[2]}`;
const one = heat.buildings.findIndex((r) => r[5] >= 2 && r[3] >= 10);
const clear = heat.buildings.map((r, i) => [r, i]).filter(([r]) => r[5] === 0).sort((a, b) => b[0][6] - a[0][6])[0][1];
const busy = heat.buildings.map((r, i) => [r, i]).filter(([r]) => r[5] === 0).sort((a, b) => b[0][4] - a[0][4])[0][1];

const live = async () => {
  const step = Math.floor(heat.cases.length / 10);
  const picked = Array.from({ length: 10 }, (_, i) => heat.cases[i * step]).filter((c) => c.second);
  await Promise.all(picked.map(async (c) => {
    const [[v], [p]] = await Promise.all([
      soda('wvxf-dwi5', { violationid: c.violation }), soda('ygpa-z7cr', { unique_key: c.second, major_category: 'HEAT/HOT WATER' })]);
    if (!v || !/heat|hot water/i.test(v.novdescription)) fail(`violation ${c.violation} is about heat or hot water`, v?.novdescription || 'not found');
    // What the page says was reported is what the city's record says: no heat, no hot water, or both.
    if (p && p.problem_code !== heat.codes[c.about[1]]) fail(`report ${c.second} is "${heat.codes[c.about[1]]}"`, p.problem_code);
    if (c.first) { const [f] = await soda('ygpa-z7cr', { unique_key: c.first, major_category: 'HEAT/HOT WATER' }); if (f?.problem_code !== heat.codes[c.about[0]]) fail(`report ${c.first} is "${heat.codes[c.about[0]]}"`, f?.problem_code); }
    const apt = (s) => String(s || '').toUpperCase().replace(/^APT/, '').replace(/[^A-Z0-9]/g, '');
    if (!p || p.building_id !== v.buildingid || apt(p.apartment) !== apt(v.apartment)) fail(`report ${c.second} and violation ${c.violation} name the same apartment`, 'they do not');
    if (!(p.received_date.slice(0, 10) <= v.inspectiondate.slice(0, 10)) || !/Violations were issued/.test(p.status_description)) fail(`report ${c.second} closed with a violation`, squash(p.status_description).slice(0, 80));
  }));
  return picked.length;
};

const look = async () => {
  const { browser, page } = await openBrowser();
  try {
    await page.goto(process.env.BASE_URL || 'http://localhost:3000', { waitUntil: 'networkidle' });
    const verdict = page.locator('[data-testid=verdict]');
    await search(page, label(heat.buildings[one]));
    await verdict.waitFor({ state: 'visible' });
    const cases = await page.locator('[data-testid=case]').count();
    if (cases !== heat.buildings[one][5]) fail(`${heat.buildings[one][5]} cases at ${label(heat.buildings[one])}`, cases);
    const said = squash(await page.locator('[data-testid=case]').first().innerText()), k = heat.cases.find((x) => x.at === one);
    for (const i of k.about) if (!said.toLowerCase().includes(heat.codes[i].toLowerCase())) fail(`"${heat.codes[i]}" on the first case`, said);
    if (/located at apt/i.test(await page.locator('body').innerText())) fail('no apartment number on the page', 'one is shown');
    // The next step: the case in words, with the record numbers the city knows it by, and where to go.
    const c = heat.cases.find((x) => x.at === one);
    await page.locator('[data-testid=copy]').first().click();
    const words = squash(await page.locator('[data-testid=copied]').first().innerText());
    for (const k of [c.first, c.second, c.violation]) if (k && !words.includes(k)) fail(`record ${k} in the copied words`, words);
    const next = page.locator('[data-testid=next]');
    if (!/Call 311/.test(await next.innerText()) || !/Housing Court/.test(await next.innerText())) fail('what a tenant can do next', await next.innerText());
    await search(page, label(heat.buildings[busy]));
    await page.locator('[data-testid=verdict][data-proven="0"]').waitFor({ state: 'visible' });
    if (!(await next.isVisible()) || await page.locator('[data-testid=copy]').count()) fail('a next step and no case to copy at a building without one', 'not so');
    if (await page.locator('[data-testid=case]').count()) fail('no case at a busy building without a violation', 'a case is shown');
    // No case is not the same as no problem: a building with violations and no case has to say how many.
    await search(page, label(heat.buildings[clear]));
    const n = heat.buildings[clear][6];
    await page.locator('[data-testid=violations]', { hasText: `${n} heat or hot water violations` }).waitFor({ state: 'visible' })
      .catch(async () => fail(`${n} violations named at ${label(heat.buildings[clear])}`, squash(await verdict.innerText())));
    // The address is in the link, and Back goes to the building before it, then forward again.
    const at = () => new URL(page.url()).searchParams.get('q');
    if (at() !== label(heat.buildings[clear])) fail('the address in the link', page.url());
    await page.goBack();
    await page.locator('h2', { hasText: heat.buildings[busy][0] }).waitFor({ state: 'visible' }).catch(() => fail('Back shows the building before', page.url()));
    await page.goForward();
    await page.locator('h2', { hasText: heat.buildings[clear][0] }).waitFor({ state: 'visible' }).catch(() => fail('Forward shows the next one', page.url()));
    // Keyboard only: down into the list, Enter opens it.
    const box = page.getByRole('textbox').first();
    await box.fill('2364 TIEBOUT');
    await page.getByRole('option').first().waitFor({ state: 'visible' });
    await box.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.locator('h2', { hasText: '2364 TIEBOUT AVENUE' }).waitFor({ state: 'visible' }).catch(() => fail('arrow down and Enter open an address', page.url()));
    return cases;
  } finally {
    await browser.close();
  }
};

const [n, shown] = await Promise.all([live(), look()]);
const b = heat.buildings[busy];
pass(`${n} cases found again in the city's live files, same apartment each time; ${shown} cases shown at ${label(heat.buildings[one])}; ${label(b)} has ${b[4]} repeats and has no case; ${label(heat.buildings[clear])} has no case and its ${heat.buildings[clear][6]} violations are named; links, Back and arrow keys work`);
