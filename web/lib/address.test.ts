import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { agrees, normalize, pick, sameAddress, suggest } from './address.ts';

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

test('the Bronx list: every address opens itself, points at a file that is there, and that file has its chains and its reports filed again', () => {
  const at = (name: string) => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), 'utf8'));
  const list = at('repeats.json');
  assert.equal(list.zips.length, 25);
  const labels: string[] = list.places.map((p: [string, string, string, number, number]) => `${p[0]}, ${p[1]} ${p[2]}`);
  labels.filter((_, i) => i % 20 === 0).forEach((l) => assert.equal(pick(labels, l), l, l));
  for (const zip of list.zips) {
    const got = new Map<string, number>();
    for (const c of at(`zip/${zip}.json`).chains) if (c.address) got.set(c.address, (got.get(c.address) ?? 0) + 1);
    const said = list.places.filter((p: [string, string, string, number, number]) => p[2] === zip);
    assert.equal(said.reduce((n: number, p: [string, string, string, number]) => n + p[3], 0), [...got.values()].reduce((a, b) => a + b, 0), zip);
    // "N times filed again" on the page is every report after the first in each chain, not the number of chains.
    // One address can sit under two boroughs in one ZIP (Marble Hill), so add up by address.
    const again = new Map<string, number>();
    for (const c of at(`zip/${zip}.json`).chains) if (c.address) again.set(c.address, (again.get(c.address) ?? 0) + c.steps.length - 1);
    const told = new Map<string, number>();
    for (const p of said) told.set(p[0], (told.get(p[0]) ?? 0) + p[4]);
    assert.deepEqual([...told].sort(), [...again].sort(), zip);
  }
});

test('everyday spellings land on the city\'s spelling, whichever way the city wrote it', () => {
  const list = ['3055 3 AVENUE, Bronx 10451', '4615 THIRD AVENUE, Bronx 10458', '217 EAST MT EDEN AVENUE, Bronx 10457',
    '56 EAST MOUNT EDEN AVENUE, Bronx 10452', '350 ST ANNS AVENUE, Bronx 10454', "820 SAINT ANN'S AVENUE, Bronx 10456",
    '1345 DR M L KING JR BOULEVARD, Bronx 10452', '1001 DR MARTIN L KING BOULEVARD, Bronx 10452',
    '1466 EAST GUNHILL ROAD, Bronx 10469', '1450 EAST GUN HILL ROAD, Bronx 10469', '2020 GRAND CONCOURSE, Bronx 10457',
    '2021 THE GRAND CONCOURSE, Bronx 10453', '35 EAST 176 STREET, Bronx 10453', '10 FT WASHINGTON AVENUE, Manhattan 10032'];
  const opens: [string, number][] = [
    ['3055 third avenue', 0], ['3055 3rd Ave, Bronx NY', 0], ['4615 3 ave', 1], ['4615 Third Avenue', 1],
    ['217 east mount eden ave', 2], ['217 E Mt. Eden Avenue', 2], ['56 e mt eden ave', 3],
    ['350 saint anns avenue', 4], ["350 St. Ann's Ave, the Bronx", 4], ['820 st anns avenue', 5],
    ['1345 dr martin luther king jr blvd', 6], ['1345 MLK Blvd', 6], ['1001 Martin Luther King Jr Boulevard', 7],
    ['1466 E Gun Hill Rd', 8], ['1450 east gunhill road', 9],
    ['2020 Grand Concourse Apt 4B', 10], ['2020 Grand Concourse #4B', 10], ['2020 grand concourse 4B the Bronx', 10],
    ['2020 Grand Concourse, Apartment 12, Bronx NY 10457', 10], ['2020 Grand Concourse Unit 3 Bronx', 10],
    ['2021 grand concourse', 11], ['35 E 176th St 3rd Floor', 12], ['10 fort washington ave', 13],
  ];
  for (const [typed, i] of opens) assert.equal(pick(list, typed), list[i], typed);
  // Still strict about the number, and a street is still a street.
  assert.equal(pick(list, '305 third avenue'), null);
  assert.equal(pick(list, '2020 Grand Concourse Apt 4B, Queens'), null);
  assert.equal(normalize('35 E 176 St'), '35 EAST 176 STREET');
  assert.equal(normalize('100 Main St East'), '100 MAIN STREET EAST');
  // Half typed, "350 st" may still be Saint Anns.
  assert.ok(suggest(list, '350 st').includes(list[4]));
});

test('two spellings of one building in the page\'s data are one building', () => {
  const at = (name: string) => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), 'utf8'));
  const labels: string[] = at('repeats.json').places.map((p: [string, string, string, number, number]) => `${p[0]}, ${p[1]} ${p[2]}`);
  for (const [typed, city] of [['3055 third avenue', '3055 3 AVENUE'], ['350 saint anns avenue', '350 ST ANNS AVENUE'],
    ['2020 Grand Concourse Apt 4B', '2020 GRAND CONCOURSE'], ['1466 E Gun Hill Rd', '1466 EAST GUNHILL ROAD']]) {
    const got = pick(labels, typed);
    assert.ok(got && sameAddress(got, city), `${typed} opened ${got}`);
  }
});

test('a wrong borough or ZIP still offers the building, and never opens it', () => {
  const list = ['1 ADRIAN AVENUE, Manhattan 10463', '10 MIDWOOD STREET, Brooklyn 11225', '100 BROADWAY, Brooklyn 11249', '100 BROADWAY, Manhattan 10005'];
  // Marble Hill: in the Bronx to the people who live there, Manhattan on the city's records.
  for (const typed of ['1 Adrian Avenue, Bronx', '1 adrian avenue, bronx, ny 10463', '1 Adrian Ave Bronx NY', '1 Adrian Avenue, 10471']) {
    assert.deepEqual(suggest(list, typed), [list[0]], typed);
    assert.equal(pick(list, typed), null, typed);
    assert.equal(agrees(list[0], typed), false, typed);
  }
  assert.equal(pick(list, '1 Adrian Avenue'), list[0]);
  assert.equal(pick(list, '1 Adrian Avenue, Manhattan'), list[0]);
  assert.equal(pick(list, '1 Adrian Avenue, 10463'), list[0]);
  assert.deepEqual(suggest(list, '10 Midwood Street, Queens'), [list[1]]);
  assert.equal(pick(list, '10 Midwood Street, Queens'), null);
  // A borough that does hold the address wins over the fallback.
  assert.deepEqual(suggest(list, '100 Broadway, Brooklyn'), [list[2]]);
  assert.deepEqual(suggest(list, '100 Broadway, Queens'), [list[2], list[3]]);
  assert.equal(pick(list, '100 Broadway, Queens'), null);
  assert.deepEqual(suggest(list, 'zzzz qqqq 99999, Bronx'), []);
});
