#!/usr/bin/env python3
"""
寶璣建設 頁面 SEO／GEO 正規化（2026-12-20，參考 PassBiz 首頁與學習中心文章的寫法）

seo_build.py 每次執行都會對「可收錄的頁面」呼叫 normalize()；結果冪等（跑兩次不再變）。
只做「不改內容意思」的機械修正，規則見 docs/文章規範.md 第二節：

  1. 標題一律「主標題｜寶璣建設」；og:title、twitter:title 與 <title> 相同
  2. 中文之間的半形 , : ; ? ! 改全形（畫面、meta、結構化資料一致）
  3. 畫面上的 emoji 拿掉（★☆ 評分符號保留）
  4. 文章稱呼讀者「你」改「您」（「」引號內的對話不動）
  5. robots 加 max-snippet:-1、max-image-preview:large
  6. og／twitter 整組重寫：url、site_name、locale、type、image（1200×630 PNG）＋寬高＋alt
  7. 自動文章的樣板描述（「…由寶璣建設10年不動產實務專家撰寫…」）改用文章第一段
  8. Article 結構化資料：headline＝H1、description、inLanguage、publisher、image、keywords
  9. 有畫面上的常見問題但沒有 FAQPage 的，依畫面產生（題目與答案逐字相同）
 10. 文章畫面加「最後更新」日期、文末加固定免責聲明
"""
from __future__ import annotations

import html as htmllib
import json
import re

SITE = "https://www.bqfox.com"
BRAND = "寶璣建設"
SEP = "｜"
ORG = {
    "@type": "Organization",
    "@id": SITE + "/#org",
    "name": "寶璣建設有限公司",
    "url": SITE + "/",
    "logo": {"@type": "ImageObject", "url": SITE + "/assets/og/og-home.png", "width": 1200, "height": 630},
}
OG_DEFAULT = "/assets/og/og-blog.png"
OG_HOME = "/assets/og/og-home.png"
CAT_OG = {
    "cat-road-land": "/assets/og/og-road-land.png",
    "cat-co-ownership": "/assets/og/og-co-ownership.png",
    "cat-rezoning-land": "/assets/og/og-rezoning-land.png",
    "cat-ancestral-land": "/assets/og/og-ancestral-land.png",
    "cat-tenancy-375": "/assets/og/og-tenancy-375.png",
    "cat-inheritance": "/assets/og/og-cross-strait-inheritance.png",
    "cat-joint-ownership": "/assets/og/og-joint-ownership.png",
    "cat-floor-area-ratio": "/assets/og/og-floor-area-ratio.png",
}
PAGE_OG = {
    "pages/road-land.html": "/assets/og/og-road-land.png",
    "pages/co-ownership.html": "/assets/og/og-co-ownership.png",
    "pages/rezoning-land.html": "/assets/og/og-rezoning-land.png",
    "pages/ancestral-land.html": "/assets/og/og-ancestral-land.png",
    "pages/tenancy-375.html": "/assets/og/og-tenancy-375.png",
    "pages/cross-strait-inheritance.html": "/assets/og/og-cross-strait-inheritance.png",
    "pages/joint-ownership.html": "/assets/og/og-joint-ownership.png",
    "pages/floor-area-ratio.html": "/assets/og/og-floor-area-ratio.png",
}
ROBOTS = "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"
DISCLAIMER_START = "<!-- bq:disclaimer start -->"
DISCLAIMER_END = "<!-- bq:disclaimer end -->"
DISCLAIMER = (
    DISCLAIMER_START
    + '\n<aside class="bq-disclaimer" style="max-width:760px;margin:2.5rem auto 1rem;padding:1rem 1.2rem;'
    'border-top:1px solid rgba(184,146,58,.35);font-size:.8rem;line-height:1.9;color:#8a8178">'
    "<strong>免責聲明</strong>：本文依官方法規與實務經驗整理，屬一般性說明，不構成法律、稅務或地政意見。"
    "法規、稅率與行政程序可能修正，實際適用請以主管機關公告與個案情況為準，或洽詢律師、地政士、會計師。</aside>\n"
    + DISCLAIMER_END
)
UPDATED_MARK = 'class="bq-updated"'
TEMPLATE_DESC = re.compile(r"由寶璣建設\s*10\s*年不動產實務專家撰寫")

CJK = r"㐀-鿿豈-﫿"
EMOJI = re.compile(r"[\U0001F300-\U0001FAFF☀-☄☇-➿⭐⭕⌚-⏿]️?\s?")
SCRIPT_STYLE = re.compile(r"(<script\b.*?</script>|<style\b.*?</style>|<!--.*?-->)", re.S | re.I)


# ───────────────────────── 文字 ─────────────────────────

def fullwidth(text: str) -> str:
    """中文之間的半形標點改全形（數字、英文、網址不動）"""
    text = re.sub(rf"(?<=[{CJK}」）])\s?,\s?(?=[{CJK}「（])", "，", text)
    text = re.sub(rf"(?<=[{CJK}」）])\s?;\s?(?=[{CJK}「（])", "；", text)
    text = re.sub(rf"(?<=[{CJK}」）])\s?:\s?(?=[{CJK}「（]|\s*$)", "：", text)
    text = re.sub(rf"(?<=[{CJK}」）])\?(?![A-Za-z0-9_/=&])", "？", text)
    text = re.sub(rf"(?<=[{CJK}」）])!(?![A-Za-z0-9_/=&-])", "！", text)
    return text


def you_to_nin(text: str) -> str:
    """稱呼讀者「你」→「您」；「」內的對話不動"""
    parts = re.split(r"(「[^「」]*」)", text)
    out = []
    for p in parts:
        if p.startswith("「"):
            out.append(p)
        else:
            out.append(re.sub(r"(?<!迷)你(?!們好)", "您", p).replace("您們", "各位"))
    return "".join(out)


def map_text_nodes(html: str, fn) -> str:
    """只改畫面文字（標籤外、script/style/註解外）"""
    out = []
    for seg in SCRIPT_STYLE.split(html):
        if SCRIPT_STYLE.fullmatch(seg or ""):
            out.append(seg)
            continue
        out.append(re.sub(r"(?<=>)([^<]+)(?=<)|^([^<]+)(?=<)",
                          lambda m: fn(m.group(0)), seg))
    return "".join(out)


def attr_escape(s: str) -> str:
    return htmllib.escape(s, quote=True)


def plain(s: str) -> str:
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", htmllib.unescape(s)).strip()


# ───────────────────────── 讀取 ─────────────────────────

def get_meta(html: str, key: str, attr: str = "name") -> str | None:
    m = re.search(rf'<meta\s+{attr}="{re.escape(key)}"\s+content="([^"]*)"\s*/?>', html)
    if not m:
        m = re.search(rf'<meta\s+content="([^"]*)"\s+{attr}="{re.escape(key)}"\s*/?>', html)
    return htmllib.unescape(m.group(1)) if m else None


def h1_text(html: str) -> str:
    m = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S | re.I)
    return plain(re.sub(r"<br\s*/?>", "", m.group(1))) if m else ""


def title_main(title: str) -> str:
    segs = [s.strip() for s in re.split(r"\s*[|｜]\s*", title) if s.strip()]
    keep = [s for s in segs if BRAND not in s]
    return SEP.join(keep) if keep else (segs[0] if segs else "")


def first_paragraph(html: str) -> str:
    for pat in (r'<p class="lede">(.*?)</p>', r'<article[^>]*>.*?<p[^>]*>(.*?)</p>', r"<main[^>]*>.*?<p[^>]*>(.*?)</p>"):
        m = re.search(pat, html, re.S)
        if m and len(plain(m.group(1))) >= 30:
            return plain(m.group(1))
    return ""


def make_description(text: str, limit: int = 110) -> str:
    text = re.sub(r"^[「『].*?[」』][、，,]?", "", text).strip() or text
    if len(text) <= limit:
        return text
    cut = text[:limit]
    i = max(cut.rfind("。"), cut.rfind("？"), cut.rfind("！"))
    return cut[: i + 1] if i >= 50 else cut.rstrip("，、；：") + "…"


# ───────────────────────── 主程式 ─────────────────────────

# 英文公司名：寶璣 12/21 決定拿掉（畫面上沒有意義）；結構化資料的 alternateName 保留
ENGLISH_NAME = [
    (re.compile(r"\s*<small>BAU QI CONSTRUCTION CO, LTD</small>"), ""),
    (re.compile(r"BAU QI CONSTRUCTION · EST\. 2012"), "新北板橋 · EST. 2012"),
    (re.compile(r'\s*<div class="mono">BAU QI CONSTRUCTION CO, LTD\.</div>'), ""),
    (re.compile(r"© 2012–2026 BAU QI CONSTRUCTION CO, LTD\. All rights reserved\."), "© 2026 寶璣建設有限公司 保留所有權利"),
    (re.compile(r"BAU QI CONSTRUCTION · 寶璣建設"), "寶璣建設"),
]


def strip_english_name(html: str) -> str:
    for pat, rep in ENGLISH_NAME:
        html = pat.sub(rep, html)
    return html


def add_mobile_nav(html: str) -> str:
    """選單鍵要有 #mobMenu 才打得開（服務頁、專欄首頁原本沒有）；手機底部加來電／LINE 固定列。"""
    import article_layout as L
    own = re.search(r"Hamburger (toggle|Fix)|bq-ultimate-hamburger-js", html)  # 頁面自己有選單程式
    if own:
        html = html.replace("\n" + L.MOB_MENU, "")
    elif 'id="hbtn"' in html and 'id="mobMenu"' not in html:
        m = re.search(r'<nav class="nav"[^>]*>.*?</nav>', html, re.S)
        if m:
            html = html[: m.end()] + "\n" + L.MOB_MENU + html[m.end():]
    if 'class="bq-mbar"' not in html and "</body>" in html:
        html = html.replace("</body>", L.MBAR + "\n</body>", 1)
    return html


def add_tools_link(html: str) -> str:
    """選單「知識專欄」後面加「稅費計算機」（桌機選單與手機選單；冪等）。2026-12-22"""
    html = re.sub(r'(<li class="nav-item"><a href="/blog/" class="nav-link(?: active)?">知識專欄</a></li>)(?!\s*<li class="nav-item"><a href="/tools/")',
                  r'\1\n    <li class="nav-item"><a href="/tools/" class="nav-link">稅費計算機</a></li>', html)
    m = re.search(r'<div class="mob-menu" id="mobMenu".*?</div>', html, re.S)
    if m and 'href="/tools/"' not in m.group(0):
        blk = re.sub(r'(<a href="/blog/">知識專欄</a>)', r'\1\n  <a href="/tools/">稅費計算機</a>', m.group(0), count=1)
        html = html[:m.start()] + blk + html[m.end():]
    return html


# ── 全站統一頁首選單、手機選單、頁尾（2026-12-22 寶璣：頁首頁尾優化）──
SERVICES_STD = [  # 2026-12-29：「祭祀公業」改「祭祀公業土地」——選單 300 多頁都用裸詞「祭祀公業」連服務頁，GSC「祭祀公業」主頁與服務頁各排 11.1／11.8 互搶；裸詞讓給 ancestral-land-complete-manual
    ("/pages/road-land", "道路用地買賣"), ("/pages/co-ownership", "持分土地買賣"),
    ("/pages/floor-area-ratio", "容積移轉代辦"), ("/pages/tenancy-375", "三七五租約解約"),
    ("/pages/ancestral-land", "祭祀公業土地"), ("/pages/joint-ownership", "公同共有處理"),
    ("/pages/cross-strait-inheritance", "兩岸三地繼承"), ("/pages/rezoning-land", "重劃地買賣"),
]
GOV_LINKS = [
    ("https://www.land.moi.gov.tw/", "內政部地政司"), ("https://www.judicial.gov.tw/tw/mp-1.html", "司法院"),
    ("https://aomp109.judicial.gov.tw/judbp/wkw/WHD1A02.htm", "法院拍賣查詢"), ("https://www.tfasc.com.tw/Product/BuzRealEstate/", "金服拍賣查詢"),
    ("https://www.laf.org.tw/", "法律扶助基金會"), ("https://www.mac.gov.tw/Default.aspx", "大陸委員會"),
    ("https://www.sef.org.tw/masterpage-1", "海峽交流基金會"), ("https://www.boca.gov.tw/mp-1.html", "外交部領事事務局"),
]
_CHEV = '<svg class="ic-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="10" height="10" style="vertical-align:1px;margin-left:4px;opacity:0.7"><polyline points="3,5 8,11 13,5"/></svg>'
NAV_UL_STD = ('<ul class="nav-menu" role="list">\n'
    '    <li class="nav-item">\n      <a href="/#bqv4-services" class="nav-link">營業項目' + _CHEV + '</a>\n      <div class="nav-dd" role="menu">\n'
    + "".join(f'        <a href="{h}" role="menuitem">{t}</a>\n' for h, t in SERVICES_STD)
    + '      </div>\n    </li>\n'
    '    <li class="nav-item"><a href="/blog/" class="nav-link">知識專欄</a></li>\n'
    '    <li class="nav-item"><a href="/tools/" class="nav-link">稅費計算機</a></li>\n'
    '    <li class="nav-item"><a href="/news/" class="nav-link">最新消息</a></li>\n'
    '    <li class="nav-item"><a href="/#bqv4-contact" class="nav-link">聯絡我們</a></li>\n  </ul>')
MOB_STD = ('<div class="mob-menu" id="mobMenu" role="dialog" aria-label="選單">\n'
    '  <button class="mob-close" id="mobClose" aria-label="關閉選單">×</button>\n'
    '  <a href="/">首頁</a>\n  <a href="/blog/">知識專欄</a>\n  <a href="/tools/">稅費計算機</a>\n'
    '  <p class="mob-h">營業項目</p>\n' + "".join(f'  <a href="{h}" class="sub">{t}</a>\n' for h, t in SERVICES_STD)
    + '  <a href="/news/">最新消息</a>\n  <a href="/#bqv4-contact">聯絡我們</a>\n</div>')
FOOT_STD = ('<style id="bq-sitefoot-css">.mob-menu .mob-h{margin:1rem 0 .25rem;font-size:.9rem;color:#c9a24d;letter-spacing:.05em} .bq-sitefoot{background:#0a0a0a;color:#a8a29a;padding:3.5rem 1.5rem 2rem;border-top:1px solid #2a2824;font-size:1rem} .bq-sitefoot-wrap{max-width:1200px;margin:0 auto;display:grid;grid-template-columns:1.2fr 2.8fr;gap:3rem} .bq-sitefoot-name{font-family:\'Noto Serif TC\',serif;color:#c9a24d;font-size:1.2rem;margin:0 0 .75rem} .bq-sitefoot-brand p{line-height:1.9;margin:0 0 .75rem} .bq-sitefoot a{color:#d8d0c2;text-decoration:none} .bq-sitefoot a:hover{color:#c9a24d} .bq-sitefoot-cols{display:grid;grid-template-columns:repeat(3,1fr);gap:2rem} .bq-sitefoot-h{color:#c9a24d;font-weight:600;margin:0 0 .75rem} .bq-sitefoot ul{list-style:none;margin:0;padding:0} .bq-sitefoot li a{display:inline-flex;align-items:center;min-height:44px} .bq-sitefoot-copy{max-width:1200px;margin:2.5rem auto 0;padding-top:1.5rem;border-top:1px solid #2a2824;text-align:center;font-size:.9rem} @media(max-width:900px){.bq-sitefoot-wrap{grid-template-columns:1fr;gap:2rem}} @media(max-width:768px){.bq-sitefoot{padding-bottom:6rem}.bq-sitefoot-cols{grid-template-columns:1fr;gap:1.5rem}.bq-sitefoot ul{display:grid;grid-template-columns:1fr 1fr;column-gap:1rem}}</style>\n<footer class="bq-sitefoot" role="contentinfo">\n  <div class="bq-sitefoot-wrap">\n'
    '    <div class="bq-sitefoot-brand"><p class="bq-sitefoot-name">寶璣建設有限公司</p>'
    '<p>道路用地、持分土地、容積移轉、三七五租約、祭祀公業、公同共有、兩岸繼承等特殊土地買賣與代辦。</p>'
    '<p>新北市板橋區南雅南路二段 144 巷 73 號<br>週一至週五 08:00–17:00<br>'
    '<a href="tel:0222746789">02-2274-6789</a>　<a href="https://lin.ee/wedzic3" rel="noopener">LINE 諮詢</a><br>統一編號 94157953</p></div>\n'
    '    <nav class="bq-sitefoot-cols" aria-label="頁尾連結">\n'
    '      <div><p class="bq-sitefoot-h">營業項目</p><ul>' + "".join(f'<li><a href="{h}">{t}</a></li>' for h, t in SERVICES_STD) + '</ul></div>\n'
    '      <div><p class="bq-sitefoot-h">土地知識</p><ul><li><a href="/blog/">知識專欄</a></li><li><a href="/blog/articles/what-is-road-land-complete">道路用地</a></li><li><a href="/blog/articles/public-facility-reserved-land-guide">公共設施保留地</a></li><li><a href="/tools/">不動產稅費計算機</a></li>'
    '<li><a href="/blog/articles/non-urban-land-use-types-guide">非都市土地 19 種用地</a></li>'
    '<li><a href="/blog/articles/urban-public-facility-land-types">公共設施用地總覽</a></li>'
    '<li><a href="/blog/articles/land-value-tax-2026-complete-guide">土地增值稅</a></li>'
    '<li><a href="/blog/articles/house-land-unified-tax-2026">房地合一稅</a></li></ul></div>\n'
    '      <div><p class="bq-sitefoot-h">相關政府與公益網站</p><ul>' + "".join(f'<li><a href="{h}" target="_blank" rel="noopener">{t}</a></li>' for h, t in GOV_LINKS) + '</ul></div>\n'
    '    </nav>\n  </div>\n  <p class="bq-sitefoot-copy">© 2026 寶璣建設有限公司 保留所有權利　・　<a href="/privacy/">隱私權政策</a></p>\n</footer>')


def unify_chrome(html: str) -> str:
    """頁首選單、手機選單、頁尾全站同一份（冪等）。只動有 nav-menu 的正式頁，不動轉址頁。"""
    if 'http-equiv="refresh"' in html or '<ul class="nav-menu"' not in html:
        return html
    html = re.sub(r'<ul class="nav-menu" role="list">.*?</ul>', lambda m: NAV_UL_STD, html, count=1, flags=re.S)
    if 'id="mobMenu"' in html:
        html = re.sub(r'<div class="mob-menu" id="mobMenu"[^>]*>.*?</div>', lambda m: MOB_STD, html, count=1, flags=re.S)
    html = re.sub(r'<style id="bq-sitefoot-css">.*?</style>\n?', '', html, flags=re.S)
    html = re.sub(r'<footer\b[^>]*>.*?</footer>', lambda m: FOOT_STD, html, count=1, flags=re.S)
    html = re.sub(r'\n?<!-- Mobile floating CTA -->\n<div class="ed-float-cta">.*?</div>\n', '\n', html, count=1, flags=re.S)
    return html


def set_article_count(html: str, n: int) -> str:
    """專欄首頁的文章總數跟著實際可收錄文章數走（原本寫死 143）。"""
    m = re.search(r"<em>(\d+) 篇</em>", html)
    if not m or not n:
        return html
    old = m.group(1)
    return re.sub(rf"(?<![\d.]){old}(?= ?篇|</span>)", str(n), html)


GA_ID = "G-0VLX58FJ18"  # GA4（2026-12-23 寶璣給）
GA_START, GA_END = "<!-- bq:ga4 -->", "<!-- /bq:ga4 -->"
GA_SNIPPET = (GA_START + "\n<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}"
              "gtag('js',new Date());gtag('config','" + GA_ID + "');"
              # 2026-12-23：等頁面載完才下載 GA 程式（約 200KB），不跟頁首大圖搶頻寬；事件先排隊，載入後照樣送出
              "addEventListener('load',function(){var s=document.createElement('script');s.async=1;"
              "s.src='https://www.googletagmanager.com/gtag/js?id=" + GA_ID + "';document.head.appendChild(s);});</script>\n" + GA_END + "\n")


def put_ga(html: str) -> str:
    """每一頁可收錄頁的 <head> 放 GA4 標記（重跑不會重複）。"""
    html = re.sub(re.escape(GA_START) + r".*?" + re.escape(GA_END) + r"\n?", "", html, flags=re.S)
    i = html.find("</head>")
    return html if i < 0 else html[:i] + GA_SNIPPET + html[i:]


THEME_TAG = '<link rel="stylesheet" href="/assets/theme.css">'  # 2026-12-23 米白＋深綠改版


INLINE_CSS_PAGES = ("index.html", "pages/")  # 首頁與服務頁：樣式內嵌，省掉兩個阻斷首次顯示的請求（2026-12-23 PageSpeed）
_CSS_CACHE: dict = {}


from pathlib import Path


def _css(name: str) -> str:
    if name not in _CSS_CACHE:
        _CSS_CACHE[name] = (Path(__file__).resolve().parent.parent / "assets" / name).read_text(encoding="utf-8").strip()
    return _CSS_CACHE[name]


def put_theme(html: str, rel: str = "") -> str:
    """主題樣式放在 </head> 前最後一個（要蓋過各頁 inline style）；重跑不重複。
    首頁與服務頁改為內嵌 style.css／theme.css（位置不變，所以疊放順序不變）。"""
    html = re.sub(r'<!-- bq:css (?:style|theme) -->.*?<!-- /bq:css -->\n?', lambda m: '<link rel="stylesheet" href="/assets/style.css">' if 'bq:css style' in m.group(0) else "", html, flags=re.S)
    html = re.sub(r'<link rel="stylesheet" href="/assets/theme\.css[^"]*">\n?', "", html)
    inline = rel == INLINE_CSS_PAGES[0] or rel.startswith(INLINE_CSS_PAGES[1])
    if inline:
        html = re.sub(r'<link rel="stylesheet" href="/?assets/style\.css">', lambda m: "<!-- bq:css style --><style>" + _css("style.css") + "</style><!-- /bq:css -->", html, count=1)
    # 全站已不載 Google Fonts（字型由 theme.css 統一），預先連線只會多開一條連線
    html = re.sub(r'<link rel="(?:preconnect|dns-prefetch)" href="https://fonts\.(?:googleapis|gstatic)\.com"(?: crossorigin)?>\n?', "", html)
    tag = ("<!-- bq:css theme --><style>" + _css("theme.css") + "</style><!-- /bq:css -->") if inline else THEME_TAG
    i = html.find("</head>")
    return html if i < 0 else html[:i] + tag + "\n" + html[i:]



# ── 實景照片（2026-12-23 改版；來源與授權記在 assets/img/photo/photos.json） ──
PHOTO_DIR = "/assets/img/photo/"
PHOTO_POOL = {
    "cat-road-land": ["tree-road", "mountain-road", "ridge-road", "interchange", "new-roads", "city-aerial"],
    "cat-public-reserved": ["city-sprawl", "new-roads", "taipei-skyline", "subdivision-aerial"],
    "cat-land-use": ["rice-canal", "farm-plots-aerial", "rail-fields", "field-boundaries", "green-valley"],
    "cat-co-ownership": ["field-boundaries", "boundary-stone", "city-sprawl", "hillside-houses"],
    "cat-rezoning-land": ["subdivision-aerial", "new-lots", "new-roads", "construction"],
    "cat-ancestral-land": ["temple-hall", "temple-mountain", "old-mansion"],
    "cat-tenancy-375": ["rice-canal", "farm-plots-aerial", "green-valley", "rail-fields"],
    "cat-inheritance": ["old-mansion", "hillside-houses", "tea-mountains", "stone-building"],
    "cat-joint-ownership": ["old-mansion", "boundary-stone", "field-boundaries", "hillside-houses"],
    "cat-floor-area-ratio": ["taipei-skyline", "construction", "city-aerial"],
    "cat-tax-planning": ["stone-building", "city-sprawl", "taipei-skyline"],
    "cat-land-rights": ["boundary-stone", "surveyor", "surveyor2", "stone-building"],
    "cat-land-trade": ["rail-fields", "city-aerial", "new-lots", "field-boundaries"],
    "tools": ["city-aerial", "stone-building", "taipei-skyline"],
    "default": ["rice-canal", "city-aerial", "field-boundaries", "mountain-river"],
}
PAGE_CAT = {"road-land": "cat-road-land", "co-ownership": "cat-co-ownership", "joint-ownership": "cat-joint-ownership",
            "ancestral-land": "cat-ancestral-land", "tenancy-375": "cat-tenancy-375", "rezoning-land": "cat-rezoning-land",
            "floor-area-ratio": "cat-floor-area-ratio", "cross-strait-inheritance": "cat-inheritance"}
_PHOTOS = None


def _photos() -> dict:
    global _PHOTOS
    if _PHOTOS is None:
        import json
        from pathlib import Path
        _PHOTOS = json.loads((Path(__file__).resolve().parent.parent / "assets/img/photo/photos.json").read_text(encoding="utf-8"))
    return _PHOTOS


def _fig(name: str) -> str:
    m = _photos()[name]
    cap = m["caption"]
    return ('<!-- bq:fig --><figure class="bq-fig"><img src="' + PHOTO_DIR + name + '.webp" srcset="' + PHOTO_DIR + name
            + '-720.webp 720w, ' + PHOTO_DIR + name + '.webp 1200w" sizes="(max-width: 800px) 100vw, 760px" width="1200" height="800" alt="'
            + cap + '" loading="lazy" decoding="async"><figcaption>' + cap + '<span>圖片：' + m["credit"]
            + '</span></figcaption></figure><!-- /bq:fig -->')


def _hero(name: str) -> str:
    return ('<!-- bq:photo --><img class="bq-hero-img" src="' + PHOTO_DIR + name + '-wide.webp" srcset="' + PHOTO_DIR + name
            + '-720.webp 720w, ' + PHOTO_DIR + name + '-800.webp 800w, ' + PHOTO_DIR + name + '-1080.webp 1080w, ' + PHOTO_DIR + name + '-wide.webp 1920w" sizes="100vw" width="1920" height="1080" alt="" fetchpriority="high" decoding="async"><!-- /bq:photo -->')


def put_preload(html: str) -> str:
    """頁首大圖預先載入：放在 <meta charset> 後，讓手機不必等讀完內嵌樣式才發現圖片；重跑不重複。"""
    html = re.sub(r"<!-- bq:preload -->.*?<!-- /bq:preload -->\n?", "", html, flags=re.S)
    m = re.search(r'<img class="bq-hero-img" src="([^"]+)" srcset="([^"]+)" sizes="([^"]+)"[^>]*fetchpriority="high"', html)
    c = re.search(r"<meta charset=[^>]*>", html, flags=re.I)
    if not m or not c:
        return html
    tag = ('<!-- bq:preload --><link rel="preload" as="image" href="' + m.group(1) + '" imagesrcset="' + m.group(2)
           + '" imagesizes="' + m.group(3) + '" fetchpriority="high"><!-- /bq:preload -->\n')
    return html[:c.end()] + tag + html[c.end():]


def put_photos(html: str, rel: str, cat: str | None) -> str:
    """頁首大圖＋內文配圖；重跑不重複（先拿掉舊的再放）。"""
    import zlib
    html = re.sub(r"<!-- bq:(photo|fig) -->.*?<!-- /bq:\1 -->", "", html, flags=re.S)
    if rel.startswith("blog/articles/"):
        key, hero_re, body_re = (cat or "default"), r'<header class="art-hero">', r'<article class="art-body"'
    elif rel.startswith("tools/"):
        key, hero_re, body_re = "tools", r'<header class="art-hero">', r'<article class="art-body"'
    elif rel.startswith("pages/"):
        key = PAGE_CAT.get(rel.split("/")[-1][:-5], "default")
        hero_re, body_re = r'<section class="page-hero">', r'<main class="page-main">'
    elif rel == "index.html":
        home_card = {"road-land": "tree-road", "floor-area-ratio": "taipei-skyline", "tenancy-375": "rice-canal",
                     "co-ownership": "field-boundaries", "joint-ownership": "old-mansion", "ancestral-land": "temple-hall",
                     "cross-strait-inheritance": "tea-mountains", "rezoning-land": "subdivision-aerial"}
        def card(m):
            n = home_card.get(m.group(1))
            if not n:
                return m.group(0)
            return (m.group(0) + '<!-- bq:photo --><img class="bq-card-img" src="' + PHOTO_DIR + n + '-720.webp" width="720" height="480" alt="'
                    + _photos()[n]["caption"] + '" loading="lazy" decoding="async"><!-- /bq:photo -->')
        html = re.sub(r'<a href="/pages/([\w-]+)" class="bqv4-service-card">', card, html)
        hm = re.search(r'<section id="bqv4-hero">', html)
        if hm:
            html = html[:hm.end()] + _hero("rice-canal") + html[hm.end():]
        qm = re.search(r'<section id="bqv4-quote">', html)
        if qm:
            html = html[:qm.end()] + _hero("farm-plots-aerial").replace('fetchpriority="high"', 'loading="lazy"') + html[qm.end():]
        return html
    elif rel == "blog/index.html":
        hm = re.search(r'<section class="bq-blog-hero"[^>]*>', html)
        if hm:
            html = html[:hm.end()] + _hero("city-aerial") + html[hm.end():]
        return html
    else:
        return html
    pool = [n for n in PHOTO_POOL.get(key, PHOTO_POOL["default"]) if n in _photos()]
    i = zlib.crc32(rel.encode()) % len(pool)
    hero, f1, f2 = pool[i], pool[(i + 1) % len(pool)], pool[(i + 2) % len(pool)]
    hm = re.search(hero_re, html)
    if hm:
        html = html[:hm.end()] + _hero(hero) + html[hm.end():]
    bm = re.search(body_re, html)
    if not bm or rel.startswith("tools/"):
        return html
    region = html[bm.end():]
    stop = min([i for i in (region.find("</article>"), region.find('class="page-cta"'), region.find("</main>")) if i >= 0] or [len(region)])
    h2 = [m.start() for m in re.finditer(r"<h2[ >]", region[:stop])]
    picks = [(1, f1)] + ([(4, f2)] if len(h2) > 5 else [])
    for idx, name in sorted(picks, reverse=True):
        if idx < len(h2):
            at = bm.end() + h2[idx]
            html = html[:at] + _fig(name) + html[at:]
    return html


def normalize(rel: str, html: str, *, cat: str | None = None, date_pub: str | None = None,
              date_mod: str | None = None, n_articles: int = 0) -> str:
    html = strip_english_name(html)
    html = put_ga(html)
    html = put_theme(html, rel)
    html = put_photos(html, rel, cat)
    html = put_preload(html)
    html = add_mobile_nav(html)
    html = add_tools_link(html)
    html = unify_chrome(html)
    # 首頁錨點改過名（bqv4-），舊連結點了只會停在首頁頂端
    html = re.sub(r'href="/#(contact|services|about)"', r'href="/#bqv4-\1"', html)
    # 電話連結多一個 0 會變成國際冠碼（122 篇舊文，2026-12-22 發現）
    html = html.replace("tel:00222746789", "tel:0222746789")
    if rel == "blog/index.html":
        html = set_article_count(html, n_articles)
    kind = ("article" if rel.startswith("blog/articles/") else "page" if rel.startswith("pages/")
            else "home" if rel == "index.html" else "blog" if rel == "blog/index.html" else "other")

    # 畫面文字：標點、emoji、您
    def text_fn(t: str) -> str:
        t = EMOJI.sub("", t)
        t = fullwidth(t)
        if kind == "article":
            t = you_to_nin(t)
        return t
    # CSS：calc 的 + 兩邊要有空白，否則整條失效（自動文章的標題區被導覽列蓋住）
    html = re.sub(r"(var\(--[\w-]+\))\+(\d)", r"\1 + \2", html)
    head_end = html.find("</head>")
    head, body = (html[:head_end], html[head_end:]) if head_end > 0 else ("", html)
    body = map_text_nodes(body, text_fn)
    html = head + body

    h1 = h1_text(html)
    canonical = re.search(r'<link rel="canonical" href="([^"]+)"', html)
    url = canonical.group(1) if canonical else SITE + "/"

    # 標題
    tm = re.search(r"<title>(.*?)</title>", html, re.S)
    old_title = plain(tm.group(1)) if tm else h1
    main = fullwidth(title_main(old_title)) or h1
    title = f"{main}{SEP}{BRAND}"
    html = re.sub(r"<title>.*?</title>", lambda _: f"<title>{attr_escape(title)}</title>", html, count=1, flags=re.S)

    # 描述
    desc = get_meta(html, "description") or ""
    if kind == "article" and (TEMPLATE_DESC.search(desc) or len(desc) < 40 or desc.rstrip("。") == main):
        fp = faq_answer_for(main, visible_faq(html))
        if fp:
            m0 = fullwidth(main)
            fp = m0 + ("" if m0[-1:] in "？！。" else "：") + fp
        else:
            fp = first_paragraph(html)
        if fp:
            desc = make_description(fp)
    desc = fullwidth(re.sub(r"\s+", " ", desc).strip())
    if re.search(r'<meta\s+name="description"', html):
        html = re.sub(r'<meta\s+name="description"\s+content="[^"]*"\s*/?>',
                      lambda _: f'<meta name="description" content="{attr_escape(desc)}">', html, count=1)
    else:
        html = html.replace("</title>", f'</title>\n<meta name="description" content="{attr_escape(desc)}">', 1)

    # robots
    if re.search(r'<meta\s+name="robots"', html):
        html = re.sub(r'<meta\s+name="robots"\s+content="[^"]*"\s*/?>', f'<meta name="robots" content="{ROBOTS}">', html, count=1)
    else:
        html = html.replace("</title>", f'</title>\n<meta name="robots" content="{ROBOTS}">', 1)

    # og／twitter 整組重寫
    img = (OG_HOME if kind == "home" else PAGE_OG.get(rel) or CAT_OG.get(cat or "", OG_DEFAULT))
    alt = f"{BRAND}：{h1 or main}"
    og = [
        ("property", "og:type", "article" if kind == "article" else "website"),
        ("property", "og:title", title),
        ("property", "og:description", desc),
        ("property", "og:url", url),
        ("property", "og:site_name", BRAND),
        ("property", "og:locale", "zh_TW"),
        ("property", "og:image", SITE + img),
        ("property", "og:image:type", "image/png"),
        ("property", "og:image:width", "1200"),
        ("property", "og:image:height", "630"),
        ("property", "og:image:alt", alt),
        ("name", "twitter:card", "summary_large_image"),
        ("name", "twitter:title", title),
        ("name", "twitter:description", desc),
        ("name", "twitter:image", SITE + img),
        ("name", "twitter:image:alt", alt),
    ]
    html = re.sub(r'[ \t]*<meta\s+(?:property|name)="(?:og:[^"]+|twitter:[^"]+)"\s+content="[^"]*"\s*/?>\n?', "", html)
    html = re.sub(r'[ \t]*<meta\s+content="[^"]*"\s+(?:property|name)="(?:og:[^"]+|twitter:[^"]+)"\s*/?>\n?', "", html)
    block = "\n".join(f'<meta {a}="{k}" content="{attr_escape(v)}">' for a, k, v in og)
    anchor = re.search(r'<link rel="canonical"[^>]*>', html) or re.search(r"<meta name=\"robots\"[^>]*>", html)
    html = html[: anchor.end()] + "\n" + block + html[anchor.end():]

    # 結構化資料
    keywords = get_meta(html, "keywords")

    def fix_ld(m: re.Match) -> str:
        raw = m.group(2)
        try:
            d = json.loads(raw)
        except Exception:
            return m.group(0)
        changed = False
        items = d.get("@graph") if isinstance(d, dict) and "@graph" in d else [d]
        for it in items:
            if not isinstance(it, dict):
                continue
            if it.get("@type") in ("Article", "BlogPosting") and kind == "article":
                want = {
                    "headline": (h1 or main)[:110],
                    "description": desc,
                    "inLanguage": "zh-TW",
                    "image": {"@type": "ImageObject", "url": SITE + img, "width": 1200, "height": 630},
                    "publisher": ORG,
                    "mainEntityOfPage": {"@type": "WebPage", "@id": url},
                }
                if keywords:
                    want["keywords"] = keywords
                if not isinstance(it.get("author"), dict) or not it["author"].get("name"):
                    want["author"] = {"@type": "Organization", "name": "寶璣建設有限公司", "url": SITE + "/"}
                if date_pub and not it.get("datePublished"):
                    want["datePublished"] = date_pub
                if date_mod and (not it.get("dateModified") or it["dateModified"] < date_mod):
                    want["dateModified"] = date_mod
                for k, v in want.items():
                    if it.get(k) != v:
                        it[k] = v
                        changed = True
        if not changed:
            # 只做標點，讓結構化資料與畫面一致
            new = fullwidth(raw)
            return m.group(0) if new == raw else m.group(1) + new + m.group(3)
        new = json.dumps(d, ensure_ascii=False)
        return m.group(1) + fullwidth(new) + m.group(3)

    html = re.sub(r'(<script type="application/ld\+json">)(.*?)(</script>)', fix_ld, html, flags=re.S)

    if kind == "article":
        html = ensure_faq_schema(html)
        html = put_updated(html, date_mod or date_pub)
        html = put_disclaimer(html)
        if "<!-- bq:layout v1 -->" in html:
            html = put_toc(html)
            html = put_about(html)
            html = put_cluster(rel, html)
        html = put_hub_links(rel, html)
    return html


def visible_faq(html: str) -> list[tuple[str, str]]:
    body = SCRIPT_STYLE.sub("", html)
    qa = [(plain(q), plain(a)) for q, a in re.findall(
        r"<summary[^>]*>(.*?)</summary>\s*<div[^>]*>(.*?)</div>", body, re.S)]
    if qa:
        return qa
    m = re.search(r"<h2[^>]*>[^<]*(?:常見問題|FAQ)[^<]*</h2>(.*?)(?=<h2|<!-- bq:|<footer|</article>)", body, re.S)
    if not m:
        return []
    return [(plain(q), plain(a)) for q, a in re.findall(r"<h3[^>]*>(.*?)</h3>\s*<p[^>]*>(.*?)</p>", m.group(1), re.S)]


def bigrams(t: str) -> set[str]:
    t = re.sub(r"[^\u3400-\u9fff]", "", t)
    return {t[i:i + 2] for i in range(len(t) - 1)}


def faq_answer_for(title: str, qa: list[tuple[str, str]]) -> str:
    """跟標題最像的那一題的答案；去掉開頭「是的。」「可以。」這類短句"""
    tb = bigrams(title)
    best = max(((len(tb & bigrams(q)), a) for q, a in qa if len(a) >= 30), default=(0, ""))
    a = best[1]
    for pat in (r"^[^。！？，]{1,6}，", r"^[^。！？]{1,10}[。！？]"):
        first = re.match(pat, a)
        if first and len(a) - first.end() >= 30:
            a = a[first.end():]
    return a


def ensure_faq_schema(html: str) -> str:
    if '"FAQPage"' in html:
        return html
    qa = [x for x in visible_faq(html) if x[0] and x[1]]
    if len(qa) < 2:
        return html
    d = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in qa]}
    tag = f'<script type="application/ld+json">{json.dumps(d, ensure_ascii=False)}</script>\n'
    return html.replace("</head>", tag + "</head>", 1)


def put_updated(html: str, date: str | None) -> str:
    if not date:
        return html
    dark = 'class="art-hero' in html
    color = "rgba(250,248,243,.7)" if dark else "#6b6259"
    if "<!-- bq:layout v1 -->" in html:  # 統一版型：樣式在 article.css
        span = f'<span {UPDATED_MARK}>最後更新 {date}</span>'
    else:
        span = f'<span {UPDATED_MARK} style="font-size:.78rem;color:{color}">最後更新 {date}</span>'
    # 自動文章的 art-meta 原本就有一個只寫日期的 span，跟「最後更新」重複
    html = re.sub(r'<span style="font-size:\.75rem;color:rgba\(200,192,178,\.4\)">\d{4}-\d{2}-\d{2}</span>', "", html, count=1)
    if UPDATED_MARK in html:
        return re.sub(r'<span class="bq-updated"[^>]*>[^<]*</span>', span, html, count=1)
    m = re.search(r'<div class="art-meta">', html)
    if m:
        return html[: m.end()] + span + html[m.end():]
    m = re.search(r"</h1>", html)
    if m:
        return html[: m.end()] + f'\n<p style="margin:.4rem 0 0">{span}</p>' + html[m.end():]
    return html


def put_disclaimer(html: str) -> str:
    html = re.sub(re.escape(DISCLAIMER_START) + r".*?" + re.escape(DISCLAIMER_END) + r"\n?", "", html, flags=re.S)
    for anchor in ("<!-- bq:related start -->", "<footer"):
        i = html.find(anchor)
        if i >= 0:
            return html[:i] + DISCLAIMER + "\n" + html[i:]
    return html

# ───────── 2026-12-22：目錄與「關於寶璣建設」（範本：PassBiz 學習中心文章） ─────────
TOC_START, TOC_END = "<!-- bq:toc start -->", "<!-- bq:toc end -->"
ABOUT_START, ABOUT_END = "<!-- bq:about start -->", "<!-- bq:about end -->"
ABOUT = (
    ABOUT_START
    + '\n<aside class="bq-about"><h2>關於寶璣建設</h2>'
    "<p>寶璣建設有限公司（統一編號 94157953，新北市板橋區）專門處理特殊土地：道路用地、持分土地、公同共有、"
    "三七五租約、祭祀公業、重劃地與容積移轉。本文由寶璣建設編輯部整理，引用的法規附全國法規資料庫出處。</p>"
    "<p>文章是一般性說明；您的個案請與律師、地政士討論。寶璣建設初次諮詢免費，律師與地政士全程陪同，"
    '1–3 個工作天內書面報價。<a href="/#bqv4-contact">聯絡我們</a></p></aside>\n'
    + ABOUT_END
)


def put_toc(html: str) -> str:
    """統一版型文章：依本文 h2 產生可收合目錄，放在重點摘要之後；h2 補 id。冪等。"""
    html = re.sub(r"\n?" + re.escape(TOC_START) + r".*?" + re.escape(TOC_END), "", html, flags=re.S)
    a = html.find('<article class="art-body">')
    b = html.find("</article>", a)
    if a < 0 or b < 0:
        return html
    body = html[a:b]
    items = []

    def tag(m):
        attrs, inner = m.group(1), m.group(2)
        text = re.sub(r"<[^>]+>", "", inner).strip()
        if not text or text in ("延伸閱讀",):
            return m.group(0)
        idm = re.search(r'\bid="([^"]+)"', attrs)
        hid = idm.group(1) if idm else f"sec-{len(items) + 1}"
        items.append((hid, text))
        if idm:
            return m.group(0)
        return f'<h2{attrs} id="{hid}">{inner}</h2>'

    body = re.sub(r"<h2([^>]*)>(.*?)</h2>", tag, body, flags=re.S)
    if len(items) < 4:
        return html[:a] + body + html[b:]
    lis = "".join(f'<li><a href="#{h}">{t}</a></li>' for h, t in items)
    toc = (f'{TOC_START}\n<details class="bq-toc" open><summary>本文目錄（{len(items)} 節）</summary>'
           f"<ol>{lis}</ol></details>\n{TOC_END}")
    m = re.search(r'<div class="bq-summary".*?</div>', body, re.S)
    i = m.end() if m else body.find(">") + 1
    body = body[:i] + "\n" + toc + body[i:]
    return html[:a] + body + html[b:]


# ───────── 主題群互連（用地與使用分區、稅費）：同群文章自動列出支柱頁與同群單篇 ─────────
CLUSTER_START, CLUSTER_END = "<!-- bq:cluster start -->", "<!-- bq:cluster end -->"
CLUSTERS = [
    ("非都市土地使用地編定", "non-urban-land-use-types-guide", "非都市土地使用分區總覽", [
        ("class-a-building-land", "甲種建築用地"), ("class-b-building-land", "乙種建築用地"),
        ("class-c-building-land", "丙種建築用地"), ("class-d-building-land", "丁種建築用地"),
        ("agricultural-pasture-land", "農牧用地"), ("forestry-land", "林業用地"),
        ("aquaculture-land", "養殖用地"), ("salt-industry-land", "鹽業用地"),
        ("non-urban-transportation-land", "交通用地"), ("water-conservancy-land", "水利用地"),
        ("national-land-conservation-land", "國土保安用地"), ("recreation-land", "遊憩用地"),
        ("special-purpose-business-land", "特定目的事業用地"), ("mining-land", "礦業用地"),
        ("kiln-industry-land", "窯業用地"), ("historic-preservation-land", "古蹟保存用地"),
        ("ecological-protection-land", "生態保護用地"), ("funeral-facility-land", "殯葬用地"),
        ("marine-area-land", "海域用地")]),
    ("都市計畫公共設施用地", "urban-public-facility-land-types", "公共設施用地種類總覽", [
        ("what-is-road-land-complete", "道路用地"), ("park-land", "公園用地"),
        ("urban-green-land-guide", "綠地用地"), ("plaza-land", "廣場用地"),
        ("children-playground-land", "兒童遊樂場用地"), ("parking-lot-land", "停車場用地"),
        ("civil-airport-land", "民用航空站用地"), ("river-channel-land", "河道用地"),
        ("port-land", "港埠用地"), ("school-land", "學校用地"),
        ("social-education-facility-land", "社教機構用地"), ("social-welfare-facility-land", "社會福利設施用地"),
        ("sports-field-land", "體育場用地"), ("market-land", "市場用地"),
        ("medical-facility-land", "醫療衛生機構用地"), ("government-facility-land-guide", "機關用地"),
        ("water-sewer-facility-land", "上下水道用地"), ("postal-land", "郵政用地"),
        ("telecom-land", "電信用地"), ("substation-land", "變電所用地"),
        ("public-facility-reserved-land-guide", "公共設施保留地")]),
]


def put_cluster(rel: str, html: str) -> str:
    html = re.sub(r"\n?" + re.escape(CLUSTER_START) + r".*?" + re.escape(CLUSTER_END), "", html, flags=re.S)
    slug = rel.rsplit("/", 1)[-1].removesuffix(".html")
    for name, pillar, plabel, members in CLUSTERS:
        slugs = [m for m, _ in members]
        if slug != pillar and slug not in slugs:
            continue
        pcur = ' aria-current="page"' if slug == pillar else ""
        items = [f'<li><a href="/blog/articles/{pillar}"{pcur}>{plabel}</a></li>']
        for m, lab in members:
            cur = ' aria-current="page"' if m == slug else ""
            items.append(f'<li><a href="/blog/articles/{m}"{cur}>{lab}</a></li>')
        block = (f'{CLUSTER_START}\n<nav class="bq-cluster" aria-label="{name}">'
                 f'<p class="bq-cluster-h"><strong>{name}：同系列文章</strong></p><ul>{"".join(items)}</ul></nav>\n{CLUSTER_END}')
        i = html.find(ABOUT_START)
        if i < 0:
            i = html.find(DISCLAIMER_START)
        if i < 0:
            return html
        return html[:i] + block + "\n" + html[i:]
    return html


def put_about(html: str) -> str:
    html = re.sub(re.escape(ABOUT_START) + r".*?" + re.escape(ABOUT_END) + r"\n?", "", html, flags=re.S)
    i = html.find(DISCLAIMER_START)
    if i < 0:
        return html
    return html[:i] + ABOUT + "\n" + html[i:]



# ───────── 向上連結承接頁（規範一之五之三第 2 項）─────────
# 正文第一次出現大詞、且正文還沒連到該承接頁時，把那個詞連過去。
# 只動 <article class="art-body"> 裡 <p>／<li>／<td> 的文字；標題、既有連結、目錄不動。
HUBS = [  # (承接頁, 錨點詞（長的在前）)
    ("what-is-road-land-complete", ["道路用地"]),
    ("public-facility-reserved-land-guide", ["公共設施保留地", "公設保留地"]),
    # 2026-12-29：「既成道路」改連 12/27 新建的定義主頁（全站手寫連結已改連它，自動連結原本還連地主權利頁＝訊號打架）；
    # 地主權利頁改承接自己的詞，排在前面，讓「既成道路地主」先比對到長詞
    ("existing-road-landowner-rights", ["既成道路地主"]),
    # 2026-12-30：「公用地役關係」改連定義主頁（定義、與不動產役權差別、釋字第 400／255 號、要件、補償、廢止都在那一頁；地主權利頁只講地主能做什麼）
    ("existing-road-definition", ["既成道路", "公用地役關係"]),
    # 2026-12-28：道路群（規範一之五之二：道路用地群最優先），排在既成道路之後
    ("designated-building-line", ["建築線"]),
    # 2026-12-30：「計畫道路」改連新建的計畫道路承接頁 planned-road-guide（比較頁 road-types-distinction 只留「差在哪」）
    ("planned-road-guide", ["計畫道路"]),
    ("existing-lane-guide", ["現有巷道", "既成巷道"]),
    ("what-is-floor-area-transfer", ["容積移轉"]),
    ("partial-land-sale-complete-guide", ["持分土地"]),
    ("co-vs-joint-ownership-distinction", ["公同共有"]),
    ("375-rent-reduction-easy-guide", ["三七五減租"]),
    ("ancestral-land-complete-manual", ["祭祀公業"]),
    ("rezoning-land-complete-buyers-guide", ["重劃地"]),
    ("land-owner-lookup-guide", ["土地所有權人查詢"]),
    # 2026-12-28：使用分區與常見名詞專頁（全站提到很多次、連入卻很少；排在大詞之後，HUB_MAX 先讓給大詞）
    ("slope-land-conservation-zone", ["山坡地保育區"]),
    ("general-agricultural-zone", ["一般農業區"]),
    ("special-agricultural-zone", ["特定農業區"]),
    ("special-use-zone", ["特定專用區"]),
    ("residential-zone", ["住宅區"]),
    ("commercial-zone", ["商業區"]),
    ("protection-zone", ["保護區"]),
    ("scenic-zone", ["風景區"]),
    ("urban-renewal-landowner", ["都市更新"]),
    ("non-urban-land-use-change", ["變更編定"]),
    ("odd-lot-land", ["畸零地"]),
    ("advance-notice-registration", ["預告登記"]),
    ("statutory-open-space", ["法定空地"]),
    ("private-access-road", ["私設通路"]),
]
# 已改連別頁的舊配對（承接頁, 錨點詞）：建置時仍拿掉它們之前加的自動連結，再依 HUBS 重新分配
HUB_RETIRED = {("road-types-distinction", "計畫道路"), ("existing-road-landowner-rights", "公用地役關係")}
# 詞前面緊接這些字時不連：意思不同（自然保護區、國家風景區）或是「第一種住宅區」這類細分名稱
HUB_PREV_DENY = {
    "保護區": re.compile(r"(?:自然|動物|沿海|水量|水源|野生|生態|海洋|國家|森林|景觀|地質|資源|漁業)$"),
    "風景區": re.compile(r"(?:國家|觀光|特定)$"),
    "住宅區": re.compile(r"種$"),
    "商業區": re.compile(r"種$"),
}
# 詞後面緊接這些字時不連（法規名稱裡有括號，_LAW_NAME 抓不到）
HUB_NEXT_DENY = {
    "建築線": re.compile(r"^指(?:示|定)(?:（定）)?(?:辦法|規則|作業)"),
}
HUB_MAX = 4
_SKIP_TAGS = {"a", "h1", "h2", "h3", "h4", "h5", "h6", "summary", "nav", "script", "style",
              "button", "figcaption", "th", "strong", "b", "code"}
_OK_TAGS = {"p", "li", "td"}
# 詞在法規名稱裡（例：祭祀公業條例、祭祀公業未能釐清權屬土地代為標售辦法）不連
_LAW_NAME = re.compile(r"[^，。；、：（）「」《》\s]{0,16}?(?:條例|辦法|細則|規則|要點|法第|法》)")


def put_hub_links(rel: str, html: str) -> str:
    slug = rel.rsplit("/", 1)[-1].removesuffix(".html")
    m = re.search(r'<article class="art-body">', html)
    if not m:
        return html
    a = m.end()
    b = html.find("</article>", a)
    if b < 0:
        return html
    body = html[a:b]
    # 先拿掉上一次建置加的自動連結再重新分配：上限 HUB_MAX 才是「每頁總數」，建置跑幾次結果都一樣
    # （2026-12-28 以前只算單次新加的數量，連跑三次的頁面疊到 13 個）
    # 只拿掉本函式自己產生的（承接頁＋該頁的錨點詞）；手寫的 class="bq-hub" 連結（例：既成道路→existing-road-definition）不動
    _own = {(h, w) for h, ws in HUBS for w in ws}
    _own |= HUB_RETIRED  # 改連別頁的舊配對，也要拿掉上一次建置留下的連結
    body = re.sub(r'<a href="/blog/articles/([^"]+)" class="bq-hub">([^<]*)</a>',
                  lambda mm: mm.group(2) if (mm.group(1), mm.group(2)) in _own else mm.group(0), body)
    added = 0
    for hub, terms in HUBS:
        if added >= HUB_MAX:
            break
        if slug == hub or re.search(r'href="[^"]*/' + re.escape(hub) + r'(?:\.html)?[#"]', body):
            continue
        parts = re.split(r"(<[^>]+>)", body)
        stack: list[str] = []
        done = False
        for i, seg in enumerate(parts):
            if seg.startswith("<"):
                t = re.match(r"<(/?)([a-zA-Z0-9]+)", seg)
                if not t or seg.startswith("<!--"):
                    continue
                name = t.group(2).lower()
                if t.group(1):
                    if name in stack:
                        while stack and stack.pop() != name:
                            pass
                elif not seg.endswith("/>") and name not in ("br", "img", "hr", "meta", "input", "wbr"):
                    stack.append(name)
                continue
            if done or not seg.strip():
                continue
            if any(x in _SKIP_TAGS for x in stack) or not any(x in _OK_TAGS for x in stack):
                continue
            hits = sorted((mm.start(), w) for w in terms for mm in re.finditer(re.escape(w), seg))
            hits = [(j, w) for j, w in hits if not _LAW_NAME.match(seg[j + len(w):])
                    and not (w in HUB_PREV_DENY and HUB_PREV_DENY[w].search(seg[:j]))
                    and not (w in HUB_NEXT_DENY and HUB_NEXT_DENY[w].match(seg[j + len(w):]))]
            if not hits:
                continue
            j, w = hits[0]
            parts[i] = seg[:j] + f'<a href="/blog/articles/{hub}" class="bq-hub">{w}</a>' + seg[j + len(w):]
            done = True
        if done:
            body = "".join(parts)
            added += 1
    return html[:a] + body + html[b:]
