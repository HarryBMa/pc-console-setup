/** The page in the Quick Access menu. */

import { toaster } from "@decky/api";
import {
  ButtonItem,
  ConfirmModal,
  Field,
  PanelSection,
  PanelSectionRow,
  ProgressBarWithInfo,
  ToggleField,
  showModal,
} from "@decky/ui";
import { useEffect, useReducer, useState } from "react";
import { getSettings, setSettings } from "./backend";
import { type Sync, wordsOf } from "./sync";
import { COLLECTION } from "./steam";
import type { Host, Settings } from "./types";

const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;

function ago(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${count(minutes, "minute", "minutes")} ago`;
  return `at ${new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

function stateOf(host: Host): string {
  if (host.error !== null) return host.error;
  const away = host.can_wake ? "Asleep or off. Wakes when you start a game" : "Asleep or off";
  return { on: "On", playing: "Playing", away }[host.state];
}

const SWITCHES: { key: keyof Settings; label: string; description: string }[] = [
  { key: "auto", label: "Keep in sync", description: "At start, after sleep and every 15 minutes" },
  { key: "skip_installed", label: "Hide games installed here", description: "One tile per game: the local one" },
  { key: "favourites_only", label: "Favourites only", description: "Games you starred in Nightjar" },
  { key: "show_apps", label: "Show desktop and launchers", description: "Desktop, Steam Big Picture, Playnite" },
];

export function Panel({ sync }: { sync: Sync }) {
  const [, redraw] = useReducer((turn: number) => turn + 1, 0);
  const [settings, keep] = useState<Settings | null>(null);
  useEffect(() => sync.listen(redraw), [sync]);
  useEffect(() => void getSettings().then((answer) => answer.ok && keep(answer.settings)), []);

  const { doing, done, total, problem, hosts, shown, held, at } = sync.status;
  const change = async (key: keyof Settings, value: boolean) => {
    keep((old) => old && { ...old, [key]: value });
    keep((await setSettings({ [key]: value })).settings);
    if (key !== "auto") {
      await sync.again();
    }
  };
  const clear = () =>
    showModal(
      <ConfirmModal
        strTitle="Remove the PC games from Steam?"
        strDescription="This removes only the tiles this plugin made, and turns Keep in sync off. The games stay on your PC, and Sync now brings the tiles back."
        strOKButtonText="Remove tiles"
        onOK={() =>
          void (async () => {
            keep((await setSettings({ auto: false })).settings);
            const gone = await sync.clear();
            toaster.toast({ title: "Nightjar Library", body: `${count(gone, "tile", "tiles")} removed` });
          })().catch((error) => toaster.toast({ title: "Nightjar Library", body: wordsOf(error) }))
        }
      />,
    );

  return (
    <>
      <PanelSection>
        {doing !== null ? (
          <PanelSectionRow>
            <ProgressBarWithInfo
              sOperationText={doing}
              description={total > 0 ? `${done + 1} of ${total}` : undefined}
              nProgress={total > 0 ? (done / total) * 100 : 0}
              indeterminate={total === 0}
              bottomSeparator="none"
            />
          </PanelSectionRow>
        ) : (
          <PanelSectionRow>
            <Field
              label={problem ? "Could not sync" : at ? `${count(shown, "PC game", "PC games")} in Steam` : "Not synced yet"}
              description={problem ?? (at ? `In the collection ${COLLECTION}. Checked ${ago(at)}` : undefined)}
              bottomSeparator="none"
            />
          </PanelSectionRow>
        )}
        <PanelSectionRow>
          <ButtonItem layout="below" disabled={doing !== null} onClick={() => void sync.run(true)}>
            Sync now
          </ButtonItem>
        </PanelSectionRow>
        {held > 0 && (
          <PanelSectionRow>
            <Field
              label={`${count(held, "game is", "games are")} missing on the PC`}
              description="Kept in Steam in case a drive is unplugged. Sync now removes them if the PC still lists other games."
              bottomSeparator="none"
            />
          </PanelSectionRow>
        )}
      </PanelSection>
      {at !== null && (
        <PanelSection title="Your PCs">
          {hosts.length === 0 && (
            <PanelSectionRow>
              <Field
                label="No PC is paired"
                description="Open Nightjar once and pair your PC. Its games then show up here."
                bottomSeparator="none"
              />
            </PanelSectionRow>
          )}
          {hosts.map((host) => (
            <PanelSectionRow key={host.id}>
              <Field label={host.name} description={stateOf(host)} bottomSeparator="none" />
            </PanelSectionRow>
          ))}
        </PanelSection>
      )}
      <PanelSection title="Options">
        {settings &&
          SWITCHES.map(({ key, label, description }) => (
            <PanelSectionRow key={key}>
              <ToggleField
                label={label}
                description={description}
                checked={settings[key]}
                onChange={(value) => void change(key, value)}
              />
            </PanelSectionRow>
          ))}
        <PanelSectionRow>
          <ButtonItem layout="below" disabled={doing !== null} onClick={clear}>
            Remove all from Steam
          </ButtonItem>
        </PanelSectionRow>
      </PanelSection>
    </>
  );
}
