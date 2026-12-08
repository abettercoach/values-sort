// A value's word on its card. Nothing marks which text is the word: a text item that reads as the
// word (case and spaces aside) is the word, and text items in a row that read as the word together
// are its parts (adapt + ability). Renaming the value rewrites those, each in its own case, and
// cuts a split word at the same letters. Any other text is the design's own and stays.

const norm = (s) => s.toLowerCase().replace(/\s+/g, "");

/** The card's text items, in drawing order. */
function texts(card) {
  const out = [];
  const walk = (o) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === "object") {
      if (o.type === "text" && typeof o.text === "string") out.push(o);
      if (Array.isArray(o.items)) walk(o.items);
    }
  };
  walk(card?.items);
  return out;
}

/** Where `word` shows on the card: runs of text items that read as it, each a list of items. */
export function wordRuns(card, word) {
  const w = norm(word), items = texts(card), runs = [];
  if (!w) return runs;
  for (let i = 0; i < items.length; i++) {
    let joined = "";
    for (let j = i; j < items.length; j++) {
      const part = norm(items[j].text);
      if (!part) break;
      joined += part;
      if (!w.startsWith(joined)) break;
      if (joined === w) { runs.push(items.slice(i, j + 1)); i = j; break; }
    }
  }
  return runs;
}

/** `to` in the case `like` is written in: CAPS, lower, or Capitalised; otherwise as typed. */
function inCase(to, like) {
  const letters = like.replace(/[^\p{L}]/gu, "");
  if (!letters) return to;
  if (letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return to.toUpperCase();
  if (letters === letters.toLowerCase()) return to.toLowerCase();
  const first = letters[0], rest = letters.slice(1);
  if (first === first.toUpperCase() && rest === rest.toLowerCase()) return to.charAt(0).toUpperCase() + to.slice(1).toLowerCase();
  return to;
}

/** The card with `from` renamed to `to` wherever it shows, and whether it showed at all. A copy:
 *  the card passed in is left as it is (so a rename can always start again from the card before it). */
export function renameOnCard(card, from, to) {
  const copy = structuredClone(card);
  const runs = wordRuns(copy, from);
  const word = to.replace(/\s+/g, " ").trim();
  for (const run of runs) {
    if (run.length === 1) { run[0].text = inCase(word, run[0].text); continue; }
    // A split word: cut the new word at the same letters (spaces don't count), the last part takes the rest.
    const letters = [...word], at = [];
    let seen = 0;
    for (const item of run.slice(0, -1)) { seen += norm(item.text).length; at.push(seen); }
    const cutAt = (n) => { // the index in `letters` after n non-space letters
      let k = 0, i = 0;
      while (i < letters.length && k < n) { if (!/\s/.test(letters[i])) k++; i++; }
      return i;
    };
    let start = 0;
    run.forEach((item, i) => {
      const end = i < run.length - 1 ? Math.max(start, cutAt(at[i])) : letters.length;
      item.text = inCase(letters.slice(start, end).join("").trim(), item.text);
      start = end;
    });
  }
  return { card: copy, follows: runs.length > 0 };
}
