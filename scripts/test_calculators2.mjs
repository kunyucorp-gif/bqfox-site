#!/usr/bin/env node
// 房地合一稅、地價稅、契稅、印花稅、遺產稅、贈與稅、土地登記規費計算機測試：node scripts/test_calculators2.mjs
// 直接載入網頁用的同一份邏輯（assets/calc/*.js），對照「條文逐級手算」的答案；地價稅另用財政部速算公式再算一次。
// 離開碼：0 全過／1 有案例不符／2 陽性對照沒抓到（測試本身壞了）
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const C = require(path.join(root, "assets/calc/bq-calc-core.js"));
const HL = require(path.join(root, "assets/calc/house-land-tax.js"));
const LV = require(path.join(root, "assets/calc/land-value-tax.js"));
const DT = require(path.join(root, "assets/calc/deed-tax.js"));
const ST = require(path.join(root, "assets/calc/stamp-tax.js"));
const EG = require(path.join(root, "assets/calc/estate-gift-tax.js"));
const RF = require(path.join(root, "assets/calc/land-registration-fee.js"));

const W = 10000;

// ───── 房地合一稅（所得稅法第 14 條之 4）─────
// 基本例：成交 1,000 萬、成本 800 萬、費用 20 萬、土地漲價總數額 30 萬 ⇒ 課稅所得 150 萬
const hb = { price: 10_000_000, cost: 8_000_000, expenses: 200_000, landGain: 300_000, resident: true, source: "buy" };
const houseLand = [
  ["持有 2 年以內（差 1 天滿 2 年）45%", { ...hb, acqDate: "2021-07-01", saleDate: "2023-06-30" }, 675_000],
  ["剛好到第 2 年相當日 ⇒ 超過 2 年 35%", { ...hb, acqDate: "2021-07-01", saleDate: "2023-07-01" }, 525_000],
  ["差 1 天滿 5 年 ⇒ 35%（國稅局例：105/7/1～110/6/30 計 5 年）", { ...hb, acqDate: "2021-07-01", saleDate: "2026-06-30" }, 525_000],
  ["剛好到第 5 年相當日 ⇒ 超過 5 年 20%", { ...hb, acqDate: "2021-07-01", saleDate: "2026-07-01" }, 300_000],
  ["差 1 天滿 10 年 ⇒ 20%", { ...hb, acqDate: "2016-03-01", saleDate: "2026-02-28" }, 300_000],
  ["剛好到第 10 年相當日 ⇒ 超過 10 年 15%", { ...hb, acqDate: "2016-03-01", saleDate: "2026-03-01" }, 225_000],
  ["民國日期輸入（110/7/1→112/6/30）", { ...hb, acqDate: "110/7/1", saleDate: "112/06/30" }, 675_000],
  ["2/29 取得、平年 2/28 出售仍在 2 年以內", { ...hb, acqDate: "2020-02-29", saleDate: "2022-02-28" }, 675_000],
  ["2/29 取得、平年 3/1 出售超過 2 年", { ...hb, acqDate: "2020-02-29", saleDate: "2022-03-01" }, 525_000],
  ["未填費用：推計 3%（成交 500 萬 ⇒ 15 萬）", { ...hb, price: 5_000_000, cost: 3_000_000, expenses: null, landGain: 0, acqDate: "2022-01-01", saleDate: "2026-12-01" }, 647_500],
  ["未填費用：推計上限 30 萬（成交 2,000 萬）", { ...hb, price: 20_000_000, cost: 15_000_000, expenses: null, landGain: 0, acqDate: "2022-01-01", saleDate: "2026-12-01" }, 1_645_000],
  ["自住：課稅所得 500 萬 ⇒ 超過 400 萬部分 10%", { ...hb, price: 13_500_000, landGain: 0, cost: 8_300_000, acqDate: "2017-01-01", saleDate: "2026-12-01", selfUse: true }, 100_000],
  ["自住：課稅所得 300 萬 ⇒ 免稅", { ...hb, price: 11_500_000, landGain: 0, cost: 8_300_000, acqDate: "2017-01-01", saleDate: "2026-12-01", selfUse: true }, 0],
  ["非境內居住者持有 3 年 35%", { ...hb, resident: false, acqDate: "2022-01-01", saleDate: "2025-01-02" }, 525_000],
  ["非境內居住者持有 1 年 45%", { ...hb, resident: false, acqDate: "2025-01-01", saleDate: "2026-01-01" }, 675_000],
  ["非境內居住者持有 12 年仍 35%", { ...hb, resident: false, acqDate: "2016-01-01", saleDate: "2028-01-02" }, 525_000],
  ["繼承：合併被繼承人持有期間 ⇒ 超過 10 年 15%", { ...hb, source: "inherit", acqDate: "2025-05-01", decedentAcqDate: "2016-06-01", saleDate: "2026-12-01" }, 225_000],
  ["繼承：未填被繼承人取得日 ⇒ 只算自己 2 年以內 45%", { ...hb, source: "inherit", acqDate: "2025-05-01", saleDate: "2026-12-01" }, 675_000],
  ["繼承：被繼承人 104-12-31 取得 ⇒ 不適用（舊制）", { ...hb, source: "inherit", acqDate: "2020-05-01", decedentAcqDate: "2015-12-31", saleDate: "2026-12-01" }, 0],
  ["買賣：104-12-31 取得 ⇒ 不適用（舊制）", { ...hb, acqDate: "2015-12-31", saleDate: "2026-12-01" }, 0],
  ["非自願因素、持有 1 年 ⇒ 20%", { ...hb, acqDate: "2025-06-01", saleDate: "2026-06-01", special: "involuntary" }, 300_000],
  ["都更危老、持有 4 年 ⇒ 20%", { ...hb, acqDate: "2022-06-01", saleDate: "2026-06-01", special: "urban" }, 300_000],
  ["交易損失 ⇒ 0", { ...hb, price: 7_000_000, acqDate: "2022-06-01", saleDate: "2026-06-01" }, 0],
  ["漲價總數額大於所得 ⇒ 0", { ...hb, landGain: 2_000_000, acqDate: "2022-06-01", saleDate: "2026-06-01" }, 0],
  ["公設保留地 ⇒ 免稅", { ...hb, acqDate: "2022-06-01", saleDate: "2026-06-01", exempt: "reserved" }, 0],
  ["元以下捨去：課稅所得 1,334,567 × 35%", { ...hb, price: 9_534_567, landGain: 0, acqDate: "2022-06-01", saleDate: "2026-06-01" }, 467_098],
];
const houseLandErrors = [
  ["110-07-01 以前交易 ⇒ 擋下", { ...hb, acqDate: "2019-01-01", saleDate: "2021-06-30" }],
  ["交易日早於取得日 ⇒ 擋下", { ...hb, acqDate: "2023-01-01", saleDate: "2022-01-01" }],
  ["日期格式錯 ⇒ 擋下", { ...hb, acqDate: "2023-02-30", saleDate: "2026-01-01" }],
];

// ───── 地價稅（土地稅法第 16 條）─────
// 獨立算法一：照條文「超過累進起點地價的倍數」逐段；獨立算法二：財政部速算公式（T × 稅率 － A × 累進差額）
function lvByStatute(V, A) {
  if (V <= A) return V * 0.01;
  const E = V - A;
  const seg = (lo, hi, r) => Math.max(0, Math.min(E, hi) - lo) * r;
  return A * 0.01 + seg(0, 5 * A, 0.015) + seg(5 * A, 10 * A, 0.025) + seg(10 * A, 15 * A, 0.035) + seg(15 * A, 20 * A, 0.045) + seg(20 * A, Infinity, 0.055);
}
function lvQuick(V, A) {
  if (V <= A) return V * 0.01;
  if (V <= 6 * A) return V * 0.015 - A * 0.005;
  if (V <= 11 * A) return V * 0.025 - A * 0.065;
  if (V <= 16 * A) return V * 0.035 - A * 0.175;
  if (V <= 21 * A) return V * 0.045 - A * 0.335;
  return V * 0.055 - A * 0.545;
}
const A0 = 10_000_000;
const landValue = [
  ["第 1 級：未達起點", { general: 8_000_000, start: A0 }, 80_000],
  ["邊界：剛好等於起點", { general: A0, start: A0 }, 100_000],
  ["第 2 級中間（3 倍）", { general: 30_000_000, start: A0 }, 400_000],
  ["邊界：T＝6A", { general: 6 * A0, start: A0 }, 850_000],
  ["邊界：T＝11A", { general: 11 * A0, start: A0 }, 2_100_000],
  ["邊界：T＝16A", { general: 16 * A0, start: A0 }, 3_850_000],
  ["邊界：T＝21A", { general: 21 * A0, start: A0 }, 6_100_000],
  ["第 6 級（30 倍）", { general: 30 * A0, start: A0 }, 11_050_000],
  ["第 4 級中間＋不整數起點", { general: 98_765_432, start: 7_654_321 }, null],
  ["元以下捨去", { general: 1_234_567, start: 20_000_000 }, 12_345],
  ["自用住宅 2‰＋公設保留地 6‰＋事業用地 10‰", { general: 0, selfUse: 5_000_000, reserved: 1_000_000, business: 2_000_000 }, 36_000],
  ["一般用地＋自用住宅分開算", { general: 30_000_000, start: A0, selfUse: 5_000_000 }, 410_000],
];
const landValueErrors = [["有一般用地但沒填起點 ⇒ 擋下", { general: 5_000_000 }], ["全部空白 ⇒ 擋下", {}]];

// ───── 契稅（契稅條例第 3、6、10、13、24 條）─────
const deed = [
  ["買賣 6%", { type: "buy", value: 1_000_000 }, 60_000],
  ["財政部稅務入口網例：標準價格 50 萬 ⇒ 3 萬", { type: "buy", value: 500_000 }, 30_000],
  ["典權 4%", { type: "dian", value: 1_000_000 }, 40_000],
  ["交換 2%＋差額 30 萬按 6%", { type: "exchange", value: 1_000_000, diff: 300_000 }, 38_000],
  ["贈與 6%", { type: "gift", value: 1_234_567 }, 74_074],
  ["分割 2%", { type: "partition", value: 2_000_000 }, 40_000],
  ["占有 6%", { type: "possession", value: 300_000 }, 18_000],
  ["法拍價低於標準價格 ⇒ 以法拍價", { type: "buy", value: 1_000_000, auctionPrice: 800_000 }, 48_000],
  ["法拍價高於標準價格 ⇒ 仍以標準價格", { type: "buy", value: 1_000_000, auctionPrice: 1_200_000 }, 60_000],
  ["先典後賣抵繳典權契稅", { type: "buy", value: 1_000_000, dianPaid: 40_000 }, 20_000],
  ["逾期 4 日：怠報金 1%（稅務入口網例 480 元）", { type: "buy", value: 800_000, lateDays: 4 }, 48_480],
  ["逾期 2 日：未滿 3 日不加徵", { type: "buy", value: 800_000, lateDays: 2 }, 48_000],
  ["怠報金上限 15,000 元", { type: "buy", value: 30_000_000, lateDays: 30 }, 1_815_000],
];

// ───── 印花稅（印花稅法第 7、9、12 條）─────
const stamp = [
  ["不動產契據 1‰（臺中市稅務局例：300 萬 ⇒ 3,000）", { type: "realty", amount: 3_000_000 }, 3_000],
  ["不足 1 元尾數免貼", { type: "realty", amount: 1_234_567 }, 1_234],
  ["雙方各執一份 ⇒ 2 份", { type: "realty", amount: 1_234_567, copies: 2 }, 2_468],
  ["承攬契據 1‰", { type: "contract", amount: 10_000_000 }, 10_000],
  ["銀錢收據 4‰", { type: "receipt", amount: 100_000 }, 400],
  ["押標金收據 1‰", { type: "bid", amount: 50_000 }, 50],
  ["稅額不足 1 元 ⇒ 0", { type: "realty", amount: 999 }, 0],
  ["千分位字串輸入", { type: "realty", amount: "2,500,000" }, 2_500],
];

// ───── 遺產稅（遺產及贈與稅法第 13、17、18 條＋財政部公告）─────
// 只扣喪葬費時：遺產總額 ＝ 課稅淨額 ＋ 免稅額 ＋ 喪葬費
const E116 = (net) => net + 1492 * W + 138 * W;
const estateCases = [
  ["116 年：配偶＋子女 2 人", { year: 116, gross: 50_000_000, spouse: true, descendants: 2 }, 2_705_000],
  ["116 年：邊界淨額＝5,621 萬", { year: 116, gross: E116(56_210_000) }, 5_621_000],
  ["116 年：淨額 5,621 萬又 1 元", { year: 116, gross: E116(56_210_001) }, 5_621_000],
  ["116 年：邊界淨額＝1 億 1,242 萬", { year: 116, gross: E116(112_420_000) }, 14_052_500],
  ["116 年：淨額 1 億 5,000 萬（20% 級）", { year: 116, gross: E116(150_000_000) }, 21_568_500],
  ["115 年：免稅額 1,333 萬", { year: 115, gross: 30_000_000 }, 1_529_000],
  ["民國年寫成西元 2026", { year: 2026, gross: 30_000_000 }, 1_529_000],
  ["境外國民：配偶扣除不適用", { year: 116, gross: 20_000_000, resident: false, spouse: true }, 370_000],
  ["軍警公教因公死亡：免稅額加倍", { year: 116, gross: 40_000_000, dutyDeath: true }, 878_000],
  ["未成年子女加扣 3 年", { year: 116, gross: 30_000_000, descendants: 1, descendantYears: 3 }, 1_146_000],
  ["113 年舊級距：淨額 6,000 萬", { year: 113, gross: 60_000_000 + 1333 * W + 138 * W }, 6_500_000],
  ["查無公告年度 ⇒ 條文原始金額", { year: 110, gross: 20_000_000 }, 700_000],
  ["扣除後為負 ⇒ 0", { year: 116, gross: 10_000_000, spouse: true }, 0],
];
// ───── 贈與稅（第 19、21、22 條＋財政部公告）─────
const giftCases = [
  ["116 年：贈與 300 萬", { year: 116, total: 3_000_000 }, 27_000],
  ["116 年：剛好等於免稅額 273 萬", { year: 116, total: 2_730_000 }, 0],
  ["115 年：免稅額 244 萬", { year: 115, total: 3_000_000 }, 56_000],
  ["116 年邊界：淨額＝2,811 萬", { year: 116, total: 28_110_000 + 2_730_000 }, 2_811_000],
  ["116 年邊界：淨額＝5,621 萬", { year: 116, total: 56_210_000 + 2_730_000 }, 7_026_000],
  ["116 年：淨額 6,000 萬（20% 級）", { year: 116, total: 60_000_000 + 2_730_000 }, 7_784_000],
  ["同年度第二次贈與減已繳稅額", { year: 116, total: 5_000_000, paid: 27_000 }, 200_000],
  ["附有負擔扣除", { year: 116, total: 10_000_000, burden: 4_000_000 }, 327_000],
  ["不計入（婚嫁 100 萬）", { year: 116, total: 3_730_000, excluded: 1_000_000 }, 0],
];

// ───── 土地登記規費（土地法第 73、76、78 條；書狀費每張 80 元）─────
const regFee = [
  ["土地 500 萬＋建物 100 萬、書狀 2 張", { landValue: 5_000_000, buildingValue: 1_000_000, certs: 2 }, 6_160],
  ["逾期 3 個月 ⇒ 罰 3 倍", { landValue: 5_000_000, buildingValue: 1_000_000, certs: 2, lateMonths: 3 }, 24_160],
  ["邊界：逾期 20 個月 ⇒ 20 倍", { landValue: 6_000_000, certs: 0, lateMonths: 20 }, 126_000],
  ["逾期 25 個月 ⇒ 上限 20 倍", { landValue: 6_000_000, certs: 0, lateMonths: 25 }, 126_000],
  ["免繳登記費（第 78 條）只收書狀費", { landValue: 6_000_000, certs: 1, exempt: true }, 80],
  ["登記費未滿 1 元不計收", { landValue: 999, certs: 1 }, 80],
  ["元以下不計", { landValue: 1_234_567, certs: 1 }, 1_314],
  ["只有建物", { buildingValue: 3_210_000, certs: 1 }, 3_290],
];

function runAll() {
  const fails = [];
  let n = 0;
  const check = (tag, name, got, want) => { n++; if (got !== want) fails.push(`${tag} ${name}：程式 ${got}，應為 ${want}`); };
  for (const [name, inp, want] of houseLand) { const r = HL.compute(inp); check("房地合一", name, r.ok ? r.tax : "錯誤:" + r.errors, want); }
  for (const [name, inp] of houseLandErrors) { n++; if (HL.compute(inp).ok) fails.push(`房地合一 ${name}：沒有擋下`); }
  for (const [name, inp, hand] of landValue) {
    const r = LV.compute(inp);
    const V = inp.general || 0, A = inp.start || 1;
    const extra = Math.floor((inp.selfUse || 0) * 0.002 + 1e-6) + Math.floor((inp.reserved || 0) * 0.006 + 1e-6) + Math.floor((inp.business || 0) * 0.01 + 1e-6);
    const s = (V ? Math.floor(lvByStatute(V, A) + 1e-6) : 0) + extra, q = (V ? Math.floor(lvQuick(V, A) + 1e-6) : 0) + extra;
    const got = r.ok ? r.tax : "錯誤:" + r.errors;
    check("地價稅(條文)", name, got, s);
    check("地價稅(速算)", name, got, q);
    if (hand !== null) check("地價稅(手算)", name, got, hand);
  }
  for (const [name, inp] of landValueErrors) { n++; if (LV.compute(inp).ok) fails.push(`地價稅 ${name}：沒有擋下`); }
  for (const [name, inp, want] of deed) { const r = DT.compute(inp); check("契稅", name, r.ok ? r.total : "錯誤:" + r.errors, want); }
  for (const [name, inp, want] of stamp) { const r = ST.compute(inp); check("印花稅", name, r.ok ? r.total : "錯誤:" + r.errors, want); }
  for (const [name, inp, want] of estateCases) { const r = EG.estate(inp); check("遺產稅", name, r.ok ? r.tax : "錯誤:" + r.errors, want); }
  for (const [name, inp, want] of giftCases) { const r = EG.gift(inp); check("贈與稅", name, r.ok ? r.tax : "錯誤:" + r.errors, want); }
  for (const [name, inp, want] of regFee) { const r = RF.compute(inp); check("登記規費", name, r.ok ? r.total : "錯誤:" + r.errors, want); }
  return { n, fails };
}

// ───── 陽性對照：故意弄壞，測試必須抓到 ─────
const sabotage = [];
{ // 1. 持有期間邊界往後挪一天（把「相當日當天」當成仍在期間內）
  const orig = C.addYears;
  C.addYears = (a, k) => { const r = orig(a, k); const d = new Date(Date.UTC(r.y, r.m - 1, r.d + 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
  sabotage.push(["房地合一持有期間邊界挪一天", runAll().fails.length]);
  C.addYears = orig;
}
{ // 2. 累進級距每級稅率少 5‰（地價稅、遺贈稅都走這支）
  const orig = C.progressive;
  C.progressive = (x, b) => orig(x, b.map((t, i) => (i ? { ...t, rate: t.rate - 0.005 } : t)));
  sabotage.push(["累進稅率改錯", runAll().fails.length]);
  C.progressive = orig;
}
{ // 3. 116 年遺產稅免稅額改回 1,333 萬
  const t = EG.YEARS[116], orig = t.estateExempt;
  t.estateExempt = 1333 * W;
  sabotage.push(["116 年免稅額沒更新", runAll().fails.length]);
  t.estateExempt = orig;
}
{ // 4. 元以下改成四捨五入
  const orig = C.floorYuan;
  C.floorYuan = (x) => Math.round(x);
  sabotage.push(["元以下改四捨五入", runAll().fails.length]);
  C.floorYuan = orig;
}
const missed = sabotage.filter(([, k]) => !k);
console.log("陽性對照：" + sabotage.map(([s, k]) => `${s} 抓到 ${k} 項`).join("、"));
if (missed.length) { console.log("✗ 陽性對照沒抓到（測試本身壞了）：" + missed.map((m) => m[0]).join("、")); process.exit(2); }

const { n, fails } = runAll();
for (const f of fails) console.log("  ✗", f);
const counts = `房地合一 ${houseLand.length + houseLandErrors.length}、地價稅 ${landValue.length + landValueErrors.length}（每組對照條文與速算兩種算法）、契稅 ${deed.length}、印花稅 ${stamp.length}、遺產稅 ${estateCases.length}、贈與稅 ${giftCases.length}、登記規費 ${regFee.length}`;
console.log(fails.length ? `${fails.length}／${n} 項不符` : `全部通過（${n} 項檢查；案例：${counts}）`);
process.exit(fails.length ? 1 : 0);
