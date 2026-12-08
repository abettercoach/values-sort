// The card editor's style controls as data: what each one changes on an object, its range or
// choices, and when it shows. The panel draws them (make-editor.mjs); the tests try every one on
// every card and check the card still parses and the deck still saves. A value outside a control's
// range is brought inside it, so a typed number can't make a card the press refuses.
//
// A control: { id, section, label, kind: "slider" | "choice" | "toggle" | "text" | "font",
//   min, max, step (sliders) | options: [[value, label, tip?]] (choices; icons: shown as icons, the
//   label their tooltip), tip? (a tooltip that explains it),
//   applies(o, ctx), get(o, ctx), set(o, v, ctx) }
// ctx: { card (the whole artwork, for its swatches), drums (how many inks the press has) }

// The fonts a card's text can be in, by kind: the site's own (Zorzal, Sato), the free ones it uses, and the
// card font library (fonts-ofl/library.css).
export const FONT_GROUPS = [
  ["serif", ["Fraunces", "Instrument Serif", "DM Serif Display", "Zorzal", "Playfair Display", "Libre Baskerville", "Lora", "EB Garamond", "Cormorant Garamond", "Crimson Pro", "Bodoni Moda", "Young Serif", "Gloock", "Abril Fatface"]],
  ["sans", ["Inter", "Space Grotesk", "Bricolage Grotesque", "Syne", "Sato", "Fredoka", "Unbounded"]],
  ["handwritten", ["Caveat", "Patrick Hand", "Kalam", "Gochi Hand", "Indie Flower", "Shadows Into Light", "Reenie Beanie", "Dancing Script", "Sacramento"]],
  ["display", ["Archivo Black", "Anton", "Bebas Neue", "Big Shoulders Display", "Rubik Mono One", "Righteous", "Shrikhand", "Bungee", "Monoton"]],
  ["mono", ["IBM Plex Mono", "Space Mono"]],
];
export const FONTS = FONT_GROUPS.flatMap(([, fs]) => fs);
export const WEIGHTS = [300, 400, 500, 600, 700, 800, 900];
export const PATTERNS = ["lines", "crosshatch", "contour", "stipple", "woodgrain", "weave", "topographic", "fingerprint", "brick", "rings", "rays", "ripple", "spiral", "waves"];
export const TEXT_MAX = 2000; // the press's limit for one text

const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
/** Sets o[k] to v, or takes it off when it's the default (so cards stay as short as they were). */
const setOr = (o, k, v, dflt) => { if (v === dflt || v == null) delete o[k]; else o[k] = v; };

const isText = (o) => o.type === "text";
const isShape = (o) => o.type === "rect" || o.type === "ellipse" || o.type === "triangle";
const isInked = (o) => o.type !== "group" && o.type !== "frame";

// ---- inks ---------------------------------------------------------------------------------------

/** An object's inks, a swatch read through: { drum: amount or { from, to, … } }, or "paper". */
export function inksOf(o, ctx) {
  if (o.swatch === "paper") return "paper";
  if (o.swatch) return ctx.card.swatches?.[o.swatch]?.inks ?? {};
  return o.inks ?? {};
}
const amountOf = (v) => (typeof v === "object" ? Math.max(v.from, v.to) : v ?? 0);
const amounts = (inks) => (inks === "paper" ? {} : Object.fromEntries(Object.entries(inks).map(([d, v]) => [d, amountOf(v)])));
/** The fade an object's inks share: { to (a part of the amount), angle, radial }, or null. */
export function fadeOf(inks) {
  if (inks === "paper") return null;
  const g = Object.values(inks).find((v) => typeof v === "object");
  return g ? { to: g.from ? g.to / Math.max(g.from, g.to) : 0, angle: g.angle ?? 0, radial: !!g.radial } : null;
}
/** Sets an object's inks: an amount per drum, and one fade for them all (or none). */
export function setInks(o, am, fade) {
  const out = {};
  for (const [d, a] of Object.entries(am)) {
    if (!(a > 0)) continue;
    out[d] = fade ? { from: r2(a), to: r2(a * fade.to), ...(fade.radial ? { radial: true } : { angle: fade.angle }) } : r2(a);
  }
  delete o.swatch;
  o.inks = out;
}
const changeFade = (o, ctx, patch) => {
  const cur = inksOf(o, ctx);
  if (cur === "paper") return;
  setInks(o, amounts(cur), patch === null ? null : { ...(fadeOf(cur) ?? { to: 0, angle: 90, radial: false }), ...patch });
};
const fading = (o, ctx) => !!fadeOf(inksOf(o, ctx));

// ---- the controls -------------------------------------------------------------------------------

const slider = (id, section, label, min, max, step, applies, get, set) => ({
  id, section, label, kind: "slider", min, max, step, applies, get,
  set: (o, v, ctx) => { const n = +v; if (v === "" || v == null || !Number.isFinite(n)) return; set(o, r2(clamp(n, min, max)), ctx); },
});
const choice = (id, section, label, options, applies, get, set) => ({
  id, section, label, kind: "choice", options, applies, get,
  set: (o, v, ctx) => { if (options.some(([x]) => String(x) === String(v))) set(o, options.find(([x]) => String(x) === String(v))[0], ctx); },
});
const toggle = (id, section, label, applies, get, set) => ({ id, section, label, kind: "toggle", applies, get, set: (o, v, ctx) => set(o, !!v, ctx) });

function stretch(i) {
  return (o, v) => {
    const s = [...(o.stretch ?? [1, 1])];
    s[i] = v;
    if (s[0] === 1 && s[1] === 1) delete o.stretch; else o.stretch = s;
  };
}

export const CONTROLS = [
  // text
  { id: "text", section: "text", label: "text", kind: "text", applies: isText, get: (o) => o.text, set: (o, v) => { o.text = String(v ?? "").slice(0, TEXT_MAX); } },
  { ...choice("font", "text", "font", FONTS.map((f) => [f, f]), isText, (o) => o.font ?? "Space Grotesk", (o, v) => { o.font = v; }), groups: FONT_GROUPS },
  choice("weight", "text", "weight", WEIGHTS.map((w) => [w, String(w)]), isText, (o) => o.weight ?? 400, (o, v) => setOr(o, "weight", v, 400)),
  toggle("italic", "text", "italic", isText, (o) => !!o.italic, (o, v) => setOr(o, "italic", v || null)),
  toggle("caps", "text", "capitals", isText, (o) => !!o.caps, (o, v) => setOr(o, "caps", v || null)),
  slider("size", "text", "size", 4, 400, 0.5, isText, (o) => o.size ?? 16, (o, v) => { o.size = v; }),
  { ...choice("align", "text", "align", [["left", "align left"], ["center", "align center"], ["right", "align right"]], isText, (o) => o.align ?? "left", (o, v) => setOr(o, "align", v, "left")), icons: true },
  { ...choice("verticalAlign", "text", "", [["top", "at the top"], ["middle", "in the middle"]], isText, (o) => o.verticalAlign ?? "top", (o, v) => setOr(o, "verticalAlign", v, "top")), icons: true },
  slider("tracking", "text", "letter spacing", -20, 80, 0.5, isText, (o) => o.tracking ?? 0, (o, v) => setOr(o, "tracking", v, 0)),
  slider("width", "text", "width", 10, 2000, 1, isText, (o) => o.w, (o, v) => { o.w = v; }),
  slider("leading", "text", "line spacing", 0.5, 3, 0.05, isText, (o) => o.leading ?? 1.25, (o, v) => setOr(o, "leading", v, 1.25)),
  slider("stretchX", "text", "stretch across", 0.1, 4, 0.01, isText, (o) => o.stretch?.[0] ?? 1, stretch(0)),
  slider("stretchY", "text", "stretch down", 0.1, 4, 0.01, isText, (o) => o.stretch?.[1] ?? 1, stretch(1)),
  slider("outline", "text", "outline only", 0, 12, 0.25, isText, (o) => o.outline?.width ?? 0, (o, v) => { if (!v) delete o.outline; else o.outline = { ...(o.outline ?? {}), width: v }; }),
  slider("inset", "text", "inset", 0, 80, 1, isText, (o) => o.inset ?? 0, (o, v) => setOr(o, "inset", v, 0)),

  // shape and line
  slider("corner", "shape", "corners", 0, 180, 1, (o) => o.type === "rect", (o) => o.corner ?? 0, (o, v) => setOr(o, "corner", v, 0)),
  slider("stroke", "shape", "outline only", 0, 30, 0.5, isShape, (o) => o.stroke ?? 0, (o, v) => setOr(o, "stroke", v, 0)),
  slider("lineWeight", "line", "weight", 0.5, 40, 0.5, (o) => o.type === "line", (o) => o.weight ?? 1, (o, v) => { o.weight = v; }),

  // ink
  choice("fill", "ink", "", [["inks", "inks"], ["paper", "paper"]], isInked, (o, ctx) => (inksOf(o, ctx) === "paper" ? "paper" : "inks"), (o, v, ctx) => {
    if (v === "paper") { delete o.inks; o.swatch = "paper"; }
    else if (inksOf(o, ctx) === "paper") setInks(o, { 0: 1 }, null);
  }),
  ...[0, 1, 2, 3].map((d) => slider(`ink${d}`, "ink", `ink ${d + 1}`, 0, 1, 0.01,
    (o, ctx) => isInked(o) && inksOf(o, ctx) !== "paper" && d < (ctx.drums ?? 4),
    (o, ctx) => amounts(inksOf(o, ctx))[d] ?? 0,
    (o, v, ctx) => { const cur = inksOf(o, ctx); if (cur === "paper") return; const am = amounts(cur); am[d] = v; setInks(o, am, fadeOf(cur)); })),
  toggle("fade", "ink", "fade", (o, ctx) => isInked(o) && inksOf(o, ctx) !== "paper", fading, (o, v, ctx) => changeFade(o, ctx, v ? {} : null)),
  slider("fadeTo", "ink", "fades to", 0, 1, 0.01, (o, ctx) => isInked(o) && fading(o, ctx), (o, ctx) => fadeOf(inksOf(o, ctx))?.to ?? 0, (o, v, ctx) => changeFade(o, ctx, { to: v })),
  choice("fadeKind", "ink", "", [["across", "across"], ["radial", "from the middle"]], (o, ctx) => isInked(o) && fading(o, ctx), (o, ctx) => (fadeOf(inksOf(o, ctx))?.radial ? "radial" : "across"), (o, v, ctx) => changeFade(o, ctx, { radial: v === "radial" })),
  slider("fadeAngle", "ink", "direction", 0, 360, 1, (o, ctx) => isInked(o) && fading(o, ctx) && !fadeOf(inksOf(o, ctx)).radial, (o, ctx) => fadeOf(inksOf(o, ctx))?.angle ?? 0, (o, v, ctx) => changeFade(o, ctx, { angle: v })),

  // pattern
  choice("pattern", "pattern", "pattern", [["", "none: solid"], ...PATTERNS.map((k) => [k, k])], isInked, (o) => o.pattern?.kind ?? "", (o, v) => { if (!v) delete o.pattern; else o.pattern = { ...(o.pattern ?? {}), kind: v }; }),
  ...[["angle", "angle", 0, 180, 1, 45], ["spacing", "spacing", 2, 40, 0.5, 8], ["weight", "line weight", 0.02, 1, 0.01, 0.4], ["strands", "strands", 0, 1, 0.01, 1], ["gaps", "gaps", 0, 1, 0.01, 0]].map(([k, label, min, max, st, dflt]) =>
    slider(`pattern.${k}`, "pattern", label, min, max, st, (o) => isInked(o) && !!o.pattern, (o) => o.pattern?.[k] ?? dflt, (o, v) => { if (o.pattern) o.pattern[k] = v; })),

  // print
  choice("mode", "print", "inks", [
    ["cover", "cover", "Its ink replaces the same ink under it."],
    ["add", "add", "Its ink adds to the same ink under it: the stronger of the two prints."],
    ["invert", "invert", "Flips its own ink where that ink is already under it. Other inks aren't touched. No effect while knock out is on."],
  ], isInked, (o) => o.mode ?? "cover", (o, v) => setOr(o, "mode", v, "cover")),
  { ...toggle("knockout", "print", "knock out what's under it", isInked, (o) => !!o.knockout, (o, v) => setOr(o, "knockout", v || null)), tip: "Clears the other inks under it, so only its own ink prints there. While it's on, invert has no effect." },
  slider("overlap", "print", "overlap", -8, 8, 0.05, isInked, (o) => o.overlap ?? 0, (o, v) => setOr(o, "overlap", v, 0)),

  // the card itself (its root frame)
  slider("border", "card", "edge line", 0, 8, 0.25, (o) => o.type === "frame", (o) => o.border?.width ?? 0, (o, v, ctx) => {
    if (!v) { delete o.border; return; }
    o.border = { swatch: o.border?.swatch ?? inkSwatch(ctx.card), ...(o.border ?? {}), width: v };
  }),
  slider("frameCorner", "card", "corners", 0, 40, 1, (o) => o.type === "frame", (o) => o.corner ?? 0, (o, v) => setOr(o, "corner", v, 0)),
];
export const SECTIONS = ["text", "shape", "line", "ink", "pattern", "print", "card"];

/** A swatch of the first ink, for the card's edge line. */
function inkSwatch(card) {
  card.swatches ??= {};
  card.swatches.ink ??= { inks: { 0: 1 } };
  return "ink";
}

/** The controls that show for these objects: those that apply to at least one of them. */
export const controlsFor = (objs, ctx) => CONTROLS.filter((c) => objs.some((o) => c.applies(o, ctx)));
/** Sets a control on each object it applies to. */
export function setControl(c, objs, v, ctx) { for (const o of objs) if (c.applies(o, ctx)) c.set(o, v, ctx); }
/** Values worth trying for a control: its ends, its middle, past its ends, and each choice. */
export function samples(c) {
  if (c.kind === "slider") return [c.min, c.max, (c.min + c.max) / 2, c.min - 1000, c.max + 1000, "", "x", NaN];
  if (c.kind === "choice") return [...c.options.map(([v]) => v), "nonsense"];
  if (c.kind === "toggle") return [true, false];
  return ["", "a\nb", "x".repeat(TEXT_MAX + 50)];
}
