# What Laura Meant

A 2D narrative game in seven chapters, set in a Midwestern sorority house in 1957. No build step and no dependencies: open `index.html` in a browser. Fonts come from Google Fonts, with fallbacks offline.

| File | Holds |
| --- | --- |
| `story.js` | Every line, scene, room, calendar board and station beat, as data. The script format is described at the top. |
| `engine.js` | The two registers, exploration, hiding, arranging, the diary, the stealth hallway, the station clock, endings, saves |
| `art.js` | Characters, scenery and the cover, all drawn in code. Shapes are laid in smoothly, then `paintify()` repaints them in brush strokes like the gouache covers of the period |
| `audio.js` | Solo piano, and the dance band behind the wall |

Tests need Playwright with Chromium and can run side by side:

    node test/play.cjs close take      # whole game; expects Spoken
    node test/play.cjs wide take       # expects Kept
    node test/play.cjs wide beth       # expects Written
    node test/checks.cjs               # stealth, half hour, saves, input, screen sizes; add names to run some
