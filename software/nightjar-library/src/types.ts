/** What the backend (`main.py`) answers. */

export type Answer<T> =
  | ({ ok: true; error?: undefined } & T)
  | { ok: false; error?: { code: string; message: string } };

export interface Host {
  id: string;
  name: string;
  state: "on" | "playing" | "away";
  can_wake: boolean;
  /** The list below is what the PC says now, and not the last one it sent. */
  live: boolean;
  error: string | null;
}

/** A game on a PC, with what its Steam shortcut must say. */
export interface Game {
  key: string;
  host: string;
  name: string;
  favourite: boolean;
  hidden: boolean;
  cover: string | null;
  exe: string;
  start_dir: string;
  launch_options: string;
  /** The end of `launch_options`, the same for every copy of Nightjar. */
  tail: string;
}

/** A Steam shortcut of a game. */
export interface Entry {
  app_id: number;
  name: string;
  exe: string;
  launch_options: string;
  /** Everything was written to the shortcut. */
  ready: boolean;
  art: boolean;
  /** Somebody else added it: it counts as the game's tile and is never changed or removed. */
  foreign?: boolean;
}

export type Entries = Record<string, Entry>;

/** A shortcut in Steam's own file. */
export interface Shortcut {
  app_id: number;
  name: string;
  launch_options: string;
}

export interface Settings {
  auto: boolean;
  skip_installed: boolean;
  favourites_only: boolean;
  show_apps: boolean;
}
