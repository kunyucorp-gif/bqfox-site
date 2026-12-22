/*
 * 遺產稅、贈與稅試算（寶璣建設 bqfox.com）
 * 一個檔兩個計算機：data-bq-calc="estate-tax" 與 data-bq-calc="gift-tax"。
 * 計算邏輯與畫面共用這一份；scripts/test_calculators2.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js。
 *
 * 依據（2026-12-22 於全國法規資料庫核對；遺產及贈與稅法 G0340072，修正日期 115-09-11）：
 *   第 10 條：價值以死亡或贈與時的時價為準；土地以公告土地現值或評定標準價格、房屋以評定標準價格為準
 *   第 12 條之 1：免稅額、課稅級距、不計入遺產總額金額、各項扣除額，由財政部每年 12 月底前依物價指數公告次年適用金額
 *   第 13 條：遺產稅 10%／15%／20% 三級（條文原始級距 5,000 萬元、1 億元）
 *   第 16 條：不計入遺產總額（日常生活器具、職業工具等）
 *   第 17 條：配偶、直系血親卑親屬（未成年者按距成年年數加扣）、父母、重度身障、受扶養兄弟姊妹祖父母、農業用地、
 *             死亡前應納稅捐罰鍰、未償債務、喪葬費、執行遺囑及管理遺產費用；第 2 項：境外國民或外國人不適用第 1～7 款
 *   第 17 條之 1：配偶剩餘財產差額分配請求權得自遺產總額扣除
 *   第 18 條：免稅額（軍警公教因執行職務死亡者加倍）
 *   第 19 條：贈與稅三級（條文原始級距 2,500 萬元、5,000 萬元）；一年內二次以上贈與合併計算，減除已繳稅額
 *   第 21 條：附有負擔的贈與，受贈人負擔部分自贈與額扣除；第 22 條：贈與稅免稅額
 *
 * 財政部公告金額（逐年，單位元）：
 *   113 年：財政部公告（112 年 11 月），即 114 年一覽表的「調整前」欄
 *   114 年：財政部 113-11-28 製表「114年發生繼承或贈與案件適用免稅額、課稅級距金額、不計入遺產總額及各項扣除額之金額一覽表」
 *           https://www.mof.gov.tw/singlehtml/384fb3077bb349ea973e7fc6f13b6974?cntId=b7b5105ddf0848bbaf8e7a174fb6d385
 *   115 年：財政部 114-11-27 公告，各項金額均未達調整標準，與 114 年相同
 *           https://www.dot.gov.tw/singlehtml/ch26?cntId=266ef2de8dd54f9494bd5c399b3f323a
 *   116 年：財政部 115-12-01 公告（附表 115-12-01 製表），只調整遺產稅、贈與稅免稅額
 *           https://www.mof.gov.tw/singlehtml/384fb3077bb349ea973e7fc6f13b6974?cntId=1ecba4d5f4a84ea3a8f4ab49b0898247
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQEstateGiftTax = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var W = 10000;
  var BASE_DED = { spouse: 553 * W, descendant: 56 * W, parent: 138 * W, disabled: 693 * W, dependent: 56 * W, funeral: 138 * W, household: 100 * W, tools: 56 * W };
  function yearTable(estEx, giftEx, eB1, eB2, gB1, gB2, src) {
    return { estateExempt: estEx, giftExempt: giftEx, estate: [eB1, eB2], gift: [gB1, gB2], ded: BASE_DED, source: src };
  }
  var YEARS = {
    113: yearTable(1333 * W, 244 * W, 5000 * W, 10000 * W, 2500 * W, 5000 * W, "財政部公告 113 年發生之繼承或贈與案件適用金額"),
    114: yearTable(1333 * W, 244 * W, 5621 * W, 11242 * W, 2811 * W, 5621 * W, "財政部 113 年 11 月 28 日製表公告 114 年適用金額"),
    115: yearTable(1333 * W, 244 * W, 5621 * W, 11242 * W, 2811 * W, 5621 * W, "財政部 114 年 11 月 27 日公告 115 年適用金額（與 114 年相同）"),
    116: yearTable(1492 * W, 273 * W, 5621 * W, 11242 * W, 2811 * W, 5621 * W, "財政部 115 年 12 月 1 日公告 116 年適用金額"),
  };
  // 條文原始金額（第 13、17、18、19、22 條），財政部公告前或公告查不到時的參考
  var STATUTE = { estateExempt: 1200 * W, giftExempt: 220 * W, estate: [5000 * W, 10000 * W], gift: [2500 * W, 5000 * W],
    ded: { spouse: 400 * W, descendant: 40 * W, parent: 100 * W, disabled: 500 * W, dependent: 40 * W, funeral: 100 * W, household: 72 * W, tools: 40 * W }, source: "遺產及贈與稅法條文原始金額（實際以財政部公告為準）" };

  /** 依年度（西元或民國）取金額表；沒有就回 null */
  function table(year) {
    var y = Number(year);
    if (y > 1911) y -= 1911;
    return YEARS[y] || null;
  }

  function brackets3(b) { return [{ upTo: b[0], rate: 0.10 }, { upTo: b[1], rate: 0.15 }, { upTo: Infinity, rate: 0.20 }]; }
  function bracketTax(net, b) { return C.progressive(net, brackets3(b)); }
  function wan(n) { return C.fmt(n / W) + " 萬元"; }

  /**
   * 遺產稅 input：
   *   year            繼承發生（死亡）年度，民國或西元；查不到公告就用 custom 或條文金額
   *   custom          （選填）自填金額表 {estateExempt, estate:[b1,b2], ded:{...}}
   *   resident        true＝經常居住中華民國境內的中華民國國民
   *   dutyDeath       軍警公教人員因執行職務死亡（免稅額加倍）
   *   gross           遺產總額（土地按公告土地現值、房屋按評定標準價格、其他按時價）
   *   excluded        不計入遺產總額的金額（第 16 條各款，日常器具、職業工具已含上限）
   *   spouse          有無配偶（true/false）
   *   descendants     直系血親卑親屬繼承人數；descendantYears 未成年者距成年年數合計
   *   parents         父母人數
   *   disabled        重度以上身心障礙或嚴重病人人數（限前三款之人）
   *   dependents      受扶養兄弟姊妹、祖父母人數；dependentYears 未成年兄弟姊妹距成年年數合計
   *   farmland        農業用地及地上農作物價值（由繼承人承受、繼續作農業使用）
   *   taxesOwed、debts、willCost、spouseClaim、otherDed（第 17 條第 1 項第 7 款等其他扣除）
   */
  function estate(p) {
    var errors = [];
    var gross = C.parseNum(p.gross);
    if (!(gross >= 0)) errors.push("請填遺產總額。");
    var T = p.custom || table(p.year);
    var usedStatute = false;
    if (!T) { T = STATUTE; usedStatute = true; }
    if (errors.length) return { ok: false, errors: errors };
    var n = function (k) { var v = C.parseNum(p[k]); return isNaN(v) || v < 0 ? 0 : v; };
    var resident = p.resident !== false;
    var steps = [], rows = [], notes = [];
    steps.push({ label: "遺產總額", value: gross, detail: "土地按公告土地現值、房屋按評定標準價格、其他財產按死亡時時價（遺產及贈與稅法第 10 條）；死亡前 2 年內贈與配偶與繼承人的財產要併入（第 15 條）" });
    var excluded = n("excluded");
    if (excluded) steps.push({ label: "不計入遺產總額", value: -excluded, detail: "第 16 條各款（例如捐贈政府或公益團體、約定受益人的人壽保險金、公眾通行道路土地、日常生活器具 " + wan(T.ded.household) + " 以下、職業工具 " + wan(T.ded.tools) + " 以下）" });
    var D = T.ded, ded = [];
    if (resident) {
      if (p.spouse) ded.push(["配偶扣除額", D.spouse, "第 17 條第 1 項第 1 款"]);
      var dc = n("descendants"), dy = n("descendantYears");
      if (dc) ded.push(["直系血親卑親屬 " + dc + " 人", D.descendant * dc, "每人 " + wan(D.descendant) + "，第 17 條第 1 項第 2 款"]);
      if (dy) ded.push(["未成年卑親屬加扣 " + dy + " 年", D.descendant * dy, "按距屆滿成年年數每年 " + wan(D.descendant)]);
      var pc = n("parents");
      if (pc) ded.push(["父母 " + pc + " 人", D.parent * pc, "每人 " + wan(D.parent) + "，第 17 條第 1 項第 3 款"]);
      var hc = n("disabled");
      if (hc) ded.push(["重度身心障礙 " + hc + " 人", D.disabled * hc, "每人再加扣 " + wan(D.disabled) + "，第 17 條第 1 項第 4 款"]);
      var bc = n("dependents"), by = n("dependentYears");
      if (bc) ded.push(["受扶養兄弟姊妹、祖父母 " + bc + " 人", D.dependent * bc, "每人 " + wan(D.dependent) + "，第 17 條第 1 項第 5 款"]);
      if (by) ded.push(["未成年兄弟姊妹加扣 " + by + " 年", D.dependent * by, "每年 " + wan(D.dependent)]);
      if (n("farmland")) ded.push(["農業用地", n("farmland"), "第 17 條第 1 項第 6 款，承受人 5 年內未繼續農用會追繳"]);
    } else {
      notes.push("被繼承人為經常居住境外的國民或外國人：不適用配偶、子女、父母、身障、扶養親屬、農業用地等扣除（第 17 條第 2 項），稅捐、債務、喪葬費、遺囑執行費用以在中華民國境內發生者為限。");
    }
    if (n("taxesOwed")) ded.push(["死亡前應納稅捐、罰鍰、罰金", n("taxesOwed"), "第 17 條第 1 項第 8 款"]);
    if (n("debts")) ded.push(["未償債務", n("debts"), "第 17 條第 1 項第 9 款，要有確實證明"]);
    ded.push(["喪葬費", D.funeral, "第 17 條第 1 項第 10 款，定額扣除"]);
    if (n("willCost")) ded.push(["執行遺囑及管理遺產費用", n("willCost"), "第 17 條第 1 項第 11 款"]);
    if (n("spouseClaim")) ded.push(["配偶剩餘財產差額分配請求權", n("spouseClaim"), "第 17 條之 1"]);
    if (n("otherDed")) ded.push(["其他扣除額", n("otherDed"), "例如第 17 條第 1 項第 7 款：死亡前 6 至 9 年內繼承已納遺產稅的財產"]);
    var dedTotal = 0;
    for (var i = 0; i < ded.length; i++) { dedTotal += ded[i][1]; steps.push({ label: ded[i][0], value: -ded[i][1], detail: ded[i][2] }); }
    var exempt = T.estateExempt * (p.dutyDeath ? 2 : 1);
    steps.push({ label: "免稅額", value: -exempt, detail: (p.dutyDeath ? "軍警公教人員因執行職務死亡，加倍計算；" : "") + "第 18 條，" + T.source });
    var net = Math.max(0, gross - excluded - dedTotal - exempt);
    steps.push({ label: "課稅遺產淨額", value: net, detail: "遺產總額 － 不計入 － 扣除額合計 " + C.fmt(dedTotal) + " － 免稅額" });
    var bt = bracketTax(net, T.estate);
    var tax = C.floorYuan(bt.tax);
    var labels = ["10%（" + wan(T.estate[0]) + "以下）", "15%（超過 " + wan(T.estate[0]) + " 至 " + wan(T.estate[1]) + "）", "20%（超過 " + wan(T.estate[1]) + "）"];
    for (var k = 0; k < bt.parts.length; k++) steps.push({ label: "級距 " + labels[k], value: C.floorYuan(bt.parts[k].amount), detail: C.fmt(bt.parts[k].to - bt.parts[k].from) + " × " + Math.round(bt.parts[k].rate * 100) + "%" });
    steps.push({ label: "應納遺產稅", value: tax, detail: "第 13 條，各級相加，元以下捨去；如有國外已納遺產稅或死亡前 2 年內贈與已繳贈與稅，可再扣抵（第 11 條）" });
    rows.push(["適用金額", usedStatute ? "查無該年度公告，暫用條文原始金額（以財政部公告為準）" : T.source]);
    rows.push(["課稅遺產淨額", C.fmt(net) + " 元"]);
    rows.push(["適用到的稅率級距", bt.parts.length ? Math.round(bt.parts[bt.parts.length - 1].rate * 100) + "%" : "無"]);
    notes.push("申報期限：被繼承人死亡之次日起 6 個月內（第 23 條），可申請延長 3 個月。");
    return { ok: true, total: tax, tax: tax, net: net, totalLabel: "應納遺產稅（試算）", rows: rows, steps: steps, notes: notes };
  }

  /**
   * 贈與稅 input：
   *   year         贈與年度（民國或西元）；custom 自填 {giftExempt, gift:[b1,b2]}
   *   total        同一贈與人當年度贈與總額（含本次；土地按公告土地現值、房屋按評定標準價格）
   *   excluded     不計入贈與總額（第 20 條：配偶相互贈與、婚嫁 100 萬元以內、扶養費用、農業用地等）
   *   burden       附有負擔由受贈人負擔的部分（第 21 條）
   *   paid         同年度先前贈與已繳的贈與稅（第 19 條第 2 項）
   */
  function gift(p) {
    var total = C.parseNum(p.total);
    if (!(total >= 0)) return { ok: false, errors: ["請填當年度贈與總額。"] };
    var T = p.custom || table(p.year), usedStatute = false;
    if (!T) { T = STATUTE; usedStatute = true; }
    var n = function (k) { var v = C.parseNum(p[k]); return isNaN(v) || v < 0 ? 0 : v; };
    var steps = [], rows = [], notes = [];
    steps.push({ label: "當年度贈與總額", value: total, detail: "同一贈與人 1 月 1 日至 12 月 31 日所有贈與合併計算（第 19 條第 2 項）；土地按公告土地現值、房屋按評定標準價格（第 10 條）" });
    var ex = n("excluded"), bd = n("burden"), paid = n("paid");
    if (ex) steps.push({ label: "不計入贈與總額", value: -ex, detail: "第 20 條：例如配偶相互贈與、父母於子女婚嫁時贈與 100 萬元以內、扶養義務人支付的生活教育醫藥費" });
    if (bd) steps.push({ label: "受贈人負擔部分", value: -bd, detail: "附有負擔的贈與（例如受贈人承接的貸款），第 21 條" });
    steps.push({ label: "免稅額", value: -T.giftExempt, detail: "每一贈與人每年，第 22 條；" + T.source });
    var net = Math.max(0, total - ex - bd - T.giftExempt);
    steps.push({ label: "課稅贈與淨額", value: net });
    var bt = bracketTax(net, T.gift);
    var full = C.floorYuan(bt.tax);
    var labels = ["10%（" + wan(T.gift[0]) + "以下）", "15%（超過 " + wan(T.gift[0]) + " 至 " + wan(T.gift[1]) + "）", "20%（超過 " + wan(T.gift[1]) + "）"];
    for (var k = 0; k < bt.parts.length; k++) steps.push({ label: "級距 " + labels[k], value: C.floorYuan(bt.parts[k].amount), detail: C.fmt(bt.parts[k].to - bt.parts[k].from) + " × " + Math.round(bt.parts[k].rate * 100) + "%" });
    steps.push({ label: "全年贈與稅額", value: full, detail: "第 19 條，各級相加，元以下捨去" });
    var tax = Math.max(0, full - paid);
    if (paid) steps.push({ label: "減除同年度已繳贈與稅", value: -Math.min(paid, full), detail: "第 19 條第 2 項" });
    steps.push({ label: "本次應納贈與稅", value: tax });
    rows.push(["適用金額", usedStatute ? "查無該年度公告，暫用條文原始金額（以財政部公告為準）" : T.source]);
    rows.push(["課稅贈與淨額", C.fmt(net) + " 元"]);
    notes.push("申報期限：超過免稅額的贈與，贈與人應於贈與行為發生後 30 日內申報（第 24 條）。贈與不動產另有土地增值稅、契稅等由受贈人負擔的稅費。");
    return { ok: true, total: tax, tax: tax, net: net, totalLabel: "應納贈與稅（試算）", rows: rows, steps: steps, notes: notes };
  }

  function readCustom(form, h, kind) {
    if (h.str("year") !== "custom") return null;
    var ex = h.num("cExempt"), b1 = h.num("cB1"), b2 = h.num("cB2");
    if (!(ex >= 0) || !(b1 > 0) || !(b2 > b1)) throw new Error("custom");
    var t = { source: "您自填的金額", ded: BASE_DED };
    if (kind === "estate") { t.estateExempt = ex; t.estate = [b1, b2]; } else { t.giftExempt = ex; t.gift = [b1, b2]; }
    return t;
  }
  function readEstate(form, h) {
    return {
      year: h.str("year"), custom: readCustom(form, h, "estate"), resident: h.str("resident") !== "0", dutyDeath: h.str("dutyDeath") === "1",
      gross: h.num("gross"), excluded: h.num0("excluded"), spouse: h.str("spouse") === "1",
      descendants: h.num0("descendants"), descendantYears: h.num0("descendantYears"), parents: h.num0("parents"), disabled: h.num0("disabled"),
      dependents: h.num0("dependents"), dependentYears: h.num0("dependentYears"), farmland: h.num0("farmland"),
      taxesOwed: h.num0("taxesOwed"), debts: h.num0("debts"), willCost: h.num0("willCost"), spouseClaim: h.num0("spouseClaim"), otherDed: h.num0("otherDed"),
    };
  }
  function readGift(form, h) {
    return { year: h.str("year"), custom: readCustom(form, h, "gift"), total: h.num("total"), excluded: h.num0("excluded"), burden: h.num0("burden"), paid: h.num0("paid") };
  }
  function syncYear(form) {
    var box = form.querySelector("[data-custom-box]");
    if (box) box.hidden = form.elements.year.value !== "custom";
  }
  function safe(fn) { return function (p) { return fn(p); }; }
  if (C) {
    C.bind("estate-tax", function (f, h) { try { return readEstate(f, h); } catch (e) { return { bad: true }; } }, function (p) { return p.bad ? { ok: false, errors: ["自填金額請填免稅額與兩個級距金額（第二個大於第一個）。"] } : estate(p); }, syncYear);
    C.bind("gift-tax", function (f, h) { try { return readGift(f, h); } catch (e) { return { bad: true }; } }, function (p) { return p.bad ? { ok: false, errors: ["自填金額請填免稅額與兩個級距金額（第二個大於第一個）。"] } : gift(p); }, syncYear);
  }

  return { estate: safe(estate), gift: safe(gift), YEARS: YEARS, STATUTE: STATUTE, table: table };
});
