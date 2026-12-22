/*
 * 房地合一稅（個人）試算（寶璣建設 bqfox.com）
 * 計算邏輯與畫面共用這一份；scripts/test_calculators2.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js。
 *
 * 依據（2026-12-22 於全國法規資料庫核對；所得稅法 G0340003，相關條文 110-04-28 修正、110-07-01 施行，
 *       其後 113、114、115 年修正未涉及下列條文）：
 *   第 4 條之 4：105-01-01 以後取得的房屋、土地才適用
 *   第 4 條之 5 第 1 項：自住房地（持有並居住連續滿 6 年等）免稅額 400 萬元；第 2～4 款農地、被徵收、公設保留地免稅
 *   第 14 條之 4 第 1 項：所得額 ＝ 成交價額 － 原始取得成本 － 取得、改良及移轉費用
 *   第 14 條之 4 第 3 項：課稅所得 ＝ 所得額 － 依公告土地現值計算的土地漲價總數額；稅率
 *       境內居住者：2 年以內 45%、超過 2 年未逾 5 年 35%、超過 5 年未逾 10 年 20%、超過 10 年 15%；
 *                   非自願因素、合建、都更危老（5 年以下）20%；自住超過 400 萬元部分 10%
 *       非境內居住者：2 年以內 45%、超過 2 年 35%
 *   第 14 條之 4 第 4 項：繼承或受遺贈取得者，得將被繼承人或遺贈人持有期間合併計算
 *   第 14 條之 6：未提示費用證明者，按成交價額 3% 計算，以 30 萬元為限
 *   財政部 104-08-19 台財稅字第 10404620870 號令：被繼承人於 104-12-31 以前取得、105 年以後繼承者，不屬房地合一範圍
 *   財政部新聞稿「買賣取得之房地，取得日以完成所有權移轉登記日為準」
 *   持有期間：財政部北區國稅局講義例示「105 年 7 月 1 日至 110 年 6 月 30 日，計 5 年」⇒
 *     本試算以「交易日早於取得日滿 N 年的同月同日」為 N 年以內，當天或之後為超過 N 年。
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQHouseLandTax = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var NEW_REGIME_START = { y: 2016, m: 1, d: 1 };   // 105-01-01
  var V2_START = { y: 2021, m: 7, d: 1 };           // 110-07-01（2.0 版施行）
  var SELF_EXEMPT = 4000000;                        // 第 4 條之 5 第 1 項但書
  var PRESUME_RATE = 0.03, PRESUME_CAP = 300000;    // 第 14 條之 6

  /** 交易日是否「超過」取得日起 n 年（交易日 ≥ 取得日加 n 年的同月同日） */
  function over(start, sale, n) { return C.cmpDate(sale, C.addYears(start, n)) >= 0; }

  /** 持有期間 → 一般稅率（境內／非境內） */
  function holdingRate(start, sale, resident) {
    if (!resident) return over(start, sale, 2) ? { rate: 0.35, text: "非境內居住者，持有超過 2 年" } : { rate: 0.45, text: "非境內居住者，持有 2 年以內" };
    if (!over(start, sale, 2)) return { rate: 0.45, text: "持有 2 年以內" };
    if (!over(start, sale, 5)) return { rate: 0.35, text: "持有超過 2 年、未逾 5 年" };
    if (!over(start, sale, 10)) return { rate: 0.20, text: "持有超過 5 年、未逾 10 年" };
    return { rate: 0.15, text: "持有超過 10 年" };
  }

  /**
   * input:
   *   acqDate   取得日（所有權移轉登記日；繼承為繼承開始日）
   *   saleDate  交易日（所有權移轉登記日）
   *   price     成交價額
   *   cost      原始取得成本（繼承或受贈：繼承或受贈時房屋評定現值＋公告土地現值按物價指數調整後的價值）
   *   expenses  取得、改良及移轉費用；留空（NaN／null）⇒ 按第 14 條之 6 推計 3%、上限 30 萬元
   *   landGain  依公告土地現值計算的土地漲價總數額（土地增值稅單上）
   *   resident  true＝中華民國境內居住之個人
   *   source    "buy" 出價取得／"gift" 受贈／"inherit" 繼承／"bequest" 受遺贈
   *   decedentAcqDate 被繼承人或遺贈人取得日（繼承、受遺贈時選填，用來合併持有期間）
   *   selfUse   true＝符合第 4 條之 5 第 1 項第 1 款自住房地（境內居住者）
   *   special   "" 無／"involuntary" 非自願因素／"coop" 自有土地與營利事業合建／"urban" 都更危老
   *   exempt    "" 無／"farm" 農地不課徵土增稅／"expropriated" 被徵收或協議價購／"reserved" 公設保留地
   */
  function compute(p) {
    var errors = [];
    var acq = C.parseDate(p.acqDate), sale = C.parseDate(p.saleDate);
    if (!acq) errors.push("請填取得日（例如 2021-07-01 或民國 110/7/1）。");
    if (!sale) errors.push("請填交易日（例如 2026-12-22 或民國 115/12/22）。");
    if (acq && sale && C.cmpDate(sale, acq) < 0) errors.push("交易日不可早於取得日。");
    var price = C.parseNum(p.price), cost = C.parseNum(p.cost);
    if (!(price >= 0)) errors.push("請填成交價額。");
    if (!(cost >= 0)) errors.push("請填取得成本。");
    var source = p.source || "buy", resident = p.resident !== false;
    var dec = (source === "inherit" || source === "bequest") && p.decedentAcqDate ? C.parseDate(p.decedentAcqDate) : null;
    if ((source === "inherit" || source === "bequest") && p.decedentAcqDate && !dec) errors.push("被繼承人（遺贈人）取得日格式不對。");
    if (dec && acq && C.cmpDate(dec, acq) > 0) errors.push("被繼承人（遺贈人）取得日不可晚於您的取得日。");
    if (errors.length) return { ok: false, errors: errors };
    if (C.cmpDate(sale, V2_START) < 0) return { ok: false, errors: ["本試算適用 2021-07-01（民國 110 年 7 月 1 日）以後的交易（房地合一 2.0）。"] };

    var steps = [], rows = [], notes = [];
    // 一、適用範圍
    if (C.cmpDate(acq, NEW_REGIME_START) < 0) {
      return done(0, "不適用房地合一稅", [["適用範圍", "取得日在 2016-01-01 以前，不屬所得稅法第 4 條之 4 的房地合一課稅範圍"]],
        [{ label: "判斷", value: "舊制", detail: "105 年 1 月 1 日以前取得的房屋，出售時房屋部分的財產交易所得併入綜合所得總額申報；土地部分不課所得稅（另有土地增值稅）。本計算機不試算舊制。" }], []);
    }
    if (source === "inherit" && dec && C.cmpDate(dec, NEW_REGIME_START) < 0) {
      return done(0, "不適用房地合一稅", [["適用範圍", "被繼承人在 2016-01-01 以前取得"]],
        [{ label: "判斷", value: "舊制", detail: "依財政部 104 年 8 月 19 日台財稅字第 10404620870 號令，被繼承人於 104 年 12 月 31 日以前取得、您於 105 年以後繼承的房地，不屬房地合一課稅範圍，房屋部分依舊制併入綜合所得。符合自住條件者另有選擇新制的規定，請洽國稅局。" }], []);
    }
    if (p.exempt) {
      var exName = { farm: "符合農業發展條例第 37 條、第 38 條之 1 得申請不課徵土地增值稅的土地", expropriated: "被徵收或被徵收前先行協議價購的土地及其土地改良物", reserved: "尚未被徵收前移轉的都市計畫公共設施保留地" }[p.exempt];
      return done(0, "免納房地合一稅", [["免稅依據", "所得稅法第 4 條之 5 第 1 項"]],
        [{ label: "免稅", value: "", detail: exName + "，免納所得稅；依同條第 2 項，有交易損失也不能扣抵，且不適用第 14 條之 5 申報規定。" }], []);
    }

    // 二、持有期間
    var start = dec || acq;
    steps.push({ label: "持有期間起算日", value: C.fmtDate(start), detail: dec ? "依所得稅法第 14 條之 4 第 4 項，合併計算被繼承人（遺贈人）的持有期間" : "原則以完成所有權移轉登記日為取得日" });
    steps.push({ label: "交易日", value: C.fmtDate(sale) });

    // 三、所得額
    var exp = C.parseNum(p.expenses), presumed = false;
    if (isNaN(exp) || p.expenses === "" || p.expenses === null || p.expenses === undefined) {
      exp = Math.min(price * PRESUME_RATE, PRESUME_CAP);
      presumed = true;
    }
    var income = price - cost - exp;
    steps.push({ label: "費用", value: exp, detail: presumed ? "未填費用：按所得稅法第 14 條之 6，以成交價額 3% 計算、上限 30 萬元（這是未提示證明時稽徵機關的核定方式；有單據者以實際費用列報較準）" : "您填的取得、改良及移轉費用（仲介費、代書費、契稅、印花稅、規費等）" });
    steps.push({ label: "房地交易所得額", value: income, detail: "成交價額 " + C.fmt(price) + " － 取得成本 " + C.fmt(cost) + " － 費用 " + C.fmt(exp) });
    var landGain = Math.max(0, C.parseNum(p.landGain) || 0);
    var taxable = income - landGain;
    steps.push({ label: "減除土地漲價總數額", value: landGain, detail: "依土地稅法第 30 條第 1 項公告土地現值計算的土地漲價總數額（已課土地增值稅的部分），所得稅法第 14 條之 4 第 3 項" });
    if (income <= 0) {
      notes.push("交易損失可以自交易日以後 3 年內的房地交易所得中減除（所得稅法第 14 條之 4 第 2 項）；不論有無應納稅額，都要在完成移轉登記次日起 30 日內申報（第 14 條之 5）。");
      return done(0, "應納房地合一稅", [["房地交易所得額", C.fmt(income) + " 元（損失）"]], steps, notes);
    }
    if (taxable <= 0) {
      steps.push({ label: "課稅所得", value: 0, detail: "所得額減除土地漲價總數額後沒有餘額" });
      notes.push("沒有應納稅額仍要在完成移轉登記次日起 30 日內申報（所得稅法第 14 條之 5）。");
      return done(0, "應納房地合一稅", [["課稅所得", "0 元"]], steps, notes);
    }
    steps.push({ label: "課稅所得", value: taxable });

    // 四、稅率
    var tax, rateText;
    if (resident && p.selfUse) {
      var over4m = Math.max(0, taxable - SELF_EXEMPT);
      tax = C.floorYuan(over4m * 0.10);
      rateText = "自住房地：400 萬元以下免稅，超過部分 10%";
      steps.push({ label: "自住房地免稅額", value: Math.min(taxable, SELF_EXEMPT), detail: "所得稅法第 4 條之 5 第 1 項第 1 款：本人、配偶或未成年子女辦竣戶籍登記、持有並居住連續滿 6 年，交易前 6 年內無出租或營業使用，且 6 年內未曾適用" });
      steps.push({ label: "超過 400 萬元部分 × 10%", value: tax, detail: C.fmt(over4m) + " × 10%，元以下捨去（第 14 條之 4 第 3 項第 1 款第 8 目）" });
    } else {
      var hr = holdingRate(start, sale, resident);
      var rate = hr.rate;
      rateText = hr.text + " " + Math.round(hr.rate * 100) + "%";
      if (resident && p.special && !over(start, sale, 5) && rate > 0.20) {
        rate = 0.20;
        rateText = { involuntary: "因財政部公告的調職、非自願離職或其他非自願性因素，持有 5 年以下", coop: "以自有土地與營利事業合作興建，自土地取得日起 5 年內完成並銷售", urban: "參與都市更新或危老重建，興建完成後第一次移轉且持有 5 年以下" }[p.special] + " 20%";
      }
      if (!resident && p.selfUse) notes.push("自住房地 400 萬元免稅額只適用境內居住的個人，本次未套用。");
      if (!resident && p.special) notes.push("非自願、合建、都更危老的 20% 稅率只適用境內居住的個人，本次未套用。");
      if (resident && p.special && over(start, sale, 5)) notes.push("持有已超過 5 年，一般稅率已是 20% 以下，不需要另外適用 20% 的例外稅率。");
      tax = C.floorYuan(taxable * rate);
      steps.push({ label: "適用稅率", value: rate * 100, unit: "%", detail: rateText + "（所得稅法第 14 條之 4 第 3 項）" });
      steps.push({ label: "應納稅額", value: tax, detail: "課稅所得 " + C.fmt(taxable) + " × " + Math.round(rate * 100) + "%，元以下捨去" });
    }
    rows.push(["課稅所得", C.fmt(taxable) + " 元"]);
    rows.push(["適用稅率", rateText]);
    notes.push("申報期限：完成所有權移轉登記日的次日起 30 日內，向國稅局申報並繳納（所得稅法第 14 條之 5）。");
    return done(tax, "應納房地合一稅", rows, steps, notes);

    function done(t, label, r, s, n) {
      return { ok: true, total: t, tax: t, totalLabel: label + "（試算）", rows: r, steps: s, notes: n, taxable: typeof taxable === "number" ? Math.max(0, taxable) : 0 };
    }
  }

  function read(form, h) {
    return {
      acqDate: h.str("acqDate"), saleDate: h.str("saleDate"), price: h.num("price"), cost: h.num("cost"),
      expenses: h.str("expenses") === "" ? null : h.num("expenses"), landGain: h.num0("landGain"),
      resident: h.str("resident") !== "0", source: h.str("source") || "buy", decedentAcqDate: h.str("decedentAcqDate"),
      selfUse: h.str("selfUse") === "1", special: h.str("special"), exempt: h.str("exempt"),
    };
  }
  function sync(form) {
    var s = form.elements.source ? form.elements.source.value : "buy";
    var box = form.querySelector("[data-dec-box]");
    if (box) box.hidden = !(s === "inherit" || s === "bequest");
  }
  if (C) C.bind("house-land-tax", read, compute, sync);

  return { compute: compute, holdingRate: holdingRate, over: over };
});
