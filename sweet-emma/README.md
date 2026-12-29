# Sweet Emma: The Exposition of Desire

A 2D game in nine short chapters, set at an exposition of eroticism in Paris in 1955. Emma’s thesis is due tonight. Five pages of it are missing, they have to come from life, and if they aren’t in the night porter’s hands by the six o’clock bell she doesn’t graduate.

For adults: three people become lovers, and there is rope, dominance and submission, all of it asked for. The writing says so openly; nobody in the pictures is undressed. Vanilla JavaScript, WebGL2 and Web Audio; no build step, no dependencies, no network.

Made for a phone held upright: the picture on top, the page and the thumb controls below. It also plays sideways, and on a computer.

## Run it

Serve this folder with any static server and open `index.html`:

    python3 -m http.server 8000

## Controls

**Touch.** Slide a thumb below the picture to walk (push to the edge to run), or tap the picture to go there. Tap a person, a thing or a door to walk over and see to it. The red button always says what it will do. Read a knot by swiping up for over and down for under, or with the two big buttons.

| | Keyboard | Pad |
|---|---|---|
| Walk | WASD / arrows | stick, d-pad |
| Act, talk, read | E / Space / Enter | A |
| Run | Shift | B |
| Verb wheel | R | X |
| Watch (hold) | Q | Y |
| Notebook | N / Tab | Back |
| Pause | Esc | Start |

Keys and pad buttons can be rebound in **Controls**. **Settings** has text speed, larger text, flicker, simpler lighting, and tap-instead-of-hold for SLACKEN.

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
| `50-ui` | dialogue, notebook, menus, page layout |
| `52-hands` | touch: thumb-stick, tap-to-walk path finding, buttons that name themselves |
| `65-tableaux`, `66-poster` | full-screen plates; the title poster and the neon |
| `70-text`, `71-people` | notebook, thesis and book text; townspeople |
| `80`–`82-story` | the chapters |
| `90-main` | title, saves, chapter select |

A chapter is a list of steps (`stepDef(id, chapter, run)`). To add one, put it between two others in the same file.

Fonts: Limelight, EB Garamond and Special Elite (all SIL OFL or Apache licensed).
