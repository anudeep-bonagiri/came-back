// proven: the page tells a contradicted closure from a busy building, and the cases are in the city's live records.
// 1. An address with a proven case shows it. 2. A building with many repeats and none proven says so.
// 3. Ten cases, picked by a fixed rule, are looked up again in the city's violation and complaint files.
import { fail, getJson, openBrowser, pass, search, soda, squash } from './lib.mjs';

const heat = await getJson('/data/heat.json');
const label = (r) => `${r[0]}, ${r[1]} ${r[2]}`;
const one = heat.buildings.findIndex((r) => r[5] >= 2 && r[3] >= 10);
const busy = heat.buildings.map((r, i) => [r, i]).filter(([r]) => r[5] === 0).sort((a, b) => b[0][4] - a[0][4])[0][1];

const live = async () => {
  const step = Math.floor(heat.cases.length / 10);
  const picked = Array.from({ length: 10 }, (_, i) => heat.cases[i * step]).filter((c) => c.second);
  await Promise.all(picked.map(async (c) => {
    const [[v], [p]] = await Promise.all([
      soda('wvxf-dwi5', { violationid: c.violation }), soda('ygpa-z7cr', { unique_key: c.second, major_category: 'HEAT/HOT WATER' })]);
    if (!v || !/heat|hot water/i.test(v.novdescription)) fail(`violation ${c.violation} is about heat or hot water`, v?.novdescription || 'not found');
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
    if (/located at apt/i.test(await page.locator('body').innerText())) fail('no apartment number on the page', 'one is shown');
    await search(page, label(heat.buildings[busy]));
    await page.locator('[data-testid=verdict][data-proven="0"]').waitFor({ state: 'visible' });
    if (await page.locator('[data-testid=case]').count()) fail('no case at a busy building without a violation', 'a case is shown');
    return cases;
  } finally {
    await browser.close();
  }
};

const [n, shown] = await Promise.all([live(), look()]);
const b = heat.buildings[busy];
pass(`${n} cases found again in the city's live files, same apartment each time; ${shown} cases shown at ${label(heat.buildings[one])}; ${label(b)} has ${b[4]} repeats and is told none was contradicted`);
