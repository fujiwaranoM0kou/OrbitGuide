"""Public guide discovery. Only talk to fixed public endpoints, without game credentials."""

import html
import json
import re
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote_plus, urlsplit

import requests

if __package__:
    from .oauth_native import Problem
else:
    from oauth_native import Problem

BILI = "哔哩哔哩"
VG = "电玩帮"
GS = "游民星空"
EN = "Blueberries.gg"
INDEXES = {
    VG: "https://www.vgover.com/news?cid=65410",
    GS: "https://www.gamersky.com/handbook/85127/",
    EN: "https://www.blueberries.gg/post-sitemap.xml",
}
# Only these single-work URLs may be requested. Strip tracking, keep the BV as
# the parent of all parts. Never request an arbitrary URL supplied by a model.
ROUTES = (
    (BILI, "www.bilibili.com", r"/video/(BV[0-9A-Za-z]{10})/?", "bv-", "/video/{}/"),
    (VG, "www.vgover.com", r"/news/(\d{1,12})/?", "vg-", "/news/{}"),
    (
        GS,
        "www.gamersky.com",
        r"/handbook/(\d{6}/\d{1,12})(?:_\d+)?\.shtml",
        "gs-",
        "/handbook/{}.shtml",
    ),
    (EN, "www.blueberries.gg", r"/([a-z0-9-]+/[a-z0-9-]+)/?", "bb-", "/{}/"),
)


def canonical(url):
    if not isinstance(url, str) or len(url) > 800 or re.search(r"[\s\\]", url):
        return None
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme != "https":
        return None
    for site, host, path, prefix, fmt in ROUTES:
        if parts.netloc.lower() != host:
            continue
        match = re.fullmatch(path, parts.path)
        if match:
            key = match[1]
            return dict(
                id=prefix + (key.split("/")[-1] if site == GS else key),
                site=site,
                url="https://" + host + fmt.format(key),
                lang="英文" if site == EN else "中文",
                medium="视频" if site == BILI else "图文",
            )
    return None


def request(url, *, body=None, secret="", cancel=None, limit=3_000_000):
    """One bounded request. Refuse redirects, credential inheritance and raw errors."""
    headers = {"User-Agent": "OrbitGuide/1.5 (public guide catalog)"}
    if secret:
        headers["Authorization"] = "Bearer " + secret
    started = time.monotonic()
    try:
        with requests.Session() as session:
            session.trust_env = False
            with session.request(
                "POST" if body is not None else "GET",
                url,
                json=body,
                headers=headers,
                stream=True,
                allow_redirects=False,
                timeout=(5, 25 if body else 10),
            ) as reply:
                if reply.status_code != 200:
                    raise Problem(f"HTTP {reply.status_code}")
                chunks = bytearray()
                for chunk in reply.iter_content(32768):
                    if cancel and cancel.is_set():
                        raise Problem("已停止")
                    if time.monotonic() - started > (38 if body else 18):
                        raise Problem("请求超时")
                    chunks.extend(chunk)
                    if len(chunks) > limit:
                        raise Problem("响应过大")
                return chunks.decode("utf-8-sig", errors="replace")
    except (requests.RequestException, UnicodeError, ValueError) as exc:
        raise Problem("网络或证书异常") from exc


meter = None


def post(url, data, key, cancel=None):
    if meter:
        if __package__:
            from .meter import Quota
        else:
            from meter import Quota
        try:
            reserved = meter.reserve(url)
        except Quota as exc:
            raise Problem(str(exc)) from exc
    try:
        result = json.loads(
            request(url, body=data, secret=key, cancel=cancel, limit=800_000)
        )
    except (ValueError, RecursionError) as exc:
        raise Problem("服务未返回 JSON") from exc
    if not isinstance(result, dict) or "error" in result:
        raise Problem("接口返回错误，请检查配置")
    if meter:
        meter.settle(reserved, data, result)
    return result


def clean(s, n=180):
    if not isinstance(s, str):
        return ""
    text = html.unescape(re.sub(r"<[^>]{1,500}>", "", s))
    return " ".join(text.split())[:n]


def one(s, pat):
    m = re.search(pat, s, re.S | re.I)
    return clean(m[1], 500) if m else ""


def listing(site, page):
    if site == BILI:
        # Indexed search pages can contain either rendered cards or a serialized
        # result list. Read only the public ID and title, never evaluate page JS.
        for bv, title in re.findall(
            r'href="//www\.bilibili\.com/video/(BV\w{10})/"[^>]*>\s*<h3 [^>]*title="([^"]+)"',
            page,
        ):
            yield "https://www.bilibili.com/video/" + bv + "/", clean(title)
        for bv, raw in re.findall(
            r'\bbvid:"(BV\w{10})",title:("(?:[^"\\]|\\.){1,1600}")', page
        ):
            try:
                yield "https://www.bilibili.com/video/" + bv + "/", clean(
                    json.loads(raw)
                )
            except ValueError:
                continue
    elif site == EN:
        # Slugs are discovery hints only. Fetch title, date and author at the canonical page.
        for url in re.findall(r"<loc>([^<]{1,250})</loc>", page):
            yield url, url.rstrip("/").rsplit("/", 1)[-1].replace("-", " ")
    elif site in INDEXES:
        for url, title in re.findall(
            r'<a [^>]*?href="([^"]{1,200})"[^>]*?title="([^"]+)"', page
        ):
            if site == VG and url.startswith("/news/"):
                yield "https://www.vgover.com" + url, clean(title)
            if site == GS and "/handbook/" in url:
                yield url, clean(title)


def discover(site, query, cancel):
    if site == BILI:
        url = "https://search.bilibili.com/all?keyword=" + quote_plus("命运2 " + query)
    else:
        url = INDEXES[site]
    page = request(url, cancel=cancel, limit=6_000_000 if site == EN else 3_000_000)
    rows = {}
    for url, title in listing(site, page):
        row = canonical(url)
        if row and row["site"] == site and title:
            rows.setdefault(row["id"], dict(row, title=title))
    if not rows:
        raise Problem("未读到可验证的结果列表")
    return list(rows.values())


def video(page, url):
    for raw in re.findall(
        r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', page, re.S
    ):
        try:
            data = json.loads(raw)
        except (ValueError, RecursionError):
            continue
        if (
            not isinstance(data, dict)
            or data.get("@type") != "VideoObject"
            or data.get("url") != url
        ):
            continue
        date = (
            datetime.fromisoformat(data["datePublished"])
            .astimezone(timezone(timedelta(hours=8)))
            .date()
            .isoformat()
        )
        tags = data.get("keywords", [])
        return (
            clean(data.get("name")),
            clean(data.get("author", {}).get("name"), 70),
            date,
            clean(data.get("description"), 240),
            (
                [clean(t, 36) for t in tags[:18] if isinstance(t, str)]
                if isinstance(tags, list)
                else []
            ),
        )
    raise Problem("未核实视频编号")


def read_work(row, page):
    site = row["site"]
    url = row["url"]
    note = ""
    tags = []
    try:
        if site == BILI:
            title, author, date, note, tags = video(page, url)
        else:
            meta = one(
                page,
                r'<(?:link rel="canonical" href|meta property="og:url" content)="([^"]+)"',
            )
            if not canonical(meta) or canonical(meta)["url"] != url:
                raise Problem("原作链接不一致")
            if site == VG:
                title = one(page, r'<h1 class="widget-article-title">(.*?)</h1>')
                author = ""
                date = one(page, r'icon-time"></i>(\d{4}-\d\d-\d\d)')
                if "/news?cid=65410" in one_raw_info(page):
                    tags = ["命运2"]
            elif site == GS:
                title = one(page, r"<title>(.*?)(?:_.*)?-游民星空")
                author = one(page, r'class="detail">.{0,200}?作者：([^<\s]+)')
                date = one(page, r'class="detail">\s*(\d{4}-\d\d-\d\d)')
            else:
                title = one(page, r'property="og:title" content="([^"]+)"')
                author = one(page, r'rel="author">([^<]+)</a>')
                date = one(
                    page,
                    r'property="article:published_time" content="(\d{4}-\d\d-\d\d)',
                )
                note = one(page, r'property="og:description" content="([^"]+)"')[:240]
        if (
            not title
            or not date
            or datetime.fromisoformat(date).date()
            > datetime.now(timezone.utc).date() + timedelta(days=1)
        ):
            raise Problem("原题或发布日期未核实")
        return dict(
            row, title=title, author=author, published=date, note=note, keywords=tags
        )
    except (TypeError, ValueError, KeyError, AttributeError, OverflowError) as exc:
        raise Problem("原作元数据格式已变化") from exc


def one_raw_info(page):
    start = page.find('class="widget-article-info"')
    return page[start : start + 850] if start >= 0 else ""
