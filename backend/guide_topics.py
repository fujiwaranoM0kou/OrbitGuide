"""Bilingual vocabulary for the discovery pilot. Terms are search hints, not claims."""

import re
import json
import sys
from pathlib import Path

# ID, need, search phrases, category, required groups, reasons to require further checks.
TASKS = [
    (
        "level",
        "萌新 · 守护者等级",
        "守护者等级 提升",
        "guardian ranks",
        "新手",
        "守护者等级",
        "进度要求随版本变化",
    ),
    (
        "campaign",
        "剧情 · 游玩顺序",
        "剧情 顺序",
        "campaign order",
        "剧情",
        "剧情 顺序",
        "需确认任务当前开放情况",
    ),
    ("vog", "玻璃宝库 · 尾王", "玻璃宝库 尾王", "Atheon", "突袭", "玻璃宝库 尾王", ""),
    (
        "edge",
        "救赎的边缘 · 图文",
        "救赎的边缘 攻略",
        "Salvation's Edge",
        "突袭",
        "救赎的边缘",
        "",
    ),
    (
        "focus",
        "分离教义 · 装备聚焦",
        "分离教义 聚焦",
        "Sundered Doctrine",
        "地牢",
        "分离教义 聚焦",
        "需核对当前装备获取条件",
    ),
    (
        "throne",
        "破碎王座 · T5 掉落",
        "破碎王座 T5",
        "Shattered Throne",
        "地牢",
        "破碎王座 T5",
        "标题无法证明目前仍掉落",
    ),
    (
        "horn",
        "狼头 · 获取和催化",
        "加拉尔号角 催化",
        "Gjallarhorn catalyst",
        "异域任务",
        "加拉尔号角 催化",
        "",
    ),
    (
        "void",
        "虚空猎人 · PvP",
        "虚空猎 pvp 配装",
        "void hunter pvp",
        "猎人",
        "虚空 猎人 PvP",
        "配装需复核补丁影响",
    ),
    (
        "warlock",
        "棱镜术士 · 不依赖神器",
        "棱镜术士 配装",
        "prismatic warlock",
        "术士",
        "棱镜 术士",
        "需核对是否依赖神器",
    ),
    (
        "titan",
        "泰坦 · 新手生存",
        "泰坦 萌新 生存",
        "titan survivability",
        "泰坦",
        "泰坦 新手 生存",
        "需确认装备门槛和当前版本",
    ),
    (
        "nightfall",
        "宗师日落 · 勇士",
        "宗师 日落 勇士",
        "grandmaster champions",
        "先锋",
        "日落 勇士",
        "需对照本周官方活动与勇士",
    ),
    (
        "gambit",
        "智谋 · 应对入侵",
        "智谋 入侵",
        "gambit invasion",
        "智谋",
        "智谋 入侵",
        "需区分入侵教学与反制入侵",
    ),
    (
        "doctrine",
        "分离教义 · 机制讲解",
        "分离教义 地牢 攻略",
        "Sundered Doctrine",
        "地牢",
        "分离教义 机制",
        "",
    ),
    (
        "weapon",
        "武器 · 获取与推荐",
        "枪械 推荐",
        "weapons",
        "武器",
        "武器",
        "需复核武器版本与获取来源",
    ),
]
BY_ID = {t[0]: t for t in TASKS}
TERMS = {
    "守护者等级": "守护者等级|守护者级别|guardian ranks?",
    "剧情": "剧情|战役|主线|campaign|story order|storyline",
    "顺序": "顺序|先后|时间线|order|chronolog",
    "玻璃宝库": "玻璃宝库|玻璃拱顶|玻璃穹顶|vault of glass|\\bvog\\b|atheon|埃希恩|阿泰恩",
    "尾王": "尾王|尾关|最终boss|尾boss|最终首领|final boss|atheon|埃希恩|阿泰恩",
    "救赎的边缘": "救赎的边缘|救赎边缘|salvation.?s edge",
    "分离教义": "分离教义|sundered doctrine",
    "聚焦": "聚焦|定向|focus(?:ing)?|attunement",
    "破碎王座": "破碎王座|shattered throne",
    "T5": "t\\s*5|tier 5|五阶|五级装备",
    "加拉尔号角": "狼头|狼筒|加拉尔号角|gjallarhorn",
    "催化": "催化|catalyst",
    "虚空": "虚空|虚猎|\\bvoid\\b",
    "猎人": "猎人|虚空猎|虚猎|棱镜猎|火猎|电猎|hunter",
    "PvP": "pvp|熔炉|试炼|crucible|trials of osiris",
    "PvE": "pve|副本|日落|nightfall",
    "棱镜": "棱镜|稜鏡|prismatic",
    "术士": "术士|棱镜术|warlock",
    "泰坦": "泰坦|titan",
    "新手": "新手|萌新|入门|新光|零基础|入坑|beginner|new light|new player",
    "生存": "生存|保命|续航|不死|回血|无敌|surviv|immortal|healing",
    "掉落": "掉落|刷取|loot table|loot pool",
    "日落": "宗师|日落|nightfall|grandmaster",
    "勇士": "勇士|champion",
    "智谋": "智谋|gambit",
    "入侵": "入侵|inva(?:sion|d)",
    "机制": "机制|打法|mechanic|encounter",
    "流程": "流程|地毯式|walkthrough",
    "武器": "武器|枪械|金枪|枪支|weapon|perk|枪匠",
    "配装": "配装|配裝|bd\\b|build|搭配",
    "地牢": "地牢|dungeon",
    "突袭": "\\braids?\\b|突袭|突击本",
    "获取": "获取|获得|怎么拿|怎么刷|how to get|unlock",
    "单人": "单人|单刷|solo",
    "收集": "收集|收藏品|collectible",
    "隐藏宝箱": "隐藏宝箱|隐藏箱|secret chest",
    "挑战": "挑战|challenge",
    "攻略": "攻略|教程|教学|讲解|指南|guide|how to",
}
GUIDE = r"攻略|解谜|解密|解秘|puzzle|教学|教程|配装|指南|打法|详解|科普|流程|机制|获取|讲解|怎么|如何|通关|解析|入门|推荐|一览|盘点|地毯式|实测|分享|速成|图鉴|guide|how to|build|walkthrough|strategies|loot table|rewards"
GAME = r"命[运運]\s*[２2二]|destiny\s*2"
NOISE = r"直播回放|直播录像|抽奖|代练|代肝|招募|代打|代刷|高光集锦|纯享版|整活|原声|混剪|montage|livestream"
WORD = {key: re.compile(val, re.I) for key, val in TERMS.items()}


def activity_tasks():
    # Trusted, finite catalogue only. Per-route patterns never label other searches.
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    paths = json.loads((root / "src/data/routes.json").read_bytes())["paths"]
    lookup = {p["key"]: p for p in paths}
    clues = {
        "divinity": ("神性|神圣碎片|神圣裁决", "Divinity"),
        "labyrinth": ("溺水迷宫", "Drowning Labyrinth"),
        "network": ("异常网络|破冰者|破冰催化", "Ice Breaker"),
        "verity": ("真理|老四|第四关", "Verity"),
        "edge-box": ("红框|隐藏箱|隐藏宝箱", "red border"),
        "nine-rooms": ("红框|隐藏箱|隐藏宝箱", "red border"),
        "prison": ("监牢|牢房|深埋血脉", "prison"),
        "touch": ("恶意触碰", "Touch of Malice"),
        "navigator": ("领航员", "Navigator"),
        "pearls": ("玻璃珍珠|碎片|隐藏宝箱", "glass pearls"),
        "memory": ("隐藏箱|记忆|收集", "memory"),
        "outbreak": ("全面爆发|固有特性", "Outbreak Perfected"),
        "pit-chest": ("隐藏箱|隐藏宝箱|传说故事", "secret chest"),
        "eq-chest": ("隐藏箱|隐藏宝箱", "secret chest"),
    }
    tasks = {}
    for p in paths:
        key = "path-" + p["key"]
        name = p["name"]
        category = p["category"]
        parent = lookup.get(p.get("parent"))
        primary = parent if parent and category == "解谜" else p
        aliases = [primary["name"], primary.get("english", "")]
        if primary["category"] in ("突袭", "地牢"):
            aliases.extend(
                x
                for x in primary["labels"]
                if len(x) >= 3 and x not in ("见证者", "螺旋钻", "破冰者")
            )
        required = primary["name"].replace(" ", "")
        if required not in WORD:
            WORD[required] = re.compile(
                "|".join(re.escape(x) for x in aliases if x), re.I
            )
        query = (
            name
            + " "
            + {
                "主线": "主线 流程",
                "突袭": "突袭 机制",
                "地牢": "地牢 攻略",
                "打击": "日落",
            }.get(category, "攻略")
        )
        en = p.get("english", name)
        if category == "解谜":
            words, term = clues[p["key"]]
            topic = name.replace(" ", "")
            WORD[topic] = re.compile(words + "|" + re.escape(term), re.I)
            required += " " + topic
            query = parent["name"] + " " + words.split("|")[0] + " 解密"
            en = parent["english"] + " " + term + " puzzle"
        label = category + " · " + (parent["name"] + " · " if parent else "") + name
        tasks[key] = (
            key,
            label,
            query,
            en,
            category,
            required,
            "请核对副本、版本与攻略适用步骤",
        )
    return tasks


ROUTE_TASKS = activity_tasks()


def evidence(row, task=None):
    """Every tag must have a literal supporting span from the linked work."""
    fields = [("原题", row["title"]), ("简介", row.get("note", ""))]
    fields.extend(("原作标签", k) for k in row.get("keywords", []))
    hits = {}
    for field, value in fields:
        tags = task[5].split() if task and task[0] in ROUTE_TASKS else []
        for tag in dict.fromkeys([*TERMS, *tags]):
            regex = WORD[tag]
            hit = regex.search(value)
            if hit and tag not in hits:
                hits[tag] = [field, hit[0]]
    return hits


def relevant(task, hits):
    required = task[5].split()
    if required[0] not in hits:
        return False
    # A related subject alone does not answer a narrow search. Accept partial
    # evidence of a specific objective for review, never a different activity.
    if task[0] == "throne":
        return bool({"T5", "掉落"} & set(hits))
    if task[0] == "titan":
        return bool({"新手", "生存"} & set(hits))
    return all(k in hits for k in required)


def rank(task, title):
    group = task[5].split()
    keys = [bool(WORD[k].search(title)) for k in group]
    if not keys[0] or re.search(NOISE, title, re.I):
        return 0
    return (
        sum(keys) * 17
        + bool(re.search(GUIDE, title, re.I)) * 4
        + bool(re.search(GAME, title, re.I)) * 15
    )


def classify(task, row):
    hits = evidence(row, task)
    fields = " ".join((row["title"], *row["keywords"]))
    missing = [k for k in task[5].split() if k not in hits]
    problems = []
    if not re.search(GAME, fields, re.I) or re.search(NOISE, row["title"], re.I):
        return None
    if not relevant(task, hits):
        return None
    if not row.get("author"):
        problems.append("原站未标明作者")
    if not re.search(GUIDE, row["title"] + " " + row["note"], re.I):
        if not re.search(
            r"升[级級]|掉落|刷取|无增益|催化|反入侵|loot|ranks|rolls|grandmaster|challenges",
            row["title"],
            re.I,
        ):
            return None
        problems.append("缺少明确教学说明")
    if missing:
        problems.append("缺少依据 · " + "、".join(missing))
    if task[0] == "edge" and row["medium"] != "图文":
        problems.append("缺少图文")
    if task[0] == "edge" and not ("新手" in hits or "机制" in hits or "流程" in hits):
        problems.append("需核对是否包含开荒分工和流程")
    if task[6]:
        problems.append(task[6])
    if task[0] == "doctrine" and not re.search("机制|打法", row["title"]):
        problems.append("需核对是否包含地牢机制教学")
    if task[0] == "horn" and "获取" not in hits:
        problems.append("需核对武器本体获取方式")
    if row["lang"] == "英文":
        problems.append("核对英文原作是否补齐缺项")
    if "PvP" in hits and "PvE" in hits:
        problems.append("玩法混合，需确认适用范围")
    tags = list(hits)
    return dict(
        tags=tags,
        evidence=hits,
        category=task[4],
        reasons=problems,
        status="review" if problems else "ready",
    )
