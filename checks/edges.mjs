// edges: what a judge tries next, on a phone 390 px wide: nothing typed, a wrong address,
// the data not loading, the same search twice. The page must answer each in plain words.
import { BASE, DEMO_ZIP, fail, getJson, openBrowser, pass, pickDemoChain, search, squash } from './lib.mjs';

const zipFile = await getJson(`/data/zip/${DEMO_ZIP}.json`);
const chain = pickDemoChain(zipFile);
if (!chain) fail(`a headline chain with three or more reports in /data/zip/${DEMO_ZIP}.json`, 'none');

const { browser, page } = await openBrowser({ width: 390, height: 844 });
const body = async () => squash(await page.locator('body').innerText());
const note = page.locator('[data-testid=note]');
const cards = page.locator('[data-testid=chain]');
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

try {
  // 1. First phone screen: 60 words at most, one main button, nothing wider than the screen.
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const words = await page.evaluate(() => {
    const seen = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.height && r.top < innerHeight && r.bottom > 0 && st.visibility !== 'hidden' && st.display !== 'none') seen.push(n.textContent);
    }
    return seen.join(' ').split(/\s+/).filter(Boolean).length;
  });
  if (words > 60) fail('60 words or fewer on the first phone screen', `${words} words`);
  const mains = await page.locator('[data-testid=go]:visible').count();
  if (mains !== 1) fail('one main button', `${mains}`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 1) fail('no sideways scroll at 390 px', `${wide} px too wide`);

  // 2. Nothing typed.
  await page.locator('[data-testid=go]').click();
  await note.first().waitFor({ state: 'visible' }).catch(async () => fail('a plain note when nothing is typed', (await body()).slice(0, 120)));
  if ((await cards.count()) > 0) fail('no chains when nothing is typed', `${await cards.count()} chains`);

  // 3. The wrong thing.
  await search(page, 'zzzz qqqq 99999');
  await page.waitForTimeout(1500);
  if (!(await note.first().isVisible()) || (await cards.count()) > 0) fail('a plain note and no chains for an address that does not exist', (await body()).slice(0, 120));

  // 4. The real address, twice in a row: same chains, not doubled.
  await search(page, squash(chain.address));
  await cards.first().waitFor({ state: 'visible' }).catch(async () => fail(`chains for "${squash(chain.address)}" on a phone`, (await body()).slice(0, 120)));
  const once = await cards.count();
  await search(page, squash(chain.address));
  await page.waitForTimeout(1500);
  const twice = await cards.count();
  if (once !== twice) fail('the same chains after searching twice', `${once} then ${twice}`);
  const text = await body();
  if (/not fixed|unfixed|ignored|lied/i.test(text)) fail('the page says "closed, then reported again" and never accuses', text.match(/not fixed|unfixed|ignored|lied/i)[0]);
  if ((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) > 1) fail('no sideways scroll with a chain open', 'page wider than 390 px');

  // 5. Closures under 10 minutes carry their own flag, where the data has one at this address.
  const quick = (zipFile.chains || []).filter((c) => squash(c.address) === squash(chain.address))
    .flatMap((c) => c.steps).filter((s) => s.minutes_to_close != null && s.minutes_to_close < 10).length;
  const flags = await page.locator('[data-testid=quick-close]').count();
  if (quick > 0 && flags === 0) fail(`a flag on closures under 10 minutes (${quick} at this address)`, 'no flag');

  // 6. Data and address lookup down: a plain note, not a blank or broken page.
  await page.route(/\/data\/|geosearch|planninglabs|cityofnewyork/, (r) => r.abort());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await search(page, squash(chain.address)).catch(() => {});
  await page.waitForTimeout(2500);
  if (!(await note.first().isVisible().catch(() => false))) fail('a plain note when the data cannot load', (await body()).slice(0, 120) || 'blank page');
  if (errors.length) fail('no script errors', errors[0]);

  pass(`390 px: ${words} words on the first screen, one button, empty and wrong input answered, ${once} chains shown the same twice, ${flags} quick-close flags, data-down note shown`);
} finally {
  await browser.close();
}
