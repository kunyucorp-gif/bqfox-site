#!/usr/bin/env python3
"""最新消息（/news/）：把每日新聞稿組成頁面、重建列表頁、檢查稿件。

2026-12-23 寶璣定：網址 /news/、選單「最新消息」放在「聯絡我們」左邊、每天 5 篇、
來源以官方公告為主（中央機關＋六都地政局）、不經人工審查，自動檢查全過就上線。

用法：
  python3 scripts/news.py build 稿件.json [...]   組成 news/YYYYMMDD-slug.html
  python3 scripts/news.py check news/xxx.html [...] 檢查稿件（不過回 1）
  python3 scripts/news.py index                     重建 news/index.html
  python3 scripts/news.py selftest                  陽性對照：故意弄壞的稿件要被抓到

稿件 JSON 欄位：slug（英文小寫與連字號）、date（YYYY-MM-DD）、title、description、
topic（分類名稱，例：道路用地）、body（HTML 片段，見 NEWS_RULES）、sources（[{name,url}]）。
"""
from __future__ import annotations

import html as H
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from article_layout import NAV, MOB_MENU, SIDEBAR, FOOTER, MBAR, LAYOUT_MARK  # noqa: E402

NEWS = ROOT / "news"
SITE = "https://www.bqfox.com"
NEWS_MARK = "<!-- bq:news v1 -->"
REQUIRED = ["重點摘要", "一句話答案", "適合閱讀對象", "發生什麼事", "對地主有什麼影響", "地主可以怎麼做",
            "常見錯誤與風險", "常見問題", "結語", "參考資料"]
BANNED = ["保證", "第一品牌", "業界第一", "唯一", "最專業", "最好", "最佳", "穩賺", "趁現在", "本文由 AI", "人工智慧產生", "ChatGPT", "Claude"]
MIN_CHARS = 1500
MIN_LINKS = 5


def text_len(body: str) -> int:
    t = re.sub(r"<[^>]+>", "", body)
    return len(re.sub(r"\s", "", H.unescape(t)))


def internal_links(body: str) -> list[str]:
    out = []
    for x in re.findall(r'href="(/[^"#?]*)"', body):
        x = re.sub(r"\.html$", "", x)
        if x not in out:
            out.append(x)
    return out


def local_exists(path: str) -> bool:
    p = path.lstrip("/")
    if p == "" or p.endswith("/"):
        return (ROOT / p / "index.html").exists()
    return (ROOT / (p + ".html")).exists() or (ROOT / p / "index.html").exists() or (ROOT / p).is_file()


def problems_of(d: dict) -> list[str]:
    bad = []
    for k in ("slug", "date", "title", "description", "topic", "body", "sources"):
        if not d.get(k):
            bad.append(f"缺欄位 {k}")
    if bad:
        return bad
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+){1,8}", d["slug"]):
        bad.append("slug 要英文小寫加連字號")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d["date"]):
        bad.append("date 格式錯")
    if not (15 <= len(d["title"]) <= 60):
        bad.append(f"標題長度 {len(d['title'])}（要 15–60 字）")
    if not (60 <= len(d["description"]) <= 130):
        bad.append(f"摘要長度 {len(d['description'])}（要 60–130 字）")
    body = d["body"]
    for w in REQUIRED:
        if w not in body:
            bad.append(f"缺段落「{w}」")
    n = text_len(body)
    if n < MIN_CHARS:
        bad.append(f"字數 {n}（至少 {MIN_CHARS}）")
    whole = d["title"] + d["description"] + body
    for w in BANNED:
        if w in whole:
            bad.append(f"禁用詞「{w}」")
    if re.search(r"[\U0001F300-\U0001FAFF☀-➿]", whole):
        bad.append("有 emoji")
    links = internal_links(body)
    if len(links) < MIN_LINKS:
        bad.append(f"站內連結 {len(links)} 個（至少 {MIN_LINKS}）")
    for x in links:
        if not local_exists(x):
            bad.append(f"站內連結不存在 {x}")
    if re.search(r"<(script|style|iframe|form)\b", body, re.I):
        bad.append("內文不可有 script／style／iframe／form")
    if re.search(r'<h1\b', body, re.I):
        bad.append("內文不可有 h1")
    srcs = [s for s in d["sources"] if str(s.get("url", "")).startswith("https://")]
    if not srcs:
        bad.append("沒有官方出處網址")
    plain = H.unescape(body)
    for s in srcs:
        if H.unescape(s["url"]) not in plain:
            bad.append(f"參考資料沒列出出處 {s['url']}")
    if "案例" in body and "情境示意（假設）" not in body:
        bad.append("有案例但沒標「情境示意（假設）」")
    return bad


def page(d: dict) -> str:
    t = H.escape(d["title"])
    desc = H.escape(d["description"])
    rel = f"news/{d['date'].replace('-', '')}-{d['slug']}"
    url = f"{SITE}/{rel}"
    topic = H.escape(d["topic"])
    ld = {
        "@context": "https://schema.org", "@type": "NewsArticle", "headline": d["title"],
        "description": d["description"], "datePublished": d["date"], "dateModified": d["date"],
        "inLanguage": "zh-TW", "mainEntityOfPage": url,
        "author": {"@type": "Organization", "name": "寶璣建設有限公司", "url": SITE},
        "publisher": {"@type": "Organization", "name": "寶璣建設有限公司", "url": SITE},
        "isBasedOn": [s["url"] for s in d["sources"]],
    }
    n = text_len(d["body"])
    return f"""<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>{t}｜寶璣建設</title>
<meta name="description" content="{desc}">
<meta name="robots" content="index,follow">
<link rel="canonical" href="{url}">
<meta property="og:type" content="article">
<meta property="og:title" content="{t}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:locale" content="zh_TW">
<meta property="article:published_time" content="{d['date']}">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
<link rel="stylesheet" href="/assets/style.css">
<link rel="stylesheet" href="/assets/article.css">
</head>
<body>
{LAYOUT_MARK}
{NEWS_MARK}
{NAV.replace(' active"', '"')}
{MOB_MENU}
<header class="art-hero">
  <div class="wrap">
    <nav class="art-crumb" aria-label="麵包屑"><a href="/">首頁</a><span>›</span><a href="/news/">最新消息</a><span>›</span>{topic}</nav>
    <div class="art-meta"><span>寶璣建設編輯部</span><span class="bq-updated">發布 {d['date']}</span><span>{max(3, round(n / 500))} 分鐘閱讀</span><span class="art-cat-badge">{topic}</span></div>
    <h1>{t}</h1>
  </div>
</header>
<main class="art-layout" id="main">
  <div class="art-main">
    <article class="art-body">
{d['body'].strip()}
    </article>
  </div>
  {SIDEBAR}
</main>
<!-- bq:disclaimer start -->
<!-- bq:disclaimer end -->
{FOOTER}
{MBAR}
</body>
</html>
"""


def build(paths: list[str]) -> int:
    NEWS.mkdir(exist_ok=True)
    rc = 0
    for p in paths:
        d = json.loads(Path(p).read_text(encoding="utf-8"))
        bad = problems_of(d)
        if bad:
            print(f"✗ {p}：" + "；".join(bad))
            rc = 1
            continue
        out = NEWS / f"{d['date'].replace('-', '')}-{d['slug']}.html"
        if out.exists():
            print(f"✗ {p}：{out.name} 已存在")
            rc = 1
            continue
        out.write_text(page(d), encoding="utf-8")
        meta = NEWS / "_meta.json"
        m = json.loads(meta.read_text(encoding="utf-8")) if meta.exists() else {}
        m[out.stem] = {"title": d["title"], "date": d["date"], "topic": d["topic"], "description": d["description"],
                       "sources": d["sources"]}
        meta.write_text(json.dumps(m, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"✓ {out.relative_to(ROOT)}（{text_len(d['body'])} 字）")
    return rc


def index() -> int:
    meta = NEWS / "_meta.json"
    m = json.loads(meta.read_text(encoding="utf-8")) if meta.exists() else {}
    items = sorted(((v["date"], k, v) for k, v in m.items() if (NEWS / f"{k}.html").exists()), reverse=True)
    groups: dict[str, list] = {}
    for date, k, v in items:
        groups.setdefault(date, []).append((k, v))
    blocks = []
    for date, lst in groups.items():
        lis = "\n".join(
            f'      <li><a href="/news/{k}"><span class="bq-news-tag">{H.escape(v["topic"])}</span>'
            f'<strong>{H.escape(v["title"])}</strong><span class="bq-news-desc">{H.escape(v["description"])}</span></a></li>'
            for k, v in lst)
        blocks.append(f'    <section class="bq-news-day"><h2>{date}</h2>\n    <ul class="bq-news-list">\n{lis}\n    </ul></section>')
    body = "\n".join(blocks) or '    <p class="bq-news-empty">第一批新聞整理中。</p>'
    import datetime as _dt
    last = items[0][0] if items else _dt.date.today().isoformat()
    ld = {"@context": "https://schema.org", "@type": "CollectionPage", "name": "最新消息：不動產與土地新制",
          "url": f"{SITE}/news/", "dateModified": last}
    html = f"""<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>最新消息：土地徵收、都市計畫、土地稅與地政新制｜寶璣建設</title>
<meta name="description" content="每天整理內政部、財政部、立法院與六都地政局的最新公告：土地徵收與補償、都市計畫變更、重劃、土地稅與地政新制，說明對地主有什麼影響、可以怎麼做，每則附官方出處。">
<meta name="robots" content="index,follow">
<link rel="canonical" href="{SITE}/news/">
<meta property="og:type" content="website">
<meta property="og:title" content="最新消息：土地徵收、都市計畫、土地稅與地政新制">
<meta property="og:locale" content="zh_TW">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
<link rel="stylesheet" href="/assets/style.css">
<link rel="stylesheet" href="/assets/article.css">
</head>
<body>
{NEWS_MARK}
{NAV.replace(' active"', '"')}
{MOB_MENU}
<header class="art-hero bq-news-hero">
  <div class="wrap">
    <nav class="art-crumb" aria-label="麵包屑"><a href="/">首頁</a><span>›</span>最新消息</nav>
    <h1>最新消息</h1>
    <p>每天整理中央機關與六都地政局的不動產公告，說明對地主的影響與可以怎麼做；每則都附官方出處。常年的觀念與做法，請看<a href="/blog/">土地知識專欄</a>。</p>
  </div>
</header>
<main class="bq-news-main" id="main">
{body}
</main>
{FOOTER}
{MBAR}
</body>
</html>
"""
    (NEWS / "index.html").write_text(html, encoding="utf-8")
    print(f"news/index.html：{len(items)} 則")
    return 0


def check(paths: list[str]) -> int:
    rc = 0
    for p in paths:
        s = Path(p).read_text(encoding="utf-8")
        body = s[s.find('<article class="art-body">'): s.find("</article>")]
        title = re.search(r"<h1>(.*?)</h1>", s, re.S).group(1)
        desc = re.search(r'<meta name="description" content="([^"]*)"', s).group(1)
        srcs = [{"url": u} for u in json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', s, re.S).group(1)).get("isBasedOn", [])]
        d = {"slug": "x-y", "date": "2026-01-01", "title": H.unescape(title), "description": H.unescape(desc),
             "topic": "x", "body": body, "sources": srcs}
        bad = problems_of(d)
        print(("✗ " if bad else "✓ ") + p + ("：" + "；".join(bad) if bad else ""))
        rc |= bool(bad)
    return rc


def selftest() -> int:
    good_body = ("<div class=\"bq-summary\"><h2>重點摘要</h2><p><strong>一句話答案：</strong>x</p>"
                 "<p class=\"bq-who\"><strong>適合閱讀對象：</strong>x</p></div>"
                 "<h2>發生什麼事？</h2><h2>對地主有什麼影響？</h2><h2>地主可以怎麼做？</h2>"
                 "<h2>常見錯誤與風險</h2><h2>常見問題</h2><h2>結語</h2><h2>參考資料</h2>"
                 "<a href=\"/pages/road-land\">a</a><a href=\"/pages/co-ownership\">b</a><a href=\"/blog/\">c</a>"
                 "<a href=\"/tools/\">d</a><a href=\"/blog/articles/what-is-road-land-complete\">e</a>"
                 "<a href=\"https://www.moi.gov.tw/x\">內政部</a>" + "字" * 1600)
    good = {"slug": "test-news", "date": "2026-12-23", "title": "測試新聞標題：道路用地徵收補償新制說明",
            "description": "測" * 80, "topic": "道路用地", "body": good_body,
            "sources": [{"name": "內政部", "url": "https://www.moi.gov.tw/x"}]}
    cases = {
        "正常稿件應通過": (good, False),
        "缺參考資料": ({**good, "body": good_body.replace("參考資料", "")}, True),
        "字數不足": ({**good, "body": good_body.replace("字" * 1600, "")}, True),
        "連結不足": ({**good, "body": good_body.replace('<a href="/tools/">d</a>', "")}, True),
        "壞連結": ({**good, "body": good_body.replace("/tools/", "/no-such-page-x")}, True),
        "禁用詞": ({**good, "title": good["title"] + "保證"}, True),
        "出處沒列": ({**good, "sources": [{"url": "https://www.mof.gov.tw/y"}]}, True),
        "出處網址含 &amp; 應通過": ({**good, "body": good_body.replace("https://www.moi.gov.tw/x", "https://www.moi.gov.tw/x?a=1&amp;b=2"),
                                  "sources": [{"url": "https://www.moi.gov.tw/x?a=1&b=2"}]}, False),
        "有 script": ({**good, "body": good_body + "<script>x</script>"}, True),
    }
    ok = True
    for name, (d, want_bad) in cases.items():
        got = bool(problems_of(d))
        mark = "✓" if got == want_bad else "✗"
        ok &= got == want_bad
        print(f"  {mark} {name}")
    print("陽性對照全部通過" if ok else "陽性對照失敗")
    return 0 if ok else 2


if __name__ == "__main__":
    cmd, args = (sys.argv[1], sys.argv[2:]) if len(sys.argv) > 1 else ("", [])
    sys.exit({"build": lambda: build(args), "index": index, "check": lambda: check(args),
              "selftest": selftest}.get(cmd, lambda: (print(__doc__), 2)[1])())
