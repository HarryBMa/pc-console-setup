/** Brings the Steam library in line with the PCs, now and whenever something may have changed. */

import { toaster } from "@decky/api";
import { artwork } from "./art";
import { getKept, getSettings, saveEntry, scan } from "./backend";
import { plan } from "./plan";
import * as steam from "./steam";
import type { Entries, Entry, Game, Host } from "./types";

const TICK_MS = 30_000;
const EVERY_MS = 15 * 60_000;
/** A gap this long between two ticks means that the box slept. */
const SLEPT_MS = 90_000;
/** What the network gets after a start or sleep before the PCs are asked. */
const SETTLE_MS = 12_000;
const LOAD_LIMIT_MS = 60_000;

export interface Status {
  /** What is being done, or null. */
  doing: string | null;
  done: number;
  total: number;
  problem: string | null;
  hosts: Host[];
  /** Games with a tile. */
  shown: number;
  held: number;
  /** When the last one finished, or null. */
  at: number | null;
}

export const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class Sync {
  status: Status = { doing: null, done: 0, total: 0, problem: null, hosts: [], shown: 0, held: 0, at: null };
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private due = 0;
  private seen = 0;
  private stopped = false;

  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private tell(change: Partial<Status>): void {
    this.status = { ...this.status, ...change };
    this.listeners.forEach((listener) => listener());
  }

  start(): void {
    this.stopped = false;
    this.seen = Date.now();
    this.due = this.seen + SETTLE_MS;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    setTimeout(() => void this.tick(), SETTLE_MS + 100);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    const now = Date.now();
    if (now - this.seen > SLEPT_MS) {
      this.due = now + SETTLE_MS;
      setTimeout(() => void this.tick(), SETTLE_MS + 100);
    }
    this.seen = now;
    if (this.stopped || now < this.due || this.running || steam.playing()) {
      return;
    }
    this.due = now + EVERY_MS;
    const answer = await getSettings();
    if (answer.ok && answer.settings.auto) {
      await this.run(false);
    }
  }

  /** One sync at a time; a second call waits for the one that runs. */
  run(asked: boolean): Promise<void> {
    this.running ??= this.sync(asked)
      .then(
        () => this.tell({ problem: null, at: Date.now() }),
        (error) => this.tell({ problem: wordsOf(error) }),
      )
      .finally(() => {
        this.running = null;
        this.due = Date.now() + EVERY_MS;
        this.tell({ doing: null, done: 0, total: 0 });
      });
    return this.running;
  }

  /** Syncs with settings that just changed: one under way has read the old ones. */
  async again(): Promise<void> {
    await this.running;
    await this.run(true);
  }

  /** Whether to leave the rest for later: a game started, or the plugin is going away. */
  private interrupted(asked: boolean): boolean {
    return this.stopped || (!asked && steam.playing());
  }

  private async sync(asked: boolean): Promise<void> {
    this.tell({ doing: "Asking your PCs", done: 0, total: 0 });
    const [found, its] = await Promise.all([scan(false), getSettings()]);
    if (!found.ok) {
      throw new Error(found.error?.message ?? "Nightjar gave no answer.");
    }
    if (!its.ok) {
      throw new Error("The settings could not be read.");
    }
    const { hosts, games } = found;
    this.tell({ hosts });

    const account = steam.account();
    const kept = await getKept(account);
    if (!kept.ok) {
      throw new Error("The saved list could not be read.");
    }
    const { entries, shortcuts } = kept;
    if (!(await steam.ready(Object.values(entries).map((entry) => entry.app_id), LOAD_LIMIT_MS))) {
      throw new Error("Steam has not loaded its library yet.");
    }
    const streamed = new Set([
      ...Object.values(entries).map((entry) => entry.app_id),
      ...shortcuts.filter((one) => games.some((game) => one.launch_options.endsWith(game.tail))).map((one) => one.app_id),
    ]);
    const todo = plan({
      hosts,
      games,
      entries,
      shortcuts,
      settings: its.settings,
      local: steam.installedHere(streamed),
      exists: steam.exists,
      asked,
    });

    const keep = async (key: string, entry: Entry | null) => {
      if (!(await saveEntry(account, key, entry)).ok) {
        throw new Error("The list of shortcuts could not be saved.");
      }
      if (entry) {
        entries[key] = entry;
      } else {
        delete entries[key];
      }
    };

    for (const { game, entry } of todo.adopt) {
      await keep(game.key, entry);
    }

    const tiles = () => this.tell({ shown: Object.keys(entries).length, held: todo.held });
    tiles();
    const total = todo.add.length + todo.update.length + todo.remove.length;
    let done = 0;
    const step = (doing: string) => this.tell({ doing, done: done++, total });

    await steam.collect([], todo.remove.map(({ entry }) => entry.app_id));
    for (const { key, entry } of todo.remove) {
      if (this.interrupted(asked)) return;
      step(`Removing ${entry.name}`);
      if (!entry.foreign) {
        await steam.remove(entry.app_id);
      }
      await keep(key, null);
    }
    for (const { game, entry } of todo.update) {
      if (this.interrupted(asked)) return;
      step(`Updating ${game.name}`);
      // The name the player gave it stays, unless the game itself has a new one.
      await steam.write(entry.app_id, { ...game, name: entry.ready && entry.name === game.name ? null : game.name });
      await keep(game.key, { ...entry, ...said(game), ready: true });
    }
    let added = 0;
    for (const game of todo.add) {
      if (this.interrupted(asked)) break;
      step(`Adding ${game.name}`);
      const app_id = await steam.create(game.name, game.exe);
      // Saved before anything else can fail, so that it is never made twice.
      await keep(game.key, { app_id, ...said(game), ready: false, art: false });
      await steam.write(app_id, game);
      await keep(game.key, { app_id, ...said(game), ready: true, art: false });
      added++;
    }

    await steam.collect(todo.shown.flatMap((key) => entries[key]?.app_id ?? []), []);
    tiles();
    await this.paint(asked, games, entries, keep);

    if (!asked && added > 0) {
      toaster.toast({
        title: "Nightjar Library",
        body: added === 1 ? `${todo.add[0].name} is in your library` : `${added} PC games are in your library`,
      });
    }
  }

  /** Gives new tiles their pictures. A game without a cover is asked for again at the next sync. */
  private async paint(
    asked: boolean,
    games: Game[],
    entries: Entries,
    keep: (key: string, entry: Entry) => Promise<void>,
  ): Promise<void> {
    const bare = (list: Game[]) => list.filter((game) => entries[game.key]?.ready && !entries[game.key].art);
    let waiting = bare(games);
    if (waiting.some((game) => !game.cover) && this.status.hosts.some((host) => host.live)) {
      this.tell({ doing: "Loading covers", done: 0, total: 0 });
      const again = await scan(true);
      if (again.ok) {
        waiting = bare(again.games);
      }
    }
    waiting = waiting.filter((game) => game.cover);
    for (const [index, game] of waiting.entries()) {
      if (this.interrupted(asked)) return;
      this.tell({ doing: `Cover of ${game.name}`, done: index, total: waiting.length });
      try {
        const pictures = await artwork(game.cover as string);
        if (pictures) {
          await steam.paint(entries[game.key].app_id, pictures);
          await keep(game.key, { ...entries[game.key], art: true });
        }
      } catch (error) {
        // One broken picture must not keep the rest from theirs.
        console.warn(`[Nightjar Library] ${game.name}: ${wordsOf(error)}`);
      }
    }
  }

  /** Takes every tile the plugin made out of Steam. */
  async clear(): Promise<number> {
    await this.running;
    const account = steam.account();
    const kept = await getKept(account);
    if (!kept.ok) {
      throw new Error("The saved list could not be read.");
    }
    const all = Object.entries(kept.entries);
    const work = async () => {
      await steam.collect([], all.map(([, entry]) => entry.app_id));
      for (const [index, [key, entry]] of all.entries()) {
        this.tell({ doing: `Removing ${entry.name}`, done: index, total: all.length });
        if (!entry.foreign) {
          await steam.remove(entry.app_id);
        }
        await saveEntry(account, key, null);
      }
      await steam.dropEmptyCollection();
    };
    this.running = work().finally(() => {
      this.running = null;
      this.tell({ doing: null, done: 0, total: 0 });
    });
    await this.running;
    this.tell({ shown: 0, held: 0 });
    return all.filter(([, entry]) => !entry.foreign).length;
  }
}

const said = (game: Game) => ({ name: game.name, exe: game.exe, launch_options: game.launch_options });
