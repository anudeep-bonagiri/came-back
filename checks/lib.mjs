// Shared helpers for the checks. Each check prints one line and exits 0 only when its goal is met.
import { createRequire } from 'node:module';

export const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
export const DEMO_ZIP = '10453';
export const CLAIMED = ['says_fixed', 'did_not_observe'];
export const NOT_HEADLINE = /^(noise|illegal parking|blocked driveway)/i;
export const DAY = 86400000;

export function fail(expected, saw) {
  console.log(`FAIL expected: ${expected} | saw: ${String(saw).replace(/\s+/g, ' ').slice(0, 300)}`);
  process.exit(1);
}

export function pass(line) {
  console.log(`PASS ${line}`);
  process.exit(0);
}

export const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// One read from NYC Open Data (Socrata). No key needed. A token is sent only if one is set.
export async function soda(dataset, params) {
  const url = new URL(`https://data.cityofnewyork.us/resource/${dataset}.json`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers = process.env.SOCRATA_APP_TOKEN ? { 'X-App-Token': process.env.SOCRATA_APP_TOKEN } : {};
  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(40000) });
  } catch (e) {
    fail('NYC Open Data answers', `no answer from ${dataset}: ${e.message}`);
  }
  if (!res.ok) fail('NYC Open Data answers 200', `${dataset} answered ${res.status}`);
  return res.json();
}

export async function getJson(path) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(15000) });
  } catch (e) {
    fail(`${BASE}${path} is served`, `no page at ${BASE} (${e.cause?.code || e.message})`);
  }
  if (!res.ok) fail(`${BASE}${path} answers 200`, `status ${res.status}`);
  try {
    return await res.json();
  } catch {
    fail(`${BASE}${path} is JSON`, 'not JSON');
  }
}

export async function openBrowser(viewport) {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    ({ chromium } = require(process.env.PLAYWRIGHT || 'playwright'));
  } catch {
    fail('Playwright can be loaded', 'set PLAYWRIGHT to a playwright folder, or install it in this project');
  }
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: viewport || { width: 1280, height: 800 } });
  page.setDefaultTimeout(10000);
  return { browser, page };
}

// Type an address the way a stranger would: into the one text box, then take the first
// suggestion if a list opens, otherwise press the main button.
export async function search(page, text) {
  const box = page.getByRole('textbox').or(page.getByRole('combobox')).first();
  await box.fill(text);
  const option = page.getByRole('option').first();
  try {
    await option.waitFor({ state: 'visible', timeout: 2500 });
    await option.click();
  } catch {
    await page.locator('[data-testid=go]').click();
  }
}

// The chain a judge should see first: a headline chain in the demo ZIP with the most reports.
export function pickDemoChain(zipFile) {
  const chains = (zipFile.chains || []).filter((c) => c.headline && c.address && c.steps?.length >= 3);
  chains.sort((a, b) => b.steps.length - a.steps.length);
  return chains[0];
}
