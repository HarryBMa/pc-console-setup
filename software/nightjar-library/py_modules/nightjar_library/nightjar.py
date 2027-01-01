"""Finds the installed Nightjar and asks it in JSON (`nightjar json`, its docs/json-interface.md).

Shortened from Nightjar's own Decky plugin (github.com/RamazanKara/nightjar, decky/, GPL-3.0).
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

from ._compat import shlex_join

try:
    import pwd
except ImportError:
    pwd = None  # type: ignore[assignment]

APP_ID = "io.github.ramazankara.nightjar"
# The JSON interface this plugin was written for. A higher number may mean something else.
INTERFACE = 1
# What Nightjar before 8.0.2 answers to `json`.
EXIT_USAGE = 64

FIND_TIMEOUT = 10.0
ASK_TIMEOUT = 30.0
# Nightjar loads every missing cover before it answers.
COVERS_TIMEOUT = 180.0

Runner = Callable[[Sequence[str], Mapping[str, str], float], "subprocess.CompletedProcess[str]"]

# Decky Loader runs plugins inside a PyInstaller environment that breaks the system's programs.
_DECKYS_OWN = ("LD_LIBRARY_PATH", "LD_PRELOAD", "PYTHONHOME", "PYTHONPATH", "PYTHONNOUSERSITE")


def session_env(home: Path, user: str | None, base: Mapping[str, str]) -> dict[str, str]:
    """The player's own session. Flatpak needs the home, runtime folder and session bus to be theirs."""
    env = {key: value for key, value in base.items() if key not in _DECKYS_OWN}
    env.update(HOME=str(home), LC_ALL="C", LANG="C")
    env.pop("LANGUAGE", None)
    uid = None
    if user and user != "root" and pwd is not None:
        try:
            uid = pwd.getpwnam(user).pw_uid
        except KeyError:
            pass
    if uid is None:
        try:
            uid = home.stat().st_uid
        except OSError:
            uid = 0
    runtime = f"/run/user/{uid}"
    if uid > 0 and os.path.isdir(runtime):
        env["XDG_RUNTIME_DIR"] = runtime
        env["DBUS_SESSION_BUS_ADDRESS"] = f"unix:path={runtime}/bus"
    return env


def run(argv: Sequence[str], env: Mapping[str, str], timeout: float) -> "subprocess.CompletedProcess[str]":
    return subprocess.run(
        list(argv),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=dict(env),
        timeout=timeout,
        check=False,
    )


@dataclass(frozen=True)
class Copy:
    """One installed Nightjar."""

    kind: str
    version: str | None
    start: tuple[str, ...]

    def argv(self, *args: str) -> list[str]:
        return [*self.start, *args]


def find(home: Path, env: Mapping[str, str], runner: Runner = run) -> Copy | None:
    """The Flatpak, else an AppImage in ~/Applications, else a package's `nightjar`."""

    def output(argv: Sequence[str]) -> str | None:
        try:
            done = runner(argv, env, FIND_TIMEOUT)
        except (OSError, subprocess.TimeoutExpired):
            return None
        return done.stdout if done.returncode == 0 else None

    info = output(["flatpak", "info", APP_ID])
    if info is not None:
        fields: dict[str, str] = {}
        for line in info.splitlines():
            key, colon, value = line.partition(":")
            if colon and value.strip():
                fields.setdefault(key.strip().lower(), value.strip())
        branch = [f"--branch={fields['branch']}"] if fields.get("branch") else []
        return Copy("flatpak", fields.get("version"), ("/usr/bin/flatpak", "run", *branch, APP_ID))

    folder = home / "Applications"
    named = sorted(
        folder.glob("nightjar-desktop-*.AppImage"),
        key=lambda path: [int(part) for part in re.findall(r"\d+", path.name)],
        reverse=True,
    )
    for path in (folder / "Nightjar.AppImage", *named, Path("/usr/bin/nightjar")):
        if path.is_file() and os.access(path, os.X_OK):
            words = (output([str(path), "--version"]) or "").split()
            if words[:1] == ["Nightjar"] and len(words) > 1:
                return Copy("appimage" if path.suffix else "package", words[1], (str(path),))
    return None


def refusal(code: str, message: str) -> dict[str, Any]:
    return {"ok": False, "error": {"code": code, "message": message}}


def ask(
    copy: Copy, env: Mapping[str, str], args: Sequence[str], timeout: float = ASK_TIMEOUT, runner: Runner = run
) -> dict[str, Any]:
    """One request. Always an object with `ok`, and `error` when that is false."""
    try:
        done = runner(copy.argv("json", *args), env, timeout)
    except subprocess.TimeoutExpired:
        return refusal("timeout", "Nightjar did not answer in time.")
    except OSError as error:
        return refusal("failed", f"Nightjar did not start: {error}")
    if done.returncode == EXIT_USAGE:
        return refusal("too_old", "This needs Nightjar 8.0.2 or later. Update Nightjar.")
    lines = [line for line in done.stdout.splitlines() if line.strip()]
    try:
        answer = json.loads(lines[-1]) if lines else None
    except ValueError:
        answer = None
    if not isinstance(answer, dict) or not isinstance(answer.get("ok"), bool):
        words = (done.stderr or "").strip().splitlines()
        return refusal("failed", words[-1] if words else "Nightjar gave no answer.")
    if answer.get("interface") != INTERFACE:
        return refusal("too_new", "This plugin is too old for your Nightjar.")
    return answer


def stream_args(host: str, game: str) -> list[str]:
    """Starts the game, waking the PC first, and closes Nightjar when the stream ends."""
    # A word that starts with a dash is no PC or game to `stream <host> <app>`.
    if host.startswith("-") or game.startswith("-"):
        return [f"--host={host}", f"--app={game}", "--quit-on-exit"]
    return ["stream", host, game]


def shortcut(copy: Copy, host: str, game: str) -> dict[str, str]:
    """What the Steam shortcut of this game must say. `tail` is the part any copy of Nightjar shares."""
    args = stream_args(host, game)
    exe, *options = copy.argv(*args)
    return {
        "exe": exe,
        "start_dir": str(Path(exe).parent),
        "launch_options": shlex_join(options),
        "tail": shlex_join(args),
    }
