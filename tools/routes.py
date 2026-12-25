"""Build an offline activity index. Run python tools/routes.py from the repository root.
Authors' public video part titles are archived in route_sources.json, never inferred from timestamps.
"""

import json
import re
from pathlib import Path
from collections import defaultdict

import requests
from guardian_data import SNAPSHOT, CDN, ROOT

CACHE = ROOT / "tools/guardian-cache"
DATA = ROOT / "src/data"


def read(table, lang="zh-chs"):
    p = CACHE / f"{lang}_{table}.json"
    if not p.exists():
        p.parent.mkdir(exist_ok=True, parents=True)
        res = requests.get(
            f"{CDN}/{lang}/Destiny{table}Definition-{SNAPSHOT}.json", timeout=160
        )
        res.raise_for_status()
        res.json()
        p.write_bytes(res.content)
    return json.loads(p.read_bytes())


def clean(s):
    return re.sub(r"[\ue000-\uf8ff]", "", s or "").strip()


def title(r):
    return clean(r.get("displayProperties", {}).get("name"))


def desc(r):
    return clean(r.get("displayProperties", {}).get("description"))


def load(n):
    return json.loads((DATA / f"{n}.json").read_bytes())


def bv(code):
    return "bv-" + code


def link(code, num):
    return [bv(code), num]


def build():
    acts = read("Activity")
    english = read("Activity", "en")
    references = json.loads((ROOT / "tools/route_references.json").read_bytes())
    types = read("ActivityType")
    inv = read("InventoryItem")
    records = read("Record")
    goals = read("Objective")
    byname = defaultdict(list)
    for k, v in acts.items():
        group = title(types.get(str(v.get("activityTypeHash")), {}))
        n = re.sub(
            r"^(?:大师征服|宗师征服|终极征服|任务)：", "", title(v).split(": ")[0]
        )
        if n.startswith("传说灵能行动战场"):
            n = n[2:]
        if n:
            byname[group, n].append(int(k))
    catalog = json.loads((ROOT / "tools/route_sources.json").read_bytes())
    chapters = {bv(k): v["parts"] for k, v in catalog.items() if v["parts"]}
    guides = load("videos") + load("articles")
    extras = []
    paths = []

    def add(
        key,
        n,
        category,
        labels=(),
        videos=(),
        articles=(),
        hashes=(),
        old=False,
        parent="",
        match=True,
    ):
        refs = [r["id"] for r in guides if match and r.get("topic") == key]
        refs.extend(articles)
        for code in videos:
            if not any(r["id"] == bv(code) for r in guides + extras):
                r = catalog[code]
                url = f"https://www.bilibili.com/video/{code}/"
                extras.append(
                    dict(
                        id=bv(code),
                        kind="guide",
                        topic=key,
                        category="剧情" if category == "主线" else category,
                        tags=[n],
                        sourceName="哔哩哔哩",
                        language="中文",
                        url=url,
                        video=url,
                        **{p: r[p] for p in ["title", "author", "published"]},
                    )
                )
            refs.append(bv(code))
        entries = [acts[str(h)] for h in hashes]
        art = next(
            (
                r["pgcrImage"]
                for r in entries
                if r.get("pgcrImage", "").startswith("/img/destiny_content/pgcr/")
                and "missing" not in r["pgcrImage"]
            ),
            None,
        )
        path = dict(
            key=key,
            name=n,
            category=category,
            labels=list(labels),
            refs=list(dict.fromkeys(refs)),
            hashes=list(hashes),
            steps=[],
        )
        if parent:
            path["parent"] = parent
        if art:
            path["art"] = art
        if old:
            path["old"] = True
        paths.append(path)
        return path

    def quest(path, q, label, code="", mapping=None):
        chain = inv[str(q)]["setData"]["itemList"]
        for i, row in enumerate(chain, 1):
            h = row["itemHash"]
            entry = inv[str(h)]
            s = dict(id=f"q{h}", group=label, num=i, text=desc(entry) or title(entry))
            counters = []
            for objective in entry.get("objectives", {}).get("objectiveHashes", []):
                definition = goals[str(objective)]
                progress = clean(definition.get("progressDescription"))
                amount = definition.get("completionValue", 1)
                if (
                    progress
                    and 1 < amount <= 10000
                    and definition.get("valueStyle") != 2
                ):
                    counters.append(dict(label=progress, goal=amount))
            if counters:
                s["targets"] = counters
            if mapping and i in mapping:
                s["clip"] = link(code, mapping[i])
            path["steps"].append(s)

    campaigns = [
        (
            "new-light",
            "守护者的诞生",
            "新手 新曙光 韩潇",
            "守护者的诞生",
            "BV1154y1s7JL",
            [(505143283, {1: 1, 2: 2, 8: 4, 10: 5, 14: 6, 21: 7})],
        ),
        (
            "shadowkeep",
            "暗影要塞",
            "暗影堡垒 月球",
            "神秘干扰",
            "BV1J7411j7Rf",
            [(2178015352, {}), (4039893890, {1: 1, 3: 2, 5: 3, 10: 5, 13: 7, 16: 12})],
        ),
        (
            "beyond-light",
            "凌光之刻",
            "冰影 木卫二",
            "暗影门阶",
            "BV1Zy4y1u7WV",
            [(3616224969, {1: 1}), (2757895693, {3: 2, 18: 4, 29: 6})],
        ),
        (
            "witch-ritual",
            "邪姬魅影",
            "女巫女王 萨瓦图恩",
            "到来",
            "BV1GZ4y1B7Ef",
            [
                (1946423823, {1: 1}),
                (2881823111, {2: 6, 3: 7}),
                (
                    1612715075,
                    dict(
                        enumerate(
                            [
                                8,
                                11,
                                12,
                                15,
                                16,
                                18,
                                19,
                                20,
                                21,
                                22,
                                26,
                                27,
                                28,
                                31,
                                32,
                                33,
                                34,
                                35,
                                38,
                            ],
                            1,
                        )
                    ),
                ),
            ],
        ),
        (
            "lightfall-calus",
            "光陨之秋",
            "光陨 海王星 缚丝 卡鲁斯",
            "初次接触",
            "BV1bH4y1G7mt",
            [
                (239829100, {1: 1}),
                (1875434402, {3: 2, 5: 3, 8: 4, 10: 5, 11: 6, 15: 7, 16: 8}),
            ],
        ),
        (
            "final-shape",
            "终焉之形",
            "终焉之型 见证者 苍白之心",
            "轮回",
            "BV1eS411N7Vr",
            [
                (3836444929, {1: 1}),
                (
                    4009316293,
                    {1: 2, 5: 3, 9: 4, 12: 5, 21: 8, 24: 9, 27: 10, 29: 12, 32: 18},
                ),
            ],
        ),
        (
            "edge-of-fate",
            "宿命边缘",
            "开普勒 奇异子",
            "邀请",
            "BV1h1jo6oEDb",
            [
                (1124254372, {1: 1}),
                (
                    3817006762,
                    {3: 3, 5: 4, 6: 4, 19: 17, 21: 21, 23: 23, 25: 29, 28: 31},
                ),
            ],
        ),
        (
            "renegades",
            "反叛",
            "塔尔西斯 边界",
            "帝国",
            "BV13B2YBbEYw",
            [
                (1492378994, {1: 3, 2: 4, 11: 5}),
                (278291869, {6: 6, 7: 8, 10: 9, 28: 12, 41: 16}),
            ],
        ),
    ]
    for key, n, tags, mission, code, chains in campaigns:
        p = add(
            key,
            n,
            "主线",
            tags.split(),
            [code] + (["BV1wFg8zwEXp"] if key == "edge-of-fate" else []),
            ["gs-1228454"] if key == "shadowkeep" else [],
            byname["剧情", mission],
            match=key != "new-light",
        )
        for idx, (q, points) in enumerate(chains):
            quest(
                p,
                q,
                "主线" if idx == len(chains) - 1 else ["序章", "前置"][idx],
                code,
                points,
            )
        for s in p["steps"]:
            names = re.findall("“([^”]{2,16})”", s["text"])
            if "clip" in s and code in ("BV1eS411N7Vr", "BV1h1jo6oEDb", "BV1J7411j7Rf"):
                part = chapters[s["clip"][0]][s["clip"][1] - 1]
                names.extend(
                    [
                        m
                        for group, m in byname
                        if group == "剧情"
                        and len(m) >= 2
                        and m in part
                        and m not in ["任务", "剧情", "战役", "对话", "尾声", "高塔"]
                        and (m != "消息" or "任务：消息" in part)
                    ]
                )
            for m in dict.fromkeys(names):
                if byname.get(("剧情", m)) and m not in [
                    "高塔",
                    "任务",
                    "对话",
                    "尾声",
                    "猩红要塞",
                    "玻璃小径",
                    "光之利刃",
                    "超网络电流",
                ]:
                    s["mission"] = m
                    p["hashes"].extend(byname["剧情", m])
                    break
        p["hashes"] = list(dict.fromkeys(p["hashes"]))
    for key, q, parent in [
        ("prairie", 870155466, "edge-of-fate"),
        ("academy", 418685604, "edge-of-fate"),
        ("enclave", 261046310, "edge-of-fate"),
        ("gorge", 1849756152, "edge-of-fate"),
        ("faculty", 3855958218, "edge-of-fate"),
        ("turf", 2478741670, "renegades"),
        ("warped", 3021933331, ""),
        ("creed", 4171392409, ""),
    ]:
        p = add(key, title(inv[str(q)]), "支线", parent=parent)
        quest(p, q, "任务")
    raids = [
        ("vault-of-glass", "玻璃拱顶", 1983700615, "玻璃宝库 VOG", ["BV1X6TJ6wExM"]),
        ("last-wish", "最后一愿", 3000516033, "遗愿 最终遗愿 LW", []),
        ("garden-of-salvation", "救赎花园", 3427328428, "花园 GOS", []),
        ("deep-stone-crypt", "深岩墓室", 3834307795, "深石地窖 深岩 DSC", []),
        ("vow-of-disciple", "门徒誓约", 1053120087, "门徒 胡克 VOTD", []),
        ("kings-fall", "国王的陨落", 1760261415, "国王陨落 王陨 KF", ["BV1Gd4y1R7CB"]),
        ("root-nightmares", "梦魇根源", 4162933187, "梦魇根基 根源 RON", []),
        ("crotas-end", "克洛塔的末日", 2487544289, "克洛塔 CE", []),
        ("salvations-edge", "救赎的边缘", 4283220514, "救赎边缘 见证者 SE", []),
        ("desert-perpetual", "永恒沙漠", 2830411595, "沙漠 史诗", []),
    ]
    dungeons = [
        ("shattered-throne", "破碎王座", 3853748669, "王座", []),
        ("pit-of-heresy", "异端深渊", 1810876745, "异端深坑", []),
        ("prophecy", "预言", 1914189892, "预言地牢", []),
        ("grasp-of-avarice", "贪婪之握", 2123018113, "贪婪 GOA", []),
        ("duality", "二象性", 2388189655, "双性", []),
        ("spire-watcher", "守望者尖塔", 3006836031, "尖塔", []),
        ("ghosts-of-the-deep", "深渊机灵", 3817062456, "深海机灵 GOTD", []),
        (
            "warlords-ruin",
            "战争领主的废墟",
            1631738192,
            "战争领主 战酋废墟",
            ["BV1bc411S7bD"],
        ),
        ("vespers-host", "晚星之主", 1305974707, "晚星 破冰者", []),
        (
            "sundered-doctrine",
            "分离教义",
            1573451354,
            "分离教条 螺旋钻",
            ["BV1PeASeyEzF"],
        ),
        ("equilibrium", "平衡", 488524386, "平衡地牢", []),
    ]
    jumps = {
        "salvations-edge": ("BV1pZ421M7ps", [2, 4, 6, 7, 9]),
        "vow-of-disciple": ("BV1T3411L74z", [2, 3, 5, 6]),
        "last-wish": ("BV1V7411h7Ew", [1, 2, 3, 4, 0, 5]),
        "kings-fall": ("BV16Y4y1M7wC", [3, 4, 5, 6, 7]),
        "duality": ("BV1oY4y157Ew", [2, 3, 4]),
        "equilibrium": ("BV1TLq4BmEdF", [2, 4, 6]),
    }
    for category, items in [("突袭", raids), ("地牢", dungeons)]:
        for key, n, r, labels, videos in items:
            hashes = (
                byname[category, n]
                + byname[category, n + "（史诗）"]
                + byname[category, n + "：挑战模式"]
            )
            p = add(key, n, category, labels.split(), videos, hashes=hashes)
            for i, h in enumerate(records[str(r)]["objectiveHashes"], 1):
                text = clean(goals[str(h)]["progressDescription"]).removeprefix("已")
                s = dict(id=f"o{h}", group="遭遇战", num=i, text=text)
                if key in jumps:
                    code, parts = jumps[key]
                    if parts[i - 1]:
                        s["clip"] = link(code, parts[i - 1])
                p["steps"].append(s)

    def parts(p, code, first=1, pick=None):
        for j, t in enumerate(chapters[bv(code)], 1):
            if j >= first and (not pick or j in pick):
                p["steps"].append(
                    dict(
                        id=f"v{code}-{j}",
                        num=j,
                        group="原作分段",
                        text=t,
                        clip=link(code, j),
                    )
                )

    for key, n, full, code in [
        ("leviathan", "利维坦", "利维坦", "BV18E411b7TS"),
        ("eater", "世界吞噬者", "世界吞噬者，利维坦", "BV1AW411a7WL"),
        ("stars", "星之塔", "利维坦，星之塔", "BV1Sp411R71y"),
        ("scourge", "往日之苦", "往日之苦", "BV1mJ411S7cV"),
        ("crown", "忧愁王冠", "忧愁王冠", "BV1k7411N7Ze"),
        ("pantheon", "众神殿", "众神殿", "BV1j8pA6fEp8"),
    ]:
        p = add(
            key,
            n,
            "突袭",
            [full],
            [code],
            hashes=[
                h
                for (t, m), hs in byname.items()
                if t == "突袭" and (m == full or m.startswith(full + "："))
                for h in hs
            ],
            old=True,
        )
        parts(p, code)
    for key, n, missions, code, pages in [
        (
            "red-war",
            "猩红战争",
            "再见圣城 永别 花火 燃烧 希望 激流 乌托邦 循环 六 渎圣 狂怒 偿还 不羁 盗窃 1AU 天选",
            "BV1Dx411s7UN",
            [1, 1, 2, 4, 5, 6, 7, 9, 10, 15, 16, 20, 21, 22, 23, 24],
        ),
        (
            "curse",
            "奥西里斯的诅咒",
            "传送门 致命试炼 超越无尽 深度存储 概率之树 劫持 锦绣世界 欧米伽",
            "BV1pW411Y79x",
            [],
        ),
        ("warmind", "战争思维", "冰与影 朝圣之旅 外世复苏 奇异地带 千之意志", "", []),
        ("forsaken", "遗落之族", "", "BV1Gu411X7qU", []),
    ]:
        p = add(
            key,
            n,
            "主线",
            ["红战"] if key == "red-war" else [],
            [code] if code else [],
            old=True,
        )
        if not missions:
            parts(p, code)
        for j, m in enumerate(missions.split(), 1):
            hashes = byname["剧情", m] or byname["打击", m]
            assert hashes, m
            p["hashes"].extend(hashes)
            s = dict(id=f"a{hashes[0]}", group="战役", num=j, text=m)
            if pages:
                s["clip"] = link(code, pages[j - 1])
            p["steps"].append(s)
    standalone = {
        "冥冥低语": "whisper",
        "行动时刻": "zero-hour",
        "//节点.超控.阿瓦隆//": "avalon",
        "行动：炽天使之盾": "seraph-shield",
        "暗屋之声": "vox-obscura",
        "前兆": "presage",
        "玻璃小径": "glassway",
        "洞悉终界": "insight-terminus",
        "光之利刃": "lightblade",
    }
    skip = {"先锋打击", "历史打击", "武装周打击", "英雄打击列表"}
    for (group, n), hs in sorted(byname.items()):
        if (
            group not in ("打击", "异域任务")
            or not hs
            or n in skip
            or n.startswith("守护者游戏")
        ):
            continue
        p = add(
            standalone.get(n, "activity-" + str(min(hs))),
            n,
            group,
            articles=["gs-1363754"] if n == "前兆" else [],
            hashes=hs,
        )
        p["description"] = next(
            (desc(acts[str(h)]) for h in hs if desc(acts[str(h)])), ""
        )
    for ident, topic, label, url, site, author, date in [
        (
            "gs-1237771",
            "garden-of-salvation",
            "《命运2》神性圣光制裁任务解谜过程图示",
            "https://www.gamersky.com/handbook/201911/1237771.shtml",
            "游民星空",
            "nth104",
            "2019-11-13",
        ),
        (
            "vg-107055",
            "salvations-edge",
            "【救赎边缘】红框武器宝箱激活方法和所有开关位置",
            "https://www.vgover.com/news/107055",
            "电玩帮",
            "",
            "2024-06-11",
        ),
        (
            "vg-106923",
            "salvations-edge",
            "救赎边缘老四机制解析（对目前大多解析缺漏的关键机制的补充）",
            "https://www.vgover.com/news/106923",
            "电玩帮",
            "",
            "2024-06-10",
        ),
    ]:
        extras.append(
            dict(
                id=ident,
                kind="guide",
                category="突袭",
                topic=topic,
                tags=["解谜", "解密"],
                title=label,
                url=url,
                sourceName=site,
                author=author,
                published=date,
                language="中文",
            )
        )
        next(v for v in paths if v["key"] == topic)["refs"].append(ident)
    puzzles = [
        (
            "divinity",
            "神性 · 神圣碎片",
            "garden-of-salvation",
            1295283020,
            "BV1RJ411V71e BV1mJ411Q7oe BV187421f7hR gs-1237771",
        ),
        ("labyrinth", "溺水迷宫", "sundered-doctrine", 3078568019, "BV1tYAkewEEw"),
        (
            "network",
            "异常网络 · 破冰者",
            "vespers-host",
            3216117824,
            "BV1nbSmYAE1K BV1rT2rYGEsD BV1Npm5Y3EFv",
        ),
        ("verity", "老四 · 真理", "salvations-edge", 0, "vg-106923 BV1pZ421M7ps"),
        (
            "edge-box",
            "红框开关与隐藏箱",
            "salvations-edge",
            0,
            "vg-107055 BV1jm421L7ky BV1aLbGepEax",
        ),
        ("prison", "监牢与深埋血脉", "warlords-ruin", 0, "BV1bc411S7bD BV1NAStYJEWa"),
        (
            "nine-rooms",
            "九间红框房与隐藏箱",
            "vow-of-disciple",
            0,
            "BV1oF411g7Rv BV1wS4y137J3",
        ),
        ("touch", "恶意触碰催化剂", "kings-fall", 0, "BV1Gd4y1R7CB"),
        ("navigator", "领航员催化与收集", "ghosts-of-the-deep", 0, "BV1HkHxedEBY"),
        ("pearls", "玻璃珍珠与隐藏宝箱", "vault-of-glass", 0, "BV1Pq4y1E7UM"),
        ("memory", "隐藏箱与记忆收集", "duality", 0, "BV1oY4y157Ew"),
        ("outbreak", "全面爆发 · 固有特性", "zero-hour", 0, "BV1r4421X7Wa"),
        ("pit-chest", "隐藏箱与传说故事", "pit-of-heresy", 0, "BV1UE411B7RR"),
        ("eq-chest", "两处隐藏箱", "equilibrium", 0, "BV1TLq4BmEdF"),
    ]
    for key, n, parent, q, refs in puzzles:
        p = add(
            key,
            n,
            "解谜",
            ["解密", "机关", "谜题"],
            articles=[bv(x) if x.startswith("BV") else x for x in refs.split()],
            parent=parent,
        )
        if q:
            quest(p, q, "任务")
        if key == "divinity":
            parts(p, "BV1RJ411V71e", 2)
        if key == "verity":
            parts(p, "BV1pZ421M7ps", pick=[7])
        if key == "memory":
            parts(p, "BV1oY4y157Ew", pick=[5, 6])
        if key == "eq-chest":
            parts(p, "BV1TLq4BmEdF", pick=[3, 5])
    ids = [r["id"] for r in guides + extras]
    assert len(set(ids)) == len(ids)
    for p in paths:
        assert all(k in ids for k in p["refs"]), p["key"]
        for s in p["steps"]:
            assert s["text"], s["id"]
            if "clip" in s:
                k, index = s["clip"]
                assert k in p["refs"] and 0 < index <= len(chapters[k]), (k, p["name"])
    story_names = {
        "new-light": "A Guardian Rises",
        "shadowkeep": "Shadowkeep",
        "beyond-light": "Beyond Light",
        "witch-ritual": "The Witch Queen",
        "lightfall-calus": "Lightfall",
        "final-shape": "The Final Shape",
        "edge-of-fate": "The Edge of Fate",
        "renegades": "Renegades",
        "red-war": "The Red War",
        "curse": "Curse of Osiris",
        "warmind": "Warmind",
        "forsaken": "Forsaken",
        "pantheon": "Pantheon",
    }
    for p in paths:
        if p["key"] in references:
            p["reference"] = references[p["key"]]
        if p["hashes"]:
            term = title(english[str(p["hashes"][0])])
            p["english"] = re.sub(
                r": (Customize|Matchmade|Normal|Standard|Master|Legend|Contest Mode|Expert)$",
                "",
                term,
            ).removeprefix("Legend ")
        if p["key"] in story_names:
            p["english"] = story_names[p["key"]]
        if "parent" in p:
            original = next(v for v in paths if v["key"] == p["parent"])
            if original.get("art"):
                p["art"] = original["art"]
        if not p.get("art"):
            mission = {"forsaken": "传统：遗落之族: 最后一战"}.get(
                p["key"], "奉献：噬魂" if p["name"].startswith("奉献") else p["name"]
            )
            options = [acts[str(h)] for h in p["hashes"]] + [
                v for v in acts.values() if title(v) == mission
            ]
            for r in options:
                img = r.get("pgcrImage", "")
                if img and img.startswith("/img/destiny_content/pgcr/"):
                    p["art"] = img
                    break
    # Bungie sometimes reuses the quest description for distinct objectives.
    for p in paths:
        if p["category"] != "主线":
            continue
        for s in p["steps"]:
            if not s["id"].startswith("q") or not any(
                other["id"] != s["id"] and other["text"] == s["text"]
                for other in p["steps"]
            ):
                continue
            row = inv[s["id"][1:]]
            hints = [
                clean(goals[str(h)].get("progressDescription"))
                for h in row.get("objectives", {}).get("objectiveHashes", [])
            ]
            if len(hints) == 1 and hints[0] and hints[0] not in s["text"]:
                s["objective"] = hints[0]
    from route_sections import write as write_routes

    write_routes(dict(snapshot=SNAPSHOT, paths=paths, extra=extras, chapters=chapters))
    del inv
    inventory_en = read("InventoryItem", "en")
    descriptions = {}
    for p in paths:
        if p["category"] not in ("主线", "支线", "解谜"):
            continue
        for s in p["steps"]:
            key = s["id"]
            if key.startswith("q"):
                descriptions[key] = desc(inventory_en[key[1:]])
            elif key.startswith("a"):
                descriptions[key] = title(english[key[1:]])
    (DATA / "story-en.json").write_text(
        json.dumps(descriptions, ensure_ascii=False, indent=1) + "\n", "utf8"
    )
    print(len(paths), "routes", sum(len(p["steps"]) for p in paths), "steps")


if __name__ == "__main__":
    build()
