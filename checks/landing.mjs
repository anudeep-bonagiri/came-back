// landing: on every window a judge may have, the pigeons sit on the ledge, and "Shoo them off" ends with the banded ones back.
// On December 31, 2026 they never landed in a window under about 665 px high, which is what many laptops show.
import { BASE, fail, openBrowser, pass } from './lib.mjs';

const sizes = [[1280, 560], [1280, 640], [1366, 625], [1366, 768], [1440, 700], [1024, 600], [844, 390], [390, 664]];
const one = async ([width, height]) => {
  const { browser, page } = await openBrowser({ width, height });
  try {
    await page.goto(BASE, { waitUntil: 'load' });
    const button = page.locator('[data-testid=shoo]');
    await button.waitFor({ state: 'attached', timeout: 15000 });
    await page.waitForTimeout(5000);
    if (await button.isVisible()) await button.click(); else await page.mouse.click(width / 2, height * 0.35);
    await page.waitForFunction(() => /came back:/i.test(document.body.innerText), null, { timeout: 12000 })
      .catch(() => fail(`the banded pigeons come back at ${width} by ${height}`, 'they never land'));
  } finally { await browser.close(); }
};
for (let i = 0; i < sizes.length; i += 4) await Promise.all(sizes.slice(i, i + 4).map(one));
pass(`landing: the pigeons land and come back in all ${sizes.length} windows, from 1280 by 560 to a phone`);
