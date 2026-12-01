# Console look sources

This page was made with OpenAI GPT-6 in Codex for the local comparison of three portal looks. It is not published.

- `../shared/tape-player.js` supplies both games, their tapes and their `cart.json` metadata. The page reads the title, tagline, people, models and licence from `player.cart`.
- The starter's `README.md` supplies the screen resolution, palette, button count, chip and memory. Its `firmware/README.md`, under the MCP23017 pad, supplies the face button positions: D above, C left, B right, A below. Its `index.html` supplies the portrait shell arrangement.
- The starter's `CREDITS.md` supplies the description of AI work and human responsibility.
- The starter records 2.0 inch and 2.8 inch panels for different boards. It does not record the case dimensions. This illustration is not a measured case drawing. Its screen is 320 by 240 CSS pixels at 1x. The page marks actual size as unverified rather than claiming a physical size.
- The sharing link points to section 18 of the Spellbook. That section says sharing is not open yet. The page does not submit a game.

## Font

Commissioner is stored locally, with its original licence in `fonts/OFL.txt`.

Fetched on 2026-12-01 from the Google Fonts repository:

- https://github.com/google/fonts/tree/main/ofl/commissioner
- https://raw.githubusercontent.com/google/fonts/main/ofl/commissioner/Commissioner%5BFLAR%2CVOLM%2Cslnt%2Cwght%5D.ttf
- https://raw.githubusercontent.com/google/fonts/main/ofl/commissioner/OFL.txt

The fetched licence says: "This Font Software is licensed under the SIL Open Font License, Version 1.1."

## Player adaptations

The second game is a still cover on a phone. It uses the player's initial drawn frame. Play starts it from that frame. A desktop plays its tape at quarter speed. Taking over either game pauses the other one.

The shared player binds Tab to Select while the canvas has focus. Escape on this page pauses the game and focuses the nearby pause control so a keyboard visitor can leave the screen. A page listener resumes an already claimed game, because the shared player's `takeOver()` only acts on the first claim.

All page assets stay in this folder except the shared player. No font or media request leaves the page origin.
