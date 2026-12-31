// districts: the city map and one council district's list say the same as the city's own file.
// 1. The districts' cases add up to the total, and ten buildings' districts are looked up again in the live complaints file.
// 2. Picking a district shows its sums, its list and its council member's page, and the list can be copied.
// 3. An address brings its own district, and the next step names it. 4. A tap on a red dot names the building. 5. A phone has no sideways scroll.
// 6. Without places.json the page still answers.
import { BASE, fail, getJson, openBrowser, pass, search, soda, squash } from './lib.mjs';

const heat = await getJson('/data/heat.json');
const where = await getJson('/data/places.json');
const label = (r) => `${r[0]}, ${r[1]} ${r[2]}`;
if (where.district.length !== heat.buildings.length) fail('one district per building', `${where.district.length} for ${heat.buildings.length}`);
const per = new Map();
heat.buildings.forEach((r, i) => { const d = where.district[i]; const s = per.get(d) || { cases: 0, closings: 0, buildings: 0 }; s.cases += r[5]; s.closings += r[3]; s.buildings += r[5] > 0; per.set(d, s); });
const total = [...per.values()].reduce((n, s) => n + s.cases, 0);
if (total !== heat.totals.proven) fail(`${heat.totals.proven} cases over all districts`, total);
const top = [...per].filter(([d]) => d).sort((a, b) => b[1].cases - a[1].cases)[0][0];
const num = (n) => n.toLocaleString('en-US');

const live = async () => {
  const cases = heat.cases.filter((c) => c.second);
  const picked = Array.from({ length: 10 }, (_, i) => cases[Math.floor((i * cases.length) / 10) + 3]);
  await Promise.all(picked.map(async (c) => {
    const [p] = await soda('ygpa-z7cr', { unique_key: c.second, major_category: 'HEAT/HOT WATER' });
    if (!p || Number(p.council_district) !== where.district[c.at]) fail(`${label(heat.buildings[c.at])} in district ${where.district[c.at]}`, p ? p.council_district : 'not found');
  }));
  return picked.length;
};

const desk = async () => {
  const { browser, page } = await openBrowser();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    const city = page.locator('[data-testid=city]');
    await city.scrollIntoViewIfNeeded();
    if (!squash(await city.innerText()).includes(`${heat.totals.buildings_proven} of them`)) fail(`${heat.totals.buildings_proven} buildings on the city map`, squash(await city.innerText()));
    await page.locator('[data-testid=district]').selectOption(String(top));
    const s = per.get(top), sums = squash(await page.locator('[data-testid=sums]').innerText());
    if (!sums.startsWith(`${num(s.cases)} of ${num(s.closings)} closings`)) fail(`district ${top}: ${s.cases} of ${s.closings}`, sums);
    if (!(await city.locator(`a[href="https://council.nyc.gov/district-${top}/"]`).count())) fail(`a link to district ${top}'s council member`, 'none');
    await page.locator('[data-testid=copylist]').click();
    const words = squash(await page.locator('[data-testid=copiedlist]').innerText());
    if (!words.includes(`Council District ${top}.`) || !words.includes(squash(await city.locator('tbody th').first().innerText()))) fail('the list in the copied words', words);
    // A tap near the middle of a red dot names that building. The dots are looked for the way a person would: by colour.
    await page.waitForTimeout(700);
    const spot = await page.locator('[data-testid=map]').evaluate((el) => {
      const g = el.getContext('2d'), { data, width } = g.getImageData(0, 0, el.width, el.height), k = el.width / el.clientWidth;
      for (let i = 0; i < data.length; i += 4) if (data[i] === 176 && data[i + 1] === 42 && data[i + 2] === 6) return { x: ((i / 4) % width) / k, y: Math.floor(i / 4 / width) / k };
      return null;
    });
    if (!spot) fail('a red dot on the map', 'none');
    await page.locator('[data-testid=map]').click({ position: spot });
    const tip = page.locator('.tip');
    await tip.waitFor({ state: 'visible' }).catch(() => fail('a tap on a red dot names the building', 'nothing'));
    // An address brings its district.
    const c = heat.cases[0], b = heat.buildings[c.at], d = where.district[c.at];
    await page.evaluate(() => window.scrollTo(0, 0));
    await search(page, label(b));
    await page.locator('[data-testid=council]', { hasText: `City Council District ${d}` }).waitFor({ state: 'visible' }).catch(() => fail(`district ${d} in the next step at ${label(b)}`, 'not named'));
    if ((await page.locator('[data-testid=district]').inputValue()) !== String(d)) fail(`the map on district ${d}`, await page.locator('[data-testid=district]').inputValue());
    if (errors.length) fail('no errors on the page', errors[0]);
  } finally { await browser.close(); }
};

const phone = async () => {
  const { browser, page } = await openBrowser({ width: 390, height: 844 });
  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.locator('[data-testid=district]').selectOption(String(top));
    await page.waitForTimeout(600);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) fail('no sideways scroll at 390', `${wide} px`);
  } finally { await browser.close(); }
};

const without = async () => {
  const { browser, page } = await openBrowser({ width: 390, height: 844 });
  try {
    await page.route('**/data/places.json', (r) => r.abort());
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await search(page, label(heat.buildings[heat.cases[0].at]));
    await page.locator('[data-testid=verdict]').waitFor({ state: 'visible' }).catch(() => fail('an answer without the places file', 'none'));
    if (await page.locator('[data-testid=map]').count()) fail('no empty map without the places file', 'one is drawn');
  } finally { await browser.close(); }
};

const [n] = await Promise.all([live(), desk(), phone(), without()]);
const s = per.get(top);
pass(`${n} buildings' districts match the city's live file; districts add up to ${total}; District ${top} has the most, ${s.cases} of ${s.closings} closings at ${s.buildings} buildings; list copied, dot named, address brings its district, phone fits, page answers without the map file`);
