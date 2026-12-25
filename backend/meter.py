"""No prompts or tokens stored. Atomic, cross-process reservations in the weekly library."""

import time, sqlite3, json
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit


class Quota(Exception):
    pass


class Meter:
    def __init__(self, root):
        self.path = Path(root) / "guide-library.sqlite3"
        with closing(self.open()) as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS ds_use(month TEXT, kind TEXT, attempts INTEGER DEFAULT 0, success INTEGER DEFAULT 0,
              input INTEGER DEFAULT 0, output INTEGER DEFAULT 0, missing INTEGER DEFAULT 0, maxCost REAL DEFAULT 0, PRIMARY KEY(month,kind));
            CREATE TABLE IF NOT EXISTS ds_limits(kind TEXT PRIMARY KEY, cap INTEGER);
            INSERT OR IGNORE INTO ds_limits VALUES('search',200),('model',210);
            """)

    def open(self):
        return sqlite3.connect(self.path, timeout=12)

    def reserve(self, url):
        if (
            urlsplit(url).netloc != "api.deepseek.com"
            or urlsplit(url).scheme != "https"
        ):
            return None
        month = time.strftime("%Y-%m")
        kind = "search" if url.endswith("/tools/search") else "model"
        with closing(self.open()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute(
                "INSERT OR IGNORE INTO ds_use(month,kind) VALUES(?,?)", (month, kind)
            )
            if not db.execute(
                "UPDATE ds_use SET attempts=attempts+1 WHERE month=? AND kind=? AND attempts<(SELECT cap FROM ds_limits WHERE kind=?)",
                (month, kind, kind),
            ).rowcount:
                raise Quota(
                    "DeepSeek 本月"
                    + ("搜索" if kind == "search" else "模型")
                    + "调用已达上限，请在服务中心调整"
                )
        return month, kind

    def settle(self, reservation, payload, data):
        if not reservation:
            return
        month, kind = reservation
        usage = data.get("usage") or {}
        p = usage.get("prompt_tokens")
        out = usage.get("completion_tokens")
        if kind == "search":
            missing = 0
            cost = 0.005
            p = out = 0
        elif type(p) == int and type(out) == int and p >= 0 and out >= 0:
            hit = usage.get("prompt_cache_hit_tokens", 0)
            if type(hit) != int or not 0 <= hit <= p:
                hit = 0
            rates = {
                "deepseek-flash": (0.04, 2, 8),
                "deepseek-v4-pro": (0.30, 9, 27),
            }.get(payload.get("model", ""))
            missing = int(not rates)
            cost = (
                (hit * rates[0] + (p - hit) * rates[1] + out * rates[2]) / 1000000
                if rates
                else 0
            )
        else:
            p = out = cost = 0
            missing = 1
        with closing(self.open()) as db, db:
            db.execute(
                "UPDATE ds_use SET success=success+1,input=input+?,output=output+?,missing=missing+?,maxCost=maxCost+? WHERE month=? AND kind=?",
                (p, out, missing, cost, month, kind),
            )

    def status(self):
        month = time.strftime("%Y-%m")
        with closing(self.open()) as db:
            db.row_factory = sqlite3.Row
            rows = {
                r["kind"]: dict(r)
                for r in db.execute("SELECT * FROM ds_use WHERE month=?", (month,))
            }
            return dict(
                month=month,
                rows=rows,
                caps=dict(db.execute("SELECT kind,cap FROM ds_limits")),
            )

    def update(self, values):
        if (
            not isinstance(values, dict)
            or set(values) != {"search", "model"}
            or any(type(n) != int or not 0 <= n <= 9999 for n in values.values())
        ):
            raise ValueError("每月上限应为 0 到 9999 的整数")
        with closing(self.open()) as db, db:
            db.executemany(
                "UPDATE ds_limits SET cap=? WHERE kind=?",
                [(v, k) for k, v in values.items()],
            )
