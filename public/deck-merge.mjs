// Merging two people's changes to the same deck (the maker, edited together): what changed on one
// side since the version both started from is kept; where both changed the same thing, `mine` wins.
// Works on any JSON. Lists of objects with an `id` (a deck's values) merge item by item, so one person
// rewording a value while another adds one keeps both; any other list changes as a whole.
// Browser and Node.

const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const byId = (a) => Array.isArray(a) && a.every((x) => isObj(x) && typeof x.id === "string");

/** Deep equality of JSON values. */
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isObj(a)) {
    if (!isObj(b)) return false;
    const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
  }
  return false;
}

/** The three-way merge: `base` is what both started from, `mine` and `theirs` what each made of it. */
export function merge3(base, mine, theirs) {
  if (same(mine, theirs) || same(theirs, base)) return mine;
  if (same(mine, base)) return theirs;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {}, out = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const v = merge3(b[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (byId(mine) && byId(theirs)) return mergeList(byId(base) ? base : [], mine, theirs);
  return mine;
}

function mergeList(base, mine, theirs) {
  const B = new Map(base.map((x) => [x.id, x])), M = new Map(mine.map((x) => [x.id, x])), T = new Map(theirs.map((x) => [x.id, x]));
  // Taken out on either side: gone. Added on either side: in.
  const keep = (id) => (M.has(id) || !B.has(id)) && (T.has(id) || !B.has(id));
  // The order: whoever reordered (mine, if both did); the other side's new items go after their neighbour.
  const ids = (a) => a.map((x) => x.id).filter((id) => B.has(id));
  const baseIds = base.map((x) => x.id);
  const mineMoved = !same(ids(mine), baseIds.filter((id) => M.has(id)));
  const [lead, other] = mineMoved || same(ids(theirs), baseIds.filter((id) => T.has(id))) ? [mine, theirs] : [theirs, mine];
  const order = lead.map((x) => x.id);
  other.forEach((x, i) => {
    if (order.includes(x.id)) return;
    const prev = i > 0 ? order.indexOf(other[i - 1].id) : -1;
    order.splice(prev + 1, 0, x.id);
  });
  return order.filter(keep).map((id) => (M.has(id) && T.has(id) ? merge3(B.get(id), M.get(id), T.get(id)) : M.get(id) ?? T.get(id)));
}

/**
 * Makes `target` equal `src` in place, keeping the objects that didn't change (and values matched by
 * id), so whatever holds on to parts of the deck still holds the live ones.
 */
export function assign(target, src) {
  for (const k of Object.keys(target)) if (!(k in src)) delete target[k];
  for (const [k, v] of Object.entries(src)) {
    const t = target[k];
    if (same(t, v)) continue;
    if (isObj(t) && isObj(v)) assign(t, v);
    else if (byId(t) && byId(v)) {
      const old = new Map(t.map((x) => [x.id, x]));
      target[k] = v.map((x) => { const o = old.get(x.id); if (o) { assign(o, x); return o; } return structuredClone(x); });
    } else target[k] = structuredClone(v);
  }
  return target;
}

/**
 * What the people editing with a deck's creator may not do (server/edit.js turns such a change down):
 * remove a card (a value or an instruction card), change a locked value in any way (hiding it
 * included), or lock or unlock one. They may add, duplicate, move, hide and change the rest.
 * Returns why `next` isn't allowed after `prev`, or null.
 */
export function editorRefusal(prev, next) {
  const now = new Map((next.values || []).map((v) => [v.id, v]));
  for (const v of prev.values || []) {
    const n = now.get(v.id);
    if (!n) return "only the deck's creator can remove cards";
    if (v.locked ? !same(v, n) : n.locked) return v.locked ? "the deck's creator locked this card" : "only the deck's creator can lock cards";
  }
  const had = new Set((prev.values || []).map((v) => v.id));
  for (const n of next.values || []) if (!had.has(n.id) && n.locked) return "only the deck's creator can lock cards";
  if ((next.instructions || []).length < (prev.instructions || []).length) return "only the deck's creator can remove cards";
  return null;
}
