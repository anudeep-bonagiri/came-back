import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROUPS, caseInWords, day, degrees, districtInWords, minutesBetween, monthsOf, span, whyLeftOut } from './format.ts';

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

test('a case in words carries both record numbers, the violation and the dates, and copes with a missing number', () => {
  const c = { first: '67160912', made: '2025-12-12T21:34:24', closed: '2025-12-15T13:19:45', second: null, made2: '2025-12-19T23:15:20',
    violation: '18530497', seen: '2025-12-23', wrote: 'PROVIDE HOT WATER', first_about: 'no hot water', second_about: 'no heat' };
  const text = caseInWords('10 EAST 28 STREET, Manhattan 10016', 'Corrected. ', c);
  assert.match(text, /^10 EAST 28 STREET, Manhattan 10016\. A \"no hot water\" complaint \(311 record 67160912\) was reported on Dec 12, 2025 and closed on Dec 15, 2025\./);
  assert.match(text, /"Corrected\." The same apartment reported "no heat" on Dec 19, 2025\. .*violation 18530497 there on Dec 23, 2025: "PROVIDE HOT WATER"\. All of this/);
  assert.doesNotMatch(text, /null|undefined/);
});

test('the last day of a window is not counted, so twelve months read as December to November', () => {
  assert.equal(monthsOf({ from: '2025-12-01', to: '2026-12-01' }), 'December 2025 to November 2026');
});

test('a district in words has its sums, its buildings and the link, and counts one as one', () => {
  const text = districtInWords(15, { closings: 3395, cases: 77, violations: 66 }, 'December 2025 to November 2026',
    [{ address: '2364 TIEBOUT AVENUE, Bronx 10458', closings: 27, cases: 10 }, { address: '1 A STREET, Bronx 10458', closings: 1, cases: 1 }], 'https://x.test/p');
  assert.match(text, /^Council District 15\. The city closed 3,395 heat or hot water complaints here as fixed or "no violation", December 2025 to November 2026\. In 77 cases /);
  assert.match(text, /2364 TIEBOUT AVENUE, Bronx 10458: 10 of 27 closings; 1 A STREET, Bronx 10458: 1 of 1 closing\. .*https:\/\/x\.test\/p$/);
});
