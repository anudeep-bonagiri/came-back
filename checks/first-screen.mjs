// first-screen: stricter than edges.mjs, from what a second tester found on December 31, 2026.
// 1. On a phone, 60 words or fewer on the first screen with the hint in the empty box counted too, on a tall and a short phone.
// 2. When the Bronx list hangs, a building with heat records still opens at once, and its repeats turn up when the list does.
// 3. When the Bronx list never comes, an address that is not found is told so, and not left on "Loading".
// 4. After a failed load, pressing the button again really tries again, and the search runs.
import { BASE, fail, getJson, openBrowser, pass, squash } from './lib.mjs';

const heat = await getJson('/data/heat.json');
const list = await getJson('/data/repeats.json');
const onlyRepeats = list.places.find((p) => p[0] === '3861 BAYCHESTER AVENUE');
const both = heat.buildings.find((b) => b[5] >= 1 && list.places.some((p) => p[0] === b[0] && p[2] === b[2]));
if (!onlyRepeats || !both) fail('an address with repeats only, and one with heat cases and repeats', 'not in the data');

const words = async (height) => {
  const { browser, page } = await openBrowser({ width: 390, height });
  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    return await page.evaluate(() => {
      const seen = [];
      const on = (el) => {
        const r = el.getBoundingClientRect(), st = getComputedStyle(el);
        return r.height && r.top < innerHeight && r.bottom > 0 && st.visibility !== 'hidden' && st.display !== 'none';
      };
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) if (on(n.parentElement)) seen.push(n.textContent);
      document.querySelectorAll('input').forEach((i) => { if (on(i) && !i.value) seen.push(i.placeholder); });
      return seen.join(' ').split(/\s+/).filter(Boolean).length;
    });
  } finally { await browser.close(); }
};

const type = async (page, text) => {
  await page.getByRole('textbox').first().fill(text);
  await page.locator('[data-testid=go]').click();
};

const slow = async () => {
  const { browser, page } = await openBrowser({ width: 390, height: 844 });
  try {
    let let_go; const gate = new Promise((r) => { let_go = r; });
    await page.route('**/data/repeats.json', async (r) => { await gate; await r.continue(); });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    const start = Date.now();
    await type(page, `${both[0]}, ${both[1]} ${both[2]}`);
    await page.locator('[data-testid=verdict]').waitFor({ state: 'visible', timeout: 8000 })
      .catch(() => fail(`the heat answer for ${both[0]} while the Bronx list hangs`, 'nothing in 8 s'));
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    if (await page.locator('[data-testid=chain]').count()) fail('no repeats before the list has come', 'some are shown');
    let_go();
    await page.locator('[data-testid=chain]').first().waitFor({ state: 'visible' })
      .catch(() => fail('the repeats turn up when the list does', 'none'));
    return secs;
  } finally { await browser.close(); }
};

const never = async () => {
  const { browser, page } = await openBrowser({ width: 390, height: 844 });
  try {
    await page.route('**/data/repeats.json', () => {});
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await type(page, onlyRepeats[0]);
    const note = page.locator('[data-testid=note]', { hasText: /did not load/ });
    await note.waitFor({ state: 'visible', timeout: 25000 })
      .catch(async () => fail('a note that the Bronx list did not load', squash(await page.locator('[data-testid=note]').allInnerTexts())));
  } finally { await browser.close(); }
};

const again = async () => {
  const { browser, page } = await openBrowser({ width: 390, height: 844 });
  try {
    let down = true;
    await page.route('**/data/heat.json', (r) => (down ? r.abort() : r.continue()));
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await type(page, both[0]);
    await page.locator('[data-testid=note]', { hasText: /could not be loaded/ }).waitFor({ state: 'visible' })
      .catch(() => fail('a note that the records could not be loaded', 'none'));
    down = false;
    await type(page, `${both[0]}, ${both[1]} ${both[2]}`);
    await page.locator('[data-testid=verdict]').waitFor({ state: 'visible' })
      .catch(() => fail('the answer on the next press, once the connection is back', 'still no answer'));
  } finally { await browser.close(); }
};

const [tall, short, secs] = await Promise.all([words(844), words(664), slow(), never(), again()]);
for (const [n, h] of [[tall, 844], [short, 664]]) if (n > 60) fail(`60 words or fewer at 390 x ${h}, hint counted`, `${n} words`);
pass(`${tall} words at 390 x 844 and ${short} at 390 x 664 with the hint counted; heat answer in ${secs} s while the Bronx list hangs, repeats follow; a list that never comes is said out loud; a press after a failed load tries again`);
