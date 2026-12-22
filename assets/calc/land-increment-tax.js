/*
 * 土地增值稅試算（寶璣建設 bqfox.com）
 * 計算邏輯與畫面共用這一份；scripts/test_calculators.mjs 直接讀這個檔測試。
 *
 * 依據（2026-12-22 於全國法規資料庫逐條核對）：
 *   土地稅法（G0340096，修正日期 114-01-24）第 31、32、33、34 條
 *   土地稅法施行細則（G0340097，修正日期 110-09-23）
 *     第 50 條附件四「土地漲價總數額之計算公式」
 *     第 53 條附件五「土地增值稅應徵稅額之計算公式」（A、B 係數直接取自附件五）
 *
 * 漲價總數額 ＝ 申報移轉現值 － 原規定地價或前次移轉現值 ×（物價指數 ÷ 100）－ 可減除費用
 * 第一級（漲價倍數未達 100%）：漲價總數額 × 20%
 * 第二級（100% 以上未達 200%）：漲價總數額 ×［30% －（30% － 20%）× 減徵率］－ 調整後原地價 × A
 * 第三級（200% 以上）：漲價總數額 ×［40% －（40% － 20%）× 減徵率］－ 調整後原地價 × B
 * 減徵率：持有超過 20 年 20%、超過 30 年 30%、超過 40 年 40%（土地稅法第 33 條第 6～8 項）
 * 自用住宅用地：符合面積上限的部分按 10%（土地稅法第 34 條第 1 項），超過部分按一般稅率
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQLandIncrementTax = api;
  if (typeof document !== "undefined") api.mountAll(document);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // 土地稅法施行細則第 53 條附件五
  var A = { 0: 0.10, 0.2: 0.08, 0.3: 0.07, 0.4: 0.06 };
  var B = { 0: 0.30, 0.2: 0.24, 0.3: 0.21, 0.4: 0.18 };

  /** 持有年數 → 減徵率。法條用語「超過二十年以上」，本試算以「超過」處理（剛好 20 年整不減徵）。 */
  function reductionRate(years) {
    var y = Number(years) || 0;
    if (y > 40) return 0.4;
    if (y > 30) return 0.3;
    if (y > 20) return 0.2;
    return 0;
  }

  /** 一般用地稅率的應徵稅額（不含自用住宅）。gain＝漲價總數額，base＝物價調整後原地價 */
  function generalTax(gain, base, r) {
    if (gain <= 0) return { tier: 0, tax: 0, rate: 0, minus: 0 };
    if (gain < base) return { tier: 1, tax: gain * 0.2, rate: 0.2, minus: 0 };
    if (gain < base * 2) {
      var rate2 = 0.3 - (0.3 - 0.2) * r;
      return { tier: 2, tax: gain * rate2 - base * A[r], rate: rate2, minus: base * A[r], coef: A[r] };
    }
    var rate3 = 0.4 - (0.4 - 0.2) * r;
    return { tier: 3, tax: gain * rate3 - base * B[r], rate: rate3, minus: base * B[r], coef: B[r] };
  }

  function floorYuan(x) {
    return Math.floor(x + 1e-6);
  }

  /**
   * input:
   *   declared   申報移轉現值總額（元）
   *   previous   原規定地價或前次移轉現值總額（元，未經物價調整）
   *   cpi        物價指數（%，例如 125.3；未調整填 100）
   *   deductions 可減除費用（元）：改良土地費用、工程受益費、土地重劃負擔總費用、捐地公告現值總額
   *   years      持有年數
   *   selfUse    是否申請自用住宅用地稅率
   *   selfRatio  自用住宅符合面積上限部分占全部的比例（0～1，預設 1）
   */
  function compute(input) {
    var declared = Number(input.declared);
    var previous = Number(input.previous);
    var cpi = Number(input.cpi);
    var deductions = Number(input.deductions || 0);
    var years = Number(input.years || 0);
    var selfUse = !!input.selfUse;
    var selfRatio = input.selfRatio === undefined || input.selfRatio === null || input.selfRatio === "" ? 1 : Number(input.selfRatio);
    var errors = [];
    if (!(declared > 0)) errors.push("請填申報移轉現值（大於 0）。");
    if (!(previous > 0)) errors.push("請填原規定地價或前次移轉現值（大於 0）。");
    if (!(cpi > 0)) errors.push("請填物價指數（大於 0；不調整請填 100）。");
    if (deductions < 0 || isNaN(deductions)) errors.push("可減除費用不可為負數。");
    if (years < 0 || isNaN(years)) errors.push("持有年數不可為負數。");
    if (selfUse && !(selfRatio >= 0 && selfRatio <= 1)) errors.push("自用住宅面積比例要在 0% 到 100% 之間。");
    if (errors.length) return { ok: false, errors: errors };

    var base = previous * cpi / 100;
    var gain = declared - base - deductions;
    var r = reductionRate(years);
    var multiple = gain / base;
    var res = {
      ok: true, base: base, gain: gain, multiple: multiple, reduction: r,
      selfUse: selfUse, selfRatio: selfUse ? selfRatio : 0, tier: 0, tax: 0, taxExact: 0, steps: [],
    };
    var steps = res.steps;
    steps.push({ label: "物價調整後的原地價", detail: "原規定地價或前次移轉現值 " + fmt(previous) + " 元 × 物價指數 " + fmtNum(cpi) + " ÷ 100", value: base });
    steps.push({ label: "土地漲價總數額", detail: "申報移轉現值 " + fmt(declared) + " 元 － 調整後原地價 " + fmt(base) + " 元 － 可減除費用 " + fmt(deductions) + " 元", value: gain });
    if (gain <= 0) {
      steps.push({ label: "應納稅額", detail: "沒有漲價（漲價總數額為 0 或負數），不產生土地增值稅", value: 0 });
      return res;
    }
    steps.push({ label: "漲價倍數", detail: "漲價總數額 ÷ 調整後原地價", value: multiple, kind: "pct" });

    var selfPart = selfUse ? gain * selfRatio : 0;
    var genGain = gain - selfPart;
    var genBase = selfUse ? base * (1 - selfRatio) : base;
    var g = generalTax(genGain, genBase, r);
    res.tier = g.tier;
    var selfTax = selfPart * 0.1;
    if (selfUse) {
      steps.push({ label: "自用住宅用地部分（稅率 10%）", detail: "漲價總數額 " + fmt(gain) + " 元 × 比例 " + fmtNum(selfRatio * 100) + "% × 10%", value: selfTax });
    }
    if (genGain > 0) {
      var who = selfUse ? "超過面積上限部分（一般稅率）" : "一般用地稅率";
      var tierName = ["", "第 1 級（漲價倍數未達 100%）", "第 2 級（漲價倍數 100% 以上未達 200%）", "第 3 級（漲價倍數 200% 以上）"][g.tier];
      var redText = r ? "持有超過 " + (r * 100) + " 年，超過 20% 的部分減徵 " + (r * 100) + "%" : "持有未超過 20 年，無長期持有減徵";
      steps.push({ label: "適用級距", detail: who + "：" + tierName + "；" + redText, value: null });
      var detail;
      if (g.tier === 1) detail = "漲價總數額 " + fmt(genGain) + " 元 × 20%";
      else detail = "漲價總數額 " + fmt(genGain) + " 元 × " + fmtNum(g.rate * 100) + "% － 調整後原地價 " + fmt(genBase) + " 元 × " + g.coef.toFixed(2) + "（累進差額 " + fmt(g.minus) + " 元）";
      steps.push({ label: who + "稅額", detail: detail, value: g.tax });
    }
    res.taxExact = selfTax + g.tax;
    res.tax = floorYuan(res.taxExact);
    res.selfTax = selfTax;
    res.generalTax = g.tax;
    steps.push({ label: "應納土地增值稅", detail: selfUse && genGain > 0 ? "自用住宅部分＋一般稅率部分，元以下捨去" : "元以下捨去", value: res.tax });
    return res;
  }

  // ───────── 數字格式 ─────────
  function parseNum(s) {
    if (s === undefined || s === null) return NaN;
    s = String(s).replace(/[０-９．，]/g, function (c) {
      return c === "．" ? "." : c === "，" ? "," : String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    }).replace(/[,\s元]/g, "");
    if (s === "") return NaN;
    return Number(s);
  }
  function fmt(n) {
    if (n === null || n === undefined || isNaN(n)) return "";
    var neg = n < 0;
    var v = Math.round(Math.abs(n));
    return (neg ? "－" : "") + v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function fmtNum(n) {
    var s = (Math.round(n * 10000) / 10000).toString();
    var p = s.split(".");
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return p.join(".");
  }

  // ───────── 畫面 ─────────
  function mountAll(doc) {
    var run = function () {
      var els = doc.querySelectorAll('[data-bq-calc="land-increment-tax"]');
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
    var selfBox = el.querySelector("[data-self-box]");
    function val(name) { var f = form.elements[name]; return f ? parseNum(f.value) : NaN; }
    form.addEventListener("change", function () {
      var on = form.elements.selfUse && form.elements.selfUse.value === "1";
      if (selfBox) selfBox.hidden = !on;
    });
    var inputs = form.querySelectorAll("input[data-money]");
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].addEventListener("blur", function (e) {
        var n = parseNum(e.target.value);
        if (!isNaN(n) && e.target.value !== "") e.target.value = e.target.getAttribute("data-money") === "int" ? fmt(n) : fmtNum(n);
      });
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var area = val("area"), num = val("shareNum"), den = val("shareDen");
      var errs = [];
      if (!(area > 0)) errs.push("請填土地面積（大於 0）。");
      if (!(num > 0) || !(den > 0) || num > den) errs.push("權利範圍請填分子與分母（分子不大於分母）。");
      var share = num / den;
      var ratioPct = val("selfRatio");
      var res = errs.length ? { ok: false, errors: errs } : compute({
        declared: val("declaredUnit") * area * share,
        previous: val("previousUnit") * area * share,
        cpi: val("cpi"),
        deductions: isNaN(val("deductions")) ? 0 : val("deductions"),
        years: isNaN(val("years")) ? 0 : val("years"),
        selfUse: form.elements.selfUse.value === "1",
        selfRatio: isNaN(ratioPct) ? 1 : ratioPct / 100,
      });
      render(out, res, area * share);
    });
  }

  function render(out, res, landArea) {
    var h = [];
    if (!res.ok) {
      h.push('<p class="bq-calc-err" role="alert">' + res.errors.join("<br>") + "</p>");
    } else {
      h.push('<div class="bq-calc-total"><span>應納土地增值稅（試算）</span><strong>' + fmt(res.tax) + " 元</strong></div>");
      h.push('<table class="bq-calc-sum"><tbody>');
      h.push("<tr><th>土地漲價總數額</th><td>" + fmt(res.gain) + " 元</td></tr>");
      if (res.gain > 0) h.push("<tr><th>漲價倍數</th><td>" + fmtNum(res.multiple * 100) + "%</td></tr>");
      h.push("<tr><th>適用級距</th><td>" + tierText(res) + "</td></tr>");
      h.push("<tr><th>計算面積（面積 × 持分）</th><td>" + fmtNum(landArea) + " 平方公尺</td></tr>");
      h.push("</tbody></table>");
      h.push('<ol class="bq-calc-steps">');
      for (var i = 0; i < res.steps.length; i++) {
        var s = res.steps[i];
        var v = s.value === null ? "" : s.kind === "pct" ? fmtNum(s.value * 100) + "%" : fmt(s.value) + " 元";
        h.push("<li><b>" + s.label + "</b>" + (v ? "：" + v : "") + '<span class="bq-calc-how">' + s.detail + "</span></li>");
      }
      h.push("</ol>");
    }
    h.push('<p class="bq-calc-note">試算結果僅供參考，實際稅額以稽徵機關核定為準。</p>');
    out.innerHTML = h.join("");
    out.hidden = false;
    if (out.focus) out.focus();
  }

  function tierText(res) {
    if (res.gain <= 0) return "沒有漲價，不課稅";
    var parts = [];
    if (res.selfUse && res.selfRatio > 0) parts.push("自用住宅用地 10%");
    if (!res.selfUse || res.selfRatio < 1) {
      parts.push(["", "一般稅率第 1 級 20%", "一般稅率第 2 級 30%", "一般稅率第 3 級 40%"][res.tier] +
        (res.reduction ? "（長期持有減徵 " + res.reduction * 100 + "%）" : ""));
    }
    return parts.join("＋");
  }

  return { compute: compute, generalTax: generalTax, reductionRate: reductionRate, parseNum: parseNum, fmt: fmt, mountAll: mountAll, A: A, B: B };
});
