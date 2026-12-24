# Test scripts

The throwaway scripts behind `TEST-REPORT.md`. They aren't part of the game or of
`npm test`, and need not be merged. Each starts its own server with a temporary save
folder and mutes the game. Build first (`npm run build`), then give a free port:

    node --import tsx qa/net.mjs 4700

They need Playwright with Chromium (looked for under `/usr/local`).

| Script | Checks |
| --- | --- |
| `kbd` | Keyboard only |
| `net`, `trouble` | Lost connections and the notice about them |
| `ident` | Names, codes, refreshing, two windows, late joiners, window sizes |
| `duel`, `world`, `world2`, `well` | Duels and everything around the realm |
| `gmbox` | The Game Master's buttons during the Adventure |
| `lamps` | All lamps lit, a hidden tab, a high-density screen |
| `text` | Hostile and odd text; the export in two Markdown readers |
| `gmstage` | The GM leaving in every stage; damaged saves |
| `tour`, `crowd` | Screenshots of every stage; a party of 35 |
| `soak` | Many heroes, a slow network, a slow computer |
| `webkit`, `wkrun.sh`, `ffrun.sh` | The whole game in WebKit and in Firefox |
| `retro/` | A full retro of 15; needs `puppeteer-core` |

Known to fail although the game is right: in `world` and `world2`, steering a hero to
one lamp and away from the well (`lamps` and `well` cover both). The two failures in
`text` are the open Markdown point in the report.
