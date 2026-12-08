// The fonts the riso press prints with, as files it can shape glyph by glyph (riso.artwork's `fonts`):
// the site's own (Zorzal, Sato, from cards.json's list) and the self-hosted free fonts in
// fonts-ofl/fonts.css (the Latin file of each face). Type in a font left out still prints, as lines.
// Shared by the board (index.html) and the maker (make.html).
(() => {
  let ofl; // the free fonts' faces, read once from the stylesheet
  /** The free fonts' Latin faces: [{ family, weight, italic, url }]. */
  async function oflFaces() {
    ofl ??= fetch("fonts-ofl/fonts.css")
      .then((r) => (r.ok ? r.text() : ""))
      .then((css) => {
        const out = [];
        for (const [, block] of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
          const get = (k) => block.match(new RegExp(`${k}\\s*:\\s*([^;]+)`))?.[1].trim();
          if (!get("unicode-range")?.startsWith("U+0000-00FF")) continue; // the Latin file only
          const url = get("src")?.match(/url\(([^)]+)\)/)?.[1].replace(/['"]/g, "");
          if (!url) continue;
          out.push({ family: get("font-family").replace(/['"]/g, ""), weight: Number(get("font-weight")) || 400, italic: get("font-style") === "italic", url: "fonts-ofl/" + url });
        }
        return out;
      })
      .catch(() => []);
    return ofl;
  }
  /** Every face to pass to riso.artwork: the site's own fonts (cards.json's `fonts`) and the free ones. */
  async function printFonts(own = []) {
    const mine = own.map((f) => ({ family: f.family, weight: f.weight || 400, italic: !!f.italic, url: f.url }));
    return [...mine, ...(await oflFaces())];
  }
  globalThis.printFonts = printFonts;
})();
