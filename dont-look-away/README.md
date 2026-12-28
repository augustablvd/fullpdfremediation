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

Touch controls appear on phones. Options include a CRT filter and easier duels ("Steady nerves").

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
