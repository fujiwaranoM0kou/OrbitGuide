"""Public OpenAPI parameter binding, with a separate confirmation path for inventory actions."""

from __future__ import annotations
from functools import lru_cache
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote

if __package__:
    from .oauth_native import Problem
else:
    from oauth_native import Problem

SEARCH = {
    "User.SearchByGlobalNamePost": "/User/Search/GlobalName/{page}/",
    "Forum.GetRecruitmentThreadSummaries": "/Forum/Recruit/Summaries/",
    "GroupV2.GetRecommendedGroups": "/GroupV2/Recommended/{groupType}/{createDateRange}/",
    "GroupV2.GroupSearch": "/GroupV2/Search/",
    "GroupV2.GetGroupByNameV2": "/GroupV2/NameV2/",
    "Destiny2.SearchDestinyPlayerByBungieName": "/Destiny2/SearchDestinyPlayerByBungieName/{membershipType}/",
}


@lru_cache(maxsize=1)
def routes():
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    data = json.loads((root / "dist/bungie-api.json").read_text("utf8"))
    return {x["id"]: x for x in data["operations"]}


def query(client, action, values):
    op = routes().get(action)
    if (
        not op
        or (op["method"] != "GET" and SEARCH.get(action) != op["path"])
        or action == "Destiny2.AwaGetActionToken"
    ):
        raise Problem("这个接口不能在查询页调用。")
    if op["scopes"] and not client.session:
        raise Problem("请先登录，并确认应用权限包含 " + "、".join(op["scopes"]) + "。")
    path = op["path"]
    query, body = {}, {}
    for p in op["params"]:
        key = p["name"]
        v = str(values.get(key, "")).strip()
        if not v and not p["required"]:
            continue
        if not v or len(v) > 600 or any(not ch.isprintable() for ch in v):
            raise Problem("请检查参数 " + key + "。")
        if p["type"] == "integer" and not re.fullmatch(r"-?[0-9]{1,20}", v):
            raise Problem("参数 " + key + " 应为整数。")
        if p["kind"] == "path":
            if v in (".", "..") or any(c in v for c in "\\/%?#"):
                raise Problem("无效路径参数 " + key + "。")
            path = path.replace("{" + key + "}", quote(v, safe=""))
        elif p["kind"] == "body":
            body[key] = int(v) if p["type"] == "integer" else v
        elif p["kind"] == "query":
            query[key] = v
    if action == "Forum.GetRecruitmentThreadSummaries":
        ids = [v.strip() for v in body["threadIds"].split(",")]
        if len(ids) > 25 or any(not re.fullmatch("[0-9]{1,20}", v) for v in ids):
            raise Problem("请输入 1 到 25 个招募帖编号。")
        body = ids
    if action in SEARCH:
        raw = client.post(path, body)
    else:
        raw = client.get(path, query)
    text = json.dumps(raw, ensure_ascii=False, indent=2)
    if len(text) > 7_000_000:
        raise Problem("返回结果超过 700 万字符，请精简查询组件。")
    return text


def _batch_plan(profile, member, arg):
    """Rebuild an entire preview from authenticated instances before the first POST."""
    if not isinstance(arg, dict) or arg.get("op") not in ("move", "lock", "unlock"):
        raise Problem("未知的批量操作。")
    op = arg["op"]
    target = arg.get("target")
    picked = arg.get("items")
    if (
        not isinstance(picked, list)
        or not picked
        or len(picked) > len(profile["items"])
    ):
        raise Problem("请重新选择需要操作的物品。")
    if arg.get("characterId") != profile["characterId"]:
        raise Problem("当前角色已变化，请重新预览。")
    if op == "move" and not isinstance(target, str):
        raise Problem("请选择目的地。")
    lookup = {i["instanceId"]: i for i in profile["items"] if i["instanceId"]}
    requested = []
    seen = set()
    for item in picked:
        iid = item.get("instanceId") if isinstance(item, dict) else None
        row = lookup.get(iid) if isinstance(iid, str) else None
        if not row or iid in seen or item.get("hash") != row["hash"]:
            raise Problem("物品已变化或重复，请重新同步并预览。")
        seen.add(iid)
        requested.append((item, row))

    # Withdraw before cross-character transfers to free a transit slot.
    if op == "move":
        requested.sort(key=lambda pair: pair[1]["location"] != "仓库")
    current = dict(profile)
    current["items"] = [dict(i) for i in profile["items"]]
    simulated = {i["instanceId"]: i for i in current["items"] if i["instanceId"]}
    calls = []
    lines = []
    characters = {
        ch["id"]: ch["role"] + " · " + ch["id"][-4:] for ch in profile["characters"]
    }
    characters["vault"] = "保险库"
    for item, row in requested:
        iid = row["instanceId"]
        steps, _ = equipment_plan(
            current,
            member,
            "vault",
            {
                "instanceId": iid,
                "location": item.get("location"),
                "source": item.get("source"),
                "op": op,
                "target": target,
            },
        )
        source = item["source"]
        if op == "move":
            if not current.get("vaultCapacity") and source != "vault":
                raise Problem("保险库容量未知，无法验证批量转移。")
            if target != "vault" and (
                not row.get("slotCapacity") or not row.get("slot")
            ):
                raise Problem("无法核对目标背包的部位容量。")
            current["vaultUsed"] += int(target == "vault") - int(source == "vault")
            simulated[iid].update(
                location="仓库" if target == "vault" else "背包",
                characterId=None if target == "vault" else target,
            )
        calls.extend(steps)
        lines.append(f'{row["name"]} · {characters[source]} · 实例 {iid}')
    label = {"move": "转移", "lock": "锁定", "unlock": "解除锁定"}[op]
    if op == "move":
        label += "到" + characters[target]
    text = [
        f'{member["platform"]} · {member["name"]}',
        f"按预览{label} {len(lines)} 件物品",
    ]
    text.extend(lines[:10])
    if len(lines) > 10:
        text.append(f"另有 {len(lines)-10} 件，详见批量操作预览。")
    text.append(f"共 {len(calls)} 次请求。失败即停止，已完成的操作会保留。")
    if len(calls) > len(lines):
        text.append("跨角色转移中断时物品可能停留在保险库。")
    return calls, "\n".join(text)


_SLOTS = {
    "动能武器",
    "能量武器",
    "威能武器",
    "头盔",
    "臂铠",
    "胸部护甲",
    "腿部护甲",
    "职业护甲",
}


def _loadout_plan(profile, member, arg):
    """Build one confirmed transaction from current instance data. No implicit substitutes."""
    cid = profile["characterId"]
    if not isinstance(arg, dict) or arg.get("characterId") != cid:
        raise Problem("目标角色已变化，请重新同步。")
    ch = next((c for c in profile["characters"] if c["id"] == cid), None)
    packed = arg.get("items")
    if not ch or not isinstance(packed, list) or not 1 <= len(packed) <= 8:
        raise Problem("请选择 1 至 8 件真实装备。")
    worn = {
        i["slot"]: i
        for i in profile["items"]
        if i.get("equipped") and i.get("characterId") == cid and i.get("slot") in _SLOTS
    }
    lookup = {i["instanceId"]: i for i in profile["items"] if i.get("instanceId")}
    label = f'{member["platform"]} · {member["name"]} · {ch["role"]} · 尾号 {cid[-4:]}'
    base = dict(characterId=cid, membershipType=member["type"])
    if profile.get("inventoryWarning"):
        raise Problem("库存数据不完整，请同步后再试。")
    if "snapshot" in arg:
        index = arg["snapshot"]
        if (
            type(index) != int
            or not all(
                isinstance(i, str) and i.isdigit() and int(i) > 0 for i in packed
            )
            or index not in profile.get("emptyLoadouts", [])
            or set(worn) != _SLOTS
            or set(packed) != set(i["instanceId"] for i in worn.values())
        ):
            raise Problem("游戏内空位或穿戴已变，请重新同步。")
        branch = next(
            (
                item
                for item in profile["items"]
                if item.get("equipped")
                and item.get("characterId") == cid
                and item.get("slot") == "分支职业"
            ),
            None,
        )
        return [
            (
                "/Destiny2/Actions/Loadouts/SnapshotLoadout/",
                dict(**base, loadoutIndex=index),
            )
        ], "\n".join(
            [
                label,
                f"将游戏当前穿戴、技能和模组快照保存至第 {index+1} 个槽位。",
                "同步后若游戏内槽位已变化，保存可能覆盖变动。",
                *(
                    i["slot"] + " · " + i["name"] + " · 尾号 " + i["instanceId"][-5:]
                    for i in worn.values()
                ),
                *(
                    [branch["name"] + " · " + "、".join(branch.get("perks", []))]
                    if branch
                    else []
                ),
            ]
        )
    selected = set()
    moves = []
    equip = []
    plugs = []
    lines = [label, "按真实实例应用本地套装"]
    for item in packed:
        iid = item.get("instanceId") if isinstance(item, dict) else None
        r = lookup.get(iid) if isinstance(iid, str) and iid != "0" else None
        if (
            not r
            or r.get("hash") != item.get("hash")
            or r["quantity"] != 1
            or r["slot"] not in _SLOTS
            or r["slot"] in selected
            or r["category"] not in ("武器", "装备")
            or r.get("location") not in ("背包", "已装备", "仓库")
        ):
            raise Problem("实例、槽位或位置无效，请重新选择配装。")
        selected.add(r["slot"])
        source = "vault" if r["location"] == "仓库" else r.get("characterId")
        if (
            item.get("source") != source
            or item.get("location") != r["location"]
            or (r["category"] == "装备" and r.get("role") not in ("通用", ch["role"]))
        ):
            raise Problem("物品位置或职业不匹配，请检查配装。")
        if source != cid:
            moves.append(item)
        action = "保留"
        if source != cid or not r.get("equipped"):
            if r.get("canEquip") is False and source == cid:
                raise Problem("角色背包中有不可穿戴物品。")
            equip.append(iid)
            action = (
                "穿戴"
                if source == cid
                else (
                    "取出并穿戴"
                    if source == "vault"
                    else "从尾号 " + str(source)[-4:] + " 经保险库转移并穿戴"
                )
            )
        worn[r["slot"]] = r
        lines.append(f'{action} · {r["name"]} · 尾号 {iid[-5:]}')
        changes = item.get("changes", [])
        if not isinstance(changes, list) or len(changes) > 12:
            raise Problem("插槽变更无效。")
        used = set()
        for change in changes:
            slot = change.get("slot") if isinstance(change, dict) else None
            if type(slot) != int or slot < 0 or slot in used:
                raise Problem("插槽编号无效或重复。")
            used.add(slot)
            socket = next(
                (
                    s
                    for s in r.get("loadoutSockets", [])
                    if s["slot"] == slot and s["hash"] == change.get("before")
                ),
                None,
            )
            choice = (
                next(
                    (p for p in socket["available"] if p["hash"] == change.get("hash")),
                    None,
                )
                if socket
                else None
            )
            if not choice:
                raise Problem("当前插槽或可逆选项已改变，未提交。")
            plugs.append(
                (
                    "/Destiny2/Actions/Items/InsertSocketPlugFree/",
                    dict(
                        **base,
                        itemId=iid,
                        plug=dict(
                            socketIndex=slot,
                            socketArrayType=0,
                            plugItemHash=choice["hash"],
                        ),
                    ),
                )
            )
            lines.append(f'  槽 {slot+1} · {socket["name"]} → {choice["name"]}')
    if any(
        sum(r["category"] == kind and r["tier"] == "异域" for r in worn.values()) > 1
        for kind in ("武器", "装备")
    ):
        raise Problem("包含保留槽位后，异域武器和护甲各限一件。")
    calls = []
    if moves:
        calls, _ = _batch_plan(
            profile, member, dict(characterId=cid, target=cid, op="move", items=moves)
        )
    if equip:
        equip.sort(key=lambda i: lookup[i]["tier"] == "异域")
        calls.append(
            ("/Destiny2/Actions/Items/EquipItems/", dict(**base, itemIds=equip))
        )
    calls.extend(plugs)
    if not calls:
        raise Problem("当前已穿戴该组合，无需提交。")
    lines.append(
        f"共 {len(calls)} 次请求，按转移、穿戴、免费插槽顺序执行。\n失败即停，已完成的操作不会自动撤销。技能须手动核对。"
    )
    return calls, "\n".join(lines)


def equipment_plan(profile, member, action, arg):
    """Resolve a confirmed operation. Moving between guardians takes two requests."""
    if action == "vaultBatch":
        return _batch_plan(profile, member, arg)
    if action == "vaultSet":
        return _loadout_plan(profile, member, arg)
    if action != "vault":
        path, body, message = item_change(profile, member, action, arg)
        return [(path, body)], message
    if not isinstance(arg, dict):
        raise Problem("请选择保险库中的具体物品。")
    iid = arg.get("instanceId")
    row = next((i for i in profile["items"] if i["instanceId"] == iid), None)
    if (
        not iid
        or iid == "0"
        or not row
        or row["quantity"] != 1
        or row["category"] not in ("武器", "装备")
    ):
        raise Problem("只支持操作单件武器和护甲，请重新同步库存。")
    roster = {c["id"]: c for c in profile["characters"]}
    source = "vault" if row["location"] == "仓库" else row.get("characterId")
    if (
        source != arg.get("source")
        or row["location"] != arg.get("location")
        or (source != "vault" and source not in roster)
    ):
        raise Problem("物品位置已经变化，请同步库存。")
    op = arg.get("op")
    if op in ("lock", "unlock", "equip", "pull"):
        cid = profile["characterId"] if source == "vault" else source
        if op == "equip" and row.get("canEquip") is False:
            raise Problem("Bungie 标记此物品当前无法穿戴。")
        path, body, message = item_change(
            {**profile, "characterId": cid}, member, op, iid
        )
        return [(path, body)], message + "\n角色编号末四位 " + cid[-4:]
    target = arg.get("target")
    if (
        op != "move"
        or not isinstance(target, str)
        or target == source
        or (target != "vault" and target not in roster)
    ):
        raise Problem("请选择其他角色或保险库作为目的地。")
    if (
        row["location"] not in ("背包", "仓库")
        or row.get("equipped")
        or row.get("transferStatus") != 0
    ):
        raise Problem("该物品已装备或不可转移。请在游戏内检查。")
    if profile.get("vaultUsed") is None:
        raise Problem("未能读取保险库，暂时无法转移。")
    if (
        source != "vault"
        and profile.get("vaultCapacity")
        and profile["vaultUsed"] >= profile["vaultCapacity"]
    ):
        raise Problem("保险库已满，请先腾出一格。")
    if target != "vault" and row.get("slotCapacity") and row["slot"]:
        used = sum(
            i["location"] in ("背包", "已装备")
            and i["characterId"] == target
            and i["slot"] == row["slot"]
            for i in profile["items"]
        )
        if used >= row["slotCapacity"]:
            raise Problem("目标角色的" + row["slot"] + "已满，请先腾出位置。")

    def character(cid):
        c = roster[cid]
        return f"{c['role']} · {c['race']} · 尾号 {cid[-4:]}"

    calls = []
    route = []

    def transfer(cid, to_vault):
        calls.append(
            (
                "/Destiny2/Actions/Items/TransferItem/",
                {
                    "membershipType": member["type"],
                    "characterId": cid,
                    "itemId": iid,
                    "itemReferenceHash": row["hash"],
                    "stackSize": 1,
                    "transferToVault": to_vault,
                },
            )
        )

    if source != "vault":
        transfer(source, True)
        route.append(character(source))
    route.append("保险库")
    if target != "vault":
        transfer(target, False)
        route.append(character(target))
    message = (
        member["platform"]
        + " · "
        + member["name"]
        + "\n转移「"
        + row["name"]
        + "」\n"
        + " → ".join(route)
        + "\n实例 "
        + iid
        + "\n"
        + " · ".join(row["perks"][:6])
    )
    if len(calls) == 2:
        message += "\n将依次存入、取出。第二步失败时物品可能留在保险库。"
    return calls, message


def item_change(profile, member, action, arg):
    """Resolve every ID and field against the current authenticated inventory."""
    cid = profile["characterId"]
    ch = next(c for c in profile["characters"] if c["id"] == cid)
    base = {"characterId": cid, "membershipType": member["type"]}
    heading = member["platform"] + " · " + member["name"] + " · " + ch["role"]
    if action == "equipMany":
        if (
            not isinstance(arg, list)
            or not 2 <= len(arg) <= 8
            or len(set(arg)) != len(arg)
        ):
            raise Problem("请选择 2 到 8 件物品。")
        rows = [
            i
            for i in profile["items"]
            if i["instanceId"] in arg
            and i["location"] == "背包"
            and i.get("characterId") == cid
            and i["category"] in ("武器", "装备")
        ]
        if (
            len(rows) != len(arg)
            or len({i["slot"] for i in rows}) != len(arg)
            or any(
                sum(i["tier"] == "异域" and i["category"] == cat for i in rows) > 1
                for cat in ("装备", "武器")
            )
        ):
            raise Problem(
                "每个槽位只能选择一件当前角色背包内的装备，异域武器和护甲各限一件。"
            )
        return (
            "/Destiny2/Actions/Items/EquipItems/",
            {**base, "itemIds": arg},
            heading
            + "\n批量穿戴（可能部分成功）\n"
            + "\n".join(i["name"] + " · " + i["instanceId"] for i in rows),
        )
    if action == "equipLoadout":
        slot = next(
            (s for s in profile.get("loadouts", []) if str(s["index"]) == str(arg)),
            None,
        )
        if not slot:
            raise Problem("该配装槽位不可用。")
        if not slot.get("slotItems"):
            raise Problem("缺少配装插槽详情，请重新同步。")
        return (
            "/Destiny2/Actions/Loadouts/EquipLoadout/",
            {**base, "loadoutIndex": slot["index"]},
            heading
            + "\n应用游戏内第 "
            + str(slot["index"] + 1)
            + " 套配装\n"
            + "、".join(slot["items"])
            + ("\n" + "、".join(slot["plugs"]) if slot.get("plugs") else "")
            + "\n请在轨道、社交空间或离线时使用，完成后核对技能与模组。",
        )
    row = next((i for i in profile["items"] if i["instanceId"] == arg), None)
    if (
        row
        and arg
        and action in ("track", "untrack")
        and row.get("quest")
        and row["characterId"] == cid
        and row["location"] == "背包"
        and row["tracked"] == (action == "untrack")
    ):
        return (
            "/Destiny2/Actions/Items/SetTrackedState/",
            {**base, "itemId": arg, "state": action == "track"},
            heading
            + "\n"
            + ("追踪任务" if action == "track" else "取消追踪")
            + "「"
            + row["name"]
            + "」",
        )
    if (
        not row
        or not arg
        or arg == "0"
        or row["category"] not in ("武器", "装备")
        or row["quantity"] != 1
    ):
        raise Problem("物品信息已更改，请同步档案。")
    location = row["location"]
    if location not in ("已装备", "背包", "仓库", "邮政") or (
        location != "仓库" and row["characterId"] != cid
    ):
        raise Problem("请先选择对应角色。")
    base["itemId"] = arg
    path = "/Destiny2/Actions/Items/"
    if action == "equip" and location == "背包":
        op, label = "EquipItem", "穿戴"
    elif (
        action in ("lock", "unlock")
        and row.get("lockable")
        and location != "邮政"
        and row["locked"] == (action == "unlock")
    ):
        op, label = "SetLockState", ("锁定" if action == "lock" else "解除锁定")
        base["state"] = action == "lock"
    elif action == "pull" and location == "邮政":
        op, label = "PullFromPostmaster", "从邮政领取"
        base.update(itemReferenceHash=row["hash"], stackSize=1)
    elif (action == "store" and location == "背包") or (
        action == "take" and location == "仓库"
    ):
        op, label = "TransferItem", ("存入仓库" if action == "store" else "从仓库取出")
        base.update(
            itemReferenceHash=row["hash"],
            stackSize=1,
            transferToVault=action == "store",
        )
    else:
        raise Problem("该物品当前不支持这个操作，请同步后检查位置和锁定状态。")
    return (
        path + op + "/",
        base,
        heading
        + "\n"
        + label
        + "「"
        + row["name"]
        + "」\n实例 "
        + arg
        + "\n"
        + " · ".join(row["perks"][:6]),
    )
