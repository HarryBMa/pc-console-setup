"""The backend with a stand-in Nightjar. Run: python3 -m unittest discover -s tests"""

import asyncio
import json
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from main import Plugin  # noqa: E402
from nightjar_library import shortcuts  # noqa: E402

INFO = "Nightjar\n\n          ID: io.github.ramazankara.nightjar\n      Branch: stable\n     Version: 8.3.1\nInstallation: user\n"
ACCOUNT = "76561197960265729"  # id 1


def game(number, name, **more):
    return {"id": number, "uuid": f"app-{number}", "name": name, "running": False, "favourite": False,
            "hidden": False, "last_played": None, "cover": None, **more}


class FakeNightjar:
    """Answers as docs/json-interface.md says."""

    def __init__(self, installed=True, **games):
        self.installed, self.games, self.calls = installed, games, []
        self.hosts = [{"id": host, "name": host.upper(), "state": "on"} for host in games]

    def __call__(self, argv, env, timeout):
        argv = list(argv)
        self.calls.append(argv)
        if argv[:2] == ["flatpak", "info"]:
            return subprocess.CompletedProcess(argv, 0 if self.installed else 1, INFO, "")
        _, _, _, _, word, *args = argv
        assert word == "json"
        match args:
            case ["hosts"]:
                return self.say(argv, hosts=self.hosts)
            case ["games", host, *_] if isinstance(self.games[host], list):
                return self.say(argv, host=host, live=True, games=self.games[host])
            case ["games", host, *_]:
                return self.say(argv, 1, ok=False, error={"code": "failed", "message": self.games[host]})
        raise AssertionError(argv)

    @staticmethod
    def say(argv, code=0, **fields):
        text = json.dumps({"interface": 1, "nightjar": "8.3.1", "ok": True, **fields})
        return subprocess.CompletedProcess(argv, code, text + "\n", "nightjar: a line for the log\n")


def vdf(*entries):
    """A shortcuts.vdf as Steam writes it."""

    def text(name, value):
        return b"\x01" + name.encode() + b"\0" + value.encode() + b"\0"

    body = b""
    for index, (app_id, name, options) in enumerate(entries):
        body += b"\0" + str(index).encode() + b"\0" + b"\x02appid\0" + struct.pack("<I", app_id)
        body += text("AppName", name) + text("LaunchOptions", options) + b"\0tags\0\x08" + b"\x08"
    return b"\0shortcuts\0" + body + b"\x08\x08"


class Backend(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)

    def plugin(self, nightjar):
        return Plugin(home=self.home, env={}, settings_dir=self.home / "settings", runner=nightjar)

    def call(self, work):
        return asyncio.run(work)

    def test_lists_games_with_what_their_shortcut_says(self):
        nightjar = FakeNightjar(pc=[game(7, "Hades II"), game(8, "It's Mine", uuid="")])
        answer = self.call(self.plugin(nightjar).scan())
        self.assertTrue(answer["ok"])
        first, second = answer["games"]
        self.assertEqual(first["key"], "pc/app-7")
        self.assertEqual(first["exe"], "/usr/bin/flatpak")
        self.assertEqual(
            first["launch_options"], "run --branch=stable io.github.ramazankara.nightjar stream pc app-7"
        )
        self.assertEqual(second["tail"], """stream pc 'It'"'"'s Mine'""")
        self.assertTrue(answer["hosts"][0]["live"])

    def test_one_failing_pc_does_not_hide_the_others(self):
        answer = self.call(self.plugin(FakeNightjar(pc=[game(1, "One")], den="no answer")).scan())
        self.assertEqual([one["name"] for one in answer["games"]], ["One"])
        self.assertEqual([host["error"] for host in answer["hosts"]], [None, "no answer"])

    def test_says_when_nightjar_is_missing(self):
        answer = self.call(self.plugin(FakeNightjar(installed=False)).scan())
        self.assertEqual(answer["error"]["code"], "not_installed")

    def test_reads_only_covers_nightjar_named(self):
        cover = self.home / "7.img"
        cover.write_bytes(b"\xff\xd8\xff picture")
        secret = self.home / "secret.png"
        secret.write_bytes(b"\x89PNG secret")
        plugin = self.plugin(FakeNightjar(pc=[game(7, "Seven", cover=str(cover))]))
        self.call(plugin.scan())
        self.assertTrue(self.call(plugin.get_cover(str(cover)))["url"].startswith("data:image/jpeg;base64,"))
        self.assertIsNone(self.call(plugin.get_cover(str(secret)))["url"])

    def test_keeps_entries_for_each_steam_account(self):
        plugin = self.plugin(FakeNightjar())
        entry = {"app_id": 3000000000, "name": "Hades"}
        self.call(plugin.save_entry("1", "pc/a", entry))
        self.call(plugin.save_entry("2", "pc/b", entry))
        self.call(plugin.save_entry("1", "pc/a", None))
        self.assertEqual(self.call(plugin.get_kept("1"))["entries"], {})
        self.assertEqual(self.call(plugin.get_kept("2"))["entries"], {"pc/b": entry})

    def test_changes_only_known_settings(self):
        answer = self.call(self.plugin(FakeNightjar()).set_settings({"auto": False, "other": True, "show_apps": "yes"}))
        self.assertEqual(
            answer["settings"],
            {"auto": False, "skip_installed": True, "favourites_only": False, "show_apps": False},
        )

    def test_reads_steams_own_shortcuts(self):
        file = self.home / ".local/share/Steam/userdata/1/config/shortcuts.vdf"
        file.parent.mkdir(parents=True)
        file.write_bytes(vdf((3123456789, "Hades", "run nightjar stream pc app-7"), (2, "Emulator", "")))
        self.assertEqual(
            shortcuts.known(self.home, ACCOUNT),
            [{"app_id": 3123456789, "name": "Hades", "launch_options": "run nightjar stream pc app-7"}],
        )
        file.write_bytes(b"\0shortcuts\0\x01broken")
        self.assertEqual(shortcuts.known(self.home, ACCOUNT), [])


if __name__ == "__main__":
    unittest.main()
