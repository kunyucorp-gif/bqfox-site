/*
 * 土地登記規費試算（寶璣建設 bqfox.com）
 * 計算邏輯與畫面共用這一份；scripts/test_calculators2.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js。
 *
 * 依據（2026-12-22 於全國法規資料庫核對）：
 *   土地法（D0060001，修正日期 113-08-07）
 *     第 73 條第 2 項：權利變更後 1 個月內聲請；繼承登記自繼承開始之日起 6 個月內；
 *                      逾期每逾 1 個月得處應納登記費額 1 倍罰鍰，上限 20 倍
 *     第 76 條：權利變更登記按申報地價或權利價值千分之一繳納登記費
 *     第 77 條、第 67 條：書狀費依中央地政機關所定
 *     第 78 條：土地重劃、更正、消滅、塗銷、更名、住址變更、標示變更、限制登記免繳登記費
 *   土地登記規則（D0060003，修正日期 110-07-13）
 *     第 45 條：登記規費＝登記費、書狀費、工本費及閱覽費
 *     第 46 條：登記費未滿 1 元者不予計收
 *     第 48 條：建物所有權第一次登記，權利價值以使用執照工程造價（未實施建管地區：房屋現值）為準
 *     第 50 條：逾期罰鍰依土地法計收，不能歸責於申請人的期間應予扣除
 *   土地或建築改良物權利書狀及申請應用地籍資料規費收費標準（D0060122，修正日期 112-04-20）第 2 條：書狀費每張 80 元
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQLandRegistrationFee = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var RATE = 0.001, CERT_FEE = 80, MAX_TIMES = 20;
  var EXEMPT = ["因土地重劃之變更登記", "更正登記", "消滅登記", "塗銷登記", "更名登記", "住址變更登記", "標示變更登記", "限制登記"];

  /**
   * input:
   *   landValue      土地申報地價總額（申報地價 × 面積 × 持分）
   *   buildingValue  建物權利價值（申請書所填；第一次登記以使用執照工程造價為準）
   *   certs          書狀張數
   *   lateMonths     逾期月數（已扣除不能歸責於申請人的期間）
   *   exempt         true＝屬土地法第 78 條免繳登記費的登記
   */
  function compute(p) {
    var land = C.parseNum(p.landValue), bld = C.parseNum(p.buildingValue), certs = C.parseNum(p.certs), months = C.parseNum(p.lateMonths);
    land = isNaN(land) ? 0 : land; bld = isNaN(bld) ? 0 : bld; certs = isNaN(certs) ? 0 : certs; months = isNaN(months) ? 0 : months;
    var errors = [];
    if (land < 0 || bld < 0) errors.push("價值不可為負數。");
    if (!p.exempt && land + bld <= 0) errors.push("請填土地申報地價總額或建物權利價值。");
    if (certs < 0 || Math.floor(certs) !== certs) errors.push("書狀張數請填 0 以上的整數。");
    if (months < 0 || Math.floor(months) !== months) errors.push("逾期月數請填 0 以上的整數。");
    if (errors.length) return { ok: false, errors: errors };
    var steps = [], rows = [];
    var value = land + bld;
    var fee = p.exempt ? 0 : C.floorYuan(value * RATE);
    if (p.exempt) steps.push({ label: "登記費", value: 0, detail: "屬土地法第 78 條免繳登記費的登記（" + EXEMPT.join("、") + "）" });
    else {
      steps.push({ label: "計費價值", value: value, detail: "土地申報地價總額 " + C.fmt(land) + " ＋ 建物權利價值 " + C.fmt(bld) });
      steps.push({ label: "登記費", value: fee, detail: C.fmt(value) + " × 千分之一（土地法第 76 條），元以下不計" });
    }
    var certFee = certs * CERT_FEE;
    steps.push({ label: "書狀費", value: certFee, detail: certs + " 張 × 80 元（權利書狀規費收費標準第 2 條）" });
    var times = Math.min(months, MAX_TIMES), fine = fee * times;
    if (months > 0) steps.push({ label: "逾期罰鍰", value: fine, detail: "逾期 " + months + " 個月 × 登記費 1 倍，上限 20 倍（土地法第 73 條第 2 項）" + (months > MAX_TIMES ? "，已達上限" : "") });
    var total = fee + certFee + fine;
    steps.push({ label: "合計", value: total });
    rows.push(["登記費", C.fmt(fee) + " 元"]);
    rows.push(["書狀費", C.fmt(certFee) + " 元"]);
    if (months > 0) rows.push(["逾期罰鍰", C.fmt(fine) + " 元"]);
    var notes = [
      "申請期限：權利變更後 1 個月內；繼承登記自繼承開始之日起 6 個月內（土地法第 73 條）。逾期月數要扣除不能歸責於申請人的期間（土地登記規則第 50 條）。",
      "本試算只含地政事務所收的規費；地政士代辦費、謄本費、契稅與土地增值稅等另計。",
    ];
    return { ok: true, total: total, fee: fee, certFee: certFee, fine: fine, totalLabel: "土地登記規費合計（試算）", rows: rows, steps: steps, notes: notes };
  }

  function read(form, h) {
    return { landValue: h.num0("landValue"), buildingValue: h.num0("buildingValue"), certs: h.str("certs") === "" ? 0 : h.num("certs"), lateMonths: h.num0("lateMonths"), exempt: h.str("exempt") === "1" };
  }
  function sync(form) {
    var btn = form.querySelector("[data-helper-fill]");
    if (!btn || btn.getAttribute("data-bound")) return;
    btn.setAttribute("data-bound", "1");
    btn.addEventListener("click", function () {
      var n = function (k) { return C.parseNum(form.elements[k].value); };
      var unit = n("hUnit"), area = n("hArea"), num = n("hNum"), den = n("hDen");
      var msg = form.querySelector("[data-helper-msg]");
      if (!(unit > 0) || !(area > 0) || !(num > 0) || !(den > 0) || num > den) { msg.textContent = "請填申報地價、面積與持分（分子不大於分母）。"; return; }
      var v = Math.round(unit * area * num / den);
      var cur = C.parseNum(form.elements.landValue.value);
      form.elements.landValue.value = C.fmt((isNaN(cur) ? 0 : cur) + v);
      msg.textContent = "已把 " + C.fmt(v) + " 元加進土地申報地價總額。";
    });
  }
  if (C) C.bind("land-registration-fee", read, compute, sync);

  return { compute: compute, EXEMPT: EXEMPT };
});
