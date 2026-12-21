#!/usr/bin/env python3
"""IndexNow：把網址直接通知 Bing（也轉給 Yandex、Naver 等），不用登入 Bing Webmaster。

金鑰檔是網站根目錄的 <32 位十六進位>.txt（公開檔、不是密碼），內容＝檔名。
用法：
  python3 scripts/indexnow.py --all            送 sitemap.xml 全部網址
  python3 scripts/indexnow.py --changed        送最近一次 commit 新增或改到的文章／頁面
  python3 scripts/indexnow.py URL [URL …]      送指定網址
  加 --dry-run 只列出不送
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOST = "www.bqfox.com"
ENDPOINT = "https://api.indexnow.org/indexnow"


def key() -> str:
    for f in ROOT.glob("*.txt"):
        if re.fullmatch(r"[0-9a-f]{32}", f.stem) and f.read_text().strip() == f.stem:
            return f.stem
    raise SystemExit("找不到 IndexNow 金鑰檔（根目錄 <32 位十六進位>.txt）")


def sitemap_urls() -> list[str]:
    return re.findall(r"<loc>([^<]+)</loc>", (ROOT / "sitemap.xml").read_text(encoding="utf-8"))


def changed_urls() -> list[str]:
    out = subprocess.run(["git", "diff", "--name-only", "--diff-filter=AM", "HEAD~1", "HEAD"],
                         capture_output=True, text=True, cwd=ROOT).stdout.split()
    live = set(sitemap_urls())
    urls = []
    for p in out:
        if not p.endswith(".html"):
            continue
        u = "https://www.bqfox.com/" + p[:-5]
        u = u.replace("/index", "/") if u.endswith("/index") else u
        if u in live:
            urls.append(u)
    return urls


def send(urls: list[str], dry: bool) -> int:
    urls = sorted(set(u for u in urls if u.startswith(f"https://{HOST}/")))
    print(f"IndexNow：{len(urls)} 個網址")
    if not urls or dry:
        for u in urls[:20]:
            print("  ", u)
        return 0
    k = key()
    for i in range(0, len(urls), 10000):
        body = json.dumps({"host": HOST, "key": k, "keyLocation": f"https://{HOST}/{k}.txt",
                           "urlList": urls[i:i + 10000]}).encode()
        req = urllib.request.Request(ENDPOINT, data=body, method="POST",
                                     headers={"Content-Type": "application/json; charset=utf-8"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                print(f"  回應 {r.status}（200／202＝收到）")
        except urllib.error.HTTPError as e:
            print(f"  回應 {e.code}：{e.read()[:200]!r}")
            # 403＝金鑰檔對方還沒讀到（剛上線常見）；不讓自動寫稿流程因此失敗
            return 0 if e.code in (403, 429) else 1
    return 0


def main(argv: list[str]) -> int:
    dry = "--dry-run" in argv
    args = [a for a in argv if not a.startswith("--")]
    if "--all" in argv:
        urls = sitemap_urls()
    elif "--changed" in argv:
        urls = changed_urls()
    else:
        urls = args
    return send(urls, dry)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
