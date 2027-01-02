/*
 * 寶璣建設 bqfox.com 計算機共用小工具（2026-12-22）
 * 給房地合一稅、地價稅、契稅、印花稅、遺產稅、贈與稅、土地登記規費七個計算機共用：
 *   數字解析（千分位、全形數字）、日期解析（西元或民國）、千分位顯示、結果區塊輸出、表單綁定。
 * 網頁要先載入本檔，再載入各計算機的 JS；node 測試用 require 載入。
 * 純前端、無外部套件、不送出任何資料。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQCalcCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** 「1,234,567」「１２３４」「12 萬」以外的一般寫法 → 數字；空白回 NaN */
  function parseNum(s) {
    if (s === undefined || s === null) return NaN;
    if (typeof s === "number") return s;
    s = String(s).replace(/[０-９．，－]/g, function (c) {
      if (c === "．") return ".";
      if (c === "，") return ",";
      if (c === "－") return "-";
      return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    }).replace(/[,\s元%％‰]/g, "");
    if (s === "") return NaN;
    return Number(s);
  }

  /** 西元「2021-07-01」「2021/7/1」或民國「110/7/1」「110-07-01」「1100701」→ {y,m,d}（西元）；不合法回 null */
  function parseDate(s) {
    if (s === undefined || s === null) return null;
    if (typeof s === "object" && s.y) return s;
    s = String(s).trim().replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/[年月\.．／]/g, "/").replace(/日/g, "").replace(/[-－]/g, "/").replace(/^民國\s*/, "");
    var y, m, d, mt = s.match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})$/);
    if (mt) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
    else if ((mt = s.match(/^(\d{3})(\d{2})(\d{2})$/)) || (mt = s.match(/^(\d{4})(\d{2})(\d{2})$/))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
    else return null;
    if (y < 1000) y += 1911; // 民國年
    if (m < 1 || m > 12 || d < 1) return null;
    if (d > daysInMonth(y, m)) return null;
    return { y: y, m: m, d: d };
  }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  /** 比較兩個日期：a<b 回負數 */
  function cmpDate(a, b) { return (a.y - b.y) || (a.m - b.m) || (a.d - b.d); }
  /**
   * 加 n 年後的「相當日」。2/29 加到平年沒有相當日：期間末日為 2/28（民法第 121 條第 2 項），
   * 所以「超過 n 年」從 3/1 起算 ⇒ 回傳 3/1。
   */
  function addYears(a, n) {
    var y = a.y + n;
    if (a.d > daysInMonth(y, a.m)) return { y: y, m: a.m + 1, d: 1 };
    return { y: y, m: a.m, d: a.d };
  }
  function fmtDate(a) {
    if (!a) return "";
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return a.y + "-" + p(a.m) + "-" + p(a.d) + "（民國 " + (a.y - 1911) + " 年 " + a.m + " 月 " + a.d + " 日）";
  }

  /** 千分位整數（四捨五入到元，只用於顯示；稅額本身各計算機已依規定取整） */
  function fmt(n) {
    if (n === null || n === undefined || isNaN(n)) return "";
    var v = Math.round(Math.abs(Number(n)));
    return (n < 0 && v !== 0 ? "－" : "") + v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  /** 千分位，小數最多 4 位 */
  function fmtNum(n) {
    var s = (Math.round(Number(n) * 10000) / 10000).toString();
    var p = s.split(".");
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return p.join(".");
  }
  /** 元以下捨去（浮點誤差先補 1e-6） */
  function floorYuan(x) { return Math.floor(x + 1e-6); }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }

  /**
   * 把計算結果寫進結果區。res 格式（totalText、foot 選填：結果不是金額、或不是稅額時用）：
   *   { ok, errors[], totalLabel, total, rows: [[標題, 文字]], steps: [{label, value, unit, detail}], notes: [文字] }
   *   step.value 為數字時顯示「n 元」，unit 可改成「%」「‰」或空字串；value 為字串時原樣顯示。
   */
  function render(out, res) {
    var h = [];
    if (!res.ok) {
      h.push('<p class="bq-calc-err" role="alert">' + res.errors.map(esc).join("<br>") + "</p>");
    } else {
      h.push('<div class="bq-calc-total"><span>' + esc(res.totalLabel) + "</span><strong>" + (res.totalText ? esc(res.totalText) : fmt(res.total) + " 元") + "</strong></div>");
      if (res.rows && res.rows.length) {
        h.push('<table class="bq-calc-sum"><tbody>');
        for (var r = 0; r < res.rows.length; r++) h.push("<tr><th>" + esc(res.rows[r][0]) + "</th><td>" + esc(res.rows[r][1]) + "</td></tr>");
        h.push("</tbody></table>");
      }
      if (res.steps && res.steps.length) {
        h.push('<ol class="bq-calc-steps">');
        for (var i = 0; i < res.steps.length; i++) {
          var s = res.steps[i], v = "";
          if (typeof s.value === "number") {
            var unit = s.unit === undefined ? " 元" : s.unit;
            v = (unit === " 元" ? fmt(s.value) : fmtNum(s.value)) + unit;
          } else if (typeof s.value === "string") v = s.value;
          h.push("<li><b>" + esc(s.label) + "</b>" + (v ? "：" + esc(v) : "") + (s.detail ? '<span class="bq-calc-how">' + esc(s.detail) + "</span>" : "") + "</li>");
        }
        h.push("</ol>");
      }
      if (res.notes && res.notes.length) {
        for (var k = 0; k < res.notes.length; k++) h.push('<p class="bq-calc-note">' + esc(res.notes[k]) + "</p>");
      }
    }
    h.push('<p class="bq-calc-note">' + esc(res.foot || "試算結果僅供參考，實際稅額以稽徵機關核定為準。") + "</p>");
    out.innerHTML = h.join("");
    out.hidden = false;
    if (out.focus) out.focus();
  }

  /**
   * 綁定一個計算機區塊：
   *   name   data-bq-calc 的值
   *   read   function(form, helpers) → input
   *   compute function(input) → res
   *   sync   （選填）function(form) 依選項顯示／隱藏欄位
   */
  function bind(name, read, compute, sync) {
    if (typeof document === "undefined") return;
    var run = function () {
      var els = document.querySelectorAll('[data-bq-calc="' + name + '"]');
      for (var i = 0; i < els.length; i++) mount(els[i]);
    };
    function mount(el) {
      if (el.getAttribute("data-ready")) return;
      el.setAttribute("data-ready", "1");
      var form = el.querySelector("form"), out = el.querySelector("[data-out]");
      if (!form || !out) return;
      var helpers = {
        num: function (n) { var f = form.elements[n]; return f ? parseNum(f.value) : NaN; },
        num0: function (n) { var v = helpers.num(n); return isNaN(v) ? 0 : v; },
        str: function (n) { var f = form.elements[n]; return f ? String(f.value || "").trim() : ""; },
      };
      if (sync) { form.addEventListener("change", function () { sync(form); }); sync(form); }
      var inputs = form.querySelectorAll("input[data-money]");
      for (var i = 0; i < inputs.length; i++) {
        inputs[i].addEventListener("blur", function (e) {
          var n = parseNum(e.target.value);
          if (!isNaN(n) && e.target.value !== "") e.target.value = e.target.getAttribute("data-money") === "int" ? fmt(n) : fmtNum(n);
        });
      }
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var res;
        try { res = compute(read(form, helpers)); } catch (err) { res = { ok: false, errors: ["輸入的資料無法計算，請再檢查一次。"] }; }
        render(out, res);
      });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
    else run();
  }

  /** 依級距表算累進稅額。brackets: [{upTo: 上限（含）或 Infinity, rate}]，逐級累加，回 {tax, parts:[{from,to,rate,amount}]} */
  function progressive(x, brackets) {
    var tax = 0, prev = 0, parts = [];
    for (var i = 0; i < brackets.length && x > prev; i++) {
      var top = Math.min(x, brackets[i].upTo);
      var amt = (top - prev) * brackets[i].rate;
      parts.push({ from: prev, to: top, rate: brackets[i].rate, amount: amt });
      tax += amt;
      prev = brackets[i].upTo;
    }
    return { tax: tax, parts: parts };
  }

  return {
    parseNum: parseNum, parseDate: parseDate, cmpDate: cmpDate, addYears: addYears, fmtDate: fmtDate,
    fmt: fmt, fmtNum: fmtNum, floorYuan: floorYuan, render: render, bind: bind, progressive: progressive, esc: esc,
  };
});
