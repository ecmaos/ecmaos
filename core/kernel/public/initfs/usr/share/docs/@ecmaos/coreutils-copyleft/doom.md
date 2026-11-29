# doom

`man @ecmaos/coreutils-copyleft/doom`

## Synopsis

```
doom [-iwad FILE] [engine options]
```

## Description

id Software's Doom, run by the doomgeneric engine (GPL-2.0) in a window on SDL 3; it needs `wlcomp` running. The engine draws in software at 640x400 and the window scales it, so it can be resized.

The package brings the game data of [Freedoom](https://freedoom.github.io/) (`freedoom1.wad`, 0.13.0, BSD-3-Clause; its license and credits are in `/usr/share/licenses/freedoom`) as `/usr/share/games/doom/freedoom1.wad`, a place `doom` looks (the engine itself only looks in the current directory, so `doom` also checks `DOOMWADDIR`, `DOOMWADPATH` and `/usr/share/games/doom` when `-iwad` is not given and the current directory has none), so it starts with no options. Doom's own game data is not included: to play it, give the shareware `doom1.wad` or your own copy of Doom or Doom II with `-iwad`, or put it in the current directory or in `DOOMWADDIR`. Saved games and settings are written to the current directory.

Keys are Doom's own: the arrows move and turn, Ctrl fires, Space opens doors and switches, Alt strafes, Shift runs, Enter and Escape work the menu (`F1` to `F11` are the usual Doom function keys), and `1` to `7` pick weapons. Closing the window quits. Sound effects play through `/dev/dsp1`; there is no music yet (`-nosound` turns the effects off).
