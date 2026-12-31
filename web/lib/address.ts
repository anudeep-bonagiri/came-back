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
  // Drop a trailing borough, state or ZIP typed without a comma.
  while (tokens.length > 2 && /^(BRONX|NY|NYC|\d{5})$/.test(tokens[tokens.length - 1])) tokens.pop();
  return tokens
    .map((t, i) => {
      if (i > 0 && /^\d+(ST|ND|RD|TH)$/.test(t)) return t.replace(/\D+$/, '');
      return i > 0 && WORDS[t] ? WORDS[t] : t;
    })
    .join(' ');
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
    else if (n.startsWith(q)) scored.push([1, a]);
    else {
      const parts = n.split(' ');
      if (words.every((w) => parts.some((p) => p.startsWith(w)))) scored.push([2, a]);
    }
  }
  scored.sort((x, y) => x[0] - y[0] || x[1].localeCompare(y[1], 'en', { numeric: true }));
  return scored.slice(0, limit).map((s) => s[1]);
}

export function sameAddress(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}
