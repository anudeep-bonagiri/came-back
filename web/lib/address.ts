// Turn what a person types into the way the city writes an address in 311 records,
// for example "1955 grand concourse, Bronx NY" -> "1955 GRAND CONCOURSE".

const WORDS: Record<string, string> = {
  ST: 'STREET', STR: 'STREET', AVE: 'AVENUE', AV: 'AVENUE', PL: 'PLACE', RD: 'ROAD',
  BLVD: 'BOULEVARD', DR: 'DRIVE', PKWY: 'PARKWAY', TER: 'TERRACE', TERR: 'TERRACE', CT: 'COURT',
  E: 'EAST', W: 'WEST', N: 'NORTH', S: 'SOUTH',
};

export function normalize(text: string): string {
  const first = String(text || '').toUpperCase().split(',')[0];
  const tokens = first.replace(/[^A-Z0-9\- ]+/g, ' ').split(/\s+/).filter(Boolean);
  // Drop a trailing borough, city, state or ZIP typed without a comma.
  for (;;) {
    const n = tokens.length;
    if (n > 3 && tokens[n - 2] === 'NEW' && tokens[n - 1] === 'YORK') tokens.splice(-2);
    else if (n > 2 && /^(BRONX|NY|NYC|USA|\d{5}(-\d{4})?)$/.test(tokens[n - 1])) tokens.pop();
    else break;
  }
  return tokens
    .map((t, i) => {
      if (i > 0 && /^\d+(ST|ND|RD|TH)$/.test(t)) return t.replace(/\D+$/, '');
      return i > 0 && WORDS[t] ? WORDS[t] : t;
    })
    .join(' ');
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

// Addresses that fit what was typed, best first: the same address, then ones that start
// with it, then ones that hold every typed word.
export function suggest(addresses: string[], typed: string, limit = 6): string[] {
  const q = normalize(typed);
  if (q.length < 2) return [];
  const words = q.split(' ');
  const scored: [number, string][] = [];
  for (const a of addresses) {
    const n = normalize(a);
    if (n === q) scored.push([0, a]);
    else if (fits(words, n.split(' '))) scored.push([n.startsWith(q) ? 1 : 2, a]);
  }
  scored.sort((x, y) => x[0] - y[0] || x[1].localeCompare(y[1], 'en', { numeric: true }));
  return scored.slice(0, limit).map((s) => s[1]);
}

// The one building that may open without asking: the same address, or the only one with this exact
// house number and every typed number. Anything looser is offered in the list, never opened.
export function pick(addresses: string[], typed: string): string | null {
  const words = normalize(typed).split(' ');
  const found = suggest(addresses, typed, addresses.length);
  if (found.length && sameAddress(found[0], typed)) return found[0];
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
