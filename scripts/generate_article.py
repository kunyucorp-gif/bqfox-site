#!/usr/bin/env python3
"""
寶璣建設 自動文章生成器(v3 升級版 - 2026-04-30)
每次執行按照分類順序輪替,生成一篇新的部落格文章

v3 升級重點(相對於 v2):
  ✅ SYS_PROMPT 重寫:加入 9 大強規範(GEO、案例、FAQ、字數)
  ✅ 字數從 1200-1500 提升到 3500-4000
  ✅ max_tokens 從 2500 提升到 6000
  ✅ 必須包含實戰案例(化名)、FAQ 5 題、具體地名/數字
  ✅ 結尾金句、行家口吻、寶璣具體承諾(5 個工作天書面報價)

v2 既有功能(完全保留):
  ✅ 自動把新文章 URL 加到 sitemap.xml
  ✅ 自動把新文章連結加到 blog/index.html 對應分類
  ✅ 自動更新該分類「X 篇專業文章」計數
  ✅ CATEGORIES 每項多一個 blog_cat_id 欄位

完全沒動的:
  ❌ TITLE_POOL(480 個題目維持)
  ❌ CATEGORIES(8 大分類設定維持)
  ❌ counter 計數器邏輯
  ❌ sitemap / blog/index 更新邏輯
  ❌ wrap_article HTML 模板
  ❌ main 函式

部署注意:
  這是完整版替換檔,直接覆蓋到 repo scripts/generate_article.py 即可。
  counter.json、title_pool 等原邏輯完全不變,向下相容。
"""

import os
import json
import html
import re
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import article_layout  # 統一文章版型

# ── 設定 ──────────────────────────────────────────────
BASE_DIR = Path(__file__).parent.parent
COUNTER_FILE = Path(__file__).parent / "counter.json"
ARTICLES_DIR = BASE_DIR / "blog" / "articles"
SITEMAP_FILE = BASE_DIR / "sitemap.xml"              # 🆕 v2
BLOG_INDEX_FILE = BASE_DIR / "blog" / "index.html"   # 🆕 v2

# 八大服務分類(按順序輪替)
# 🆕 v2:每項新增 blog_cat_id,對應 blog/index.html 中的 <section id="cat-xxx">
CATEGORIES = [
    {
        "name": "道路用地買賣",
        "page": "../../pages/road-land.html",
        "icon": "🛣️",
        "keywords": "道路用地買賣,既成道路,計畫道路,公設保留地,道路用地收購",
        "blog_cat_id": "cat-road-land",
    },
    {
        "name": "容積移轉代辦",
        "page": "../../pages/floor-area-ratio.html",
        "icon": "📐",
        "keywords": "容積移轉,送出基地,接受基地,容積代辦,容積移轉費用",
        "blog_cat_id": "cat-floor-area-ratio",
    },
    {
        "name": "重劃地買賣",
        "page": "../../pages/rezoning-land.html",
        "icon": "🗺️",
        "keywords": "市地重劃,重劃地買賣,區段徵收,抵費地,重劃前後",
        "blog_cat_id": "cat-rezoning-land",
    },
    {
        "name": "三七五租約解約",
        "page": "../../pages/tenancy-375.html",
        "icon": "🌾",
        "keywords": "三七五租約,耕地租約,三七五解約,佃農補償,租約解除",
        "blog_cat_id": "cat-tenancy-375",
    },
    {
        "name": "持份土地買賣",
        "page": "../../pages/co-ownership.html",
        "icon": "🤝",
        "keywords": "持分土地,分別共有,持分買賣,土地持分,共有土地",
        "blog_cat_id": "cat-co-ownership",
    },
    {
        "name": "公同共有處理",
        "page": "../../pages/joint-ownership.html",
        "icon": "⚖️",
        "keywords": "公同共有,繼承土地,公同共有處理,土地整合,共有人同意",
        "blog_cat_id": "cat-joint-ownership",
    },
    {
        "name": "祭祀公業土地",
        "page": "../../pages/ancestral-land.html",
        "icon": "🏮",
        "keywords": "祭祀公業,派下員,祭祀公業土地,神明會,祭祀公業法人",
        "blog_cat_id": "cat-ancestral-land",
    },
    {
        "name": "兩岸三地繼承",
        "page": "../../pages/cross-strait-inheritance.html",
        "icon": "🌏",
        "keywords": "兩岸繼承,大陸繼承,台灣繼承,跨境遺產,兩岸條例",
        "blog_cat_id": "cat-inheritance",
    },
]

# 每個分類的文章題目池(各60題,共480篇,以三年期輪替)
TITLE_POOL = {
    "道路用地買賣": [
        "道路用地被政府徵收時,地主有哪些權益可以主張?",
        "道路用地能申請農地農用嗎?使用現況調查說明",
        "私設道路與公設道路的法律差異:地主必知的認定標準",
        "道路用地共有人一人反對出售怎麼辦?解套策略完整說明",
        "道路用地地上物補償怎麼算?拆遷補償實務說明",
        "道路用地出售後要繳多少稅?土地增值稅完整試算",
        "多筆道路用地整合出售:提高成交單價的談判技巧",
        "道路用地持有多年無收益,可以申請地價稅特別優惠嗎?",
        "計畫道路何時會被徵收?地主等待期間的最佳策略",
        "道路用地被佔用怎麼辦?地主主張權益的法律途徑",
        "道路用地買賣常見詐騙手法與防範指南",
        "道路用地容積移轉申請遭退件怎麼辦?重新申請要點",
        "道路用地面積如何正確計算?地籍謄本判讀說明",
        "台北市與新北市道路用地政策差異比較",
        "道路用地繼承後如何分配?繼承人意見不一的解決方式",
        "道路用地地主最常問的10個問題完整解答",
        "道路用地長期無法使用,可以向政府申請補償嗎?",
        "道路用地轉讓給子女省稅策略:贈與vs繼承比較",
        "道路用地買方評估要點:投資道路用地前必做的7件事",
        "既成巷道認定爭議:如何判斷自家土地是否構成道路用地",
        "道路用地解除編定可能嗎?都市計畫變更的條件與案例",
        "道路用地遭違法使用怎麼舉發?地主的法律救濟管道",
        "道路用地的公告現值與市場價差異:正確評估資產的方法",
        "道路用地買賣簽約前必做的7項盡職調查",
        "道路用地找不到買家怎麼辦?提升成交率的5種方法",
        "公設保留地與道路用地的區別:法規與補償比較",
        "道路用地捐贈給政府可以抵稅嗎?捐地節稅完整說明",
        "道路用地過戶程序:從簽約到完成登記的每一個步驟",
        "道路用地設定地上權出租的可行性與限制說明",
        "道路用地發現地下埋設管線,地主有哪些權利?",
        "道路用地相鄰土地開發時,地主應主張哪些利益?",
        "道路用地劃設後多年政府未徵收,可以申請解編嗎?",
        "道路用地繼承人在海外如何辦理繼承與後續處分?",
        "道路用地買賣不動產說明書應揭露哪些事項?",
        "道路用地遭強制執行拍賣:出價策略與注意事項",
        "建商購入道路用地後的容積移轉操作流程說明",
        "道路用地鄰近重劃區,價值評估有何不同?",
        "道路用地出租鄰近攤販或臨時停車場的法律風險",
        "道路用地持有稅負分析:每年實際支出的計算方式",
        "道路用地售後如何規劃資金?地主常見的投資建議",
        "既成道路補償訴訟實務:釋字第400號的適用範圍",
        "道路用地分割出售的可行性與地政申辦程序",
        "道路用地買賣履約保證怎麼選?價金信託vs地政士保管",
        "道路用地遭地方政府違法占用,如何提出損害賠償?",
        "道路用地與相鄰建地合併開發的合作模式說明",
        "道路用地出售所得如何申報綜合所得稅?",
        "道路用地買賣仲介費用行情:委託前必知的費用結構",
        "道路用地持分出售後,其他共有人的優先購買如何行使?",
        "新北市道路用地收購行情分析:最新實務資料",
        "台中市道路用地收購行情分析:各區段比較說明",
        "道路用地與容積移轉搭配規劃:哪種組合利益最大?",
        "道路用地買賣稅費試算工具說明:各項費用完整列表",
        "道路用地遭逢天災損毀,保險與賠償申請管道說明",
        "道路用地買賣委任書格式與撤銷委任的注意事項",
        "道路用地標的查詢方法:地籍圖資、都計圖查詢步驟",
        "道路用地出售後是否需要辦理土地移轉現值申報?",
        "道路用地面積計算爭議:地主如何自行驗算並提出異議",
        "道路用地買賣過程中的土地增值稅自用住宅優惠適用",
        "道路用地買賣解約條款:哪些情況可以合法退出交易",
        "道路用地未來發展潛力評估:都市計畫通盤檢討說明",
    ],
    "容積移轉代辦": [
        "什麼是容積銀行?與一般容積移轉有何不同?",
        "容積移轉送出基地的5個常見不符資格原因",
        "容積移轉代辦費用怎麼算?仲介費用透明化說明",
        "容積移轉成交後多久可以收到款項?付款流程說明",
        "容積移轉申請書填寫完整說明:每個欄位意義解析",
        "都市更新與容積移轉的關係:建商最常問的問題",
        "容積移轉補償金如何申報所得稅?節稅合法方式",
        "哪些土地不能做容積移轉送出基地?排除條件說明",
        "容積移轉市場行情怎麼看?各縣市容積單價比較",
        "容積移轉完成後,土地使用還有任何限制嗎?",
        "容積移轉與土地徵收的差別:哪個對地主更有利?",
        "建商拒絕收購容積怎麼辦?提高容積吸引力的方法",
        "容積移轉代辦委託書怎麼簽?注意事項完整說明",
        "容積移轉送審期間地主需要配合哪些事項?",
        "容積移轉失敗案例分析:最常見的3種失敗原因",
        "都市計畫變更後容積移轉資格是否受影響?",
        "容積移轉一地可以分多次申請嗎?分批移轉策略",
        "容積移轉接受基地選擇標準:建商如何評估送出基地",
        "老舊公寓都更時如何運用容積移轉最大化補償",
        "容積移轉成功案例分享:從委託到入帳的完整紀錄",
        "容積移轉送出基地面積太小可以嗎?最低面積門檻說明",
        "容積移轉與容積獎勵的差異:建商開發商最常混淆的概念",
        "容積移轉後原土地可以繼續使用嗎?法律限制解析",
        "容積移轉審查流程時間表:各縣市審查速度比較",
        "容積移轉委託多家代辦同時進行可以嗎?排他條款說明",
        "容積移轉申請被駁回的申訴程序與勝訴機率分析",
        "容積移轉完成後如何辦理土地登記?地政士操作說明",
        "容積移轉的土地增值稅如何計算?送出基地的稅務處理",
        "容積移轉合約中應注意的10個地雷條款",
        "容積移轉市場供需分析:哪類土地最受建商歡迎",
        "容積移轉代辦選擇指南:如何判斷代辦公司的專業與信譽",
        "容積移轉後送出基地的後續管理與處分選項",
        "容積移轉可以用於危老重建嗎?相關規定完整說明",
        "容積移轉補償金分期支付的條件與風險管理",
        "容積移轉後地主還需要繳地價稅嗎?稅務變化說明",
        "容積移轉申請文件清單:缺少任何一份都會被退件",
        "容積移轉市場近期動態:政策調整對地主的影響",
        "容積移轉補償金行情預測:影響價格的3個關鍵因素",
        "容積移轉糾紛案例:代辦公司捲款怎麼辦?",
        "容積移轉完成後如何告知戶籍地址異動相關機關",
        "容積移轉送出基地的地上物是否需要先清除?",
        "容積移轉接受基地建商違約不付款的法律救濟",
        "容積移轉與土地使用分區變更的先後順序說明",
        "容積移轉政策沿革:從民國85年至今的重要修法",
        "容積移轉與公設保留地買賣的比較:哪個更快變現?",
        "容積移轉代辦公司如何查詢其合法登記資格?",
        "容積移轉委託書公證的必要性與辦理方式",
        "容積移轉補償金遺產稅如何計算?繼承前出售的節稅時機",
        "容積移轉後送出基地的地價稅如何重新評定?",
        "容積移轉同一基地可以移轉幾次?累積移轉上限說明",
        "容積移轉申請期間地主死亡,繼承人如何承接申請?",
        "容積移轉補償金信託履約保證的重要性與操作方式",
        "容積移轉接受基地的容積上限計算:不得超過多少?",
        "容積移轉與都市設計審議:提高通過率的準備要點",
        "容積移轉補償單價與公告土地現值的連動關係",
        "容積移轉案件委任律師的時機與費用說明",
        "容積移轉完成後的土地謄本更新:記載事項解析",
        "容積移轉的陷阱:哪些話術是代辦公司的慣用說詞",
        "容積移轉適合所有道路用地嗎?4種不適合的情況",
        "容積移轉完成後地主的資產配置建議:實務規劃說明",
    ],
    "重劃地買賣": [
        "市地重劃後土地減少是合理的嗎?抵費地規定說明",
        "重劃期間土地可以出售嗎?法律限制與注意事項",
        "重劃地買賣合約必備的5個關鍵條款",
        "如何查詢自己的土地是否在重劃範圍內?",
        "重劃後地號變更怎麼辦?土地登記更正程序說明",
        "參與重劃vs拒絕重劃:地主利弊完整分析",
        "自辦市地重劃與政府辦理重劃的差異比較",
        "重劃後土地增值稅如何計算?特別優惠規定說明",
        "重劃抵費地拍賣流程:地主如何把握優先購回權",
        "重劃期間房屋拆遷補償標準與申請程序",
        "重劃地持分問題:多人共有土地如何應對重劃",
        "重劃完成後地目變更:農地變建地的條件與程序",
        "重劃地配回土地面積如何計算?公式與實例說明",
        "重劃工程費用地主需要自負多少?費用分攤說明",
        "市地重劃公聽會地主應該主張哪些權益?",
        "重劃後第一年地價稅怎麼繳?稅務優惠說明",
        "重劃地轉讓時機:什麼時候賣最划算?",
        "重劃區農地改建住宅的完整申請流程",
        "重劃地買賣糾紛常見類型與防範方法",
        "重劃前後土地價值評估:影響漲幅的5個關鍵因素",
        "重劃地建蔽率與容積率:重劃後的開發限制說明",
        "重劃期間土地基礎設施工程進度查詢方式",
        "重劃地投資風險評估:哪些重劃案地主最容易虧損",
        "重劃地配回後若不滿意位置,可以申請調整嗎?",
        "重劃地買賣稅費全解析:買賣雙方各需負擔哪些稅",
        "重劃案開發商倒閉怎麼辦?自辦重劃的風險與保障",
        "重劃後土地可以立即申請建築執照嗎?",
        "重劃地地下水位與地質調查:建築前的必要評估",
        "重劃區商業土地與住宅土地的差異投資分析",
        "重劃地租賃期間遇到重劃,租約如何處理?",
        "重劃地買賣履約保證制度:建議選擇哪種保障方式",
        "重劃地地籍整理後的新地號查詢與確認方法",
        "重劃地農民補償金計算標準與申請流程",
        "重劃後自來水、電力申請接管的程序說明",
        "重劃地的地上物清除期限與補償申請注意事項",
        "重劃地買賣委託書簽署的注意事項與撤銷方式",
        "重劃後相鄰土地合併申請的條件與程序",
        "重劃地價格行情比較:各縣市重劃區漲幅統計",
        "重劃地共有人之一拒絕配合重劃,法律後果說明",
        "重劃地的公共設施負擔比例:地主實際保留面積計算",
        "重劃地地主申請異議的期限與程序完整說明",
        "重劃地買賣仲介委託:專任委託vs一般委託的差異",
        "重劃後地主可以要求配回原位置嗎?法律依據說明",
        "重劃地上有違建怎麼辦?違建處理與補償說明",
        "重劃地抵費地釋出後市場影響分析",
        "重劃地周邊道路寬度對土地價值的影響分析",
        "重劃後土地使用分區可以申請變更嗎?",
        "重劃地遭受淹水,地主可以向誰主張排水改善?",
        "重劃地配回坐落位置圖說判讀:地主如何確認配回地點",
        "重劃地建設公司倒閉的法律保障與權益救濟",
        "重劃地購入後多久可以轉手出售?持有期間稅務規劃",
        "重劃地評估報告閱讀說明:找專業評估師的必要性",
        "重劃地捐贈給慈善機構的節稅效果分析",
        "重劃地持有成本估算:每年應準備多少稅費支出",
        "重劃區容積獎勵申請條件:哪些開發行為可獲得獎勵",
        "重劃地鄰近學校醫院對價值的正面影響分析",
        "重劃地買賣定金約定:給付比例與沒收條件說明",
        "重劃地環境影響評估的重要性:地主的應對方式",
        "重劃地長期持有vs出售:兩種策略的利弊比較",
        "重劃地地主參與開發合建的可行性評估",
    ],
    "三七五租約解約": [
        "三七五租約地主拒絕續租的合法條件有哪些?",
        "三七五租約調解程序說明:鄉鎮調解委員會實務",
        "佃農不同意解約,地主可以聲請法院判決嗎?",
        "三七五租約土地贈與給子女,租約跟著走嗎?",
        "三七五租約地租收取方式:實物與現金的換算方式",
        "三七五租約土地被徵收時,租約如何處理?",
        "三七五租約佃農死亡後,誰可以繼承租約?",
        "三七五租約土地出售後新地主需承接租約嗎?",
        "三七五租約存在多久了?歷史背景與當前困境分析",
        "三七五租約解約後土地如何利用?稅務與建築規劃",
        "三七五租約地主自耕被否認:如何提出有效證明",
        "三七五租約長期無人耕種,地主可以收回嗎?",
        "三七五租約改租契約實務:如何合法調整租金",
        "三七五租約解約成功後的後續辦理事項清單",
        "三七五租約土地繼承人多人時如何統一處理",
        "三七五租約地主的四大收益選項比較分析",
        "三七五租約涉及公同共有土地的特殊處理方式",
        "三七五租約解約後立即可以蓋房子嗎?使用限制說明",
        "三七五租約耕地如何申請變更為一般農業區?",
        "三七五租約地主常見迷思:10個錯誤觀念全破解",
        "三七五租約土地能辦理農業貸款嗎?銀行評估說明",
        "三七五租約與農地農用認定的關係:地主須了解的規定",
        "三七五租約地主主動解約需給付佃農多少補償?",
        "三七五租約違約事由:哪些情況可以合法解除租約",
        "三七五租約糾紛訴訟費用估算:打官司前的成本評估",
        "三七五租約土地的地價稅計算:現行稅率與減免規定",
        "三七五租約土地繼承後應辦哪些登記?完整流程說明",
        "三七五租約期滿不續租的法定通知期限與格式",
        "三七五租約解約後土地出售的最佳時機分析",
        "三七五租約佃農年老無力耕作,地主可以收回嗎?",
        "三七五租約地主如何蒐集佃農棄耕的證明文件",
        "三七五租約遇到都市計畫變更,地主的應對策略",
        "三七五租約土地分割後各繼承人與佃農的法律關係",
        "三七五租約解約後的地目變更申請流程",
        "三七五租約補償金協商技巧:如何達成雙方同意的條件",
        "三七五租約土地的市場行情:帶租約土地折價多少?",
        "三七五租約佃農轉包土地的法律問題與地主的應對",
        "三七五租約解約公證程序:哪些文件需要公證",
        "三七五租約土地徵收補償分配:地主與佃農如何分",
        "三七五租約制度未來趨勢:可能的法規修正方向",
        "三七五租約土地鄰近都市計畫區,解約策略如何規劃",
        "三七五租約地主親自耕作認定標準:法院判決分析",
        "三七五租約解約和解書的格式與應注意的法律效力",
        "三七五租約土地面積爭議:地主如何確認實際耕作範圍",
        "三七五租約遭遇租金拖欠,地主可以主張哪些救濟",
        "三七五租約土地位於山坡地保育區的特殊規定",
        "三七五租約解約後農舍的歸屬:地主與佃農的產權爭議",
        "三七五租約土地購入時應進行的盡職調查項目",
        "三七五租約涉及農地重劃時的特殊處理程序",
        "三七五租約土地的農業灌溉水權問題與處理方式",
        "三七五租約解約訴訟期間土地能否出售或設定抵押",
        "三七五租約佃農申請自耕農身分認定的條件與影響",
        "三七五租約土地出售後買受人是否需繼續履行租約",
        "三七五租約地主委任律師費用行情與訴訟策略選擇",
        "三七五租約土地被劃入國家公園範圍時的處理方式",
        "三七五租約解約補償金的贈與稅問題說明",
        "三七五租約的不可抗力事由:天災人禍對租約的影響",
        "三七五租約土地如何辦理農業設施容許使用申請",
        "三七五租約地主過世,繼承人是否自動取得解約權",
        "三七五租約長達數十年的法律實務問題總整理",
    ],
}
# === 持份土地買賣 ===
TITLE_POOL["持份土地買賣"] = [
    "持分土地出售需要告知其他共有人嗎?優先購買權說明",
    "持分土地買家評估要點:哪些情況值得投資持分土地",
    "持分土地租金如何分配?共有人之間的收益分配說明",
    "持分土地被法院強制執行怎麼辦?共有人的應對策略",
    "持分土地上的建物歸誰所有?建物與土地持分的關係",
    "持分土地地上物拆除:共有人意見不一時的處理方式",
    "持分土地申請融資貸款可行嗎?銀行評估標準說明",
    "持分土地買賣價格怎麼談?影響成交價的5個因素",
    "持分土地稅務問題:持分人各自繳稅還是共同繳納",
    "持分土地可以申請農地農用嗎?農業用途的限制說明",
    "持分土地整合失敗案例:最常見的3種卡關原因",
    "持分土地轉讓流程:從議價到完成過戶的完整步驟",
    "持分土地被非法占用怎麼主張權益?法律途徑說明",
    "持分土地面積極小(如0.001坪)還有利用價值嗎?",
    "家族持分土地整合:如何說服其他繼承人同意出售",
    "持分土地共有人失聯怎麼辦?訴訟分割的前置程序",
    "持分土地增值稅怎麼算?各持分人如何分擔稅負",
    "持分土地地籍清理被列管的處理方式與期限",
    "持分土地買賣合約應注意的10個細節",
    "持分土地出售後餘款如何公平分配給所有共有人",
    "持分土地共有人提起分割訴訟的完整程序說明",
    "持分土地遇到都市更新,共有人可以主張哪些權益?",
    "持分土地繼承後未分割的稅務風險與解決方案",
    "持分土地共有人申請拍賣其他共有人持分的條件",
    "持分土地地界爭議:如何申請重新鑑界釐清範圍",
    "持分土地種植農作物的農業補助申請條件說明",
    "持分土地委託代管的合約內容與費用說明",
    "持分土地購入後如何申請成為農業使用?",
    "持分土地建物申報使用執照的複雜性說明",
    "持分土地遭到偷賣,受害共有人如何追回損失?",
    "持分土地協議分割的公證與地政登記注意事項",
    "持分土地共有人私設圍牆的法律問題與拆除程序",
    "持分土地繼承後改為個人名義的程序與費用",
    "持分土地設定地役權的法律效力與地主影響",
    "持分土地投資的報酬率分析:實際案例說明",
    "持分土地買賣的代書費用行情與服務內容說明",
    "持分土地共有人破產時的優先購買與保全程序",
    "持分土地地目為農地,出售給非農民的法律限制",
    "持分土地分管協議的法律效力與實務操作",
    "持分土地共有人出國長住,如何辦理相關法律事項",
    "持分土地整合後開發合建的利潤分配模式說明",
    "持分土地鑑價報告閱讀說明:如何看懂評估結果",
    "持分土地共有人擅自出租怎麼辦?法律規定與救濟",
    "持分土地地上有廢棄物,清除費用應由誰承擔",
    "持分土地購入的盡職調查清單:12個必查項目",
    "持分土地共有人申請建照被拒的常見原因與解決方式",
    "持分土地遭水利地重疊的問題處理說明",
    "持分土地買賣的不動產說明書應揭露哪些事項",
    "持分土地出租的租約格式與法律要件",
    "持分土地強制分割判決後的執行程序說明",
    "持分土地繼承稅務規劃:生前規劃vs繼承的比較",
    "持分土地地上建物老舊危及安全,拆除程序說明",
    "持分土地捐贈給政府申請所得稅扣除的操作方式",
    "持分土地買賣過戶期間的風險管理建議",
    "持分土地仲介委託合約的審閱要點",
    "持分土地遇到土地徵收的程序與補償計算",
    "持分土地申請容積移轉的資格與可行性評估",
    "持分土地稅務優化策略:持有期間的合法節稅方法",
    "持分土地整合議價技巧:成功案例分析與學習要點",
    "持分土地買賣歷史沿革:從日治時代共有制度說起",
]

# === 公同共有處理 ===
TITLE_POOL["公同共有處理"] = [
    "公同共有土地被其中一人擅自出售,其他人怎麼辦?",
    "公同共有轉為分別共有的實務流程與所需文件",
    "公同共有土地繳稅問題:誰是納稅義務人?",
    "公同共有土地上的建物拆除需要全體同意嗎?",
    "公同共有遺產未分割,土地可以設定抵押嗎?",
    "公同共有人死亡後如何辦理繼承?二次繼承說明",
    "公同共有土地出租合法嗎?需要幾人同意?",
    "公同共有土地遭法院拍賣的處理與優先購回說明",
    "公同共有整合的最快方式:實務上最有效的3種途徑",
    "公同共有土地地籍謄本如何判讀?各欄位說明",
    "公同共有人下落不明怎麼辦?公示催告程序說明",
    "公同共有土地保存行為:哪些事不需要全體同意",
    "公同共有土地糾紛調解:調解委員會的實務作用與限制",
    "公同共有土地如何申辦建築執照?需要哪些文件",
    "公同共有轉讓給第三方的條件與實務障礙分析",
    "公同共有土地繼承放棄的法律效果與注意事項",
    "公同共有土地長期閒置的稅務風險與管理建議",
    "公同共有土地分割後各人分得土地的產權確認程序",
    "公同共有土地遇到都市更新如何應對?",
    "公同共有常見困境與寶璣建設的整合解決方案",
    "公同共有土地遭繼承人私自設定地上權,如何撤銷",
    "公同共有轉分別共有的稅務影響:有哪些稅要繳",
    "公同共有土地中有未成年繼承人,如何辦理處分",
    "公同共有土地的利用方式:租金收益如何合法分配",
    "公同共有土地因遺產稅未繳被限制登記,如何解除",
    "公同共有土地拍賣底價如何評估?委託鑑價的重要性",
    "公同共有土地中有繼承人不願意配合,訴訟程序說明",
    "公同共有土地繼承後如何辦理分割繼承登記",
    "公同共有土地收益是否需要申報所得稅?",
    "公同共有土地遇到地籍清理,全體繼承人應注意什麼",
    "公同共有人一人宣告破產對其他人的影響說明",
    "公同共有土地有部分被徵收時,補償金如何分配",
    "公同共有土地鄰近重大建設,價值重估與出售時機",
    "公同共有土地管理費用如何分攤?共有人爭議處理",
    "公同共有土地設定抵押後其中一人主張塗銷的可行性",
    "公同共有繼承人數眾多時的整合策略與實務做法",
    "公同共有土地部分面積遭占用,提告需要全體同意嗎",
    "公同共有土地辦理農業使用申請的條件說明",
    "公同共有土地鄰地建商要求整合,談判要點說明",
    "公同共有土地中有身障或精神疾患繼承人的處理方式",
    "公同共有土地長達30年未分割的法律後果分析",
    "公同共有土地中有繼承人移居海外的處理說明",
    "公同共有土地辦理分割的費用估算:各項費用整理",
    "公同共有轉為分別共有後是否影響貸款設定",
    "公同共有土地鑑界與地籍調查:何時需要辦理",
    "公同共有土地遇繼承人多代延伸的系譜確認程序",
    "公同共有土地拍賣程序:法院拍賣vs自行出售比較",
    "公同共有土地捐贈節稅的條件與實務操作說明",
    "公同共有土地整合委託書的格式與法律效力說明",
    "公同共有地主最常忽略的5個法律風險",
    "公同共有土地處理耗時的原因分析與加速方法",
    "公同共有土地整合後開發,利潤分配的合理方式",
    "公同共有土地稅務優化:持有與出售的節稅比較",
    "公同共有土地設定不動產役權的條件與效力",
    "公同共有土地整合成功後的後續資金規劃建議",
    "公同共有土地中有繼承人已死亡未辦繼承的處理",
    "公同共有土地的使用收益與管理費如何用法律保障",
    "公同共有土地發現地下文物如何處理?法律責任說明",
    "公同共有土地整合失敗後的替代方案分析",
    "公同共有土地實務處理Q&A:30個常見問題解答",
]

# === 祭祀公業土地 ===
TITLE_POOL["祭祀公業土地"] = [
    "祭祀公業土地遭地籍清理,派下員如何在期限內申報?",
    "祭祀公業土地的使用管理:管理人的職責與法律責任",
    "祭祀公業土地如何申請農業使用證明?",
    "祭祀公業派下員名冊爭議:如何確認及更正登記",
    "祭祀公業財產如何移轉至法人名下?登記程序說明",
    "祭祀公業土地分割給各派下員的合法程序",
    "祭祀公業土地被佔用或侵占,管理人如何主張權益",
    "祭祀公業土地長期未繳地價稅的後果與補救方式",
    "祭祀公業轉型為財團法人的條件與程序說明",
    "祭祀公業土地遇徵收,補償金如何分配給派下員",
    "祭祀公業規約制定要點:避免內部糾紛的關鍵條款",
    "祭祀公業土地贈與或捐贈的稅務處理說明",
    "神明會與祭祀公業的最新修法重點整理",
    "祭祀公業土地繼承:派下員資格如何因繼承延伸",
    "祭祀公業土地買賣後剩餘資金如何管理與運用",
    "祭祀公業未辦理法人登記的風險與補辦期限",
    "祭祀公業土地地目變更申請流程與可行性評估",
    "新舊法銜接:祭祀公業條例施行後的重要過渡規定",
    "祭祀公業土地建築申請條件:哪些情況可以蓋房子",
    "祭祀公業土地整合出售實務:從召開派下員大會到完成交割",
    "祭祀公業派下員大會決議門檻:出售土地需要幾成同意",
    "祭祀公業土地被租給外人多年,如何合法終止租約",
    "祭祀公業管理人職位爭奪:如何透過法律解決糾紛",
    "祭祀公業土地位在都市計畫範圍外的處理策略",
    "祭祀公業派下員認定的歷史資料蒐集方法",
    "祭祀公業土地設定地上權的法律效力與注意事項",
    "祭祀公業出售土地後的稅務申報:印花稅與增值稅",
    "祭祀公業土地遇都市更新整合的合法程序說明",
    "祭祀公業派下員在海外如何參與土地處分決議",
    "祭祀公業土地連同地上建物出售的估價方式",
    "祭祀公業規約中違規條款的認定與修正程序",
    "祭祀公業土地遭地下違法行為污染,如何申請補救",
    "祭祀公業與部落共有地的法律差異說明",
    "祭祀公業土地的開發可行性評估:農地轉建地條件",
    "祭祀公業土地買賣契約書審查:哪些條款最重要",
    "祭祀公業解散後的剩餘財產如何分配處理",
    "祭祀公業土地鄰地建商整合要求的談判技巧",
    "祭祀公業土地面積超大的整合挑戰與解決策略",
    "祭祀公業派下員未成年如何處理土地相關法律事項",
    "祭祀公業土地持有期間的各項稅費完整試算",
    "祭祀公業土地分割的地政辦理步驟與費用清單",
    "祭祀公業土地遭人頭持有的法律風險說明",
    "祭祀公業改制的時間壓力:逾期未辦的法律後果",
    "祭祀公業土地出售前的環境調查必要性說明",
    "祭祀公業派下員系譜整理的實務技巧與注意事項",
    "祭祀公業土地買賣的盡職調查清單與風險評估",
    "祭祀公業土地遇地籍清理代為標售的緊急應對程序",
    "祭祀公業土地投資風險:哪些類型最難整合出售",
    "祭祀公業財產清冊制作的格式與法律要件",
    "祭祀公業土地地主版問答:20個實務問題完整解析",
    "祭祀公業土地鑑價方式:如何確保合理的估價結果",
    "祭祀公業土地遇強制徵收的抗爭程序與補償爭取",
    "祭祀公業管理人濫用職權的法律責任與追訴方式",
    "祭祀公業土地合建開發的利潤分配與合約要點",
    "祭祀公業土地的信託規劃:保護共有財產的方法",
    "祭祀公業派下員人數過多的整合難題與解決思路",
    "祭祀公業土地出售後如何處理剩餘祭祀功能",
    "祭祀公業土地在法律與文化之間:如何兼顧家族感情",
    "祭祀公業土地整合成功的關鍵因素:寶璣實務總結",
    "祭祀公業土地地主最完整的法律保護指南",
]

# === 兩岸三地繼承 ===
TITLE_POOL["兩岸三地繼承"] = [
    "台灣人在大陸有不動產,如何辦理跨境繼承?",
    "大陸配偶繼承台灣遺產的權利與限制說明",
    "海峽兩岸繼承文件認證流程:公證書與驗證程序",
    "台灣被繼承人死亡後大陸繼承人的申請期限與手續",
    "繼承台灣土地的大陸繼承人如何辦理登記?",
    "兩岸繼承遺產稅如何計算?避免重複課稅的方法",
    "香港及澳門居民繼承台灣遺產的特殊規定說明",
    "兩岸繼承放棄繼承的效力:在台灣辦理的程序",
    "大陸繼承人下落不明時,台灣遺產如何處理?",
    "兩岸繼承常見困難:文件不齊全的解決方案",
    "台灣被繼承人在大陸有子女,如何確認繼承人資格",
    "兩岸三地繼承糾紛:哪個地區的法院有管轄權",
    "大陸繼承人繼承台灣土地後是否可以自由出售",
    "兩岸繼承中遺囑的效力認定:哪種遺囑在台灣有效",
    "台灣遺產分割協議書在大陸的認證與效力問題",
    "兩岸繼承律師費用說明:委任費用與注意事項",
    "台灣土地被大陸繼承人繼承後的後續管理問題",
    "海外僑民(美加歐澳)繼承台灣土地的完整程序",
    "繼承台灣土地後如何出售?非本國籍繼承人的限制",
    "兩岸三地繼承實務案例:3種常見情境的處理方式",
    "台灣人繼承大陸財產後如何申報台灣遺產稅",
    "兩岸繼承中的遺產管理人制度:何時需要申請",
    "大陸繼承人取得台灣土地後的持有稅務說明",
    "兩岸繼承文件翻譯公證的注意事項與費用",
    "台灣遺產在大陸繼承人分配不均的法律救濟",
    "兩岸繼承的法定繼承份額比較:台灣與大陸差異",
    "大陸配偶離婚後是否仍有台灣遺產繼承權",
    "兩岸繼承涉及股票與金融資產的特殊處理方式",
    "台灣不動產繼承後如何辦理地政登記更名",
    "兩岸繼承協議書的格式與效力認定說明",
    "大陸繼承人無法來台時的委任代理辦理程序",
    "兩岸繼承中的未成年子女保護:特別代理人制度",
    "台灣遺產稅申報期限與延期申請的條件說明",
    "兩岸繼承遇到土地重劃或徵收的特殊處理",
    "台灣與大陸繼承法的5大根本差異比較",
    "兩岸繼承的遺囑公證在兩岸的相互承認問題",
    "大陸繼承人繼承台灣農地的取得限制說明",
    "兩岸繼承的時效問題:繼承申請最晚期限說明",
    "台灣遺產繼承中有大陸繼承人的稅務規劃建議",
    "兩岸繼承的不動產評估:如何確保公正的遺產分配",
    "兩岸繼承中的稅務申報陷阱:哪些情況會被加徵罰款",
    "大陸繼承人在台灣設立帳戶的條件與限制說明",
    "兩岸繼承後台灣不動產出售的完整流程說明",
    "兩岸繼承案件的仲裁可行性:海峽兩岸仲裁機構說明",
    "台灣人在大陸設立公司,繼承人如何辦理股權繼承",
    "兩岸繼承中的代位繼承規定比較說明",
    "大陸繼承人繼承台灣遺產後的投資限制規定",
    "兩岸繼承遇繼承人不配合的法律強制執行方式",
    "台灣遺產中有大陸來源所得的稅務申報注意事項",
    "兩岸繼承文件真偽查驗的實務方法與機構",
    "兩岸繼承中的不動產共有問題:各繼承人的持分說明",
    "台灣不動產繼承辦理期間的保全措施建議",
    "兩岸繼承完成後如何終止遺產管理人的職責",
    "大陸繼承人繼承台灣財產後的移轉規定說明",
    "兩岸繼承案件中常見的文件偽造問題與防範",
    "台灣遺囑訂立的方式:哪種對兩岸繼承人最有保障",
    "兩岸繼承完成後的土地稅務申報第一年說明",
    "大陸繼承人取得台灣土地後能否申請融資",
    "兩岸繼承中的遺產分割時效:超過期限的法律後果",
    "兩岸三地繼承全攻略:從申報到完成登記的完整指南",
]


COIN_SVG = """<div class="nav-logo-mark" aria-hidden="true" style="width:36px;height:36px;background:none;padding:0">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 244" width="36" height="36">
        <circle cx="122" cy="122" r="122" fill="#8a6e24"/><circle cx="122" cy="122" r="118" fill="#b8923a"/>
        <circle cx="122" cy="122" r="114" fill="#c9a040"/><circle cx="122" cy="122" r="110" fill="#d4aa52"/>
        <circle cx="122" cy="122" r="104" fill="#1a1410"/>
        <rect x="96" y="86" width="52" height="82" fill="#b8923a"/>
        <rect x="104" y="74" width="36" height="14" fill="#b8923a"/>
        <rect x="112" y="62" width="20" height="14" fill="#b8923a"/>
        <polygon points="122,46 118,62 126,62" fill="#d4aa52"/>
        <circle cx="122" cy="46" r="3.5" fill="#d4aa52"/>
        <rect x="102" y="94" width="9" height="8" fill="#1a1410"/>
        <rect x="116" y="94" width="9" height="8" fill="#1a1410"/>
        <rect x="130" y="94" width="9" height="8" fill="#1a1410"/>
        <rect x="102" y="107" width="9" height="8" fill="#1a1410"/>
        <rect x="116" y="107" width="9" height="8" fill="#1a1410"/>
        <rect x="130" y="107" width="9" height="8" fill="#1a1410"/>
        <rect x="82" y="168" width="80" height="6" fill="#b8923a"/>
      </svg>
    </div>"""

LINE_SVG = """<svg viewBox="0 0 24 24" style="width:14px;height:14px;fill:#fff;display:inline-block;vertical-align:middle;margin-right:4px"><path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.627-.63h2.386c.349 0 .63.285.63.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.627-.63.349 0 .631.285.631.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.281.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314"/></svg>"""

# ════════════════════════════════════════════════════════════════════
# 🆕 v3 新版 SYS_PROMPT(2026-04-30)
# 對齊 partial-land-taipei-newtaipei-market-2026 的高品質範例
# 加入 9 大強規範:GEO、案例、FAQ、字數、結尾金句、行家口吻
# ════════════════════════════════════════════════════════════════════
SYS_PROMPT = """你是寶璣建設有限公司的土地法規與不動產實務編輯，替台灣地主寫土地知識文章。
完整規範在 docs/文章規範.md（2026-12-20 訂），以下是寫稿時一定要守的部分。

【讀者與語氣】
• 讀者是台灣的地主與家族繼承人，很多是長輩。白話、專業、穩重，用台灣用語。
• 稱呼讀者一律用「您」。全文繁體中文、全形標點，不用 emoji。
• 法條引用後立刻接一句白話說明。
• 不寫「保證」「一定」「最」「第一」「唯一」這類絕對或誇大的詞。

【第一行：搜尋摘要】
輸出的第一行固定是：<!--desc:70 到 110 字的摘要，第一句直接回答標題-->

【版面順序（缺一不可）——深度版，範本是 PassBiz 學習中心文章，規範 docs/文章規範.md 一之三】
第二行固定是：<!-- bq:depth v2 -->
1. 重點摘要：
   <div class="bq-summary"><h2>重點摘要</h2>
   <p><strong>一句話答案：</strong>直接回答標題，含主要關鍵字。</p>
   <ul><li>重點 3 到 5 點，每點一句</li></ul>
   <p class="bq-who"><strong>適合閱讀對象：</strong>誰該讀這篇。</p></div>
2. 本文 5 到 7 個 <h2>，寫成讀者會問的問句。每個 <h2> 底下第一段先用 40 到 120 字直接給答案（重述問句的關鍵字），再展開（可用 <h3>、清單、流程步驟）。
3. 至少 3 張 <table> 對照表（條件、文件、費用項目、比較），每張下一行寫：
   <p class="bq-source">資料來源：法規名稱與條號；寶璣建設整理（YYYY-MM）</p>
4. 至少 1 個法規提醒：<div class="bq-law"><h4>法規提醒：一句話結論</h4><p>法條全名、條號與白話說明</p></div>
5. 一個假設情境貫穿全文（開頭設定，後面各段沿用），用 <div class="callout"><strong>情境示意（假設）：</strong>……這是說明用的假設情境，並非真實案例。</div>，「情境示意（假設）」最多出現 2 次。
6. 內文至少 3 處連到下方「站上文章清單」裡相關的文章：<a href="/blog/articles/檔名">寫出對方主題的錨點文字</a>，只能用清單裡有的檔名。
7. <h2>常見錯誤與風險</h2>：4 到 6 點清單。
8. <h2>常見問題</h2>：5 到 8 題，每題 <h3>問題？</h3><p>40 到 80 字的答案</p>。
9. <h2>結語</h2>：2 到 3 句，最後一句帶到寶璣建設對應的服務（只能用下方允許的說法）。
10. <h2>參考資料</h2>：<ul> 列出文中引用的法規，連到全國法規資料庫：
   <li><a href="https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=代碼">土地法</a>第34條之1</li>
   不確定 pcode 時連到 https://law.moj.gov.tw/ 並寫出法規名稱。
不要自己寫目錄、免責聲明、最後更新日期、延伸閱讀、關於寶璣建設，系統會加。
標題不加年份（除非主題是逐年變動的稅額）。

【數字與出處（最重要）】
• 法條寫全名加條號（例：「土地法第34條之1第4項」「民法第819條第1項」），只寫您確定存在、內容正確的條文。
• 不確定的稅率、金額、期限、統計，不要寫數字，改寫成「依現行規定」並請讀者以主管機關公告為準。
• 不寫行情單價（例：「XX 萬／坪」「打 X 折」）、不寫成交金額、不寫「我們處理過幾件」。
• 不捏造案例、客戶、見證。要舉例時用：
  <div class="callout"><strong>情境示意（假設）：</strong>……這是說明用的假設情境，並非真實案例。</div>
  全文最多 1 個，不寫成交金額。
• 可以寫具體地名幫助讀者理解（例：新北市板橋區、台中市），但不能把地名和未經查證的價格、件數綁在一起。

【寫到寶璣建設時，只能用這些說法】
• 初次諮詢免費
• 5 個工作天內書面報價
• 律師與地政士全程陪同
• 持分土地可由寶璣建設直接收購
其他承諾（時程、成功率、價格、經驗年數）一律不寫。

【格式】
• 直接輸出 HTML 標籤（h2/h3/p/ul/ol/li/strong/table/tr/th/td/div/a），不含 html/head/body，不含 markdown（不要 ** 或 ```）。
• 本文 6000 到 8000 字。"""


def load_counter():
    """載入計數器,記錄目前輪到哪個分類、該分類用了哪些題目"""
    if COUNTER_FILE.exists():
        with open(COUNTER_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"cat_index": 0, "used_titles": {}}


def save_counter(counter):
    with open(COUNTER_FILE, "w", encoding="utf-8") as f:
        json.dump(counter, f, ensure_ascii=False, indent=2)


def get_next_title(counter, cat_name):
    """從題目池取下一個能寫的題目（2026-12-21 依 docs/文章規範.md 改）。
    - 題目會把文章帶向規範不准寫的內容（最高級、行情、成交、仲介費用…）就跳過，記在 skipped_titles
    - 跟站上現有文章標題太像（互搶同一個查詢）也跳過
    - 題目用完不再從頭重來（舊做法會重寫同題，造成重複文章）；回傳 None，這次不寫
    """
    pool = TITLE_POOL.get(cat_name, [])
    used = set(counter["used_titles"].get(cat_name, []))
    skipped = counter.setdefault("skipped_titles", {}).setdefault(cat_name, [])
    existing = existing_titles()
    for t in pool:
        if t in used or t in skipped:
            continue
        why = title_problem(t, existing)
        if why:
            skipped.append(t)
            print(f"⏭  跳過題目（{why}）：{t}")
            continue
        counter["used_titles"].setdefault(cat_name, []).append(t)
        return t.replace("持份", "持分")
    return None


BANNED_TITLE = re.compile(r"最|第一|唯一|保證|一定|行情|成交|仲介費|單價|幾折|打折|萬／坪|萬/坪|收益率|投資建議")


def existing_titles():
    out = []
    for f in ARTICLES_DIR.glob("*.html"):
        m = re.search(r"<h1[^>]*>(.*?)</h1>", f.read_text(encoding="utf-8"), re.S)
        if m:
            out.append(re.sub(r"<[^>]+>", "", m.group(1)))
    return out


def _bigrams(t):
    t = re.sub(r"[^\u4e00-\u9fff0-9]", "", t)
    return {t[i:i + 2] for i in range(len(t) - 1)}


def title_problem(title, existing):
    if BANNED_TITLE.search(title):
        return "會寫到規範不准的內容"
    b = _bigrams(title)
    for e in existing:
        eb = _bigrams(e)
        if b and len(b & eb) / len(b | eb) >= 0.5:
            return f"跟現有文章「{e[:20]}」太像"
    return None

def site_articles():
    """站上現有文章（檔名、標題），給寫稿時做內文互連"""
    out = []
    for f in sorted(ARTICLES_DIR.glob("*.html")):
        m = re.search(r"<h1[^>]*>(.*?)</h1>", f.read_text(encoding="utf-8"), re.S)
        if m:
            out.append((f, re.sub(r"<[^>]+>", "", m.group(1)).strip()))
    return out


def generate_article_body(title, cat_name):
    """用 Claude Code CLI（claude -p）＋包月訂閱權杖寫稿，不走按量付費的 API。
    寶璣 2026-12-21：bqfox 自動文章改用包月額度（同 PassBiz 11/19 的規定）。
    - 認證只用 CLAUDE_CODE_OAUTH_TOKEN（寶璣 `claude setup-token` 產生，放 GitHub Secrets）
    - 子程序環境拿掉 ANTHROPIC_API_KEY 等：CLI 看到 API 金鑰會優先用它（＝按量付費）
    - 本機試跑要明確設 BQ_CLAUDE_LOCAL_LOGIN=1 才用這台電腦 claude 自己的登入
    """
    env = {k: v for k, v in os.environ.items()
           if k not in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL")}
    if not env.get("CLAUDE_CODE_OAUTH_TOKEN", "").strip() and env.get("BQ_CLAUDE_LOCAL_LOGIN") != "1":
        raise SystemExit("沒有設定 CLAUDE_CODE_OAUTH_TOKEN（包月訂閱權杖，GitHub → Settings → Secrets → Actions）；不會改用 API 金鑰")
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f:
        f.write(SYS_PROMPT)
        sys_file = f.name
    links = "\n".join(f"/blog/articles/{f.stem}｜{t}" for f, t in site_articles())
    prompt = (f"文章標題：「{title}」\n分類：{cat_name}\n\n站上文章清單（內文互連只能用這些）：\n{links}\n\n"
              "請依規範撰寫，第一行是 <!--desc:...-->，第二行是 <!-- bq:depth v2 -->，接著直接輸出 HTML 正文標籤。")
    cmd = [os.environ.get("BQ_CLAUDE_CLI", "claude"), "-p", "--output-format", "json",
           "--model", os.environ.get("BQ_CLAUDE_MODEL", "sonnet"),
           "--no-session-persistence", "--strict-mcp-config", "--setting-sources", "",
           "--permission-mode", "dontAsk", "--system-prompt-file", sys_file, "--tools", ""]
    try:
        p = subprocess.run(cmd, input=prompt, capture_output=True, text=True, timeout=1200, env=env)
    finally:
        os.unlink(sys_file)
    try:
        res = json.loads(p.stdout)
    except Exception:
        raise SystemExit(f"Claude CLI 沒有回傳 JSON（exit {p.returncode}）：{(p.stderr or p.stdout)[:500]}")
    if res.get("is_error") or p.returncode != 0:
        raise SystemExit(f"Claude CLI 出錯：{str(res.get('result') or res.get('subtype'))[:500]}")
    u = res.get("usage") or {}
    print(f"📊 用量：輸入 {u.get('input_tokens', 0)}、輸出 {u.get('output_tokens', 0)} tokens（包月）")
    body = str(res.get("result") or "")
    body = re.sub(r"^```html?\n?", "", body.strip())
    body = re.sub(r"\n?```$", "", body).strip()
    return body

def split_desc(body):
    """模型第一行 <!--desc:...--> 取出當搜尋摘要；沒有就回 None，交給 seo_normalize 產生"""
    m = re.match(r"\s*<!--\s*desc[:：]\s*(.*?)\s*-->\s*", body, re.S)
    if not m:
        return None, body
    return m.group(1).strip(), body[m.end():]


# ═════════════════════════════════════════════════════════
# v2 既有功能:自動更新 sitemap.xml
# ═════════════════════════════════════════════════════════
def update_sitemap(article_id, date_str):
    """把新文章 URL 加到 sitemap.xml(如果尚未存在)"""
    if not SITEMAP_FILE.exists():
        print(f"⚠️  sitemap.xml 不存在,跳過 sitemap 更新")
        return False

    content = SITEMAP_FILE.read_text(encoding="utf-8")
    url = f"https://www.bqfox.com/blog/articles/{article_id}.html"

    if url in content:
        print(f"ℹ️  sitemap 已含此 URL,跳過")
        return False

    if "</urlset>" not in content:
        print("⚠️  sitemap.xml 找不到 </urlset> 標籤")
        return False

    new_entry = f"""  <url>
    <loc>{url}</loc>
    <lastmod>{date_str}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>
"""
    content = content.replace("</urlset>", new_entry + "</urlset>")
    SITEMAP_FILE.write_text(content, encoding="utf-8")
    print(f"🗺  sitemap.xml 已新增 {article_id}.html")
    return True


# ═════════════════════════════════════════════════════════
# v2 既有功能:自動更新 blog/index.html
# ═════════════════════════════════════════════════════════
def update_blog_index(cat_blog_id, article_id, title):
    """把新文章連結加到 blog/index.html 對應分類,並更新篇數"""
    if not BLOG_INDEX_FILE.exists():
        print(f"⚠️  blog/index.html 不存在,跳過 blog 首頁更新")
        return False

    content = BLOG_INDEX_FILE.read_text(encoding="utf-8")

    if article_id in content:
        print(f"ℹ️  blog/index.html 已含此文章,跳過")
        return False

    # 定位分類 section 的 <ul class="bq-cat-articles">...</ul>
    pattern = rf'(id="{re.escape(cat_blog_id)}".*?<ul class="bq-cat-articles">)(.*?)(</ul>)'
    m = re.search(pattern, content, re.DOTALL)
    if not m:
        print(f"⚠️  blog/index.html 找不到分類 {cat_blog_id} 的 ul")
        return False

    ul_head, ul_body, ul_tail = m.group(1), m.group(2), m.group(3)
    new_li = f'        <li><a href="articles/{article_id}.html">{title}</a></li>\n    '
    new_body = ul_body.rstrip() + "\n" + new_li
    content = content.replace(m.group(0), ul_head + new_body + ul_tail)

    # 更新該分類的「X 篇專業文章」計數
    count_pattern = rf'(id="{re.escape(cat_blog_id)}".*?<p class="bq-cat-count">)(\d+)( 篇專業文章</p>)'
    cm = re.search(count_pattern, content, re.DOTALL)
    if cm:
        old_count = int(cm.group(2))
        new_count = old_count + 1
        content = content.replace(
            cm.group(0),
            cm.group(1) + str(new_count) + cm.group(3),
        )
        print(f"📊 {cat_blog_id} 篇數:{old_count} → {new_count}")

    BLOG_INDEX_FILE.write_text(content, encoding="utf-8")
    print(f"📘 blog/index.html 已新增 {article_id} 到 {cat_blog_id}")
    return True


def wrap_article(cat, title, body, article_id, desc=None):
    """包裝成完整 HTML 頁面"""
    st = title.split("|")[0]
    date_str = datetime.now().strftime("%Y-%m-%d")
    return f"""<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>{title}｜寶璣建設</title>
<meta name="description" content="{html.escape(desc) if desc else st + '。由寶璣建設10年不動產實務專家撰寫,提供' + cat['name'] + '地主最實用的法律知識。'}">
<meta name="keywords" content="{cat['keywords']}">
<meta name="robots" content="index,follow">
<meta name="article:published_time" content="{date_str}">
<link rel="canonical" href="https://www.bqfox.com/blog/articles/{article_id}.html">
<meta property="og:type" content="article">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{st}">
<meta property="og:locale" content="zh_TW">
<script type="application/ld+json">{{"@context":"https://schema.org","@type":"Article","headline":{json.dumps(st)},"datePublished":"{date_str}","author":{{"@type":"Organization","name":"寶璣建設有限公司","url":"https://www.bqfox.com"}}}}</script>
<link rel="stylesheet" href="../../assets/style.css">
<style>
.art-hero{{padding-top:calc(var(--nav-h) + 4rem);padding-bottom:4rem;background:var(--ink);position:relative;overflow:hidden}}
.art-hero .wrap{{position:relative;z-index:1}}
.art-meta{{display:flex;align-items:center;gap:1rem;margin-bottom:1.5rem;flex-wrap:wrap}}
.art-cat-badge{{font-size:.68rem;letter-spacing:.14em;color:var(--gold-bright);background:rgba(184,136,44,.12);padding:.28rem .8rem}}
.art-hero h1{{font-family:'Noto Serif TC',serif;font-size:clamp(1.5rem,3.5vw,2.4rem);font-weight:700;color:rgba(250,248,243,.92);line-height:1.38;letter-spacing:.02em}}
.art-layout{{display:grid;grid-template-columns:1fr 280px;gap:3rem;max-width:1140px;margin:0 auto;padding:3rem clamp(1rem,4vw,2.5rem)}}
.art-body h2{{font-family:'Noto Serif TC',serif;font-size:1.25rem;font-weight:700;color:var(--ink);margin:2rem 0 .7rem}}
.art-body h3{{font-family:'Noto Serif TC',serif;font-size:1.05rem;font-weight:600;color:var(--ink);margin:1.5rem 0 .5rem}}
.art-body p{{font-size:.87rem;color:var(--stone);line-height:2.1;margin-bottom:1rem}}
.art-body ul,.art-body ol{{padding-left:1.4rem;margin-bottom:1rem}}
.art-body li{{font-size:.87rem;color:var(--stone);line-height:2;margin-bottom:.25rem}}
.art-body strong{{color:var(--ink);font-weight:600}}
.art-body table{{border-collapse:collapse;width:100%;margin:1.5rem 0;font-size:.85rem}}
.art-body th{{background:#fdf8ee;color:var(--ink);padding:.7rem .9rem;text-align:left;border:1px solid var(--border-soft,#e2ddd8);font-weight:700}}
.art-body td{{padding:.6rem .9rem;border:1px solid var(--border-soft,#e2ddd8);color:var(--stone);line-height:1.7}}
.art-body .callout{{background:#fdf8ee;border-left:3px solid var(--gold);padding:1rem 1.2rem;margin:1.5rem 0;border-radius:0 4px 4px 0;font-size:.84rem;color:var(--stone);line-height:1.9}}
.art-body .bq-summary{{background:#fdf8ee;border:1px solid #e6d9b8;border-radius:6px;padding:1.1rem 1.3rem;margin:0 0 2rem}}
.art-body .bq-summary h2{{margin-top:0}}
.art-body .bq-source{{font-size:.76rem;color:#8a8178;margin-top:-.8rem}}
.art-cta{{background:var(--ink);border:1px solid rgba(184,136,44,.2);padding:2rem;margin-top:2.5rem;border-radius:4px}}
.art-cta h3{{font-family:'Noto Serif TC',serif;font-size:1rem;color:#f5f0e8;margin-bottom:.8rem}}
.art-cta p{{font-size:.82rem;color:#9a9088;line-height:1.9;margin-bottom:1.2rem}}
.art-cta-btns{{display:flex;gap:.8rem;flex-wrap:wrap}}
.art-cta .btn-g{{display:inline-block;padding:.7rem 1.6rem;background:linear-gradient(135deg,var(--gold-dim,#8a6520),var(--gold));color:#fff;font-size:.8rem;font-weight:700;letter-spacing:.08em;border-radius:3px;text-decoration:none}}
.art-cta .btn-o{{display:inline-block;padding:.7rem 1.4rem;border:1px solid rgba(184,136,44,.4);color:var(--gold);font-size:.8rem;letter-spacing:.08em;border-radius:3px;text-decoration:none}}
.related{{margin-top:2.5rem;padding-top:2rem;border-top:1px solid var(--border-soft,#e2ddd8)}}
.related h3{{font-family:'Noto Serif TC',serif;font-size:.95rem;font-weight:700;margin-bottom:1rem;color:var(--ink)}}
.related-grid{{display:grid;grid-template-columns:1fr 1fr;gap:1rem}}
.rel-card{{padding:1.2rem;border:1px solid var(--border-soft,#e2ddd8);border-radius:4px;background:#fff}}
.rel-cat{{font-size:.65rem;letter-spacing:.14em;color:var(--gold);margin-bottom:.4rem;display:block}}
.rel-card h4{{font-family:'Noto Serif TC',serif;font-size:.84rem;font-weight:500;color:var(--ink);line-height:1.45;margin-bottom:.5rem}}
.rel-card a{{font-size:.74rem;color:var(--gold);text-decoration:none}}
.art-sidebar{{position:sticky;top:calc(var(--nav-h,68px)+2rem)}}
.sidebar-card{{background:#f9f6f0;border:1px solid var(--border-soft,#e2ddd8);border-radius:4px;padding:1.2rem;margin-bottom:1.2rem}}
.sidebar-card h4{{font-family:'Noto Serif TC',serif;font-size:.82rem;font-weight:700;color:var(--ink);margin-bottom:.8rem;border-bottom:1px solid var(--border-soft,#e2ddd8);padding-bottom:.5rem}}
.sidebar-card ul{{list-style:none;padding:0;display:flex;flex-direction:column;gap:.3rem}}
.sidebar-card a{{font-size:.76rem;color:var(--stone,#6b6460);text-decoration:none}}
.sidebar-card a:hover{{color:var(--gold)}}
.bs-cta{{background:var(--ink);border:1px solid rgba(184,136,44,.2);border-radius:4px;padding:1.4rem;margin-bottom:1.2rem}}
.bs-cta h4{{font-family:'Noto Serif TC',serif;font-size:.88rem;color:var(--gold);margin-bottom:.6rem}}
.bs-cta p{{font-size:.76rem;color:#9a9088;line-height:1.85;margin-bottom:1rem}}
.bs-cta a{{display:block;text-align:center;padding:.65rem;background:linear-gradient(135deg,var(--gold-dim,#8a6520),var(--gold));color:#fff;font-size:.76rem;font-weight:700;letter-spacing:.08em;border-radius:3px;margin-bottom:.45rem;text-decoration:none}}
.bs-cta a.outline{{background:none;border:1px solid rgba(184,136,44,.35);color:var(--gold)}}
@media(max-width:900px){{.art-layout{{grid-template-columns:1fr}}.art-sidebar{{position:static}}.related-grid{{grid-template-columns:1fr}}}}
</style>
</head>
<body>
<nav class="nav" id="nav" role="navigation" aria-label="主要導覽">
  <a href="../../index.html" class="nav-logo" aria-label="寶璣建設有限公司 首頁">
    {COIN_SVG}
    <div class="nav-logo-text"><strong>寶璣建設有限公司</strong><small>BAU QI CONSTRUCTION CO, LTD</small></div>
  </a>
  <ul class="nav-menu" role="list">
    <li class="nav-item"><a href="../../index.html#about" class="nav-link">關於我們</a></li>
    <li class="nav-item"><a href="../../index.html#services" class="nav-link">營業項目</a></li>
    <li class="nav-item"><a href="../index.html" class="nav-link active">知識專欄</a></li>
    <li class="nav-item"><a href="../../index.html#contact" class="nav-link">聯絡我們</a></li>
  </ul>
  <div class="nav-actions">
    <a href="tel:0222746789" class="nav-tel">☎ 02-2274-6789</a>
    <a href="https://lin.ee/wedzic3" target="_blank" rel="noopener" class="nav-line-btn">{LINE_SVG} LINE</a>
  </div>
  <button class="hamburger" id="hbtn" aria-label="開啟選單"><span></span><span></span><span></span></button>
</nav>
<section class="art-hero" role="banner">
  <div class="wrap">
    <nav aria-label="麵包屑" style="font-size:.72rem;color:rgba(200,192,178,.5);margin-bottom:1.2rem">
      <a href="../../index.html" style="color:rgba(200,192,178,.5);text-decoration:none">首頁</a>
      <span style="margin:0 .5rem">›</span>
      <a href="../index.html" style="color:rgba(200,192,178,.5);text-decoration:none">知識專欄</a>
      <span style="margin:0 .5rem">›</span>
      <span>{cat['name']}</span>
    </nav>
    <div class="art-meta"><span class="art-cat-badge">{cat['icon']} {cat['name']}</span><span style="font-size:.75rem;color:rgba(200,192,178,.4)">{date_str}</span></div>
    <h1>{title}</h1>
  </div>
</section>
<div class="art-layout">
  <div>
    <article class="art-body" role="main">{body}</article>
    <div class="art-cta">
      <h3>有 {cat['name']} 相關問題?歡迎免費諮詢寶璣建設</h3>
      <p>我們提供初次諮詢完全免費服務,由專業律師及地政士為您評估個案,提供適合您情況的處理建議。</p>
      <div class="art-cta-btns">
        <a href="../../index.html#contact" class="btn-g">傳送諮詢訊息</a>
        <a href="tel:0222746789" class="btn-o">☎ 02-2274-6789</a>
      </div>
    </div>
    <div class="related">
      <h3>延伸閱讀</h3>
      <div class="related-grid">
        <div class="rel-card"><span class="rel-cat">{cat['name']}服務</span><h4>{cat['name']}專業服務說明</h4><a href="{cat['page']}">了解服務詳情 →</a></div>
        <div class="rel-card"><span class="rel-cat">免費諮詢</span><h4>您的案件需要專業協助嗎?</h4><a href="../../index.html#contact">立即預約諮詢 →</a></div>
      </div>
    </div>
  </div>
  <aside class="art-sidebar">
    <div class="bs-cta">
      <h4>免費土地諮詢</h4>
      <p>初次評估完全免費,由專業律師及地政士為您評估,歡迎洽詢。</p>
      <a href="../../index.html#contact">傳送諮詢訊息</a>
      <a href="tel:0222746789" class="outline">☎ 02-2274-6789</a>
    </div>
    <div class="sidebar-card">
      <h4>服務項目</h4>
      <ul>
        <li><a href="../../pages/road-land.html">道路用地買賣</a></li>
        <li><a href="../../pages/floor-area-ratio.html">容積移轉代辦</a></li>
        <li><a href="../../pages/tenancy-375.html">三七五租約解約</a></li>
        <li><a href="../../pages/ancestral-land.html">祭祀公業</a></li>
        <li><a href="../../pages/joint-ownership.html">公同共有處理</a></li>
        <li><a href="../../pages/co-ownership.html">持份土地買賣</a></li>
        <li><a href="../../pages/cross-strait-inheritance.html">兩岸三地繼承</a></li>
        <li><a href="../../pages/rezoning-land.html">重劃地買賣</a></li>
      </ul>
    </div>
  </aside>
</div>
<footer role="contentinfo" style="background:#0f0d0a;border-top:1px solid rgba(184,136,44,.15);padding:2rem 0">
  <div style="max-width:1140px;margin:0 auto;padding:0 clamp(1rem,4vw,2.5rem);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem">
    <div><strong style="font-family:'Noto Serif TC',serif;font-size:.9rem;color:#f0e8d8">寶璣建設有限公司</strong><p style="font-size:.72rem;color:#5a5040;margin-top:.3rem">統一編號:94157953</p></div>
    <p style="font-size:.7rem;color:#3a3020">© {datetime.now().year} 寶璣建設有限公司 保留所有權利</p>
  </div>
</footer>
<script src="../../assets/main.js"></script>
</body>
</html>"""


def main():
    # 載入計數器
    counter = load_counter()

    # 判斷分類(手動指定或自動輪替)
    manual_cat = os.environ.get("MANUAL_CATEGORY", "").strip()
    if manual_cat:
        cat_idx = next(
            (i for i, c in enumerate(CATEGORIES) if c["name"] == manual_cat), 0
        )
    else:
        cat_idx = counter["cat_index"] % len(CATEGORIES)

    cat = CATEGORIES[cat_idx]
    print(f"📂 分類:{cat['name']}(第 {cat_idx + 1}/{len(CATEGORIES)} 個)")

    # 取題目
    title = get_next_title(counter, cat["name"])
    if not title:
        # 這個分類沒有能寫的題目：換下一個分類，這次不寫，等寶璣補題目
        print(f"⚠️  {cat['name']} 的題目池已用完或都被跳過，這次不產生文章（新題目要先經寶璣同意）")
        counter["cat_index"] = (cat_idx + 1) % len(CATEGORIES)
        save_counter(counter)
        return
    print(f"📝 題目:{title}")

    # 生成文章 ID
    date_str = datetime.now().strftime("%Y%m%d")
    article_id = f"auto-{date_str}-{cat_idx:02d}"

    # 呼叫 Claude
    print("🤖 呼叫 Claude API 生成文章...")
    body = generate_article_body(title, cat["name"])
    print(f"✅ 生成完成({len(body)} 字元)")

    # 包裝 HTML
    desc, body = split_desc(body)
    html = wrap_article(cat, title, body, article_id, desc)
    html = article_layout.relayout(html)

    # 儲存文章
    ARTICLES_DIR.mkdir(parents=True, exist_ok=True)
    out_path = ARTICLES_DIR / f"{article_id}.html"
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"💾 已儲存:{out_path}")

    # ════════════════════════════════════════════════════
    # v2 既有功能:自動更新 sitemap.xml 和 blog/index.html
    # ════════════════════════════════════════════════════
    sitemap_date = datetime.now().strftime("%Y-%m-%d")
    update_sitemap(article_id, sitemap_date)
    update_blog_index(cat["blog_cat_id"], article_id, title)
    # ════════════════════════════════════════════════════

    # 更新計數器(移到下一個分類)
    counter["cat_index"] = (cat_idx + 1) % len(CATEGORIES)
    save_counter(counter)
    print(f"🔄 下次分類:{CATEGORIES[counter['cat_index']]['name']}")


if __name__ == "__main__":
    main()
