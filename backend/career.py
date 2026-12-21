"""On-demand read-only Bungie profile endpoints. No network or user state on import."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from functools import lru_cache
import gzip
import json
import math
from pathlib import Path
import sys

if __package__:
    from .oauth_native import Problem
    from .profile_data import _activity, _data, _id, _item, describe_item, definitions
else:
    from oauth_native import Problem
    from profile_data import _activity, _data, _id, _item, describe_item, definitions


# Mirrored route templates are machine-checked against Bungie's official OpenAPI document.
ROUTES = {
    "Destiny2.GetHistoricalStats": "/Destiny2/{membershipType}/Account/{destinyMembershipId}/Character/{characterId}/Stats/",
    "Destiny2.GetHistoricalStatsForAccount": "/Destiny2/{membershipType}/Account/{destinyMembershipId}/Stats/",
    "Destiny2.GetUniqueWeaponHistory": "/Destiny2/{membershipType}/Account/{destinyMembershipId}/Character/{characterId}/Stats/UniqueWeapons/",
    "Destiny2.GetDestinyAggregateActivityStats": "/Destiny2/{membershipType}/Account/{destinyMembershipId}/Character/{characterId}/Stats/AggregateActivityStats/",
    "Destiny2.GetPostGameCarnageReport": "/Destiny2/Stats/PostGameCarnageReport/{activityId}/",
    "Destiny2.GetItem": "/Destiny2/{membershipType}/Profile/{destinyMembershipId}/Item/{itemInstanceId}/",
    "GroupV2.GetGroupsForMember": "/GroupV2/User/{membershipType}/{membershipId}/{filter}/{groupType}/",
    "Destiny2.GetClanWeeklyRewardState": "/Destiny2/Clan/{groupId}/WeeklyRewardState/",
    "Destiny2.GetClanAggregateStats": "/Destiny2/Stats/AggregateClanStats/{groupId}/",
    "Destiny2.GetLinkedProfiles": "/Destiny2/{membershipType}/Profile/{membershipId}/LinkedProfiles/",
}
MODES = {
    "allpve": "PvE",
    "allpvp": "熔炉竞技场",
    "allpvecompetitive": "竞技 PvE",
    "allpvpcompetitive": "竞技 PvP",
    "allstrikes": "先锋打击",
    "raid": "突袭",
    "dungeon": "地牢",
    "gambit": "智谋",
    "story": "剧情",
    "patrol": "探索",
    "strike": "打击",
    "ironbanner": "铁旗",
    "allpvecomp": "智谋",
    "control": "占领",
    "all": "所有模式",
    "allpvpquickplay": "快速 PvP",
    "allpvpprivate": "私人比赛",
    "allpvpcomp": "竞技 PvP",
    "trialsofosiris": "奥斯里斯试炼",
}
PLATFORMS = {
    1: "Xbox",
    2: "PlayStation",
    3: "Steam",
    4: "Blizzard",
    5: "Stadia",
    6: "Epic",
    10: "Demon",
    20: "GoliathGame",
    254: "Bungie.net",
}
ROLES = {3655393761: "泰坦", 671679327: "猎人", 2271682572: "术士"}
LABELS = {
    "activitiesEntered": "参加活动",
    "activitiesCleared": "完成活动",
    "activitiesWon": "胜场",
    "activityCompletions": "完成次数",
    "activityWins": "胜场",
    "activityKills": "击杀",
    "activityDeaths": "死亡",
    "activityAssists": "助攻",
    "activityPrecisionKills": "精准击杀",
    "activityTimePlayedSeconds": "游玩时间",
    "activitySecondsPlayed": "游玩时间",
    "activityFastestCompletionMs": "最快完成",
    "activityKillsDeathsRatio": "击杀死亡比",
    "activityKillsDeathsAssists": "效率",
    "activityBestSingleGameKills": "单场最高击杀",
    "uniqueWeaponKills": "击杀",
    "uniqueWeaponPrecisionKills": "精准击杀",
    "uniqueWeaponKillsPrecisionKills": "精准占比",
    "kills": "击杀",
    "deaths": "死亡",
    "assists": "助攻",
    "killsDeathsRatio": "击杀死亡比",
    "killsDeathsAssists": "击杀助攻死亡比",
    "efficiency": "效率",
    "secondsPlayed": "游玩时间",
    "timePlayedSeconds": "游玩时间",
    "activityDurationSeconds": "活动时长",
    "precisionKills": "精准击杀",
    "bestSingleGameKills": "单场最高击杀",
    "longestKillSpree": "最长连杀",
    "longestSingleLife": "最长存活",
    "totalDeathDistance": "总死亡距离",
    "averageLifespan": "平均存活",
    "combatRating": "战斗评分",
    "score": "得分",
    "objectivesCompleted": "完成目标",
    "opponentsDefeated": "击败对手",
    "teamScore": "队伍得分",
    "weaponKillsSuper": "超能击杀",
    "weaponKillsMelee": "近战击杀",
    "weaponKillsGrenade": "手雷击杀",
    "weaponKillsAbility": "技能击杀",
    "weaponKillsHandCannon": "手炮击杀",
    "weaponKillsAutoRifle": "自动步枪击杀",
    "weaponKillsPulseRifle": "脉冲步枪击杀",
    "weaponKillsScoutRifle": "斥候步枪击杀",
    "weaponKillsSniper": "狙击步枪击杀",
    "weaponKillsShotgun": "霰弹枪击杀",
    "weaponKillsBow": "弓箭击杀",
    "weaponKillsSword": "刀剑击杀",
    "weaponKillsSideArm": "手枪击杀",
    "weaponKillsSubmachinegun": "微型冲锋枪击杀",
    "weaponKillsFusionRifle": "融合步枪击杀",
    "weaponKillsRocketLauncher": "火箭发射器击杀",
    "weaponKillsMachinegun": "机枪击杀",
    "weaponKillsGrenadeLauncher": "榴弹发射器击杀",
    "weaponKillsTraceRifle": "追踪步枪击杀",
    "weaponKillsGlaive": "偃月击杀",
    "weaponKillsLinearFusionRifle": "线性融合步枪击杀",
    "resurrectionsPerformed": "复活队友",
    "medalsEarned": "勋章",
    "medalsEarnedTotal": "获得勋章",
    "primevalDamage": "古昧伤害",
    "banked": "存入",
    "motesDeposited": "存入荧光",
    "invasions": "入侵",
    "damageDealt": "造成伤害",
    "damageTaken": "承受伤害",
    "bossDamage": "首领伤害",
    "orbsDropped": "生成能量球",
    "orbsGathered": "拾取能量球",
    "completed": "完成活动",
    "killsOfPlayerHunter": "击败猎人",
    "killsOfPlayerTitan": "击败泰坦",
    "killsOfPlayerWarlock": "击败术士",
    "remainingTime": "剩余时间",
    "startSeconds": "入场时间",
}
REPORT_STATS = (
    "kills",
    "deaths",
    "assists",
    "opponentsDefeated",
    "killsDeathsRatio",
    "precisionKills",
    "efficiency",
    "timePlayedSeconds",
    "completed",
    "score",
    "teamScore",
    "objectivesCompleted",
    "weaponKillsSuper",
    "weaponKillsGrenade",
    "weaponKillsMelee",
    "resurrectionsPerformed",
    "bossDamage",
    "primevalDamage",
    "motesDeposited",
    "invasions",
)
MODES_QUERY = "5,7,4,82,63,18"


@lru_cache(maxsize=1)
def _labels():
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    for folder in (root / "public", root / "dist", root):
        path = folder / "career-defs.json.gz"
        if path.is_file():
            with gzip.open(path, "rt", encoding="utf-8") as f:
                return json.load(f)
    raise Problem("缺少生涯数据定义，请重新构建应用。")


def _dict(value):
    return value if isinstance(value, dict) else {}


def _objects(rows):
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def _value(value):
    return type(value) in (int, float) and math.isfinite(value)


def _mode(key):
    return MODES.get(str(key).lower()) or definitions()["modeTypes"].get(str(key)) or str(key)


def _format(raw):
    return f"{raw:,.2f}".rstrip("0").rstrip(".")


def _num(values, key):
    return _dict(_dict(values.get(key)).get("basic")).get("value")


def _metrics(values, preferred=(), include_unknown=False):
    values = _dict(values)
    keys = list(preferred) if preferred else list(LABELS)
    if include_unknown:
        keys.extend(k for k in values if k not in keys and k not in ("activityHash", "weaponHash"))
    metrics = []
    for key in keys:
        pair = _dict(_dict(values.get(key)).get("basic"))
        n = pair.get("value")
        display = pair.get("displayValue")
        if _value(n):
            if key == "completed" and n in (0, 1):
                display = "是" if n else "否"
            elif key in (
                "secondsPlayed",
                "timePlayedSeconds",
                "activityDurationSeconds",
                "averageLifespan",
                "longestSingleLife",
                "activityTimePlayedSeconds",
                "activitySecondsPlayed",
                "activityFastestCompletionMs",
            ):
                sec = int(n / 1000) if key.endswith("Ms") else int(n)
                display = (
                    f"{sec//3600} 时 {sec%3600//60} 分" if sec >= 3600 else f"{sec//60} 分 {sec%60} 秒"
                )
            elif key != "uniqueWeaponKillsPrecisionKills" or not display:
                display = _format(n)
        if isinstance(display, str) and display.strip():
            metrics.append([LABELS.get(key, key), display.strip()])
    return metrics


def _block(title, stats=(), rows=(), subtitle=""):
    return {"title": title, "subtitle": subtitle, "stats": list(stats), "rows": list(rows)}


def _result(blocks):
    return {"blocks": [b for b in blocks if b["stats"] or b["rows"]]}


def _common(values):
    return _metrics(
        values,
        (
            "activitiesEntered",
            "activitiesCleared",
            "activitiesWon",
            "secondsPlayed",
            "kills",
            "assists",
            "deaths",
            "killsDeathsRatio",
            "precisionKills",
            "bestSingleGameKills",
        ),
    )


def _lifetime(response, profile, account):
    group = _dict(response.get("mergedAllCharacters")) if account else {}
    modes = _dict(group.get("results")) if account else response
    blocks = []
    if account:
        by_char = []
        roles = {c["id"]: c["role"] for c in profile["characters"]}
        for char in _objects(response.get("characters")):
            if char.get("deleted"):
                continue
            cid = str(char.get("characterId") or "")
            metrics = _common(_dict(char.get("merged")).get("allTime"))
            if metrics and cid in roles:
                by_char.append({"title": roles[cid], "stats": metrics})
        blocks.append(
            _block(
                "账号合计",
                _metrics(_dict(group.get("merged")).get("allTime")),
                by_char,
                "角色列表仅列当前可见角色，账号合计取自 Bungie。",
            )
        )
    for name, period in modes.items():
        numbers = _metrics(_dict(period).get("allTime"))
        if numbers:
            blocks.append(_block(_mode(name), numbers))
    return _result(blocks)


def _daily(response):
    blocks = []
    for mode, data in response.items():
        days = []
        for day in _objects(_dict(data).get("daily")):
            fields = _common(day.get("values"))
            if day.get("period") and fields:
                days.append({"title": day["period"][:10], "stats": fields})
        blocks.append(_block(_mode(mode), rows=sorted(days, key=lambda r: r["title"], reverse=True)))
    return _result(blocks)


def _weapon_rows(weapons):
    rows = []
    for weapon in _objects(weapons):
        if not weapon.get("referenceId"):
            continue
        item = describe_item(weapon["referenceId"])
        values = _dict(weapon.get("values"))
        stats = _metrics(
            values,
            ("uniqueWeaponKills", "uniqueWeaponPrecisionKills", "uniqueWeaponKillsPrecisionKills"),
            include_unknown=True,
        )
        if stats:
            rows.append(
                {
                    "title": item["name"],
                    "subtitle": " · ".join(item["tags"]),
                    "stats": stats,
                    "rank": _num(values, "uniqueWeaponKills"),
                    "atlasId": item.get("atlasId"),
                }
            )
    return sorted(rows, key=lambda r: r["rank"] if _value(r["rank"]) else -1, reverse=True)


def _activity_rows(response):
    rows = []
    for record in _objects(response.get("activities")):
        key = record.get("activityHash")
        if not key:
            continue
        ref = _activity(key)
        values = _dict(record.get("values"))
        stats = _metrics(values, include_unknown=True)
        if stats:
            rows.append(
                {
                    "title": ref["name"],
                    "subtitle": ref.get("mode"),
                    "topic": ref.get("guideId"),
                    "stats": stats,
                    "rank": _num(values, "activityCompletions"),
                }
            )
    return sorted(rows, key=lambda r: r["rank"] if _value(r["rank"]) else -1, reverse=True)


def _user_name(user):
    return user.get("bungieGlobalDisplayName") or user.get("displayName") or ""


def _report(raw, cid, requested):
    details = _dict(raw.get("activityDetails"))
    if details.get("instanceId") and str(details["instanceId"]) != requested:
        raise Problem("战报场次与请求不一致，请刷新近期活动。")
    ref = _activity(
        details.get("referenceId") or details.get("directorActivityHash"), details.get("mode")
    )
    entries = []
    for entry in _objects(raw.get("entries")):
        player = _dict(entry.get("player"))
        who = _user_name(_dict(player.get("destinyUserInfo")))
        role = ROLES.get(player.get("classHash")) or player.get("characterClass")
        own = str(entry.get("characterId") or "") == cid
        extra = _dict(entry.get("extended"))
        values = {**_dict(extra.get("values")), **_dict(entry.get("values"))}
        if entry.get("score"):
            values.setdefault("score", entry["score"])
        fields = _metrics(values, REPORT_STATS)
        weapons = _weapon_rows(extra.get("weapons"))
        if not fields and not weapons:
            continue
        intro = [role, player.get("clanTag")]
        if _value(player.get("lightLevel")):
            intro.append("光等 " + str(player["lightLevel"]))
        if _value(_num(values, "team")):
            intro.append("队伍 " + _format(_num(values, "team")))
        entries.append(
            {
                "title": who or ("我的角色" if own else role or "未公开名称"),
                "mine": own,
                "subtitle": " · ".join(t for t in intro if t),
                "stats": fields,
                "children": weapons,
            }
        )
    teams = []
    for team in _objects(raw.get("teams")):
        metrics = _metrics({"score": team.get("score")})
        name = team.get("teamName") or (f"队伍 {team['teamId']}" if "teamId" in team else "")
        if metrics and name:
            teams.append([name, metrics[0][1]])
    entries.sort(key=lambda e: not e["mine"])
    return _result([_block(ref["name"], teams, entries, ref.get("mode", ""))])


def _objectives(data):
    rows = []
    labels = _labels()["objectives"]
    queue = [("", _data(data, "objectives").get("objectives"))]
    for key, goals in _dict(_data(data, "plugObjectives").get("objectivesPerPlug")).items():
        queue.append((describe_item(key)["name"], goals))
    for plug, goals in queue:
        for goal in _objects(goals):
            if goal.get("visible") is False:
                continue
            label = labels.get(str(goal.get("objectiveHash")))
            if not label and not plug:
                continue
            fields = []
            if _value(goal.get("progress")):
                v = _format(goal["progress"])
                if _value(goal.get("completionValue")) and goal["completionValue"] > 0:
                    v += " / " + _format(goal["completionValue"])
                fields.append(["进度", v])
            if isinstance(goal.get("complete"), bool):
                fields.append(["状态", "已完成" if goal["complete"] else "未完成"])
            if fields:
                rows.append({"title": label or plug, "subtitle": plug if label else "", "stats": fields})
    return rows


def _instance(raw, requested):
    base = _data(raw, "item")
    if not base.get("itemHash") or str(base.get("itemInstanceId") or "") != requested:
        raise Problem("Bungie 未返回这件物品的实例，请检查物品读取权限并刷新档案。")
    # GetItem uses single-component envelopes, whereas the profile parser expects
    # keyed instances. Only reshape the actual response, never copy profile stats.
    parts = {}
    for key in ("instance", "perks", "stats", "sockets"):
        part = _data(raw, key)
        if part:
            parts["instances" if key == "instance" else key] = {"data": {requested: part}}
    record = _item(base, parts, str(raw.get("characterId") or ""), "")
    instance = _data(raw, "instance")
    metrics = []
    if _value(record.get("light")):
        metrics.append(["光等", str(record["light"])])
    if _value(instance.get("gearTier")):
        metrics.append(["装备阶级", str(instance["gearTier"])])
    if isinstance(instance.get("isEquipped"), bool):
        metrics.append(["装备状态", "已装备" if instance["isEquipped"] else "未装备"])
    if isinstance(instance.get("canEquip"), bool):
        metrics.append(["当前可装备", "是" if instance["canEquip"] else "否"])
    energy = _dict(instance.get("energy"))
    if _value(energy.get("energyUsed")) and _value(energy.get("energyCapacity")):
        metrics.append(["能量用量", f"{energy['energyUsed']} / {energy['energyCapacity']}"])
    metrics.extend([k, _format(v)] for k, v in record["stats"].items())
    cards = []
    if record["perks"]:
        cards.append({"title": "当前特性", "subtitle": " · ".join(record["perks"]), "stats": []})
    sockets = _data(raw, "sockets").get("sockets") or []
    reusable = _dict(_data(raw, "reusablePlugs").get("plugs"))
    for index, socket in enumerate(sockets):
        if (
            not isinstance(socket, dict)
            or socket.get("isVisible") is False
            or not socket.get("plugHash")
        ):
            continue
        active = describe_item(socket["plugHash"])
        choices = []
        for plug in _objects(reusable.get(str(index))):
            h = plug.get("plugItemHash")
            if h and h != active["hash"] and plug.get("canInsert"):
                choices.append(describe_item(h)["name"])
        if choices:
            cards.append(
                {
                    "title": f"插槽 {index+1} · {active['name']}",
                    "subtitle": "可替换为 " + "、".join(dict.fromkeys(choices)),
                    "stats": [],
                }
            )
    return _result(
        [
            _block(record["name"], metrics, cards, " · ".join(record["tags"])),
            _block("追踪与目标", rows=_objectives(raw)),
        ]
    )


def _linked(raw):
    blocks = []
    for user in _objects(raw.get("profiles")):
        platform = PLATFORMS.get(user.get("membershipType"))
        title = _user_name(user)
        if not title or not platform:
            continue
        fields = [["平台", platform]]
        if user.get("dateLastPlayed"):
            fields.append(["上次游玩", user["dateLastPlayed"][:10]])
        if user.get("isCrossSavePrimary"):
            fields.append(["跨平台存档", "主档案"])
        elif user.get("isOverridden"):
            fields.append(["跨平台存档", "非活动档案"])
        blocks.append(_block(title, fields))
    return _result(blocks)


def _clans(raw):
    results = []
    for membership in _objects(raw.get("results")):
        clan = _dict(membership.get("group"))
        if clan.get("groupType") != 1 or not clan.get("groupId"):
            continue
        member = _dict(membership.get("member"))
        info = _dict(clan.get("clanInfo"))
        fields = []
        if info.get("clanCallsign"):
            fields.append(["公会标签", info["clanCallsign"]])
        if _value(clan.get("memberCount")):
            fields.append(["成员", str(clan["memberCount"])])
        if member.get("joinDate"):
            fields.append(["加入日期", member["joinDate"][:10]])
        role = {1: "新成员", 2: "成员", 3: "管理员", 4: "代理会长", 5: "会长"}.get(
            member.get("memberType")
        )
        if role:
            fields.append(["身份", role])
        card = _block(clan["name"], fields, subtitle=clan.get("motto") or "")
        card["clanId"] = _id(clan["groupId"])
        results.append(card)
    return results


def _weekly(raw):
    groups = []
    for cat in _objects(raw.get("rewards")):
        lookup = _labels()["weekly"].get(str(cat.get("rewardCategoryHash")))
        if not lookup:
            continue
        fields = []
        for entry in _objects(cat.get("entries")):
            label = lookup["entries"].get(str(entry.get("rewardEntryHash")))
            if label and isinstance(entry.get("earned"), bool):
                fields.append([label, "已达成" if entry["earned"] else "尚未达成"])
        groups.append(_block(lookup["period"], fields))
    return _result(groups)


def _aggregate(raw):
    buckets = {}
    for row in _objects(raw):
        if row.get("statId") and row.get("mode") is not None:
            buckets.setdefault(row["mode"], {})[row["statId"]] = row.get("value")
    return _result(
        [_block(_mode(mode), _metrics(stats, include_unknown=True)) for mode, stats in buckets.items()]
    )


def fetch_career(get, membership_type, membership_id, cid, profile, history, action, arg=""):
    """Only allowlisted actions; instance and history IDs must come from this session."""
    target = _id(membership_id)
    source = {
        "membershipType": _id(membership_type),
        "membershipId": target,
        "destinyMembershipId": target,
        "characterId": _id(cid),
    }

    def call(name, params=None, **keys):
        path = ROUTES[name].format(**source, **keys)
        return get(path, params)

    if action == "character":
        raw = call(
            "Destiny2.GetHistoricalStats", {"periodType": 2, "groups": "1,2", "modes": MODES_QUERY}
        )
        return _lifetime(raw, profile, False)
    if action == "account":
        return _lifetime(call("Destiny2.GetHistoricalStatsForAccount", {"groups": "1,2"}), profile, True)
    if action == "daily":
        today = datetime.now(UTC).date()
        return _daily(
            call(
                "Destiny2.GetHistoricalStats",
                {
                    "periodType": 1,
                    "groups": "1",
                    "modes": "5,7,63",
                    "daystart": (today - timedelta(days=13)).isoformat(),
                    "dayend": today.isoformat(),
                },
            )
        )
    if action == "weapons":
        return _result(
            [
                _block(
                    "特定武器战绩",
                    rows=_weapon_rows(call("Destiny2.GetUniqueWeaponHistory").get("weapons")),
                )
            ]
        )
    if action == "activities":
        return _result(
            [
                _block(
                    "分关卡统计", rows=_activity_rows(call("Destiny2.GetDestinyAggregateActivityStats"))
                )
            ]
        )
    if action == "report":
        if not arg or not any(entry.get("instanceId") == arg for entry in history):
            raise Problem("所选场次已不在近期活动中，请刷新后再选。")
        return _report(call("Destiny2.GetPostGameCarnageReport", activityId=_id(arg)), str(cid), arg)
    if action == "item":
        if not arg or not any(item.get("instanceId") == arg for item in profile.get("items", [])):
            raise Problem("当前档案中没有这件物品，请刷新后重新选择。")
        return _instance(
            call(
                "Destiny2.GetItem",
                {"components": "300,301,302,304,305,307,309,310"},
                itemInstanceId=_id(arg),
            ),
            arg,
        )
    if action == "linked":
        return _linked(call("Destiny2.GetLinkedProfiles", {"getAllMemberships": "true"}))
    if action in ("clan", "weekly", "clanStats"):
        clans = _clans(call("GroupV2.GetGroupsForMember", filter="0", groupType="1"))
        if action == "clan":
            return {"blocks": clans}
        if not arg or not any(group["clanId"] == arg for group in clans):
            raise Problem("未能确认当前公会关系，请先重新读取公会。")
        if action == "weekly":
            return _weekly(call("Destiny2.GetClanWeeklyRewardState", groupId=arg))
        return _aggregate(call("Destiny2.GetClanAggregateStats", {"modes": MODES_QUERY}, groupId=arg))
    raise Problem("不支持的生涯查询。")
