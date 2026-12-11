// The deck file (prototype, version 0): one format that the maker saves, the server keeps for public
// decks, and the player opens. Plain JSON. The deck only names fonts, inks and papers; the app
// supplies them, so a deck carries no font files or images. Card designs are riso.artwork.
//
// Works in the browser and in Node: what it checks against comes in as `env`:
//   { artwork: riso.artwork, inks: [ink names], papers: [paper names] }
//
// parseDeck(json, env, { untrusted }) → { deck, errors }. A deck from someone else (an upload, a
// public deck) is parsed with untrusted: true: unknown fields are dropped and limits apply.

export const SCHEMA = "values-sort-deck";
export const VERSION = 0;

// An instruction card's look, by name; the first of each is the default, left out of the deck.
export const SIZES = ["normal", "xsmall", "small", "large"];
export const ALIGNS = ["left", "center", "right"];
export const SPACES = ["normal", "none", "small", "large"];
export const PLACES = ["top", "center", "bottom"];
export const FONTS = ["text", "heading", "display"]; // a block's font: the text's (Sato), the heading's (Zorzal), or the display face (TAN Meringue)

/** Whether a link may go on an instruction card: an https:// address, or a page of this site ("/make").
 *  Nothing else: no javascript:, data:, mailto: or plain http. */
export function linkOk(url) {
  if (typeof url !== "string" || /\s/.test(url)) return false;
  if (url.startsWith("/")) return !url.startsWith("//") && !url.startsWith("/\\");
  try { const u = new URL(url); return u.protocol === "https:" && !!u.hostname && !u.username && !u.password; } catch { return false; }
}

export const LIMITS = {
  values: 300, // values in a deck, hidden ones included
  instructions: 12, // instruction cards
  blocks: 12, // blocks on one instruction card
  listItems: 20,
  tips: 20, // tooltips on one instruction card
  links: 10, // links on one instruction card
  swatches: 16, // named ink mixes in the deck's press
  url: 500, // characters in a link's address
  marks: 50, // bold, or italic, stretches in one block
  text: 2000, // characters in one text field
  name: 80, // deck name, line, word
  bytes: 2_000_000, // the whole file, as JSON
};

const SCREENS = ["dot", "square", "elliptical", "line", "grain", "bayer", "solid"];
const BOILS = ["off", "subtle", "full"];
const DRUMS = 4;

/** A fresh, empty deck in the default press. */
export function newDeck(name = "New deck") {
  return {
    schema: SCHEMA, version: VERSION, name, line: "a values card sort", language: "en",
    press: defaultPress(), cover: null, instructions: [], values: [],
  };
}
export function defaultPress() {
  return {
    inks: ["black", "black", "black", "black"], paper: "natural", screens: ["dot", "line", "grain", "dot"],
    drums: [45, 15, 0, 75].map((angle) => ({ lpi: 28, angle, density: 1 })),
    texture: { edges: 1, tooth: 0.35, registration: 0.25, boil: "subtle" },
    swatches: structuredClone(SWATCHES),
  };
}

/** The deck's swatches to start with: what instruction cards printed in before they had swatches. An
 *  instruction card's heading (and a block in a heading font) prints in "heading", its text in "body". */
export const SWATCHES = [{ id: "heading", name: "heading", inks: { 0: 1 } }, { id: "body", name: "body", inks: { 1: 1 } }];
const SWATCH_ID = /^[a-z0-9-]{1,24}$/;

/**
 * Checks a deck and returns a clean copy. Errors name where they are ("values[3].word").
 * @param {any} json A deck object, or its JSON text.
 * @param {{artwork: any, inks: string[], papers: string[]}} env
 * @param {{untrusted?: boolean}} [options]
 */
export function parseDeck(json, env, options = {}) {
  const errors = [];
  const fail = (path, message) => { errors.push({ path, message }); return undefined; };
  let src = json;
  if (typeof json === "string") {
    if (json.length > LIMITS.bytes) return { deck: null, errors: [{ path: "", message: `bigger than ${LIMITS.bytes} bytes` }] };
    try { src = JSON.parse(json); } catch { return { deck: null, errors: [{ path: "", message: "not JSON" }] }; }
  } else if (options.untrusted && JSON.stringify(json).length > LIMITS.bytes) {
    return { deck: null, errors: [{ path: "", message: `bigger than ${LIMITS.bytes} bytes` }] };
  }
  if (!src || typeof src !== "object" || Array.isArray(src)) return { deck: null, errors: [{ path: "", message: "not a deck" }] };
  if (src.schema !== SCHEMA) return { deck: null, errors: [{ path: "schema", message: `expected "${SCHEMA}"` }] };
  if (src.version !== VERSION) return { deck: null, errors: [{ path: "version", message: `this app reads version ${VERSION}` }] };

  const str = (path, v, max, required = false) => {
    if (v === undefined || v === null || v === "") return required ? fail(path, "missing") : "";
    if (typeof v !== "string") return fail(path, "not text");
    if (v.length > max) return fail(path, `longer than ${max} characters`);
    return v;
  };
  const num = (path, v, lo, hi, dflt) => {
    if (v === undefined) return dflt;
    if (typeof v !== "number" || !Number.isFinite(v)) return fail(path, "not a number");
    return Math.min(hi, Math.max(lo, v));
  };
  // A look by name: one of `names` (the first, the default, is left out of the deck), or missing.
  const look = (path, v, names) => {
    if (v === undefined || v === names[0]) return undefined;
    return names.includes(v) ? v : fail(path, `one of ${names.join(", ")}`);
  };
  // Bold or italic words: [start, end) ranges into a text `len` letters long.
  const marks = (path, v, len) => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.length > LIMITS.marks) return fail(path, `a list of up to ${LIMITS.marks}`);
    const ok = v.every((r) => Array.isArray(r) && r.length === 2 && r.every(Number.isInteger) && 0 <= r[0] && r[0] < r[1] && r[1] <= len);
    return ok ? (v.length ? v.map((r) => [r[0], r[1]]) : undefined) : fail(path, `[start, end] pairs within the text`);
  };
  const artwork = (path, v) => {
    if (v === null || v === undefined) return null;
    const r = env.artwork.parse(v, { untrusted: !!options.untrusted });
    if (!r.artwork) { for (const e of r.errors) fail(`${path}.${e.path}`, e.message); return undefined; }
    return r.artwork;
  };

  const deck = {
    schema: SCHEMA, version: VERSION,
    name: str("name", src.name, LIMITS.name, true),
    line: str("line", src.line, LIMITS.name),
    language: typeof src.language === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(src.language) ? src.language : (src.language === undefined ? "en" : fail("language", "not a language tag")),
    press: press(src.press),
    // How the values are dealt: "random" (shuffled for each player; the default, and left out) or "order" (as listed).
    ...(src.deal === undefined ? {} : src.deal === "random" || src.deal === "order" ? { deal: src.deal } : { deal: fail("deal", "not random or order") }),
    cover: artwork("cover", src.cover),
    instructions: [],
    values: [],
  };

  function press(p) {
    if (p === undefined) return defaultPress();
    if (!p || typeof p !== "object") return fail("press", "not a press");
    const d = defaultPress();
    const list = (path, v, n, allowed, dflt) => {
      if (v === undefined) return dflt;
      if (!Array.isArray(v) || v.length !== n) return fail(path, `${n} names expected`);
      return v.map((x, i) => (allowed.includes(x) ? x : fail(`${path}[${i}]`, `unknown: ${JSON.stringify(x)}`)));
    };
    const out = {
      inks: list("press.inks", p.inks, DRUMS, env.inks, d.inks),
      paper: p.paper === undefined ? d.paper : env.papers.includes(p.paper) ? p.paper : fail("press.paper", `unknown: ${JSON.stringify(p.paper)}`),
      screens: list("press.screens", p.screens, DRUMS, SCREENS, d.screens),
      drums: d.drums,
      texture: { ...d.texture },
    };
    if (p.drums !== undefined) {
      if (!Array.isArray(p.drums) || p.drums.length !== DRUMS) fail("press.drums", `${DRUMS} drums expected`);
      else out.drums = p.drums.map((x, i) => ({
        lpi: num(`press.drums[${i}].lpi`, x?.lpi, 6, 80, 28),
        angle: num(`press.drums[${i}].angle`, x?.angle, -180, 180, d.drums[i].angle),
        density: num(`press.drums[${i}].density`, x?.density, 0, 2, 1),
      }));
    }
    const t = p.texture ?? {};
    for (const k of ["edges", "tooth", "registration"]) out.texture[k] = num(`press.texture.${k}`, t[k], 0, 1, d.texture[k]);
    if (t.boil !== undefined) out.texture.boil = BOILS.includes(t.boil) ? t.boil : fail("press.texture.boil", `one of ${BOILS.join(", ")}`);
    out.swatches = swatches(p.swatches, d.swatches);
    return out;
  }
  // The deck's swatches: [{ id, name, inks: { drum: amount 0–1 } }], ids unique.
  function swatches(v, dflt) {
    if (v === undefined) return dflt;
    if (!Array.isArray(v) || v.length > LIMITS.swatches) return fail("press.swatches", `a list of up to ${LIMITS.swatches}`) ?? [];
    const seen = new Set();
    return v.map((s, i) => {
      const P = `press.swatches[${i}]`;
      if (!s || typeof s !== "object") return fail(P, "not a swatch");
      const id = typeof s.id === "string" && SWATCH_ID.test(s.id) && !seen.has(s.id) ? s.id : fail(`${P}.id`, "a-z, 0-9 and - (up to 24), not repeated");
      seen.add(id);
      const inks = {};
      if (!s.inks || typeof s.inks !== "object") fail(`${P}.inks`, "an amount for each drum");
      else for (const [k, x] of Object.entries(s.inks)) {
        if (!/^[0-3]$/.test(k)) { fail(`${P}.inks.${k}`, "drums 0 to 3"); continue; }
        const a = num(`${P}.inks.${k}`, x, 0, 1, 0);
        if (a > 0) inks[k] = a;
      }
      return { id, name: str(`${P}.name`, s.name, LIMITS.name, true), inks };
    }).filter(Boolean);
  }

  const ins = src.instructions ?? [];
  if (!Array.isArray(ins)) fail("instructions", "not a list");
  else if (ins.length > LIMITS.instructions) fail("instructions", `more than ${LIMITS.instructions} cards`);
  else ins.forEach((c, i) => {
    const P = `instructions[${i}]`;
    if (!c || typeof c !== "object") return fail(P, "not a card");
    const blocks = Array.isArray(c.blocks) ? c.blocks : fail(`${P}.blocks`, "not a list") ?? [];
    if (blocks.length > LIMITS.blocks) return fail(`${P}.blocks`, `more than ${LIMITS.blocks} blocks`);
    const tips = c.tips === undefined ? [] : Array.isArray(c.tips) ? c.tips : fail(`${P}.tips`, "not a list") ?? [];
    if (tips.length > LIMITS.tips) return fail(`${P}.tips`, `more than ${LIMITS.tips} tips`);
    const links = c.links === undefined ? [] : Array.isArray(c.links) ? c.links : fail(`${P}.links`, "not a list") ?? [];
    if (links.length > LIMITS.links) return fail(`${P}.links`, `more than ${LIMITS.links} links`);
    const heading = str(`${P}.heading`, c.heading, LIMITS.name);
    const kept = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
    deck.instructions.push(kept({
      ...(heading && { heading }),
      headingSize: look(`${P}.headingSize`, c.headingSize, SIZES),
      headingAlign: look(`${P}.headingAlign`, c.headingAlign, ALIGNS),
      headingSwatch: swatchRef(`${P}.headingSwatch`, c.headingSwatch),
      place: look(`${P}.place`, c.place, PLACES),
      blocks: blocks.map((b, j) => {
        const B = `${P}.blocks[${j}]`;
        let out;
        if (b?.type === "text") out = { type: "text", text: str(`${B}.text`, b.text, LIMITS.text, true) };
        else if (b?.type === "list") {
          if (!Array.isArray(b.items) || b.items.length > LIMITS.listItems) return fail(`${B}.items`, `a list of up to ${LIMITS.listItems}`);
          out = { type: "list", items: b.items.map((t, k) => str(`${B}.items[${k}]`, t, LIMITS.text, true)) };
        } else return fail(`${B}.type`, `"text" or "list"`);
        const len = typeof out.text === "string" ? out.text.length : out.items.every((t) => typeof t === "string") ? out.items.join("\n").length : 0;
        return kept({
          ...out,
          size: look(`${B}.size`, b.size, SIZES), align: look(`${B}.align`, b.align, ALIGNS), space: look(`${B}.space`, b.space, SPACES), font: look(`${B}.font`, b.font, FONTS),
          bold: marks(`${B}.bold`, b.bold, len), italic: marks(`${B}.italic`, b.italic, len),
          swatch: swatchRef(`${B}.swatch`, b.swatch),
        });
      }),
      tips: tips.map((t, j) => ({ phrase: str(`${P}.tips[${j}].phrase`, t?.phrase, LIMITS.name, true), text: str(`${P}.tips[${j}].text`, t?.text, LIMITS.text, true) })),
      links: links.length ? links.map((l, j) => {
        const url = str(`${P}.links[${j}].url`, l?.url, LIMITS.url, true);
        return { phrase: str(`${P}.links[${j}].phrase`, l?.phrase, LIMITS.name, true), url: !url || linkOk(url) ? url : fail(`${P}.links[${j}].url`, "an https:// address, or a page of this site (/…)") };
      }) : undefined,
    }));
  });

  // A swatch an instruction card's heading or block prints in, by id; one the deck doesn't have prints
  // in the default (instruction-art.js), so it isn't an error.
  function swatchRef(path, v) {
    if (v === undefined) return undefined;
    return typeof v === "string" && SWATCH_ID.test(v) ? v : fail(path, "a swatch's id");
  }

  function valueInks(path, v) {
    if (v === undefined) return {};
    if (!Array.isArray(v) || v.length !== DRUMS) return fail(path, `${DRUMS} entries expected (an ink name or null)`) ?? {};
    const inks = v.map((x, i) => (x === null || env.inks.includes(x) ? x : fail(`${path}[${i}]`, `unknown: ${JSON.stringify(x)}`) ?? null));
    return inks.some((x) => x !== null) ? { inks } : {};
  }

  function valueScreens(path, v) {
    if (v === undefined) return {};
    if (!Array.isArray(v) || v.length !== DRUMS) return fail(path, `${DRUMS} entries expected (a screen or null)`) ?? {};
    const screens = v.map((x, i) => {
      if (x === null) return null;
      if (!x || typeof x !== "object") return fail(`${path}[${i}]`, "not a screen") ?? null;
      const out = {};
      if (x.kind !== undefined) out.kind = SCREENS.includes(x.kind) ? x.kind : fail(`${path}[${i}].kind`, `unknown: ${JSON.stringify(x.kind)}`);
      if (x.lpi !== undefined) out.lpi = num(`${path}[${i}].lpi`, x.lpi, 6, 80);
      if (x.angle !== undefined) out.angle = num(`${path}[${i}].angle`, x.angle, -180, 180);
      for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
      return Object.keys(out).length ? out : null;
    });
    return screens.some((x) => x) ? { screens } : {};
  }

  const vals = src.values ?? [];
  const ids = new Set();
  if (!Array.isArray(vals)) fail("values", "not a list");
  else if (vals.length > LIMITS.values) fail("values", `more than ${LIMITS.values} values`);
  else vals.forEach((v, i) => {
    const P = `values[${i}]`;
    if (!v || typeof v !== "object") return fail(P, "not a value");
    const id = typeof v.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v.id) ? v.id : fail(`${P}.id`, "letters, digits, - and _ (up to 40)");
    if (id && ids.has(id)) fail(`${P}.id`, `repeats "${id}"`);
    ids.add(id);
    deck.values.push({
      id, word: str(`${P}.word`, v.word, LIMITS.name, true), meaning: str(`${P}.meaning`, v.meaning, LIMITS.text),
      hidden: v.hidden === true, card: artwork(`${P}.card`, v.card),
      // Its own inks, drum by drum (null: the deck's); left out when it has none.
      ...valueInks(`${P}.inks`, v.inks),
      // Its own screens, drum by drum: { kind, lpi, angle }, each part left out for the deck's (null: all the deck's).
      ...valueScreens(`${P}.screens`, v.screens),
      // Locked by the deck's creator: the people editing it with them can't change, hide or remove it.
      ...(v.locked === true ? { locked: true } : {}),
    });
  });

  if (!options.untrusted) for (const k of Object.keys(src)) if (!(k in deck)) deck[k] = src[k]; // keep what this version doesn't know
  return errors.length ? { deck: null, errors } : { deck, errors: [] };
}

/** The inks a value's card prints in: its own where it names one, the deck's elsewhere. */
export const cardInks = (deck, value) => deck.press.inks.map((ink, i) => value?.inks?.[i] ?? ink);

/** The screens a value's card prints with, drum by drum: { kind, lpi, angle }, its own over the deck's. */
export const cardScreens = (deck, value) => deck.press.screens.map((kind, i) => ({
  kind, lpi: deck.press.drums[i].lpi, angle: deck.press.drums[i].angle, ...value?.screens?.[i],
}));

/** The press a value's card prints on: the deck's, with the card's own inks and screens. */
export function cardPress(deck, value) {
  const sc = cardScreens(deck, value);
  return {
    ...deck.press, inks: cardInks(deck, value), screens: sc.map((x) => x.kind),
    drums: deck.press.drums.map((d, i) => ({ ...d, lpi: sc[i].lpi, angle: sc[i].angle })),
  };
}

/** The values a player is dealt: the ones not hidden, in deck order. */
export const dealt = (deck) => deck.values.filter((v) => !v.hidden);
