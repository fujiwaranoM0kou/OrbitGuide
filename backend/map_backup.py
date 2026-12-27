"""Version-2 backups. Import only the app's bounded image files, never filenames from a path."""

import hashlib, os, re, shutil
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

if __package__:
    from .hud_profiles import DIAGRAM_LOCK, validate_image, LIMIT
else:
    from hud_profiles import DIAGRAM_LOCK, validate_image, LIMIT


def valid_file(base, name):
    if not isinstance(name, str) or not re.fullmatch(r"[a-f0-9]{64}\.map", name):
        raise ValueError("机制图名称无效")
    path = base / name
    if (
        base.is_symlink()
        or base.resolve().parent != base.parent.resolve()
        or path.is_symlink()
        or path.resolve().parent != base.resolve()
        or (path.exists() and not path.is_file())
    ):
        raise ValueError("机制图路径无效")
    return path


def preserve_damaged(path):
    # Keep the original in place, including for v1 restores. Deduplicate daily copies.
    with path.open("rb") as src:
        digest = hashlib.file_digest(src, "sha256").hexdigest()
    dest = path.with_suffix(f".{digest}.damaged")
    if not dest.is_symlink() and dest.is_file():
        with dest.open("rb") as saved:
            if hashlib.file_digest(saved, "sha256").hexdigest() == digest:
                return
    with TemporaryDirectory(dir=path.parent) as tmp:
        temp = Path(tmp) / "copy"
        shutil.copyfile(path, temp)
        os.replace(temp, dest)


def save_maps(root, db):
    base = root / "hud-maps"
    db.execute(
        "CREATE TABLE maps(name TEXT PRIMARY KEY, image BLOB NOT NULL, digest TEXT NOT NULL)"
    )
    damaged = 0
    with DIAGRAM_LOCK:
        for file in base.glob("*.map"):
            try:
                path = valid_file(base, file.name)
            except ValueError:
                # Never open foreign names or links, even for a rescue copy.
                continue
            try:
                if path.stat().st_size > LIMIT * 4 // 3 + 96:
                    raise ValueError("机制图过大")
                payload = path.read_bytes()
                validate_image(payload.decode("ascii"))
            except ValueError:
                preserve_damaged(path)
                damaged += 1
                continue
            db.execute(
                "INSERT INTO maps VALUES(?,?,?)",
                (file.name, payload, hashlib.sha256(payload).hexdigest()),
            )
    return damaged


def stage_maps(root, db, staging):
    if db.execute("PRAGMA user_version").fetchone() == (1,):
        return
    for name, size in db.execute("SELECT name,length(image) FROM maps"):
        valid_file(root / "hud-maps", name)
        if not isinstance(size, int) or not 0 < size <= LIMIT * 4 // 3 + 96:
            raise ValueError("机制图记录无效")
    for name, payload, digest in db.execute("SELECT name,image,digest FROM maps"):
        if type(payload) != bytes or hashlib.sha256(payload).hexdigest() != digest:
            raise ValueError("机制图校验失败")
        validate_image(payload.decode("ascii"))
        dest = valid_file(staging, name)
        with dest.open("xb") as out:
            out.write(payload)


@contextmanager
def merge_maps(root, staging):
    # Keep maps added since the backup. Roll back overwritten files if the database commit fails.
    changed = []
    archive = staging / "previous"
    archive.mkdir()
    with DIAGRAM_LOCK:
        base = root / "hud-maps"
        try:
            for src in staging.glob("*.map"):
                dest = valid_file(base, src.name)
                base.mkdir(exist_ok=True)
                old = archive / src.name
                if dest.exists():
                    os.replace(dest, old)
                changed.append((dest, old))
                os.replace(src, dest)
            yield
        except BaseException:
            for dest, old in reversed(changed):
                if old.is_file():
                    os.replace(old, dest)
                else:
                    dest.unlink(missing_ok=True)
            raise
