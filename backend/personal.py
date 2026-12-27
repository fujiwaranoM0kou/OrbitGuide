"""Account-scoped data. Only non-secret preferences and guide rows may enter a backup."""

import json, sqlite3, os, hashlib, threading, time, uuid, zlib
from contextlib import contextmanager, closing
from pathlib import Path
from datetime import date
import win32crypt
from tempfile import TemporaryDirectory

if __package__:
    from .map_backup import DIAGRAM_LOCK, save_maps, stage_maps, merge_maps
else:
    from map_backup import DIAGRAM_LOCK, save_maps, stage_maps, merge_maps

GLOBAL = {"keys", "reduce", "opacity", "scale", "desktop", "hudLayout"}
PERSONAL = {
    "tiers",
    "favs",
    "done",
    "custom",
    "recent",
    "plans",
    "progress",
    "checks",
    "cues",
    "vaultMarks",
    "vaultViews",
    "vaultGoals",
    "vaultSets",
    "hudDuties",
    "agenda",
    "autoRoute",
    "localVision",
    "localSearch",
}
GUEST = "local"


def account_id(uid):
    if not str(uid).isdigit() or not int(uid):
        raise ValueError("membership")
    return hashlib.sha256(("orbit:account:" + str(uid)).encode()).hexdigest()[:28]


def protected(obj):
    data = zlib.compress(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), 3
    )
    return win32crypt.CryptProtectData(data, "OrbitGuide profile", None, None, None, 1)


def unpack(blob):
    return json.loads(
        zlib.decompress(win32crypt.CryptUnprotectData(blob, None, None, None, 1)[1])
    )


class Personal:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.path = self.root / "orbit.sqlite3"
        self.backups = self.root / "backups"
        self.backups.mkdir(exist_ok=True)
        self.warning = ""
        with self.db() as db:
            if db.execute("PRAGMA user_version").fetchone()[0] > 1:
                raise ValueError("应用版本过旧，请使用更新版本")
            db.executescript("""
            CREATE TABLE IF NOT EXISTS prefs(owner TEXT, k TEXT, value TEXT NOT NULL, PRIMARY KEY(owner,k));
            CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS private(owner TEXT, k TEXT, data BLOB NOT NULL, PRIMARY KEY(owner,k));
            CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, stamp INTEGER, category TEXT, message TEXT);
            PRAGMA user_version=1;""")
            db.execute("BEGIN IMMEDIATE")
            if not db.execute("SELECT 1 FROM meta WHERE k='migration'").fetchone():
                legacy = self.root / "user.json"
                if legacy.exists():
                    try:
                        prefs = json.loads(legacy.read_text("utf-8-sig"))
                        if not isinstance(prefs, dict):
                            raise ValueError()
                        for k, v in prefs.items():
                            if k in GLOBAL | PERSONAL:
                                self.set_value(db, GUEST, k, v)
                    except (OSError, ValueError):
                        self.warning = "旧设置读取失败，已保留 user.json 原文件。"
                db.execute("INSERT INTO meta VALUES('migration','1')")

    @contextmanager
    def db(self):
        with self.lock, closing(sqlite3.connect(self.path, timeout=10)) as db:
            with db:
                yield db

    @staticmethod
    def set_value(db, scope, k, value):
        if k not in GLOBAL | PERSONAL:
            raise ValueError("不支持的设置")
        db.execute(
            "INSERT OR REPLACE INTO prefs VALUES(?,?,?)",
            ("*" if k in GLOBAL else scope, k, json.dumps(value, ensure_ascii=False)),
        )

    def save(self, owner, k, value):
        with self.db() as db:
            self.set_value(db, owner, k, value)

    def settings(self, owner):
        with self.db() as db:
            return {
                k: json.loads(v)
                for k, v in db.execute(
                    "SELECT k,value FROM prefs WHERE owner IN ('*',?)", (owner,)
                )
            }

    def active(self):
        with self.db() as db:
            row = db.execute("SELECT value FROM meta WHERE k='active'").fetchone()
            return row[0] if row else GUEST

    def load(self, owner, key):
        with self.db() as db:
            row = db.execute(
                "SELECT data FROM private WHERE owner=? AND k=?", (owner, key)
            ).fetchone()
            return unpack(row[0]) if row else {}

    def select(self, owner, session=None):
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            if session:
                if not db.execute("SELECT 1 FROM meta WHERE k='first'").fetchone():
                    db.execute(
                        "INSERT OR IGNORE INTO prefs SELECT ?,k,value FROM prefs WHERE owner=?",
                        (owner, GUEST),
                    )
                    db.execute("INSERT INTO meta VALUES('first',?)", (owner,))
                db.execute(
                    "INSERT OR REPLACE INTO private VALUES(?,?,?)",
                    (owner, "session", protected(session)),
                )
            db.execute("INSERT OR REPLACE INTO meta VALUES('active',?)", (owner,))

    def cache(self, owner, key, value):
        if owner == GUEST:
            return
        blob = protected(value)
        with self.db() as db:
            db.execute(
                "INSERT OR REPLACE INTO private VALUES(?,?,?)", (owner, key, blob)
            )

    def forget(self, owner, all_slots=False):
        with self.db() as db:
            if all_slots:
                db.execute("DELETE FROM private WHERE owner!='system'")
            else:
                db.execute("DELETE FROM private WHERE owner=?", (owner,))
            db.execute(
                "DELETE FROM meta WHERE k='active' AND (value=? OR ?)",
                (owner, all_slots),
            )

    def slots(self):
        with self.db() as db:
            out = []
            for owner, data in db.execute(
                "SELECT owner,data FROM private WHERE k='session'"
            ):
                try:
                    s = unpack(data)
                    out.append(
                        dict(
                            id=owner,
                            name=s.get("label") or "已保存账号",
                            valid=max(s.get("expires", 0), s.get("refreshUntil", 0))
                            > time.time(),
                        )
                    )
                except Exception:
                    self.warning = "已保存账号无法解密，请使用原 Windows 用户。"
            return out

    def log(self, category, message):
        with self.db() as db:
            db.execute(
                "INSERT INTO events(stamp,category,message) VALUES(?,?,?)",
                (int(time.time()), category[:30], message[:140]),
            )
            db.execute("DELETE FROM events WHERE id<=(SELECT MAX(id)-250 FROM events)")

    def events(self):
        with self.db() as db:
            return db.execute(
                "SELECT stamp,category,message FROM events ORDER BY id DESC LIMIT 35"
            ).fetchall()

    def list_backups(self):
        return sorted(
            (
                p.name
                for p in self.backups.glob("Orbit-*.db")
                if p.is_file() and not p.is_symlink()
            ),
            key=lambda name: ((self.backups / name).stat().st_mtime_ns, name),
            reverse=True,
        )

    def backup(self, manual=False):
        with self.lock:
            today = date.today().isoformat()
            if not manual and any(
                n.startswith("Orbit-" + today + "-daily") for n in self.list_backups()
            ):
                return
            name = (
                f"Orbit-{today}-"
                + (
                    time.strftime("%H%M%S-") + uuid.uuid4().hex[:5]
                    if manual
                    else "daily"
                )
                + ".db"
            )
            dest = self.backups / name
            tmp = dest.with_suffix(".tmp")
            with self.db() as source, closing(sqlite3.connect(tmp)) as out:
                with out:
                    out.executescript(
                        """DROP TABLE IF EXISTS prefs;DROP TABLE IF EXISTS guides;DROP TABLE IF EXISTS maps;
                    CREATE TABLE prefs(owner,k,value,PRIMARY KEY(owner,k));
                    CREATE TABLE guides(route,work,state,item,created,PRIMARY KEY(route,work));
                    PRAGMA user_version=2;"""
                    )
                    out.executemany(
                        "INSERT INTO prefs VALUES(?,?,?)",
                        source.execute(
                            "SELECT owner,k,value FROM prefs WHERE k!='desktop'"
                        ),
                    )
                    damaged = save_maps(self.root, out)
                    guides = self.root / "guide-library.sqlite3"
                    if guides.is_file():
                        with closing(
                            sqlite3.connect(guides.as_uri() + "?mode=ro", uri=True)
                        ) as g:
                            out.executemany(
                                "INSERT INTO guides VALUES(?,?,?,?,?)",
                                g.execute(
                                    "SELECT route,work,state,item,created FROM guides"
                                ),
                            )
            os.replace(tmp, dest)
            for file in [n for n in self.list_backups() if n.endswith("-daily.db")][
                14:
            ]:
                (self.backups / file).unlink(missing_ok=True)
            message = "已保存机制图、本地偏好和攻略，不含密钥、授权或角色快照"
            if damaged:
                message += f"。已跳过 {damaged} 张损坏或过大的机制图，原文件副本保存在 hud-maps 下（.damaged）"
            self.log("数据备份", message)
            return name

    def restore(self, name):
        with self.lock, TemporaryDirectory(dir=self.root, prefix="map-stage-") as tmp:
            staging = Path(tmp)
            if name not in self.list_backups():
                raise ValueError("备份不存在")
            with closing(
                sqlite3.connect((self.backups / name).as_uri() + "?mode=ro", uri=True)
            ) as b:
                b.execute("PRAGMA trusted_schema=OFF")
                if b.execute("PRAGMA quick_check").fetchone() != ("ok",) or b.execute(
                    "PRAGMA user_version"
                ).fetchone() not in ((1,), (2,)):
                    raise ValueError("备份损坏")
                stage_maps(self.root, b, staging)
                prefs = b.execute("SELECT owner,k,value FROM prefs").fetchall()
                guides = b.execute(
                    "SELECT route,work,state,item,created FROM guides"
                ).fetchall()
                for owner, k, val in prefs:
                    if k not in PERSONAL | (GLOBAL - {"desktop"}) or not isinstance(
                        owner, str
                    ):
                        raise ValueError("不支持的设置")
                    json.loads(val)
                if __package__:
                    from .guide_store import ALL, c
                else:
                    from guide_store import ALL, c
                for route, work, state, item, _ in guides:
                    v = json.loads(item)
                    if (
                        route not in ALL
                        or (c.canonical(v["url"]) or {}).get("id") != work
                        or v["id"] != work
                        or state not in ("auto", "review", "manual", "rejected")
                    ):
                        raise ValueError("攻略记录无效")
                    if any(
                        not pt["url"].startswith(v["url"])
                        for part in ("steps", "possible")
                        for pt in v[part].values()
                    ):
                        raise ValueError("链接无效")
            with DIAGRAM_LOCK:
                self.backup(True)
                with merge_maps(self.root, staging), self.db() as db:
                    db.execute(
                        "ATTACH DATABASE ? AS library",
                        (str(self.root / "guide-library.sqlite3"),),
                    )
                    db.execute("BEGIN IMMEDIATE")
                    db.execute("DELETE FROM prefs WHERE k!='desktop'")
                    db.executemany("INSERT INTO prefs VALUES(?,?,?)", prefs)
                    db.execute("DELETE FROM library.guides")
                    db.executemany(
                        "INSERT INTO library.guides VALUES(?,?,?,?,?)", guides
                    )
            self.log("数据恢复", "已恢复攻略和个人偏好，已保留回退副本")
