#!/usr/bin/env python3
"""bqfox SEO 檢查（推上線前跑；自動文章流程每次也跑）

    python3 scripts/seo_check.py            # 檢查本 repo
    python3 scripts/seo_check.py --self-test  # 只跑陽性對照

離開碼：0 全過／1 有違反／2 陽性對照沒抓到（檢查本身壞了，結果不可信）

每次正式檢查前都先跑陽性對照：在暫存複本裡故意弄壞每一項，確認每一項都抓得到。
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from functools import lru_cache
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import seo_build as B
import seo_normalize as N  # noqa: E402
import mini_calc as M  # noqa: E402

MIN_INBOUND = 3
MAX_STATIC, MAX_DYNAMIC = 2000, 100


def body_links(html: str) -> list[str]:
    """正文區的連結：拿掉 nav／header／footer／aside 之後的 href"""
    h = re.sub(r"<(nav|header|footer|aside)\b.*?</\1>", "", html, flags=re.S | re.I)
    return re.findall(r'<a\b[^>]*href=["\']([^"\']+)["\']', h, re.I)


DEPTH_MARK = "<!-- bq:depth v2 -->"
MIN_BODY_LINKS = 5  # 每篇文章本文至少連到 5 個不同的站內頁（寶璣 2027-01-02）


def article_links(rel: str, html: str) -> set[str]:
    """本文連到幾個不同的站內頁：不算目錄、延伸閱讀、側欄，也不算自動插入的計算機"""
    a = html.find('<article class="art-body">')
    body = M.strip(html[a:html.find("</article>", a)]) if a >= 0 else ""
    got = {re.split(r"[#?]", u)[0].rstrip("/") for u in re.findall(r'<a\b[^>]*href="(/(?:blog/articles|pages|tools|news)/[^"]*)"', body)}
    return got - {B.clean_url(rel)}


def mini_problems(rel: str, html: str) -> list[str]:
    """內文計算機：該有的要有、不能重複；計算機的 id 不能重複"""
    slug = rel[len("blog/articles/"):-len(".html")]
    a = html.find('<article class="art-body">')
    n = html.count("data-bq-calc=", a, html.find("</article>", a))
    if slug in M.NONE:
        return ["列在 NONE 卻有計算機"] if M.START in html else []
    out = [] if n else ["本文沒有計算機（沒有合適的要寫進 mini_calc.py 的 NONE 並附理由）"]
    if html.count(M.START) > 1 or (M.START in html and n > 1):
        out.append("計算機重複")
    ids = re.findall(r'\bid="(m(?:c|ini)-[^"]+)"', html)
    if len(ids) != len(set(ids)):
        out.append("計算機的 id 重複")
    return out


def article_text(html: str) -> str:
    a = html.find('<article class="art-body">')
    b = html.find("</article>", a)
    body = M.strip(html[a:b] if a >= 0 and b > a else html)  # 自動插入的計算機不算本文字數，也不算實質更新
    body = re.sub(r"<!--.*?-->", "", re.sub(r"<(script|style)\b.*?</\1>", "", body, flags=re.S | re.I), flags=re.S)
    body = re.sub(r'<details class="bq-toc".*?</details>', "", body, flags=re.S)
    return re.sub(r"\s+", "", re.sub(r"<[^>]+>", "", body))


def depth_problems(html: str) -> list[str]:
    out = []
    t = article_text(html)
    a = html.find('<article class="art-body">')
    body = html[a:html.find("</article>", a)]
    if len(t) < 6000:
        out.append(f"本文只有 {len(t)} 字（至少 6,000）")
    if body.count("<table") < 3:
        out.append(f"表格只有 {body.count('<table')} 張（至少 3 張）")
    if 'class="bq-law"' not in body:
        out.append("沒有「法規提醒」區塊（bq-law）")
    if 'class="bq-summary"' not in body:
        out.append("沒有重點摘要")
    for need in ("一句話答案", "適合閱讀對象", "常見錯誤", "常見問題", "結語", "參考資料"):
        if need not in t:
            out.append(f"缺「{need}」")
    if "law.moj.gov.tw" not in body:
        out.append("參考資料沒有連到全國法規資料庫")
    faq = re.search(r"<h2[^>]*>常見問題.*?(?=<h2|$)", body, re.S)
    if not faq or len(re.findall(r"<h3", faq.group(0))) < 5:
        out.append("常見問題少於 5 題")
    if len(re.findall(r'<a href="/blog/articles/[^"]+"', body)) < 3:
        out.append("內文連到其他文章少於 3 處")
    if len(re.findall(r"情境示意（假設）", t)) > 2:
        out.append("情境示意超過 2 處")
    return out


def _date_mod(html: str) -> str:
    m = re.search(r'"dateModified"\s*:\s*"([\d-]{10})', html)
    return m.group(1) if m else ""


def _title(html: str) -> str:
    m = re.search(r"<title>(.*?)</title>", html, re.S)
    return m.group(1) if m else ""


@lru_cache(maxsize=1)
def head_pages() -> dict[str, str]:
    """HEAD 裡所有 HTML 的內容，一次讀完（原本每頁叫一次 git show，25 個陽性對照要跑近九千次）"""
    names = subprocess.run(["git", "ls-tree", "-r", "-z", "--name-only", "HEAD"], cwd=B.ROOT, capture_output=True, check=True).stdout.decode().split("\0")
    names = [n for n in names if n.endswith(".html")]
    raw = subprocess.run(["git", "cat-file", "--batch"], cwd=B.ROOT, capture_output=True, check=True,
                         input="".join(f"HEAD:{n}\n" for n in names).encode()).stdout
    out, i = {}, 0
    for n in names:
        j = raw.index(b"\n", i)
        size = int(raw[i:j].split()[-1])
        out[n] = raw[j + 1:j + 1 + size].decode("utf-8", "replace")
        i = j + 1 + size + 1
    return out


def fake_refresh(root: Path, rel: str, html: str) -> str | None:
    """跟上一個 commit 比：改了 dateModified 或把標題年份往後改，本文卻幾乎沒變 ⇒ 擋下。"""
    old = head_pages().get(rel, "")  # 陽性對照的暫存複本沒有 .git，一律跟本 repo 的 HEAD 比
    if not old:
        return None
    date_bumped = _date_mod(html) > _date_mod(old) != ""
    yo, yn = re.findall(r"20\d\d", _title(old)), re.findall(r"20\d\d", _title(html))
    year_bumped = bool(yn) and (not yo or max(yn) > max(yo))
    if not (date_bumped or year_bumped):
        return None
    a, b = article_text(old), article_text(html)
    import difflib
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    changed = sum(max(i2 - i1, j2 - j1) for op, i1, i2, j1, j2 in sm.get_opcodes() if op != "equal")
    if changed < 300:
        what = "更新日期" if date_bumped else "標題年份"
        return f"改了{what}但本文只變動 {changed} 字（至少 300 字實質修改，不准只改日期或年份）"
    return None


def check(root: Path) -> list[str]:
    errs: list[str] = []
    files = B.html_files(root)
    live, moved = B.classify(root, files)
    res = B.Resolver(files, live, moved)

    # 1. sitemap
    sm = (root / "sitemap.xml").read_text(encoding="utf-8")
    if "<!--" in sm:
        errs.append("sitemap：含註解（任何人都看得到）")
    locs = re.findall(r"<loc>([^<]+)</loc>", sm)
    want = {B.SITE + B.clean_url(r) for r in live}
    for loc in locs:
        if loc.endswith(".html"):
            errs.append(f"sitemap：{loc} 帶 .html（會被 307）")
        elif loc not in want:
            errs.append(f"sitemap：{loc} 不是可收錄頁")
    for miss in sorted(want - set(locs)):
        errs.append(f"sitemap：漏了可收錄頁 {miss}")
    lms = re.findall(r"<lastmod>([^<]+)</lastmod>", sm)
    if len(lms) < len(locs):
        errs.append(f"sitemap：{len(locs) - len(lms)} 筆沒有 lastmod")

    # 2. 每頁 canonical 指向自己的乾淨網址
    for rel in live:
        can = B.canonical_of(B.read(root, rel))
        if can != B.SITE + B.clean_url(rel):
            errs.append(f"canonical：{rel} 是 {can}")

    # 3. 站內連結不指向 .html、不指向轉址頁、不斷
    inbound: Counter = Counter()
    for rel in files:
        if rel in moved:
            continue
        html = B.read(root, rel)
        for href in re.findall(r'href=["\']([^"\']+)["\']', html):
            if B.SKIP_HREF.match(href) or not re.match(r"^(/|" + B.HOST_RE + ")", href):
                if not B.SKIP_HREF.match(href) and not href.startswith(("/", "http")) and href.split("#")[0].endswith(".html"):
                    errs.append(f"連結：{rel} 有相對 .html 連結 {href}")
                continue
            path = B.strip_host(href).split("#")[0]
            if re.search(r"\.(css|js|png|jpe?g|webp|svg|ico|xml|txt|pdf)$", path):
                continue
            target = B.path_to_rel(path, res.files)
            if target is None:
                errs.append(f"連結：{rel} → {href} 找不到")
            elif path.endswith(".html") or target in moved:
                errs.append(f"連結：{rel} → {href} 會被轉址")
        if rel in live:
            for href in set(body_links(html)):
                if B.SKIP_HREF.match(href):
                    continue
                t = B.path_to_rel(B.strip_host(href).split("#")[0], res.files) if href.startswith(("/", "http")) else None
                if t and t != rel:
                    inbound[t] += 1

    # 4. 每篇文章至少被 MIN_INBOUND 個頁面的正文連到
    for rel in sorted(r for r in live if r.startswith("blog/articles/")):
        if inbound[rel] < MIN_INBOUND:
            errs.append(f"互連：{rel} 只被 {inbound[rel]} 頁連到（至少 {MIN_INBOUND}）")

    # 4-1. GA4：每一頁可收錄頁都要有、而且只有一份
    ga = "gtag/js?id=" + B.N.GA_ID
    for rel in sorted(live):
        n = B.read(root, rel).count(ga)
        if n != 1:
            errs.append(f"GA4：{rel} 標記 {n} 份（要剛好 1 份）")

    # 5. 文章結構化資料
    for rel in sorted(r for r in live if r.startswith("blog/articles/")):
        html = B.read(root, rel)
        if "BreadcrumbList" not in html:
            errs.append(f"結構化資料：{rel} 沒有麵包屑")
        # 麵包屑中間層沒有 item，Google 判為無效項目（2026-12-24 GSC 導覽標記 11 筆無效）
        for blk in re.findall(r'"BreadcrumbList".*?"itemListElement"\s*:\s*\[(.*?)\]\s*\}', html, re.S):
            els = re.findall(r'\{[^{}]*"ListItem"[^{}]*\}', blk)
            for el in els[:-1]:
                if '"item"' not in el:
                    errs.append(f"結構化資料：{rel} 麵包屑中間層缺 item")
                    break
        pub, mod = B.page_dates(html)
        if not mod:
            errs.append(f"結構化資料：{rel} 沒有 dateModified")

    # 5.5 外露的 Markdown 粗體（畫面與結構化資料）
    for rel in sorted(live):
        html = B.read(root, rel)
        n = B.visible_md_bold(html)
        ld = sum(len(B.MD_BOLD.findall(x)) for x in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S))
        if n or ld:
            errs.append(f"Markdown：{rel} 外露 ** 粗體 {n} 處、結構化資料 {ld} 處")

    # 5.6 頁面規範（docs/文章規範.md 第二節；seo_normalize 每次建置會修，這裡確認沒漏）
    for rel in sorted(live):
        html = B.read(root, rel)
        head = html[: html.find("</head>")]
        t = re.search(r"<title>(.*?)</title>", html, re.S)
        t = t.group(1).strip() if t else ""
        if not t.endswith("｜寶璣建設") or t.count("寶璣建設") != 1:
            errs.append(f"規範：{rel} 標題不是「主標題｜寶璣建設」：{t[:40]}")
        for k in ("og:title", "twitter:title"):
            v = re.search(rf'<meta (?:property|name)="{k}" content="([^"]*)"', head)
            if not v or v.group(1) != t:
                errs.append(f"規範：{rel} {k} 與 <title> 不同")
        if "max-snippet:-1" not in head:
            errs.append(f"規範：{rel} robots 沒有 max-snippet")
        img = re.search(r'<meta property="og:image" content="https://www\.bqfox\.com(/[^"]+)"', head)
        if not img or not img.group(1).endswith(".png") or not (root / img.group(1).lstrip("/")).exists():
            errs.append(f"規範：{rel} og:image 不存在或不是 PNG")
        for k in ("og:image:alt", "og:image:width", "og:url", "og:locale"):
            if f'"{k}"' not in head:
                errs.append(f"規範：{rel} 缺 {k}")
        vis = re.sub(r"<!--.*?-->", "", re.sub(r"<(script|style)\b.*?</\1>", "", html, flags=re.S | re.I), flags=re.S)
        if N.EMOJI.search(re.sub(r"<[^>]+>", "", vis)):
            errs.append(f"規範：{rel} 畫面有 emoji")
        if re.search(r'href="tel:00', html):
            errs.append(f"規範：{rel} 電話連結開頭是 00（會撥成國際電話）")
        if re.search(r"var\(--[\w-]+\)\+\d", html):
            errs.append(f"規範：{rel} CSS calc 的 + 沒有空白（整條失效）")
        if rel.startswith("blog/articles/") and "<!-- bq:layout v1 -->" not in html:
            errs.append(f"規範：{rel} 不是統一文章版型（跑 scripts/article_layout.py）")
        if rel.startswith("blog/articles/"):
            arts = [json.loads(x) for x in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
            a = next((x for x in arts if isinstance(x, dict) and x.get("@type") in ("Article", "BlogPosting")), None)
            miss = [k for k in ("headline", "description", "inLanguage", "publisher", "image", "datePublished", "dateModified", "mainEntityOfPage") if not a or k not in a]
            if miss:
                errs.append(f"規範：{rel} Article 缺 {','.join(miss)}")
            if len(N.visible_faq(html)) >= 2 and not any(isinstance(x, dict) and x.get("@type") == "FAQPage" for x in arts):
                errs.append(f"規範：{rel} 畫面有常見問題但沒有 FAQPage")
            links = article_links(rel, html)
            if len(links) < MIN_BODY_LINKS:
                errs.append(f"規範：{rel} 本文站內連結只有 {len(links)} 個不同頁（至少 {MIN_BODY_LINKS}）")
            errs += [f"規範：{rel} {w}" for w in mini_problems(rel, html)]
            if N.UPDATED_MARK not in html:
                errs.append(f"規範：{rel} 畫面沒有「最後更新」")
            if N.DISCLAIMER_START not in html:
                errs.append(f"規範：{rel} 沒有免責聲明")
            if N.TEMPLATE_DESC.search(head):
                errs.append(f"規範：{rel} 描述還是樣板句")
            # 2026-12-21 起的新文章：結構規範（舊文逐步補，不擋）
            pub = (a or {}).get("datePublished", "")[:10]
            if pub >= "2026-12-21":
                txt = re.sub(r"<[^>]+>", "", vis)
                for need in ("重點摘要", "適合閱讀對象", "常見錯誤", "參考資料"):
                    if need not in txt:
                        errs.append(f"規範：{rel} 新文章缺「{need}」")
                if re.search(r"實務案例|實戰案例", txt) and "假設" not in txt:
                    errs.append(f"規範：{rel} 新文章有案例但沒標「情境示意（假設）」")
            # 2026-12-22 深度版（範本：PassBiz 學習中心）：標了 bq:depth v2 的文章要達到這些
            if DEPTH_MARK in html:
                for why in depth_problems(html):
                    errs.append(f"規範：{rel} 深度版{why}")
            # 2026-12-22 核心更新期：不准只改日期／年份（Google 評估指南列為低品質）
            why = fake_refresh(root, rel, html)
            if why:
                errs.append(f"規範：{rel} {why}")

    # 6. _redirects
    rd = root / "_redirects"
    if not rd.exists():
        errs.append("_redirects 不存在")
    else:
        rules = [l.split() for l in rd.read_text(encoding="utf-8").splitlines() if l.strip() and not l.startswith("#")]
        srcs = Counter(r[0] for r in rules)
        for s, n in srcs.items():
            if n > 1:
                errs.append(f"_redirects：{s} 重複 {n} 次")
        dyn = [r for r in rules if "*" in r[0] or ":" in r[0]]
        if len(rules) - len(dyn) > MAX_STATIC or len(dyn) > MAX_DYNAMIC:
            errs.append(f"_redirects：超過上限（靜態 {len(rules) - len(dyn)}／動態 {len(dyn)}）")
        static_src = {r[0] for r in rules if r not in dyn}
        for r in rules:
            if len(r) != 3 or r[2] != "301":
                errs.append(f"_redirects：格式錯 {' '.join(r)}")
                continue
            dst = r[1].split("#")[0]
            if dst in static_src:
                errs.append(f"_redirects：轉址鏈 {r[0]} → {dst} → …")
            t = B.path_to_rel(dst, res.files)
            if t is None or t in moved:
                errs.append(f"_redirects：{r[0]} 的目的地 {r[1]} 不是可收錄頁")
        for src in B.INTERNAL_PATHS:
            if src not in {r[0] for r in rules}:
                errs.append(f"_redirects：內部檔 {src} 沒擋")
        zh = [r[0] for r in rules if re.search(r"[^\x00-\x7f]", r[0])]
        enc_srcs = {r[0] for r in rules}
        for src in zh:
            if B.quote(src, safe=B.URL_SAFE) not in enc_srcs:
                errs.append(f"_redirects：中文來源 {src} 沒有編碼版")
        for rel in moved:
            if "/" + rel not in static_src:
                errs.append(f"_redirects：轉址頁 {rel} 沒有 301")
    return errs


# ───────────────────────── 陽性對照 ─────────────────────────

def _sabotage(name, fn):
    return name, fn


def self_test(root: Path) -> bool:
    art = sorted(p for p in B.html_files(root) if p.startswith("blog/articles/auto-")
                 and 'http-equiv="refresh"' not in (root / p).read_text(encoding="utf-8"))  # 轉址頁不能當樣本
    some = art[-1] if art else "blog/articles/co-ownership-gift-guide.html"

    def sm_comment(r):
        p = r / "sitemap.xml"
        p.write_text(p.read_text(encoding="utf-8").replace("<urlset", "<!-- 內部 -->\n<urlset"), encoding="utf-8")

    def sm_html(r):
        p = r / "sitemap.xml"
        s = p.read_text(encoding="utf-8")
        p.write_text(s.replace(B.SITE + B.clean_url(some) + "<", B.SITE + B.clean_url(some) + ".html<"), encoding="utf-8")

    def html_link(r):
        p = r / "index.html"
        p.write_text(p.read_text(encoding="utf-8").replace("</body>", f'<a href="/{some}">x</a></body>'), encoding="utf-8")

    def no_related(r):
        for rel in B.html_files(r):
            p = r / rel
            s = p.read_text(encoding="utf-8")
            # 拿掉所有連到樣本頁的連結（只留文字）：清單卡片之外，正文段落裡的連結也算互連
            u = re.escape(B.clean_url(some))
            s2 = re.sub(r'<li[^>]*><a href="' + u + r'"[^>]*>.*?</a></li>', "", s)
            s2 = re.sub(r'<a href="(?:https://bqfox\.com)?' + u + r'(?:\.html)?(?:#[^"]*)?"[^>]*>(.*?)</a>', r"\1", s2, flags=re.S)
            if s2 != s:
                p.write_text(s2, encoding="utf-8")

    def no_ga(r):
        p = r / some
        s = p.read_text(encoding="utf-8")
        p.write_text(re.sub(r"<!-- bq:ga4 -->.*?<!-- /bq:ga4 -->", "", s, flags=re.S), encoding="utf-8")

    def no_crumb(r):
        p = r / some
        p.write_text(p.read_text(encoding="utf-8").replace("BreadcrumbList", "Thing"), encoding="utf-8")

    def crumb_no_item(r):
        p = r / some
        p.write_text(re.sub(r'("position":\s*2,\s*"name":\s*"[^"]*"),\s*"item":\s*"[^"]*"', r"\1", p.read_text(encoding="utf-8"), count=1), encoding="utf-8")

    def chain(r):
        p = r / "_redirects"
        p.write_text(p.read_text(encoding="utf-8") + "/zz-old /pages/road-land.html 301\n", encoding="utf-8")

    def bad_canonical(r):
        p = r / "pages/road-land.html"
        p.write_text(p.read_text(encoding="utf-8").replace(
            'canonical" href="https://www.bqfox.com/pages/road-land"',
            'canonical" href="https://www.bqfox.com/pages/road-land.html"'), encoding="utf-8")

    def no_internal(r):
        p = r / "_redirects"
        p.write_text(p.read_text(encoding="utf-8").replace("/data/* / 301\n", ""), encoding="utf-8")

    def no_encoded(r):
        p = r / "_redirects"
        lines = p.read_text(encoding="utf-8").splitlines(keepends=True)
        p.write_text("".join(l for l in lines if not l.startswith("/%E4%B8%89%E4%B8%83%E4%BA%94%E7%A7%9F%E7%B4%84%E8%A7%A3%E7%B4%84 ")), encoding="utf-8")

    def md_bold(r):
        p = r / some
        p.write_text(p.read_text(encoding="utf-8").replace("</body>", "<p>**測試粗體**</p></body>"), encoding="utf-8")

    def edit(r, old, new):
        p = r / some
        p.write_text(p.read_text(encoding="utf-8").replace(old, new, 1), encoding="utf-8")

    def bad_title(r):
        p = r / some
        p.write_text(re.sub(r"<title>(.*?)｜寶璣建設</title>", r"<title>\1 | 寶璣建設 土地法律知識專欄</title>", p.read_text(encoding="utf-8"), count=1), encoding="utf-8")

    def svg_og(r):
        p = r / some
        p.write_text(re.sub(r'(<meta property="og:image" content="[^"]+)\.png"', r'\1.svg"', p.read_text(encoding="utf-8"), count=1), encoding="utf-8")

    def no_faq_ld(r):
        p = r / some
        html = p.read_text(encoding="utf-8")
        html = re.sub(r'<script type="application/ld\+json">[^<]*"FAQPage".*?</script>', "", html, flags=re.S)
        html = html.replace("</article>", "<h2>常見問題 FAQ</h2><h3>測試一？</h3><p>答案一。</p><h3>測試二？</h3><p>答案二。</p></article>", 1)
        p.write_text(html, encoding="utf-8")

    dirty = set(subprocess.run(["git", "diff", "--name-only", "HEAD"], cwd=B.ROOT, capture_output=True,
                               text=True).stdout.split())
    clean = [a for a in art if a not in dirty] or art  # 剛改寫未提交的頁跟 HEAD 差很多，不能當「只改日期」樣本

    plain = [a for a in art if DEPTH_MARK not in (root / a).read_text(encoding="utf-8")]  # 已是深度版的頁加標記不會變不達標

    def shallow_depth(r):
        if plain:  # 一般頁冒充深度版
            p = r / plain[-1]
            p.write_text(p.read_text(encoding="utf-8").replace("<!-- bq:layout v1 -->", "<!-- bq:layout v1 -->" + DEPTH_MARK, 1), encoding="utf-8")
        else:  # 全站都是深度版（2026-12-23 起）：拿掉一篇的法規提醒區塊
            p = r / art[-1]
            p.write_text(p.read_text(encoding="utf-8").replace('class="bq-law"', 'class="bq-lawx"'), encoding="utf-8")

    def fake_date(r):
        p = r / clean[0]
        h = p.read_text(encoding="utf-8")
        h = re.sub(r'("dateModified"\s*:\s*")[\d-]{10}', r"\g<1>2099-01-01", h, count=1)
        p.write_text(h, encoding="utf-8")

    def few_links(r):  # 本文連結只留 4 個
        p = r / some
        h = p.read_text(encoding="utf-8")
        a = h.find('<article class="art-body">'); b = h.find("</article>", a)
        keep = [0]

        def one(m):
            keep[0] += 1
            return m.group(0) if keep[0] <= 4 else m.group(1)
        p.write_text(h[:a] + re.sub(r'<a\b[^>]*href="/[^"]*"[^>]*>(.*?)</a>', one, M.strip(h[a:b]), flags=re.S) + h[b:], encoding="utf-8")

    withmini = next(a for a in art if M.START in (root / a).read_text(encoding="utf-8"))

    def no_mini(r):
        p = r / withmini
        p.write_text(M.strip(p.read_text(encoding="utf-8")), encoding="utf-8")

    def twice_mini(r):
        p = r / withmini
        p.write_text(M.BLOCK.sub(lambda m: m.group(0) * 2, p.read_text(encoding="utf-8")), encoding="utf-8")

    def no_disclaimer(r):
        p = r / some
        p.write_text(re.sub(re.escape(N.DISCLAIMER_START) + r".*?" + re.escape(N.DISCLAIMER_END), "", p.read_text(encoding="utf-8"), flags=re.S), encoding="utf-8")

    cases = [
        ("標題格式", bad_title, "標題不是"),
        ("og:image 用 SVG", svg_og, "og:image 不存在或不是 PNG"),
        ("畫面 emoji", lambda r: edit(r, "</h1>", "</h1><p>" + chr(0x1F4AC) + " 測試</p>"), "畫面有 emoji"),
        ("舊文章版型", lambda r: edit(r, "<!-- bq:layout v1 -->", ""), "不是統一文章版型"),
        ("calc 沒空白", lambda r: edit(r, "</head>", "<style>.x{top:calc(var(--nav-h)+4rem)}</style></head>"), "CSS calc"),
        ("FAQ 沒有 FAQPage", no_faq_ld, "沒有 FAQPage"),
        ("本文連結不足 5 則", few_links, "本文站內連結只有"),
        ("拿掉內文計算機", no_mini, "本文沒有計算機"),
        ("計算機重複", twice_mini, "計算機重複"),
        ("拿掉免責聲明", no_disclaimer, "沒有免責聲明"),
        ("電話多一個 0", lambda r: edit(r, "</h1>", '</h1><a href="tel:00222746789">電話</a>'), "電話連結開頭是 00"),
        ("深度版不達標", shallow_depth, "深度版"),
        ("只改更新日期", fake_date, "不准只改日期"),
        ("外露 ** 粗體", md_bold, "Markdown："),
        ("內部檔沒擋", no_internal, "內部檔"),
        ("中文來源缺編碼版", no_encoded, "沒有編碼版"),
        ("sitemap 註解", sm_comment, "sitemap：含註解"),
        ("sitemap .html", sm_html, "帶 .html"),
        ("站內 .html 連結", html_link, "會被轉址"),
        ("拿掉延伸閱讀連結", no_related, "互連："),
        ("拿掉麵包屑", no_crumb, "沒有麵包屑"),
        ("麵包屑中間層缺 item", crumb_no_item, "麵包屑中間層缺 item"),
        ("拿掉 GA4", no_ga, "GA4："),
        ("轉址鏈", chain, "轉址鏈"),
        ("canonical 帶 .html", bad_canonical, "canonical："),
    ]
    ok = True
    with tempfile.TemporaryDirectory() as td:
        for name, fn, needle in cases:
            tmp = Path(td) / "c"
            if tmp.exists():
                shutil.rmtree(tmp)
            shutil.copytree(root, tmp, ignore=shutil.ignore_patterns(".git", "node_modules"))
            fn(tmp)
            hits = [e for e in check(tmp) if needle in e]
            print(f"  陽性對照 {'✓' if hits else '✗'} {name}")
            ok &= bool(hits)
    return ok


def main() -> int:
    root = B.ROOT
    print("陽性對照（故意弄壞，確認抓得到）：")
    if not self_test(root):
        print("✗ 有陽性對照沒抓到：檢查本身壞了，以下結果不可信")
        return 2
    if "--self-test" in sys.argv:
        return 0
    errs = check(root)
    files = B.html_files(root)
    live, moved = B.classify(root, files)
    print(f"母體：HTML {len(files)}（可收錄 {len(live)}、轉址頁 {len(moved)}）")
    if len(live) < 200:
        print("✗ 可收錄頁少於 200：母體不對，拒絕出報告")
        return 2
    for e in errs[:80]:
        print("  ✗", e)
    if len(errs) > 80:
        print(f"  …另 {len(errs) - 80} 項")
    print("全部通過" if not errs else f"違反 {len(errs)} 項")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
