#!/usr/bin/env node
// 道路用地節稅試算測試：node scripts/test_road_land_tax.mjs
// 直接載入網頁用的同一份邏輯（assets/calc/road-land-tax.js），對照手算答案。
// 手算依據（2026-12-31 核對全國法規資料庫）：
//   一、捐地：個人以非現金財產捐贈列報扣除金額之計算及認定標準第 2 條第 1 項第 1 款但書（公告土地現值 16%）、第 3 條；
//       少繳稅額＝扣除額 × 自選邊際稅率（所得稅法第 5 條第 2 項 5%／12%／20%／30%／40%）
//   二、遺產稅、贈與稅：財政部公告金額（115 年：遺產免稅額 1,333 萬、喪葬費 138 萬、配偶 553 萬、子女每人 56 萬、
//       級距 5,621 萬／1 億 1,242 萬；贈與免稅額 244 萬。116 年：遺產免稅額 1,492 萬、贈與免稅額 273 萬），
//       稅率 10%／15%／20%（遺產及贈與稅法第 13、19 條）；保留地依都市計畫法第 50 條之 1 不計入
//   三、土地增值稅：土地稅法第 33 條、施行細則第 53 條附件五（第 3 級：漲價 × 40% － 原地價 × 0.30）；保留地依第 39 條第 2 項免徵
// 離開碼：0 全過／1 有案例不符／2 陽性對照沒抓到（測試本身壞了）
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const C = require(path.join(root, "assets/calc/bq-calc-core.js"));
const EG = require(path.join(root, "assets/calc/estate-gift-tax.js"));
const LIT = require(path.join(root, "assets/calc/land-increment-tax.js"));
const R = require(path.join(root, "assets/calc/road-land-tax.js"));
const W = 10000;

// ───── 一、捐地綜所稅列舉扣除 [說明, 輸入, 期望扣除額, 期望少繳稅額] ─────
const donation = [
  ["無憑證：現值 1,000 萬 × 16% ＝ 160 萬；× 20% ＝ 32 萬", { value: 10_000_000, rate: 20 }, 1_600_000, 320_000],
  ["無憑證：現值 2,345,678 × 16% ＝ 375,308.48 ⇒ 375,308；× 12% ＝ 45,036.96 ⇒ 45,036", { value: 2_345_678, rate: 12 }, 375_308, 45_036],
  ["比例改 18%：現值 500 萬 ⇒ 90 萬；× 40% ＝ 36 萬", { value: 5_000_000, ratio: 18, rate: 40 }, 900_000, 360_000],
  ["比例欄空白 ⇒ 預設 16%：現值 300 萬 ⇒ 48 萬；× 5% ＝ 24,000", { value: 3_000_000, ratio: "", rate: 5 }, 480_000, 24_000],
  ["有實際取得成本憑證：成本 300 萬（不看現值）；× 30% ＝ 90 萬", { value: 10_000_000, hasProof: true, amount: 3_000_000, rate: 30 }, 3_000_000, 900_000],
  ["繼承取得、有完稅或免稅證明：當時課稅價值 800 萬；× 20% ＝ 160 萬", { value: 10_000_000, source: "inherit", hasProof: true, amount: 8_000_000, rate: 20 }, 8_000_000, 1_600_000],
  ["繼承取得、提不出證明 ⇒ 準用 16%：現值 1,000 萬 ⇒ 160 萬；× 12% ＝ 192,000", { value: 10_000_000, source: "inherit", rate: 12 }, 1_600_000, 192_000],
  ["千分位與全形輸入：「１,２００,０００」× 16% ＝ 192,000；× 5% ＝ 9,600", { value: "１,２００,０００", rate: "5" }, 192_000, 9_600],
];
const donationErrors = [
  ["稅率不是五級之一（15%）⇒ 擋下", { value: 10_000_000, rate: 15 }],
  ["沒填稅率 ⇒ 擋下", { value: 10_000_000 }],
  ["無憑證但沒填現值 ⇒ 擋下", { rate: 20 }],
  ["有憑證但沒填成本 ⇒ 擋下", { value: 10_000_000, hasProof: true, rate: 20 }],
  ["比例超過 100 ⇒ 擋下", { value: 10_000_000, ratio: 160, rate: 20 }],
];

// ───── 二、遺產稅、贈與稅 [說明, 輸入, 計入時稅額, 不計入時稅額, 差額] ─────
const estateGift = [
  // 115 年：扣除＋免稅＝1,333＋553＋56×2＋138＝2,136 萬；計入 4,000－2,136＝1,864 萬 ×10%；不計入 864 萬 ×10%
  ["115 年遺產：其他 3,000 萬＋保留地 1,000 萬、配偶＋子女 2 人", { kind: "estate", year: 115, other: 30_000_000, reserved: 10_000_000, spouse: true, descendants: 2 }, 1_864_000, 864_000, 1_000_000],
  // 116 年：免稅 1,492＋喪葬 138＝1,630 萬；計入 8,000－1,630＝6,370 萬：5,621 萬×10%＋749 萬×15%＝6,744,500；不計入 4,370 萬×10%
  ["116 年遺產：跨 15% 級距，其他 6,000 萬＋保留地 2,000 萬", { kind: "estate", year: 116, other: 60_000_000, reserved: 20_000_000 }, 6_744_500, 4_370_000, 2_374_500],
  // 115 年父母 1 人 138 萬：其他 1,000 萬、保留地 1,500 萬 ⇒ 計入 2,500－1,333－138－138＝891 萬；不計入 1,000－1,609 < 0 ⇒ 0
  ["115 年遺產：不計入後低於免稅額 ⇒ 0", { kind: "estate", year: 115, other: 10_000_000, reserved: 15_000_000, parents: 1 }, 891_000, 0, 891_000],
  // 115 年贈與免稅 244 萬：計入 500－244＝256 萬 ×10%；不計入 56 萬 ×10%
  ["115 年贈與直系血親：其他 300 萬＋保留地 200 萬", { kind: "gift", year: 115, other: 3_000_000, reserved: 2_000_000, relation: "lineal" }, 256_000, 56_000, 200_000],
  // 116 年贈與免稅 273 萬：計入 600－273＝327 萬 ×10%；不計入時其他贈與 0 ⇒ 0
  ["116 年贈與直系血親：只送保留地 600 萬", { kind: "gift", year: 116, other: 0, reserved: 6_000_000, relation: "lineal" }, 327_000, 0, 327_000],
  ["115 年贈與兄弟姊妹 ⇒ 不適用免徵，差額 0", { kind: "gift", year: 115, other: 3_000_000, reserved: 2_000_000, relation: "other" }, 256_000, 256_000, 0],
  ["115 年贈與配偶 ⇒ 本來就不計入，兩者都是 0", { kind: "gift", year: 115, other: 3_000_000, reserved: 2_000_000, relation: "spouse" }, 0, 0, 0],
];
const estateGiftErrors = [
  ["保留地價值 0 ⇒ 擋下", { kind: "estate", year: 115, other: 1_000_000, reserved: 0 }],
  ["其他遺產負數 ⇒ 擋下", { kind: "estate", year: 115, other: -1, reserved: 1_000_000 }],
];

// ───── 三、土地增值稅 [說明, 輸入, 一般情形稅額, 漲價總數額] ─────
const increment = [
  // 原地價 100 萬、物價 100、現值 300 萬 ⇒ 漲價 200 萬、倍數 200% ⇒ 第 3 級：200 萬×40%－100 萬×0.30＝50 萬
  ["第 3 級：300 萬／100 萬、持有 10 年", { declared: 3_000_000, previous: 1_000_000, cpi: 100, years: 10 }, 500_000, 2_000_000],
  // 原地價 100 萬 × 物價 120% ＝ 120 萬；現值 180 萬、減除費用 10 萬 ⇒ 漲價 50 萬 < 120 萬 ⇒ 第 1 級 20% ＝ 10 萬
  ["第 1 級：物價調整＋減除費用", { declared: 1_800_000, previous: 1_000_000, cpi: 120, deductions: 100_000, years: 5 }, 100_000, 500_000],
  // 原地價 100 萬、現值 350 萬 ⇒ 漲價 250 萬；持有 25 年減徵 20%：250 萬×(40%－20%×0.2)＝90 萬－100 萬×0.24＝66 萬
  ["第 3 級＋持有超過 20 年減徵", { declared: 3_500_000, previous: 1_000_000, cpi: 100, years: 25 }, 660_000, 2_500_000],
  ["沒有漲價 ⇒ 0", { declared: 900_000, previous: 1_000_000, cpi: 100 }, 0, -100_000],
];
const incrementErrors = [["原地價空白 ⇒ 擋下", { declared: 1_000_000, cpi: 100 }]];

// 每次都要出現的提醒（條文原文或重點）
const noteChecks = [
  ["捐地：提醒要和標準扣除比較", () => R.donation({ value: 1_000_000, rate: 20 }), "標準扣除"],
  ["捐地：對政府捐獻不受 20% 限制", () => R.donation({ value: 1_000_000, rate: 20 }), "不受綜合所得總額 20% 的限制"],
  ["土增稅：但書照條文原文", () => R.increment({ declared: 3_000_000, previous: 1_000_000, cpi: 100 }), "以該土地第一次免徵土地增值稅前之原規定地價或最近一次課徵土地增值稅時核定之申報移轉現值為原地價"],
];

function runAll(d = donation, eg = estateGift, inc = increment) {
  const fails = [];
  let n = 0;
  const eq = (tag, got, want) => { n++; if (got !== want) fails.push(`${tag}：程式 ${got}，應為 ${want}`); };
  for (const [name, inp, ded, save] of d) {
    const r = R.donation(inp);
    if (!r.ok) { n++; fails.push(`捐地 ${name}：回錯誤 ${r.errors}`); continue; }
    eq(`捐地 ${name} 扣除額`, r.deduction, ded);
    eq(`捐地 ${name} 少繳稅`, r.save, save);
  }
  for (const [name, inp, w, wo, save] of eg) {
    const r = R.estateGift(inp);
    if (!r.ok) { n++; fails.push(`遺贈 ${name}：回錯誤 ${r.errors}`); continue; }
    eq(`遺贈 ${name} 計入`, r.taxWith, w);
    eq(`遺贈 ${name} 不計入`, r.taxWithout, wo);
    eq(`遺贈 ${name} 差額`, r.save, save);
  }
  for (const [name, inp, tax, gain] of inc) {
    const r = R.increment(inp);
    if (!r.ok) { n++; fails.push(`土增 ${name}：回錯誤 ${r.errors}`); continue; }
    eq(`土增 ${name} 稅額`, r.generalTax, tax);
    eq(`土增 ${name} 漲價`, Math.round(r.gain), gain);
  }
  if (d === donation) {
    for (const [name, inp] of donationErrors) { n++; if (R.donation(inp).ok) fails.push(`捐地 ${name}：沒有擋下`); }
    for (const [name, inp] of estateGiftErrors) { n++; if (R.estateGift(inp).ok) fails.push(`遺贈 ${name}：沒有擋下`); }
    for (const [name, inp] of incrementErrors) { n++; if (R.increment(inp).ok) fails.push(`土增 ${name}：沒有擋下`); }
    for (const [name, fn, text] of noteCases()) { n++; const r = fn(); if (!r.ok || !r.notes.some((s) => s.includes(text))) fails.push(`${name}：沒有出現「${text}」`); }
  }
  return { n, fails };
}
function noteCases() { return noteChecks; }

// ───── 陽性對照：故意弄壞，測試必須抓到 ─────
const sabotage = [];
{ // 1. 三個區塊各給一個故意錯的答案
  sabotage.push(["捐地故意錯答案（32 萬寫成 32 萬 1 元）", runAll([["錯", { value: 10_000_000, rate: 20 }, 1_600_000, 320_001]], [], []).fails.length]);
  sabotage.push(["遺產稅故意錯答案（差額 100 萬寫成 99 萬）", runAll([], [["錯", estateGift[0][1], 1_864_000, 864_000, 990_000]], []).fails.length]);
  sabotage.push(["土增稅故意錯答案（50 萬寫成 40 萬）", runAll([], [], [["錯", increment[0][1], 400_000, 2_000_000]]).fails.length]);
}
{ // 2. 元以下捨去改成四捨五入（45,036.96 會變 45,037）
  const orig = C.floorYuan;
  C.floorYuan = (x) => Math.round(x);
  sabotage.push(["元以下改四捨五入", runAll().fails.length]);
  C.floorYuan = orig;
}
{ // 3. 遺贈稅累進稅率改錯（estate-gift-tax.js 走 C.progressive），必須連帶被抓到
  const orig = C.progressive;
  C.progressive = (x, b) => orig(x, b.map((t, i) => (i ? { ...t, rate: t.rate - 0.005 } : t)));
  sabotage.push(["遺產稅 15% 級距改錯", runAll().fails.length]);
  C.progressive = orig;
}
{ // 4. 115 年贈與稅免稅額沒對上公告（244 萬改成 220 萬）
  const t = EG.YEARS[115], orig = t.giftExempt;
  t.giftExempt = 220 * W;
  sabotage.push(["115 年贈與稅免稅額錯", runAll().fails.length]);
  t.giftExempt = orig;
}
{ // 5. 土增稅第 3 級累進差額係數改錯（施行細則附件五 B：0.30 → 0.25）
  const orig = LIT.B[0];
  LIT.B[0] = 0.25;
  sabotage.push(["土增稅第 3 級係數改錯", runAll().fails.length]);
  LIT.B[0] = orig;
}
{ // 6. 直系血親當成其他人（不適用免徵），差額必須跟著錯
  const bad = estateGift.map(([nm, inp, a, b, c]) => [nm, inp.relation === "lineal" ? { ...inp, relation: "other" } : inp, a, b, c]);
  sabotage.push(["直系血親誤判為不適用免徵", runAll([], bad, []).fails.length]);
}
const missed = sabotage.filter(([, k]) => !k);
console.log("陽性對照：" + sabotage.map(([s, k]) => `${s} 抓到 ${k} 項`).join("、"));
if (missed.length) { console.log("✗ 陽性對照沒抓到（測試本身壞了）：" + missed.map((m) => m[0]).join("、")); process.exit(2); }

const { n, fails } = runAll();
for (const f of fails) console.log("  ✗", f);
console.log(fails.length ? `${fails.length}／${n} 項不符` : `全部通過（${n} 項檢查；案例：捐地 ${donation.length}＋擋下 ${donationErrors.length}、遺贈 ${estateGift.length}＋擋下 ${estateGiftErrors.length}、土增 ${increment.length}＋擋下 ${incrementErrors.length}、提醒 ${noteChecks.length}）`);
process.exit(fails.length ? 1 : 0);
