/*
 * 道路用地買賣應備文件檢查表（寶璣建設 bqfox.com）
 * 勾選狀態只存在這台電腦的瀏覽器（localStorage），不會送出任何資料。
 * 計算邏輯（完成數、讀回存檔、切換情況）與畫面分開；scripts/test_road_land_documents.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js（用它的數字格式化）。
 *
 * 文件清單的內容寫在 tools/road-land-documents/index.html，每一項都註明取自哪一篇本站專文；
 * 引用的條文 2026-12-31 於全國法規資料庫核對：
 *   土地法 D0060001（修正日期 113-08-07）第 34 條之 1、第 73 條、第 76 條
 *   土地稅法 G0340096（修正日期 114-01-24）第 39 條第 2 項、第 49 條
 *   平均地權條例 D0060009（修正日期 112-02-08）第 47 條第 2 項
 *   土地登記規則 D0060003（修正日期 110-07-13）第 24 條之 1、第 40 條、第 41 條第 10 款、第 97 條、第 119 條
 *   都市計畫容積移轉實施辦法 D0070028（修正日期 103-08-04）第 16 條、第 17 條
 *   遺產及贈與稅法施行細則 G0340073（修正日期 110-04-26）第 44 條、第 45 條、第 49 條
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQRoadLandDocs = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var STORE_KEY = "bq-road-land-docs-v1";

  /** 完成數：ids 裡有幾項在 checked 中為 true。pct 無條件捨去到整數（沒有項目時為 0）。 */
  function progress(checked, ids) {
    var done = 0, seen = {}, total = 0;
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (seen[id]) continue; // 同一個 id 只算一次
      seen[id] = 1;
      total++;
      if (checked && checked[id] === true) done++;
    }
    var pct = total ? Math.floor((done * 100) / total) : 0;
    return { done: done, total: total, pct: pct };
  }

  /** 各組的完成數。groups: [{id, items:[id…]}] → {組 id: progress}，另加 all（全部不重複項目）。 */
  function groupProgress(checked, groups) {
    var out = {}, all = [];
    for (var i = 0; i < groups.length; i++) {
      out[groups[i].id] = progress(checked, groups[i].items);
      all = all.concat(groups[i].items);
    }
    out.all = progress(checked, all);
    return out;
  }

  /** 讀回存檔：壞掉的 JSON、不是陣列、不在清單上的 id 一律丟掉。 */
  function parseSaved(raw, validIds) {
    var ok = {}, out = {};
    for (var i = 0; i < validIds.length; i++) ok[validIds[i]] = 1;
    var arr;
    try { arr = JSON.parse(raw); } catch (e) { return out; }
    if (!arr || Object.prototype.toString.call(arr) !== "[object Array]") return out;
    for (var j = 0; j < arr.length; j++) {
      if (typeof arr[j] === "string" && ok[arr[j]]) out[arr[j]] = true;
    }
    return out;
  }

  /** 存檔：只存打勾的 id，排序後輸出，方便比對。 */
  function serialize(checked) {
    var ids = [];
    for (var k in checked) if (Object.prototype.hasOwnProperty.call(checked, k) && checked[k] === true) ids.push(k);
    ids.sort();
    return JSON.stringify(ids);
  }

  /** 切換情況：all 或不認得的值 ⇒ 全部顯示；否則只顯示該組。 */
  function visibleGroups(choice, groupIds) {
    for (var i = 0; i < groupIds.length; i++) if (groupIds[i] === choice) return [choice];
    return groupIds.slice();
  }

  function fmtCount(p) {
    var n = C && C.fmtNum ? C.fmtNum : String;
    return "已勾 " + n(p.done) + "／" + n(p.total) + " 項";
  }

  // ───── 畫面 ─────
  function mount(el) {
    if (el.getAttribute("data-ready")) return;
    el.setAttribute("data-ready", "1");
    var boxes = el.querySelectorAll("input[type=checkbox][data-doc]");
    var groupEls = el.querySelectorAll("[data-doc-group]");
    var groups = [], groupIds = [], validIds = [];
    for (var g = 0; g < groupEls.length; g++) {
      var items = [], gb = groupEls[g].querySelectorAll("input[type=checkbox][data-doc]");
      for (var b = 0; b < gb.length; b++) items.push(gb[b].id);
      groups.push({ id: groupEls[g].getAttribute("data-doc-group"), items: items });
      groupIds.push(groupEls[g].getAttribute("data-doc-group"));
    }
    for (var i = 0; i < boxes.length; i++) validIds.push(boxes[i].id);

    var store = null;
    try { store = window.localStorage; store.getItem(STORE_KEY); } catch (e) { store = null; }
    var checked = store ? parseSaved(store.getItem(STORE_KEY) || "[]", validIds) : {};
    for (var c = 0; c < boxes.length; c++) boxes[c].checked = checked[boxes[c].id] === true;

    var status = el.querySelector("[data-doc-status]");
    function refresh() {
      var gp = groupProgress(checked, groups);
      for (var k = 0; k < groupEls.length; k++) {
        var s = groupEls[k].querySelector("[data-doc-count]");
        if (s) s.textContent = fmtCount(gp[groupIds[k]]);
      }
      if (status) {
        var vis = visibleGroups(currentChoice(), groupIds);
        var ids = [];
        for (var v = 0; v < groups.length; v++) if (vis.indexOf(groups[v].id) >= 0) ids = ids.concat(groups[v].items);
        status.textContent = "目前顯示的清單：" + fmtCount(progress(checked, ids)) + "（勾選只存在這台電腦的瀏覽器）";
      }
    }
    function save() {
      if (!store) return;
      try { store.setItem(STORE_KEY, serialize(checked)); } catch (e) { /* 存不了就只在本頁有效 */ }
    }

    var radios = el.querySelectorAll("input[type=radio][name=doc-view]");
    function currentChoice() {
      for (var r = 0; r < radios.length; r++) if (radios[r].checked) return radios[r].value;
      return "all";
    }
    function applyView() {
      var vis = visibleGroups(currentChoice(), groupIds);
      for (var k = 0; k < groupEls.length; k++) {
        if (vis.indexOf(groupIds[k]) >= 0) groupEls[k].removeAttribute("hidden");
        else groupEls[k].setAttribute("hidden", "");
      }
      refresh();
    }
    for (var r = 0; r < radios.length; r++) radios[r].addEventListener("change", applyView);

    el.addEventListener("change", function (e) {
      var t = e.target;
      if (!t || t.type !== "checkbox" || !t.hasAttribute("data-doc")) return;
      if (t.checked) checked[t.id] = true; else delete checked[t.id];
      save();
      refresh();
    });

    var printBtn = el.querySelector("[data-doc-print]");
    if (printBtn) printBtn.addEventListener("click", function () { window.print(); });
    var clearBtn = el.querySelector("[data-doc-clear]");
    if (clearBtn) clearBtn.addEventListener("click", function () {
      if (!window.confirm("要清除這台電腦上所有的勾選嗎？")) return;
      checked = {};
      for (var x = 0; x < boxes.length; x++) boxes[x].checked = false;
      save();
      refresh();
    });
    applyView();
  }

  if (typeof document !== "undefined") {
    var run = function () {
      var els = document.querySelectorAll("[data-bq-checklist=road-land-documents]");
      for (var i = 0; i < els.length; i++) mount(els[i]);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
    else run();
  }

  return { STORE_KEY: STORE_KEY, progress: progress, groupProgress: groupProgress, parseSaved: parseSaved, serialize: serialize, visibleGroups: visibleGroups, fmtCount: fmtCount };
});
