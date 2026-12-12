# Free fonts, self-hosted

Google Fonts faces the cards and screens use, served from here so players' browsers don't fetch
fonts from Google. Each family is under the SIL Open Font License 1.1; its `OFL.txt` is in its
folder. Only the Latin and Latin Extended subsets are kept (Spanish and the IPA on the landing page
are in them).

`fonts.css` declares every face with its `unicode-range`. The files are the ones Google Fonts served
in December 2026 for the faces `index.html` loads (Inter, Space Grotesk, Bricolage Grotesque,
Fraunces, Rubik Mono One, Syne, DM Serif Display, IBM Plex Mono, Instrument Serif, Archivo Black).
Kept outside `fonts/` so they're served even when `FONTS_DIR` points `/fonts/` at the licensed fonts.

## The card font library

`library.css` declares more Google Fonts faces for card designs, each family under the SIL Open Font
License 1.1 (its `OFL.txt`, from the google/fonts repository, in its folder), Latin and Latin Extended
only, fetched in December 2026: Caveat, Patrick Hand, Shadows Into Light, Kalam, Gochi Hand, Reenie
Beanie, Indie Flower, Dancing Script, Sacramento (handwritten); Playfair Display, Libre Baskerville, Lora,
EB Garamond, Cormorant Garamond, Bodoni Moda, Abril Fatface, Young Serif, Gloock, Crimson Pro (serif);
Anton, Bebas Neue, Space Mono, Big Shoulders Display, Righteous, Shrikhand, Monoton, Bungee, Fredoka,
Unbounded. The maker offers all of them (`FONT_GROUPS` in `make-card-controls.mjs`); the board loads
only the ones its deck names (`print-fonts.js`), so players don't download the whole library.
