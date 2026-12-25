"""Side-by-side installs. No package can supply an update URL or a post-install command."""

import hashlib, json, os, re, shutil, sys, tempfile, zipfile, time, stat
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit
import requests

VERSION = "3.0.0"
REPO = "fujiwaranoM0kou/OrbitGuide"
ASSET = "OrbitGuide-Windows-x64.zip"
LIMIT = 200 * 1024**2


def version(s):
    if not isinstance(s, str) or not re.fullmatch(r"v?\d{1,4}\.\d{1,4}\.\d{1,4}", s):
        raise ValueError("版本格式无效")
    return tuple(map(int, s.lstrip("v").split(".")))


def latest():
    with requests.get(
        "https://api.github.com/repos/" + REPO + "/releases/latest",
        headers={"Accept": "application/vnd.github+json"},
        timeout=(4, 12),
        allow_redirects=False,
    ) as result:
        if result.status_code == 404:
            return dict(status="尚未找到公开正式版", available=False)
        result.raise_for_status()
        if result.status_code != 200:
            raise ValueError("发布渠道不可用")
        release = result.json()
    tag = release["tag_name"]
    if (
        release.get("prerelease")
        or release.get("draft")
        or version(tag) <= version(VERSION)
    ):
        return dict(status="当前已是最新版本", available=False)
    url = f"https://github.com/{REPO}/releases/download/{tag}/{ASSET}"
    asset = next(
        (
            v
            for v in release["assets"]
            if v["name"] == ASSET and v["browser_download_url"] == url
        ),
        {},
    )
    digest = asset.get("digest") or ""
    if (
        not re.fullmatch("sha256:[a-f0-9]{64}", digest)
        or not 0 < asset.get("size", 0) < LIMIT
    ):
        return dict(status=tag + " 暂无可验证的安装包", available=False)
    return dict(
        status="有新版本 " + tag,
        tag=tag,
        available=True,
        digest=digest[7:],
        size=asset["size"],
    )


def unpack(package, dest):
    with zipfile.ZipFile(package) as archive:
        files = archive.infolist()
        if len(files) > 8000 or sum(v.file_size for v in files) > 800 * 1024**2:
            raise ValueError("安装包超出限制")
        seen = set()
        for item in files:
            path = PurePosixPath(item.filename)
            if (
                not path.parts
                or path.parts[0] != "OrbitGuide"
                or any(
                    t in ("..", ".")
                    or t.endswith((" ", "."))
                    or t.split(".")[0].upper()
                    in (
                        "CON",
                        "PRN",
                        "AUX",
                        "NUL",
                        *[f"{v}{n}" for v in ("COM", "LPT") for n in range(1, 10)],
                    )
                    for t in path.parts
                )
                or re.search(r"[\\:\x00-\x1f]", item.filename)
                or stat.S_ISLNK(item.external_attr >> 16)
                or str(path).casefold() in seen
            ):
                raise ValueError("安装包路径无效")
            seen.add(str(path).casefold())
        if (
            not {"orbitguide/orbitguide.exe", "orbitguide/_internal/dist/index.html"}
            <= seen
        ):
            raise ValueError("安装包不完整")
        archive.extractall(dest)


def fingerprint(root):
    checksum = hashlib.sha256()
    for path in sorted(root.rglob("*")):
        if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
            raise ValueError("目录包含外部链接")
        if path.is_file():
            checksum.update(path.relative_to(root).as_posix().encode() + b"\0")
            with path.open("rb") as f:
                checksum.update(hashlib.file_digest(f, "sha256").digest())
    return checksum.hexdigest()


def download(root):
    release = latest()
    if not release.get("available"):
        raise ValueError(release["status"])
    tag = release["tag"]
    versions = root / "versions"
    versions.mkdir(exist_ok=True)
    target = versions / tag.lstrip("v")
    if target.exists():
        raise ValueError("该版本目录已存在，未覆盖原安装")
    url = f"https://github.com/{REPO}/releases/download/{tag}/{ASSET}"
    with tempfile.TemporaryDirectory(dir=versions) as td:
        temp = Path(td)
        package = temp / "package.zip"
        digest = hashlib.sha256()
        with requests.Session() as s:
            s.trust_env = False
            for _ in range(4):
                address = urlsplit(url)
                if address.scheme != "https" or address.netloc not in {
                    "github.com",
                    "release-assets.githubusercontent.com",
                    "objects.githubusercontent.com",
                }:
                    raise ValueError("更新源无效")
                with s.get(
                    url, stream=True, allow_redirects=False, timeout=(5, 30)
                ) as resp:
                    if resp.is_redirect:
                        url = resp.headers["Location"]
                        continue
                    if resp.status_code != 200:
                        raise ValueError("下载失败")
                    with package.open("wb") as f:
                        for chunk in resp.iter_content(131072):
                            f.write(chunk)
                            digest.update(chunk)
                            if f.tell() > release["size"]:
                                raise ValueError("下载大小不符")
                    break
        if (
            not package.is_file()
            or package.stat().st_size != release["size"]
            or digest.hexdigest() != release["digest"]
        ):
            raise ValueError("安装包完整性验证失败")
        unpack(package, temp)
        verified = fingerprint(temp / "OrbitGuide")
        (temp / "OrbitGuide").rename(target)
    return dict(path=str(target / "OrbitGuide.exe"), version=tag, hash=verified)


def current():
    exe = Path(sys.executable).resolve()
    if not getattr(sys, "frozen", False) or exe.name != "OrbitGuide.exe":
        raise ValueError("仅打包版支持切换版本")
    return dict(path=str(exe), version=VERSION, hash=fingerprint(exe.parent))


def verified_exe(info):
    exe = Path(info["path"])
    if (
        not exe.is_file()
        or exe.name != "OrbitGuide.exe"
        or fingerprint(exe.parent) != info["hash"]
    ):
        raise ValueError("版本文件已变化，无法切换")
    return exe
