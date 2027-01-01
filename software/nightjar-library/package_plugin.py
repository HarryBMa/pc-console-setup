#!/usr/bin/env python3
"""Packs the built plugin as out/nightjar-library.zip, which Decky installs. Run `npm run build` first."""

import json
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
# npm packages whose code or artwork ends up in dist/index.js. @decky/ui comes from Decky itself.
BUNDLED = ("@decky/api", "react-icons")
SHIPPED = ("LICENSE", "README.md", "main.py", "package.json", "plugin.json", "dist/index.js")
SOURCE = ("package-lock.json", "tsconfig.json", "rollup.config.js", "package_plugin.py", "install.sh")


def main() -> None:
    folder = json.loads((HERE / "plugin.json").read_text(encoding="utf-8"))["name"]
    notes = ["dist/index.js contains code or icons from these packages.\n"]
    for name in BUNDLED:
        package = HERE / "node_modules" / name
        meta = json.loads((package / "package.json").read_text(encoding="utf-8"))
        notes.append(f"\n{name} {meta['version']} ({meta['license']})\n\n{(package / 'LICENSE').read_text(encoding='utf-8')}")
    files = {name: (HERE / name).read_bytes() for name in SHIPPED}
    files["THIRD_PARTY_LICENSES.txt"] = "".join(notes).encode("utf-8")
    for path in sorted((HERE / "py_modules").rglob("*.py")):
        files[path.relative_to(HERE).as_posix()] = path.read_bytes()
    # The source travels along, so that the plugin can be changed and built again.
    for path in [*(HERE / name for name in SOURCE), *sorted((HERE / "src").iterdir()), *sorted((HERE / "tests").glob("*.*"))]:
        files[path.relative_to(HERE).as_posix()] = path.read_bytes()
    out = HERE / "out" / "nightjar-library.zip"
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            info = zipfile.ZipInfo(f"{folder}/{name}", (2027, 1, 1, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data)
    print(f"{out} ({len(files)} files, {out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
