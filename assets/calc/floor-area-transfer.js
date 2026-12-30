/*
 * 容積移轉試算：送出基地換算移入容積、接受基地移入上限（寶璣建設 bqfox.com）
 * 只算「容積數量」（平方公尺），不算價錢、不估價。
 * 計算邏輯與畫面共用這一份；scripts/test_floor_area_transfer.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js（只用 parseNum、fmtNum、esc；結果單位是平方公尺，所以畫面輸出不用 core.render）。
 *
 * 依據（2026-12-31 於全國法規資料庫核對）：
 *   都市計畫容積移轉實施辦法（D0070028，修正日期 民國 103 年 08 月 04 日；頁面無未生效條文標示）
 *     第 5 條第 5 款：基準容積＝都市計畫及其相關法規規定之容積率上限乘土地面積所得之積數
 *     第 6 條第 1 項：送出基地以三款為限（第 1 款保存建築所定著之土地、第 2 款公共開放空間之可建築土地、
 *                     第 3 款私有都市計畫公共設施保留地，不含應以區段徵收、市地重劃或其他方式整體開發取得者）
 *     第 6 條第 3 項：第 2 款土地坵形應完整，面積不得小於五百平方公尺（有但書）
 *     第 8 條：接受基地可移入容積以不超過基準容積百分之三十為原則；特定地區得酌予增加，但不得超過百分之四十
 *     第 9 條第 1 項：接受基地移入之容積＝送出基地之土地面積ｘ（當期送出基地公告土地現值／當期接受基地公告土地現值）ｘ接受基地之容積率
 *     第 9 條第 2 項：第 6 條第 1 項第 1 款土地 ⇒ 再乘〔1－（送出基地現已建築之容積／送出基地之基準容積）〕
 *     第 9 條第 3 項：第 3 款且因國家公益需要設定地上權、徵收地上權或註記供捷運系統穿越使用者
 *                     ⇒ 再乘〔1－（該情形之補償費用／該情形時之公告土地現值）〕
 *     第 10 條：送出基地除第 6 條第 1 項第 2 款外得分次移轉；接受基地在第 8 條上限內得分次移入不同送出基地之容積
 *   都市計畫法（D0070001，修正日期 民國 110 年 05 月 26 日）第 83 條之 1：授權訂定上開辦法
 *
 * 條文沒有規定小數位數，本檔不取整，畫面顯示到小數第 2 位。
 * 坪換算：1 坪＝400/121 平方公尺（本站專文 land-transcript-guide 的寫法）。
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQFloorAreaTransfer = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var PING = 400 / 121; // 1 坪的平方公尺數
  var CAP = { normal: 0.30, special: 0.40 }; // 第 8 條第 1 項、第 2 項

  var TYPE_TEXT = {
    reserved: "私有都市計畫公共設施保留地（第 6 條第 1 項第 3 款）",
    reservedPublic: "公共設施保留地，已因國家公益需要設定地上權、徵收地上權或註記供捷運系統穿越使用（第 9 條第 3 項）",
    heritage: "應予保存或有保存價值之建築所定著之土地（第 6 條第 1 項第 1 款）",
    openSpace: "提供作為公共開放空間使用之可建築土地（第 6 條第 1 項第 2 款）",
  };

  function toPing(m2) { return m2 / PING; }
  function r2(x) { return Math.round(x * 100) / 100; }
  function num(v) { var n = C.parseNum(v); return n; }

  /**
   * 第 9 條第 1 項的基本換算（未扣減）
   *   area   送出基地土地面積（平方公尺）
   *   vSend  申請當期送出基地公告土地現值
   *   vRecv  申請當期接受基地公告土地現值
   *   far    接受基地容積率（%）
   */
  function baseTransfer(area, vSend, vRecv, far) {
    return area * (vSend / vRecv) * (far / 100);
  }

  /** 第 9 條第 2 項的扣減係數：1－（現已建築容積／送出基地基準容積） */
  function heritageFactor(built, sendBase) { return 1 - built / sendBase; }

  /** 第 9 條第 3 項的扣減係數：1－（補償費用／當時公告土地現值） */
  function publicUseFactor(comp, value) { return 1 - comp / value; }

  /** 第 8 條上限：接受基地基準容積（第 5 條第 5 款：容積率上限 × 面積）× 30% 或 40% */
  function recvCap(recvArea, recvFar, special) {
    var base = recvArea * (recvFar / 100);
    return { base: base, rate: special ? CAP.special : CAP.normal, cap: base * (special ? CAP.special : CAP.normal) };
  }

  /**
   * input：
   *   type       reserved／reservedPublic／heritage／openSpace
   *   area       送出基地土地面積（平方公尺）
   *   vSend      申請當期送出基地公告土地現值（每平方公尺，元）
   *   vRecv      申請當期接受基地公告土地現值（每平方公尺，元）
   *   recvFar    接受基地容積率（%）
   *   built      （heritage）送出基地現已建築之容積（平方公尺）
   *   sendFar    （heritage）送出基地容積率上限（%），用來算送出基地基準容積
   *   comp       （reservedPublic）補償費用（元）
   *   compValue  （reservedPublic）設定地上權、徵收地上權或註記時之公告土地現值（元，與補償費用同一範圍）
   *   recvArea   （選填，第二段）接受基地土地面積（平方公尺）
   *   special    （第二段）是否位於第 8 條第 2 項的地區（上限 40%）
   *   already    （第二段，選填）接受基地已獲准移入的容積（平方公尺，第 10 條分次移入）
   */
  function compute(p) {
    var type = TYPE_TEXT[p.type] ? p.type : "reserved";
    var area = num(p.area), vSend = num(p.vSend), vRecv = num(p.vRecv), far = num(p.recvFar);
    var errors = [];
    if (!(area > 0)) errors.push("請填送出基地土地面積（大於 0 的平方公尺數）。");
    if (!(vSend > 0)) errors.push("請填申請當期送出基地的公告土地現值（大於 0）。");
    if (!(vRecv > 0)) errors.push("請填申請當期接受基地的公告土地現值（大於 0）。");
    if (!(far > 0)) errors.push("請填接受基地的容積率（%，大於 0）。");
    var built = num(p.built), sendFar = num(p.sendFar), comp = num(p.comp), compValue = num(p.compValue);
    if (type === "heritage") {
      if (isNaN(built) || built < 0) errors.push("請填送出基地現已建築之容積（平方公尺，可填 0）。");
      if (!(sendFar > 0)) errors.push("請填送出基地的容積率上限（%），用來算送出基地的基準容積。");
    }
    if (type === "reservedPublic") {
      if (isNaN(comp) || comp < 0) errors.push("請填因設定地上權、徵收地上權或註記捷運穿越所領的補償費用（元，可填 0）。");
      if (!(compValue > 0)) errors.push("請填設定地上權、徵收地上權或註記當時的公告土地現值（元，與補償費用同一範圍）。");
    }
    var recvArea = num(p.recvArea), already = num(p.already);
    if (!isNaN(recvArea) && recvArea < 0) errors.push("接受基地面積不可為負數。");
    if (!isNaN(already) && already < 0) errors.push("已移入容積不可為負數。");
    if (errors.length) return { ok: false, errors: errors };

    var steps = [], rows = [], notes = [];
    var ratio = vSend / vRecv;
    var basic = baseTransfer(area, vSend, vRecv, far);
    steps.push({ label: "送出基地面積", text: C.fmtNum(area) + " 平方公尺（約 " + C.fmtNum(r2(toPing(area))) + " 坪）" });
    steps.push({ label: "公告土地現值比值", text: C.fmtNum(Math.round(ratio * 10000) / 10000), detail: "送出基地當期公告土地現值 ÷ 接受基地當期公告土地現值（第 9 條第 1 項）" });
    steps.push({ label: "第 9 條第 1 項換算", text: C.fmtNum(r2(basic)) + " 平方公尺", detail: C.fmtNum(area) + " × " + C.fmtNum(Math.round(ratio * 10000) / 10000) + " × " + C.fmtNum(far) + "%" });

    var factor = 1, moved = basic;
    if (type === "heritage") {
      var sendBase = area * (sendFar / 100);
      factor = heritageFactor(built, sendBase);
      steps.push({ label: "送出基地基準容積", text: C.fmtNum(r2(sendBase)) + " 平方公尺", detail: C.fmtNum(area) + " × " + C.fmtNum(sendFar) + "%（第 5 條第 5 款）" });
      steps.push({ label: "扣除已建築容積比率", text: "× " + C.fmtNum(Math.round(factor * 10000) / 10000), detail: "1 －（" + C.fmtNum(built) + " ÷ " + C.fmtNum(r2(sendBase)) + "）（第 9 條第 2 項）" });
    } else if (type === "reservedPublic") {
      factor = publicUseFactor(comp, compValue);
      steps.push({ label: "扣除已領補償比率", text: "× " + C.fmtNum(Math.round(factor * 10000) / 10000), detail: "1 －（補償費用 ÷ 當時公告土地現值）（第 9 條第 3 項）" });
    }
    if (factor < 0) factor = 0;
    moved = basic * factor;
    if (factor === 0 && type !== "reserved" && type !== "openSpace") {
      notes.push(type === "heritage" ? "現已建築容積已達或超過送出基地基準容積，依第 9 條第 2 項算出的移入容積為 0。" : "補償費用已達或超過當時公告土地現值，依第 9 條第 3 項算出的移入容積為 0。");
    }
    if (factor !== 1) steps.push({ label: "扣減後移入容積", text: C.fmtNum(r2(moved)) + " 平方公尺" });

    rows.push(["送出基地種類", TYPE_TEXT[type]]);
    rows.push(["接受基地可移入容積（第 9 條）", C.fmtNum(r2(moved)) + " 平方公尺（約 " + C.fmtNum(r2(toPing(moved))) + " 坪）"]);
    rows.push(["每 1 平方公尺送出基地換得", C.fmtNum(Math.round(moved / area * 10000) / 10000) + " 平方公尺容積"]);

    if (type === "openSpace") {
      notes.push("公共開放空間類送出基地，坵形應完整，面積不得小於五百平方公尺（第 6 條第 3 項，有法令變更致不能建築、或經勘定無法合併建築之小建築基地的例外），而且不得分次移轉（第 10 條）。");
      if (area < 500) notes.push("您填的面積未滿 500 平方公尺，除非屬第 6 條第 3 項但書的情形，否則不符送出基地資格。");
    }
    if (type === "reserved" || type === "reservedPublic") {
      notes.push("公共設施保留地都市計畫書規定應以區段徵收、市地重劃或其他方式整體開發取得者，不能當送出基地（第 6 條第 1 項第 3 款但書）；許可前送出基地要贈與登記為公有（第 13 條）。");
    }

    var cap = null;
    if (recvArea > 0) {
      cap = recvCap(recvArea, far, !!p.special);
      var used = isNaN(already) ? 0 : already;
      var room = Math.max(0, cap.cap - used);
      var fits = Math.min(moved, room);
      var perUnit = moved / area;
      var needArea = perUnit > 0 ? room / perUnit : NaN;
      steps.push({ label: "接受基地基準容積", text: C.fmtNum(r2(cap.base)) + " 平方公尺", detail: C.fmtNum(recvArea) + " × " + C.fmtNum(far) + "%（第 5 條第 5 款）" });
      steps.push({ label: "第 8 條可移入上限", text: C.fmtNum(r2(cap.cap)) + " 平方公尺", detail: C.fmtNum(r2(cap.base)) + " × " + Math.round(cap.rate * 100) + "%（" + (p.special ? "第 8 條第 2 項，最多 40%" : "第 8 條第 1 項原則 30%") + "）" });
      if (used > 0) steps.push({ label: "扣除已獲准移入的容積", text: C.fmtNum(r2(room)) + " 平方公尺", detail: C.fmtNum(r2(cap.cap)) + " － " + C.fmtNum(used) + "（第 10 條分次移入，合計不超過上限）" });
      rows.push(["接受基地還可移入（上限）", C.fmtNum(r2(room)) + " 平方公尺"]);
      rows.push(["這筆送出基地可用進去的容積", C.fmtNum(r2(fits)) + " 平方公尺" + (moved > room ? "（超過上限的 " + C.fmtNum(r2(moved - room)) + " 平方公尺移不進這塊接受基地）" : "")]);
      if (!isNaN(needArea)) rows.push(["要填滿上限約需送出基地面積", C.fmtNum(r2(needArea)) + " 平方公尺（同樣的公告土地現值比值與容積率）"]);
      cap.room = room; cap.fits = fits; cap.needArea = needArea;
    }
    notes.push("各直轄市、縣（市）另有審查許可條件（第 4 條），容積能不能移、移入地區與優先次序，另依當地規定；實際移入容積以主管機關核定為準。本工具只算容積數量，不估價。");
    return {
      ok: true, type: type, ratio: ratio, basic: basic, factor: factor, moved: moved, ping: toPing(moved), cap: cap,
      rows: rows, steps: steps, notes: notes,
    };
  }

  function render(out, res) {
    var e = C.esc, h = [];
    if (!res.ok) {
      h.push('<p class="bq-calc-err" role="alert">' + res.errors.map(e).join("<br>") + "</p>");
    } else {
      h.push('<div class="bq-calc-total"><span>接受基地可移入容積（試算）</span><strong>' + e(C.fmtNum(r2(res.moved))) + " 平方公尺</strong></div>");
      h.push('<table class="bq-calc-sum"><tbody>');
      for (var r = 0; r < res.rows.length; r++) h.push("<tr><th>" + e(res.rows[r][0]) + "</th><td>" + e(res.rows[r][1]) + "</td></tr>");
      h.push("</tbody></table>");
      h.push('<ol class="bq-calc-steps">');
      for (var i = 0; i < res.steps.length; i++) {
        var s = res.steps[i];
        h.push("<li><b>" + e(s.label) + "</b>" + (s.text ? "：" + e(s.text) : "") + (s.detail ? '<span class="bq-calc-how">' + e(s.detail) + "</span>" : "") + "</li>");
      }
      h.push("</ol>");
      for (var k = 0; k < res.notes.length; k++) h.push('<p class="bq-calc-note">' + e(res.notes[k]) + "</p>");
    }
    h.push('<p class="bq-calc-note">試算結果僅供參考，實際可移入容積以主管機關核定為準。</p>');
    out.innerHTML = h.join("");
    out.hidden = false;
    if (out.focus) out.focus();
  }

  function read(form) {
    var v = function (n) { var f = form.elements[n]; return f ? f.value : ""; };
    var t = form.querySelector('input[name="type"]:checked');
    var sp = form.querySelector('input[name="special"]:checked');
    return {
      type: t ? t.value : "reserved", area: v("area"), vSend: v("vSend"), vRecv: v("vRecv"), recvFar: v("recvFar"),
      built: v("built"), sendFar: v("sendFar"), comp: v("comp"), compValue: v("compValue"),
      recvArea: v("recvArea"), already: v("already"), special: sp ? sp.value === "1" : false,
    };
  }

  function sync(form) {
    var t = form.querySelector('input[name="type"]:checked');
    var type = t ? t.value : "reserved";
    var blocks = form.querySelectorAll("[data-show]");
    for (var i = 0; i < blocks.length; i++) blocks[i].hidden = blocks[i].getAttribute("data-show") !== type;
    var ping = form.querySelector("[data-ping]");
    if (ping) {
      var a = C.parseNum(form.elements.area.value);
      ping.textContent = a > 0 ? "約 " + C.fmtNum(r2(toPing(a))) + " 坪" : "";
    }
  }

  function mount(el) {
    if (el.getAttribute("data-ready")) return;
    el.setAttribute("data-ready", "1");
    var form = el.querySelector("form"), out = el.querySelector("[data-out]");
    if (!form || !out) return;
    form.addEventListener("change", function () { sync(form); });
    form.addEventListener("input", function () { sync(form); });
    sync(form);
    var pingBtn = form.querySelector("[data-from-ping]");
    if (pingBtn) pingBtn.addEventListener("click", function () {
      var p = C.parseNum(form.elements.areaPing.value), msg = form.querySelector("[data-ping-msg]");
      if (!(p > 0)) { msg.textContent = "請先填坪數。"; return; }
      form.elements.area.value = C.fmtNum(r2(p * PING));
      msg.textContent = "已換算成 " + C.fmtNum(r2(p * PING)) + " 平方公尺填進面積欄。";
      sync(form);
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var res;
      try { res = compute(read(form)); } catch (err) { res = { ok: false, errors: ["輸入的資料無法計算，請再檢查一次。"] }; }
      render(out, res);
    });
  }

  if (typeof document !== "undefined" && C) {
    var run = function () {
      var els = document.querySelectorAll('[data-bq-calc="floor-area-transfer"]');
      for (var i = 0; i < els.length; i++) mount(els[i]);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
    else run();
  }

  return { compute: compute, baseTransfer: baseTransfer, heritageFactor: heritageFactor, publicUseFactor: publicUseFactor, recvCap: recvCap, toPing: toPing, PING: PING, CAP: CAP };
});
