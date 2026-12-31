// stranger: a fresh clone in a temporary folder, with no keys, runs the first sh block of the
// README. That block must install, run the one-ZIP path and run the tests.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fail, pass, squash } from './lib.mjs';

const dir = mkdtempSync(join(tmpdir(), 'cameback-stranger-'));
const done = (fn, a, b) => { rmSync(dir, { recursive: true, force: true }); fn(a, b); };

const clone = spawnSync('git', ['clone', '--quiet', '.', dir], { encoding: 'utf8' });
if (clone.status !== 0) done(fail, 'the repo clones', squash(clone.stderr).slice(0, 160));
if (!existsSync(join(dir, 'README.md'))) done(fail, 'README.md in a fresh clone', 'no README.md (nothing committed yet?)');

const readme = readFileSync(join(dir, 'README.md'), 'utf8');
const block = readme.match(/```(?:sh|bash|shell)\n([\s\S]*?)```/);
if (!block) done(fail, 'a sh block in the README that installs, runs one ZIP and runs the tests', 'no sh block in README.md');

const env = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'en_US.UTF-8' }; // no keys
const started = Date.now();
const run = spawnSync('sh', ['-e', '-c', block[1]], { cwd: dir, env, encoding: 'utf8', timeout: 80000 });
const secs = ((Date.now() - started) / 1000).toFixed(0);
const out = `${run.stdout}\n${run.stderr}`;
if (run.status !== 0) done(fail, 'the README block exits 0 inside 80 s with no keys', `exit ${run.status} ${run.signal || ''} after ${secs} s: ${squash(out).slice(-200)}`);
const chains = out.match(/(\d+) chains/);
if (!chains || Number(chains[1]) < 1) done(fail, 'the run prints "N chains" with N above 0', squash(out).slice(-200));
const tests = out.match(/(\d+) passed/);
if (!tests || Number(tests[1]) < 1 || /\d+ failed/.test(out)) done(fail, 'the tests print "N passed" and none failed', squash(out).slice(-200));

done(pass, `fresh clone ran the README block in ${secs} s with no keys: ${chains[1]} chains, ${tests[1]} tests passed`);
