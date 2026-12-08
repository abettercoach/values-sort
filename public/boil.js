// The boil levels a deck can set (press.texture.boil): the print shimmers, a new pull several times a
// second. One table for the board (play.js) and the maker's card editor (make-editor.mjs), so they boil
// the same. A level is a function of the press (its registration) giving riso.strands' press.boil.
// "off" is a still: rate 0 (an empty boil would boil at the press's defaults).
window.RISO_BOIL = {
  off: () => ({ rate: 0 }),
  // A new pull 8 times a second: the passes barely wobble (a fifth of full), and the texture
  // (pinholes, streaks, drift) moves at about a tenth.
  subtle: (press) => ({ rate: 8, registration: press.registrationDefault * 0.2, pinholes: 0.12, streaks: 0.1, drift: 0.1, mottle: 0 }),
  full: (press) => ({ rate: 12, registration: press.registrationDefault }),
};
