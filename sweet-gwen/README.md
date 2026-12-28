# Sweet Gwen: The Exposition of Desire

A 2D game in nine short chapters. Paris, 1955. Vanilla JavaScript, WebGL2 and Web Audio; no build step, no dependencies, no network.

## Run it

Serve this folder with any static server and open `index.html`:

    python3 -m http.server 8000

## Controls

| | Keyboard | Pad |
|---|---|---|
| Walk | WASD / arrows | stick, d-pad |
| Act, talk, read | E / Space / Enter | A |
| Run | Shift | B |
| Verb wheel | R | X |
| Watch (hold) | Q | Y |
| Notebook | N / Tab | Back |
| Pause | Esc | Start |

Touch controls appear on the first touch. Everything can be rebound in **Controls**. **Settings** has text speed, larger text, flicker, simpler lighting, and tap-instead-of-hold for SLACKEN.

## Where things are

Scripts load in the order listed in `index.html` and share one global scope.

| File | What |
|---|---|
| `00-core` | maths, input, settings, storage |
| `10-bake`, `11-figure`, `12-portrait` | sprite baking, the ink-and-paint characters, live portraits |
| `20-gl` | the lighting pipeline |
| `21-kit`, `22-props`, `30-zones` | materials, furniture, rooms |
| `40-engine`, `41-audio` | actors, camera, particles; score and foley, all synthesised |
| `45-knots`, `60-captive` | knot reading; the captivity verbs; walking about |
| `50-ui` | dialogue, notebook, menus, touch |
| `65-tableaux` | full-screen plates |
| `70-text`, `71-people` | notebook, thesis and book text; townspeople |
| `80`–`82-story` | the chapters |
| `90-main` | title, saves, chapter select |

A chapter is a list of steps (`stepDef(id, chapter, run)`). To add one, put it between two others in the same file.

Fonts: Limelight, EB Garamond and Special Elite (all SIL OFL or Apache licensed).
