import assert from "node:assert/strict";
import test from "node:test";
import { isApp, plain, plan } from "../src/plan.ts";

const game = (ref, name = ref, more = {}) => ({
  key: `${more.host ?? "pc"}/${ref}`, host: "pc", name, favourite: false, hidden: false, cover: null,
  exe: "/usr/bin/flatpak", start_dir: "/usr/bin", tail: `stream pc ${ref}`,
  launch_options: `run nightjar stream pc ${ref}`, ...more,
});
const entry = (one, app_id, more = {}) => ({
  app_id, name: one.name, exe: one.exe, launch_options: one.launch_options, ready: true, art: true, ...more,
});
const pc = { id: "pc", name: "PC", state: "on", live: true, error: null };
const world = (more) => ({
  hosts: [pc], games: [], entries: {}, shortcuts: [], local: [], exists: () => true, asked: false,
  settings: { auto: true, skip_installed: true, favourites_only: false, show_apps: false }, ...more,
});
const names = (list) => list.map((one) => one.name ?? one.game?.name ?? one.entry.name);

test("titles of different stores compare as one", () => {
  for (const [a, b] of [
    ["Diablo® IV", "Diablo IV"],
    ["HELLDIVERS™ 2", "Helldivers 2"],
    ["Ratchet & Clank - Rift Apart", "Ratchet & Clank: Rift Apart"],
    ["Pokémon Trading Card Game", "pokemon trading card game"],
    ["Marvel’s Spider-Man", "Marvel's Spider-Man"],
  ]) assert.equal(plain(a), plain(b));
  assert.notEqual(plain("XCOM"), plain("XCOM 2"));
  assert.notEqual(plain("Hades"), plain("Hades II"));
});

test("desktops and launchers are no games", () => {
  for (const name of ["Desktop", "Steam Big Picture", "PlayNite", "Playnite (Fullscreen)", "Battle.net"]) assert.ok(isApp(name), name);
  for (const name of ["Minecraft Launcher", "Steamworld Dig", "Control"]) assert.ok(!isApp(name), name);
});

test("adds what is wanted, once for each title", () => {
  const todo = plan(world({
    games: [game("1", "Desktop"), game("2", "Diablo® IV"), game("3", "Diablo IV", { cover: "/3" }), game("4", "Hades"),
      game("5", "Secret", { hidden: true }), game("6", "XCOM: Chimera Squad"), game("7", "Launch XCOM - Chimera Squad")],
    local: ["HADES"],
  }));
  assert.deepEqual(todo.add.map((one) => one.key), ["pc/3", "pc/6"]);
  assert.deepEqual(todo.remove, []);
});

test("a second sync changes nothing", () => {
  const games = [game("2", "Diablo® IV"), game("3", "Diablo IV", { cover: "/3" }), game("4", "Hades")];
  // The one without a cover came first: it keeps the tile.
  const entries = { "pc/2": entry(games[0], 2), "pc/4": entry(games[2], 4) };
  const todo = plan(world({ games, entries }));
  assert.deepEqual([todo.add, todo.update, todo.adopt, todo.remove, todo.held], [[], [], [], [], 0]);
});

test("a game installed here gives up its streamed tile, and gets it back", () => {
  const hades = game("4", "Hades");
  const entries = { "pc/4": entry(hades, 4) };
  assert.deepEqual(names(plan(world({ games: [hades], entries, local: ["Hades"] })).remove), ["Hades"]);
  assert.deepEqual(names(plan(world({ games: [hades] })).add), ["Hades"]);
});

test("nothing is removed for a PC that is off or failed", () => {
  const entries = { "pc/4": entry(game("4", "Hades"), 4) };
  for (const host of [{ ...pc, state: "away", live: false }, { ...pc, live: false, error: "no answer" }]) {
    assert.deepEqual(plan(world({ hosts: [host], entries })).remove, []);
  }
});

test("a PC taken out of Nightjar takes its games along", () => {
  assert.equal(plan(world({ hosts: [], entries: { "pc/4": entry(game("4"), 4) } })).remove.length, 1);
});

test("one uninstalled game goes; many at once wait for the player, and an empty list removes nothing", () => {
  const games = Array.from({ length: 20 }, (_, i) => game(`${i}`, `Game ${i}`));
  const entries = Object.fromEntries(games.map((one, i) => [one.key, entry(one, 100 + i)]));
  assert.equal(plan(world({ games: games.slice(1), entries })).remove.length, 1);
  const few = plan(world({ games: games.slice(0, 3), entries }));
  assert.deepEqual([few.remove.length, few.held], [0, 17]);
  assert.equal(plan(world({ games: games.slice(0, 3), entries, asked: true })).remove.length, 17);
  const none = plan(world({ games: [], entries, asked: true }));
  assert.deepEqual([none.remove.length, none.held], [0, 20]);
});

test("a tile somebody else made is used, never changed and never doubled", () => {
  const hades = game("4", "Hades");
  const shortcuts = [
    { app_id: 9, name: "Nightjar (Decky)", launch_options: hades.launch_options },
    { app_id: 8, name: "My Hades", launch_options: "run --branch=beta nightjar stream pc 4" },
  ];
  const todo = plan(world({ games: [hades], shortcuts }));
  assert.deepEqual([todo.add.length, todo.adopt[0].entry.app_id, todo.adopt[0].entry.foreign], [0, 8, true]);
  const entries = { "pc/4": todo.adopt[0].entry };
  assert.deepEqual(plan(world({ games: [hades], shortcuts, entries })).update, []);
});

test("writes again what was cut off, moved to another copy or got a new name", () => {
  const hades = game("4", "Hades");
  for (const old of [{ ready: false }, { exe: "/home/x/Nightjar.AppImage" }, { name: "Hades (beta)" }]) {
    assert.equal(plan(world({ games: [hades], entries: { "pc/4": entry(hades, 4, old) } })).update.length, 1);
  }
});

test("a shortcut Steam lost is made again", () => {
  const hades = game("4", "Hades");
  const todo = plan(world({ games: [hades], entries: { "pc/4": entry(hades, 4) }, exists: () => false }));
  assert.deepEqual(names(todo.add), ["Hades"]);
});

test("the PC that is on wins over one that is off", () => {
  const hosts = [{ ...pc, id: "off", live: false, state: "away" }, pc];
  const games = [game("1", "Hades", { host: "off", cover: "/1" }), game("2", "Hades")];
  assert.deepEqual(plan(world({ hosts, games })).add.map((one) => one.host), ["pc"]);
});
