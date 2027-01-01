"""Reads Steam's shortcuts.vdf, to recognise games somebody already added. Never writes it."""

from __future__ import annotations

import struct
from pathlib import Path
from typing import Any

_MAP, _TEXT, _NUMBER, _END = 0, 1, 2, 8
# The account's id in the folder's name is the SteamID64 without this.
_STEAM64 = 76561197960265728


def parse(data: bytes) -> dict[str, Any]:
    """Valve's binary KeyValues. Names are lowered: Steam writes AppName and appname alike."""

    def text(at: int) -> tuple[str, int]:
        end = data.index(b"\0", at)
        return data[at:end].decode("utf-8", "replace"), end + 1

    def level(at: int) -> tuple[dict[str, Any], int]:
        found: dict[str, Any] = {}
        while at < len(data) and data[at] != _END:
            kind = data[at]
            name, at = text(at + 1)
            if kind == _MAP:
                value, at = level(at)
            elif kind == _TEXT:
                value, at = text(at)
            elif kind == _NUMBER:
                value, at = struct.unpack_from("<I", data, at)[0], at + 4
            else:
                raise ValueError(f"unknown kind {kind}")
            found[name.lower()] = value
        return found, at + 1

    return level(0)[0]


def known(home: Path, account: str) -> list[dict[str, Any]]:
    """The account's shortcuts that start something with options. Empty when they cannot be read."""
    if not account.isdigit() or int(account) <= _STEAM64:
        return []
    folder = str(int(account) - _STEAM64)
    for steam in (home / ".local/share/Steam", home / ".steam/steam", home / ".var/app/com.valvesoftware.Steam/.local/share/Steam"):
        try:
            entries = parse((steam / "userdata" / folder / "config/shortcuts.vdf").read_bytes()).get("shortcuts", {})
        except (OSError, ValueError, struct.error, RecursionError):
            continue
        return [
            {"app_id": one["appid"], "name": str(one.get("appname", "")), "launch_options": str(one["launchoptions"])}
            for one in entries.values()
            if isinstance(one, dict) and isinstance(one.get("appid"), int) and one.get("launchoptions")
        ]
    return []
