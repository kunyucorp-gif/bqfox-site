#!/usr/bin/env python3
"""文章內精簡計算機：依主題挑一種，建置時插進本文（2027-01-02）。

- 由 seo_build.py 呼叫 put_mini()；冪等：每次先拿掉舊的再插。
- 計算邏輯在 assets/calc/mini.js（測試：node scripts/test_mini_calc.mjs），這裡只放欄位與對應。
- 已經手動放完整計算機的文章（data-bq-calc）不再插。
- 新文章沿用分類預設；要換種類寫進 PICK，真的沒有合適的寫進 NONE（要附理由）。
"""
from __future__ import annotations

import re

START, END = "<!-- bq:mini start -->", "<!-- bq:mini end -->"
BLOCK = re.compile(re.escape(START) + r".*?" + re.escape(END) + r"\n?", re.S)


def strip(html: str) -> str:
    return BLOCK.sub("", html)


# ───── 欄位 ─────
def _in(name, label, hint="", money="dec", value=""):
    h = f'<p class="bq-calc-hint" id="mc-{name}-h">{hint}</p>' if hint else ""
    d = f' aria-describedby="mc-{name}-h"' if hint else ""
    return (f'<div class="bq-calc-field"><label for="mc-{name}">{label}</label><input type="text" id="mc-{name}" name="{name}" '
            f'inputmode="decimal" autocomplete="off" data-money="{money}" value="{value}"{d}>{h}</div>')


def _sel(name, label, opts, hint=""):
    o = "".join(f'<option value="{v}"{" selected" if s else ""}>{t}</option>' for v, t, s in opts)
    h = f'<p class="bq-calc-hint" id="mc-{name}-h">{hint}</p>' if hint else ""
    d = f' aria-describedby="mc-{name}-h"' if hint else ""
    return f'<div class="bq-calc-field"><label for="mc-{name}">{label}</label><select id="mc-{name}" name="{name}"{d}>{o}</select>{h}</div>'


def _frac(label="您的持分（單獨所有就留空白）"):
    return (f'<div class="bq-calc-field"><span class="bq-calc-label" id="mc-share-l">{label}</span><div class="bq-calc-share">'
            '<input type="text" name="num" inputmode="numeric" autocomplete="off" aria-label="持分分子" placeholder="分子"><span>／</span>'
            '<input type="text" name="den" inputmode="numeric" autocomplete="off" aria-label="持分分母" placeholder="分母"></div></div>')


AREA = _in("area", "土地面積（平方公尺）", "看土地登記謄本的標示部。")
PRICE = _in("price", "公告土地現值（元／平方公尺）", "謄本或地政機關網站查得到。")
YEAR = lambda w: _sel("year", w, [("116", "2027 年（民國 116 年）", 1), ("115", "2026 年（民國 115 年）", 0), ("114", "2025 年（民國 114 年）", 0)])

# 種類：(標題, 說明, 欄位, 按鈕, 依據, 相依 JS, (延伸連結, 文字), 找插入位置用的 h2 關鍵字)
KINDS = {
    "share": ("{s}面積、坪數與公告現值換算", "填面積和持分，換算成您實際擁有的面積、坪數、甲分；再填公告土地現值，可以一起算出總額。",
              [AREA, _frac(), _in("price", "公告土地現值（元／平方公尺，選填）", "謄本或地政機關網站查得到。")], "換算我的面積",
              "民法第 817 條、第 818 條（應有部分）", [], ("/tools/", "看全部的土地稅費計算機"), "價格|行情|持分|應有部分|面積|買賣|怎麼查|補償"),
    "road": ("{s}公告現值總額與捐地扣除試算", "填面積、持分與公告土地現值，算出您這一份的總額，以及捐給政府時綜合所得稅大約能列報多少。",
             [AREA, _frac(), PRICE, _sel("rate", "綜合所得稅稅率", [("5", "5%", 0), ("12", "12%", 0), ("20", "20%", 1), ("30", "30%", 0), ("40", "40%", 0)], "選您家申報時適用的最高一級。")], "計算公告現值總額",
             "所得稅法第 17 條之 4；財政部公告 114 年度比例 16%（只用在捐地的綜合所得稅列舉扣除）", ["estate-gift-tax", "land-increment-tax", "road-land-tax"],
             ("/tools/road-land-tax/", "用完整版道路用地節稅計算機，比較捐地、繼承與出售"), "稅|公告現值|價格|補償|買賣"),
    "fat": ("{s}可移入容積試算", "填送出基地面積、兩塊地的公告土地現值與接受基地容積率，算出可以移入多少容積。",
            [_in("area", "送出基地面積（平方公尺）"), _in("vSend", "送出基地公告土地現值（元／平方公尺）"), _in("vRecv", "接受基地公告土地現值（元／平方公尺）"), _in("recvFar", "接受基地容積率（%）", "看接受基地的土地使用分區證明與都市計畫書。")], "計算可移入容積",
            "都市計畫容積移轉實施辦法第 9 條第 1 項", ["floor-area-transfer"], ("/tools/floor-area-transfer/", "用完整版容積移轉計算機，連接受基地上限一起算"), "怎麼算|計算|公式|換算|價格|容積移轉"),
    "far": ("{s}可以蓋多大？建蔽率、容積率試算", "填基地面積、建蔽率與容積率，算出一層最多蓋多少、總樓地板面積與要留的空地。",
            [_in("area", "基地面積（平方公尺）"), _in("bcr", "建蔽率（%）", "{hb}", value="{b}"), _in("far", "容積率（%）", "{hf}", value="{f}")], "計算可以蓋多大",
            "建築技術規則與各地都市計畫、非都市土地使用管制規定", [], ("/blog/articles/building-coverage-floor-area-ratio", "建蔽率、容積率怎麼算，看完整說明"), "建蔽率|容積率|蓋"),
    "lit": ("{s}土地增值稅試算", "填面積、持分、現在與前次移轉的現值，試算一般用地的土地增值稅。",
            [AREA, _frac(), PRICE, _in("prev", "前次移轉現值（元／平方公尺）", "看謄本的前次移轉現值或原規定地價。"), _in("cpi", "物價指數（選填）", "不知道就留空白，以 100 計算。"), _in("years", "持有年數（選填）")], "計算土地增值稅",
            "土地稅法第 31 條至第 34 條", ["land-increment-tax"], ("/tools/land-increment-tax/", "用完整版土地增值稅計算機，加入自用住宅與可減除費用"), "增值稅|稅|費用|買賣"),
    "comp375": ("三七五租約終止補償試算", "填公告土地現值總額與土地增值稅，算出耕地變更為非耕地而終止租約時，應補償承租人多少。",
                [_in("value", "公告土地現值總額（元）", "面積 × 每平方公尺公告土地現值。", "int"), _in("tax", "土地增值稅（元）", "可先用土地增值稅計算機估算；沒有就留空白。", "int"), _in("improve", "改良土地費用（元，選填）", "", "int"), _in("crop", "未收穫農作物價額（元，選填）", "", "int")], "計算補償金額",
                "耕地三七五減租條例第 17 條第 2 項；平均地權條例第 11 條、第 77 條", [], ("/tools/land-increment-tax/", "先算土地增值稅"), "補償|終止|解約|收回"),
    "rent375": ("三七五地租上限試算", "填主要作物正產品全年收穫總量，算出一年地租最多可以收多少。",
                [_in("yield", "全年收穫總量（公斤）", "以耕地租佃委員會評定的標準為準。"), _in("rent", "租約約定的年租（公斤，選填）")], "計算地租上限",
                "耕地三七五減租條例第 2 條、第 4 條", [], ("/blog/articles/auto-20261031-03", "三七五地租怎麼算，看完整說明"), "地租|租額|375|規定"),
    "rezone": ("{s}重劃或區段徵收後可分回面積試算", "填原有面積與負擔比率（或抵價地比例），先抓一個可分回面積的概算。",
               [_in("area", "原有土地面積（平方公尺）"), _frac(), _sel("mode", "開發方式", [("rezoning", "市地重劃", "{m1}"), ("expropriation", "區段徵收", "{m2}")]), _in("pct", "負擔比率或抵價地比例（%，選填）", "看重劃計畫書或區段徵收公告；留空白時，重劃以 45%、區段徵收以 50% 計算。")], "計算可分回面積",
               "平均地權條例第 60 條；土地徵收條例第 39 條", [], ("/blog/articles/rezoning-land-price-calculation-formula", "重劃地價格怎麼算，看完整說明"), "負擔|分配|分回|抵價地|進度|多少"),
    "heir": ("應繼分試算：每位繼承人可以分到多少？", "選有沒有配偶、由哪一順序繼承、共有幾人，算出每個人的應繼分；填土地面積可以換算成坪數。",
             [_sel("spouse", "被繼承人有配偶嗎？", [("1", "有", 1), ("0", "沒有", 0)]), _sel("order", "由哪一順序繼承？", [("1", "第一順序：子女等直系血親卑親屬", 1), ("2", "第二順序：父母", 0), ("3", "第三順序：兄弟姊妹", 0), ("4", "第四順序：祖父母", 0), ("0", "四個順序都沒有人", 0)]), _in("count", "這一順序有幾人？", "已過世而由晚輩代位的，仍算一人。", "int"), _in("area", "土地面積（平方公尺，選填）")], "計算應繼分",
             "民法第 1138 條、第 1141 條、第 1144 條", [], ("/tools/estate-tax/", "用遺產稅計算機，接著算要繳多少稅"), "應繼分|順位|分配|繼承人|怎麼分"),
    "vote": ("同意門檻試算：多少共有人同意才能處理？", "填共有人人數、同意人數與同意者的持分合計，看有沒有達到法定門檻。",
             [_in("total", "共有人總人數", "", "int"), _in("agree", "同意的人數", "", "int"), _frac("同意者的持分合計")], "看有沒有達到門檻",
             "土地法第 34 條之 1；民法第 820 條", [], ("/blog/articles/fenbie-co-ownership-sale-solutions", "土地法第 34 條之 1 怎麼用，看完整說明"), "同意|門檻|多數決|34條|出租|出售"),
    "use": ("土地被占用，可以請求多少？不當得利試算", "填占用面積、申報地價、年息與年數，試算相當於租金的不當得利。",
            [_in("area", "被占用的面積（平方公尺）"), _in("price", "申報地價（元／平方公尺）", "不是公告土地現值，看謄本的申報地價。"), _in("rate", "年息（%）", "城市地方基地租金上限是 10%，實際由法院決定。"), _in("years", "被占用幾年？"), _frac()], "計算可請求金額",
            "土地法第 97 條、第 105 條；民法第 126 條、第 179 條", [], ("/blog/articles/demolish-return-land", "拆屋還地怎麼請求，看完整說明"), "不當得利|租金|占用|求償|賠償"),
    "farm": ("耕地可以分割嗎？0.25 公頃試算", "填耕地面積與要分成幾份，看每份有沒有達到 0.25 公頃，並換算成分與公頃。",
             [_in("area", "耕地面積（平方公尺）", "看土地登記謄本的標示部。"), _in("people", "要分成幾份？", "", "int")], "看能不能分割",
             "農業發展條例第 16 條", [], ("/blog/articles/farmhouse-build-conditions", "農地蓋農舍的條件，看完整說明"), "分割|面積|公頃|買賣|農舍"),
    "estate": ("遺產稅快速試算", "填遺產總額、有沒有配偶與子女人數，先看大約要不要繳遺產稅。",
               [YEAR("過世年度"), _in("gross", "遺產總額（元）", "土地以公告土地現值、房屋以評定標準價格計算。", "int"), _sel("spouse", "有配偶嗎？", [("1", "有", 1), ("0", "沒有", 0)]), _in("kids", "子女人數", "", "int")], "計算遺產稅",
               "遺產及贈與稅法第 13 條、第 17 條、第 18 條", ["estate-gift-tax"], ("/tools/estate-tax/", "用完整版遺產稅計算機，逐項填扣除額"), "遺產稅|稅|扣除"),
    "gift": ("土地贈與稅快速試算", "填面積、持分與公告土地現值，算出贈與金額與贈與稅。",
             [YEAR("贈與年度"), AREA, _frac("這次贈與的持分（全部贈與就留空白）"), PRICE], "計算贈與稅",
             "遺產及贈與稅法第 10 條、第 19 條、第 22 條", ["estate-gift-tax"], ("/tools/gift-tax/", "用完整版贈與稅計算機，加入其他贈與"), "贈與稅|稅"),
    "lvt": ("這筆土地一年地價稅多少？", "填面積、持分、公告地價與累進起點地價，試算一般用地的地價稅。",
            [AREA, _frac(), _in("price", "公告地價（元／平方公尺）", "不是公告土地現值，兩個數字不同。"), _in("start", "累進起點地價（元）", "每個縣市不同，看地價稅單或向地方稅務局查。", "int")], "計算地價稅",
            "土地稅法第 16 條", ["land-value-tax"], ("/tools/land-value-tax/", "用完整版地價稅計算機，加入自用住宅與公設保留地"), "地價稅|稅率|累進"),
    "tender": ("臺北市公保地標購金額試算（115 年度百分比）", "選用地種類，填面積、持分、公告土地現值與持有年數，算出依 115 年度須知可以投標的金額。",
               [_sel("land", "投標的土地", [("road", "道路、人行步道用地（單筆，乙案）", 1), ("whole", "道路用地（完整路段，甲案）", 0), ("park", "公園、綠地、廣場、兒童遊樂場用地", 0), ("water", "堤防、抽水站、排水溝等用地", 0)]),
                AREA, _frac(), PRICE, _in("years", "持有年數", "看謄本的原因發生日期；繼承可合併長輩的年數。甲案可留空白。")], "計算標購金額",
               "115 年度臺北市政府以容積代金基金採購私有公共設施保留地投標須知", [], ("/blog/articles/taipei-road-land", "臺北市道路用地怎麼查、還有哪些選擇"), "價格"),
}

# ───── 對應 ─────
CAT = {"cat-road-land": "road", "cat-public-reserved": "road", "cat-land-use": "share", "cat-co-ownership": "share",
       "cat-rezoning-land": "rezone", "cat-ancestral-land": "vote", "cat-tenancy-375": "comp375", "cat-inheritance": "heir",
       "cat-joint-ownership": "heir", "cat-floor-area-ratio": "fat", "cat-tax-planning": "lit", "cat-land-rights": "share", "cat-land-trade": "lit"}


def _m(kind, slugs):
    return {s: kind for s in slugs.split()}


PICK = {
    **_m("use", "private-land-parking-dispute public-reserved-land-occupied partial-land-occupied-lawsuit-sop "
                "auto-20260926-04 auto-20261101-04 encroaching-building demolish-return-land private-land-fencing"),
    **_m("vote", "fenbie-co-ownership-sale-solutions co-rental-fenbie co-ownership-buy-sell-guide partition-agreement-guide "
                 "joint-ownership-single-owner-sale joint-ownership-contact-lost-solutions auto-20260506-05 auto-20261216-05 partial-land-hard-to-sell-solutions"),
    **_m("farm", "agricultural-pasture-land special-agricultural-zone general-agricultural-zone slope-land-conservation-zone farmhouse-build-conditions "
                 "partial-farm-land-sale-guide farm-land-annex-release-guide farm-land-house-transfer-guide anyone-can-buy-farm-land"),
    **_m("share", "land-ownership-waiver shrine-association-land-trading farm-land-illegal-use co-owned-land-tax-strategies auto-20260521-00 arcade-land-guide road-setback-land fire-lane-guide private-access-road landlocked-land-passage-right auto-20260801-00 auto-20260626-00 auto-20261016-00 "
                  "cadastral-cleanup-auction-guide land-owner-lookup-guide unregistered-building which-land-for-bnb auto-20261026-02 land-superficies-transfer "
                  "375-tenancy-six-cities-market-2026 ancestral-six-cities-market-2026 joint-ownership-six-cities-market-2026 auto-20261111-06 "
                  "actual-price-registration-land land-lease-contract land-trading-court-auction state-land-auction land-tax-six-cities-comparison announced-land-value-2027 land-seizure-fraud-prevention"),
    **_m("far", "co-ownership-building-house statutory-open-space designated-building-line build-near-unopened-planned-road class-a-building-land class-b-building-land class-c-building-land class-d-building-land "
                "special-purpose-business-land non-urban-transportation-land recreation-land kiln-industry-land funeral-facility-land park-land plaza-land children-playground-land parking-lot-land "
                "civil-airport-land port-land school-land social-education-facility-land social-welfare-facility-land sports-field-land market-land medical-facility-land water-sewer-facility-land "
                "postal-land telecom-land substation-land urban-land-use-zoning commercial-zone residential-zone odd-lot-land protection-zone scenic-zone special-use-zone "
                "building-coverage-floor-area-ratio non-urban-land-use-types-guide urban-public-facility-land-types dangerous-old-building-rebuild joint-construction-split urban-renewal-landowner "
                "government-facility-land-guide non-urban-land-use-change"),
    **_m("fat", "public-reserved-land-floor-area-transfer"),
    **_m("tender", "taipei-reserved-land-tender"),
    **_m("lit", "partial-land-tax-complete-calculation agricultural-land-tax-exemption auto-20261121-00 ancestral-tax-complete-guide "
                "375-land-buyer-seller-guide repurchase-tax-refund-complete land-value-increment-tax-exemption road-land-complete-sale-guide"),
    **_m("gift", "co-ownership-gift-guide gift-farm-land-to-children auto-20260921-03"),
    **_m("estate", "inheritance-tax-savings-strategies inherit-farm-land-estate-tax-exemption auto-20261116-07 inheritance-spouse-rights-residual-property"),
    **_m("lvt", "auto-20260721-05 land-value-tax-increase land-trust"),
    **_m("heir", "co-ownership-inheritance "),
    **_m("rent375", "375-rent-reduction-easy-guide 375-tenant-rights-complete-guide is-375-rent-reduction-abolished auto-20261031-03 375-constitutional-interpretation auto-20260601-03"),
}
# 沒有合適的試算，硬放對讀者沒有用
NONE = {
    "seal-certificate-land-transfer": "文件與期限說明",
    "national-spatial-plan-zones": "新制強度仍是草案",
    "floated-land-restoration": "日治時期繼承不適用現行應繼分",
    "public-land-release": "放領地價以縣市政府通知為準",
    "prescriptive-superficies": "時效與登記要件", "statutory-superficies": "成立要件，地租由法院定", "superficies-housing": "契約審閱",
    "japanese-era-inheritance": "依當時習慣，不適用現行應繼分", "ancestral-land-complete-manual": "制度總覽", "public-reserved-land-statistics": "全台統計",
    "marine-area-land": "海域範圍，不是一般私有地",
    "ancestral-public-member-rights": "派下員資格認定", "ancestral-legal-entity-registration": "法人登記文件", "ancestral-manager-elections": "管理人選任",
    "ancestral-dispute-lawsuit-cases": "派下權訴訟", "ancestral-dissolution-distribution": "解散程序", "ancestral-land-shrine-guide": "制度比較",
    "auto-20260511-06": "申報文件", "auto-20260726-06": "證明申請", "auto-20260831-06": "系統表製作",
    "375-inheritance-dispute-solutions": "承租權繼承資格", "auto-20260516-07": "大陸房產，不適用臺灣民法應繼分", "auto-20260731-07": "文書驗證",
    "mortgage-cancellation": "塗銷文件", "advance-notice-registration": "登記效力", "state-land-lease": "國有地租金另有標準", "house-owner-lookup": "查詢方法",
    "land-loan": "不寫貸款成數與利率", "land-category-dimu": "名詞說明", "partial-land-scam-7-patterns-alert": "防詐", "road-land-sale-fraud-risks": "防詐",
}
# 個別文章要多提醒的一句（接在說明後面）
EXTRA = {
    "ancestral-land-sale-process-2026": "已登記為祭祀公業法人，或規約另有約定時，門檻不同，請看本文說明。",
    "co-ownership-building-house": "這裡只算整塊土地的量體；在共有土地上蓋房子，還要先取得本文說明的同意。",
}
SUBJECT = {"existing-road-definition": "既成道路", "existing-road-landowner-rights": "既成道路", "existing-road-sale-price-guide": "既成道路", "existing-lane-guide": "現有巷道",
           "planned-road-guide": "計畫道路用地", "unacquired-road-land-solutions": "計畫道路用地", "non-urban-land-use-types-guide": "非都市土地",
           "public-reserved-land-price-market": "公共設施保留地"}
CITY = {"taipei": "臺北市", "new-taipei": "新北市", "taoyuan": "桃園市", "taichung": "臺中市", "tainan": "臺南市", "kaohsiung": "高雄市", "keelung": "基隆市",
        "hsinchu-city": "新竹市", "hsinchu-county": "新竹縣", "miaoli": "苗栗縣", "changhua": "彰化縣", "nantou": "南投縣", "yunlin": "雲林縣", "chiayi-city": "嘉義市",
        "chiayi-county": "嘉義縣", "pingtung": "屏東縣", "yilan": "宜蘭縣", "hualien": "花蓮縣", "taitung": "臺東縣", "penghu": "澎湖縣", "kinmen": "金門縣", "lienchiang": "連江縣"}
# 非都市土地使用管制規則第 9 條第 1 項的上限（當地可能調降）
CAPS = {"class-a-building-land": (60, 240), "class-b-building-land": (60, 240), "class-c-building-land": (40, 120), "class-d-building-land": (70, 300),
        "kiln-industry-land": (60, 120), "non-urban-transportation-land": (40, 120), "recreation-land": (40, 120), "funeral-facility-land": (40, 120), "special-purpose-business-land": (60, 180)}
SKIP_H2 = re.compile("重點摘要|常見錯誤|常見問題|FAQ|結語|參考資料|延伸閱讀")


def kind_of(slug: str, cat: str | None) -> str | None:
    if slug in NONE:
        return None
    if slug in PICK:
        return PICK[slug]
    if slug.endswith("-building-coverage-far"):
        return "far"
    return CAT.get(cat or "")


def subject(slug: str, kind: str, h1: str) -> str:
    if slug in SUBJECT:
        return SUBJECT[slug]
    for suf, tail in (("-road-land", "道路用地"), ("-building-coverage-far", "土地"), ("-rezoning-zones", "")):
        if slug.endswith(suf) and slug[: -len(suf)] in CITY:
            return CITY[slug[: -len(suf)]] + tail
    if kind in ("road", "far", "share"):
        m = re.match(r"([^？，、（的是]{2,8}?(?:用地|保留地|預定地|建築用地|保護區|保育區|商業區|住宅區|風景區|專用區))(?![\w])?", h1)
        if m and "都市" not in m[1][:3]:
            return m[1]
    return {"road": "道路用地" if "道路" in h1 else "公共設施保留地", "fat": "", "far": "", "share": "土地持分", "lit": "", "rezone": ""}.get(kind, "")


def block(slug: str, kind: str, h1: str) -> str:
    title, lead, fields, btn, law, deps, (href, text), _ = KINDS[kind]
    s = subject(slug, kind, h1)
    f = "".join(fields)
    if kind == "far":
        b, c = CAPS.get(slug, ("", ""))
        hint = "已帶入非都市土地使用管制規則第 9 條的上限，當地可能調降。" if b else "看土地使用分區證明與都市計畫書。"
        law = "非都市土地使用管制規則第 9 條" if b else "各地都市計畫書與土地使用管制規定"
        f = f.replace("{hb}", hint).replace("{hf}", hint).replace("{b}", str(b)).replace("{f}", str(c))
    if kind == "rezone":  # 區段徵收主題預設選區段徵收
        exp = "section-expropriation" in slug or "counter-value" in slug or slug == "taoyuan-aerotropolis-land"
        f = f.replace(" selected", "")
        if exp:
            f = f.replace('<option value="expropriation"', '<option value="expropriation" selected')
    if href == f"/blog/articles/{slug}":
        href, text = "/tools/", "看全部的土地稅費計算機"
    js = "".join(f'<script src="/assets/calc/{x}.js" defer></script>\n' for x in ["bq-calc-core", *deps, "mini"])
    return (f'{START}\n<link rel="stylesheet" href="/assets/calc/calc.css">\n'
            f'<section class="bq-calc" data-bq-calc="mini-{kind}" aria-labelledby="mini-calc">\n'
            f'<h3 id="mini-calc">{title.replace("{s}", s)}</h3>\n<p class="bq-calc-lead">{lead}{EXTRA.get(slug, "")}計算只在您的瀏覽器裡進行，資料不會送出。</p>\n'
            f'<form novalidate>\n<div class="bq-calc-grid">{f}</div>\n<button type="submit">{btn}</button>\n</form>\n'
            f'<div class="bq-calc-out" data-out hidden tabindex="-1" aria-live="polite"></div>\n'
            f'<p class="bq-calc-law">計算依據：{law}。<a href="{href}">{text}</a>。</p>\n'
            f'<noscript><p class="bq-calc-note">這個計算機需要開啟瀏覽器的 JavaScript 才能使用。</p></noscript>\n</section>\n{js}{END}\n')


def put_mini(rel: str, html: str, cat: str | None) -> str:
    """插在最相關那一節的後面（下一個 h2 之前）；找不到相關的節就放在第 2 節後面。"""
    html = strip(html)
    if not rel.startswith("blog/articles/"):
        return html
    slug = rel[len("blog/articles/"):-len(".html")]
    a = html.find('<article class="art-body">')
    b = html.find("</article>", a)
    kind = kind_of(slug, cat)
    if a < 0 or b < 0 or not kind or "data-bq-calc=" in html[a:b]:
        return html
    hs = [(m.start(), m.end(), re.sub(r"<[^>]+>", "", m.group(1))) for m in re.finditer(r"<h2[^>]*>(.*?)</h2>", html[a:b], re.S)]
    content = [i for i, h in enumerate(hs) if not SKIP_H2.search(h[2])]
    if not content or content[-1] + 1 >= len(hs):
        return html
    pat = KINDS[kind][7].split("|")
    pick = next((i for w in pat for i in content if w in hs[i][2]), content[min(1, len(content) - 1)])
    pos = a + hs[pick + 1][0]
    fig = re.search(r"<!-- bq:fig -->(?:(?!<!-- /bq:fig -->).)*<!-- /bq:fig -->\s*$", html[a:pos], re.S)  # 圖跟著下一節，插在圖前面
    if fig:
        pos = a + fig.start()
    h1 = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S)
    return html[:pos] + block(slug, kind, re.sub(r"<[^>]+>", "", h1.group(1)).strip() if h1 else "") + html[pos:]
