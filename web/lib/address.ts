// Turn what a person types into the way the city writes an address in 311 records,
// for example "1955 grand concourse, Bronx NY" -> "1955 GRAND CONCOURSE".

const WORDS: Record<string, string> = {
  ST: 'STREET', STR: 'STREET', AVE: 'AVENUE', AV: 'AVENUE', PL: 'PLACE', RD: 'ROAD',
  BLVD: 'BOULEVARD', BLV: 'BOULEVARD', DR: 'DRIVE', PKWY: 'PARKWAY', PKY: 'PARKWAY', TER: 'TERRACE', TERR: 'TERRACE',
  CT: 'COURT', LN: 'LANE', HWY: 'HIGHWAY', EXPY: 'EXPRESSWAY', SQ: 'SQUARE', PLZ: 'PLAZA', TPKE: 'TURNPIKE',
  E: 'EAST', W: 'WEST', N: 'NORTH', S: 'SOUTH',
  MT: 'MOUNT', FT: 'FORT', GUNHILL: 'GUN HILL', CLAYTONPOWELL: 'CLAYTON POWELL',
  FIRST: '1', SECOND: '2', THIRD: '3', FOURTH: '4', FIFTH: '5', SIXTH: '6', SEVENTH: '7', EIGHTH: '8',
  NINTH: '9', TENTH: '10', ELEVENTH: '11', TWELFTH: '12',
};
const WAY = /^(STREET|ST|AVENUE|AVE|AV|ROAD|RD|BOULEVARD|BLVD|PLACE|PL|PARKWAY|PKWY|DRIVE|DR|TERRACE|COURT|CT|LANE|CONCOURSE|BROADWAY)$/;
const SIDE = /^(N|S|E|W|NORTH|SOUTH|EAST|WEST)$/;

const known = new Map<string, string>();
// One spelling for each address. Both what a person types and what the city wrote go through here, because the
// city's own records spell the same street two ways (MT EDEN and MOUNT EDEN, 3 AVENUE and THIRD AVENUE).
export function normalize(text: string): string {
  const hit = known.get(text);
  if (hit != null) return hit;
  const made = write(text);
  if (known.size > 60000) known.clear();
  known.set(text, made);
  return made;
}

function write(text: string): string {
  const first = String(text || '').toUpperCase().replace(/['\u2019`]/g, '')
    // The apartment is not part of the building's address: "Apt 4B", "#4B", "Unit 12", "3rd Floor".
    .replace(/#\s*[A-Z0-9\-]+/g, ' ')
    .replace(/\b(APT|APARTMENT|UNIT|SUITE|STE)\b\.?(\s*[A-Z0-9\-]+)?/g, ' ')
    .replace(/\b\d+(ST|ND|RD|TH)? (FLOOR|FL)\b|\b(FLOOR|FL) \d+\b/g, ' ')
    .split(',').map((part) => part.trim()).filter(Boolean)[0] || '';
  const tokens = first.replace(/[^A-Z0-9\- ]+/g, ' ').split(/\s+/).filter(Boolean);
  // Drop a trailing borough, city, state or ZIP typed without a comma.
  for (;;) {
    const n = tokens.length;
    if (n > 3 && tokens[n - 2] === 'NEW' && tokens[n - 1] === 'YORK') tokens.splice(-2);
    else if (n > 3 && tokens[n - 2] === 'STATEN' && tokens[n - 1] === 'ISLAND') tokens.splice(-2);
    else if (n > 3 && tokens[n - 2] === 'THE' && tokens[n - 1] === 'BRONX') tokens.splice(-2);
    else if (n > 2 && /^(BRONX|BROOKLYN|QUEENS|MANHATTAN|NY|NYC|USA|\d{5}(-\d{4})?)$/.test(tokens[n - 1])) tokens.pop();
    else break;
  }
  // An apartment typed with no word before it: "2020 Grand Concourse 4B".
  if (tokens.length > 3 && /\d/.test(tokens[tokens.length - 1]) && WAY.test(tokens[tokens.length - 2])) tokens.pop();
  return tokens
    .map((t, i) => {
      if (i === 0) return t;
      if (/^\d+(ST|ND|RD|TH)$/.test(t)) return t.replace(/\D+$/, '');
      // "ST" before a name is Saint: 350 St Anns Avenue. After a number, or last, it is Street.
      const next = tokens[i + 1];
      if (t === 'ST' && next && !SIDE.test(next) && (i === 1 || !/^\d/.test(tokens[i - 1]))) return 'SAINT';
      return WORDS[t] ?? t;
    })
    .join(' ')
    // People the city names streets for, written five ways in its own records.
    .replace(/\b((DRIVE|DR|DOCTOR) )?(MARTIN|M) (LUTHER|L) KING( (JR|JUNIOR))?\b|\b((DRIVE|DR|DOCTOR) )?MLK( (JR|JUNIOR))?\b/, 'MARTIN LUTHER KING')
    .replace(/\bADAM (CLAYTON|C) POWELL( (JR|JUNIOR))?\b/, 'ADAM CLAYTON POWELL')
    .replace(/\bTHE GRAND CONCOURSE\b/, 'GRAND CONCOURSE');
}

// A typed number has to be the whole number: 195 is not 1955, and East 17 Street is not East 176 Street.
// Only the last word may still be half typed.
function fits(words: string[], parts: string[]): boolean {
  return words.every((w, i) => {
    const last = i === words.length - 1;
    if (/^\d/.test(w)) return parts.includes(w) || (last && parts.some((p) => p.startsWith(w)));
    return parts.some((p) => p.startsWith(w));
  });
}

const order = new Intl.Collator('en', { numeric: true });
const where = (label: string) => label.split(',').slice(1).join(' ').trim().toUpperCase();

// The borough or ZIP a person typed, if any. A list entry written as "ADDRESS, Borough ZIP" has to agree with it.
export function agrees(label: string, typed: string): boolean {
  const place = where(label);
  if (!place) return true;
  const t = typed.toUpperCase();
  const zip = /\b(1\d{4})(-\d{4})?\s*$/.exec(t)?.[1];
  if (zip && !place.includes(zip)) return false;
  const boro = /\b(BRONX|BROOKLYN|QUEENS|MANHATTAN|STATEN ISLAND)\b(?! (AV|BL|ST|RD|PL|BRIDGE|PLAZA|COURT|TER))/.exec(t)?.[1];
  return !boro || place.includes(boro);
}

// Addresses that fit what was typed, best first: the same address, then ones that start
// with it, then ones that hold every typed word.
function fitting(addresses: string[], typed: string, anywhere: boolean): string[] {
  const q = normalize(typed);
  if (q.length < 2) return [];
  const words = q.split(' ');
  // A last word still being typed may mean something else once the next word comes: "350 st" on the way
  // to "350 st anns" is Saint, not Street. Try it that way too.
  const more = normalize(`${typed.split(',')[0]} ZZZZ`).split(' ').slice(0, -1);
  const other = more.join(' ') !== q && more.length ? more : null;
  const scored: [number, string][] = [];
  for (const a of addresses) {
    if (!anywhere && !agrees(a, typed)) continue;
    const n = normalize(a);
    const parts = n.split(' ');
    if (n === q) scored.push([0, a]);
    else if (fits(words, parts)) scored.push([n.startsWith(q) ? 1 : 2, a]);
    else if (other && fits(other, parts)) scored.push([2, a]);
  }
  scored.sort((x, y) => x[0] - y[0] || order.compare(x[1], y[1]));
  return scored.map((s) => s[1]);
}

// What the list under the box offers. When the borough or ZIP a person typed leaves nothing, the street
// address is offered under the borough the city files it in: 1 Adrian Avenue is in the Bronx to the people
// who live there and in Manhattan (Marble Hill) on the city's records. Offered, never opened: see pick.
export function suggest(addresses: string[], typed: string, limit = 6): string[] {
  const here = fitting(addresses, typed, false);
  return (here.length ? here : fitting(addresses, typed, true)).slice(0, limit);
}

// The one building that may open without asking: the same address, or the only one with this exact
// house number and every typed number. Anything looser is offered in the list, never opened.
export function pick(addresses: string[], typed: string): string | null {
  const words = normalize(typed).split(' ');
  // Only addresses in the borough or ZIP that was typed. A building somewhere else is for the person to choose.
  const found = fitting(addresses, typed, false);
  const same = found.filter((a) => sameAddress(a, typed));
  // The same street address in two boroughs is offered, never guessed.
  if (same.length) return same.every((a) => where(a) === where(same[0])) ? same[0] : null;
  if (words.length < 2 || !/^\d/.test(words[0])) return null;
  const exact = found.filter((a) => {
    const parts = normalize(a).split(' ');
    return parts[0] === words[0] && words.slice(1).every((w) => !/^\d/.test(w) || parts.slice(1).includes(w));
  });
  return exact.length === 1 && found.length === 1 ? exact[0] : null;
}

export function sameAddress(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}
