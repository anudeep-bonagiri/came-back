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
