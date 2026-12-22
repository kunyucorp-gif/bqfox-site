/*
 * 地價稅試算（寶璣建設 bqfox.com）
 * 計算邏輯與畫面共用這一份；scripts/test_calculators2.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js。
 *
 * 依據（2026-12-22 於全國法規資料庫核對）：
 *   土地稅法（G0340096，修正日期 114-01-24）
 *     第 15 條：按每一土地所有權人在每一直轄市或縣（市）轄區內的地價總額計徵
 *     第 16 條：基本稅率 10‰；超過累進起點地價者，超過部分依倍數 15‰、25‰、35‰、45‰、55‰ 累進
 *     第 17 條：自用住宅用地 2‰（都市土地 3 公畝、非都市土地 7 公畝以內部分）
 *     第 18 條：工業、礦業、私立公園、寺廟、加油站、公眾停車場等事業直接使用 10‰
 *     第 19 條：公共設施保留地在保留期間仍為建築使用 6‰（自用住宅仍 2‰；未使用且隔離者免徵）
 *   平均地權條例（D0060009，修正日期 112-02-08）
 *     第 16 條：未申報地價者以公告地價 80% 為申報地價；第 17 條：按申報地價徵收；第 18 條：累進起點地價＝該縣市 7 公畝平均地價
 *
 * 級距（以超過累進起點地價的倍數劃分，逐級累加；與財政部速算公式「課稅地價 × 稅率 － 累進起點地價 × 累進差額」結果相同）：
 *   課稅地價 ≤ 起點 ................... 10‰
 *   超過起點、未達 5 倍 ................ 超過部分 15‰
 *   超過 5 倍至 10 倍 .................. 超過部分 25‰
 *   超過 10 倍至 15 倍 ................. 超過部分 35‰
 *   超過 15 倍至 20 倍 ................. 超過部分 45‰
 *   超過 20 倍以上 ..................... 超過部分 55‰
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQLandValueTax = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  /** 依累進起點地價 A 產生級距表（上限是「課稅地價」的金額） */
  function brackets(A) {
    return [
      { upTo: A, rate: 0.010 },
      { upTo: A * 6, rate: 0.015 },
      { upTo: A * 11, rate: 0.025 },
      { upTo: A * 16, rate: 0.035 },
      { upTo: A * 21, rate: 0.045 },
      { upTo: Infinity, rate: 0.055 },
    ];
  }
  var TIER_TEXT = ["未超過累進起點地價 10‰", "超過起點未達 5 倍部分 15‰", "超過 5 倍至 10 倍部分 25‰", "超過 10 倍至 15 倍部分 35‰", "超過 15 倍至 20 倍部分 45‰", "超過 20 倍以上部分 55‰"];

  /** 一般用地累進稅額（未取整） */
  function generalTax(V, A) { return C.progressive(V, brackets(A)); }

  /**
   * input（金額都是「課稅地價」＝申報地價總額，元）：
   *   general   一般用地地價總額（同一縣市合計，適用累進）
   *   start     該縣市累進起點地價（有一般用地時必填）
   *   selfUse   自用住宅用地（限面積內部分）2‰
   *   reserved  公共設施保留地仍為建築使用（非自用住宅）6‰
   *   business  第 18 條事業直接使用的土地 10‰
   */
  function compute(p) {
    var V = C.parseNum(p.general), A = C.parseNum(p.start);
    var S = C.parseNum(p.selfUse), R = C.parseNum(p.reserved), B = C.parseNum(p.business);
    V = isNaN(V) ? 0 : V; S = isNaN(S) ? 0 : S; R = isNaN(R) ? 0 : R; B = isNaN(B) ? 0 : B;
    var errors = [];
    if (V < 0 || S < 0 || R < 0 || B < 0) errors.push("地價不可為負數。");
    if (V + S + R + B <= 0) errors.push("請至少填一種用地的課稅地價。");
    if (V > 0 && !(A > 0)) errors.push("一般用地要填所在縣市的累進起點地價（大於 0）。");
    if (errors.length) return { ok: false, errors: errors };

    var steps = [], rows = [], total = 0;
    if (V > 0) {
      var g = generalTax(V, A);
      var gTax = C.floorYuan(g.tax);
      var top = g.parts.length - 1;
      steps.push({ label: "一般用地課稅地價", value: V, detail: "累進起點地價 " + C.fmt(A) + " 元，課稅地價是起點的 " + C.fmtNum(Math.round(V / A * 100) / 100) + " 倍" });
      for (var i = 0; i < g.parts.length; i++) {
        var pt = g.parts[i];
        steps.push({ label: TIER_TEXT[i], value: C.floorYuan(pt.amount * 100) / 100, unit: " 元", detail: C.fmt(pt.from) + " 至 " + C.fmt(pt.to) + " 元的部分 " + C.fmt(pt.to - pt.from) + " × " + C.fmtNum(pt.rate * 1000) + "‰" });
      }
      steps.push({ label: "一般用地地價稅", value: gTax, detail: "各級相加，元以下捨去（土地稅法第 16 條）" });
      rows.push(["一般用地適用到的級距", TIER_TEXT[top]]);
      rows.push(["一般用地地價稅", C.fmt(gTax) + " 元"]);
      total += gTax;
    }
    if (S > 0) {
      var sTax = C.floorYuan(S * 0.002);
      steps.push({ label: "自用住宅用地 2‰", value: sTax, detail: C.fmt(S) + " × 2‰（土地稅法第 17 條：都市土地 3 公畝、非都市土地 7 公畝以內；本人、配偶及未成年受扶養親屬以一處為限）" });
      rows.push(["自用住宅用地地價稅", C.fmt(sTax) + " 元"]);
      total += sTax;
    }
    if (R > 0) {
      var rTax = C.floorYuan(R * 0.006);
      steps.push({ label: "公共設施保留地 6‰", value: rTax, detail: C.fmt(R) + " × 6‰（土地稅法第 19 條：保留期間仍為建築使用者；未作任何使用並與使用中土地隔離者免徵）" });
      rows.push(["公共設施保留地地價稅", C.fmt(rTax) + " 元"]);
      total += rTax;
    }
    if (B > 0) {
      var bTax = C.floorYuan(B * 0.010);
      steps.push({ label: "特定事業用地 10‰", value: bTax, detail: C.fmt(B) + " × 10‰（土地稅法第 18 條：工業、礦業、私立公園、寺廟、經核准的加油站與公眾停車場等直接使用，且按目的事業主管機關核定規劃使用）" });
      rows.push(["特定事業用地地價稅", C.fmt(bTax) + " 元"]);
      total += bTax;
    }
    var notes = ["地價稅以每年 8 月 31 日為納稅義務基準日，11 月 1 日起一個月內徵收（土地稅法第 40 條）。自用住宅用地與第 18 條事業用地的特別稅率，要在開徵 40 日前申請，逾期自次年起適用（同法第 41 條）。"];
    return { ok: true, total: total, tax: total, totalLabel: "每年應納地價稅（試算）", rows: rows, steps: steps, notes: notes };
  }

  /** 課稅地價小幫手：公告地價（元／平方公尺）× 面積 × 持分 × 申報比例（未申報 80%） */
  function taxableValue(unit, area, num, den, pct) {
    return unit * area * (num / den) * (pct / 100);
  }

  function read(form, h) {
    return { general: h.num0("general"), start: h.num("start"), selfUse: h.num0("selfUse"), reserved: h.num0("reserved"), business: h.num0("business") };
  }
  function sync(form) {
    var btn = form.querySelector("[data-helper-fill]");
    if (!btn || btn.getAttribute("data-bound")) return;
    btn.setAttribute("data-bound", "1");
    btn.addEventListener("click", function () {
      var n = function (k) { return C.parseNum(form.elements[k].value); };
      var unit = n("hUnit"), area = n("hArea"), num = n("hNum"), den = n("hDen"), pct = n("hPct");
      if (isNaN(pct)) pct = 80;
      var msg = form.querySelector("[data-helper-msg]");
      if (!(unit > 0) || !(area > 0) || !(num > 0) || !(den > 0) || num > den || !(pct > 0)) {
        msg.textContent = "請填公告地價、面積與持分（分子不大於分母）。";
        return;
      }
      var v = Math.round(taxableValue(unit, area, num, den, pct));
      var target = form.elements[form.elements.hTarget.value] || form.elements.general;
      var cur = C.parseNum(target.value);
      target.value = C.fmt((isNaN(cur) ? 0 : cur) + v);
      msg.textContent = "已把 " + C.fmt(v) + " 元加進上面的欄位。";
    });
  }
  if (C) C.bind("land-value-tax", read, compute, sync);

  return { compute: compute, generalTax: generalTax, brackets: brackets, taxableValue: taxableValue };
});
