/*
 * 契稅試算（寶璣建設 bqfox.com）
 * 計算邏輯與畫面共用這一份；scripts/test_calculators2.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js。
 *
 * 依據（2026-12-22 於全國法規資料庫核對；契稅條例 G0340105，修正日期 99-05-05）：
 *   第 2 條：不動產買賣、承典、交換、贈與、分割或因占有取得所有權者應申報契稅；開徵土地增值稅區域的土地免徵契稅
 *   第 3 條：買賣 6%、典權 4%、交換 2%、贈與 6%、分割 2%、占有 6%
 *   第 6 條第 2 項：交換有給付差額價款者，差額依買賣契稅稅率（6%）課徵
 *   第 10 條：先典後賣，典權人與買主同屬一人者，得以原納典權契稅抵繳買賣契稅
 *   第 13 條：契價以不動產評價委員會評定的標準價格為準；向法院標購或標購公產（第 11 條）移轉價格較低者從其移轉價格
 *   第 16 條：契約成立之日起 30 日內申報
 *   第 24 條：逾期申報每逾 3 日加徵應納稅額 1% 怠報金，以應納稅額為上限，且不超過 15,000 元
 *   財政部稅務入口網「契稅的課徵」（更新日期 115-09-08）：標準價格＝房屋課稅現值＋房屋免稅現值；契稅＝核定契價 × 稅率
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQDeedTax = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var TYPES = {
    buy: { name: "買賣", rate: 0.06, payer: "買受人", law: "第 3 條第 1 款、第 4 條" },
    dian: { name: "典權", rate: 0.04, payer: "典權人", law: "第 3 條第 2 款、第 5 條" },
    exchange: { name: "交換", rate: 0.02, payer: "交換人各就承受部分", law: "第 3 條第 3 款、第 6 條" },
    gift: { name: "贈與", rate: 0.06, payer: "受贈人", law: "第 3 條第 4 款、第 7 條" },
    partition: { name: "分割", rate: 0.02, payer: "分割人", law: "第 3 條第 5 款、第 8 條" },
    possession: { name: "占有", rate: 0.06, payer: "因占有依法取得所有權的人", law: "第 3 條第 6 款、第 9 條" },
  };

  /**
   * input:
   *   type        TYPES 的代碼
   *   value       契價：房屋評定標準價格（房屋課稅現值＋免稅現值）
   *   auctionPrice（選填，買賣）向法院標購或標購公產的移轉價格；低於標準價格時以它為契價
   *   diff        （選填，交換）給付的差額價款，按 6% 另計
   *   dianPaid    （選填，買賣）先典後賣、典權人與買主同一人時，原已繳的典權契稅
   *   lateDays    （選填）逾期申報日數
   */
  function compute(p) {
    var t = TYPES[p.type];
    var errors = [];
    if (!t) errors.push("請選擇移轉方式。");
    var value = C.parseNum(p.value);
    if (!(value > 0)) errors.push("請填房屋評定標準價格（契價，大於 0）。");
    if (errors.length) return { ok: false, errors: errors };
    var steps = [], rows = [], notes = [];
    var base = value, baseNote = "房屋評定標準價格（房屋課稅現值＋免稅現值），契稅條例第 13 條";
    var auction = C.parseNum(p.auctionPrice);
    if (p.type === "buy" && auction > 0 && auction < value) {
      base = auction;
      baseNote = "法院拍賣或標購公產的移轉價格 " + C.fmt(auction) + " 元低於標準價格 " + C.fmt(value) + " 元，依契稅條例第 13 條第 1 項但書以移轉價格為契價";
    }
    steps.push({ label: "契價", value: base, detail: baseNote });
    var main = C.floorYuan(base * t.rate);
    steps.push({ label: t.name + "契稅", value: main, detail: C.fmt(base) + " × " + C.fmtNum(t.rate * 100) + "%（" + t.law + "），元以下捨去" });
    var tax = main;
    var diff = C.parseNum(p.diff);
    if (p.type === "exchange" && diff > 0) {
      var dTax = C.floorYuan(diff * 0.06);
      steps.push({ label: "交換差額價款按買賣稅率", value: dTax, detail: C.fmt(diff) + " × 6%（契稅條例第 6 條第 2 項）" });
      tax += dTax;
    }
    var dianPaid = C.parseNum(p.dianPaid);
    if (p.type === "buy" && dianPaid > 0) {
      var credit = Math.min(dianPaid, tax);
      steps.push({ label: "抵繳原納典權契稅", value: -credit, detail: "先典後賣，典權人與買主同屬一人（契稅條例第 10 條）" });
      tax -= credit;
    }
    steps.push({ label: "應納契稅", value: tax, detail: "納稅義務人：" + t.payer });
    rows.push(["移轉方式與稅率", t.name + " " + C.fmtNum(t.rate * 100) + "%"]);
    rows.push(["納稅義務人", t.payer]);
    var days = C.parseNum(p.lateDays), total = tax;
    if (days > 0 && tax > 0) {
      var times = Math.floor(days / 3);
      var late = Math.min(C.floorYuan(tax * 0.01 * times), tax, 15000);
      steps.push({ label: "怠報金", value: late, detail: "逾期 " + days + " 日，每逾 3 日加徵 1%（共 " + times + " 個 1%），以應納稅額為上限，且不超過 15,000 元（契稅條例第 24 條）" });
      rows.push(["怠報金", C.fmt(late) + " 元"]);
      total += late;
    }
    notes.push("契稅只課房屋：在開徵土地增值稅區域的土地免徵契稅（契稅條例第 2 條但書），土地部分請看土地增值稅。");
    notes.push("申報期限：契約成立之日起 30 日內（法院拍賣自權利移轉證明書發給日起算），契稅條例第 16 條。");
    return { ok: true, total: total, tax: tax, totalLabel: "應納契稅" + (total > tax ? "＋怠報金" : "") + "（試算）", rows: rows, steps: steps, notes: notes };
  }

  function read(form, h) {
    return { type: h.str("type"), value: h.num("value"), auctionPrice: h.num("auctionPrice"), diff: h.num("diff"), dianPaid: h.num("dianPaid"), lateDays: h.num("lateDays") };
  }
  function sync(form) {
    var tp = form.elements.type ? form.elements.type.value : "buy";
    var a = form.querySelector("[data-buy-box]"), b = form.querySelector("[data-ex-box]");
    if (a) a.hidden = tp !== "buy";
    if (b) b.hidden = tp !== "exchange";
  }
  if (C) C.bind("deed-tax", read, compute, sync);

  return { compute: compute, TYPES: TYPES };
});
