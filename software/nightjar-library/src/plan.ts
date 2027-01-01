/** Decides what to change in the Steam library. Touches nothing itself. */

import type { Entries, Entry, Game, Host, Settings, Shortcut } from "./types";

/** The title without what differs between stores: marks, accents, punctuation and case. */
export function plain(title: string): string {
  return title
    .replace(/[®™©]/g, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const APPS =
  /^(desktop|low res desktop|virtual (desktop|display)|steam( big picture)?|big picture|playnite( fullscreen)?|xbox( app)?|epic games launcher|ea( app)?|ubisoft connect|battle net|gog galaxy|heroic( games launcher)?|remote input|input only|terminate)$/;

/** Whether the PC's entry is a desktop or a launcher and no game. */
export function isApp(name: string): boolean {
  return APPS.test(plain(name));
}

/** More games than this, and more than half of a PC's, do not vanish at once without a question. */
const MANY = 5;

export interface Plan {
  add: Game[];
  /** Shortcuts that start another copy of Nightjar now, or a game with a new name. */
  update: { game: Game; entry: Entry }[];
  /** Shortcuts somebody made before, now known as the game's tile. */
  adopt: { game: Game; entry: Entry }[];
  remove: { key: string; entry: Entry }[];
  /** Games gone from a PC in such a number that they stay until the player asks for a sync. */
  held: number;
  /** Every game that has a tile once this is done. */
  shown: string[];
}

export interface World {
  hosts: Host[];
  games: Game[];
  entries: Entries;
  shortcuts: Shortcut[];
  settings: Settings;
  /** Titles that run on this box itself. */
  local: string[];
  /** Whether Steam has the shortcut. */
  exists: (appId: number) => boolean;
  /** The player asked for this sync. */
  asked: boolean;
}

/** One game for each title: the one with a tile, else from a PC that is on, else with a cover. */
function distinct(games: Game[], world: World): Game[] {
  const on = new Set(world.hosts.filter((host) => host.live).map((host) => host.id));
  const worth = (game: Game) =>
    (world.entries[game.key] ? 4 : 0) + (on.has(game.host) ? 2 : 0) + (game.cover ? 1 : 0);
  const best = new Map<string, Game>();
  for (const game of games) {
    const title = plain(game.name) || game.key;
    const other = best.get(title);
    if (!other || worth(game) > worth(other)) {
      best.set(title, game);
    }
  }
  // Steam's importer names some games after their start menu entry.
  for (const title of [...best.keys()]) {
    if (title.startsWith("launch ") && best.has(title.slice(7))) {
      best.delete(title);
    }
  }
  return [...best.values()];
}

export function plan(world: World): Plan {
  const { hosts, games, entries, settings } = world;
  const local = new Set(world.local.map(plain));
  const wanted = distinct(
    games.filter(
      (game) =>
        !game.hidden &&
        (!settings.favourites_only || game.favourite) &&
        (settings.show_apps || !isApp(game.name)) &&
        !(settings.skip_installed && local.has(plain(game.name))),
    ),
    world,
  ).sort((a, b) => a.name.localeCompare(b.name));

  const result: Plan = { add: [], update: [], adopt: [], remove: [], held: 0, shown: [] };
  const ours = new Set(Object.values(entries).map((entry) => entry.app_id));
  for (const game of wanted) {
    result.shown.push(game.key);
    const entry = entries[game.key];
    if (entry && world.exists(entry.app_id)) {
      const same =
        entry.ready &&
        entry.name === game.name &&
        entry.exe === game.exe &&
        entry.launch_options === game.launch_options;
      if (!same && !entry.foreign) {
        result.update.push({ game, entry });
      }
      continue;
    }
    const made = world.shortcuts.find(
      (one) =>
        !ours.has(one.app_id) &&
        // Nightjar's own plugin points this one at whatever is started from its panel.
        one.name !== "Nightjar (Decky)" &&
        (one.launch_options === game.tail || one.launch_options.endsWith(` ${game.tail}`)) &&
        world.exists(one.app_id),
    );
    if (made) {
      ours.add(made.app_id);
      result.adopt.push({
        game,
        entry: {
          app_id: made.app_id,
          name: made.name,
          exe: game.exe,
          launch_options: made.launch_options,
          ready: true,
          art: true,
          foreign: true,
        },
      });
    } else {
      result.add.push(game);
    }
  }

  const shown = new Set(result.shown);
  const listed = new Set(games.map((game) => game.key));
  const paired = new Map(hosts.map((host) => [host.id, host]));
  const gone = new Map<string, { key: string; entry: Entry }[]>();
  const kept = new Map<string, number>();
  for (const [key, entry] of Object.entries(entries)) {
    const id = key.slice(0, key.indexOf("/"));
    const host = paired.get(id);
    kept.set(id, (kept.get(id) ?? 0) + 1);
    if (shown.has(key)) {
      continue;
    }
    if (listed.has(key) || !host) {
      // Left out by a setting, installed here now, or its PC is no longer in Nightjar.
      result.remove.push({ key, entry });
    } else if (host.live && host.error === null) {
      gone.set(id, [...(gone.get(id) ?? []), { key, entry }]);
    }
  }
  for (const [id, missing] of gone) {
    const empty = !games.some((game) => game.host === id);
    const many = missing.length > MANY && missing.length * 2 > (kept.get(id) ?? 0);
    // A PC that is still starting, or whose game drive is unplugged, lists next to nothing.
    if (empty || (many && !world.asked)) {
      result.held += missing.length;
    } else {
      result.remove.push(...missing);
    }
  }
  return result;
}
