#!/usr/bin/env node
// 道路用地自我判斷工具測試：node scripts/test_road_land_check.mjs
// 直接載入網頁用的同一份邏輯（assets/calc/road-land-check.js）：
//   1. 答案 → 類型的對照案例（含判斷順序的邊界）
//   2. 每一型的欄位齊全、延伸閱讀連到存在且不是轉址頁的專文
//   3. 地價稅三條原文與 tools/road-land-check/index.html 的「法規提醒」逐字一致
//   4. 畫面常見問題與 FAQPage 結構化資料逐字一致
//   5. 程式不送出資料（沒有 fetch／XMLHttpRequest／sendBeacon／storage）
// 陽性對照：把來源檔故意改壞，確認上面的檢查抓得到。
// 離開碼：0 全過／1 有案例不符／2 陽性對照沒抓到（測試本身壞了）
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC_PATH = path.join(root, "assets/calc/road-land-check.js");
const PAGE_PATH = path.join(root, "tools/road-land-check/index.html");
const core = require(path.join(root, "assets/calc/bq-calc-core.js"));
const SRC = fs.readFileSync(SRC_PATH, "utf8");
const PAGE = fs.readFileSync(PAGE_PATH, "utf8");

function load(src) {
  const m = { exports: {} };
  const req = (p) => (p === "./bq-calc-core.js" ? core : require(p));
  new Function("module", "exports", "require", src)(m, m.exports, req);
  return m.exports;
}

// 答案沒填的題目一律視為「還不知道」
const CASES = [
  ["全部沒填 ⇒ 判斷不出", {}, "unknown"],
  ["道路用地＋私人＋空地 ⇒ 第 1 型", { zone: "road", owner: "private", site: "vacant" }, "reserved"],
  ["道路用地＋私人＋只有幾戶通行 ⇒ 第 1 型", { zone: "road", owner: "private", site: "few" }, "reserved"],
  ["道路用地＋現況不知道 ⇒ 第 1 型（附提醒）", { zone: "road", owner: "private" }, "reserved"],
  ["道路用地＋已鋪成道路公眾通行 ⇒ 第 2 型", { zone: "road", owner: "private", site: "public" }, "opened"],
  ["道路用地＋公眾通行＋符合 400 號 ⇒ 仍是第 2 型（分區優先）", { zone: "road", owner: "private", site: "public", pub400: "yes" }, "opened"],
  ["道路用地但謄本是政府 ⇒ 政府已取得", { zone: "road", owner: "gov", site: "public" }, "gov"],
  ["交通用地 ⇒ 第 4 型", { zone: "traffic", owner: "private", site: "public" }, "nonurban"],
  ["交通用地但謄本是政府 ⇒ 政府已取得", { zone: "traffic", owner: "gov" }, "gov"],
  ["其他分區＋建照圖說上的通路 ⇒ 第 5 型", { zone: "other", owner: "private", site: "few", plan: "yes" }, "private"],
  ["私設通路優先於現有巷道認定", { zone: "other", owner: "private", site: "few", plan: "yes", lane: "yes" }, "private"],
  ["其他分區＋基地內退縮 ⇒ 第 6 型", { zone: "other", owner: "private", setback: "back" }, "setback"],
  ["分區不知道＋依建築線退讓 ⇒ 第 6 型", { zone: "unknown", setback: "yield" }, "setback"],
  ["其他分區＋公眾通行＋符合 400 號 ⇒ 第 3 型", { zone: "other", owner: "private", site: "public", pub400: "yes" }, "existing"],
  ["既成道路＋也是現有巷道 ⇒ 第 3 型", { zone: "other", owner: "private", site: "public", pub400: "yes", lane: "yes" }, "existing"],
  ["公眾通行但 400 號不知道＋現有巷道 ⇒ 第 7 型", { zone: "other", owner: "private", site: "public", pub400: "unknown", lane: "yes" }, "lane"],
  ["400 號「是」但現場只有幾戶 ⇒ 不算既成道路，看現有巷道", { zone: "other", owner: "private", site: "few", pub400: "yes", lane: "yes" }, "lane"],
  ["現有巷道 ⇒ 第 7 型", { zone: "other", owner: "private", site: "few", lane: "yes" }, "lane"],
  ["公眾通行但 400 號不符合、也不是現有巷道 ⇒ 判斷不出", { zone: "other", owner: "private", site: "public", pub400: "no", lane: "no" }, "unknown"],
  ["其他分區、什麼都沒有 ⇒ 判斷不出", { zone: "other", owner: "private", site: "vacant", pub400: "no", lane: "no", plan: "no", setback: "none" }, "unknown"],
  ["不合法的選項值視為不知道", { zone: "道路", owner: "x" }, "unknown"],
];

const CAVEAT_CASES = [
  ["分區不知道 ⇒ 提醒可能改成第 1、2 型", { zone: "unknown", owner: "private", site: "public", pub400: "yes" }, "第 1 型或第 2 型"],
  ["所有權不知道 ⇒ 提醒調謄本", { zone: "road" }, "所有權人還沒確認"],
  ["每個結果都有「以主管機關認定為準」", { zone: "traffic", owner: "private" }, "以主管機關認定為準"],
];

const FIELDS = ["no", "name", "summary", "sell", "acquire", "tax"];
const LAW_KEYS = ["r9", "r11", "t19"];

function isLiveArticle(slug) {
  const f = path.join(root, "blog/articles", slug + ".html");
  if (!fs.existsSync(f)) return false;
  return !/http-equiv="refresh"/i.test(fs.readFileSync(f, "utf8"));
}

function faqPairs(page) {
  const a = page.indexOf('<h2 id="faq">'), b = page.indexOf("<h2", a + 5);
  const sec = page.slice(a, b);
  const strip = (s) => s.replace(/<[^>]+>/g, "");
  const vis = [...sec.matchAll(/<h3>(.*?)<\/h3>\s*<p>(.*?)<\/p>/gs)].map((m) => [strip(m[1]), strip(m[2])]);
  const lds = [...page.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  const faq = lds.find((x) => x["@type"] === "FAQPage");
  const ld = faq ? faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]) : [];
  return { vis, ld };
}

function runAll(src, page) {
  const fails = [];
  let n = 0;
  let M;
  try { M = load(src); } catch (e) { return { n: 1, fails: ["載入失敗：" + e.message] }; }
  for (const [name, inp, want] of CASES) {
    n++;
    const got = M.classify(inp).type;
    if (got !== want) fails.push(`判斷 ${name}：程式 ${got}，應為 ${want}`);
  }
  for (const [name, inp, needle] of CAVEAT_CASES) {
    n++;
    const c = M.classify(inp).caveats.join("");
    if (!c.includes(needle)) fails.push(`提醒 ${name}：沒有「${needle}」`);
  }
  for (const [id, t] of Object.entries(M.TYPES)) {
    for (const f of FIELDS) { n++; if (!t[f] || !String(t[f]).trim()) fails.push(`類型 ${id}：${f} 是空的`); }
    n++; if (!t.docs.length) fails.push(`類型 ${id}：沒有下一步文件`);
    n++; if (!t.articles.length) fails.push(`類型 ${id}：沒有延伸閱讀`);
    n++; if (!t.src.length) fails.push(`類型 ${id}：沒有記出處`);
    for (const k of t.laws) { n++; if (!LAW_KEYS.includes(k)) fails.push(`類型 ${id}：法條代號 ${k} 不存在`); }
    for (const [slug] of t.articles) { n++; if (!isLiveArticle(slug)) fails.push(`類型 ${id}：延伸閱讀 ${slug} 不存在或是轉址頁`); }
    const html = M.renderHTML({ info: t, reasons: ["r"], caveats: ["c"] });
    n++; if (!html.includes('href="/#bqv4-contact"')) fails.push(`類型 ${id}：結果卡片沒有「把結果帶來諮詢」`);
    n++; if (/<script/i.test(html)) fails.push(`類型 ${id}：結果卡片有 script`);
  }
  // 每一個判斷得出的類型都要有資料
  for (const [, inp] of CASES) { n++; const r = M.result(inp); if (!r.info) fails.push(`結果 ${r.type}：沒有對應的類型資料`); }
  // 法條原文：程式與頁面逐字一致
  for (const k of LAW_KEYS) {
    n++;
    const L = M.LAW[k];
    if (!L || !page.includes("「" + L.text + "」")) fails.push(`法條 ${k}：頁面沒有和程式逐字相同的原文`);
  }
  // FAQ 畫面與結構化資料逐字一致、6–8 題
  const { vis, ld } = faqPairs(page);
  n++; if (vis.length < 6 || vis.length > 8) fails.push(`常見問題 ${vis.length} 題（要 6–8 題）`);
  n++; if (JSON.stringify(vis) !== JSON.stringify(ld)) fails.push("常見問題：畫面與 FAQPage 不一致");
  // 不送出資料
  n++; if (/\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\.cookie/.test(src)) fails.push("程式有送出或保存資料的呼叫");
  // 頁面的延伸閱讀也要是活頁
  for (const m of page.matchAll(/href="\/blog\/articles\/([^"#]+)"/g)) { n++; if (!isLiveArticle(m[1])) fails.push(`頁面連結 ${m[1]} 不存在或是轉址頁`); }
  return { n, fails };
}

// ───── 陽性對照：故意改壞，必須抓得到 ─────
function mutate(name, s, a, b) {
  if (!s.includes(a)) { console.log(`✗ 陽性對照「${name}」的改壞字串找不到（測試本身壞了）`); process.exit(2); }
  return s.replace(a, b);
}
const sabotage = [
  ["拿掉「所有權是政府」那一關", runAll(mutate("gov", SRC, 'if (a.owner === "gov") {', 'if (false) {'), PAGE)],
  ["已開闢與未開闢對調", runAll(mutate("opened", SRC, 'if (a.site === "public") { type = "opened";', 'if (a.site !== "public") { type = "opened";'), PAGE)],
  ["既成道路不檢查 400 號要件", runAll(mutate("400", SRC, 'a.site === "public" && a.pub400 === "yes"', 'a.site === "public"'), PAGE)],
  ["減免規則第 9 條原文少一個字", runAll(mutate("r9", SRC, "經查明屬實者，在使用期間內", "經查明屬實者，使用期間內"), PAGE)],
  ["延伸閱讀改成轉址頁", runAll(mutate("slug", SRC, '["non-urban-transportation-land", "交通用地是什麼？"]', '["non-urban-road-land", "交通用地是什麼？"]'), PAGE)],
  ["FAQPage 少一題", runAll(SRC, PAGE.replace(/(\{"@type": "Question", "name": "這個工具會保存我的答案嗎？".*?\}\})/s, "").replace(/, \]/, "]"))],
  ["偷偷加上送出資料", runAll(SRC + '\nfetch("/x");', PAGE)],
];
console.log("陽性對照（故意弄壞，確認抓得到）：");
let missed = 0;
for (const [name, r] of sabotage) {
  const hit = r.fails.length > 0;
  if (!hit) missed++;
  console.log(`  ${hit ? "✓" : "✗"} ${name}（抓到 ${r.fails.length} 項）`);
}
if (missed) { console.log("✗ 陽性對照沒抓到（測試本身壞了）"); process.exit(2); }

const { n, fails } = runAll(SRC, PAGE);
for (const f of fails) console.log("  ✗", f);
console.log(fails.length ? `${fails.length}／${n} 項不符` : `全部通過（${n} 項檢查；判斷案例 ${CASES.length} 個）`);
process.exit(fails.length ? 1 : 0);
