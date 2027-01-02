#!/usr/bin/env python3
"""bqfox SEO 後處理（可重複執行，結果相同）

每次新增或修改頁面後跑一次：
    python3 scripts/seo_build.py

它做五件事：
  1. 把每個 HTML 分成三類：
       可收錄頁 ＝ 沒有 noindex，且 canonical 指向自己
       轉址頁   ＝ meta refresh 跳板，或 canonical 指向別頁（例：根目錄的服務頁副本）
       其他     ＝ noindex 而沒有目的地（thanks.html），不動
  2. 產生 _redirects（Cloudflare 靜態資產讀它，回真正的 301）：
       舊 GoDaddy 網址、/f/ 舊文章網址（從 _worker.js 的對應表讀）、
       轉址頁 → 最終目的地、每個 .html → 不帶 .html 的網址。
       全部先解到最終目的地，不留轉址鏈。
  3. 全站的 canonical、og:url、結構化資料與站內連結改成「不帶 .html」的最終網址
     （Cloudflare 會把 .html 307 到不帶 .html 的網址，canonical 寫 .html 等於指向轉址）。
  4. 每篇可收錄文章文末加「延伸閱讀」：同分類排成一圈連前後各兩篇，再加兩篇標題最接近的，
     並連到該分類的服務頁 ⇒ 每篇至少被 4 篇文章連到。
     自動文章補麵包屑結構化資料與 dateModified。
  5. 重寫 sitemap.xml：只放可收錄頁，lastmod 用頁面自己的日期，不寫註解。

檢查在 scripts/seo_check.py（含陽性對照）。
"""
from __future__ import annotations

import json
import posixpath
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote
sys.path.insert(0, str(Path(__file__).resolve().parent))
import mini_calc as M  # noqa: E402
import seo_normalize as N  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://www.bqfox.com"
HOST_RE = r"https?://(?:www\.)?bqfox\.com"
RELATED_START = "<!-- bq:related start -->"
RELATED_END = "<!-- bq:related end -->"
SEO_COMMIT_MARK = "seo-build"
URL_SAFE = "/%-._~!$&'()*+,;=:@"
INTERNAL_PATHS = ["/data/*", "/scripts/*", "/.github/*", "/README.txt", "/counter.json",
                  "/auto-article.yml", "/generate_article.py", "/.assetsignore",
                  "/worker/*", "/wrangler.jsonc", "/docs/*"]
SKIP_DIRS = {".git", ".github", "scripts", "node_modules", "data", "assets", "worker", ".wrangler", "docs"}


# ───────────────────────── 盤點 ─────────────────────────

def html_files(root: Path) -> list[str]:
    out = []
    for p in root.rglob("*.html"):
        rel = p.relative_to(root).as_posix()
        if rel.split("/")[0] in SKIP_DIRS:
            continue
        out.append(rel)
    return sorted(out)


def clean_url(rel: str) -> str:
    """檔案路徑 → 對外網址路徑（不帶 .html；index.html → 目錄）"""
    if rel == "index.html":
        return "/"
    if rel.endswith("/index.html"):
        return "/" + rel[: -len("index.html")]
    return "/" + rel[: -len(".html")]


def path_to_rel(path: str, files: set[str]) -> str | None:
    """網址路徑（可帶或不帶 .html、可為目錄）→ 檔案路徑"""
    path = path.split("#")[0].split("?")[0]
    if not path.startswith("/"):
        return None
    p = path.lstrip("/")
    cands = []
    if p == "" or p.endswith("/"):
        cands.append(p + "index.html")
    elif p.endswith(".html"):
        cands.append(p)
    else:
        cands += [p + ".html", p + "/index.html"]
    for c in cands:
        if c in files:
            return c
    return None


def read(root: Path, rel: str) -> str:
    return (root / rel).read_text(encoding="utf-8")


def is_noindex(html: str) -> bool:
    return bool(re.search(r'<meta[^>]+name=["\']robots["\'][^>]+noindex', html, re.I))


def canonical_of(html: str) -> str | None:
    m = re.search(r'<link[^>]+rel=["\']canonical["\'][^>]*href=["\']([^"\']+)["\']', html, re.I)
    if not m:
        m = re.search(r'<link[^>]+href=["\']([^"\']+)["\'][^>]*rel=["\']canonical["\']', html, re.I)
    return m.group(1) if m else None


def refresh_of(html: str) -> str | None:
    m = re.search(r'http-equiv=["\']refresh["\'][^>]*content=["\'][^"\']*url=([^"\']+)["\']', html, re.I)
    return m.group(1).strip() if m else None


def strip_host(url: str) -> str:
    return re.sub("^" + HOST_RE, "", url) or "/"


def classify(root: Path, files: list[str]) -> tuple[set[str], dict[str, str]]:
    """回傳（可收錄頁集合, 轉址頁 → 原始目的地路徑）"""
    fileset = set(files)
    live, moved = set(), {}
    for rel in files:
        html = read(root, rel)
        ref = refresh_of(html)
        can = canonical_of(html)
        if ref:
            moved[rel] = strip_host(ref)
            continue
        if can:
            target = path_to_rel(strip_host(can), fileset)
            if target and target != rel:
                moved[rel] = strip_host(can)
                continue
        if is_noindex(html):
            continue
        live.add(rel)
    return live, moved


# ───────────────────────── 轉址 ─────────────────────────

def worker_tables(root: Path) -> list[tuple[str, str]]:
    """讀 _worker.js 的三張精確對應表（KEYWORD_RULES 以 /f/* 一條收尾取代）"""
    src = (root / "_worker.js").read_text(encoding="utf-8") if (root / "_worker.js").exists() else ""
    pairs = []
    for name in ("EXACT_REDIRECTS", "LEGACY_FILE_REDIRECTS", "ARTICLE_PRECISE_REDIRECTS"):
        m = re.search(r"const " + name + r"\s*=\s*(?:" + name + r"\s*=\s*)?\{(.*?)\n\};", src, re.S)
        if not m:
            continue
        pairs += re.findall(r"^\s*'([^']+)'\s*:\s*'([^']+)'", m.group(1), re.M)
    return pairs


# 不在 _worker.js 裡、後來查到的錯網址 → 正確頁（不帶 .html）
EXTRA_REDIRECTS = {
    "/blog/articles/road-land-existing-road-rights": "/blog/articles/existing-road-landowner-rights",
    # 2026-12-25 GSC「找不到網頁 (404)」：外部連結截斷的網址
    "/blog/articles/low-price-offe": "/blog/articles/low-price-offer-fraud-warning",
    "/blog/articles/partial-land-s": "/blog/articles/partial-land-sale-complete-guide",
    # 2026-12-25 GSC：舊文章原本落到 /f/* 收尾規則（只到 /blog/），改指主題相同的文章
    "/f/持分土地要怎麼定價？影響價格的關鍵因素一次看": "/blog/articles/co-ownership-pricing",
    "/f/未徵收道路用地該怎麼辦？三大解法教你合法自保，避免權益受損！": "/blog/articles/unacquired-road-land-solutions",
    "/首頁/f/道路用地節稅全攻略》地政專家教你「合法免繳土增稅」的3大關鍵7個實戰案例": "/blog/articles/auto-20261121-00",
    "/f/持分土地好脫手嗎": "/blog/articles/partial-land-hard-to-sell-solutions",
    "/f/土地買賣注意事項全解析：承買人必看的完整指南": "/blog/articles/land-sale-process",
    "/首頁/f/家族共有土地如何避免紛爭？專家傳授-5-個協商技巧": "/blog/articles/co-ownership-partition-guide",
    # 2026-12-29 GSC 404 清單再查：仍落到 /f/* 收尾（只到 /blog/）的 3 篇，改指主題相同的頁
    "/f/如何避免兩岸繼承官司？實務經驗分享": "/pages/cross-strait-inheritance",
    "/首頁/f/如何避免兩岸繼承官司？實務經驗分享": "/pages/cross-strait-inheritance",
    "/f/地籍清理條例施行前未經民政機關備查之神明會土地，如逾公告之申報期間無人申報，會如何處理？": "/blog/articles/shrine-association-land-trading",
    "/首頁/f/地籍清理條例施行前未經民政機關備查之神明會土地，如逾公告之申報期間無人申報，會如何處理？": "/blog/articles/shrine-association-land-trading",
    "/f/農地買賣也有詐！如何避免成為非法交易的代罪羔羊": "/blog/articles/partial-land-scam-7-patterns-alert",
    "/首頁/f/農地買賣也有詐！如何避免成為非法交易的代罪羔羊": "/blog/articles/partial-land-scam-7-patterns-alert",
}


class Resolver:
    def __init__(self, files: list[str], live: set[str], moved: dict[str, str]):
        self.files = set(files)
        self.live = live
        self.moved = moved

    def final(self, path: str, _seen=None) -> str | None:
        """任一網址路徑 → 最終可收錄頁的乾淨網址（保留 #片段）；解不出回 None"""
        frag = ""
        if "#" in path:
            path, frag = path.split("#", 1)
            frag = "#" + frag
        rel = path_to_rel(path or "/", self.files)
        seen = _seen or set()
        while rel is not None and rel in self.moved and rel not in seen:
            seen.add(rel)
            nxt = self.moved[rel]
            if "#" in nxt and not frag:
                nxt, frag = nxt.split("#", 1)
                frag = "#" + frag
            rel = path_to_rel(nxt.split("#")[0], self.files)
        if rel is None or rel not in self.live and rel not in self.files:
            return None
        if rel in self.moved:  # 轉址迴圈
            return None
        return clean_url(rel) + frag


def build_redirects(root: Path, files: list[str], res: Resolver) -> tuple[list[tuple[str, str]], list[str]]:
    rules: list[tuple[str, str]] = []
    problems: list[str] = []
    seen: set[str] = set()

    def add(src: str, dst: str | None, why: str):
        if dst is None:
            problems.append(f"{why}: {src} 找不到最終目的地")
            return
        if re.search(r"\s", src):
            src = src.replace(" ", "%20")
        if src in seen or src.split("#")[0] == dst.split("#")[0]:
            return
        seen.add(src)
        rules.append((src, dst))
        # 正式站以「百分比編碼後」的路徑比對（2026-12-20 實測：中文原字不會中），兩種都寫
        enc = quote(src, safe=URL_SAFE)
        if enc != src and enc not in seen:
            seen.add(enc)
            rules.append((enc, dst))

    # 1. 舊網址對應表（_worker.js）
    for src, dst in worker_tables(root):
        src = src.rstrip("/") or "/"
        if path_to_rel(src, res.files) in res.live:
            continue  # 來源本身就是可收錄頁，不轉
        target = res.final(dst)
        add(src, target, "舊網址")
        if src.endswith(".html"):
            add(src[: -len(".html")], target, "舊網址")

    # 1.5 查到的錯網址（曾被站內連過、檔案不存在）
    for src, dst in EXTRA_REDIRECTS.items():
        add(src, res.final(dst), "補轉址")
        add(src + ".html", res.final(dst), "補轉址")

    # 2. 轉址頁（跳板、副本）
    for rel in sorted(res.moved):
        target = res.final("/" + rel)
        add("/" + rel, target, f"轉址頁 {rel}")
        add(clean_url(rel), target, f"轉址頁 {rel}")

    # 3. 可收錄頁的 .html → 乾淨網址
    for rel in sorted(res.live):
        add("/" + rel, clean_url(rel), "html")

    # 4. 內部檔案不對外（.assetsignore 在正式站的建置沒有生效，2026-12-20 實測）
    for src in INTERNAL_PATHS:
        if src not in seen:
            seen.add(src)
            rules.append((src, "/"))

    # 5. 其他舊文章網址收尾（取代 _worker.js 的關鍵字規則）
    for src in ("/首頁/f/*", "/f/*"):
        rules.append((src, "/blog/"))
        enc = quote(src, safe=URL_SAFE)
        if enc != src:
            rules.append((enc, "/blog/"))
    return rules, problems


def write_redirects(root: Path, rules: list[tuple[str, str]]):
    lines = ["# 由 scripts/seo_build.py 產生，請改程式不要手改", ""]
    lines += [f"{s} {d} 301" for s, d in rules]
    (root / "_redirects").write_text("\n".join(lines) + "\n", encoding="utf-8")


# ───────────────────────── 改網址 ─────────────────────────

SKIP_HREF = re.compile(r"^(?:#|mailto:|tel:|javascript:|data:|https?://(?!(?:www\.)?bqfox\.com))", re.I)


def rewrite_urls(rel: str, html: str, res: Resolver) -> str:
    base = posixpath.dirname("/" + rel)

    def fix_href(m: re.Match) -> str:
        q, url = m.group(1), m.group(2)
        if SKIP_HREF.match(url):
            return m.group(0)
        absolute = re.match(HOST_RE, url) is not None
        path = strip_host(url) if absolute else url
        if not path.startswith("/"):
            frag = ""
            if "#" in path:
                path, frag = path.split("#", 1)
                frag = "#" + frag
            if path == "":
                return m.group(0)
            joined = posixpath.normpath(posixpath.join(base, path))
            if path.endswith("/") and not joined.endswith("/"):
                joined += "/"
            path = joined + frag
        target = res.final(path)
        if target is None:
            return m.group(0)
        return f"href={q}{SITE + target if absolute else target}{q}"

    html = re.sub(r'href=(["\'])([^"\']+)\1', fix_href, html)

    # 其餘絕對網址（og:url、JSON-LD 的 url／item／@id 等）
    def fix_abs(m: re.Match) -> str:
        target = res.final(strip_host(m.group(0)))
        return SITE + target if target else m.group(0)

    html = re.sub(HOST_RE + r"(?:/[^\s\"'<>)\\]*)?", fix_abs, html)
    return html


# ───────────────────────── Markdown 殘留 ─────────────────────────

MD_BOLD = re.compile(r"\*\*([^*\n<>]{1,200}?)\*\*")


def fix_markdown_bold(html: str) -> str:
    """文章裡外露的 **粗體**：畫面上改 <strong>，結構化資料裡去掉星號"""
    parts = re.split(r"(<script\b.*?</script>|<style\b.*?</style>)", html, flags=re.S | re.I)
    out = []
    for part in parts:
        if part.lower().startswith("<script") and "ld+json" in part:
            out.append(MD_BOLD.sub(r"\1", part))
        elif part.lower().startswith(("<script", "<style")):
            out.append(part)
        else:
            out.append(MD_BOLD.sub(r"<strong>\1</strong>", part))
    return "".join(out)


def visible_md_bold(html: str) -> int:
    t = re.sub(r"<(script|style)\b.*?</\1>", "", html, flags=re.S | re.I)
    return len(re.findall(r"\*\*[^*\n]{1,200}?\*\*", re.sub(r"<[^>]+>", "", t)))


# ───────────────────────── 延伸閱讀 ─────────────────────────

def page_title(html: str) -> str:
    m = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S | re.I)
    t = re.sub(r"<[^>]+>", "", m.group(1)) if m else ""
    t = N.fullwidth(re.sub(r"\s+", " ", t).strip())
    if not t:
        m = re.search(r"<title>(.*?)</title>", html, re.S | re.I)
        t = re.split(r"[｜|]", m.group(1))[0].strip() if m else ""
    return t


BADGE_TO_CAT = {
    "公共設施保留地": "cat-public-reserved", "公設保留地": "cat-public-reserved", "土地權利": "cat-land-rights", "土地買賣": "cat-land-trade",
    "道路": "cat-road-land", "容積": "cat-floor-area-ratio", "重劃": "cat-rezoning-land",
    "三七五": "cat-tenancy-375", "持份": "cat-co-ownership", "持分": "cat-co-ownership",
    "公同共有": "cat-joint-ownership", "祭祀": "cat-ancestral-land", "繼承": "cat-inheritance",
}


def categories(root: Path, live: set[str], res: Resolver) -> tuple[dict[str, list[str]], dict[str, str], dict[str, str]]:
    """分類 → 文章（依部落格首頁的順序）、分類 → 服務頁網址、分類 → 分類名"""
    idx = read(root, "blog/index.html")
    cats: dict[str, list[str]] = {}
    service: dict[str, str] = {}
    names: dict[str, str] = {}
    placed: set[str] = set()
    for m in re.finditer(r'<div class="bq-cat-card" id="(cat-[^"]+)">(.*?)(?=<div class="bq-cat-card"|\Z)', idx, re.S):
        cid, body = m.group(1), m.group(2)
        h2 = re.search(r"<h2>(.*?)</h2>", body)
        names[cid] = h2.group(1) if h2 else cid
        sv = re.search(r'href="([^"]+)" class="bq-cat-service-link"', body)
        if sv:
            service[cid] = res.final(sv.group(1) if sv.group(1).startswith("/") else "/blog/" + sv.group(1)) or ""
        lst = []
        for href in re.findall(r'<li><a href="([^"]+)"', body):
            path = href if href.startswith("/") else posixpath.normpath("/blog/" + href)
            t = res.final(path)
            rel = path_to_rel(t, res.files) if t else None
            if rel in live and rel.startswith("blog/articles/") and rel not in placed:
                lst.append(rel)
                placed.add(rel)
        cats[cid] = lst
    # 首頁沒列到的文章：用文章上的分類徽章歸類
    for rel in sorted(r for r in live if r.startswith("blog/articles/") and r not in placed):
        html = read(root, rel)
        b = re.search(r'class="art-cat-badge">([^<]*)', html)
        cid = next((c for k, c in BADGE_TO_CAT.items() if b and k in b.group(1)), None)
        if cid is None or cid not in cats:
            cid = max(cats, key=lambda c: len(cats[c]))
        cats[cid].append(rel)
        placed.add(rel)
    return cats, service, names


BLOG_TOP_N = 6  # 專欄首頁每個分類先列幾篇，其餘收在「看全部」裡（連結仍在 HTML 裡，爬蟲讀得到）


def blog_index_lists(html: str, cats: dict[str, list[str]], titles: dict[str, str]) -> str:
    """專欄首頁每個分類的文章清單與篇數，依實際可收錄文章重產（轉址頁不會留在清單裡）。"""
    def li(rel):
        return f'<li><a href="{clean_url(rel)}">{titles[rel]}</a></li>'

    def card(m):
        cid, body = m.group(1), m.group(2)
        lst = cats.get(cid)
        if lst is None:
            return m.group(0)
        top, rest = lst[:BLOG_TOP_N], lst[BLOG_TOP_N:]
        new = '<ul class="bq-cat-articles">\n' + "\n".join("        " + li(r) for r in top) + "\n    </ul>"
        if rest:
            new += (f'\n    <details class="bq-cat-more"><summary>看全部 {len(lst)} 篇</summary>\n'
                    '    <ul class="bq-cat-articles">\n' + "\n".join("        " + li(r) for r in rest)
                    + "\n    </ul>\n    </details>")
        body = re.sub(r'<ul class="bq-cat-articles">.*?</ul>(?:\s*</details>)?(?=\s*(?:<a [^>]*class="bq-cat-service-link"|</div>))',
                      lambda _: new, body, count=1, flags=re.S)
        body = re.sub(r'(<p class="bq-cat-count">)\d+( 篇)', rf"\g<1>{len(lst)}\2", body, count=1)
        return f'<div class="bq-cat-card" id="{cid}">' + body
    return re.sub(r'<div class="bq-cat-card" id="(cat-[^"]+)">(.*?)(?=<div class="bq-cat-card"|<!-- bq:cat-grid end -->)',
                  card, html, flags=re.S)


SVC_TOP_N = 12  # 服務頁「相關專業文章」列幾篇（依專欄分類順序，去重；標題用文章現在的標題）


def svc_articles(rel: str, html: str, cats, service, titles) -> str:
    """服務頁的相關文章區：由專欄分類產生（2026-12-23 起；舊的是手寫的農場式標題且有重複）。"""
    url = "/" + rel[:-5]
    cids = [c for c in cats if service.get(c) == url]
    if not cids:
        return html
    picks: list[str] = []
    for c in cids:
        for a in cats[c]:
            if a not in picks:
                picks.append(a)
    total = len(picks)
    cards = "".join(
        f'\n    <a href="{clean_url(a)}" class="bq-related-article">\n      <h4>{titles[a]}</h4>\n    </a>'
        for a in picks[:SVC_TOP_N])
    pat = re.compile(r'(<div style="display:grid;grid-template-columns:repeat\(auto-fit,minmax\(280px,1fr\)\);[^"]*">)(.*?)(\n    </div>\n    <div style="text-align:center;margin-top:3rem;">)', re.S)
    if not pat.search(html):
        return html
    html = pat.sub(lambda m: m.group(1) + cards + m.group(3), html, count=1)
    html = re.sub(r"本站整理的 \d+ 篇專業文章", f"本站整理的 {total} 篇專業文章", html, count=1)
    return html


def bigrams(s: str) -> set[str]:
    s = re.sub(r"[\s\W_]+", "", s)
    return {s[i: i + 2] for i in range(len(s) - 1)}


def related_for(cats, titles) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    allarts = [a for lst in cats.values() for a in lst]
    grams = {a: bigrams(titles[a]) for a in allarts}
    for cid, lst in cats.items():
        n = len(lst)
        for i, a in enumerate(lst):
            picks: list[str] = []
            for d in (-2, -1, 1, 2):
                if n > 1:
                    b = lst[(i + d) % n]
                    if b != a and b not in picks:
                        picks.append(b)
            scored = sorted(
                (b for b in allarts if b != a and b not in picks),
                key=lambda b: (-len(grams[a] & grams[b]) / (len(grams[a] | grams[b]) or 1), b),
            )
            picks += scored[:2]
            out[a] = picks
    return out


def related_block(picks: list[str], titles: dict[str, str], service_url: str, service_name: str) -> str:
    items = "\n".join(
        f'    <li style="margin:.45rem 0"><a href="{clean_url(p)}" style="color:inherit;text-decoration:underline;text-underline-offset:3px">{titles[p]}</a></li>'
        for p in picks
    )
    sv = ""
    if service_url:
        sv = (f'\n  <p style="margin:1.2rem 0 0"><a href="{service_url}" style="color:inherit;font-weight:600">'
              f'{service_name}：服務說明與委託流程 →</a></p>')
    return (
        f"{RELATED_START}\n"
        f'<section class="bq-related" aria-label="延伸閱讀" style="max-width:1140px;margin:0 auto;padding:2rem clamp(1rem,4vw,2.5rem) 3rem">\n'
        f'  <h2 style="font-family:\'Noto Serif TC\',serif;font-size:1.15rem;font-weight:700;margin:0 0 .8rem">延伸閱讀</h2>\n'
        f'  <ul style="list-style:none;padding:0;margin:0;line-height:1.8">\n{items}\n  </ul>{sv}\n'
        f"</section>\n{RELATED_END}\n"
    )


def put_related(html: str, block: str) -> str:
    html = re.sub(re.escape(RELATED_START) + r".*?" + re.escape(RELATED_END) + r"\n*", "", html, flags=re.S)
    i = html.find("<footer")
    if i < 0:
        i = html.rfind("</body>")
    return html[:i] + block + html[i:]


# ───────────────────────── 結構化資料 ─────────────────────────

def page_dates(html: str) -> tuple[str | None, str | None]:
    pub = re.search(r'"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})', html)
    mod = re.search(r'"dateModified"\s*:\s*"(\d{4}-\d{2}-\d{2})', html)
    return (pub.group(1) if pub else None, mod.group(1) if mod else None)


def fix_structured_data(rel: str, html: str, title: str) -> str:
    """自動文章：Article 補 dateModified（＝發布日，沒改過就不假裝改過）、補麵包屑"""
    def patch_article(m: re.Match) -> str:
        try:
            data = json.loads(m.group(1))
        except json.JSONDecodeError:
            return m.group(0)
        if data.get("@type") != "Article":
            return m.group(0)
        changed = False
        if "dateModified" not in data and data.get("datePublished"):
            data["dateModified"] = data["datePublished"]
            changed = True
        if "mainEntityOfPage" not in data:
            data["mainEntityOfPage"] = SITE + clean_url(rel)
            changed = True
        if not changed:
            return m.group(0)
        return '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=False) + "</script>"

    html = re.sub(r'<script type="application/ld\+json">(\{.*?\})</script>', patch_article, html, flags=re.S)
    if "BreadcrumbList" not in html:
        crumbs = {
            "@context": "https://schema.org", "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "首頁", "item": SITE + "/"},
                {"@type": "ListItem", "position": 2, "name": "知識專欄", "item": SITE + "/blog/"},
                {"@type": "ListItem", "position": 3, "name": title, "item": SITE + clean_url(rel)},
            ],
        }
        tag = '<script type="application/ld+json">' + json.dumps(crumbs, ensure_ascii=False) + "</script>\n"
        html = html.replace("</head>", tag + "</head>", 1)
    return html


# ───────────────────────── sitemap ─────────────────────────

def git_date(root: Path, rel: str) -> str | None:
    try:
        out = subprocess.run(
            ["git", "log", "-1", "--format=%cs", "--invert-grep", f"--grep={SEO_COMMIT_MARK}", "--", rel],
            cwd=root, capture_output=True, text=True, timeout=30,
        ).stdout.strip()
        return out or None
    except Exception:
        return None


def build_sitemap(root: Path, live: set[str]) -> str:
    def order(rel):
        if rel == "index.html":
            return (0, rel)
        if rel.startswith("pages/"):
            return (1, rel)
        if rel == "blog/index.html":
            return (2, rel)
        return (3, rel)

    rows = []
    for rel in sorted(live, key=order):
        html = read(root, rel)
        pub, mod = page_dates(html)
        last = mod or pub or git_date(root, rel)
        lm = f"\n    <lastmod>{last}</lastmod>" if last else ""
        rows.append(f"  <url>\n    <loc>{SITE}{clean_url(rel)}</loc>{lm}\n  </url>")
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            + "\n".join(rows) + "\n</urlset>\n")


# ───────────────────────── 主程式 ─────────────────────────

def build(root: Path = ROOT, verbose: bool = True) -> int:
    files = html_files(root)
    live, moved = classify(root, files)
    res = Resolver(files, live, moved)

    rules, problems = build_redirects(root, files, res)
    write_redirects(root, rules)

    titles = {rel: page_title(read(root, rel)) for rel in live}
    cats, service, names = categories(root, live, res)
    rel_map = related_for(cats, titles)
    cat_of = {a: c for c, lst in cats.items() for a in lst}

    changed = 0
    for rel in files:
        if rel in moved:
            continue  # 跳板頁不再被讀到（_redirects 先回 301），不動
        html = old = read(root, rel)
        html = rewrite_urls(rel, html, res)
        if rel in live:
            html = fix_markdown_bold(html)
        if rel == "blog/index.html":
            html = blog_index_lists(html, cats, titles)
        if rel.startswith("pages/") and rel in live:
            html = svc_articles(rel, html, cats, service, titles)
        if rel in rel_map:
            c = cat_of[rel]
            html = put_related(html, related_block(rel_map[rel], titles, service.get(c, ""),
                                                   {"cat-road-land": "道路用地收購與買賣"}.get(c, names.get(c, ""))))
            html = fix_structured_data(rel, html, titles[rel])
        if rel in live:
            pub, mod = page_dates(html)
            html = M.strip(html)  # 先拿掉計算機再整理版型，最後插回
            html = N.normalize(rel, html, cat=cat_of.get(rel), date_pub=pub, date_mod=mod or pub,
                                n_articles=sum(1 for x in live if x.startswith("blog/articles/")))
            html = M.put_mini(rel, html, cat_of.get(rel))
        if html != old:
            (root / rel).write_text(html, encoding="utf-8")
            changed += 1

    llms = root / "llms.txt"
    if llms.exists():
        txt = llms.read_text(encoding="utf-8")
        new = re.sub(HOST_RE + r"(?:/[^\s\"'<>)\]]*)?",
                     lambda m: SITE + (res.final(strip_host(m.group(0))) or strip_host(m.group(0))), txt)
        if new != txt:
            llms.write_text(new, encoding="utf-8")

    (root / "sitemap.xml").write_text(build_sitemap(root, live), encoding="utf-8")

    if verbose:
        print(f"HTML {len(files)}：可收錄 {len(live)}、轉址頁 {len(moved)}、其他 {len(files) - len(live) - len(moved)}")
        print(f"_redirects {len(rules)} 條；改寫 {changed} 個檔；sitemap {len(live)} 筆")
        for p in problems:
            print("  ⚠", p)
    return 0


if __name__ == "__main__":
    sys.exit(build())
