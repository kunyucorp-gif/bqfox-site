#!/usr/bin/env node
// 道路用地買賣應備文件檢查表測試：node scripts/test_road_land_documents.mjs
// 測兩件事：(1) assets/calc/road-land-documents.js 的完成數、讀回存檔、切換情況；
//           (2) tools/road-land-documents/index.html 的勾選框都有 label、id 不重複、每組至少一項、
//               FAQPage 結構化資料與畫面上的常見問題逐字一致、參考資料有連到全國法規資料庫。
// 離開碼：0 全過／1 有案例不符／2 陽性對照沒抓到（測試本身壞了）
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RLD = require(path.join(root, "assets/calc/road-land-documents.js"));
const PAGE = readFileSync(path.join(root, "tools/road-land-documents/index.html"), "utf8");

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ───── (1) 邏輯 ─────
const ids = ["a", "b", "c", "d"];
const logicCases = (api) => [
  ["沒有勾 ⇒ 0／4、0%", api.progress({}, ids), { done: 0, total: 4, pct: 0 }],
  ["勾 1 項 ⇒ 1／4、25%", api.progress({ a: true }, ids), { done: 1, total: 4, pct: 25 }],
  ["勾 2 項（其中一項不在清單）⇒ 1／4", api.progress({ a: true, zz: true }, ids), { done: 1, total: 4, pct: 25 }],
  ["值不是 true 不算", api.progress({ a: "true", b: 1, c: true }, ids), { done: 1, total: 4, pct: 25 }],
  ["全部勾 ⇒ 100%", api.progress({ a: true, b: true, c: true, d: true }, ids), { done: 4, total: 4, pct: 100 }],
  ["2／3 ⇒ 66%（無條件捨去，不是 67）", api.progress({ a: true, b: true }, ["a", "b", "c"]), { done: 2, total: 3, pct: 66 }],
  ["1／3 ⇒ 33%", api.progress({ a: true }, ["a", "b", "c"]), { done: 1, total: 3, pct: 33 }],
  ["空清單 ⇒ 0／0、0%（不出現 NaN）", api.progress({ a: true }, []), { done: 0, total: 0, pct: 0 }],
  ["清單重複 id 只算一次", api.progress({ a: true }, ["a", "a", "b"]), { done: 1, total: 2, pct: 50 }],
  ["checked 是 null 也不壞", api.progress(null, ids), { done: 0, total: 4, pct: 0 }],
  ["各組完成數與全部", api.groupProgress({ a: true, c: true }, [{ id: "g1", items: ["a", "b"] }, { id: "g2", items: ["c", "d", "e"] }]),
    { g1: { done: 1, total: 2, pct: 50 }, g2: { done: 1, total: 3, pct: 33 }, all: { done: 2, total: 5, pct: 40 } }],
  ["讀回存檔：只留清單上的 id", api.parseSaved('["a","x","c"]', ids), { a: true, c: true }],
  ["讀回存檔：壞掉的 JSON ⇒ 空", api.parseSaved("{a:", ids), {}],
  ["讀回存檔：不是陣列 ⇒ 空", api.parseSaved('{"a":true}', ids), {}],
  ["讀回存檔：null 字串 ⇒ 空", api.parseSaved("null", ids), {}],
  ["讀回存檔：非字串元素丟掉", api.parseSaved('["a",1,null,{"b":1}]', ids), { a: true }],
  ["存檔只存打勾的、排序", api.serialize({ c: true, a: true, b: false }), '["a","c"]'],
  ["存檔再讀回一樣", api.parseSaved(api.serialize({ d: true, b: true }), ids), { b: true, d: true }],
  ["切換：全部", api.visibleGroups("all", ["seller", "buyer"]), ["seller", "buyer"]],
  ["切換：只看買方", api.visibleGroups("buyer", ["seller", "buyer"]), ["buyer"]],
  ["切換：不認得的值 ⇒ 全部", api.visibleGroups("hack", ["seller", "buyer"]), ["seller", "buyer"]],
  ["完成數文字", api.fmtCount({ done: 3, total: 11 }), "已勾 3／11 項"],
];
function runLogic(api) {
  const fails = [];
  const cases = logicCases(api);
  for (const [name, got, want] of cases) if (!same(got, want)) fails.push(`${name}：得到 ${JSON.stringify(got)}，應為 ${JSON.stringify(want)}`);
  return { n: cases.length, fails };
}

// ───── (2) 頁面 ─────
function decode(s) {
  return s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
function checkPage(html) {
  const fails = [];
  const boxes = [...html.matchAll(/<input type="checkbox" id="([^"]+)" data-doc>/g)].map((m) => m[1]);
  const labels = new Set([...html.matchAll(/<label for="([^"]+)">/g)].map((m) => m[1]));
  if (boxes.length < 30) fails.push(`勾選項目只有 ${boxes.length} 項（母體下限 30）`);
  const dup = boxes.filter((x, i) => boxes.indexOf(x) !== i);
  if (dup.length) fails.push("勾選框 id 重複：" + dup.join("、"));
  const noLabel = boxes.filter((x) => !labels.has(x));
  if (noLabel.length) fails.push("勾選框沒有 label：" + noLabel.join("、"));
  const items = [...html.matchAll(/<li class="rld-item">(.*?)<\/li>/gs)].map((m) => m[1]);
  for (const it of items) {
    const id = (it.match(/id="([^"]+)"/) || [])[1];
    for (const k of ["去哪裡申請", "為什麼需要", "備註"]) if (!it.includes(`<dt>${k}</dt><dd>`) || /<dt>[^<]+<\/dt><dd><\/dd>/.test(it)) { fails.push(`${id} 缺「${k}」或內容空白`); break; }
    if (!/出處：<a href="\/blog\/articles\/[^"]+">/.test(it)) fails.push(`${id} 沒有本站專文出處`);
  }
  const groups = [...html.matchAll(/<section class="rld-group" data-doc-group="([^"]+)"[^>]*>(.*?)<\/section>/gs)];
  const wantGroups = ["seller", "buyer", "inherit", "co", "use"];
  if (!same(groups.map((g) => g[1]), wantGroups)) fails.push("分組不是 " + wantGroups.join("、") + "：" + groups.map((g) => g[1]).join("、"));
  for (const g of groups) if (!/data-doc>/.test(g[2])) fails.push(`${g[1]} 組沒有勾選項目`);
  for (const v of ["all", ...wantGroups]) if (!html.includes(`name="doc-view" value="${v}"`)) fails.push(`切換選項缺 ${v}`);
  if (!html.includes("data-doc-print")) fails.push("沒有列印本頁按鈕");
  if (!/@media print\{[^]*\.art-body>\*:not\(\.rld-sheet\)\{display:none!important\}/.test(html)) fails.push("列印樣式沒有隱藏清單以外的內容");
  // FAQPage 與畫面逐字一致
  const ld = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  const faq = ld.find((x) => x["@type"] === "FAQPage");
  const sec = html.slice(html.indexOf('<h2 id="faq">'), html.indexOf("<h2", html.indexOf('<h2 id="faq">') + 5));
  const shown = [...sec.matchAll(/<h3>(.*?)<\/h3>\s*<p>(.*?)<\/p>/gs)].map((m) => [decode(m[1]), decode(m[2])]);
  const inLd = faq ? faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]) : [];
  if (shown.length < 5 || shown.length > 7) fails.push(`常見問題 ${shown.length} 題（要 5–7 題）`);
  if (!same(shown, inLd)) fails.push("FAQPage 結構化資料與畫面上的常見問題不一致");
  if (!/href="https:\/\/law\.moj\.gov\.tw\/LawClass\/LawAll\.aspx\?pcode=D0060001"/.test(html)) fails.push("參考資料沒有連到土地法");
  if ((html.match(/<table>/g) || []).length < 2) fails.push("對照表少於 2 張");
  if (!html.includes('<link rel="canonical" href="https://www.bqfox.com/tools/road-land-documents/">')) fails.push("canonical 不對");
  return { n: 12 + items.length, fails };
}

// ───── 陽性對照：故意弄壞，確認測試抓得到 ─────
const sabotage = [];
{ // 1. 完成率改四捨五入（2／3 會變 67）
  const bad = { ...RLD, progress: (c, l) => { const p = RLD.progress(c, l); return { ...p, pct: p.total ? Math.round((p.done * 100) / p.total) : 0 }; } };
  sabotage.push(["完成率改四捨五入", runLogic(bad).fails.length]);
}
{ // 2. 重複 id 重複計算
  const bad = { ...RLD, progress: (c, l) => { const done = l.filter((x) => c && c[x] === true).length; return { done, total: l.length, pct: l.length ? Math.floor((done * 100) / l.length) : 0 }; } };
  sabotage.push(["重複 id 重複計算", runLogic(bad).fails.length]);
}
{ // 3. 讀回存檔不檢查清單
  const bad = { ...RLD, parseSaved: (raw) => { try { const o = {}; for (const k of JSON.parse(raw)) o[k] = true; return o; } catch { return {}; } } };
  sabotage.push(["讀回存檔不過濾", runLogic(bad).fails.length]);
}
{ // 4. 故意給錯答案：把「1／4 ⇒ 25%」的期望值改成 26%，比對必須失敗
  const got = RLD.progress({ a: true }, ids), wrong = { done: 1, total: 4, pct: 26 };
  sabotage.push(["故意給錯答案（25% 寫成 26%）", same(got, wrong) ? 0 : 1]);
}
{ // 5. 頁面：複製一個勾選框（id 重複）
  const i = PAGE.indexOf('<li class="rld-item">'), j = PAGE.indexOf("</li>", i) + 5;
  sabotage.push(["勾選框 id 重複", checkPage(PAGE.slice(0, j) + PAGE.slice(i, j) + PAGE.slice(j)).fails.length]);
}
{ // 6. 頁面：拿掉一個 label 的 for
  sabotage.push(["勾選框沒有 label", checkPage(PAGE.replace('<label for="s-seal">', "<label>")).fails.length]);
}
{ // 7. 頁面：畫面 FAQ 改一個字
  const k = PAGE.indexOf("<p>", PAGE.indexOf('<h2 id="faq">'));
  sabotage.push(["FAQ 畫面與結構化資料不一致", checkPage(PAGE.slice(0, k + 3) + "【改】" + PAGE.slice(k + 3)).fails.length]);
}
const missed = sabotage.filter(([, k]) => !k);
console.log("陽性對照：" + sabotage.map(([s, k]) => `${s} 抓到 ${k} 項`).join("、"));
if (missed.length) { console.log("✗ 陽性對照沒抓到（測試本身壞了）：" + missed.map((m) => m[0]).join("、")); process.exit(2); }

const L = runLogic(RLD), P = checkPage(PAGE);
const fails = [...L.fails, ...P.fails];
for (const f of fails) console.log("  ✗", f);
console.log(fails.length ? `${fails.length} 項不符` : `全部通過（邏輯 ${L.n} 項、頁面 ${P.n} 項檢查）`);
process.exit(fails.length ? 1 : 0);
