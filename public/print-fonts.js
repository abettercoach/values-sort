// The fonts the riso press prints with, as files it can shape glyph by glyph (riso.artwork's `fonts`):
// the site's own (Zorzal, Sato, from cards.json's list), the self-hosted free fonts in fonts-ofl/fonts.css,
// and of the card font library (fonts-ofl/library.css) all of it or only the families asked for (the
// board: the ones its deck names, so players don't download the whole library). The Latin file of each
// face. Type in a font left out still prints, as lines. Shared by the board (index.html) and the maker
// (make.html).
(() => {
  const sheets = new Map(); // stylesheet → its faces, read once
  /** A stylesheet's Latin faces: [{ family, weight, italic, url }]. */
  function facesOf(sheet) {
    if (!sheets.has(sheet)) sheets.set(sheet, fetch("fonts-ofl/" + sheet)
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
      .catch(() => []));
    return sheets.get(sheet);
  }
  /** Every face to pass to riso.artwork: the site's own fonts (cards.json's `fonts`), the free ones, and
   *  of the library `library` (a set of family names), or all of it when it's left out. */
  async function printFonts(own = [], library) {
    const mine = own.map((f) => ({ family: f.family, weight: f.weight || 400, italic: !!f.italic, url: f.url }));
    const lib = (await facesOf("library.css")).filter((f) => !library || library.has(f.family));
    return [...mine, ...(await facesOf("fonts.css")), ...lib];
  }
  /** The families of the card font library. */
  printFonts.library = async () => [...new Set((await facesOf("library.css")).map((f) => f.family))];
  globalThis.printFonts = printFonts;
})();
