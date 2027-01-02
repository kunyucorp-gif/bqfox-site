#!/usr/bin/env node
// 文章內精簡計算機測試：node scripts/test_mini_calc.mjs
// 對照「依條文手算」的答案，並檢查每篇文章頁的欄位名稱、相依 JS 都對得上。
// 離開碼：0 全過／1 有不符／2 陽性對照沒抓到（測試本身壞了）
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const M = require(path.join(root, "assets/calc/mini.js"));
const N = NaN;
const sh = { num: N, den: N };

// [名稱, 種類, 輸入, {欄位: 預期}]
const cases = [
  ["持分 1/4 × 200 平方公尺 × 30,000", "share", { area: 200, num: 1, den: 4, price: 30000 }, { own: 50, value: 1_500_000 }],
  ["單獨所有、沒填現值", "share", { area: 330.58, ...sh, price: N }, { own: 330.58, value: null }],
  ["道路用地 100 平方公尺、1/2、5 萬：捐地 16%、稅率 20%", "road", { area: 100, num: 1, den: 2, price: 50000, rate: 20 }, { value: 2_500_000, deduction: 400_000, save: 80_000 }],
  ["容積移轉 100 ×（4 萬÷8 萬）× 200%", "fat", { area: 100, vSend: 40000, vRecv: 80000, recvFar: 200 }, { moved: 100 }],
  ["甲建 300 平方公尺 60%／240%", "far", { area: 300, bcr: 60, far: 240 }, { build: 180, floor: 720, open: 120 }],
  // 申報 300 萬、前次 100 萬 × 120% ＝ 120 萬，漲價 180 萬 ＝ 1.5 倍 ⇒ 180 萬×30%－120 萬×10% ＝ 42 萬
  ["土增稅第 2 級", "lit", { area: 100, ...sh, price: 30000, prev: 10000, cpi: 120, years: 5 }, { tax: 420_000 }],
  // 漲價 200 萬 ＝ 2 倍 ⇒ 200 萬×40%－100 萬×30% ＝ 50 萬
  ["土增稅第 3 級、物價指數空白", "lit", { area: 100, ...sh, price: 30000, prev: 10000, cpi: N, years: N }, { tax: 500_000 }],
  ["三七五補償 (900 萬－150 萬)÷3＋10 萬＋5 萬", "comp375", { value: 9_000_000, tax: 1_500_000, improve: 100_000, crop: 50_000 }, { third: 2_500_000, total: 2_650_000 }],
  ["三七五地租 8,000 公斤", "rent375", { yield: 8000, rent: 3500 }, { cap: 3000 }],
  ["重劃留空白：45% 負擔", "rezone", { area: 1000, ...sh, mode: "rezoning", pct: N }, { back: 550 }],
  ["重劃自填 40%、持分 1/2", "rezone", { area: 1000, num: 1, den: 2, mode: "rezoning", pct: 40 }, { back: 300 }],
  ["區段徵收留空白：50%", "rezone", { area: 1000, ...sh, mode: "expropriation", pct: N }, { back: 500 }],
  ["區段徵收自填 43%", "rezone", { area: 1000, ...sh, mode: "expropriation", pct: 43 }, { back: 430 }],
  ["配偶＋3 子女：各 1/4", "heir", { spouse: "1", order: "1", count: 3, area: 400 }, { spouse: [1, 4], each: [1, 4] }],
  ["無配偶 3 子女：各 1/3", "heir", { spouse: "0", order: "1", count: 3, area: N }, { each: [1, 3] }],
  ["配偶＋父母 2 人：1/2、各 1/4", "heir", { spouse: "1", order: "2", count: 2, area: N }, { spouse: [1, 2], each: [1, 4] }],
  ["配偶＋兄弟姊妹 3 人：1/2、各 1/6", "heir", { spouse: "1", order: "3", count: 3, area: N }, { spouse: [1, 2], each: [1, 6] }],
  ["配偶＋祖父母 2 人：2/3、各 1/6", "heir", { spouse: "1", order: "4", count: 2, area: N }, { spouse: [2, 3], each: [1, 6] }],
  ["只有配偶：全部", "heir", { spouse: "1", order: "0", count: N, area: N }, { spouse: [1, 1] }],
  ["5 人中 3 人、持分 3/5：通過", "vote", { total: 5, agree: 3, num: 3, den: 5 }, { pass: true }],
  ["4 人中 2 人（剛好一半）、持分 3/5：不通過", "vote", { total: 4, agree: 2, num: 3, den: 5 }, { pass: false }],
  ["人數過半、持分剛好 1/2：不通過", "vote", { total: 3, agree: 2, num: 1, den: 2 }, { pass: false }],
  ["1 人、持分剛好 2/3：不通過", "vote", { total: 5, agree: 1, num: 2, den: 3 }, { pass: false }],
  ["1 人、持分 67/100：通過（不計人數）", "vote", { total: 5, agree: 1, num: 67, den: 100 }, { pass: true }],
  ["占用 50 平方公尺 × 2 萬 × 5% × 3 年", "use", { area: 50, price: 20000, rate: 5, years: 3, ...sh }, { perYear: 50_000, total: 150_000 }],
  ["占用 8 年只算 5 年、持分 1/2", "use", { area: 50, price: 20000, rate: 5, years: 8, num: 1, den: 2 }, { years: 5, total: 125_000 }],
  ["耕地 5,000 平方公尺分 2 份：剛好 0.25 公頃", "farm", { area: 5000, people: 2 }, { pass: true, max: 2 }],
  ["耕地 4,999 平方公尺分 2 份：不足", "farm", { area: 4999, people: 2 }, { pass: false, max: 1 }],
  // 116 年：5,000 萬－1,492 萬－553 萬－56 萬×2－138 萬 ＝ 2,705 萬 × 10%
  ["遺產 5,000 萬、配偶＋2 子女（116 年）", "estate", { year: "116", gross: 50_000_000, spouse: "1", kids: 2 }, { tax: 2_705_000 }],
  // 116 年：100 × 5 萬 ＝ 500 萬－273 萬 ＝ 227 萬 × 10%
  ["贈與土地 500 萬（116 年）", "gift", { year: "116", area: 100, ...sh, price: 50000 }, { value: 5_000_000, tax: 227_000 }],
  // 100 × 5 萬 × 80% ＝ 400 萬；起點 200 萬 ⇒ 200 萬×1% ＋ 200 萬×1.5% ＝ 5 萬
  ["地價稅課稅地價 400 萬、起點 200 萬", "lvt", { area: 100, ...sh, price: 50000, start: 2_000_000 }, { value: 4_000_000, tax: 50_000 }],
  // 120 × 1/4 × 20 萬 ＝ 600 萬
  ["標購：道路乙案 35 年 30%", "tender", { land: "road", area: 120, num: 1, den: 4, price: 200000, years: 35 }, { rate: 30, total: 1_800_000 }],
  ["標購：道路乙案未滿 15 年 15%", "tender", { land: "road", area: 120, num: 1, den: 4, price: 200000, years: 14.9 }, { rate: 15, total: 900_000 }],
  ["標購：剛好 15 年 17%", "tender", { land: "road", area: 100, ...sh, price: 1000, years: 15 }, { rate: 17, total: 17_000 }],
  ["標購：水利 20 年 19%", "tender", { land: "water", area: 100, ...sh, price: 1000, years: 20 }, { rate: 19, total: 19_000 }],
  ["標購：公園 25 年 27%", "tender", { land: "park", area: 100, ...sh, price: 1000, years: 25 }, { rate: 27, total: 27_000 }],
  ["標購：公園 30 年 31%", "tender", { land: "park", area: 100, ...sh, price: 1000, years: 30 }, { rate: 31, total: 31_000 }],
  ["標購：甲案不看年數 30%", "tender", { land: "whole", area: 100, ...sh, price: 1000, years: N }, { rate: 30, total: 30_000 }],
];
const errors = [
  ["標購年數空白", "tender", { land: "road", area: 1, ...sh, price: 1, years: N }],
  ["面積空白", "share", { area: N, ...sh, price: N }], ["持分分子大於分母", "share", { area: 1, num: 3, den: 2, price: N }], ["持分只填一半", "share", { area: 1, num: 1, den: N, price: N }],
  ["建蔽率超過 100", "far", { area: 1, bcr: 101, far: 200 }], ["增值稅大於現值", "comp375", { value: 1, tax: 2, improve: N, crop: N }], ["負擔比率 100", "rezone", { area: 1, ...sh, mode: "rezoning", pct: 100 }],
  ["父母 3 人", "heir", { spouse: "1", order: "2", count: 3, area: N }], ["沒有任何繼承人", "heir", { spouse: "0", order: "0", count: N, area: N }], ["同意人數大於總數", "vote", { total: 2, agree: 3, num: 1, den: 2 }],
  ["年息 11%", "use", { area: 1, price: 1, rate: 11, years: 1, ...sh }], ["份數不是整數", "farm", { area: 1, people: 1.5 }], ["遺產空白", "estate", { year: "116", gross: N, spouse: "1", kids: N }],
  ["起點地價空白", "lvt", { area: 1, ...sh, price: 1, start: N }], ["容積率空白", "fat", { area: 1, vSend: 1, vRecv: 1, recvFar: N }], ["前次現值空白", "lit", { area: 1, ...sh, price: 1, prev: N, cpi: N, years: N }],
  ["收穫量空白", "rent375", { yield: N, rent: N }], ["現值空白", "road", { area: 1, ...sh, price: N, rate: 20 }], ["現值空白", "gift", { year: "116", area: 1, ...sh, price: N }],
];
const same = (a, b) => (Array.isArray(b) ? Array.isArray(a) && a[0] * b[1] === a[1] * b[0] : typeof b === "number" ? Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)) : a === b);
function run(list) {
  const bad = [];
  for (const [name, kind, input, want] of list) {
    const r = M[kind](input);
    if (!r.ok) { bad.push(`${name}：回錯誤 ${r.errors}`); continue; }
    for (const k of Object.keys(want)) if (!same(r[k], want[k])) bad.push(`${name}：${k} 得 ${r[k]}，應為 ${want[k]}`);
    if (!r.totalLabel || (r.totalText === undefined && !(r.total >= 0)) || /NaN|undefined/.test(JSON.stringify(r))) bad.push(`${name}：輸出有缺`);
  }
  return bad;
}
// 陽性對照：把每一題的預期值改錯，都要抓到
for (const [name, kind, input, want] of cases) {
  const k = Object.keys(want).find((x) => want[x] !== null), v = want[k];
  const wrong = { [k]: Array.isArray(v) ? [v[0], v[1] + 1] : typeof v === "boolean" ? !v : v + 1 };
  if (!run([[name, kind, input, wrong]]).length) { console.error(`陽性對照沒抓到：${name}`); process.exit(2); }
}
const fails = run(cases);
for (const [name, kind, input] of errors) if (M[kind](input).ok) fails.push(`${kind} ${name}：應該擋下卻算出結果`);
const covered = new Set(cases.map((c) => c[1]));
for (const k of Object.keys(M)) if (!covered.has(k)) fails.push(`${k} 沒有測試案例`);

// 頁面：表單欄位要和測試輸入的欄位一致，相依 JS 要存在而且順序在 mini.js 前
const DEPS = { road: ["estate-gift-tax", "land-increment-tax", "road-land-tax"], fat: ["floor-area-transfer"], lit: ["land-increment-tax"], estate: ["estate-gift-tax"], gift: ["estate-gift-tax"], lvt: ["land-value-tax"] };
const dir = path.join(root, "blog/articles");
let pages = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".html"))) {
  const m = fs.readFileSync(path.join(dir, f), "utf8").match(/<!-- bq:mini start -->[\s\S]*?<!-- bq:mini end -->/);
  if (!m) continue;
  pages++;
  const kind = m[0].match(/data-bq-calc="mini-(\w+)"/)[1];
  const names = [...m[0].matchAll(/<(?:input|select)[^>]* name="(\w+)"/g)].map((x) => x[1]).sort().join();
  const want = Object.keys(cases.find((c) => c[1] === kind)[2]).sort().join();
  if (names !== want) fails.push(`${f}：欄位 ${names}，計算要的是 ${want}`);
  const js = [...m[0].matchAll(/src="\/assets\/calc\/([\w-]+)\.js"/g)].map((x) => x[1]).join();
  if (js !== ["bq-calc-core", ...(DEPS[kind] || []), "mini"].join()) fails.push(`${f}：載入的 JS 不對（${js}）`);
  if (/\{\w*\}/.test(m[0])) fails.push(`${f}：有沒填的樣板欄位`);
}
if (pages < 300) fails.push(`只有 ${pages} 篇有精簡計算機（母體不足 300，檢查不可信）`);
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
console.log(`精簡計算機：${cases.length} 題、${errors.length} 個擋錯、${pages} 頁全過；陽性對照 ${cases.length} 題都抓得到`);
