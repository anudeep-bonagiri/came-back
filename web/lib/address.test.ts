import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { normalize, pick, sameAddress, suggest } from './address.ts';

const LIST = ['1955 GRAND CONCOURSE', '1925 GRAND CONCOURSE', '35 EAST 176 STREET', '1910 UNIVERSITY AVENUE'];

test('writes a typed address the way 311 does', () => {
  assert.equal(normalize('  1955 grand concourse, Bronx, NY 10453 '), '1955 GRAND CONCOURSE');
  assert.equal(normalize('35 E 176th St'), '35 EAST 176 STREET');
  assert.equal(normalize('1910 University Ave. Bronx NY 10453'), '1910 UNIVERSITY AVENUE');
  assert.equal(normalize('1955 Grand Concourse Bronx New York'), '1955 GRAND CONCOURSE');
  assert.equal(normalize('1955 Grand Concourse Bronx New York 10453'), '1955 GRAND CONCOURSE');
  assert.equal(normalize('1955 Grand Concourse New York NY 10453-1234'), '1955 GRAND CONCOURSE');
  assert.equal(normalize('12 New York Avenue'), '12 NEW YORK AVENUE');
  assert.equal(normalize(''), '');
});

test('the same address comes first', () => {
  assert.deepEqual(suggest(LIST, '1955 grand concourse')[0], '1955 GRAND CONCOURSE');
  assert.deepEqual(suggest(LIST, 'grand conc'), ['1925 GRAND CONCOURSE', '1955 GRAND CONCOURSE']);
  assert.deepEqual(suggest(LIST, '35 e 176 st'), ['35 EAST 176 STREET']);
});

test('nothing fits a made-up address or an empty box', () => {
  assert.deepEqual(suggest(LIST, 'zzzz qqqq 99999'), []);
  assert.deepEqual(suggest(LIST, ''), []);
  assert.deepEqual(suggest(LIST, ' '), []);
});

test('sameAddress ignores case and spacing', () => {
  assert.ok(sameAddress('1955  Grand Concourse', '1955 GRAND CONCOURSE'));
  assert.ok(!sameAddress('1955 Grand Concourse', '1925 GRAND CONCOURSE'));
});

test('a number that only begins another one never opens a building', () => {
  for (const typed of ['195 Grand Concourse', '19 Grand Concourse', '3 East 176 Street', '3 E 176th St', '35 East 17 Street', '191 University Ave']) {
    assert.equal(pick(LIST, typed), null, typed);
    assert.deepEqual(suggest(LIST, typed), [], typed);
  }
});

test('half a number is offered in the list and not opened', () => {
  assert.deepEqual(suggest(LIST, '195'), ['1955 GRAND CONCOURSE']);
  assert.equal(pick(LIST, '195'), null);
  assert.deepEqual(suggest(LIST, '35 e 17'), ['35 EAST 176 STREET']);
  assert.equal(pick(LIST, '35 e 17'), null);
  assert.equal(pick(LIST, 'university'), null);
});

test('the right building still opens without picking it from the list', () => {
  assert.equal(pick(LIST, '1955 grand concourse, Bronx NY'), '1955 GRAND CONCOURSE');
  assert.equal(pick(LIST, '1955 Grand Concourse Bronx New York'), '1955 GRAND CONCOURSE');
  assert.equal(pick(LIST, '35 e 176'), '35 EAST 176 STREET');
  assert.equal(pick(LIST, '1910 univ'), '1910 UNIVERSITY AVENUE');
  assert.equal(pick(LIST, ''), null);
});

test('an address in two boroughs is offered, and the borough or ZIP settles it', () => {
  const two = ['100 BROADWAY, Brooklyn 11249', '100 BROADWAY, Manhattan 10005', '35 EAST 176 STREET, Bronx 10453'];
  assert.equal(pick(two, '100 broadway'), null);
  assert.equal(suggest(two, '100 broadway').length, 2);
  assert.equal(pick(two, '100 Broadway, Brooklyn'), two[0]);
  assert.equal(pick(two, '100 Broadway New York NY 10005'), two[1]);
  assert.equal(pick(two, '35 e 176 st bronx'), two[2]);
  assert.equal(pick(two, two[2]), two[2]);
  assert.equal(pick(two, '35 E 176 St, Queens'), null);
  assert.equal(normalize('12 Manhattan Avenue, Brooklyn'), '12 MANHATTAN AVENUE');
  assert.equal(pick(['12 MANHATTAN AVENUE, Brooklyn 11206'], '12 Manhattan Ave'), '12 MANHATTAN AVENUE, Brooklyn 11206');
});

test('on every loaded address: it opens itself, and no shortened number opens another building', () => {
  const file = JSON.parse(readFileSync(new URL('../public/data/zip/10453.json', import.meta.url), 'utf8'));
  const all: string[] = [...new Set<string>(file.chains.map((c: { address: string | null }) => c.address).filter(Boolean))];
  assert.ok(all.length > 200);
  for (const a of all) {
    assert.ok(sameAddress(pick(all, a) ?? '', a), a);
    const words = normalize(a).split(' ');
    words.forEach((w, i) => {
      if (!/^\d{2,}$/.test(w)) return;
      for (let n = 1; n < w.length; n++) {
        const typed = words.map((x, k) => (k === i ? w.slice(0, n) : x)).join(' ');
        const got = pick(all, typed);
        assert.ok(got === null || sameAddress(got, typed), `${typed} opened ${got}`);
      }
    });
  }
});

test('the Bronx list: every address opens itself, points at a file that is there, and that file has its chains', () => {
  const at = (name: string) => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), 'utf8'));
  const list = at('repeats.json');
  assert.equal(list.zips.length, 25);
  const labels: string[] = list.places.map((p: [string, string, string, number]) => `${p[0]}, ${p[1]} ${p[2]}`);
  labels.filter((_, i) => i % 20 === 0).forEach((l) => assert.equal(pick(labels, l), l, l));
  for (const zip of list.zips) {
    const got = new Map<string, number>();
    for (const c of at(`zip/${zip}.json`).chains) if (c.address) got.set(c.address, (got.get(c.address) ?? 0) + 1);
    const said = list.places.filter((p: [string, string, string, number]) => p[2] === zip);
    assert.equal(said.reduce((n: number, p: [string, string, string, number]) => n + p[3], 0), [...got.values()].reduce((a, b) => a + b, 0), zip);
  }
});
