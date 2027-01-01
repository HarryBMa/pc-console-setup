/** Typed calls of the backend's methods (`main.py`). */

import { callable } from "@decky/api";
import type { Answer, Entries, Entry, Game, Host, Settings, Shortcut } from "./types";

export const scan = callable<
  [covers: boolean],
  Answer<{ version: string | null; hosts: Host[]; games: Game[] }>
>("scan");
export const getCover = callable<[path: string], Answer<{ url: string | null }>>("get_cover");
export const getKept = callable<
  [account: string],
  Answer<{ entries: Entries; shortcuts: Shortcut[] }>
>("get_kept");
export const saveEntry = callable<
  [account: string, key: string, entry: Entry | null],
  { ok: boolean }
>("save_entry");
export const getSettings = callable<[], Answer<{ settings: Settings }>>("get_settings");
export const setSettings = callable<[change: Partial<Settings>], { ok: boolean; settings: Settings }>(
  "set_settings",
);
