# Nightjar Library

A [Decky Loader](https://decky.xyz) plugin for a TV box that runs Steam in Game Mode (gamescope).
It keeps the games of your paired PCs in the Steam library, next to the ones installed on the box.
Start one and [Nightjar](https://github.com/RamazanKara/nightjar) wakes the PC and streams it. Quit,
and you are back in Steam.

Nightjar's own Decky plugin adds games one at a time. This one does all of them, and keeps up.

## Install

You need [Decky Loader](https://decky.xyz). In a terminal on the box, as your own user:

```bash
curl -fsSL https://raw.githubusercontent.com/HarryBMa/pc-console-setup/nightjar-library-v1.0.0/software/nightjar-library/install.sh | bash
```

It installs Nightjar too, if it is missing. Then open Nightjar once and pair your PC.

Or, with Nightjar already there, without a terminal: turn on Decky's settings > General > Developer
mode, and enter this under Developer > Install Plugin from URL:

```
https://raw.githubusercontent.com/HarryBMa/pc-console-setup/nightjar-library-v1.0.0/software/nightjar-library/nightjar-library.zip
```

To update, do the same again. Settings and tiles stay.

**Two streaming hosts on one PC?** Pair the one that lists your games. Rubylight installed beside
Apollo or Sunshine has its own port, 48589 by default, and shows up as *<PC> (Rubylight)*. If it does
not, add `<PC's address>:48589` by hand.

## What it does

- **When:** 12 seconds after Steam starts, after sleep, every 15 minutes, and on **Sync now**. Never
  while a game runs, except when you ask.
- **Where:** in the library, and in the collection **Nightjar**. With
  [Deck Shelves](https://github.com/santojon/Deck-Shelves), make one shelf for installed games and one
  for this collection.
- **One tile per game.** Titles that differ only in marks or punctuation count as one (*Diablo® IV*
  and *Diablo IV*). A game installed on the box has no second tile; uninstall it and the streamed one
  comes back.
- **The PC is off:** nothing changes. The tiles stay and wake it.
- **A game leaves the PC:** its tile goes. If most of them vanish at once, as with an unplugged drive,
  they stay until you press **Sync now**.
- **To keep a game out,** hide it in Nightjar. A tile you delete in Steam comes back.
- **Names and artwork you change** in Steam stay yours.
- **Tiles made before,** with Nightjar's own plugin for instance, are used as they are.

## What it touches

- Steam shortcuts it made itself, and the collection **Nightjar**. It writes no Steam file.
- `~/homebrew/settings/Nightjar Library/`: its settings, and which shortcut belongs to which game.
- It never talks to your PCs. It asks the installed Nightjar
  ([`nightjar json`](https://github.com/RamazanKara/nightjar/blob/main/docs/json-interface.md)).

**To remove it:** press **Remove all from Steam** first, then uninstall it in Decky.

## Build

Node.js 22.18 or later, and Python 3:

```bash
npm ci --ignore-scripts
npm test
npm run package     # nightjar-library.zip
```

The ZIP is kept in this folder, because the addresses above point at it. For a new version: raise the
number in `package.json`, `install.sh` and those addresses, run `npm run package`, commit, and push the
tag `nightjar-library-v<version>`.

| File | What |
| --- | --- |
| `src/plan.ts` | Decides what to add, change and remove. Touches nothing, so it is easy to test |
| `src/sync.ts` | When to sync, and carrying out the plan |
| `src/steam.ts` | Steam's own, undocumented calls. Look here first if a Steam update breaks something |
| `src/art.ts` | Makes Steam's three pictures from one cover |
| `src/panel.tsx` | The page in the Quick Access menu |
| `main.py`, `py_modules/` | Asks Nightjar, and remembers the shortcuts |

## License

GPL-3.0-only. Parts come from Nightjar's Decky plugin by RamazanKara (GPL-3.0).
