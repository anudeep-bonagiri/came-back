import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalize, sameAddress, suggest } from './address.ts';

const LIST = ['1955 GRAND CONCOURSE', '1925 GRAND CONCOURSE', '35 EAST 176 STREET', '1910 UNIVERSITY AVENUE'];

test('writes a typed address the way 311 does', () => {
  assert.equal(normalize('  1955 grand concourse, Bronx, NY 10453 '), '1955 GRAND CONCOURSE');
  assert.equal(normalize('35 E 176th St'), '35 EAST 176 STREET');
  assert.equal(normalize('1910 University Ave. Bronx NY 10453'), '1910 UNIVERSITY AVENUE');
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
