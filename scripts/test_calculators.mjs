#!/usr/bin/env node
// 土地增值稅、房屋稅計算機測試：node scripts/test_calculators.mjs
// 直接載入網頁用的同一份邏輯（assets/calc/*.js），再用「條文逐級算法」獨立算一次對照。
// 離開碼：0 全過／1 有案例不符／2 陽性對照沒抓到（測試本身壞了）
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const L = require(path.join(root, "assets/calc/land-increment-tax.js"));
const H = require(path.join(root, "assets/calc/house-tax.js"));

// ───── 獨立算法：照土地稅法第 33 條文字逐級累加，再就「超過最低稅率（20%）部分」減徵 ─────
// 不用施行細則附件五的 A、B 係數，所以能拿來對照速算公式是否正確。
function byStatute({ declared, previous, cpi, deductions = 0, years = 0, selfUse = false, selfRatio = 1 }) {
  const base = (previous * cpi) / 100;
  const gain = declared - base - deductions;
  if (gain <= 0) return 0;
  const self = selfUse ? gain * selfRatio : 0;
  const g = gain - self;
  const b = selfUse ? base * (1 - selfRatio) : base;
  let progressive = 0;
  if (g > 0) {
    // 第一款：未達 100% 的部分 20%；第二款：100%～200% 的部分 30%；第三款：200% 以上的部分 40%
    const s1 = Math.min(g, b);
    const s2 = Math.min(Math.max(g - b, 0), b);
    const s3 = Math.max(g - 2 * b, 0);
    progressive = s1 * 0.2 + s2 * 0.3 + s3 * 0.4;
    const lowest = g * 0.2;
    const r = years > 40 ? 0.4 : years > 30 ? 0.3 : years > 20 ? 0.2 : 0; // 第 33 條第 6～8 項
    progressive = lowest + (progressive - lowest) * (1 - r);
  }
  return Math.floor(self * 0.1 + progressive + 1e-6);
}

const landCases = [
  // [說明, 輸入, 手算答案（可為 null 只對照獨立算法）]
  ["第一級：漲價 50%", { declared: 1_500_000, previous: 1_000_000, cpi: 100 }, 100_000],
  ["邊界：漲價倍數剛好 100% ⇒ 第二級", { declared: 2_000_000, previous: 1_000_000, cpi: 100 }, 200_000],
  ["邊界：差 1 元未達 100% ⇒ 第一級", { declared: 1_999_999, previous: 1_000_000, cpi: 100 }, 199_999],
  ["第二級：漲價 150%", { declared: 2_500_000, previous: 1_000_000, cpi: 100 }, 350_000],
  ["邊界：漲價倍數剛好 200% ⇒ 第三級", { declared: 3_000_000, previous: 1_000_000, cpi: 100 }, 500_000],
  ["第三級：漲價 300%", { declared: 4_000_000, previous: 1_000_000, cpi: 100 }, 900_000],
  ["持有剛好 20 年：不減徵", { declared: 4_000_000, previous: 1_000_000, cpi: 100, years: 20 }, 900_000],
  ["持有 20.5 年：減徵 20%", { declared: 4_000_000, previous: 1_000_000, cpi: 100, years: 20.5 }, 840_000],
  ["持有剛好 30 年：仍減徵 20%", { declared: 4_000_000, previous: 1_000_000, cpi: 100, years: 30 }, 840_000],
  ["持有 31 年：減徵 30%", { declared: 4_000_000, previous: 1_000_000, cpi: 100, years: 31 }, 810_000],
  ["持有剛好 40 年：仍減徵 30%", { declared: 4_000_000, previous: 1_000_000, cpi: 100, years: 40 }, 810_000],
  ["持有 41 年：減徵 40%", { declared: 4_000_000, previous: 1_000_000, cpi: 100, years: 41 }, 780_000],
  ["第二級＋減徵 20%（附件五 A＝0.08）", { declared: 2_500_000, previous: 1_000_000, cpi: 100, years: 25 }, 340_000],
  ["第一級不受減徵影響", { declared: 1_500_000, previous: 1_000_000, cpi: 100, years: 45 }, 100_000],
  ["物價指數 125.3＋可減除費用", { declared: 6_000_000, previous: 1_600_000, cpi: 125.3, deductions: 300_000 }, null],
  ["物價調整後無漲價 ⇒ 0", { declared: 1_200_000, previous: 1_000_000, cpi: 130 }, 0],
  ["自用住宅全部 10%", { declared: 4_000_000, previous: 1_000_000, cpi: 100, selfUse: true }, 300_000],
  ["自用住宅 60%、其餘一般稅率", { declared: 4_000_000, previous: 1_000_000, cpi: 100, selfUse: true, selfRatio: 0.6 }, 540_000],
  ["自用住宅 50%、其餘一般稅率持有 35 年", { declared: 10_000_000, previous: 2_000_000, cpi: 118.6, years: 35, selfUse: true, selfRatio: 0.5 }, null],
  ["大額：第三級＋減徵 40%＋物價指數", { declared: 52_000_000, previous: 4_000_000, cpi: 210.4, deductions: 1_200_000, years: 44 }, null],
];

const houseCases = [
  // 財政部稅務入口網「房屋稅案例」案例一：2,450 × 250 ×（1－1%×30）× 290% × 1.2% ＝ 14,920
  ["官方案例一（進階算現值，自住 1.2%）", { use: "self", advanced: { unitPrice: 2450, area: 250, depRate: 1, depYears: 30, roadRate: 290 } }, 14_920],
  // 案例二：非住家 8,550 ×（180×1/6）× 200% × 3% ＝ 15,390；自住 8,550 ×（180×5/6）× 200% × 1.2% ＝ 30,780
  ["官方案例二之一（營業 3%）", { use: "business", rate: 3, advanced: { unitPrice: 8550, area: 30, depRate: 0, depYears: 0, roadRate: 200 } }, 15_390],
  ["官方案例二之二（自住 1.2%）", { use: "self", advanced: { unitPrice: 8550, area: 150, depRate: 0, depYears: 0, roadRate: 200 } }, 30_780],
  ["全國單一自住 1%", { use: "self-single", value: 1_000_000 }, 10_000],
  ["非自住住家，縣市稅率 2.4%", { use: "other-home", value: 1_234_567, rate: 2.4 }, 29_629],
  ["非自住住家上限 4.8%", { use: "other-home", value: 800_000, rate: 4.8 }, 38_400],
  ["非住家非營業 1.5%", { use: "non-business", value: 500_000, rate: 1.5 }, 7_500],
];

const houseErrors = [
  ["非自住住家稅率超出上限 4.8% ⇒ 擋下", { use: "other-home", value: 800_000, rate: 5 }],
  ["非自住住家沒填稅率 ⇒ 擋下", { use: "other-home", value: 800_000, rate: "" }],
  ["營業用低於下限 3% ⇒ 擋下", { use: "business", value: 800_000, rate: 2.9 }],
];

function runAll(landFn) {
  const fails = [];
  let n = 0;
  for (const [name, inp, hand] of landCases) {
    n++;
    const got = landFn(inp).tax;
    const indep = byStatute(inp);
    if (got !== indep) fails.push(`土增稅 ${name}：程式 ${got}，條文逐級算 ${indep}`);
    if (hand !== null && got !== hand) fails.push(`土增稅 ${name}：程式 ${got}，手算 ${hand}`);
  }
  for (const [name, inp, hand] of houseCases) {
    n++;
    const r = H.compute(inp);
    if (!r.ok || r.tax !== hand) fails.push(`房屋稅 ${name}：程式 ${r.ok ? r.tax : r.errors}，應為 ${hand}`);
  }
  for (const [name, inp] of houseErrors) {
    n++;
    if (H.compute(inp).ok) fails.push(`房屋稅 ${name}：沒有擋下`);
  }
  return { n, fails };
}

// 陽性對照：故意把附件五的 B 係數改錯、把「超過 20 年」改成「20 年以上」，測試必須抓到
const B0 = { ...L.B };
L.B[0.2] = 0.25;
const sab1 = runAll(L.compute).fails.length;
Object.assign(L.B, B0);
const sab2 = runAll((inp) => L.compute({ ...inp, years: inp.years === 20 ? 20.5 : inp.years })).fails.length;
if (!sab1 || !sab2) {
  console.log("✗ 陽性對照沒抓到（測試本身壞了）");
  process.exit(2);
}
console.log(`陽性對照：改錯 B 係數抓到 ${sab1} 項、改邊界抓到 ${sab2} 項`);

const { n, fails } = runAll(L.compute);
for (const f of fails) console.log("  ✗", f);
console.log(fails.length ? `${fails.length}／${n} 項不符` : `全部通過（${n} 項：土增稅 ${landCases.length}、房屋稅 ${houseCases.length + houseErrors.length}）`);
process.exit(fails.length ? 1 : 0);
