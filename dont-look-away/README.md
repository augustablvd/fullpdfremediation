# Don't Look Away

A top-down pulp-noir adventure for the browser: a drive-in, a small town, the road west, Hollywood.
No build step and no dependencies. Open `index.html`. All art and music are generated in code.

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Move | Arrows / WASD | Left stick, D-pad |
| Interact, advance | Z, Enter, Space | A |
| Presence (hold in duels) | X, Shift | B, X, RT |
| Command wheel | C, Q | LB, RB |
| Notebook, options | Esc, P | Start |

The game is built for a phone held upright (it also runs in landscape and on desktop). On touch:

- Walk: tap where to go, or drag anywhere to steer
- Talk, look, enter: tap people, sparkles and doors
- Duels: press and hold, slide to follow the eyes, hit ADVANCE when they waver
- Command wheel: tap to read a command, tap again to say it
- Driving: hold and slide. Lipstick: trace with a finger

Options include a CRT filter and easier duels ("Steady nerves").

## Files

- `js/core.js` canvas, font, input, layers, saves
- `js/art.js`, `js/portraits.js` tiles, props, sprites, painted portraits
- `js/audio.js` the synthesised score and effects
- `js/engine.js` maps, collision, light, weather, dialogue
- `js/scenes.js` command wheel, duels, frights, driving, lipstick scene, menus
- `js/maps.js`, `js/story.js` locations and the six-chapter script

## Endings

`S.stay` decides. Choosing tender commands (`S.tender`) teaches Charley STAY, at Perdition (4 or more) or
the gas station (7 or more). Saying it after the last fright leads to The Brake; otherwise, The Wall.
