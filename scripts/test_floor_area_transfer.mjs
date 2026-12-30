#!/usr/bin/env node
// 容積移轉試算測試：node scripts/test_floor_area_transfer.mjs
// 直接載入網頁用的同一份邏輯（assets/calc/floor-area-transfer.js），對照「照都市計畫容積移轉實施辦法條文手算」的答案。
// 手算公式（2026-12-31 核對 D0070028，修正日期 103-08-04）：
//   第 9 條第 1 項：移入容積＝送出基地面積 ×（送出當期公告土地現值／接受當期公告土地現值）× 接受基地容積率
//   第 9 條第 2 項：第 6 條第 1 項第 1 款 ⇒ 再 ×〔1－（現已建築容積／送出基地基準容積）〕
//   第 9 條第 3 項：第 3 款且設定地上權等 ⇒ 再 ×〔1－（補償費用／當時公告土地現值）〕
//   第 8 條：上限＝接受基地基準容積 × 30%（特定地區最多 40%）；第 5 條第 5 款：基準容積＝容積率上限 × 面積
// 離開碼：0 全過／1 有案例不符／2 陽性對照沒抓到（測試本身壞了）
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const C = require(path.join(root, "assets/calc/bq-calc-core.js"));
const FA = require(path.join(root, "assets/calc/floor-area-transfer.js"));

const EPS = 1e-6;
const near = (a, b) => Math.abs(a - b) < EPS;

// [說明, 輸入, 期望移入容積（平方公尺，手算）, 期望第二段 {cap, room, fits, needArea}（選填）]
// 公告土地現值只是為了得出比值的測試數字，不代表任何地段。
const base = { type: "reserved", area: 200, vSend: 50, vRecv: 100, recvFar: 240 };
const cases = [
  ["公設保留地 200㎡、比值 1/2、容積率 240% ⇒ 200×0.5×2.4＝240", { ...base }, 240],
  ["本站專文情境：100㎡、比值 1/2、容積率 200% ⇒ 100", { ...base, area: 100, recvFar: 200 }, 100],
  ["小數面積：150.5㎡、比值 3/4、容積率 225% ⇒ 150.5×0.75×2.25＝253.96875", { ...base, area: 150.5, vSend: 3, vRecv: 4, recvFar: 225 }, 253.96875],
  ["送出現值高於接受：80㎡、比值 5/4、容積率 300% ⇒ 80×1.25×3＝300", { ...base, area: 80, vSend: 5, vRecv: 4, recvFar: 300 }, 300],
  ["千分位與全形輸入：「１,０００」㎡、比值 1/5、容積率 200% ⇒ 400", { ...base, area: "１,０００", vSend: "20", vRecv: "100", recvFar: "200%" }, 400],
  ["第 1 款保存建築：300㎡、比值 1、容積率 300%、送出容積率 200%、已建 240㎡ ⇒ 900×(1－240/600)＝540",
    { type: "heritage", area: 300, vSend: 5, vRecv: 5, recvFar: 300, sendFar: 200, built: 240 }, 540],
  ["第 1 款已建築容積等於基準容積 ⇒ 0", { type: "heritage", area: 300, vSend: 5, vRecv: 5, recvFar: 300, sendFar: 200, built: 600 }, 0],
  ["第 1 款已建築容積超過基準容積 ⇒ 0（不出現負數）", { type: "heritage", area: 300, vSend: 5, vRecv: 5, recvFar: 300, sendFar: 200, built: 700 }, 0],
  ["第 9 條第 3 項：400㎡、比值 0.8、容積率 280%、補償 300／現值 1200 ⇒ 896×0.75＝672",
    { type: "reservedPublic", area: 400, vSend: 8, vRecv: 10, recvFar: 280, comp: 300, compValue: 1200 }, 672],
  ["第 9 條第 3 項補償為 0 ⇒ 不扣減 896", { type: "reservedPublic", area: 400, vSend: 8, vRecv: 10, recvFar: 280, comp: 0, compValue: 1200 }, 896],
  ["第 2 款開放空間 600㎡、比值 1/2、容積率 200% ⇒ 600", { type: "openSpace", area: 600, vSend: 1, vRecv: 2, recvFar: 200 }, 600],
  ["第二段：接受基地 1,000㎡、容積率 240%、原則 30% ⇒ 基準 2,400、上限 720；需送出 600㎡",
    { ...base, recvArea: 1000 }, 240, { cap: 720, room: 720, fits: 240, needArea: 600 }],
  ["第二段：特定地區 40% ⇒ 上限 960；需送出 800㎡", { ...base, recvArea: 1000, special: true }, 240, { cap: 960, room: 960, fits: 240, needArea: 800 }],
  ["第二段：已移入 600㎡（分次移入）⇒ 剩 120，這筆只用得進 120", { ...base, recvArea: 1000, already: 600 }, 240, { cap: 720, room: 120, fits: 120, needArea: 100 }],
  ["第二段：已移入超過上限 ⇒ 剩 0", { ...base, recvArea: 1000, already: 800 }, 240, { cap: 720, room: 0, fits: 0, needArea: 0 }],
];
const errorCases = [
  ["送出基地面積 0 ⇒ 擋下", { ...base, area: 0 }],
  ["接受基地公告土地現值空白 ⇒ 擋下（避免除以 0）", { ...base, vRecv: "" }],
  ["容積率空白 ⇒ 擋下", { ...base, recvFar: "" }],
  ["第 1 款沒填送出基地容積率 ⇒ 擋下", { type: "heritage", area: 300, vSend: 5, vRecv: 5, recvFar: 300, built: 100 }],
  ["第 9 條第 3 項沒填當時公告土地現值 ⇒ 擋下", { type: "reservedPublic", area: 400, vSend: 8, vRecv: 10, recvFar: 280, comp: 100 }],
];
const noteCases = [
  ["第 2 款未滿 500㎡ ⇒ 提醒第 6 條第 3 項", { type: "openSpace", area: 400, vSend: 1, vRecv: 2, recvFar: 200 }, "未滿 500 平方公尺"],
  ["公設保留地 ⇒ 提醒整體開發但書", { ...base }, "第 6 條第 1 項第 3 款但書"],
  ["每次都提醒另依當地規定、不估價", { ...base }, "另依當地規定"],
];

function runAll(list = cases) {
  const fails = [];
  let n = 0;
  for (const [name, input, want, capWant] of list) {
    const r = FA.compute(input);
    n++;
    if (!r.ok) { fails.push(`${name}：應可計算，卻回錯誤 ${r.errors.join("；")}`); continue; }
    if (!near(r.moved, want)) fails.push(`${name}：移入容積 ${r.moved}，應為 ${want}`);
    if (!near(r.ping, want * 121 / 400)) fails.push(`${name}：坪數 ${r.ping}，應為 ${want * 121 / 400}`);
    if (capWant) {
      for (const k of Object.keys(capWant)) {
        n++;
        if (!r.cap || !near(r.cap[k], capWant[k])) fails.push(`${name}：${k} ${r.cap && r.cap[k]}，應為 ${capWant[k]}`);
      }
    }
  }
  if (list === cases) {
    for (const [name, input] of errorCases) {
      n++;
      if (FA.compute(input).ok) fails.push(`${name}：應擋下卻算出結果`);
    }
    for (const [name, input, text] of noteCases) {
      n++;
      const r = FA.compute(input);
      if (!r.ok || !r.notes.some((s) => s.includes(text))) fails.push(`${name}：沒有出現「${text}」`);
    }
  }
  return { n, fails };
}

// ───── 陽性對照：故意弄壞，測試必須抓到 ─────
const sabotage = [];
{ // 1. 故意給錯答案：240 寫成 241，比對必須判不符
  const wrong = [["故意錯的期望值", { ...base }, 241]];
  sabotage.push(["故意給錯答案（240 寫成 241）", runAll(wrong).fails.length]);
}
{ // 2. 第 8 條原則上限 30% 改成 35%
  const orig = FA.CAP.normal;
  FA.CAP.normal = 0.35;
  sabotage.push(["第 8 條上限改成 35%", runAll().fails.length]);
  FA.CAP.normal = orig;
}
{ // 3. 數字解析把小數捨掉（150.5 → 150）
  const orig = C.parseNum;
  C.parseNum = (s) => { const v = orig(s); return isNaN(v) ? v : Math.trunc(v); };
  sabotage.push(["數字解析捨去小數", runAll().fails.length]);
  C.parseNum = orig;
}
{ // 4. 公告土地現值比值上下顛倒（把送出、接受兩欄互換餵進去，答案必須跟著錯）
  const swapped = cases.map(([nm, inp, w, c]) => [nm, { ...inp, vSend: inp.vRecv, vRecv: inp.vSend }, w, c]);
  sabotage.push(["公告土地現值比值顛倒", runAll(swapped).fails.length]);
}
const missed = sabotage.filter(([, k]) => !k);
console.log("陽性對照：" + sabotage.map(([s, k]) => `${s} 抓到 ${k} 項`).join("、"));
if (missed.length) { console.log("✗ 陽性對照沒抓到（測試本身壞了）：" + missed.map((m) => m[0]).join("、")); process.exit(2); }

const { n, fails } = runAll();
for (const f of fails) console.log("  ✗", f);
console.log(fails.length ? `${fails.length}／${n} 項不符` : `全部通過（${n} 項檢查；案例：計算 ${cases.length}、擋下 ${errorCases.length}、提醒 ${noteCases.length}）`);
process.exit(fails.length ? 1 : 0);
