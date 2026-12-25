"""Build the read-only Orbit Guide reference index from Bungie's public static definitions.

Run with Python 3.12 and requests. No player identifiers, credentials or game process needed.
The default is a pinned CDN snapshot. --latest checks the Bungie API with your own key.
See atlas.md for data sources and limitations.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import tempfile

import requests

if __package__:
    from .perk_data import build_pools, verify_pools
else:
    from perk_data import build_pools, verify_pools

def enemies():
    return json.loads(Path(__file__).with_name("enemies.json").read_bytes())


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src/data/atlas.json"
POOLS = OUT.with_name("perk-pools.json")
VERSION = "e677f6ea-2a1e-48d4-a8c8-700a39a62585"
HOST = "https://www.bungie.net"
COMPONENTS = {
    "zh-chs": "InventoryItem", "en": "InventoryItem", "SandboxPerk": "SandboxPerk", "PlugSet": "PlugSet",
    "Collectible": "Collectible", "DamageType": "DamageType", "Stat": "Stat",
    "InventoryBucket": "InventoryBucket", "EquipableItemSet": "EquipableItemSet",
}
COLORS = {"solar": "烈日", "arc": "电弧", "void": "虚空", "stasis": "冰影",
          "strand": "缚丝", "prism": "棱镜"}
CLASSES = {"hunter": "猎人", "titan": "泰坦", "warlock": "术士", "shared": "通用"}
SKILLS = {"aspects": "星相", "fragments": "碎片", "totems": "星相", "trinkets": "碎片",
          "movement": "位移技能", "supers": "超能", "melee": "近战",
          "class_abilities": "职业技能", "grenades": "手雷"}
SUBCLASSES = {"烈日": ["枪手", "炎阳", "破晓"], "虚空": ["夜潜", "哨兵", "虚行"],
              "电弧": ["神行", "强袭", "唤雷"], "冰影": ["巨兽", "冰魂", "影宗"],
              "缚丝": ["丝线跑手", "虫群织工", "狂战士"], "棱镜": ["棱镜猎人", "棱镜泰坦", "棱镜术士"]}
HERO = ["泰坦", "猎人", "术士", "通用"]
AMMO = ["", "主要弹药", "特殊弹药", "重型弹药"]
ATTRIBUTES = {"超能", "手雷", "武器", "职业", "生命值", "近战"}
MOD_TYPES = {"武器模组", "强化武器模组", "头盔护甲模组", "腿部护甲模组", "手臂护甲模组", "胸部护甲模组",
             "职业物品护甲模组", "一般护甲模组", "护甲模组", "永劫教派模组"}
RETIRED_MODS = {"专家大型规格", "首领规格", "巨型规格", "小型规格", "傀儡规格"}

PERK_TYPES = {"特性", "原始特性", "枪管", "发射器枪管", "弹匣", "电池", "握把", "枪托", "弓弦",
              "箭矢", "刀片", "刀剑格", "强化特征"}
# Explicit intrinsic effects take precedence over the framework table in update 9.7.0.
CHAMPIONS = {1: "屏障", 2: "过载", 3: "势不可挡"}
FRAMES = {
    "屏障": {"精密框架", "适配框架", "传承PR-55框架", "铸造者框架", "干扰武器"},
    "过载": {"轻质框架", "速射框架", "区域拒止框架", "散射", "支援框架", "涡流框架",
           "动态热量武器", "平衡热量武器"},
    "势不可挡": {"攻击型框架", "高冲击力框架", "波形框架", "微型导弹框架", "波形刀剑框架",
            "压缩波形框架", "双重火力", "重型点射", "激进爆弹"},
}
NICKNAMES = {
    "加拉尔号角": ["狼头", "狼头火箭筒", "狼头筒", "Gjally", "Ghorn"],
    "烈日弹丸": ["小太阳", "太阳弹丸", "日射"], "引力子长枪": ["引力枪", "引力长枪"],
    "枯萎囤积": ["枯萎", "枯萎榴弹", "枯萎囤积者"], "牵引器火炮": ["推推炮", "推推"],
    "神圣裁决": ["神性", "神圣", "Div"], "蠕虫低语": ["虫狙", "白钉"],
    "伊邪那岐的重担": ["剑狙", "伊邪那岐", "伊邪那美", "Izi"], "明日之眼": ["明日眼"],
    "光焰之井": ["火中", "火井", "大火圈", "Well"], "黄金枪：神枪手": ["金枪", "三枪"],
    "雷霆冲击": ["导弹", "雷冲"], "黎明护罩": ["泡泡盾", "泡泡"],
    "烈焰战锤": ["大锤"], "星界夜鹰": ["金枪头", "夜鹰头", "天界夜鹰"], "陨星胸甲": ["导弹胸", "雷冲胸"],
    "炎阳护腕": ["火手", "太阳手", "无限雷"], "横断之步": ["横断腿"],
    "合成感受器": ["合成手", "合成臂"], "亡灵之握": ["毒手"], "踢踏5": ["踢踏五", "跳跳鞋"],
    "至纯光能护心甲": ["至纯胸", "光能胸", "HOIL"], "骗徒的握手": ["骗徒手", "握手"],
    "噬星者之鳞": ["鱼人腿", "鱼腿"], "亡者传说": ["DMT"], "矛隼胸甲": ["矛隼衣", "矛隼胸"],
    "组合打击": ["电猎拳"], "相对主义": ["金披风"], "唯我主义": ["金臂环"], "坚忍克己": ["金印记"],
    "神圣黎明之翼": ["悬停胸"], "凤凰法则": ["凤凰衣"], "星火协议": ["星火衣"],
    "全面爆发": ["爆发", "Outbreak"], "赴险者": ["电冲锋枪", "风险跑者", "小电冲"],
    "雷神": ["雷神机枪"], "黑桃A": ["黑桃", "Ace"], "龙息": ["龙息火箭筒", "龙息筒"],
    "异星噬菌": ["异星机枪", "Xeno"], "三体坐观者": ["三体弓", "电弓"],
    "帝王蝶": ["毒弓"], "碎愿者": ["碎愿弓"], "冰霜巨人": ["冰巨人"],
    "伏特子弹": ["伏特", "电击弹"], "自动填装枪套": ["自填", "自动装填", "自填装枪套"],
}
FAVORITES = ["烈日弹丸", "赴险者", "引力子长枪", "加拉尔号角", "黑桃A", "枯萎囤积",
             "碎愿者", "雷神", "神圣裁决", "龙息", "光焰之井", "雷霆冲击", "黄金枪：神枪手",
             "陨星胸甲", "星界夜鹰", "星火协议", "电弧虹吸", "动能虹吸", "伏特子弹"]


def get_files(cache: Path, latest: bool):
    paths = None
    if latest:
        if not os.environ.get("BUNGIE_API_KEY"):
            raise SystemExit("For --latest set BUNGIE_API_KEY to your approved app's API key.")
        response = requests.get(f"{HOST}/Platform/Destiny2/Manifest/",
                                headers={"X-API-Key": os.environ["BUNGIE_API_KEY"]},
                                allow_redirects=False, timeout=30)
        response.raise_for_status()
        meta = response.json()["Response"]
        print("Bungie", meta["version"])
        paths = meta["jsonWorldComponentContentPaths"]
    for key, kind in COMPONENTS.items():
        path = cache / f"{key}.json"
        if path.exists() and not latest:
            continue
        loc = "en" if key == "en" else "zh-chs"
        name = "Destiny" + kind + "Definition"
        part = paths[loc][name] if paths else f"/common/destiny2_content/json/{loc}/{name}-{VERSION}.json"
        if not part.startswith("/common/destiny2_content/json/"):
            raise ValueError(f"Unexpected manifest path for {name}")
        print("Loading", loc, name)
        with requests.get(HOST + part, stream=True, timeout=90) as resp:
            resp.raise_for_status()
            with path.with_suffix(".partial").open("wb") as out:
                for chunk in resp.iter_content(2**18):
                    out.write(chunk)
        path.with_suffix(".partial").replace(path)


def clean(value):
    s = re.sub(r"[\ue000-\uf8ff\u200b\u200c\u200d\ufeff]", "", value or "")
    return re.sub(r"[\s；]+", " ", s).strip().replace("： ", "：")


def name(it):
    return clean(it.get("displayProperties", {}).get("name"))


def info(it):
    return clean(it.get("displayProperties", {}).get("description"))


def unique(items):
    return list(dict.fromkeys(v for v in items if v))


def detail(label, value):
    return {"label": label, "value": value}


def intrinsic_champion(it, frame, definition):
    if it["breakerType"] in CHAMPIONS:
        return CHAMPIONS[it["breakerType"]]
    if it["inventory"]["tierType"] == 6:
        return next((v for v in CHAMPIONS.values() if "克制" + v + "勇士" in definition), "")
    for effect, frames in FRAMES.items():
        if frame in frames:
            return effect
    if frame == "适配点射" and it["itemTypeDisplayName"] == "线性融合步枪":
        return "屏障"
    return ""


def build(cache: Path):
    def read(key):
        with (cache / f"{key}.json").open(encoding="utf-8-sig") as src:
            return json.load(src)

    aliases = {k: name(v) for k, v in read("en").items()}
    perks = read("SandboxPerk")
    stats = {k: name(v) for k, v in read("Stat").items()}
    sets = read("EquipableItemSet")
    source = {k: clean(v.get("sourceString")).removeprefix("来源：")
              for k, v in read("Collectible").items()}
    damage = {k: name(v).removesuffix("伤害") for k, v in read("DamageType").items()}
    bucket = {k: name(v) for k, v in read("InventoryBucket").items()}
    db = read("zh-chs")
    dataset: dict[tuple, dict] = {}
    ranks: dict[tuple, tuple] = {}
    class_info: dict[tuple, dict[str, list]] = {}

    def description(it):
        text = info(it)
        effects = unique(info(perks.get(str(p["perkHash"]), {})) for p in it.get("perks", [])
                         if p.get("perkVisibility") != 2)
        if "模组" in it.get("itemTypeDisplayName", ""):
            return " ".join(unique([*effects, text]))
        if not text:
            text = " ".join(effects)
        return text

    def record(it, category, summary, tags, fields=(), extra=(), group="", rank=()):
        title = name(it)
        summary = clean(summary)
        if not summary or any(x in summary for x in ("弃用", "失去了功能", "插槽已锁定")):
            return
        key = (category, group, title)
        if key in ranks and ranks[key] >= rank:
            return
        uid = str(it["hash"])
        row = {"id": f"a-{uid}", "title": title, "category": category,
               "summary": summary, "tags": unique(tags)}
        image = it["displayProperties"].get("icon", "")
        if image.startswith("/common/destiny2_content/icons/"):
            row["icon"] = HOST + image
        nicknames = NICKNAMES.get(title, []) if category != "武器" or "异域" in tags else []
        terms = unique([aliases.get(uid), *nicknames, *extra])
        if title in terms:
            terms.remove(title)
        if terms:
            row["aliases"] = terms
        if fields:
            row["details"] = list(fields)
        row["url"] = "https://www.light.gg/db/zh-chs/items/" + uid + "/"
        ranks[key], dataset[key] = rank, row

    # Same-name issues often include cosmetics, different seasons, unlisted or retired editions.
    # Prefer a listed collectible with a set bonus/recipe, then the later manifest index.
    for key, it in db.items():
        typ = it["itemType"]
        if typ not in (2, 3, 16, 19) or it.get("redacted") or it.get("blacklisted"):
            continue
        title = name(it)
        kind = it.get("itemTypeDisplayName", "")
        if not title or not kind or title == kind or "插槽" in title or "已锁定" in title:
            continue
        details = []
        extra = []
        if typ in (2, 3):
            if not it.get("equippable"):
                continue
            inv = it["inventory"]
            quality = inv["tierTypeName"]
            block = it["equippingBlock"]
            src = source.get(str(it.get("collectibleHash")), "")
            slots = it.get("sockets", {}).get("socketEntries", [])
            plugs = [db.get(str(s.get("singleInitialItemHash")), {}) for s in slots]
            intrinsic = next((p for p in plugs if p.get("itemTypeDisplayName") in ("固有", "护甲特性")
                              and name(p) and not name(p).endswith("护甲")), {})
            frame = name(intrinsic)
            if frame:
                extra.append(frame)
            rank = (bool(it.get("collectibleHash")), bool(block.get("equipableItemSetHash")),
                    bool(inv.get("recipeItemHash")), bool(src), bool(frame), it["index"])
            if typ == 3:
                element = damage.get(str(it.get("defaultDamageTypeHash")), "")
                slot = bucket[str(inv["bucketTypeHash"])]
                ammo = AMMO[block["ammoType"]]
                tags = [quality, kind, element, slot, ammo]
                if inv.get("recipeItemHash"):
                    tags.append("有塑形配方")
                champ = intrinsic_champion(it, frame, info(intrinsic))
                if champ:
                    tags.append("反" + champ)
                if frame:
                    summary = f"{frame} · {info(intrinsic)}" if info(intrinsic) else frame
                else:
                    summary = " · ".join(tags[:5])
                if quality == "异域":
                    for p in plugs:
                        if p.get("itemTypeDisplayName") == "特性" and info(p):
                            details.append(detail(name(p), info(p)))
                            extra.append(name(p))
                values = {stats[k]: v["value"] for k, v in it.get("stats", {}).get("stats", {}).items()
                          if k in stats}
                overview = [f"{'射速' if k == '每分钟发射数' else k} {values[k]}" for k in
                            ("每分钟发射数", "充能时间", "蓄力时间", "射程", "爆炸范围", "弹头速度", "稳定性", "操控性",
                             "填装速度", "弹匣", "辅助瞄准", "空中效率", "挥舞速度", "防御抗性", "防御效率", "弹药容量",
                             "防御持久", "护盾持续时间", "精度", "发热量", "冷却效率") if k in values]
                if overview:
                    details.append(detail("基础面板", " · ".join(overview)))
                if champ:
                    details.append(detail("反勇士", "克制" + champ + "勇士，装备时请核对武器图标。"))
                if src:
                    details.append(detail("收藏来源", src))
                record(it, "武器", summary, tags, details, extra, group=(kind, element), rank=rank)
            else:
                hero = HERO[it["classType"]]
                tags = [quality, hero, kind]
                bonus = sets.get(str(block.get("equipableItemSetHash")), {})
                if name(bonus):
                    tags.append("套装")
                    extra.append(name(bonus))
                    for effect in bonus.get("setPerks", []):
                        perk = perks.get(str(effect["sandboxPerkHash"]), {})
                        if name(perk) and info(perk):
                            details.append(detail(f"{effect['requiredSetCount']} 件 · {name(perk)}", info(perk)))
                            extra.append(name(perk))
                if title in ("坚忍克己", "相对主义", "唯我主义"):
                    summary = "棱镜分支专用的异域职业物品，效果取决于实际掉落的两条异域特性。"
                    tags.append("棱镜")
                    extra.clear()
                elif title in ("永劫安泰", "永劫雨燕", "永劫灵魂"):
                    summary = "可切换永劫学派模组。与队友分配学派，按需要选择弹药补给或其他支援。"
                    for p in db.values():
                        if p.get("itemTypeDisplayName") == "永劫教派模组" and p["itemType"] == 19:
                            details.append(detail(name(p), description(p)))
                elif frame and info(intrinsic):
                    summary = frame + " · " + info(intrinsic)
                elif name(bonus):
                    summary = " · ".join([name(bonus), hero, kind])
                elif src:
                    summary = "收藏来源 · " + src
                else:
                    summary = f"{hero} · {quality}{kind}"
                if src and src not in summary:
                    details.append(detail("收藏来源", src))
                record(it, "装备", summary, tags, details, extra, group=(hero, kind), rank=rank)

        if typ != 19:
            continue
        ident = it.get("plug", {}).get("plugCategoryIdentifier", "").split(".")
        if len(ident) == 3 and ident[0] in CLASSES and ident[1] in COLORS and ident[2] in SKILLS:
            hero, color, ability = CLASSES[ident[0]], COLORS[ident[1]], SKILLS[ident[2]]
            if ability in ("星相", "超能"):
                class_info.setdefault((hero, color), {}).setdefault(ability, []).append(title)
            tags = [ability, hero, color]
            if color == "棱镜" and kind[:2] in COLORS.values():
                tags.append(kind[:2])
            conditional = {}
            for stat in it.get("investmentStats", []):
                attribute = stats.get(str(stat["statTypeHash"]))
                points = stat["value"]
                if attribute == "星相能量容量":
                    details.append(detail("碎片插槽", str(points)))
                if attribute in ATTRIBUTES:
                    if stat["isConditionallyActive"]:
                        conditional.setdefault(points, []).append(attribute)
                    else:
                        details.append(detail(attribute, f"{points:+d}"))
            for points, options in conditional.items():
                details.append(detail("条件属性", f"{' / '.join(options)} {points:+d}，以当前职业面板为准。"))
            if ability not in ("职业技能", "位移技能"):
                group = hero, color
            else:
                group = hero, ability
                prev = dataset.get(("技能", group, title), {})
                tags = unique(prev.get("tags", []) + tags)
            record(it, "技能", description(it), tags, details, extra, group, rank=(it["index"],))
        elif kind in MOD_TYPES or kind.endswith(("突袭模组", "护甲模组", "机灵模组")):
            if any(x in kind for x in ("弃用", "传承")) or title.startswith(("套装加成", "随机", "锁定的")):
                continue
            if title in RETIRED_MODS:
                continue
            energy = it.get("plug", {}).get("energyCost", {}).get("energyCost")
            if "护甲" in kind and energy:
                details.append(detail("基础能量消耗", str(energy)))
            tags = [kind]
            if "护甲" in kind:
                tags.append("护甲模组")
            for elm in ["动能", *COLORS.values()]:
                if elm in title:
                    tags.append(elm)
            record(it, "模组", description(it), tags, details, group=kind, rank=(energy or 0, -it["index"]))
        elif kind == "固有" and (title.endswith("框架") or title in ("激进爆弹", "重型点射", "适配点射", "散射",
                              "双重火力", "攻击型偃月", "适配偃月", "速射偃月", "动态热量武器", "平衡热量武器")):
            tags = ["武器框架"]
            for effect, frames in FRAMES.items():
                if title in frames:
                    tags.append("反" + effect)
            record(it, "词条", description(it), tags, group=kind, rank=(it["index"],))
        elif kind in PERK_TYPES and ident[0] != "mods":
            tags = [kind, "武器特性" if "特" in kind else "武器部件"]
            record(it, "词条", description(it), tags, group=kind, rank=(it["index"],))

    for it in db.values():
        if it["itemType"] != 16:
            continue
        hero = HERO[it["classType"]]
        color = next((c for c, titles in SUBCLASSES.items() if name(it) in titles), "")
        matches = class_info.get((hero, color))
        if not matches:
            continue
        details = [detail(k, "、".join(unique(v))) for k, v in matches.items()]
        choices = "、".join(matches.get("超能", []))
        record(it, "技能", f"{hero}的{color}分支，可选超能有{choices}。", ["分支职业", hero, color],
               details, rank=(it["index"],))

    def order(row):
        title, tags = row["title"], row["tags"]
        return (FAVORITES.index(title) if title in FAVORITES else 999, "异域" not in tags,
                "分支职业" not in tags, "套装" not in tags, "传说" not in tags, "强化特征" in tags,
                row.get("aliases", [title])[0].lower(), row["id"])

    groups = {}
    for row in sorted(dataset.values(), key=order):
        groups.setdefault(row["category"], []).append(row)
    rows = groups["武器"] + groups["装备"] + groups["技能"] + enemies() + groups["模组"] + groups["词条"]
    return rows, build_pools(rows, db, read("PlugSet"), damage, HERO, name, description)


def verify(rows):
    count = Counter(row["category"] for row in rows)
    assert len({row["id"] for row in rows}) == len(rows), "Duplicate IDs"
    assert count["武器"] > 1100 and count["装备"] > 2400 and count["技能"] > 250
    assert count["敌人"] >= 30 and count["模组"] > 180 and count["词条"] > 300
    assert sum(1 for row in rows if "分支职业" in row["tags"]) == 18
    abilities = [r["tags"] for r in rows if r["category"] == "技能"]
    for role in HERO[:3]:
        for element in COLORS.values():
            choices = Counter(t[0] for t in abilities if t[1] in (role, "通用") and
                              (t[2] == element or (t[0] in ("职业技能", "位移技能") and element in t)))
            assert set(SKILLS.values()) <= choices.keys(), (role, element, choices)
            assert choices["星相"] >= 2 and choices["碎片"] >= 2, (role, element, choices)
    for row in rows:
        assert row["title"] and row["summary"] and row["tags"]
        assert row["url"].startswith("https://") and row["id"].startswith("a-")
        if row["category"] == "模组":
            assert "弃用" not in row["summary"] and row["title"] not in RETIRED_MODS
        if row["category"] == "武器":
            assert row["tags"][3] in ("动能武器", "能量武器", "威能武器")
            assert row["tags"][4] in AMMO[1:]
        if row["category"] == "装备":
            assert row["tags"][1] in HERO[:3]
            assert row["tags"][2] in {"头盔", "臂铠", "胸部护甲", "腿部护甲", "猎人披风", "泰坦印记", "术士臂环"}
        assert all(field["label"] and field["value"] for field in row.get("details", ()))
        assert not re.search(r"[\ue000-\uf8ff]", json.dumps(row, ensure_ascii=False)), row
    for title, expected in [("加拉尔号角", "狼群弹药"), ("陨星胸甲", "雷霆冲击"),
                            ("流动状态", "震颤"), ("电弧虹吸", "能量球"), ("混沌之触", "电弧"),
                            ("烈日武器激涌", "额外伤害"), ("特殊终结技", "特殊弹药"), ("星界夜鹰", "黄金枪")]:
        assert any(row["title"] == title and expected in row["summary"] for row in rows), title
    print("Verified", len(rows), dict(count))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="Directory of static JSON components, for development only")
    parser.add_argument("--latest", action="store_true", help="Fetch newer definitions using BUNGIE_API_KEY")
    parser.add_argument("--verify", action="store_true", help="Only test the generated local file")
    args = parser.parse_args()
    if args.verify:
        rows = json.loads(OUT.read_text("utf-8"))
        verify(rows)
        verify_pools(rows, json.loads(POOLS.read_text("utf-8")))
        return
    if args.cache and args.latest:
        parser.error("--latest requires an isolated snapshot. Omit --cache.")
    with tempfile.TemporaryDirectory(dir=ROOT / "tools", prefix="atlas-") as work:
        cache = args.cache or Path(work)
        cache.mkdir(exist_ok=True, parents=True)
        get_files(cache, args.latest)
        rows, pools = build(cache)
        verify(rows)
        staged = Path(work) / POOLS.name
        staged.write_text(json.dumps(pools, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        verify_pools(rows, json.loads(staged.read_text("utf-8")))
        (Path(work) / OUT.name).write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        for path in (OUT, POOLS):
            staged = Path(work) / path.name
            print("Writing", path, staged.stat().st_size, "bytes")
            staged.replace(path)


if __name__ == "__main__":
    main()
