// Instruction cards as artwork: shared by the board (play.js) and the deck maker, so a card prints the
// same in both. A plain script (no module), like riso-strands.js: it sets globalThis.instructionCards.
//   instructionCards.art(card, n) → { art, tips }: card n's artwork (its heading, or its number if it
//     has none, then its blocks of text and lists) and its tips, each phrase underlined, with the boxes (card units) it's found by.
//   instructionCards.wrapLines(text, size, maxW, family, weight?) → { lines: [{ s, start }], width }
(() => {
  const CARD = 360, UI_FONT = "Space Grotesk";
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

  function art(c, n) {
    const INSET = 28, SIZE = 22, PITCH = SIZE * 1.3, FONT = "Space Grotesk";
    // The heading: as big as fits on a line (down to 26), wrapping past that.
    const head = c.heading?.trim() || String(n);
    let hs = 40;
    while (hs > 26 && wrapLines(head, hs, CARD - 2 * INSET, "Fraunces", 900).lines.length > 1) hs -= 2;
    const headH = wrapLines(head, hs, CARD - 2 * INSET, "Fraunces", 900).lines.length * hs * 1.1;
    const items = [{ type: "text", x: 0, y: 6, w: CARD, h: headH + 2 * INSET, text: head, font: "Fraunces", weight: 900, italic: true, size: hs, leading: 1.1, inks: { 0: 1 }, inset: INSET }];
    const tips = c.tips.map((t) => ({ text: t.text, phrase: t.phrase, boxes: [] }));
    let y = 26 + headH;
    for (const b of c.blocks) {
      const text = b.type === "list" ? b.items.map((t) => "• " + t).join("\n") : b.text;
      const { lines, width } = wrapLines(text, SIZE, CARD - 2 * INSET, FONT);
      const h = lines.length * PITCH + 2 * INSET;
      items.push({ type: "text", x: 0, y, w: CARD, h, text, font: FONT, weight: 400, size: SIZE, leading: 1.3, inks: { 1: 1 }, inset: INSET });
      for (const tip of tips) {
        const at = text.indexOf(tip.phrase);
        if (at < 0 || !tip.phrase) continue;
        const end = at + tip.phrase.length;
        lines.forEach((l, li) => {
          const a = Math.max(at, l.start), e = Math.min(end, l.start + l.s.length);
          if (e <= a) return;
          const x0 = INSET + width(l.s.slice(0, a - l.start)), w = width(l.s.slice(a - l.start, e - l.start)), top = y + INSET + li * PITCH;
          items.push({ type: "line", points: [x0, top + SIZE * 1.12, x0 + w, top + SIZE * 1.12], weight: 2, inks: { 1: 0.4 } });
          tip.boxes.push({ x: x0 - 4, y: top - 2, w: w + 8, h: PITCH + 4 });
        });
      }
      y += h - 16;
    }
    return { art: { schema: "riso-artwork", version: 1, units: "px", swatches: { ink: { inks: { 0: 1 } } },
      items: [{ type: "frame", w: CARD, h: CARD, corner: 8, border: { width: 2.5, swatch: "ink" }, items }] }, tips: tips.filter((t) => t.boxes.length) };
  }

  globalThis.instructionCards = { art, wrapLines };
})();
