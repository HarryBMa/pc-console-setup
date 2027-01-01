/**
 * The Steam client's own calls. They are not documented, so each is looked up when it is needed and
 * a missing one is an error in words. What is known about them comes from Nightjar's Decky plugin
 * (GPL-3.0) and the notes of decky-add-non-steam-games (BSD-3-Clause).
 */

const WAIT_MS = 5000;
const POLL_MS = 50;

interface Overview {
  appid: number;
  display_name?: string;
  app_type?: number;
  installed?: boolean;
  local_per_client_data?: { installed?: boolean };
  BIsShortcut?: () => boolean;
}

interface Collection {
  displayName?: string;
  allApps?: Overview[];
  AsDragDropCollection?: () => { AddApps(apps: Overview[]): void; RemoveApps(apps: Overview[]): void };
  Save?: () => Promise<unknown>;
  Delete?: () => Promise<unknown>;
}

interface Globals {
  SteamClient?: {
    Apps?: {
      AddShortcut?: (name: string, exe: string, startDir: string, options: string) => unknown;
      SetShortcutName?: (appId: number, name: string) => unknown;
      SetShortcutExe?: (appId: number, exe: string) => unknown;
      SetShortcutStartDir?: (appId: number, startDir: string) => unknown;
      SetShortcutLaunchOptions?: (appId: number, options: string) => unknown;
      RemoveShortcut?: (appId: number) => unknown;
      SetCustomArtworkForApp?: (appId: number, image: string, type: string, kind: number) => unknown;
    };
  };
  appStore?: { GetAppOverviewByAppID?: (appId: number) => Overview | null | undefined };
  collectionStore?: {
    allAppsCollection?: { allApps?: Overview[] };
    userCollections?: Collection[];
    NewUnsavedCollection?: (name: string, filter: undefined, apps: Overview[]) => Collection | undefined;
  };
  App?: { m_CurrentUser?: { strSteamID?: string } };
  SteamUIStore?: { MainRunningApp?: unknown };
}

const steam = () => globalThis as unknown as Globals;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const SHORTCUT = 1073741824;
const isShortcut = (app: Overview) =>
  typeof app.BIsShortcut === "function" ? app.BIsShortcut() : app.app_type === SHORTCUT;

function overview(appId: number): Overview | null {
  try {
    const app = steam().appStore?.GetAppOverviewByAppID?.(appId);
    return app && isShortcut(app) ? app : null;
  } catch {
    return null;
  }
}

/** Whether Steam has this shortcut. */
export function exists(appId: number): boolean {
  return overview(appId) !== null;
}

/** The SteamID64 of who is signed in. */
export function account(): string {
  return steam().App?.m_CurrentUser?.strSteamID || "default";
}

/** Whether a game or stream is running: nothing is changed under it. */
export function playing(): boolean {
  try {
    return Boolean(steam().SteamUIStore?.MainRunningApp);
  } catch {
    return false;
  }
}

/** Every app Steam shows, or null while the library still loads: its getter throws until then. */
function library(): Overview[] | null {
  try {
    const apps = steam().collectionStore?.allAppsCollection?.allApps;
    return Array.isArray(apps) && apps.length > 0 ? apps : null;
  } catch {
    return null;
  }
}

/**
 * Waits until Steam has loaded its library, and at least one of `known`. Without this, shortcuts that
 * only load slowly would look deleted and be made a second time.
 */
export async function ready(known: number[], limit: number): Promise<boolean> {
  const end = Date.now() + limit;
  while (Date.now() < end) {
    if (library() && (known.length === 0 || known.some(exists))) {
      return true;
    }
    await pause(500);
  }
  // All of them gone is possible too: the player deleted them, or Steam lost them.
  return library() !== null;
}

/** Titles of what runs on this box: installed Steam games, and shortcuts that are not `streamed`. */
export function installedHere(streamed: ReadonlySet<number>): string[] {
  return (library() ?? [])
    .filter((app) =>
      isShortcut(app)
        ? !streamed.has(app.appid) && !/^nightjar\b/i.test(app.display_name ?? "")
        : // `installed` alone is also true for a game on another PC that Steam could stream.
          (app.local_per_client_data?.installed ?? app.installed ?? false),
    )
    .map((app) => app.display_name ?? "")
    .filter(Boolean);
}

function apps() {
  const calls = steam().SteamClient?.Apps;
  if (
    !calls?.AddShortcut ||
    !calls.SetShortcutName ||
    !calls.SetShortcutExe ||
    !calls.SetShortcutStartDir ||
    !calls.SetShortcutLaunchOptions ||
    !calls.RemoveShortcut
  ) {
    throw new Error("This Steam version does not let plugins add shortcuts.");
  }
  return calls as Required<typeof calls>;
}

async function appears(appId: number): Promise<void> {
  const end = Date.now() + WAIT_MS;
  while (!exists(appId)) {
    if (Date.now() > end) {
      throw new Error("Steam did not confirm a new shortcut.");
    }
    await pause(POLL_MS);
  }
}

/** Makes an empty shortcut. Some Steam builds refuse one that comes with options, so those follow. */
export async function create(name: string, exe: string): Promise<number> {
  const appId = Number(await apps().AddShortcut(name, exe, "", ""));
  if (!Number.isInteger(appId) || appId === 0 || Math.abs(appId) > 0xffffffff) {
    throw new Error("Steam did not add the shortcut.");
  }
  return appId >>> 0;
}

/** Writes what the shortcut starts. The calls do nothing until Steam shows the shortcut. */
export async function write(
  appId: number,
  spec: { name: string | null; exe: string; start_dir: string; launch_options: string },
): Promise<void> {
  await appears(appId);
  const calls = apps();
  if (spec.name !== null) {
    await calls.SetShortcutName(appId, spec.name);
  }
  await calls.SetShortcutExe(appId, spec.exe);
  await calls.SetShortcutStartDir(appId, spec.start_dir);
  await calls.SetShortcutLaunchOptions(appId, spec.launch_options);
}

export async function remove(appId: number): Promise<void> {
  if (exists(appId)) {
    await apps().RemoveShortcut(appId);
  }
}

/** Steam's places for the pictures of a library entry. */
export const ART = { portrait: 0, hero: 1, wide: 3 } as const;
export type Artwork = Record<keyof typeof ART, string>;

/** Sets pictures given as `data:image/...;base64,...`. */
export async function paint(appId: number, artwork: Artwork): Promise<void> {
  const set = steam().SteamClient?.Apps?.SetCustomArtworkForApp;
  if (!set) {
    throw new Error("This Steam version does not let plugins set artwork.");
  }
  for (const [place, url] of Object.entries(artwork)) {
    const type = url.startsWith("data:image/jpeg") ? "jpg" : "png";
    await set.call(
      steam().SteamClient?.Apps,
      appId,
      url.slice(url.indexOf(",") + 1),
      type,
      ART[place as keyof Artwork],
    );
  }
}

export const COLLECTION = "Nightjar";

/** Puts shortcuts into the plugin's collection and takes others out. Anything else in it stays. */
export async function collect(add: number[], drop: number[]): Promise<void> {
  const store = steam().collectionStore;
  let collection = store?.userCollections?.find((one) => one.displayName === COLLECTION);
  const inside = new Set((collection?.allApps ?? []).map((app) => app.appid >>> 0));
  const overviews = (ids: number[]) => ids.map(overview).filter((app): app is Overview => app !== null);
  const adding = overviews(add.filter((id) => !inside.has(id)));
  const dropping = overviews(drop.filter((id) => inside.has(id)));
  if (adding.length === 0 && dropping.length === 0) {
    return;
  }
  if (!collection) {
    collection = store?.NewUnsavedCollection?.(COLLECTION, undefined, []);
  }
  const edit = collection?.AsDragDropCollection?.();
  if (!collection?.Save || !edit) {
    throw new Error("This Steam version does not let plugins make collections.");
  }
  if (adding.length > 0) {
    edit.AddApps(adding);
  }
  if (dropping.length > 0) {
    edit.RemoveApps(dropping);
  }
  await collection.Save();
}

/** Deletes the plugin's collection once nothing is left in it. */
export async function dropEmptyCollection(): Promise<void> {
  const collection = steam().collectionStore?.userCollections?.find((one) => one.displayName === COLLECTION);
  if (collection && (collection.allApps ?? []).length === 0) {
    await collection.Delete?.();
  }
}
