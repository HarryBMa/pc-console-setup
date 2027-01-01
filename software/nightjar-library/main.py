"""Decky Loader backend of Nightjar Library: says which games the paired PCs have."""

from __future__ import annotations

import asyncio
import base64
import logging
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Mapping

_PY_MODULES = Path(__file__).resolve().parent / "py_modules"
if str(_PY_MODULES) not in sys.path:
    sys.path.insert(0, str(_PY_MODULES))

try:
    import decky  # type: ignore[import-not-found]
except ImportError:

    class decky:  # type: ignore[no-redef]
        """What the tests run with."""

        DECKY_USER_HOME = str(Path.home())
        logger = logging.getLogger("nightjar-library")


from nightjar_library import shortcuts  # noqa: E402
from nightjar_library.nightjar import COVERS_TIMEOUT, Runner, ask, find, refusal, run, session_env, shortcut  # noqa: E402
from nightjar_library.store import Store  # noqa: E402

# Larger than any cover Nightjar keeps.
MAX_COVER_BYTES = 8 * 1024 * 1024
_PICTURES = {b"\x89PNG": "image/png", b"\xff\xd8\xff": "image/jpeg", b"RIFF": "image/webp"}


class Plugin:
    """The methods the panel calls. Each answers with an object that has `ok`."""

    def __init__(
        self,
        *,
        home: Path | None = None,
        env: Mapping[str, str] | None = None,
        settings_dir: Path | None = None,
        runner: Runner = run,
    ) -> None:
        self._home = home or Path(getattr(decky, "DECKY_USER_HOME", None) or Path.home())
        self._env = dict(env) if env is not None else session_env(self._home, getattr(decky, "DECKY_USER", None), os.environ)
        self._runner = runner
        folder = settings_dir or getattr(decky, "DECKY_PLUGIN_SETTINGS_DIR", None)
        self._store = Store(Path(folder) if folder else self._home / ".config/nightjar-library")
        self._covers: set[str] = set()

    async def _main(self) -> None:
        decky.logger.info("Nightjar Library loaded")

    def _scan(self, covers: bool) -> dict[str, Any]:
        # Looked for each time: an update can move it from a Flatpak to an AppImage.
        copy = find(self._home, self._env, self._runner)
        if copy is None:
            return refusal("not_installed", "Nightjar is not installed yet.")
        answer = ask(copy, self._env, ["hosts"], runner=self._runner)
        if not answer["ok"]:
            return answer
        hosts = [host for host in answer.get("hosts", []) if host.get("state") != "unpaired"]
        timeout = COVERS_TIMEOUT if covers else 30.0

        def games_of(host: dict[str, Any]) -> dict[str, Any]:
            return ask(
                copy, self._env, ["games", host["id"], *(["--covers"] if covers else [])], timeout, self._runner
            )

        with ThreadPoolExecutor(max_workers=4) as pool:
            answers = list(pool.map(games_of, hosts))
        told, games = [], []
        for host, its in zip(hosts, answers):
            told.append(
                {
                    "id": host["id"],
                    "name": host["name"],
                    "state": host["state"],
                    "can_wake": bool(host.get("can_wake")),
                    "live": bool(its.get("live")),
                    "error": None if its["ok"] else its["error"]["message"],
                }
            )
            for game in its.get("games", []):
                ref = game.get("uuid") or game.get("name")
                if not ref:
                    continue
                cover = game.get("cover")
                if cover:
                    self._covers.add(cover)
                games.append(
                    {
                        "key": f"{host['id']}/{ref}",
                        "host": host["id"],
                        "name": game.get("name") or ref,
                        "favourite": bool(game.get("favourite")),
                        "hidden": bool(game.get("hidden")),
                        "cover": cover,
                        **shortcut(copy, host["id"], ref),
                    }
                )
        return {"ok": True, "version": copy.version, "hosts": told, "games": games}

    async def scan(self, covers: bool = False) -> dict[str, Any]:
        """Every game of every paired PC. A PC that is off answers with the list it sent last."""
        return await asyncio.to_thread(self._scan, covers)

    async def get_cover(self, path: str) -> dict[str, Any]:
        """A cover as a data URL. Only files Nightjar named as covers are read."""

        def read() -> str | None:
            if path not in self._covers:
                return None
            try:
                with open(path, "rb") as file:
                    picture = file.read(MAX_COVER_BYTES + 1)
            except OSError:
                return None
            kind = next((kind for magic, kind in _PICTURES.items() if picture.startswith(magic)), None)
            if kind is None or len(picture) > MAX_COVER_BYTES:
                return None
            return f"data:{kind};base64,{base64.b64encode(picture).decode('ascii')}"

        return {"ok": True, "url": await asyncio.to_thread(read)}

    async def get_kept(self, account: str) -> dict[str, Any]:
        """The shortcuts this plugin made for the Steam account, and the ones Steam has on disk."""
        found = await asyncio.to_thread(shortcuts.known, self._home, account)
        return {"ok": True, "entries": self._store.entries(account), "shortcuts": found}

    async def save_entry(self, account: str, key: str, entry: dict[str, Any] | None) -> dict[str, Any]:
        return {"ok": self._store.save_entry(account, key, entry)}

    async def get_settings(self) -> dict[str, Any]:
        return {"ok": True, "settings": self._store.settings()}

    async def set_settings(self, change: dict[str, Any]) -> dict[str, Any]:
        return {"ok": self._store.change(change), "settings": self._store.settings()}
