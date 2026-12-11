/** Picks the right film or series out of a metadata search result (Cinemeta, TMDB). */

// apostrophes are dropped, not spaced: FTP folders write "Devils" where the databases have "Devil's"
export const normName = (s: string) => s.toLowerCase().normalize('NFKD').replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** share of words the two names have in common (0…1) */
function overlap(a: string, b: string) {
  const A = new Set(a.split(' ').filter(Boolean));
  const B = new Set(b.split(' ').filter(Boolean));
  if (!A.size || !B.size) return 0;
  let same = 0;
  for (const w of A) if (B.has(w)) same++;
  return same / Math.max(A.size, B.size);
}

/**
 * The name has to match on its own: a matching year alone never picks a different film
 * ("Jeevan Bheema Yojana" must not become "Jeevan Ya Bheema Con?").
 * strictYear: a clearly different year rejects the match (films). Off for series, where our
 * year is a season's year and theirs is the year the series first aired.
 */
export function pickMatch<T>(list: T[], q: string, year: number | undefined, read: (m: T) => { name: string; year?: number }, strictYear = true): T | undefined {
  const nq = normName(q);
  let best: T | undefined;
  let bestScore = -1;
  for (const m of list.slice(0, 12)) {
    const r = read(m);
    const n = normName(r.name);
    const ov = overlap(n, nq);
    const name = n === nq ? 10 : (n.startsWith(nq + ' ') || nq.startsWith(n + ' ')) && ov >= 0.5 ? 5 : ov >= 0.75 ? 4 : 0;
    if (!name) continue;
    let score = name;
    if (year && r.year) score += r.year === year ? 6 : Math.abs(r.year - year) === 1 ? 3 : strictYear ? -8 : 0;
    if (score > bestScore) (best = m), (bestScore = score);
  }
  return bestScore >= 4 ? best : undefined;
}
