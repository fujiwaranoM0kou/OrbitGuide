"""Curated external references only. Retain source metadata and links, no scraped guide body."""

from pathlib import Path
import requests, re, html, json, time

ROOT = Path(__file__).resolve().parents[1]
links = """
242746 武器 凯旋赛季 地牢
238992 武器 凯旋赛季 锻造 异域任务
237738 武器 凯旋赛季 目的地
234584 武器 凯旋赛季 竞技场 铁旗 猛攻
232504 武器 凯旋赛季 高塔
230303 武器 凯旋赛季 火力战队
228998 武器 凯旋赛季 智谋 赛雀联赛
226983 武器 凯旋赛季 刀剑
225576 武器 凯旋赛季 催化 重弹药
225411 武器 凯旋赛季 催化 特殊弹药
225234 武器 凯旋赛季 催化 主弹药
221584 武器 凯旋丰碑
175045 术士 棱镜 溯回赛季 虚荣自负
166279 术士 冰影
158056 术士 光明飞蛾
154659 泰坦 棱镜 S26
154401 新手 武器
152709 先锋 宗师 日落 PvE
146098 突袭 玻璃宝库 Raid
145181 猎人 虚空 PvP
140638 泰坦 棱镜 宗师 日落
140871 术士 宗师
135980 泰坦 缚丝 怨魂赛季
134386 泰坦 虚空 没有B计划
134203 新手 黑话
133923 术士 棱镜
108665 猎人 棱镜 天赋信念
106884 突袭 救赎的边缘 Raid
106810 突袭 救赎的边缘 Raid
106700 泰坦 棱镜
104987 猎人 棱镜
103901 突袭 Raid
102638 智谋 配装
81535 熔炉竞技场 试炼 PvP
78336 新手 入坑
76497 新手 异域 获取
74244 猎人 冰影 深埋血脉
64029 泰坦 缚丝 PvE
37139 地牢
36799 全职业 配装 PvE 深渊赛季
28377 术士 缚丝
202006/1297301 地牢 预言
201910/1228313 突袭 救赎花园 Raid
201910/1228454 剧情 暗影要塞
202102/1363754 异域任务 亡者传说
"""
topic = {
    "玻璃宝库": "vault-of-glass",
    "预言": "prophecy",
    "救赎的边缘": "salvations-edge",
    "救赎花园": "garden-of-salvation",
}


def fetch(line):
    key, category, *tags = line.split()
    vg = "/" not in key
    url = (
        "https://www.vgover.com/news/" + key
        if vg
        else "https://www.gamersky.com/handbook/" + key + ".shtml"
    )
    r = requests.get(url, timeout=20)
    r.raise_for_status()
    s = r.content.decode("utf8")
    if vg:
        title = re.search(r'<h1 class="widget-article-title">(.*?)</h1>', s, re.S)[1]
        date = re.search(r'icon-time"></i>(\d{4}-\d{2}-\d{2})', s)[1]
        assert "命运2" in s or "命運2" in s
        author = None
    else:
        title = re.search(r"<title>(.*?)(?:_.*)?-游民星空", s)[1]
        date, author = re.search(
            r'class="detail">\s*(\d{4}-\d\d-\d\d).*?作者：([^<\s]+)', s, re.S
        ).groups()
    title = html.unescape(re.sub(r"<[^>]+>", "", title)).strip()
    result = dict(
        id=("vg-" if vg else "gs-") + key.split("/")[-1],
        kind="build" if category in ("猎人", "泰坦", "术士", "全职业") else "guide",
        title=title,
        category=category,
        tags=tags,
        sourceName="电玩帮" if vg else "游民星空",
        published=date,
        language="中文",
        url=url,
    )
    if author:
        result["author"] = author
    if tags and tags[0] in topic:
        result["topic"] = topic[tags[0]]
    if key == "78336":
        result["topic"] = "new-light"
    if "T0配装" in title:
        result["sourceTier"] = "T0"
    if key == "145181":
        result["aliases"] = ["虚空猎人", "虚空猎"]
    if key == "146098":
        result["aliases"] = ["VOG", "Vault of Glass"]
    return result


if __name__ == "__main__":
    rows = []
    for line in links.strip().splitlines():
        try:
            row = fetch(line)
            rows.append(row)
            print(row["published"], row["title"][:32], flush=True)
        except Exception as exc:
            print("ERROR", line, str(exc), flush=True)
        time.sleep(0.4)
    if len(rows) == len(links.strip().splitlines()):
        (ROOT / "src/data/articles.json").write_text(
            json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf8"
        )
    else:
        (ROOT / "build/checked-articles.json").write_text(
            json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf8"
        )
        raise SystemExit(1)
