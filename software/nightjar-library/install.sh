#!/usr/bin/env bash
# Installs Nightjar and the Nightjar Library plugin on a Linux box that runs Steam in Game Mode.
# Run it as your own user:   bash install.sh
# It takes nightjar-library.zip from its own folder, or else from the repository.
set -euo pipefail

REPO=https://raw.githubusercontent.com/HarryBMa/pc-console-setup
# The second is the branch this is on until it is merged.
BRANCHES="main nightjar-library"
APP=io.github.ramazankara.nightjar
REF=https://ramazankara.github.io/nightjar/flatpak/nightjar.flatpakref
FLATHUB=https://dl.flathub.org/repo/flathub.flatpakrepo
PLUGINS="$HOME/homebrew/plugins"
# Empty when it is piped into bash: then there is no folder of its own.
SELF="${BASH_SOURCE[0]:-}"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n%s\n' "$*" >&2; exit 1; }

# An add-on of the runtime: its id, its name, and what is missing without it.
add() {
    flatpak info "$1//$branch" >/dev/null 2>&1 && return
    say "Installing $2..."
    flatpak remote-add --user --if-not-exists flathub "$FLATHUB"
    flatpak install --user -y flathub "$1//$branch" || echo "That did not work. Nightjar runs without it, but $3."
}

# Read as a whole before it starts, so that nothing it runs can eat the rest when it is piped in.
main() {
    [ "$(id -u)" -ne 0 ] || die "Run this as your own user, without sudo. It asks for your password when it needs it."
    command -v flatpak >/dev/null || die "Flatpak is missing. On CachyOS or Arch: sudo pacman -S flatpak   Then run this again."
    command -v curl >/dev/null || die "curl is missing. On CachyOS or Arch: sudo pacman -S curl"
    command -v python3 >/dev/null || die "Python 3 is missing. On CachyOS or Arch: sudo pacman -S python"
    [ -d "$PLUGINS" ] || die "Decky Loader is missing. Install it from https://decky.xyz, restart Steam, then run this again."

    if flatpak info "$APP" >/dev/null 2>&1; then
        say "Nightjar is installed already."
    else
        say "Installing Nightjar..."
        flatpak remote-add --user --if-not-exists flathub "$FLATHUB"
        flatpak install --user -y --from "$REF"
    fi

    runtime="$(flatpak info --show-runtime "$APP" 2>/dev/null || true)"
    branch="${runtime##*/}"
    if [ -n "$branch" ]; then
        if grep -qs 0x8086 /sys/class/drm/card*/device/vendor; then
            add org.freedesktop.Platform.VAAPI.Intel "Intel video decoding" "decodes on the processor"
        fi
        add org.freedesktop.Platform.VulkanLayer.gamescope "gamescope's HDR and VRR layer" "may show no HDR in Game Mode"
    fi

    new="$(mktemp -d)"
    trap 'rm -rf "$new"' EXIT
    zip="$(dirname "$SELF")/nightjar-library.zip"
    if [ -z "$SELF" ] || [ ! -f "$zip" ]; then
        say "Downloading the plugin..."
        zip="$new/nightjar-library.zip"
        for from in $BRANCHES; do
            curl -fsSL --proto '=https' -o "$zip" "$REPO/$from/software/nightjar-library/nightjar-library.zip" 2>/dev/null && break
        done
        [ -s "$zip" ] || die "The download from $REPO failed. Is the box online?"
    fi

    say "Installing the plugin (this needs your password: Decky's folder belongs to root)..."
    python3 -I -m zipfile -e "$zip" "$new"
    [ -f "$new/Nightjar Library/plugin.json" ] || die "nightjar-library.zip is damaged."
    sudo rm -rf "$PLUGINS/Nightjar Library"
    sudo cp -r "$new/Nightjar Library" "$PLUGINS/"
    sudo chown -R root:root "$PLUGINS/Nightjar Library"
    sudo chmod -R u=rwX,go=rX "$PLUGINS/Nightjar Library"
    sudo systemctl restart plugin_loader

    say "Done."
    cat <<'T'
Once, if you have not yet: open Nightjar and pair your PC.
   flatpak run io.github.ramazankara.nightjar
Then go to Game Mode. The games appear on their own; the first time takes a minute or two.
Quick Access menu (...) > Decky > Nightjar Library shows the progress.
T
}

main
