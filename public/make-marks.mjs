// Bold and italic words in an instruction card's block: each a list of [start, end) ranges into the
// block's text (a list's: its lines joined by "\n"), kept sorted, apart, and never empty.

/** Ranges sorted, the overlapping and touching ones joined, the empty ones dropped. */
export function tidy(ranges) {
  const out = [];
  for (const [a, b] of [...ranges].filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Whether every letter of [a, b) is in the ranges. */
export const covers = (ranges, a, b) => b > a && tidy(ranges).some(([x, y]) => x <= a && y >= b);

/** [a, b) added to the ranges, or taken out of them if they cover it already. */
export function toggle(ranges, a, b) {
  if (!covers(ranges, a, b)) return tidy([...ranges, [a, b]]);
  return tidy(ranges.flatMap(([x, y]) => [[x, Math.min(y, a)], [Math.max(x, b), y]]));
}

/** The ranges after the text changed from `before` to `after` (one stretch replaced, as typing,
 *  pasting or deleting does): letters keep their style; typed letters inside a range join it. */
export function follow(ranges, before, after) {
  if (!ranges?.length || before === after) return ranges ?? [];
  let p = 0;
  while (p < before.length && p < after.length && before[p] === after[p]) p++;
  let s = 0;
  while (s < before.length - p && s < after.length - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
  const oldEnd = before.length - s, d = after.length - before.length;
  // A range's start before the change stays, after it moves; an end the same, but an end where the
  // letters were typed stays (letters typed just after bold words aren't bold), and a start there moves.
  const start = (i) => (i < p ? i : i >= oldEnd ? i + d : p);
  const end = (i) => (i <= p ? i : i >= oldEnd ? i + d : p);
  return tidy(ranges.map(([a, b]) => [start(a), end(b)]));
}

/** The ranges once lines are taken out of a list (keep[k]: line k stays). */
export function dropLines(ranges, lines, keep) {
  if (!ranges?.length) return [];
  const map = [];
  let from = 0, to = 0;
  lines.forEach((t, k) => {
    for (let j = 0; j <= t.length; j++) map[from + j] = keep[k] ? to + j : to;
    from += t.length + 1;
    if (keep[k]) to += t.length + 1;
  });
  const len = Math.max(0, to - 1), at = (i) => Math.min(len, map[Math.min(i, map.length - 1)] ?? len);
  return tidy(ranges.map(([a, b]) => [at(a), at(b)]));
}
