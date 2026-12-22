/*
 * 房屋稅試算（寶璣建設 bqfox.com）
 * 計算邏輯與畫面共用這一份；scripts/test_calculators.mjs 直接讀這個檔測試。
 *
 * 依據（2026-12-22 於全國法規資料庫核對）：
 *   房屋稅條例（G0340102，修正日期 113-01-03；第 4～7、12、15 條自 113-07-01 施行）第 5、10、11、15 條
 *   財政部稅務入口網「房屋稅案例」：
 *     房屋核定單價 × 面積 ×（1 － 折舊率 × 折舊年數）× 街路等級調整率 × 適用稅率 ＝ 應納房屋稅
 *
 * 稅率只放條文寫死的數字（自住 1.2%、全國單一自住且現值在一定金額以下 1%）；
 * 其餘用途條文只訂上下限、由各直轄市及縣（市）政府訂定 ⇒ 由使用者自填，本程式只檢查是否在法定範圍內。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQHouseTax = api;
  if (typeof document !== "undefined") api.mountAll(document);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // 房屋稅條例第 5 條第 1 項（稅率以「%」表示）
  var USES = {
    "self-single": { name: "自住：本人、配偶及未成年子女全國僅持有一戶，且房屋現值在縣市訂定的金額以下", fixed: 1, law: "第 5 條第 1 項第 1 款第 1 目但書" },
    "self": { name: "自住（其他符合自住條件者）、公益出租人出租、地上權使用權房屋供使用權人自住", fixed: 1.2, law: "第 5 條第 1 項第 1 款第 1 目" },
    "rent-inherit": { name: "出租申報租賃所得達當地一般租金標準，或繼承取得的共有房屋", min: 1.5, max: 2.4, law: "第 5 條第 1 項第 1 款第 2 目" },
    "builder": { name: "起造人持有、使用執照用途為住家的待銷售房屋（起課 2 年內）", min: 2, max: 3.6, law: "第 5 條第 1 項第 1 款第 3 目" },
    "other-home": { name: "其他住家用房屋（非自住住家）", min: 2, max: 4.8, law: "第 5 條第 1 項第 1 款第 4 目" },
    "business": { name: "非住家用：營業、私人醫院、診所或自由職業事務所", min: 3, max: 5, law: "第 5 條第 1 項第 2 款" },
    "non-business": { name: "非住家用：人民團體等非營業使用", min: 1.5, max: 2.5, law: "第 5 條第 1 項第 2 款" },
  };

  function floorYuan(x) {
    return Math.floor(x + 1e-6);
  }

  /** 進階：由核定單價推算房屋課稅現值。depRate、roadRate 以「%」輸入。 */
  function assessedValue(p) {
    var unit = Number(p.unitPrice), area = Number(p.area), dep = Number(p.depRate || 0), yrs = Number(p.depYears || 0), road = Number(p.roadRate);
    var errors = [];
    if (!(unit > 0)) errors.push("請填核定單價（大於 0）。");
    if (!(area > 0)) errors.push("請填面積（大於 0）。");
    if (!(dep >= 0) || !(yrs >= 0)) errors.push("折舊率與折舊年數不可為負數。");
    if (!(road > 0)) errors.push("請填街路等級調整率（例如 100%）。");
    if (errors.length) return { ok: false, errors: errors };
    var factor = 1 - (dep / 100) * yrs;
    var clamped = false;
    if (factor < 0) { factor = 0; clamped = true; }
    var value = unit * area * factor * (road / 100);
    return { ok: true, value: value, factor: factor, clamped: clamped };
  }

  /**
   * input:
   *   value   房屋課稅現值（元）
   *   use     USES 的代碼
   *   rate    地方稅率（%），用途沒有固定稅率時必填，要在法定範圍內
   *   advanced（選填）：{ unitPrice, area, depRate, depYears, roadRate }，有填就用它算現值
   */
  function compute(input) {
    var errors = [];
    var u = USES[input.use];
    if (!u) errors.push("請選擇房屋用途。");
    var steps = [];
    var value = Number(input.value);
    if (input.advanced) {
      var a = assessedValue(input.advanced);
      if (!a.ok) return { ok: false, errors: a.errors };
      var ad = input.advanced;
      value = a.value;
      steps.push({
        label: "房屋課稅現值",
        detail: "核定單價 " + fmt(ad.unitPrice) + " 元 × 面積 " + fmtNum(ad.area) + " 平方公尺 ×（1 － " + fmtNum(ad.depRate || 0) + "% × " + fmtNum(ad.depYears || 0) + " 年）× 街路等級調整率 " + fmtNum(ad.roadRate) + "%" + (a.clamped ? "（折舊後低於 0，以 0 計；各縣市另有折舊年數上限與殘值規定）" : ""),
        value: value,
      });
    } else if (!(value > 0)) {
      errors.push("請填房屋課稅現值（大於 0）。");
    } else {
      steps.push({ label: "房屋課稅現值", detail: "依您填的稅單或通知書上的課稅現值", value: value });
    }
    var rate;
    if (u) {
      if (u.fixed !== undefined) rate = u.fixed;
      else {
        rate = Number(input.rate);
        if (input.rate === "" || input.rate === undefined || input.rate === null || isNaN(rate)) {
          errors.push("這個用途的稅率由各縣市訂定（法定 " + fmtNum(u.min) + "%～" + fmtNum(u.max) + "%），請填所在縣市的稅率。");
        } else if (rate < u.min || rate > u.max) {
          errors.push("稅率 " + fmtNum(rate) + "% 不在法定範圍 " + fmtNum(u.min) + "%～" + fmtNum(u.max) + "% 內，請再確認。");
        }
      }
    }
    if (errors.length) return { ok: false, errors: errors };
    var taxExact = value * rate / 100;
    var tax = floorYuan(taxExact);
    steps.push({ label: "適用稅率", detail: u.name + "（房屋稅條例" + u.law + (u.fixed !== undefined ? "，法定稅率" : "，您填的縣市稅率；法定範圍 " + fmtNum(u.min) + "%～" + fmtNum(u.max) + "%") + "）", value: rate, kind: "rate" });
    steps.push({ label: "應納房屋稅（一年）", detail: "課稅現值 " + fmt(value) + " 元 × " + fmtNum(rate) + "%，元以下捨去", value: tax });
    return { ok: true, value: value, rate: rate, tax: tax, taxExact: taxExact, use: input.use, steps: steps };
  }

  // ───────── 數字格式 ─────────
  function parseNum(s) {
    if (s === undefined || s === null) return NaN;
    s = String(s).replace(/[０-９．，]/g, function (c) {
      return c === "．" ? "." : c === "，" ? "," : String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    }).replace(/[,\s元%％]/g, "");
    if (s === "") return NaN;
    return Number(s);
  }
  function fmt(n) {
    if (n === null || n === undefined || isNaN(n)) return "";
    var v = Math.round(Math.abs(Number(n)));
    return (n < 0 ? "－" : "") + v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function fmtNum(n) {
    var s = (Math.round(Number(n) * 10000) / 10000).toString();
    var p = s.split(".");
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return p.join(".");
  }

  // ───────── 畫面 ─────────
  function mountAll(doc) {
    var run = function () {
      var els = doc.querySelectorAll('[data-bq-calc="house-tax"]');
      for (var i = 0; i < els.length; i++) mount(els[i]);
    };
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", run);
    else run();
  }

  function mount(el) {
    if (el.getAttribute("data-ready")) return;
    el.setAttribute("data-ready", "1");
    var form = el.querySelector("form");
    var out = el.querySelector("[data-out]");
    var rateBox = el.querySelector("[data-rate-box]");
    var rateHint = el.querySelector("[data-rate-hint]");
    var simple = el.querySelector("[data-mode-simple]");
    var adv = el.querySelector("[data-mode-adv]");
    function val(name) { var f = form.elements[name]; return f ? parseNum(f.value) : NaN; }
    function sync() {
      var u = USES[form.elements.use.value];
      var needRate = u && u.fixed === undefined;
      rateBox.hidden = !needRate;
      if (u) rateHint.textContent = u.fixed !== undefined
        ? "法定稅率 " + fmtNum(u.fixed) + "%（房屋稅條例" + u.law + "）。"
        : "法定範圍 " + fmtNum(u.min) + "%～" + fmtNum(u.max) + "%，各縣市依持有戶數等訂定差別稅率，請填稅單上或所在縣市稅務局公告的稅率。";
      var isAdv = form.elements.mode.value === "adv";
      simple.hidden = isAdv;
      adv.hidden = !isAdv;
    }
    form.addEventListener("change", sync);
    sync();
    var inputs = form.querySelectorAll("input[data-money]");
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].addEventListener("blur", function (e) {
        var n = parseNum(e.target.value);
        if (!isNaN(n) && e.target.value !== "") e.target.value = e.target.getAttribute("data-money") === "int" ? fmt(n) : fmtNum(n);
      });
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var input = { use: form.elements.use.value, rate: form.elements.rate.value === "" ? "" : val("rate") };
      if (form.elements.mode.value === "adv") {
        input.advanced = { unitPrice: val("unitPrice"), area: val("area"), depRate: isNaN(val("depRate")) ? 0 : val("depRate"), depYears: isNaN(val("depYears")) ? 0 : val("depYears"), roadRate: val("roadRate") };
      } else {
        input.value = val("value");
      }
      render(out, compute(input));
    });
  }

  function render(out, res) {
    var h = [];
    if (!res.ok) {
      h.push('<p class="bq-calc-err" role="alert">' + res.errors.join("<br>") + "</p>");
    } else {
      h.push('<div class="bq-calc-total"><span>每年應納房屋稅（試算）</span><strong>' + fmt(res.tax) + " 元</strong></div>");
      h.push('<ol class="bq-calc-steps">');
      for (var i = 0; i < res.steps.length; i++) {
        var s = res.steps[i];
        var v = s.kind === "rate" ? fmtNum(s.value) + "%" : fmt(s.value) + " 元";
        h.push("<li><b>" + s.label + "</b>：" + v + '<span class="bq-calc-how">' + s.detail + "</span></li>");
      }
      h.push("</ol>");
    }
    h.push('<p class="bq-calc-note">試算結果僅供參考，實際稅額以稽徵機關核定為準。</p>');
    out.innerHTML = h.join("");
    out.hidden = false;
    if (out.focus) out.focus();
  }

  return { compute: compute, assessedValue: assessedValue, USES: USES, parseNum: parseNum, fmt: fmt, mountAll: mountAll };
});
