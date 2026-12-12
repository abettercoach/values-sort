// Instruction cards as artwork: shared by the board (play.js) and the deck maker, so a card prints the
// same in both. A plain script (no module), like riso-strands.js: it sets globalThis.instructionCards.
//   instructionCards.art(card, n, swatches?) → { art, tips, links, boxes, over }: card n's artwork (its heading, or its
//     number if it has none, then its blocks of text and lists, each with its size, alignment, space
//     above and bold and italic words; all of it at the card's top, middle or bottom) and its tips, each
//     phrase underlined, with the boxes (card units) it's found by; boxes: the heading's and each
//     block's (card units); over: true if the words don't fit even made smaller.
//     links: like tips, { url, phrase, boxes }, their words underlined in full ink.
//     swatches: the deck's (press.swatches). The heading prints in the card's headingSwatch, a block in
//     its swatch; one not chosen (or not in the deck) in "heading" (the heading, a block in a heading
//     font) or "body" (other text); a tip's underline in its block's, lighter.
//   instructionCards.FACES: the fonts it prints with, to load first.
//   instructionCards.STANDARD: the instruction cards every deck ends with, built in (built-in-cards.json,
//     loaded once instructionCards.ready settles): not in deck files, and not edited, moved or deleted in
//     a deck. isStandard(card): whether a deck's card is a copy of one (or of the notice card).
//   instructionCards.NOTICE: [the notice card] (notice-card.json), for the board's top right corner.
//   instructionCards.wrapLines(text, size, maxW, family, weight?) → { lines: [{ s, start }], width }
(() => {
  const CARD = 360, UI_FONT = "Space Grotesk";
  const DEFAULT_SWATCHES = { heading: { inks: { 0: 1 } }, body: { inks: { 1: 1 } } }; // as deck.mjs SWATCHES
  const MEASURE = document.createElement("canvas").getContext("2d");

  function wrapLines(text, size, maxW, family, weight = 400) {
    MEASURE.font = `${weight} ${size}px "${family}", "${UI_FONT}", sans-serif`;
    const width = (t) => MEASURE.measureText(t).width, out = [];
    let base = 0;
    for (const para of text.split("\n")) {
      let line = "", lineStart = base, pos = base;
      for (const word of para.split(/(\s+)/)) {
        if (!word) continue;
        const next = line + word;
        if (width(next) <= maxW || !line.trim()) { if (!line) lineStart = pos; line = next; pos += word.length; continue; }
        out.push({ s: line.trimEnd(), start: lineStart });
        const t = word.trimStart();
        lineStart = pos + (word.length - t.length); line = t; pos += word.length;
      }
      out.push({ s: line, start: lineStart });
      base += para.length + 1;
    }
    return { lines: out, width };
  }

  // A card's look, by name (a field left out is the middle one): the text's size, the heading's
  // starting size (it shrinks to fit a line), the space above a block (the first: from the heading).
  const SIZE = { xsmall: 14, small: 17, normal: 22, large: 30 }, HEAD = { xsmall: 24, small: 30, normal: 40, large: 52 };
  const GAP = { none: 0, small: 14, normal: 40, large: 72 }, FIRST = { none: 0, small: 10, normal: 20, large: 44 };
  const INSET = 28, TOP = 34, BOTTOM = CARD - 28, FONT = "Sato", HEAD_FONT = "Zorzal", BOLD = 500; // Sato has no upright bold: its Medium is the bold
  /** Every face the cards print with: loaded before they're laid out. */
  const FACES = ['400 22px "Sato"', '500 22px "Sato"', 'italic 400 22px "Sato"', 'italic 500 22px "Sato"', 'italic 700 40px "Zorzal"', '400 40px "TAN Meringue"'];
  // Blocks in a face of their own print in it whole, without bold or italic words: the heading's (Zorzal bold
  // italic) or the display face (TAN Meringue). room: space kept above the block's letters, in ems. Zorzal's
  // line has about 0.14 em above its tallest letters; TAN Meringue's letters reach the top of its line.
  const OWN_FACE = { heading: { font: HEAD_FONT, weight: 700, italic: true, room: 0 }, display: { font: "TAN Meringue", weight: 400, italic: false, room: 0.14 } };

  // Quotes as they print: opening at the start of a line or after a space or an opening bracket, closing
  // elsewhere, whichever was typed (" or “ or ”; ' or ‘ or ’, so an apostrophe is ’). One letter for one.
  const quotes = (t) => t.replace(/["“”'‘’]/g, (q, i) => {
    const open = i === 0 || /[\s([{\u2014\u2013-]/.test(t[i - 1]);
    return /["“”]/.test(q) ? (open ? "“" : "”") : open ? "‘" : "’";
  });

  // A block's words as they print (a list's lines get bullets), with each letter's style: 1 bold, 2 italic.
  function display(b) {
    const src = b.type === "list" ? b.items.join("\n") : b.text;
    const style = new Uint8Array(src.length);
    for (const [k, bit] of [["bold", 1], ["italic", 2]]) for (const [a, e] of b[k] ?? []) for (let i = Math.max(0, a); i < Math.min(e, src.length); i++) style[i] |= bit;
    if (b.type !== "list") return { text: quotes(src), raw: src, style };
    let text = "", at = 0;
    const out = [];
    src.split("\n").forEach((line, k) => {
      if (k) { text += "\n"; out.push(0); }
      text += "• " + line; out.push(0, 0);
      for (let i = 0; i < line.length; i++) out.push(style[at + i]);
      at += line.length + 1;
    });
    return { text: quotes(text), raw: text, style: Uint8Array.from(out) };
  }
  // A block in a face of its own (OWN_FACE) prints in it, without bold or italic words.
  const face = (s, size, hf) => (hf ? `${hf.italic ? "italic " : ""}${hf.weight} ${size}px "${hf.font}", "${UI_FONT}", sans-serif` : `${s & 2 ? "italic " : ""}${s & 1 ? BOLD : 400} ${size}px "${FONT}", "${UI_FONT}", sans-serif`);
  /** The width of text[a, e), each stretch in its own style. */
  function measure(text, style, a, e, size, hf) {
    let w = 0;
    for (let i = a; i < e; ) {
      let j = i + 1;
      while (j < e && style[j] === style[i]) j++;
      MEASURE.font = face(style[i], size, hf);
      w += MEASURE.measureText(text.slice(i, j)).width;
      i = j;
    }
    return w;
  }
  /** Lines of styled text, wrapped at maxW: [{ start, end }] into text. */
  function wrapStyled(text, style, size, maxW, hf) {
    const out = [];
    let base = 0;
    for (const para of text.split("\n")) {
      let ls = -1, le = base, pos = base;
      for (const tok of para.split(/(\s+)/)) {
        if (!tok) continue;
        const ws = pos, we = pos + tok.length;
        pos = we;
        if (/^\s/.test(tok)) continue;
        if (ls < 0) { ls = ws; le = we; continue; }
        if (measure(text, style, ls, we, size, hf) <= maxW) { le = we; continue; }
        out.push({ start: ls, end: le });
        ls = ws; le = we;
      }
      out.push(ls < 0 ? { start: base, end: base } : { start: ls, end: le });
      base += para.length + 1;
    }
    return out;
  }

  function art(c, n, swatches) {
    const W = CARD - 2 * INSET;
    // The heading: as big as fits on a line (down to two thirds of its size), wrapping past that. With
    // none, the card's number; but a card with blocks in the heading's font has its headings there.
    const ownHeads = c.blocks.some((b) => b.font === "heading");
    const head = quotes(c.heading?.trim() || (ownHeads ? "" : String(n)));
    const headAt = (k) => {
      if (!head) return { hs: 0, headH: 0 };
      const h0 = (HEAD[c.headingSize] ?? HEAD.normal) * k;
      let hs = h0;
      while (hs > h0 * 0.65 && wrapLines(head, hs, W, HEAD_FONT, 700).lines.length > 1) hs -= 1;
      return { hs, headH: wrapLines(head, hs, W, HEAD_FONT, 700).lines.length * hs * 1.1 };
    };

    // Too much for the card: the spaces between blocks close up, to half; past that, the words (the
    // heading too) get smaller, only as much as they need; at the smallest, the spaces close up the
    // rest of the way.
    const blocks = c.blocks.map((b) => {
      const d = display(b), hf = OWN_FACE[b.font] ?? null;
      return { b, hf, text: d.text, raw: d.raw, style: hf ? new Uint8Array(d.text.length) : d.style };
    });
    const AVAIL = BOTTOM - TOP;
    const lay = (k) => ({ k, ...headAt(k), blocks: blocks.map((x) => {
      const size = ((x.hf ? HEAD : SIZE)[x.b.size] ?? (x.hf ? HEAD : SIZE).normal) * k;
      return { ...x, size, pitch: size * (x.hf ? 1.1 : 1.3), lines: wrapStyled(x.text, x.style, size, W, x.hf) };
    }) });
    const words = (L) => L.blocks.reduce((h, x) => h + x.lines.length * x.pitch + (x.hf?.room ?? 0) * x.size, L.headH);
    const gaps = blocks.reduce((g, x, i) => g + (i ? GAP : FIRST)[x.b.space ?? "normal"], 0);
    let L = lay(1);
    while (words(L) + gaps / 2 > AVAIL && L.k > 0.6) L = lay(Math.round((L.k - 0.02) * 100) / 100);
    const gk = gaps ? Math.max(0, Math.min(1, (AVAIL - words(L)) / gaps)) : 1;
    const { hs, headH } = L, laid = L.blocks;
    const gapOf = (x, i) => (i ? GAP : FIRST)[x.b.space ?? "normal"] * gk;
    const height = () => words(L) + gaps * gk;
    const free = BOTTOM - TOP - height();
    const off = free <= 0 ? 0 : c.place === "center" ? free / 2 : c.place === "bottom" ? free : 0;

    const inksOf = (id, dflt) => ({ ...((swatches ?? []).find((s) => s.id === id) ?? (swatches ?? []).find((s) => s.id === dflt) ?? DEFAULT_SWATCHES[dflt]).inks });
    const items = !head ? [] : [{ type: "text", x: 0, y: TOP - INSET + off, w: CARD, h: headH + 2 * INSET, text: head, font: HEAD_FONT, weight: 700, italic: true, size: hs, leading: 1.1, inks: inksOf(c.headingSwatch, "heading"), inset: INSET, ...(c.headingAlign && c.headingAlign !== "left" && { align: c.headingAlign }) }];
    const boxes = { heading: { x: INSET - 6, y: TOP + off - 3, w: W + 12, h: headH + 4 }, blocks: [] };
    const tips = c.tips.map((t) => ({ text: t.text, phrase: t.phrase, boxes: [] }));
    const links = (c.links ?? []).map((l) => ({ url: l.url, phrase: l.phrase, boxes: [] }));
    let y = TOP + off + headH;
    laid.forEach((x, i) => {
      const { text, raw, style, size, lines, pitch, hf } = x, align = x.b.align;
      const ink = inksOf(x.b.swatch, hf ? "heading" : "body"), light = Object.fromEntries(Object.entries(ink).map(([d, a]) => [d, a * 0.4]));
      y += gapOf(x, i) + (hf?.room ?? 0) * size;
      const lefts = lines.map((l) => {
        const w = measure(text, style, l.start, l.end, size, hf);
        return INSET + (align === "center" ? (W - w) / 2 : align === "right" ? W - w : 0);
      });
      lines.forEach((l, li) => {
        const top = y + li * pitch;
        // One text a stretch of one style (a plain line is one stretch), placed where the line puts it.
        for (let a = l.start; a < l.end; ) {
          let e = a + 1;
          while (e < l.end && style[e] === style[a]) e++;
          let s = a;
          while (s < e && /\s/.test(text[s])) s++;
          if (s < e) {
            const x0 = lefts[li] + measure(text, style, l.start, s, size, hf), w = measure(text, style, s, e, size, hf);
            const look = hf ? { font: hf.font, weight: hf.weight, ...(hf.italic && { italic: true }), leading: 1.1, inks: { ...ink } } : { font: FONT, weight: style[a] & 1 ? BOLD : 400, ...(style[a] & 2 && { italic: true }), leading: 1.3, inks: { ...ink } };
            items.push({ type: "text", x: x0 - INSET, y: top - INSET, w: w + 2 * INSET + 4, h: pitch + 2 * INSET, text: text.slice(s, e), size, wrap: false, inset: INSET, ...look });
          }
          a = e;
        }
      });
      // A tip's words are underlined lightly, a link's in full ink.
      for (const [list, line] of [[tips, { weight: 2, inks: light }], [links, { weight: 1.5, inks: ink }]]) for (const m of list) {
        const at = raw.indexOf(m.phrase); // the words as typed: the same places as in text
        if (at < 0 || !m.phrase) continue;
        const end = at + m.phrase.length;
        lines.forEach((l, li) => {
          const a = Math.max(at, l.start), e = Math.min(end, l.end);
          if (e <= a) return;
          const x0 = lefts[li] + measure(text, style, l.start, a, size, hf), w = measure(text, style, a, e, size, hf), top = y + li * pitch;
          items.push({ type: "line", points: [x0, top + size * 1.12, x0 + w, top + size * 1.12], ...line });
          m.boxes.push({ x: x0 - 4, y: top - 2, w: w + 8, h: pitch + 4 });
        });
      }
      boxes.blocks.push({ x: INSET - 6, y: y - 3, w: W + 12, h: lines.length * pitch + 4 });
      y += lines.length * pitch;
    });
    return { art: { schema: "riso-artwork", version: 1, units: "px", swatches: { ink: { inks: { 0: 1 } } },
      items: [{ type: "frame", w: CARD, h: CARD, corner: 8, border: { width: 2.5, swatch: "ink" }, items }] },
      tips: tips.filter((t) => t.boxes.length), links: links.filter((l) => l.boxes.length), boxes, over: height() > BOTTOM - TOP };
  }

  // The instruction cards every deck ends with (the deck's own come first): built-in-cards.json, a deck
  // file of its own (edited in the maker at /make#built-in). Loaded once; `ready` says when.
  // Each in every interface language (built-in-cards.es.json…; English where there's none): STANDARD and
  // NOTICE are the current language's (i18n.lang).
  const LANGS = globalThis.i18n?.LANGS ?? ["en"], lang = () => (globalThis.i18n?.lang in BY_LANG ? globalThis.i18n.lang : "en");
  const BY_LANG = Object.fromEntries(LANGS.map((l) => [l, { std: [], note: [] }]));
  // A deck's own copy of a built-in card (a deck saved before they were built in): known by its words.
  const words = (c) => [c.heading ?? "", ...(c.blocks ?? []).map((b) => (b.type === "list" ? (b.items ?? []).join("\n") : b.text ?? ""))].join("\u0000");
  const STANDARD_WORDS = new Set();
  const isStandard = (c) => STANDARD_WORDS.has(words(c));
  // The notice card (who can see the board): notice-card.json's one card, edited at /make#notice. The board
  // puts it in the top right corner, with a line at its bottom saying who else is here.
  const cards = (file) => (typeof fetch === "function" ? fetch(file).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null))
    .then((d) => (Array.isArray(d?.instructions) ? d.instructions : []));
  const named = (name, l) => (l === "en" ? name : name.replace(/\.json$/, `.${l}.json`));
  const ready = Promise.all(LANGS.map((l) => Promise.all([cards(named("/built-in-cards.json", l)), cards(named("/notice-card.json", l))]).then(([std, note]) => {
    const b = BY_LANG[l];
    for (const c of std) { b.std.push(c); STANDARD_WORDS.add(words(c)); }
    if (note[0]) { b.note.push(note[0]); STANDARD_WORDS.add(words(note[0])); } // a deck's own copy of it shows once too
  }))).then(() => { for (const l of LANGS) for (const k of ["std", "note"]) if (!BY_LANG[l][k].length) BY_LANG[l][k] = BY_LANG.en[k]; });

  globalThis.instructionCards = { art, wrapLines, FACES, get STANDARD() { return BY_LANG[lang()].std; }, get NOTICE() { return BY_LANG[lang()].note; }, isStandard, ready, quotes };
})();
