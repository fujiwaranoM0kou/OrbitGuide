import importlib.metadata as md
import shutil
import sys
from pathlib import Path

app_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("release/OrbitGuide")
dest = app_dir / "licenses"
dest.mkdir(exist_ok=True)
shutil.copy2("public/aegis/LICENSE.txt", dest / "JxP-Aegis.txt")
for other in Path("public/licenses").glob("*txt"):
    shutil.copy2(other, dest)
for pkg in md.distributions():
    name = pkg.metadata["Name"]
    for file in pkg.files or []:
        if "LICEN" not in file.name.upper() and "COPYING" not in file.name.upper():
            continue
        if ".dist-info" in str(file) or file.name.lower().startswith(
            ("license", "copying")
        ):
            if not file.suffix or file.suffix.lower() in (".txt", ".md", ".rst"):
                shutil.copy2(
                    pkg.locate_file(file), dest / (name + "-" + file.name + ".txt")
                )
python_license = Path(sys.base_prefix) / "LICENSE.txt"
if python_license.exists():
    shutil.copy2(python_license, dest / "Python.txt")
