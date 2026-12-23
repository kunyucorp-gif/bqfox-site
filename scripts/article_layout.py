#!/usr/bin/env python3
"""文章統一版型：把四種舊版型（A／B 白底、自動文章、持分雜誌風）的內文抽出來，
放進同一個外框（深色金字頁首＋米白閱讀區），樣式在 /assets/article.css。

- 已轉過的頁面有 LAYOUT_MARK，重跑不會再轉（冪等）。
- 自動寫稿 generate_article.py 產生頁面後也呼叫 relayout()，新文章自動是同一版型。
- 用法：python3 scripts/article_layout.py [--check] [檔案…]（不給檔案＝全部 blog/articles）
"""
from __future__ import annotations

import html as H
import re
import sys
from pathlib import Path

LAYOUT_MARK = "<!-- bq:layout v1 -->"

NAV = """<nav class="nav" id="nav" role="navigation" aria-label="主要導覽">
  <a href="/" class="nav-logo" aria-label="寶璣建設有限公司 首頁">
    <div class="nav-logo-mark" aria-hidden="true" style="width:36px;height:36px;background:none;padding:0">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 244" width="36" height="36"><circle cx="122" cy="122" r="122" fill="#8a6e24"/><circle cx="122" cy="122" r="118" fill="#b8923a"/><circle cx="122" cy="122" r="114" fill="#c9a040"/><circle cx="122" cy="122" r="110" fill="#d4aa52"/><circle cx="122" cy="122" r="104" fill="#1a1410"/><rect x="96" y="86" width="52" height="82" fill="#b8923a"/><rect x="104" y="74" width="36" height="14" fill="#b8923a"/><rect x="112" y="62" width="20" height="14" fill="#b8923a"/><polygon points="122,46 118,62 126,62" fill="#d4aa52"/><circle cx="122" cy="46" r="3.5" fill="#d4aa52"/><rect x="102" y="94" width="9" height="8" fill="#1a1410"/><rect x="116" y="94" width="9" height="8" fill="#1a1410"/><rect x="130" y="94" width="9" height="8" fill="#1a1410"/><rect x="102" y="107" width="9" height="8" fill="#1a1410"/><rect x="116" y="107" width="9" height="8" fill="#1a1410"/><rect x="130" y="107" width="9" height="8" fill="#1a1410"/><rect x="82" y="168" width="80" height="6" fill="#b8923a"/></svg>
    </div>
    <div class="nav-logo-text"><strong>寶璣建設有限公司</strong></div>
  </a>
  <ul class="nav-menu" role="list">
    <li class="nav-item"><a href="/#bqv4-services" class="nav-link">營業項目</a></li>
    <li class="nav-item"><a href="/blog/" class="nav-link active">知識專欄</a></li>
    <li class="nav-item"><a href="/news/" class="nav-link">最新消息</a></li>
    <li class="nav-item"><a href="/#bqv4-contact" class="nav-link">聯絡我們</a></li>
  </ul>
  <div class="nav-actions">
    <a href="tel:0222746789" class="nav-tel">02-2274-6789</a>
    <a href="https://lin.ee/wedzic3" target="_blank" rel="noopener" class="nav-line-btn">LINE</a>
  </div>
  <button class="hamburger" id="hbtn" aria-label="開啟選單"><span></span><span></span><span></span></button>
</nav>"""

SERVICES = [
    ("/pages/road-land", "道路用地買賣"),
    ("/pages/co-ownership", "持分土地買賣"),
    ("/pages/floor-area-ratio", "容積移轉代辦"),
    ("/pages/tenancy-375", "三七五租約解約"),
    ("/pages/ancestral-land", "祭祀公業"),
    ("/pages/joint-ownership", "公同共有處理"),
    ("/pages/cross-strait-inheritance", "兩岸三地繼承"),
    ("/pages/rezoning-land", "重劃地買賣"),
]

MOB_MENU = """<div class="mob-menu" id="mobMenu" role="dialog" aria-label="選單">
  <button class="mob-close" id="mobClose" aria-label="關閉選單">×</button>
  <a href="/">首頁</a>
""" + "".join(f'  <a href="{u}" class="sub">{t}</a>\n' for u, t in SERVICES) + """  <a href="/blog/">知識專欄</a>
  <a href="/news/">最新消息</a>
  <a href="/#bqv4-contact">聯絡我們</a>
  <a href="tel:0222746789">來電 02-2274-6789</a>
  <a href="https://lin.ee/wedzic3" rel="noopener">LINE 諮詢</a>
</div>"""

MBAR = '<div class="bq-mbar"><a href="tel:0222746789">來電諮詢</a><a href="https://lin.ee/wedzic3" class="line" rel="noopener">LINE 詢問</a></div>'

SIDEBAR = """<aside class="art-sidebar" aria-label="諮詢與服務">
    <div class="bs-cta">
      <h4>免費土地諮詢</h4>
      <p>初次諮詢免費，律師與地政士全程陪同。</p>
      <a href="/#bqv4-contact">傳送諮詢訊息</a>
      <a href="tel:0222746789" class="outline">02-2274-6789</a>
    </div>
    <div class="sidebar-card">
      <h4>服務項目</h4>
      <ul>""" + "".join(f'<li><a href="{u}">{t}</a></li>' for u, t in SERVICES) + """</ul>
    </div>
  </aside>"""

FOOTER = """<footer class="bq-foot" role="contentinfo">
  <div class="bq-foot-wrap">
    <div>
      <h4>寶璣建設有限公司</h4>
      <p>專辦道路用地、持分土地、容積移轉、三七五租約、祭祀公業、兩岸繼承等特殊土地業務</p>
      <p>新北市板橋區南雅南路二段 144 巷 73 號<br>周一至周五 08:00–17:00<br>統一編號：94157953</p>
    </div>
    <div>
      <h4>服務項目</h4>
      """ + "\n      ".join(f'<a href="{u}">{t}</a>' for u, t in SERVICES[:6]) + """
    </div>
    <div>
      <h4>聯絡我們</h4>
      <a href="tel:0222746789">02-2274-6789</a>
      <a href="https://lin.ee/wedzic3" rel="noopener">LINE 諮詢</a>
      <a href="/blog/">知識專欄</a>
      <a href="/">回首頁</a>
    </div>
  </div>
  <div class="bq-foot-bottom">© 2026 寶璣建設有限公司 保留所有權利　・　<a href="/privacy/">隱私權政策</a></div>
</footer>
<script src="/assets/main.js"></script>"""


# ── 小工具 ──────────────────────────────────────────────
def element(s: str, start: int, tag: str) -> tuple[int, int, int]:
    """s[start] 是 <tag 的開頭；回傳 (開標籤結尾, 閉標籤開頭, 閉標籤結尾)，會算巢狀。"""
    open_end = s.index(">", start) + 1
    pat = re.compile(rf"<(/?){tag}\b[^>]*>", re.I)
    depth = 1
    for m in pat.finditer(s, open_end):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return open_end, m.start(), m.end()
    raise ValueError(f"<{tag}> 沒有對應的結尾")


def find_el(s: str, regex: str, tag: str, start: int = 0):
    m = re.compile(regex, re.S).search(s, start)
    if not m:
        return None
    a, b, c = element(s, m.start(), tag)
    return m.start(), a, b, c  # 開始, 內容開始, 內容結束, 元素結束


def remove_el(s: str, regex: str, tag: str) -> str:
    while True:
        r = find_el(s, regex, tag)
        if not r:
            return s
        s = s[: r[0]] + s[r[3]:]


def text(s: str) -> str:
    return H.unescape(re.sub(r"<[^>]+>", "", s)).strip()


def family(s: str) -> str:
    if LAYOUT_MARK in s:
        return "DONE"
    if 'class="art-header' in s and "art-title" in s:
        return "E"
    if 'class="art-hero"' in s:
        return "AUTO"
    if '<header class="site-header">' in s and "<article>" in s:
        return "A"
    return "?"


# ── 抽內容 ──────────────────────────────────────────────
def extract(s: str) -> dict:
    fam = family(s)
    d = {"fam": fam, "cat": "", "updated": "", "read": ""}
    m = re.search(r'class="bq-updated"[^>]*>[^<]*?(\d{4}-\d{2}-\d{2})', s)
    d["updated"] = m.group(1) if m else ""

    if fam == "A":
        r = find_el(s, r"<article>", "article")
        body = s[r[1]: r[2]]
        meta = find_el(body, r'<div class="article-meta">', "div")
        if meta:
            spans = [text(x) for x in re.findall(r"<span(?: class=\"(?!dot)[^\"]*\")?>(.*?)</span>", body[meta[0]: meta[3]])]
            spans = [x for x in spans if x and x != "●"]
            d["cat"] = spans[0] if spans else ""
            d["read"] = next((x for x in spans if "分鐘" in x), "")
            body = body[: meta[0]] + body[meta[3]:]
        h1 = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.S)
        d["h1"] = h1.group(1).strip()
        body = body[: h1.start()] + body[h1.end():]
        body = re.sub(r'<p[^>]*>\s*<span class="bq-updated"[^>]*>[^<]*</span>\s*</p>', "", body, count=1)
        # B 型：頁尾之後的交叉連結區，搬進內文末
        net = find_el(s, r'<section class="bq-article-network"', "section")
        if net:
            body += "\n" + s[net[0]: net[3]]
    elif fam == "AUTO":
        h1 = re.search(r"<h1[^>]*>(.*?)</h1>", s, re.S)
        d["h1"] = h1.group(1).strip()
        m = re.search(r'<span class="art-cat-badge">(.*?)</span>', s)
        d["cat"] = text(m.group(1)) if m else ""
        r = find_el(s, r'<article class="art-body"', "article")
        body = s[r[1]: r[2]]
        tail_end = s.find('<aside class="art-sidebar"', r[3])
        tail = s[r[3]: tail_end]
        tail = tail[: tail.rfind("</div>")] if "</div>" in tail else tail
        d["tail"] = tail.strip()
    elif fam == "E":
        h1 = re.search(r'<h1 class="art-title"[^>]*>(.*?)</h1>', s, re.S)
        d["h1"] = re.sub(r"\s*<br\s*/?>\s*", "", h1.group(1)).strip()
        meta = re.search(r'<div class="art-meta">(.*?)</div>', s, re.S)
        if meta:
            spans = [text(x) for x in re.findall(r"<span(?: class=\"(?!dot|bq-updated)[^\"]*\")?>(.*?)</span>", meta.group(1))]
            spans = [x for x in spans if x and x not in "·●" and not x.startswith("最後更新")]
            d["cat"] = spans[0] if spans else ""
            rm = re.search(r"約?\s*(\d+)\s*分鐘", meta.group(1))
            d["read"] = f"{rm.group(1)} 分鐘閱讀" if rm else ""
        sub = re.search(r'<p class="art-subtitle">(.*?)</p>', s, re.S)
        r = find_el(s, r'<div class="art-body', "div")
        body = s[r[1]: r[2]]
        if sub:
            body = f'<p class="art-intro">{sub.group(1).strip()}</p>\n' + body
        cta = find_el(s, r'<section class="art-cta">', "section")
        if cta:
            inner = s[cta[1]: cta[2]]
            w = find_el(inner, r'<div class="ed-wrap-narrow">', "div")
            if w:
                inner = inner[w[1]: w[2]]
            body += f'\n<section class="art-cta">{inner}</section>'
    else:
        raise ValueError(f"不認得的版型：{fam}")

    body = re.sub(r"<style\b.*?</style>", "", body, flags=re.S)
    body = re.sub(r"<script\b(?![^>]*ld\+json).*?</script>", "", body, flags=re.S)
    body = re.sub(r'\s(?:id)=""', "", body)
    d["body"] = body.strip()
    d["h1"] = re.sub(r"\s+", " ", d["h1"])
    return d


def clean_head(s: str) -> str:
    head = s[: s.index("</head>")]
    head = re.sub(r"<style\b.*?</style>\s*", "", head, flags=re.S)
    head = re.sub(r'<link[^>]+rel="stylesheet"[^>]*href="(?!https?:)[^"]*"[^>]*>\s*', "", head)
    head = re.sub(r"<script\b(?![^>]*ld\+json)(?![^>]*googletagmanager)(?![^>]*gtag)[^>]*>\s*</script>\s*", "", head)
    head = head.rstrip() + '\n<link rel="stylesheet" href="/assets/style.css">\n<link rel="stylesheet" href="/assets/article.css">\n'
    return head + "</head>"


def read_minutes(body: str) -> str:
    n = len(re.sub(r"\s", "", text(body)))
    return f"{max(3, round(n / 500))} 分鐘閱讀"


def render(s: str) -> str:
    d = extract(s)
    head = clean_head(s)
    body_open = re.search(r"<body[^>]*>", s).group(0)
    body_open = re.sub(r'\sclass="[^"]*"', "", body_open)
    cat = re.sub(r"[\U0001F000-\U0001FFFF\u2600-\u27BF\uFE0F\u200D]\s*", "", d["cat"]).strip()
    cat = cat.replace("持份", "持分")
    cat = H.escape(cat) if cat else "土地知識"
    read = d["read"] or read_minutes(d["body"])
    read = re.sub(r"^約\s*", "", read)
    upd = f'<span class="bq-updated">最後更新 {d["updated"]}</span>' if d["updated"] else ""
    tail = d.get("tail", "")
    return f"""{head}
{body_open}
{LAYOUT_MARK}
{NAV}
{MOB_MENU}
<header class="art-hero">
  <div class="wrap">
    <nav class="art-crumb" aria-label="麵包屑"><a href="/">首頁</a><span>›</span><a href="/blog/">知識專欄</a><span>›</span>{cat}</nav>
    <div class="art-meta"><span>寶璣建設編輯部</span>{upd}<span>{read}</span><span class="art-cat-badge">{cat}</span></div>
    <h1>{d["h1"]}</h1>
  </div>
</header>
<main class="art-layout" id="main">
  <div class="art-main">
    <article class="art-body">
{d["body"]}
    </article>
{tail}
  </div>
  {SIDEBAR}
</main>
<!-- bq:disclaimer start -->
<!-- bq:disclaimer end -->
<!-- bq:related start -->
<!-- bq:related end -->
{FOOTER}
{MBAR}
</body>
</html>
"""


def relayout(s: str) -> str:
    return s if LAYOUT_MARK in s else render(s)


def keep_blocks(old: str, new: str) -> str:
    """把舊頁的免責聲明與延伸閱讀區塊原樣帶過來（建置時會再更新）。"""
    for a, b in (("<!-- bq:disclaimer start -->", "<!-- bq:disclaimer end -->"), ("<!-- bq:related start -->", "<!-- bq:related end -->")):
        m = re.search(re.escape(a) + r".*?" + re.escape(b), old, re.S)
        if m:
            new = re.sub(re.escape(a) + r".*?" + re.escape(b), lambda _: m.group(0), new, count=1, flags=re.S)
    return new


def main(argv: list[str]) -> int:
    check = "--check" in argv
    files = [Path(a) for a in argv if not a.startswith("--")] or sorted(Path("blog/articles").glob("*.html"))
    done = changed = skipped = 0
    for f in files:
        s = f.read_text(encoding="utf-8")
        if 'http-equiv="refresh"' in s[:3000] or "<article" not in s and "art-hero" not in s:
            skipped += 1
            continue
        fam = family(s)
        if fam == "DONE":
            done += 1
            continue
        if fam == "?":
            print("不認得版型：", f)
            skipped += 1
            continue
        new = keep_blocks(s, render(s))
        changed += 1
        if not check:
            f.write_text(new, encoding="utf-8")
    print(f"版型：轉換 {changed}，已是新版 {done}，略過 {skipped}" + ("（--check，未寫入）" if check else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
