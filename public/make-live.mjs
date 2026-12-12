// Editing a deck together, live (server/edit.js). PROTOTYPE: not for main until the privacy discussion.
// Everyone holding a public deck's key (from its edit link) edits the same deck: each change goes to
// the server whole, made from the last version this browser had; if someone else's change got there
// first, the two are merged (deck-merge.mjs) and sent again. Each browser keeps its own full copy, so
// a deck the server lost (it restarted) is put back by the next person to open it.
//
// Presence: a colour per person, and the card they have open in the card editor; nobody else can
// open that card until they close it. No names.

import { merge3, same, assign } from "./deck-merge.mjs?v=0.1";

const COLORS = ["#e4572e", "#2e86ab", "#3bb273", "#7768ae", "#f2a541", "#e15fa0", "#4d9de0", "#9c6644"];

/**
 * @param {{ id: string, key: string, editKey?: string|null, base: object|null, deck: () => object, color?: string,
 *   onRole: (role: "owner"|"editor") => void, onRefused: (deck: object, why: string) => void,
 *   onDeck: (merged: object) => void, onBase: (base: object) => void, onPeers: (peers: Map) => void,
 *   onGone: () => void, onError: (msg: string) => void }} o
 */
export function connectLive(o) {
  const me = { c: o.color ?? COLORS[Math.floor(Math.random() * COLORS.length)], at: null };
  let ws = null, v = 0, base = o.base, ready = false, sending = null, dirty = false, closed = false, tries = 0;
  const peers = new Map(); // id → { c, at }
  let isReady; const readyP = new Promise((r) => (isReady = r)); // the first hello: who has which card open is known

  const send = (m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
  const here = () => send({ t: "here", c: me.c, at: me.at });
  /** Applies a deck from the server: merged with what's changed here since `base`; true if anything here is left to send. */
  function take(theirs) {
    const merged = merge3(base ?? theirs, o.deck(), theirs);
    base = theirs; o.onBase(base);
    if (!same(merged, o.deck())) o.onDeck(merged);
    return !same(merged, theirs);
  }
  function push() {
    if (!ready || sending) { dirty = true; return; }
    if (base && same(o.deck(), base)) { dirty = false; return; }
    dirty = false;
    sending = structuredClone(o.deck());
    send({ t: "deck", base: v, deck: sending });
  }

  function open() {
    if (closed) return;
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/edit/${encodeURIComponent(o.id)}`);
    ws.onopen = () => send({ t: "join", key: o.key });
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === "hello") {
        tries = 0; ready = true; v = m.v; sending = null; o.onRole(m.role);
        peers.clear(); for (const [id, p] of Object.entries(m.peers || {})) peers.set(id, p);
        o.onPeers(peers); here(); isReady();
        if (take(m.deck) || dirty) push();
      } else if (m.t === "ok") {
        v = m.v; base = sending; sending = null; o.onBase(base);
        if (dirty || !same(o.deck(), base)) push();
      } else if (m.t === "stale") {
        v = m.v; sending = null; take(m.deck); push();
      } else if (m.t === "deck") {
        v = m.v;
        if (take(m.deck) && !sending) push();
      } else if (m.t === "refused") {
        // The creator's rules don't allow it (deck-merge.mjs editorRefusal): the deck as it is, instead.
        v = m.v; sending = null; base = m.deck; o.onBase(base); o.onRefused(m.deck, m.message);
      } else if (m.t === "error") {
        sending = null; o.onError(m.errors?.[0]?.message ?? "The server didn't take that change.");
      } else if (m.t === "here") { peers.set(m.id, { c: m.c, at: m.at }); o.onPeers(peers); }
      else if (m.t === "leave") { peers.delete(m.id); o.onPeers(peers); }
    };
    ws.onclose = async (e) => {
      ready = false; sending = null; peers.clear(); o.onPeers(peers);
      if (closed) return;
      if (e.code === 4003) return o.onError("This browser's key for the deck doesn't match.");
      // The server may have lost the deck (a restart): put it back from here, then join again.
      // Only its creator's browser can: it holds the deck's key (and the edit key, so the edit links keep working).
      const has = await fetch(`decks/${encodeURIComponent(o.id)}.json`, { method: "HEAD" }).then((r) => r.status, () => 0);
      if (has === 404 && o.editKey) {
        const r = await fetch(`decks/${encodeURIComponent(o.id)}`, { method: "PUT", headers: { Authorization: `Bearer ${o.key}`, "X-Edit-Key": o.editKey, "Content-Type": "application/json" }, body: JSON.stringify(base ?? o.deck()) }).catch(() => null);
        if (r?.status === 404) { closed = true; return o.onGone(); }
      }
      setTimeout(open, Math.min(10_000, 500 * 2 ** tries++));
    };
  }
  open();

  return {
    color: me.c,
    push,
    /** Resolves once this browser knows who's editing (or after a few seconds without the server). */
    ready: () => Promise.race([readyP, new Promise((r) => setTimeout(r, 4000))]),
    /** The card I have open in the card editor (or null). */
    at(t) { if (t !== me.at) { me.at = t; here(); } },
    /** Who else has this card open: their colour, or null. */
    lockedBy(t) { for (const p of peers.values()) if (t && p.at === t) return p.c; return null; },
    close() { closed = true; ws?.close(); },
  };
}

/** A deck's edit link: the key rides in the part of the address that never reaches the server. */
export const editLink = (id, key) => `${location.origin}/make#edit/${id}/${key}`;
/** Its board for the people editing it: a card turned over there has "edit card". */
export const editorsBoard = (id, key) => `${location.origin}/play/${id}#edit/${key}`;
export { assign };
