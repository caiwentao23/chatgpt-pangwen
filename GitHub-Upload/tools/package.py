"""Build and verify the unpacked Chrome extension distribution."""
from pathlib import Path
import json
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
plugin = root / "PangWen"
manifest = json.loads((plugin / "manifest.json").read_text(encoding="utf-8"))
assert manifest["manifest_version"] == 3
assert manifest["permissions"] == ["contextMenus"]
assert manifest["content_scripts"][0]["matches"] == ["https://chatgpt.com/*"]
assert not manifest.get("host_permissions")
names = [
    "manifest.json", "popup.js", "popup.css",
    manifest["background"]["service_worker"],
    manifest["action"]["default_popup"],
    *manifest["content_scripts"][0]["js"],
    *manifest["icons"].values(),
]
files = [plugin / name for name in names] + [root / "安装指南.html", root / "划词示例.png"]
archive = root / f'PangWen-Chrome-v{manifest["version"]}.zip'
with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
    for item in files:
        bundle.write(item, item.relative_to(root).as_posix())

with ZipFile(archive) as bundle:
    assert bundle.testzip() is None
    assert len(set(bundle.namelist())) == len(files)
    for item in files:
        assert bundle.read(item.relative_to(root).as_posix()) == item.read_bytes()
    print("PASS", archive.name, len(files), "files,", archive.stat().st_size, "bytes")
