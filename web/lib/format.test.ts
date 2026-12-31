import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROUPS, day, degrees, minutesBetween, span, whyLeftOut } from './format.ts';

test('span picks minutes, hours or days', () => {
  assert.equal(span(1), '1 minute');
  assert.equal(span(31), '31 minutes');
  assert.equal(span(369), '6.2 hours');
  assert.equal(span(60 * 40), '40 hours');
  assert.equal(span(1440 * 4), '4 days');
});

test('dates are read as written, with no time zone shift', () => {
  assert.equal(day('2026-10-04T00:40:43.000'), 'Oct 4, 2026, 12:40 AM');
  assert.equal(day('2026-10-17T19:30:05.000'), 'Oct 17, 2026, 7:30 PM');
  assert.equal(minutesBetween('2026-10-04T01:11:34.000', '2026-10-12T06:37:31.000'), 8 * 1440 + 326);
});

test('a twice-encoded degree sign is shown as a degree sign', () => {
  assert.equal(degrees('above 55\u00c3\u0082\u00c2\u00b0 F; by law'), 'above 55\u00b0 F; by law');
  assert.equal(degrees('no heat'), 'no heat');
});

test('a wording nobody sorted gets no label, and an issued violation is not called a case still going', () => {
  assert.equal(GROUPS.other, undefined);
  assert.match(GROUPS.still_going, /violation was issued/);
});

test('the reason a chain is left out fits that chain', () => {
  assert.match(whyLeftOut({ complaint_type: 'Noise - Residential', matched_by: 'bbl' }), /^Noise and parking/);
  assert.match(whyLeftOut({ complaint_type: 'Illegal Parking', matched_by: 'address' }), /^Noise and parking/);
  assert.match(whyLeftOut({ complaint_type: 'Street Condition', matched_by: 'address' }), /lot number/);
});
