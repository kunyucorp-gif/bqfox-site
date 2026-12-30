/*
 * 道路用地、公共設施保留地節稅試算（寶璣建設 bqfox.com）
 * 一個檔三個計算機區塊：
 *   data-bq-calc="road-land-donation"      捐地給政府的綜合所得稅列舉扣除
 *   data-bq-calc="road-land-estate-gift"   公設保留地繼承或配偶、直系血親間贈與免徵遺產稅、贈與稅
 *   data-bq-calc="road-land-increment"     公設保留地徵收前移轉免徵土地增值稅
 * 計算邏輯與畫面共用這一份；scripts/test_road_land_tax.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js、estate-gift-tax.js、land-increment-tax.js；
 * 遺產稅、贈與稅與土地增值稅的稅額一律呼叫那兩個檔既有的函式，本檔不另寫稅率表。
 *
 * 依據（2026-12-31 於全國法規資料庫核對）：
 *   所得稅法（G0340003，修正日期 115-09-11）
 *     第 5 條第 2 項：綜合所得稅稅率 5%、12%、20%、30%、40%（級距金額依第 3、4 項每年由財政部公告，本檔不寫金額）
 *     第 17 條第 1 項第 2 款第 2 目之 1：捐贈列舉扣除；「對政府之捐獻，不受金額之限制」
 *     第 17 條之 4：非現金財產捐贈依實際取得成本；未能提出確實憑證等情形，依財政部訂定之標準核定
 *   個人以非現金財產捐贈列報扣除金額之計算及認定標準（G0340141，發布日期 105-11-16）
 *     第 2 條第 1 項第 1 款但書：公共設施保留地及經政府闢為公眾通行道路之土地，依捐贈時公告土地現值百分之十六計算
 *     第 2 條第 2 項：自 106 年度起由各地區國稅局參照實際市場交易情形調整擬訂，報請財政部公告
 *     第 3 條：繼承、遺贈或受贈取得者，以當時課徵遺產稅或贈與稅之價值計算；提不出證明者準用第 2 條
 *   財政部公告 114 年度比例 16%（民國 115 年 4 月 8 日台財稅字第 11504546200 號）
 *   都市計畫法（D0070001，修正日期 110-05-26）第 50 條之 1
 *   遺產及贈與稅法（G0340072，修正日期 115-09-11）第 16 條第 1 款、第 12 款，第 20 條第 1 項第 1 款、第 6 款
 *   土地稅法（G0340096，修正日期 114-01-24）第 39 條第 2 項
 */
(function (root, factory) {
  var node = typeof module === "object" && module.exports;
  var core = node ? require("./bq-calc-core.js") : root.BQCalcCore;
  var eg = node ? require("./estate-gift-tax.js") : root.BQEstateGiftTax;
  var lit = node ? require("./land-increment-tax.js") : root.BQLandIncrementTax;
  var api = factory(core, eg, lit);
  if (node) module.exports = api;
  else root.BQRoadLandTax = api;
})(typeof self !== "undefined" ? self : this, function (C, EG, LIT) {
  "use strict";

  /** 所得稅法第 5 條第 2 項的五級稅率（%） */
  var RATES = [5, 12, 20, 30, 40];
  /** 財政部公告的比例（%）預設值：114 年度 16% */
  var DEFAULT_RATIO = 16;

  function pct(n) { return C.fmtNum(n) + "%"; }

  /**
   * 一、捐地給政府的綜合所得稅列舉扣除
   * input:
   *   value      捐贈時公告土地現值總額（元）
   *   source     "buy" 出價取得／"inherit" 繼承、遺贈或受贈取得
   *   hasProof   true＝能提出證明（出價取得：實際取得成本確實憑證；繼承受贈：遺產稅或贈與稅繳清或免稅證明）
   *   amount     hasProof 時的金額：出價取得填實際取得成本；繼承受贈填當時課徵遺產稅或贈與稅的價值
   *   ratio      比例（%），預設 16
   *   rate       自選邊際稅率（%），限 5、12、20、30、40
   */
  function donation(p) {
    var errors = [];
    var value = C.parseNum(p.value);
    var hasProof = !!p.hasProof;
    var source = p.source === "inherit" ? "inherit" : "buy";
    var amount = C.parseNum(p.amount);
    var ratio = p.ratio === undefined || p.ratio === null || p.ratio === "" ? DEFAULT_RATIO : C.parseNum(p.ratio);
    var rate = C.parseNum(p.rate);
    if (hasProof) {
      if (!(amount > 0)) errors.push(source === "buy" ? "請填實際取得成本（大於 0）。" : "請填繼承或受贈時課徵遺產稅或贈與稅的價值（大於 0）。");
      if (!isNaN(value) && value < 0) errors.push("公告土地現值不可為負數。");
    } else {
      if (!(value > 0)) errors.push("請填捐贈時公告土地現值總額（大於 0）。");
      if (!(ratio > 0 && ratio <= 100)) errors.push("比例請填 0 到 100 之間的數字（114 年度為 16）。");
    }
    if (RATES.indexOf(rate) < 0) errors.push("請選邊際稅率（5%、12%、20%、30%、40%）。");
    if (errors.length) return { ok: false, errors: errors };

    var steps = [], rows = [], notes = [];
    var ded, basis;
    if (hasProof && source === "buy") {
      ded = C.floorYuan(amount);
      basis = "實際取得成本";
      steps.push({ label: "可列報的捐贈扣除額", value: ded, detail: "能提出實際取得成本的確實憑證，以實際取得成本為準（所得稅法第 17 條之 4 第 1 項；認定標準第 2 條第 1 項本文）" });
    } else if (hasProof) {
      ded = C.floorYuan(amount);
      basis = "繼承或受贈時課徵遺產稅、贈與稅的價值";
      steps.push({ label: "可列報的捐贈扣除額", value: ded, detail: "繼承、遺贈或受贈取得，能提出遺產稅或贈與稅繳清證明書或核定免稅證明書，以當時課稅的價值計算（認定標準第 3 條）" });
    } else {
      ded = C.floorYuan(value * ratio / 100);
      basis = "公告土地現值 × " + pct(ratio);
      steps.push({ label: "捐贈時公告土地現值總額", value: value });
      steps.push({ label: "可列報的捐贈扣除額", value: ded, detail: "公告土地現值 " + C.fmt(value) + " 元 × " + pct(ratio) + "（認定標準第 2 條第 1 項第 1 款但書" + (source === "inherit" ? "，繼承受贈而提不出證明者依第 3 條第 2 項準用" : "") + "；比例以財政部當年度公告為準），元以下捨去" });
    }
    var save = C.floorYuan(ded * rate / 100);
    steps.push({ label: "約可少繳的綜合所得稅", value: save, detail: "扣除額 " + C.fmt(ded) + " 元 × 邊際稅率 " + rate + "%（粗估），元以下捨去" });
    rows.push(["扣除額的計算基礎", basis]);
    rows.push(["自選邊際稅率", rate + "%"]);
    if (hasProof && value > 0 && source === "buy") {
      var alt = C.floorYuan(value * DEFAULT_RATIO / 100);
      rows.push(["對照：若改按公告土地現值 16%", C.fmt(alt) + " 元（有確實憑證時不適用）"]);
    }
    notes.push("這是粗估：實際少繳的稅，要看扣除後的所得淨額落在哪一級，扣除額較大時可能跨越兩級以上。");
    notes.push("列舉扣除和標準扣除只能擇一（所得稅法第 17 條第 1 項第 2 款），列舉扣除合計要高於當年度標準扣除額，捐地才有實際節稅效果。");
    notes.push("對政府的捐獻不受綜合所得總額 20% 的限制（所得稅法第 17 條第 1 項第 2 款第 2 目之 1 但書）。");
    if (hasProof && source === "buy") notes.push("捐贈時的價值與取得成本有顯著差異時，由稽徵機關參照實際市場交易情形查核認定（認定標準第 4 條）。");
    return { ok: true, total: save, deduction: ded, save: save, totalLabel: "約可少繳的綜合所得稅（粗估）", rows: rows, steps: steps, notes: notes };
  }

  /**
   * 二、公設保留地繼承或配偶、直系血親間贈與（都市計畫法第 50 條之 1）
   * input:
   *   kind       "estate" 遺產稅／"gift" 贈與稅
   *   year       發生年度（民國或西元，交給 estate-gift-tax.js 查財政部公告）
   *   other      其他遺產總額（或同年度其他贈與總額），元
   *   reserved   公設保留地價值（公告土地現值），元
   *   relation   贈與時：「lineal」直系血親／「spouse」配偶／「other」其他人
   *   spouse、descendants、parents  遺產稅時：有無配偶、直系血親卑親屬人數、父母人數（交給既有遺產稅函式扣除）
   */
  function estateGift(p) {
    var errors = [];
    var kind = p.kind === "gift" ? "gift" : "estate";
    var other = C.parseNum(p.other), reserved = C.parseNum(p.reserved);
    if (isNaN(other) || other < 0) errors.push(kind === "estate" ? "請填其他遺產總額（沒有填 0）。" : "請填同年度其他贈與總額（沒有填 0）。");
    if (!(reserved > 0)) errors.push("請填公設保留地價值（大於 0）。");
    if (errors.length) return { ok: false, errors: errors };
    var steps = [], rows = [], notes = [];
    var withRes, without, exemptApplies = true;
    if (kind === "estate") {
      var base = { year: p.year, spouse: !!p.spouse, descendants: C.parseNum(p.descendants) || 0, parents: C.parseNum(p.parents) || 0 };
      var a = EG.estate(Object.assign({}, base, { gross: other + reserved }));
      var b = EG.estate(Object.assign({}, base, { gross: other + reserved, excluded: reserved }));
      if (!a.ok || !b.ok) return { ok: false, errors: (a.errors || b.errors || ["無法計算。"]) };
      withRes = a; without = b;
      steps.push({ label: "若保留地計入遺產總額：應納遺產稅", value: a.tax, detail: "遺產總額 " + C.fmt(other + reserved) + " 元，用遺產稅計算機同一套算法（" + (a.rows[0] ? a.rows[0][1] : "") + "）" });
      steps.push({ label: "依都市計畫法第 50 條之 1 免徵：應納遺產稅", value: b.tax, detail: "保留地 " + C.fmt(reserved) + " 元不計入，只就其他遺產 " + C.fmt(other) + " 元計算" });
      notes.push("免徵不等於不用申報：仍要在被繼承人死亡之次日起 6 個月內申報遺產稅（遺產及贈與稅法第 23 條），把保留地列入並主張免徵。");
      notes.push("本區塊只帶入配偶、子女、父母與喪葬費扣除；其他扣除項目請到遺產稅計算機逐項填寫。");
    } else {
      var rel = p.relation === "spouse" ? "spouse" : p.relation === "other" ? "other" : "lineal";
      var g = { year: p.year };
      if (rel === "spouse") {
        var s1 = EG.gift(Object.assign({}, g, { total: other + reserved, excluded: other + reserved }));
        if (!s1.ok) return s1;
        withRes = s1; without = s1;
        steps.push({ label: "配偶相互贈與：應納贈與稅", value: s1.tax, detail: "配偶相互贈與的財產本來就不計入贈與總額（遺產及贈與稅法第 20 條第 1 項第 6 款），計入或不計入保留地結果相同" });
        notes.push("配偶之間的贈與另有遺產及贈與稅法第 20 條第 1 項第 6 款可不計入，都市計畫法第 50 條之 1 的免徵在這裡不會再多省稅。");
      } else {
        var a2 = EG.gift(Object.assign({}, g, { total: other + reserved }));
        var b2 = rel === "lineal" ? EG.gift(Object.assign({}, g, { total: other + reserved, excluded: reserved })) : a2;
        if (!a2.ok || !b2.ok) return { ok: false, errors: (a2.errors || b2.errors || ["無法計算。"]) };
        withRes = a2; without = b2;
        steps.push({ label: "若保留地計入贈與總額：應納贈與稅", value: a2.tax, detail: "同一贈與人當年度贈與總額 " + C.fmt(other + reserved) + " 元，用贈與稅計算機同一套算法（" + (a2.rows[0] ? a2.rows[0][1] : "") + "）" });
        if (rel === "lineal") {
          steps.push({ label: "依都市計畫法第 50 條之 1 免徵：應納贈與稅", value: b2.tax, detail: "保留地 " + C.fmt(reserved) + " 元不計入，只就其他贈與 " + C.fmt(other) + " 元計算" });
        } else {
          exemptApplies = false;
          steps.push({ label: "贈與給配偶、直系血親以外的人：不適用免徵", value: a2.tax, detail: "都市計畫法第 50 條之 1 只限繼承，或配偶、直系血親間的贈與；兄弟姊妹、姻親等要依一般規定計算" });
        }
        notes.push("贈與稅以贈與人為納稅義務人（遺產及贈與稅法第 7 條），超過免稅額的贈與要在贈與行為發生後 30 日內申報（第 24 條）；免徵的保留地也要申報取得證明，才能辦移轉登記。");
      }
    }
    var save = Math.max(0, withRes.tax - without.tax);
    steps.push({ label: "兩者相差（免徵省下的稅）", value: save, detail: "計入時稅額 － 不計入時稅額" });
    rows.push(["保留地是否適用免徵", exemptApplies ? "適用（以稽徵機關認定為準）" : "不適用"]);
    rows.push(["計入保留地時稅額", C.fmt(withRes.tax) + " 元"]);
    rows.push(["不計入保留地時稅額", C.fmt(without.tax) + " 元"]);
    notes.push("保留地必須是依都市計畫指定的公共設施保留地；已被徵收、變成補償費的部分是現金，要計入遺產或贈與總額。");
    return { ok: true, total: save, save: save, taxWith: withRes.tax, taxWithout: without.tax, exempt: exemptApplies, totalLabel: kind === "estate" ? "免徵省下的遺產稅（試算）" : "免徵省下的贈與稅（試算）", rows: rows, steps: steps, notes: notes };
  }

  /**
   * 三、公設保留地徵收前移轉免徵土地增值稅（土地稅法第 39 條第 2 項）
   * input 與 land-increment-tax.js 的 compute 相同：declared、previous、cpi、deductions、years
   * （本區塊示意一般用地稅率，不計自用住宅）
   */
  function increment(p) {
    var r = LIT.compute({ declared: C.parseNum(p.declared), previous: C.parseNum(p.previous), cpi: C.parseNum(p.cpi), deductions: C.parseNum(p.deductions) || 0, years: C.parseNum(p.years) || 0, selfUse: false });
    if (!r.ok) return { ok: false, errors: r.errors };
    var steps = [], rows = [], notes = [];
    steps.push({ label: "土地漲價總數額", value: r.gain, detail: "申報移轉現值 － 原規定地價或前次移轉現值 × 物價指數 ÷ 100 － 可減除費用（用土地增值稅計算機同一套算法）" });
    steps.push({ label: "若不是公設保留地：應納土地增值稅", value: r.tax, detail: r.gain > 0 ? "一般用地稅率第 " + r.tier + " 級" + (r.reduction ? "，長期持有減徵 " + r.reduction * 100 + "%" : "") : "沒有漲價，不產生土地增值稅" });
    steps.push({ label: "是公設保留地、尚未被徵收前移轉：應納土地增值稅", value: 0, detail: "土地稅法第 39 條第 2 項準用第 1 項前段，免徵土地增值稅" });
    rows.push(["一般情形稅額", C.fmt(r.tax) + " 元"]);
    rows.push(["公設保留地徵收前移轉", "免徵（以稽徵機關認定為準）"]);
    notes.push("但書：經變更為非公共設施保留地後再移轉時，以該土地第一次免徵土地增值稅前之原規定地價或最近一次課徵土地增值稅時核定之申報移轉現值為原地價，計算漲價總數額，課徵土地增值稅（土地稅法第 39 條第 2 項但書）。免徵的漲價等於延後到解編後再移轉時一起算。");
    notes.push("免徵要在申報移轉現值時一併申請；本區塊只示意一般用地稅率，自用住宅用地稅率請用土地增值稅計算機。");
    return { ok: true, total: r.tax, save: r.tax, generalTax: r.tax, gain: r.gain, totalLabel: "徵收前移轉免徵的土地增值稅（試算）", rows: rows, steps: steps, notes: notes };
  }

  // ───────── 畫面 ─────────
  if (C && typeof document !== "undefined") {
    C.bind("road-land-donation", function (f, h) {
      return { value: h.num("value"), source: h.str("source"), hasProof: h.str("hasProof") === "1", amount: h.num("amount"), ratio: h.str("ratio") === "" ? DEFAULT_RATIO : h.num("ratio"), rate: h.num("rate") };
    }, donation, function (form) {
      var on = form.elements.hasProof && form.elements.hasProof.value === "1";
      var src = form.elements.source ? form.elements.source.value : "buy";
      var box = form.querySelector("[data-proof-box]"), rbox = form.querySelector("[data-ratio-box]");
      if (box) box.hidden = !on;
      if (rbox) rbox.hidden = on;
      var lab = form.querySelector("[data-amount-label]");
      if (lab) lab.textContent = src === "inherit" ? "繼承或受贈時課徵遺產稅、贈與稅的價值（元）" : "實際取得成本（元）";
      var pl = form.querySelector("[data-proof-label]");
      if (pl) pl.textContent = src === "inherit" ? "能提出遺產稅或贈與稅繳清證明書或核定免稅證明書嗎？" : "有沒有實際取得成本的確實憑證？";
    });
    C.bind("road-land-estate-gift", function (f, h) {
      return { kind: h.str("kind"), year: h.str("year"), other: h.num0("other"), reserved: h.num("reserved"), relation: h.str("relation"), spouse: h.str("spouse") === "1", descendants: h.num0("descendants"), parents: h.num0("parents") };
    }, estateGift, function (form) {
      var g = form.elements.kind && form.elements.kind.value === "gift";
      var eb = form.querySelector("[data-estate-box]"), gb = form.querySelector("[data-gift-box]");
      if (eb) eb.hidden = g;
      if (gb) gb.hidden = !g;
      var lab = form.querySelector("[data-other-label]");
      if (lab) lab.textContent = g ? "同一贈與人當年度其他贈與總額（元）" : "保留地以外的其他遺產總額（元）";
    });
    C.bind("road-land-increment", function (f, h) {
      return { declared: h.num("declared"), previous: h.num("previous"), cpi: h.num("cpi"), deductions: h.num0("deductions"), years: h.num0("years") };
    }, increment);
  }

  return { donation: donation, estateGift: estateGift, increment: increment, RATES: RATES, DEFAULT_RATIO: DEFAULT_RATIO };
});
