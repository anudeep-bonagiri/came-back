// Plain words for times and gaps. The city's timestamps carry no time zone: they are New York
// wall-clock times, so they are read as written and never shifted.

const plural = (n: number, unit: string) => `${n.toLocaleString('en-US')} ${unit}${n === 1 ? '' : 's'}`;
const one = (n: number) => Math.round(n * 10) / 10;

// Minutes from report to close, as "31 minutes", "6.2 hours" or "4.5 days".
export function span(minutes: number): string {
  if (minutes < 90) return plural(Math.round(minutes), 'minute');
  if (minutes < 48 * 60) return plural(one(minutes / 60), 'hour');
  return plural(one(minutes / 1440), 'day');
}

export function stamp(text: string): number {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(text || '');
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : NaN;
}

export function minutesBetween(from: string, to: string): number {
  return (stamp(to) - stamp(from)) / 60000;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-10-04T00:40:43.000" -> "Oct 4, 2026, 12:40 AM"
export function day(text: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(text || '');
  if (!m) return 'date not given';
  const h = +m[4];
  return `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}, ${h % 12 || 12}:${m[5]} ${h < 12 ? 'AM' : 'PM'}`;
}

// What the closing words say, in short. A wording no rule knows ("other") gets no label: the words themselves are shown.
export const GROUPS: Record<string, string> = {
  says_fixed: 'says it was fixed',
  did_not_observe: 'says no problem was seen',
  no_action: 'says no action was taken',
  passed_on: 'passed it to another agency',
  still_going: 'says a violation was issued or the case goes on',
  work_scheduled: 'says work is scheduled',
};

// Some city records carry a degree sign that was encoded twice and reads as "55\u00c3\u0082\u00c2\u00b0 F".
// Show the degree sign. Nothing else in the agency's words is touched.
export function degrees(text: string): string {
  return text.replace(/\u00c3\u0082\u00c2\u00b0|\u00c2\u00b0/g, '\u00b0');
}

// Why a chain is not in the main count. The same rule as NOT_HEADLINE in pipeline/chains.py, or no lot number.
export function whyLeftOut(c: { complaint_type: string; matched_by: string }): string {
  return /^(noise|illegal parking|blocked driveway)/i.test(c.complaint_type)
    ? 'Noise and parking reports are new events, so this chain stays out of the main count.'
    : 'Only chains matched by lot number go in the main count, so this one stays out of it.';
}

// One case in plain sentences, with the city's record numbers, for a tenant to read out to 311 or send to a council office.
// The violation's words come without the apartment number, as on the page.
export function caseInWords(where: string, said: string, c: { first: string | null; made: string; closed: string; second: string | null; made2: string;
  violation: string; seen: string; wrote: string; first_about: string; second_about: string }): string {
  const on = (t: string) => day(t.includes('T') ? t : `${t}T00:00`).split(',').slice(0, 2).join(',');
  const rec = (k: string | null) => (k ? ` (311 record ${k})` : '');
  return `${where}. A "${c.first_about}" complaint${rec(c.first)} was reported on ${on(c.made)} and closed on ${on(c.closed)}. `
    + `The city's closing words: "${degrees(said).trim()}" The same apartment reported "${c.second_about}" on ${on(c.made2)}${rec(c.second)}. `
    + `The city's inspector wrote violation ${c.violation} there on ${on(c.seen)}: "${c.wrote.trim()}". `
    + 'All of this is on NYC Open Data, in HPD Complaints and Problems (ygpa-z7cr) and HPD Violations (wvxf-dwi5).';
}

// One council district's list in plain sentences, for an office to paste into a note or a message to the housing department.
export function districtInWords(district: number, sums: { closings: number; cases: number; violations: number }, months: string,
  top: { address: string; closings: number; cases: number }[], link: string): string {
  const some = (n: number, one: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : `${one}s`}`;
  const rows = top.map((b) => `${b.address}: ${b.cases} of ${some(b.closings, 'closing')}`).join('; ');
  return `Council District ${district}. The city closed ${some(sums.closings, 'heat or hot water complaint')} here as fixed or "no violation", ${months}. `
    + `In ${some(sums.cases, 'case')} the same apartment complained again within 7 days and an inspector wrote a violation (${some(sums.violations, 'violation')} in all). `
    + `Buildings with the most: ${rows}. From NYC Open Data, HPD files ygpa-z7cr and wvxf-dwi5. Look up any of them: ${link}`;
}

// "2025-12-01" up to "2026-12-01" (not included) -> "December 2025 to November 2026"
export function monthsOf(window: { from: string; to: string }): string {
  const say = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `${say(Date.parse(window.from))} to ${say(Date.parse(window.to) - 86400000)}`;
}
