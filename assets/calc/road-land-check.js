/*
 * 道路用地自我判斷（寶璣建設 bqfox.com）
 * 判斷邏輯與畫面共用這一份；scripts/test_road_land_check.mjs 直接讀這個檔測試。
 * 需先載入 assets/calc/bq-calc-core.js（只用到 esc）。
 * 純前端：答案只在瀏覽器內判斷，不送出、不保存、不收集任何個人資料。
 *
 * 法條（2026-12-31 於全國法規資料庫核對，逐字照抄在下方 LAW）：
 *   土地稅減免規則（G0340098，修正日期 民國 99 年 05 月 07 日）第 9 條、第 11 條
 *   土地稅法（G0340096，修正日期 民國 114 年 01 月 24 日）第 19 條
 *
 * 各類型「能不能買賣／徵收或怎麼取得／下一步文件」一律取自本站專文原句或轉述，
 * 出處寫在每個類型的 src 欄；專文沒寫到的一律寫「以主管機關認定為準」。
 */
(function (root, factory) {
  var core = (typeof module === "object" && module.exports) ? require("./bq-calc-core.js") : root.BQCalcCore;
  var api = factory(core);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BQRoadLandCheck = api;
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var LAW = {
    r9: { cite: "土地稅減免規則第 9 條", text: "無償供公眾通行之道路土地，經查明屬實者，在使用期間內，地價稅或田賦全免。但其屬建造房屋應保留之法定空地部分，不予免徵。" },
    r11: { cite: "土地稅減免規則第 11 條", text: "都市計畫公共設施保留地，在保留期間未作任何使用並與使用中之土地隔離者，地價稅或田賦全免。" },
    t19: { cite: "土地稅法第 19 條", text: "都市計畫公共設施保留地，在保留期間仍為建築使用者，除自用住宅用地依第十七條之規定外，統按千分之六計徵地價稅；其未作任何使用並與使用中之土地隔離者，免徵地價稅。" },
  };

  var AUTH = "以主管機關認定為準。";

  /* 每一型的說法。src：取自哪一篇專文的哪一句（交件清單也照這裡）。 */
  var TYPES = {
    reserved: {
      no: "第 1 型", name: "都市計畫道路用地，尚未開闢（公共設施保留地）",
      summary: "都市計畫劃設、預定開闢為道路的土地；政府還沒以徵收、區段徵收或市地重劃取得之前，仍屬私人所有，稱為公共設施保留地。",
      sell: "可以。政府還沒取得的道路用地仍是私人土地，可以買賣、繼承、贈與、設定抵押。公共設施保留地尚未被徵收前的移轉免徵土地增值稅，但仍要申報。",
      acquire: "政府以徵收、區段徵收或市地重劃取得，但法律沒有規定幾年內要完成，時程取決於地方政府的開闢計畫與預算。徵收時，土地按毗鄰非公共設施保留地的平均市價補償。",
      tax: "看實際使用情形：保留期間仍為建築使用者，除自用住宅用地外，統按千分之六計徵；未作任何使用並與使用中之土地隔離者，免徵。",
      laws: ["t19", "r11"],
      docs: ["土地使用分區證明（向地方政府都市計畫主管機關或公所申請）", "都市計畫書圖（看計畫道路寬度、是否屬應以區段徵收或市地重劃取得的地區）", "新申請的土地登記謄本（所有權人、權利範圍、抵押與限制登記）", "向地方政府工務或都市計畫單位查詢這段道路有沒有核定的開闢計畫與預算"],
      articles: [["what-is-road-land-complete", "道路用地是什麼？完整指南"], ["planned-road-guide", "計畫道路是什麼？"], ["public-facility-reserved-land-guide", "公共設施保留地是什麼？"]],
      src: ["what-is-road-land-complete：「道路用地是都市計畫法第42條第1項第1款列舉的公共設施用地之一……取得之前仍屬私人所有，稱為公共設施保留地。」", "what-is-road-land-complete：「仍是私人土地，地主可以買賣、繼承、贈與、設定抵押」", "what-is-road-land-complete：「公共設施保留地尚未被徵收前的移轉，依土地稅法第39條第2項免徵土地增值稅，但仍要申報」", "what-is-road-land-complete：「沒有規定幾年內要完成，時程取決於地方政府的開闢計畫與預算……以毗鄰非公共設施保留地的平均市價為準」", "what-is-road-land-complete「怎麼確認土地是不是道路用地？」一節的五項查證"],
    },
    opened: {
      no: "第 2 型", name: "都市計畫道路用地，已開闢但政府未取得（未徵收）",
      summary: "政府或公眾已經把道路用地鋪成道路使用，但土地還沒有被徵收或價購，所有權仍登記在地主名下。",
      sell: "可以。政府還沒取得的道路用地仍是私人土地；只要仍是公共設施保留地、尚未被政府取得，已開闢與否不影響免徵土地增值稅的適用。但已經供公眾通行的道路，地主不能自行圍起來或改作停車場收費。",
      acquire: "可以先書面要求需地機關說明使用依據，並請求協議價購或徵收；使用期間能否請求不當得利，要看政府使用有無法律上原因，由法院個案認定。",
      tax: "無償供公眾通行的道路土地，經查明屬實者，在使用期間內地價稅全免，但屬建造房屋應保留的法定空地部分不免；要向稅捐稽徵機關申請。",
      laws: ["r9"],
      docs: ["土地使用分區證明", "新申請的土地登記謄本", "地籍圖與現況照片（申請地價稅減免時附上）", "需地機關對使用依據的書面答覆"],
      articles: [["unacquired-road-land-solutions", "計畫道路用地未徵收怎麼辦？"], ["what-is-road-land-complete", "道路用地是什麼？完整指南"]],
      src: ["unacquired-road-land-solutions：「計畫道路已開闢未徵收，是指政府或公眾已經把道路用地鋪成道路使用，但土地還沒有被徵收或價購，所有權仍登記在地主名下。」", "unacquired-road-land-solutions 表格：「只要仍是公共設施保留地、尚未被政府取得，已開闢與否不影響免徵土地增值稅的適用」", "unacquired-road-land-solutions：「已經供公眾通行的道路，地主不能自行圍起來或改作停車場收費」", "unacquired-road-land-solutions 表格：「可以先書面要求需地機關說明使用依據，並請求協議價購或徵收；使用期間能否請求不當得利……由法院個案認定」", "unacquired-road-land-solutions 表格：「無償供公眾通行的道路土地，經查明屬實者，在使用期間內地價稅全免；要向稅捐機關申請」", "existing-road-landowner-rights：申請時「附上土地登記謄本、地籍圖與現況照片」"],
    },
    existing: {
      no: "第 3 型", name: "既成道路（公用地役關係）",
      summary: "私有土地因長年供不特定公眾通行，符合司法院釋字第 400 號解釋的 3 個要件，成立公用地役關係；土地仍登記在私人名下，但不能阻止公眾通行。",
      sell: "可以。所有權不因公眾通行而消滅，可以出售、贈與、繼承、設定抵押，但買受人或繼承人同樣不能阻止公眾通行。",
      acquire: "可以依釋字第 400 號向政府爭取徵收補償，但時程不由地主決定；土地法第 14 條也規定公共交通道路已成為私有者，得依法徵收。",
      tax: "無償供公眾通行的道路土地，經查明屬實，在使用期間內地價稅全免；屬建造房屋應保留的法定空地部分不免。通常要由所有權人向稅捐稽徵機關申請。",
      laws: ["r9"],
      docs: ["新申請的土地登記謄本與地籍圖", "都市計畫使用分區（都市土地）", "以書面向縣市政府道路主管機關詢問是否已認定為既成道路與依據", "通行年代的證據，例如舊照片、公所鋪設或養護紀錄"],
      articles: [["existing-road-definition", "既成道路是什麼？"], ["existing-road-landowner-rights", "既成道路地主權利有哪些？"]],
      src: ["existing-road-definition 一句話答案：「既成道路是指私有土地因長年供不特定公眾通行，依司法院釋字第 400 號解釋符合 3 個要件……不能阻止公眾通行。」", "existing-road-landowner-rights 一句話答案：「所有權仍屬於您，可以出售、贈與、繼承、設定抵押，也可申請免徵地價稅，並可依司法院釋字第 400 號向政府爭取徵收補償」", "existing-road-definition 常見問題：「可以出售、贈與與繼承，但買受人或繼承人同樣不能阻止公眾通行。」", "existing-road-definition：「可以主張，但時程不由地主決定」；表格：「土地法第 14 條｜公共交通道路不得為私有；已成為私有者，得依法徵收之」", "existing-road-landowner-rights：「通常要由所有權人向地方稅捐稽徵機關申請，經會勘認定後才會免徵」", "existing-road-definition 常見問題「既成道路怎麼查詢？」：先調謄本與地籍圖、確認使用分區，再以書面向道路主管機關詢問"],
    },
    nonurban: {
      no: "第 4 型", name: "非都市土地的道路（交通用地）",
      summary: "交通用地是非都市土地的一種使用地類別，供鐵路、公路、捷運系統、港埠等及其設施使用；它和都市計畫的道路用地是兩套制度，不是公共設施保留地，也不能蓋一般住宅。",
      sell: "可以自由買賣與設定抵押，買方不需要農民身分；但私有交通用地常已作道路使用，價值與用途受限，買前要查現況。移轉時是否免徵土地增值稅，要符合土地稅法第 39 條第 3 項的條件並經需用土地人證明。",
      acquire: "和其他私有土地一樣可能被徵收；已作公共交通道路使用的，土地法第 14 條規定已成為私有者「得」依法徵收，但不等於政府「必須」徵收，個案差異很大。",
      tax: "道路部分如果無償供公眾通行，可以向地方稅務局申請，經查明屬實後在使用期間內全免；空地部分照常課徵。實際稅額以稽徵機關核定為準。",
      laws: ["r9"],
      docs: ["新申請的土地登記謄本（看使用分區與使用地類別）", "地籍圖", "向公所確認道路的性質，以及是否有拓寬或徵收計畫", "向地方稅務局確認地價稅是否已申請減免"],
      articles: [["non-urban-transportation-land", "交通用地是什麼？"], ["what-is-road-land-complete", "道路用地是什麼？完整指南"]],
      src: ["non-urban-transportation-land 一句話答案：「交通用地是非都市土地 19 種使用地之一……供鐵路、公路、捷運系統、港埠……使用」「不能蓋一般住宅」", "non-urban-transportation-land：「交通用地和都市計畫的『道路用地』是兩套制度……不是公共設施保留地」", "non-urban-transportation-land：「交通用地可以自由買賣與設定抵押權，不是農業用地，買方不需要農民身分」「私有交通用地常已作道路使用，價值與用途受限，買前要查現況」", "what-is-road-land-complete：「非都市土地沒有『道路用地』編定，供公共設施使用的道路屬交通用地，要符合第39條第3項……並經需用土地人證明）才免徵」", "non-urban-transportation-land：「『得』依法徵收不等於政府『必須』徵收……個案差異很大」「可以先向公所確認道路的性質與是否有拓寬或徵收計畫」", "non-urban-transportation-land：「可以向地方稅務局申請依土地稅減免規則第9條免徵地價稅，經查明屬實後在使用期間內全免；空地部分則照常課徵」"],
    },
    private: {
      no: "第 5 型", name: "私設通路（基地內通路）",
      summary: "建築基地內從建築物出入口通到建築線的通路，是依建築執照核准圖說留設的基地一部分，不是道路，不能任意封閉或改作他用。",
      sell: "土地可以移轉，但若屬法定空地，非依規定不得分割、移轉，實務上常要隨建築物一併處理；共有的私設通路，處分還要符合土地法第 34 條之 1。",
      acquire: "專文沒有寫到政府徵收或取得私設通路的規定，" + AUTH,
      tax: "原則上要繳。無償供公眾通行的道路土地雖可全免，但屬建造房屋應保留之法定空地部分不予免徵；私設通路是否在法定空地範圍內，以建照圖說與稅捐機關查明為準。",
      laws: ["r9"],
      docs: ["建築執照核准圖說（看通路位置、寬度、是否計入法定空地）", "新申請的土地登記謄本（看所有權人與共有持分）", "地籍圖"],
      articles: [["private-access-road", "私設通路是什麼？"]],
      src: ["private-access-road 一句話答案：「私設通路是……『基地內建築物之主要出入口或共同出入口至建築線間之通路』，是建築基地的一部分、不是道路……不能任意封閉或改作他用」", "private-access-road 常見問題「私設通路可以單獨賣掉嗎？」：「可以移轉，但若屬法定空地……實務上常要隨建築物一併處理。共有的私設通路，處分還要符合土地法第34條之1。」", "private-access-road 常見問題「私設通路要繳地價稅嗎？」：「原則上要……以建照圖說與稅捐機關查明為準。」", "徵收：專文未寫，依規則寫「以主管機關認定為準」"],
    },
    setback: {
      no: "第 6 型", name: "退縮地（含依建築線退讓的土地）",
      summary: "建築基地依法令或都市計畫要求，從建築線往內退後、不得建築的那一條土地。依都市細部計畫或建築技術規則退縮的，多半仍在基地裡；依建築法第 49 條照計畫道路退讓的，是將來要開闢或拓寬的道路範圍。",
      sell: "依建築法第 49 條退讓、位在計畫道路範圍內的道路用地，政府取得前仍屬地主，可以單獨出售；基地內屬法定空地的退縮地，非依規定不得分割、移轉，原則上隨建物基地一起處理。",
      acquire: "依建築法第 49 條、第 50 條退讓的土地，依第 52 條由政府依法徵收，地價補償依都市計畫法規定辦理；基地內單純的退縮空地，建築法沒有徵收規定。",
      tax: "要分情形：基地內屬法定空地的退縮地，不因供公眾通行而免徵；不屬法定空地且無償供公眾通行的，經查明屬實者在使用期間內全免；依第 49 條退讓、劃為公共設施保留地且未作任何使用並與使用中之土地隔離的，保留期間全免；其餘依一般地價稅規定課徵。",
      laws: ["r9", "r11"],
      docs: ["土地使用分區證明與都市計畫書圖（看退縮規定）", "原建照圖說（當年退多少、有沒有計入法定空地）", "建築線指示圖（建築線位置）", "地籍圖與新申請的土地登記謄本"],
      articles: [["road-setback-land", "道路退縮地是什麼？"]],
      src: ["road-setback-land 一句話答案：「泛指建築基地依法令或都市計畫要求，從建築線往內退後、不得建築的那一條土地……依建築法第49條照計畫道路退讓的，是將來要開闢或拓寬的道路範圍」", "road-setback-land「退縮地可以買賣嗎？」：「依建築法第49條退讓、位在計畫道路範圍內的道路用地，政府取得前仍屬地主，可以單獨出售……原則上隨建物基地一起處理。」", "road-setback-land 重點摘要：「依建築法第52條，依第49條、第50條退讓之土地由政府依法徵收；基地內單純的退縮空地，沒有這條規定。」", "road-setback-land 地價稅表格四列", "road-setback-land「怎麼查自己的土地有沒有退縮地？」：四份資料"],
    },
    lane: {
      no: "第 7 型", name: "現有巷道",
      summary: "不是都市計畫道路，但經主管機關認定可以指定建築線的巷道；這是建築管理上的名詞，全國沒有統一定義，由各縣市的建築管理自治條例規定。",
      sell: "認定為現有巷道本身不會移轉所有權（已捐地移轉登記的除外），仍可出售、繼承；但不能占用或妨礙公眾通行。",
      acquire: "現有巷道是能不能指定建築線的建管概念。若巷道同時成立既成道路，釋字第 400 號指出國家應依法律規定辦理徵收給予補償；其餘" + AUTH,
      tax: "可以向稅捐稽徵機關申請：無償供公眾通行的道路土地全免地價稅，但屬建造房屋應保留之法定空地部分不予免徵。",
      laws: ["r9"],
      docs: ["向縣市建管或都發單位查詢這條巷道是依哪一款認定、有沒有既成道路的認定", "建築線指示資料", "新申請的土地登記謄本與地籍圖"],
      articles: [["existing-lane-guide", "現有巷道是什麼？"], ["existing-road-definition", "既成道路是什麼？"]],
      src: ["existing-lane-guide 一句話答案：「現有巷道是『不是都市計畫道路，但經主管機關認定可以指定建築線』的巷道，是建築管理上的名詞；全國沒有統一定義，由各縣市的建築管理自治條例規定」", "existing-lane-guide 常見問題：「認定為現有巷道本身不會移轉所有權（已捐地移轉登記的除外），仍可出售、繼承；但不能占用或妨礙公眾通行，可以向稅捐稽徵機關申請免徵地價稅（法定空地部分除外）。」", "existing-lane-guide：「若巷道同時成立既成道路……釋字第400號也指出，國家應依法律規定辦理徵收給予補償」", "existing-lane-guide：「先查認定的依據：向縣市建管或都發單位查詢這條巷道是依哪一款認定、有沒有既成道路的認定」「要向建管單位查詢認定與建築線指示資料」"],
    },
    unknown: {
      no: "第 8 型", name: "目前判斷不出來",
      summary: "依目前的答案，還不能確定是哪一種道路，或這筆地可能不屬於道路類型。先把土地使用分區證明與地籍圖調出來，再回來作答一次。",
      sell: "要先確認是哪一種土地，能不能買賣、有什麼限制才說得準；" + AUTH,
      acquire: "要先確認是哪一種土地；" + AUTH,
      tax: "要先確認是哪一種土地與實際使用情形；" + AUTH,
      laws: [],
      docs: ["土地使用分區證明：都市土地的謄本不會寫使用分區，要用地號向直轄市或縣（市）政府申請，或先用地方政府的都市計畫線上查詢系統輸入地號查看", "地籍圖：可免費用內政部地政司「地籍圖資網路便民服務系統」輸入地號查看位置與界線；需要有證明力的圖面，到地政事務所申請地籍圖謄本", "新申請的土地登記謄本：看所有權人是私人還是政府；非都市土地的謄本會記載使用分區與使用地類別"],
      articles: [["urban-land-use-zoning", "都市計畫使用分區有哪些？"], ["cadastral-map-lookup", "地籍圖查詢怎麼做？"], ["public-reserved-land-by-city", "公設保留地查詢怎麼做？"]],
      src: ["urban-land-use-zoning：「查詢：用地號申請土地使用分區證明，或上各地政府都市計畫查詢系統；謄本不會寫使用分區。」", "cadastral-map-lookup 一句話答案：「可以免費使用內政部地政司『地籍圖資網路便民服務系統』……需要有證明力的圖面，再到地政事務所申請地籍圖謄本」", "public-reserved-land-by-city 表格：土地登記謄本可看「所有權人名稱……非都市土地的使用分區與使用地類別」"],
    },
    gov: {
      no: "另一種情形", name: "政府已取得的道路",
      summary: "謄本所有權部登記為國有、直轄市有或縣（市）有，表示政府已經取得，這筆地是公有土地，不是私有的公共設施保留地。",
      sell: "政府已取得的公共設施用地，私人無從買賣。",
      acquire: "謄本登記為公有，表示政府已經取得；" + AUTH,
      tax: "所有權登記為公有，" + AUTH,
      laws: [],
      docs: ["新申請的土地登記謄本（確認所有權部的登記名義與日期）"],
      articles: [["what-is-road-land-complete", "道路用地是什麼？完整指南"], ["public-reserved-land-by-city", "公設保留地查詢怎麼做？"]],
      src: ["what-is-road-land-complete：「看謄本上的所有權人……已由政府取得的道路用地才是公有土地」", "public-reserved-land-by-city 表格：「使用分區為公共設施用地，所有權人為國、縣市或鄉鎮公所｜政府已取得的公共設施用地，不是保留地｜私人無從買賣」"],
    },
  };

  /* 題目：k 是表單欄位名；選項值固定，測試用同一組。 */
  var QUESTIONS = [
    { k: "zone", opts: ["road", "traffic", "other", "unknown"] },
    { k: "owner", opts: ["private", "gov", "unknown"] },
    { k: "site", opts: ["vacant", "public", "few", "unknown"] },
    { k: "pub400", opts: ["yes", "no", "unknown"] },
    { k: "lane", opts: ["yes", "no", "unknown"] },
    { k: "plan", opts: ["yes", "no", "unknown"] },
    { k: "setback", opts: ["back", "yield", "none", "unknown"] },
  ];

  function norm(a) {
    var o = {};
    a = a || {};
    for (var i = 0; i < QUESTIONS.length; i++) {
      var q = QUESTIONS[i], v = a[q.k];
      o[q.k] = q.opts.indexOf(v) >= 0 ? v : "unknown";
    }
    return o;
  }

  /**
   * 依答案判斷類型。回 { type, reasons[], caveats[] }。
   * 順序：所有權是政府 → 分區寫道路用地 → 謄本寫交通用地 → 建照圖說上的私設通路 → 退縮／退讓
   *      → 公眾通行且符合釋字第 400 號三要件 → 建管認定的現有巷道 → 判斷不出。
   */
  function classify(answers) {
    var a = norm(answers), reasons = [], caveats = [], type;
    if (a.owner === "gov") {
      type = "gov";
      reasons.push("謄本所有權人是政府（國有、直轄市有或縣（市）有）。");
    } else if (a.zone === "road") {
      reasons.push("土地使用分區證明寫「道路用地」，是都市計畫劃設的道路。");
      if (a.site === "public") { type = "opened"; reasons.push("現場已經鋪成道路、有公眾通行，表示已開闢。"); }
      else { type = "reserved"; reasons.push("現場還沒鋪成道路供公眾通行，表示尚未開闢。"); }
      if (a.site === "unknown") caveats.push("現場狀況還沒確認：如果其實已經鋪成道路、有公眾通行，結果會改成第 2 型。");
    } else if (a.zone === "traffic") {
      type = "nonurban";
      reasons.push("謄本的使用地類別是「交通用地」，屬於非都市土地。");
    } else if (a.plan === "yes") {
      type = "private";
      reasons.push("這條通路畫在建築執照核准圖說上，是從建築物出入口通到建築線的通路。");
    } else if (a.setback === "back" || a.setback === "yield") {
      type = "setback";
      reasons.push(a.setback === "yield" ? "建照或建築線資料寫明依建築線「退讓」，落在計畫道路範圍。" : "建照圖說或都市計畫書寫明要「退縮」建築，留在基地內。");
      if (a.setback === "yield") caveats.push("依建築線退讓、位在計畫道路範圍的部分，分區證明通常會寫道路用地；申請分區證明確認後，也可以對照第 1、2 型。");
    } else if (a.site === "public" && a.pub400 === "yes") {
      type = "existing";
      reasons.push("土地長年供不特定公眾通行，而且您確認符合釋字第 400 號的 3 個要件。");
      if (a.lane === "yes") caveats.push("建管單位也認定為現有巷道：既成道路通常是現有巷道的一種，建築線的事另看第 7 型的專文。");
    } else if (a.lane === "yes") {
      type = "lane";
      reasons.push("建管單位認定這條巷道是現有巷道，可以指定建築線。");
    } else {
      type = "unknown";
      if (a.zone === "unknown") reasons.push("還不知道土地使用分區或使用地類別。");
      if (a.zone === "other") reasons.push("分區或用地不是道路用地、交通用地，也沒有符合其他道路類型的答案，這筆地可能不屬於道路類型。");
      if (a.site === "public" && a.pub400 !== "yes") reasons.push("土地有公眾通行，但還不能確認是否符合釋字第 400 號的 3 個要件，要由道路主管機關或法院認定。");
      if (!reasons.length) reasons.push("目前的答案不足以判斷。");
    }
    if (a.zone === "unknown" && type !== "unknown" && type !== "gov") caveats.push("分區還沒確認：如果土地使用分區證明寫「道路用地」，結果會改成第 1 型或第 2 型。");
    if (a.owner === "unknown" && type !== "gov") caveats.push("所有權人還沒確認：請申請新的土地登記謄本；若登記為國有、直轄市有或縣（市）有，就是政府已取得。");
    caveats.push("這是依您的答案初步分類，不是法律認定；實際類型與權利，" + AUTH);
    return { type: type, reasons: reasons, caveats: caveats };
  }

  function result(answers) {
    var c = classify(answers), t = TYPES[c.type];
    return { type: c.type, info: t, reasons: c.reasons, caveats: c.caveats };
  }

  /* ───── 畫面（只在瀏覽器執行）───── */
  function esc(s) { return C && C.esc ? C.esc(s) : String(s); }
  function renderHTML(r) {
    var t = r.info, h = [];
    h.push('<div class="rlc-card">');
    h.push('<p class="rlc-no">判斷結果：' + esc(t.no) + "</p>");
    h.push('<h3 class="rlc-name" id="rlc-result-title">' + esc(t.name) + "</h3>");
    h.push('<p class="rlc-sum">' + esc(t.summary) + "</p>");
    h.push('<table class="bq-calc-sum"><tbody>');
    h.push("<tr><th>能不能買賣</th><td>" + esc(t.sell) + "</td></tr>");
    h.push("<tr><th>政府會不會徵收、怎麼取得</th><td>" + esc(t.acquire) + "</td></tr>");
    h.push("<tr><th>地價稅可能的處理</th><td>" + esc(t.tax) + "</td></tr>");
    h.push("</tbody></table>");
    for (var i = 0; i < t.laws.length; i++) {
      var L = LAW[t.laws[i]];
      h.push('<p class="bq-calc-note"><strong>' + esc(L.cite) + "原文：</strong>「" + esc(L.text) + "」</p>");
    }
    h.push('<p class="rlc-h">下一步要調的文件</p><ul class="rlc-list">');
    for (var d = 0; d < t.docs.length; d++) h.push("<li>" + esc(t.docs[d]) + "</li>");
    h.push("</ul>");
    h.push('<p class="rlc-h">為什麼這樣判斷</p><ul class="rlc-list">');
    for (var j = 0; j < r.reasons.length; j++) h.push("<li>" + esc(r.reasons[j]) + "</li>");
    h.push("</ul>");
    h.push('<p class="rlc-h">要留意</p><ul class="rlc-list">');
    for (var k = 0; k < r.caveats.length; k++) h.push("<li>" + esc(r.caveats[k]) + "</li>");
    h.push("</ul>");
    h.push('<p class="rlc-h">延伸閱讀</p><ul class="rlc-list">');
    for (var m = 0; m < t.articles.length; m++) h.push('<li><a href="/blog/articles/' + esc(t.articles[m][0]) + '">' + esc(t.articles[m][1]) + "</a></li>");
    h.push("</ul>");
    h.push('<p class="rlc-consult"><a href="/#bqv4-contact">把結果帶來諮詢</a><span>網頁不會自動帶入您的答案；聯絡時說明判斷出的類型即可。</span></p>');
    h.push("</div>");
    return h.join("");
  }

  function readForm(form) {
    var a = {};
    for (var i = 0; i < QUESTIONS.length; i++) {
      var k = QUESTIONS[i].k, els = form.elements[k];
      if (!els) continue;
      if (els.length === undefined) els = [els];
      for (var j = 0; j < els.length; j++) if (els[j].checked) a[k] = els[j].value;
    }
    return a;
  }

  function mount(el) {
    if (el.getAttribute("data-ready")) return;
    el.setAttribute("data-ready", "1");
    var form = el.querySelector("form"), out = el.querySelector("[data-out]");
    if (!form || !out) return;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      out.innerHTML = renderHTML(result(readForm(form)));
      out.hidden = false;
      if (out.focus) out.focus();
    });
    form.addEventListener("reset", function () {
      out.innerHTML = "";
      out.hidden = true;
    });
  }

  if (typeof document !== "undefined") {
    var run = function () {
      var els = document.querySelectorAll('[data-bq-calc="road-land-check"]');
      for (var i = 0; i < els.length; i++) mount(els[i]);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
    else run();
  }

  return { classify: classify, result: result, renderHTML: renderHTML, TYPES: TYPES, LAW: LAW, QUESTIONS: QUESTIONS };
});
