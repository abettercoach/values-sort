# Free fonts, self-hosted

Google Fonts faces the cards and screens use, served from here so players' browsers don't fetch
fonts from Google. Each family is under the SIL Open Font License 1.1; its `OFL.txt` is in its
folder. Only the Latin and Latin Extended subsets are kept (Spanish and the IPA on the landing page
are in them).

`fonts.css` declares every face with its `unicode-range`. The files are the ones Google Fonts served
in December 2026 for the faces `index.html` loads (Inter, Space Grotesk, Bricolage Grotesque,
Fraunces, Rubik Mono One, Syne, DM Serif Display, IBM Plex Mono, Instrument Serif, Archivo Black).
Kept outside `fonts/` so they're served even when `FONTS_DIR` points `/fonts/` at the licensed fonts.
