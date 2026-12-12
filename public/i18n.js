// The interface's words in each language, for the board (play.js) and the maker. A plain script (no module),
// like instruction-art.js: it sets globalThis.i18n.
//   i18n.lang: "en" or "es". The choice is kept in this browser; before one is made, the browser's own
//     language decides (Spanish if it's Spanish, else English).
//   i18n.t(key, n?): the words for key in the current language (English if Spanish has none); n picks
//     between a key's forms by count ({ one, other }) and fills in {n}.
//   i18n.set(lang): switch; calls every i18n.onChange(fn) listener.
//   i18n.file(name): a content file's name for this language ("notice-card.json" → "notice-card.es.json").
// Decks have their own language (a deck's `language`); this is only the interface around them.
(() => {
  const LANGS = ["en", "es"], KEY = "values-sort-lang";
  const WORDS = {
    en: {
      langName: "english",
      // board labels
      dragToStart: "drag to start",
      zoomAndPan: "zoom and pan",
      toExplore: "to explore",
      dragToPlay: "drag to play",
      turnOver: "turn over for definition",
      discardCard: "discard by dragging back to deck",
      discardNote: "discard to remove",
      instructions: "instructions",
      notes: "notes",
      note: "note",
      // the title, top left of the landing
      customDeck: "a custom deck made with",
      from: "from",
      // the notice card's last lines: who else is here (two lines, the corner shows only so much)
      visitors: { zero: "just you,\nfor now", one: "1 visitor\nis present", other: "{n} visitors\nare present" },
      // the end card
      endAll: "That's all the cards.\nFinished?", // two lines: all that shows of the end card, tucked in its corner
      endDone: "When you're done,",
      endFinish: "continue to finish",
      endOr: "or ",
      endReset: "start over",
      endResetSure: "start over? click again.",
      // a link's label, asked whether to leave; pressing someone else's card
      leaveFor: "leave for {where}? click again",
      notYours: "only its owner can move this card",
      editCard: "edit card",
      editLocked: "someone else is editing this card",
      editLockedCreator: "the deck's creator locked this card",
      // beside the flip button by a selection (a keyboard, or a touch screen)
      flipAll: "click or press space to flip all",
      flipAllTouch: "click to flip all",
      // on the deck's last card after a double-click spreads every card out
      spreadKeep: "keep",
      spreadBack: "put back",
    },
    es: {
      langName: "español",
      dragToStart: "arrastra para empezar",
      zoomAndPan: "acerca y desplaza",
      toExplore: "para explorar",
      dragToPlay: "arrastra para jugar",
      turnOver: "voltéala para ver su definición",
      discardCard: "descártala arrastrándola al mazo",
      discardNote: "descártala para borrarla",
      instructions: "instrucciones",
      notes: "notas",
      note: "nota",
      customDeck: "un mazo personalizado hecho con",
      from: "de",
      visitors: { zero: "solo tú,\npor ahora", one: "1 visitante\npresente", other: "{n} visitantes\npresentes" },
      endAll: "Esas son todas las tarjetas.\n¿Terminaste?",
      endDone: "Cuando termines,",
      endFinish: "continúa para terminar",
      endOr: "o ",
      endReset: "empieza de nuevo",
      endResetSure: "¿empezar de nuevo? haz clic otra vez.",
      leaveFor: "¿ir a {where}? haz clic otra vez",
      notYours: "solo quien la puso puede mover esta tarjeta",
      editCard: "editar tarjeta",
      editLocked: "alguien más está editando esta tarjeta",
      editLockedCreator: "quien creó el mazo bloqueó esta tarjeta",
      flipAll: "haz clic o pulsa espacio para voltearlas todas",
      flipAllTouch: "haz clic para voltearlas todas",
      spreadKeep: "mantener",
      spreadBack: "devolver",
    },
  };
  const stored = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  const fromBrowser = (typeof navigator !== "undefined" && /^es\b/i.test(navigator.language || "")) ? "es" : "en";
  const listeners = [];
  const i18n = {
    LANGS,
    lang: LANGS.includes(stored) ? stored : fromBrowser,
    t(key, n) {
      let w = WORDS[i18n.lang][key] ?? WORDS.en[key] ?? key;
      if (w && typeof w === "object") w = (n === 0 && w.zero) || (n === 1 ? w.one : w.other);
      return n == null ? w : String(w).replace("{n}", n);
    },
    name: (lang) => WORDS[lang].langName,
    set(lang) {
      if (!LANGS.includes(lang) || lang === i18n.lang) return;
      i18n.lang = lang;
      try { localStorage.setItem(KEY, lang); } catch {}
      if (typeof document !== "undefined") document.documentElement.lang = lang;
      for (const fn of listeners) fn(lang);
    },
    onChange(fn) { listeners.push(fn); },
    file: (name, lang = i18n.lang) => (lang === "en" ? name : name.replace(/\.json$/, `.${lang}.json`)),
  };
  if (typeof document !== "undefined") document.documentElement.lang = i18n.lang;
  globalThis.i18n = i18n;
})();
