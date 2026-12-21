"""Generate a compact list of official Bungie routes and parameter names."""

import json, pathlib, re, requests, sys

root = pathlib.Path(__file__).resolve().parents[1]
source = "https://raw.githubusercontent.com/Bungie-net/api/master/openapi.json"
if len(sys.argv) > 1:
    api = json.loads(pathlib.Path(sys.argv[1]).read_bytes())
else:
    res = requests.get(source, timeout=20)
    res.raise_for_status()
    api = res.json()
ops = []
for path, block in api["paths"].items():
    for method in ("get", "post"):
        if method not in block:
            continue
        info = block[method]
        key = info["operationId"]
        params = [
            dict(
                name=p["name"],
                kind=p["in"],
                required=p.get("required", False) or p["in"] == "path",
                type=p["schema"].get("type", "string"),
            )
            for p in info.get("parameters", [])
        ]
        # Some GroupV2 routes declare currentpage in path without a placeholder.
        for p in params:
            if p["name"] == "currentpage" and "{currentpage}" not in path:
                p.update(kind="query", required=False)
        if method == "get":
            assert set(re.findall(r"{(.+?)}", path)) == {
                p["name"] for p in params if p["kind"] == "path"
            }, path
        scopes = [
            s for section in info.get("security", []) for s in section.get("oauth2", [])
        ]
        op = dict(
            id=key,
            method=method.upper(),
            path=path,
            params=params,
            scopes=scopes,
            preview=bool(info.get("x-preview")),
            read=method == "get" and key != "Destiny2.AwaGetActionToken",
        )
        if key in (
            "User.SearchByGlobalNamePost",
            "Forum.GetRecruitmentThreadSummaries",
            "GroupV2.GetRecommendedGroups",
            "GroupV2.GroupSearch",
            "GroupV2.GetGroupByNameV2",
        ):
            schema = (
                info.get("requestBody", {})
                .get("content", {})
                .get("application/json", {})
                .get("schema", {})
            )
            fields = (
                api["components"]["schemas"]
                .get(schema.get("$ref", "").split("/")[-1], {})
                .get("properties", {})
            )
            for n, field in fields.items():
                params.append(
                    dict(
                        name=n,
                        kind="body",
                        type=field.get("type", "string"),
                        required=key != "GroupV2.GroupSearch" or n == "groupType",
                    )
                )
            if key == "Forum.GetRecruitmentThreadSummaries":
                params.append(
                    dict(name="threadIds", kind="body", type="array", required=True)
                )
            op["read"] = True
        if key == "Destiny2.SearchDestinyPlayerByBungieName":
            op["params"].extend(
                [
                    dict(name=n, kind="body", required=True, type=t)
                    for n, t in [
                        ("displayName", "string"),
                        ("displayNameCode", "integer"),
                    ]
                ]
            )
            op["read"] = True
        ops.append(op)
assert len(ops) == len({o["id"] for o in ops})
(root / "public/bungie-api.json").write_text(
    json.dumps(
        dict(version=api["info"]["version"], operations=ops),
        ensure_ascii=False,
        separators=(",", ":"),
    ),
    encoding="utf8",
)
print(api["info"]["version"], len(ops), sum(x["read"] for x in ops))
