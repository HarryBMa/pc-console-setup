"""What the plugin keeps: its settings, and which Steam shortcut belongs to which game."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

SETTINGS = {
    # Look for changes at start, after sleep and every quarter of an hour.
    "auto": True,
    # A game installed on this box needs no second tile that streams it.
    "skip_installed": True,
    "favourites_only": False,
    # Desktop, Steam Big Picture, Playnite and the like.
    "show_apps": False,
}


class Store:
    def __init__(self, folder: Path) -> None:
        self._folder = folder

    def _read(self, name: str) -> dict[str, Any]:
        try:
            value = json.loads((self._folder / name).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return value if isinstance(value, dict) else {}

    def _write(self, name: str, value: dict[str, Any]) -> bool:
        part = self._folder / f"{name}.part"
        try:
            self._folder.mkdir(parents=True, exist_ok=True)
            part.write_text(json.dumps(value, indent=1, sort_keys=True) + "\n", encoding="utf-8")
            part.replace(self._folder / name)
            return True
        except OSError:
            return False

    def settings(self) -> dict[str, bool]:
        kept = self._read("settings.json")
        return {key: kept[key] if isinstance(kept.get(key), bool) else value for key, value in SETTINGS.items()}

    def change(self, change: dict[str, Any]) -> bool:
        known = {key: value for key, value in change.items() if key in SETTINGS and isinstance(value, bool)}
        return self._write("settings.json", {**self.settings(), **known})

    # Steam keeps shortcuts for each account, so the entries are kept for each account too.

    def entries(self, account: str) -> dict[str, dict[str, Any]]:
        mine = self._read("entries.json").get(account)
        if not isinstance(mine, dict):
            return {}
        return {
            key: entry
            for key, entry in mine.items()
            if isinstance(entry, dict) and isinstance(entry.get("app_id"), int) and 0 < entry["app_id"] <= 0xFFFFFFFF
        }

    def save_entry(self, account: str, key: str, entry: dict[str, Any] | None) -> bool:
        everyone = self._read("entries.json")
        mine = self.entries(account)
        mine.pop(key, None)
        if entry is not None:
            mine[key] = entry
        return self._write("entries.json", {**everyone, account: mine})
