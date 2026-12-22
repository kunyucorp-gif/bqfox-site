/*
 * 印花稅試算（寶璣建設 bqfox.com）
 * 計算邏輯與畫面共用這一份；scripts/test_calculators2.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js。
 *
 * 依據（2026-12-22 於全國法規資料庫核對；印花稅法 G0340091，修正日期 91-05-15）：
 *   第 5 條第 5 款：典賣、讓受及分割不動產契據＝設定典權及買賣、交換、贈與、分割不動產所立、憑以向主管機關申請物權登記的契據
 *   第 7 條：銀錢收據 4‰（押標金收據 1‰）；承攬契據 1‰；典賣、讓售及分割不動產契據 1‰；買賣動產契據每件 4 元
 *   第 9 條：每件稅額不足 1 元及尾數不足 1 元部分免貼
 *   第 12 條：同一憑證備具二份以上、各執一份者，每份分別貼用
 *   第 23 條：不貼或貼用不足，除補貼外按漏貼稅額處 5 倍至 15 倍罰鍰
 *   臺中市政府地方稅務局（112-04-19）：共有物分割按參與分割不動產總價值的 1‰
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQStampTax = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var TYPES = {
    realty: { name: "不動產買賣、交換、贈與、分割、設定典權的契據（向地政機關申請登記用）", rate: 0.001, law: "第 5 條第 5 款、第 7 條第 4 款", payer: "立約人或立據人" },
    contract: { name: "承攬契據（例如營建工程承攬契約）", rate: 0.001, law: "第 5 條第 4 款、第 7 條第 3 款", payer: "立約人或立據人" },
    receipt: { name: "銀錢收據", rate: 0.004, law: "第 5 條第 2 款、第 7 條第 2 款", payer: "立據人" },
    bid: { name: "招標人收受押標金收據", rate: 0.001, law: "第 7 條第 2 款", payer: "立據人" },
  };

  /**
   * input: type、amount（憑證所載金額）、copies（各執一份的份數，預設 1）
   */
  function compute(p) {
    var t = TYPES[p.type];
    var amount = C.parseNum(p.amount);
    var copies = C.parseNum(p.copies);
    if (isNaN(copies)) copies = 1;
    var errors = [];
    if (!t) errors.push("請選擇憑證種類。");
    if (!(amount > 0)) errors.push("請填契據或收據上的金額（大於 0）。");
    if (!(copies >= 1) || Math.floor(copies) !== copies) errors.push("份數請填 1 以上的整數。");
    if (errors.length) return { ok: false, errors: errors };
    var per = C.floorYuan(amount * t.rate);
    var total = per * copies;
    var steps = [
      { label: "每份稅額", value: per, detail: C.fmt(amount) + " × " + C.fmtNum(t.rate * 1000) + "‰（印花稅法" + t.law + "），不足 1 元的尾數免貼（第 9 條）" },
      { label: "份數", value: copies, unit: " 份", detail: "同一憑證由雙方或各方各執一份者，每份各別貼用（第 12 條）；通常各自負擔自己持有的那一份" },
      { label: "合計印花稅", value: total },
    ];
    var notes = [];
    if (p.type === "realty") {
      notes.push("只有向地政機關申請物權登記的契約書（俗稱公契）要貼；買賣雙方自行簽的私契不屬第 5 條第 5 款的課稅範圍。");
      notes.push("共有物分割：按參與分割的不動產總價值計算。");
    }
    notes.push("未貼或貼用不足，除補貼外按漏貼稅額處 5 倍至 15 倍罰鍰（印花稅法第 23 條）。稅額較大者可向稽徵機關申請開給繳款書繳納（第 8 條）。");
    return { ok: true, total: total, tax: total, per: per, totalLabel: "應納印花稅（試算）", rows: [["憑證種類", t.name], ["納稅義務人", t.payer]], steps: steps, notes: notes };
  }

  function read(form, h) { return { type: h.str("type"), amount: h.num("amount"), copies: h.str("copies") === "" ? 1 : h.num("copies") }; }
  if (C) C.bind("stamp-tax", read, compute);

  return { compute: compute, TYPES: TYPES };
});
