/*
 * 寶璣建設 bqfox.com 文章內精簡計算機（2027-01-02）
 * 由 scripts/mini_calc.py 在建置時插進文章；要先載入 bq-calc-core.js。
 * 稅額一律呼叫完整計算機的同一支函式（estate-gift-tax、land-increment-tax、land-value-tax、
 * floor-area-transfer、road-land-tax），這裡不另寫稅率。測試：node scripts/test_mini_calc.mjs
 * 法條（查證日 2027-01-02，全國法規資料庫）：
 *   土地法第 34 條之 1、第 97 條、第 105 條；民法第 126 條、第 820 條、第 1138 條、第 1141 條、第 1144 條；
 *   耕地三七五減租條例第 2 條、第 17 條；平均地權條例第 11 條、第 60 條、第 77 條；
 *   土地徵收條例第 39 條；農業發展條例第 16 條；非都市土地使用管制規則第 9 條。
 */
(function (root, factory) {
  var node = typeof module === "object" && module.exports;
  var get = function (file, name) { return function () { return node ? require(file) : root[name]; }; };
  var api = factory(node ? require("./bq-calc-core.js") : root.BQCalcCore, {
    EG: get("./estate-gift-tax.js", "BQEstateGiftTax"), LIT: get("./land-increment-tax.js", "BQLandIncrementTax"),
    LV: get("./land-value-tax.js", "BQLandValueTax"), FAT: get("./floor-area-transfer.js", "BQFloorAreaTransfer"),
    RLT: get("./road-land-tax.js", "BQRoadLandTax"),
  });
  if (node) module.exports = api;
  else root.BQMini = api;
})(typeof self !== "undefined" ? self : this, function (C, L) {
  "use strict";

  var PING = 121 / 400; // 1 平方公尺的坪數
  var FEN = 969.917; // 1 分（0.1 甲）的平方公尺數
  function r2(x) { return Math.round((x + 1e-9) * 100) / 100; }
  function m2(x) { return C.fmtNum(r2(x)) + " 平方公尺（約 " + C.fmtNum(r2(x * PING)) + " 坪）"; }
  function pct(x) { return C.fmtNum(r2(x * 100)) + "%"; }
  function yuan(x) { return C.fmt(x) + " 元"; }
  function bad(errors) { return { ok: false, errors: errors }; }
  function int(x) { return x >= 0 && Math.floor(x) === x; }
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  function frac(a, b) { var g = gcd(a, b); return a / g === b / g ? "全部" : (b / g) + " 分之 " + (a / g); }

  /** 持分：空白視為 1/1；不合法時把原因放進 errors */
  function share(p, errors) {
    var n = p.num, d = p.den;
    if (isNaN(n) && isNaN(d)) return { n: 1, d: 1, v: 1 };
    if (!(n > 0) || !(d > 0) || n > d) { errors.push("持分請填分子與分母，分子不可大於分母；單獨所有就兩格都留空白。"); return null; }
    return { n: n, d: d, v: n / d };
  }

  var calc = {};

  /* 持分面積、坪數與公告現值總額 */
  calc.share = function (p) {
    var e = [], s = share(p, e);
    if (!(p.area > 0)) e.push("請填土地面積（平方公尺，大於 0）。");
    if (!isNaN(p.price) && p.price < 0) e.push("公告土地現值不可為負數。");
    if (e.length) return bad(e);
    var own = p.area * s.v, rows = [["整筆土地面積", m2(p.area)]];
    if (p.price > 0) rows.push(["您這一份的公告現值總額", yuan(own * p.price)]);
    rows.push(["換算成甲、分", C.fmtNum(r2(own / FEN)) + " 分（" + C.fmtNum(Math.round(own / FEN * 1000) / 10000) + " 甲）"]);
    return {
      ok: true, own: own, value: p.price > 0 ? own * p.price : null, totalLabel: "您的權利範圍換算面積", totalText: m2(own), rows: rows,
      notes: ["持分是權利比例，不是現場的某一塊位置；要固定使用哪一塊，得靠分管約定或分割。公告土地現值是課稅與補償常用的計算基準，不等於成交價。"],
    };
  };

  /* 道路用地與公設保留地：公告現值總額＋捐地列報扣除（只限綜合所得稅） */
  calc.road = function (p) {
    var e = [], s = share(p, e);
    if (!(p.area > 0)) e.push("請填土地面積（平方公尺，大於 0）。");
    if (!(p.price > 0)) e.push("請填每平方公尺公告土地現值（大於 0）。");
    if (e.length) return bad(e);
    var own = p.area * s.v, value = own * p.price;
    var d = L.RLT().donation({ value: value, source: "buy", hasProof: false, rate: p.rate });
    if (!d.ok) return bad(d.errors);
    return {
      ok: true, own: own, value: value, deduction: d.deduction, save: d.save, totalLabel: "您這一份的公告現值總額", total: value,
      rows: [["您的權利範圍換算面積", m2(own)],
        ["捐給政府，綜合所得稅可列報的扣除額", yuan(d.deduction) + "（沒有取得成本憑證時，公告現值 × 16%）"],
        ["約可少繳的綜合所得稅", yuan(d.save) + "（扣除額 × 您選的稅率，粗估）"]],
      notes: ["16% 是財政部公告的 114 年度比例，只用在捐地的綜合所得稅列舉扣除；遺產稅、贈與稅、土地增值稅都不是這樣算。有實際取得成本憑證時，改用取得成本。",
        "政府收不收這塊地要先問清楚；公告現值總額也不等於成交價。"],
    };
  };

  /* 容積移轉：可移入容積（辦法第 9 條第 1 項） */
  calc.fat = function (p) {
    var r = L.FAT().compute({ type: "reserved", area: p.area, vSend: p.vSend, vRecv: p.vRecv, recvFar: p.recvFar });
    if (!r.ok) return bad(r.errors);
    return {
      ok: true, moved: r.moved, totalLabel: "接受基地可移入的容積", totalText: m2(r.moved), rows: r.rows.slice(2),
      steps: [{ label: "算式", value: C.fmtNum(p.area) + " ×（" + C.fmtNum(p.vSend) + " ÷ " + C.fmtNum(p.vRecv) + "）× " + C.fmtNum(p.recvFar) + "%", detail: "都市計畫容積移轉實施辦法第 9 條第 1 項" }],
      notes: ["這裡以一般私有公共設施保留地計算。能不能移、移到哪裡、接受基地的上限，還要看第 6 條、第 8 條與當地規定，以主管機關核定為準。"],
    };
  };

  /* 建蔽率、容積率：最大建築面積、總樓地板、空地 */
  calc.far = function (p) {
    var e = [];
    if (!(p.area > 0)) e.push("請填基地面積（平方公尺，大於 0）。");
    if (!(p.bcr > 0 && p.bcr <= 100)) e.push("建蔽率請填 0 到 100 之間的數字。");
    if (!(p.far > 0)) e.push("請填容積率（%，大於 0）。");
    if (e.length) return bad(e);
    var b = p.area * p.bcr / 100, f = p.area * p.far / 100;
    return {
      ok: true, build: b, floor: f, open: p.area - b, totalLabel: "依容積率可蓋的樓地板面積", totalText: m2(f),
      rows: [["一層最多可蓋（建築面積）", m2(b)], ["至少要留的空地", m2(p.area - b)], ["每層都蓋滿時，約可蓋", C.fmtNum(Math.round(f / b * 10) / 10) + " 層"]],
      notes: ["這是基準值：沒有計入陽台、機電等免計容積，也沒有計入獎勵或移入的容積。實際還受臨路寬度、退縮、高度與當地土地使用管制規定限制，以建管機關核定為準。"],
    };
  };

  /* 土地增值稅 */
  calc.lit = function (p) {
    var e = [], s = share(p, e);
    if (!(p.area > 0)) e.push("請填土地面積（平方公尺，大於 0）。");
    if (!(p.price > 0)) e.push("請填現在每平方公尺的公告土地現值（大於 0）。");
    if (!(p.prev > 0)) e.push("請填前次移轉現值（謄本上的每平方公尺金額，大於 0）。");
    if (e.length) return bad(e);
    var own = p.area * s.v;
    var r = L.LIT().compute({ declared: own * p.price, previous: own * p.prev, cpi: isNaN(p.cpi) ? 100 : p.cpi, deductions: 0, years: isNaN(p.years) ? 0 : p.years, selfUse: false });
    if (!r.ok) return bad(r.errors);
    return {
      ok: true, tax: r.tax, totalLabel: "一般用地的土地增值稅（試算）", total: r.tax,
      rows: [["以公告現值申報的移轉現值", yuan(own * p.price)], ["土地漲價總數額", r.gain > 0 ? yuan(r.gain) : "沒有漲價"], ["適用級距", r.tier ? ["", "20%", "30%", "40%"][r.tier] + (r.reduction ? "（持有超過 " + r.reduction * 100 + " 年，有長期減徵）" : "") : "不課稅"]],
      notes: ["物價指數留空白時以 100 計算，沒有物價調整，稅額會偏高。公共設施保留地徵收前移轉、作農業使用的農業用地等，另有免徵或不課徵規定；自用住宅用地稅率也不同。"],
    };
  };

  /* 三七五：終止租約補償（減租條例第 17 條第 2 項） */
  calc.comp375 = function (p) {
    var e = [];
    if (!(p.value > 0)) e.push("請填公告土地現值總額（大於 0）。");
    var t = isNaN(p.tax) ? 0 : p.tax, i = isNaN(p.improve) ? 0 : p.improve, c = isNaN(p.crop) ? 0 : p.crop;
    if (t < 0 || i < 0 || c < 0) e.push("金額不可為負數。");
    if (p.value > 0 && t > p.value) e.push("土地增值稅不應大於公告土地現值總額，請再確認。");
    if (e.length) return bad(e);
    var third = C.floorYuan((p.value - t) / 3);
    return {
      ok: true, third: third, total: third + i + c, totalLabel: "應補償承租人的金額（試算）",
      rows: [["地價部分", yuan(third) + "（公告現值減土地增值稅後的三分之一）"], ["改良土地費用", yuan(i)], ["未收穫農作物", yuan(c)]],
      notes: ["適用在耕地依法編定或變更為非耕地使用而終止租約（耕地三七五減租條例第 17 條第 2 項；平均地權條例第 77 條是同樣的三分之一算法）。其他終止原因不一定要照這個公式補償，雙方也可能協議不同金額。",
        "出租耕地被徵收時，改填補償地價，同樣扣掉土地增值稅後取三分之一（平均地權條例第 11 條）；改良費用與農作物由政府補償。"],
    };
  };

  /* 三七五：地租上限 */
  calc.rent375 = function (p) {
    var e = [];
    if (!(p.yield > 0)) e.push("請填主要作物正產品全年收穫總量（公斤，大於 0）。");
    if (!isNaN(p.rent) && p.rent < 0) e.push("約定地租不可為負數。");
    if (e.length) return bad(e);
    var cap = p.yield * 0.375, rows = [["計算方式", C.fmtNum(p.yield) + " 公斤 × 37.5%"]];
    if (p.rent >= 0) rows.push(["您填的約定地租", p.rent > cap + 1e-9 ? "超過上限 " + C.fmtNum(r2(p.rent - cap)) + " 公斤，應減為上限" : "沒有超過上限；低於上限的，不得增加"]);
    return {
      ok: true, cap: cap, totalLabel: "一年地租最多", totalText: C.fmtNum(r2(cap)) + " 公斤", rows: rows,
      notes: ["依耕地三七五減租條例第 2 條，地租不得超過主要作物正產品全年收穫總量的千分之 375。收穫總量以耕地租佃委員會評定的標準為準（第 4 條），不是當年實收。"],
    };
  };

  /* 重劃負擔、區段徵收抵價地：面積概算 */
  calc.rezone = function (p) {
    var e = [], s = share(p, e), exp = p.mode === "expropriation";
    if (!(p.area > 0)) e.push("請填原來的土地面積（平方公尺，大於 0）。");
    if (!isNaN(p.pct) && !(p.pct > 0 && p.pct < 100)) e.push("比例請填 0 到 100 之間的數字，不知道就留空白。");
    if (e.length) return bad(e);
    var own = p.area * s.v, given = !isNaN(p.pct);
    var back = exp ? own * (given ? p.pct : 50) / 100 : own * (1 - (given ? p.pct : 45) / 100);
    var rows = [["您原有的面積", m2(own)]];
    if (exp) {
      rows.push(["使用的抵價地比例", given ? C.fmtNum(p.pct) + "%（您填的）" : "50%（法定原則）"]);
      if (!given) rows.push(["以法定最低 40% 計算", m2(own * 0.4)]);
    } else rows.push(["使用的負擔比率", given ? C.fmtNum(p.pct) + "%（您填的）" : "45%（法定上限）"]);
    return {
      ok: true, own: own, back: back, totalLabel: exp ? "可領回抵價地的概算面積" : "重劃後可分回的概算面積", totalText: m2(back), rows: rows,
      notes: [exp ? "這是用全區比例概算。實際領回多少，要看您應領補償地價換成的權利價值，以及選到的街廓評定單價（土地徵收條例第 39 條只規定全區抵價地總面積）。"
        : "這是用負擔比率概算。每一筆的實際負擔還要看臨街條件與重劃前後地價；45% 是折價抵付土地占全區總面積的上限，經法定人數與面積同意時可以超過（平均地權條例第 60 條）。"],
    };
  };

  /* 應繼分（民法第 1138、1141、1144 條） */
  calc.heir = function (p) {
    var e = [], n = p.count, o = p.order, sp = p.spouse === "1";
    if (o === "0") { if (!sp) e.push("沒有配偶也沒有四個順序的繼承人，這裡無法計算；請看無人承認繼承的程序。"); n = 0; }
    else if (!(n > 0) || !int(n)) e.push("請填同一順序的繼承人數（1 以上的整數）。");
    else if (o === "2" && n > 2) e.push("父母最多填 2 人。");
    else if (o === "4" && n > 4) e.push("祖父母（含外祖父母）最多填 4 人。");
    if (!isNaN(p.area) && p.area < 0) e.push("面積不可為負數。");
    if (e.length) return bad(e);
    var S = [0, 1], H = [0, 1]; // [分子, 分母]
    if (o === "0") S = [1, 1];
    else if (o === "1") { H = [1, n + (sp ? 1 : 0)]; if (sp) S = H; }
    else if (o === "4") { H = sp ? [1, 3 * n] : [1, n]; if (sp) S = [2, 3]; }
    else { H = sp ? [1, 2 * n] : [1, n]; if (sp) S = [1, 2]; }
    var name = { 1: "每位子女", 2: "父母每人", 3: "兄弟姊妹每人", 4: "祖父母每人" }[o];
    var txt = function (x) { return frac(x[0], x[1]) + (p.area > 0 ? "，換算 " + m2(p.area * x[0] / x[1]) : ""); };
    var rows = [];
    if (sp) rows.push(["配偶", txt(S)]);
    if (n) rows.push([name, txt(H)]);
    return {
      ok: true, spouse: S, each: H, totalLabel: n ? name + "的應繼分" : "配偶的應繼分", totalText: frac((n ? H : S)[0], (n ? H : S)[1]), rows: rows,
      notes: ["有人先過世由晚輩代位繼承時，先把過世的那一位算成一人，再由代位的人平分。拋棄繼承、遺囑、特留分與配偶的剩餘財產分配請求權都會改變結果。",
        "繼承人裡有大陸地區人民或外國人時，另有其他法律限制，這裡沒有計入。"],
    };
  };

  /* 共有土地同意門檻（土地法第 34 條之 1、民法第 820 條） */
  calc.vote = function (p) {
    var e = [];
    if (!(p.total > 0) || !int(p.total)) e.push("請填共有人總人數（整數）。");
    if (!int(p.agree)) e.push("請填同意的人數（整數，可填 0）。");
    else if (p.agree > p.total) e.push("同意人數不可大於總人數。");
    if (!(p.num >= 0) || !(p.den > 0) || p.num > p.den) e.push("請填同意者的持分合計，分子不可大於分母。");
    if (e.length) return bad(e);
    var people = p.agree * 2 > p.total, half = p.num * 2 > p.den, two3 = p.num * 3 > p.den * 2;
    var ok = two3 || (people && half);
    var need = [];
    if (!ok) {
      if (!half) need.push("同意的持分要超過二分之一，目前是 " + pct(p.num / p.den));
      if (!people) need.push("人數要超過一半，至少 " + (Math.floor(p.total / 2) + 1) + " 人；或持分合計超過三分之二，就不看人數");
    }
    return {
      ok: true, pass: ok, totalLabel: "同意門檻", totalText: ok ? "已達到" : "還沒達到",
      rows: [["同意人數", p.agree + " ／ " + p.total + " 人" + (people ? "，已過半" : "，沒有過半")], ["同意者持分合計", pct(p.num / p.den) + (two3 ? "，超過三分之二，不計人數" : half ? "，已過半" : "，沒有過半")]].concat(need.length ? [["還差什麼", need.join("；")]] : []),
      notes: ["出售、設定地上權等處分依土地法第 34 條之 1，出租等管理依民法第 820 條，兩者的人數與持分門檻相同；剛好一半或剛好三分之二都不算超過。公同共有以人數與潛在應有部分計算。",
        "達到門檻後，出售前還要以書面通知其他共有人，共有人也有優先承購權；分割、贈與等不能只靠多數決。"],
    };
  };

  /* 被占用：相當於租金的不當得利 */
  calc.use = function (p) {
    var e = [], s = share(p, e);
    if (!(p.area > 0)) e.push("請填被占用的面積（平方公尺，大於 0）。");
    if (!(p.price > 0)) e.push("請填每平方公尺申報地價（大於 0）。");
    if (!(p.rate > 0 && p.rate <= 10)) e.push("年息請填 0 到 10 之間的數字（城市地方基地租金以年息 10% 為上限）。");
    if (!(p.years > 0)) e.push("請填被占用的年數（大於 0）。");
    if (e.length) return bad(e);
    var y = Math.min(p.years, 5), one = p.area * p.price * p.rate / 100 * s.v, total = C.floorYuan(one * y);
    return {
      ok: true, perYear: one, years: y, total: total, totalLabel: "可以請求的金額（試算）",
      rows: [["每年約", yuan(one)], ["計算年數", C.fmtNum(y) + " 年" + (p.years > 5 ? "（超過 5 年的部分，對方可以主張時效）" : "")]],
      notes: ["年息由法院看位置、交通與使用情形決定，10% 是上限，不是一定判到的數字（土地法第 97 條、第 105 條）。申報地價不是公告土地現值，兩個數字不要填錯。",
        "實務上多依民法第 126 條，只能往前請求五年。"],
    };
  };

  /* 耕地分割 0.25 公頃（農業發展條例第 16 條） */
  calc.farm = function (p) {
    var e = [];
    if (!(p.area > 0)) e.push("請填耕地面積（平方公尺，大於 0）。");
    if (!(p.people > 0) || !int(p.people)) e.push("請填要分成幾份（1 以上的整數）。");
    if (e.length) return bad(e);
    var each = p.area / p.people, ok = each >= 2500 - 1e-9, max = Math.floor(p.area / 2500 + 1e-9);
    return {
      ok: true, each: each, pass: ok, max: max, totalLabel: "平均每份面積", totalText: m2(each),
      rows: [["每份有沒有達到 0.25 公頃", ok ? "有達到 2,500 平方公尺" : "沒有達到，原則上不得分割"], ["這塊地以 0.25 公頃計算，最多可分", max > 1 ? max + " 份" : "不能再分"], ["整塊地換算", C.fmtNum(r2(p.area / FEN)) + " 分（" + C.fmtNum(Math.round(p.area) / 10000) + " 公頃）"]],
      notes: ["依農業發展條例第 16 條，耕地分割後每人所有面積未達 0.25 公頃不得分割，但有例外：例如 89 年 1 月 4 日修正施行後繼承的耕地、修正施行前就共有的耕地，可以分割為單獨所有，宗數不得超過共有人人數。",
        "這項限制適用「耕地」，要先看謄本的使用分區與使用地類別。"],
    };
  };

  /* 遺產稅、贈與稅、地價稅：呼叫完整計算機 */
  calc.estate = function (p) {
    var r = L.EG().estate({ year: p.year, gross: p.gross, spouse: p.spouse === "1", descendants: isNaN(p.kids) ? 0 : p.kids });
    if (!r.ok) return bad(r.errors);
    return { ok: true, tax: r.tax, total: r.tax, totalLabel: r.totalLabel, rows: r.rows, notes: ["這裡只扣免稅額、配偶、子女與喪葬費。父母扣除、債務、農業用地、公共設施保留地等，請用完整版計算機逐項填。"].concat(r.notes) };
  };
  calc.gift = function (p) {
    var e = [], s = share(p, e);
    if (!(p.area > 0)) e.push("請填土地面積（平方公尺，大於 0）。");
    if (!(p.price > 0)) e.push("請填每平方公尺公告土地現值（大於 0）。");
    if (e.length) return bad(e);
    var v = p.area * p.price * s.v, r = L.EG().gift({ year: p.year, total: v });
    if (!r.ok) return bad(r.errors);
    return { ok: true, value: v, tax: r.tax, total: r.tax, totalLabel: r.totalLabel, rows: [["贈與的土地以公告現值計算", yuan(v)]].concat(r.rows), notes: ["假設同一年沒有其他贈與。作農業使用的農業用地送給子女等法定繼承人、配偶之間互相贈與，另有不計入贈與總額的規定。"].concat(r.notes) };
  };
  calc.lvt = function (p) {
    var e = [], s = share(p, e);
    if (!(p.area > 0)) e.push("請填土地面積（平方公尺，大於 0）。");
    if (!(p.price > 0)) e.push("請填每平方公尺公告地價（大於 0）。");
    if (!(p.start > 0)) e.push("請填土地所在縣市的累進起點地價（稅單上有，或向地方稅務局查）。");
    if (e.length) return bad(e);
    var v = L.LV().taxableValue(p.price, p.area, s.n, s.d, 80), r = L.LV().compute({ general: v, start: p.start });
    if (!r.ok) return bad(r.errors);
    return { ok: true, value: v, tax: r.tax, total: r.tax, totalLabel: r.totalLabel, rows: [["課稅地價", yuan(v) + "（沒有申報時，以公告地價 80% 計算）"]].concat(r.rows.slice(0, 1)), notes: ["只算這一筆的一般用地稅率。同一縣市有其他土地要合併累進；自用住宅、公共設施保留地與課徵田賦的土地不同。公告地價不是公告土地現值。"] };
  };

  /* 臺北市公保地標購：115 年度投標須知（F115）貳、四與參、十。每年可能調整，新年度公告後要改這張表 */
  var TENDER = { road: [15, 17, 19, 22, 26, 30], water: [15, 17, 19, 22, 26, 30], park: [20, 22, 24, 27, 31, 35] };
  calc.tender = function (p) {
    var e = [], s = share(p, e), t = TENDER[p.land];
    if (!(p.area > 0)) e.push("請填土地面積（平方公尺，大於 0）。");
    if (!(p.price > 0)) e.push("請填每平方公尺公告土地現值（大於 0）。");
    if (p.land !== "whole" && !(p.years >= 0)) e.push("請填持有年數（可填 0）。");
    if (e.length) return bad(e);
    var y = p.years, i = y < 15 ? 0 : y < 20 ? 1 : y < 25 ? 2 : y < 30 ? 3 : y < 35 ? 4 : 5;
    var rate = t ? t[i] : 30, value = p.area * p.price * s.v, total = Math.round(value * rate / 100 + 1e-6);
    var rows = [["您這一份的公告現值總額", yuan(value)], ["適用的投標百分比", rate + "%"]];
    if (t && i < 5) rows.push(["下一級", "持有滿 " + (15 + i * 5) + " 年為 " + t[i + 1] + "%，約 " + yuan(Math.round(value * t[i + 1] / 100 + 1e-6))]);
    return {
      ok: true, rate: rate, value: value, total: total, totalLabel: "依 115 年度百分比試算的金額", rows: rows,
      notes: ["只適用臺北市 115 年度的標購，116 年度的百分比要看新公告。土地要先符合投標資格，算得出金額不代表會得標。",
        "繼承、配偶或直系血親間贈與等，可以合併前一手的持有年數，但投標時要附佐證。這個百分比和捐地報稅用的 16% 無關。"],
    };
  };

  if (C && typeof document !== "undefined") {
    var TEXT = { land: 1, mode: 1, order: 1, spouse: 1, year: 1 };
    Object.keys(calc).forEach(function (k) {
      C.bind("mini-" + k, function (form, h) {
        var p = {}, els = form.elements;
        for (var i = 0; i < els.length; i++) { var n = els[i].name; if (n) p[n] = TEXT[n] ? h.str(n) : h.num(n); }
        return p;
      }, function (p) {
        var r = calc[k](p);
        r.foot = "試算結果僅供參考，實際情形以主管機關認定為準。";
        return r;
      });
    });
  }
  return calc;
});
