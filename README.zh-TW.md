# Lambda23 Notia

*Notia，讀作 NOH-tee-a，取希臘語 nótia「南風」之意。致敬 Notion 的視覺語言，與 Notion Labs, Inc. 無隸屬關係。*

[简体中文](README.md) · [English](README.en.md) · **繁體中文** · [日本語](README.ja.md) · [Español](README.es.md)

> **兩件套的一半。** 這是 Lambda23 Notia 的外掛，[配套主題](https://community.obsidian.md/themes/lambda23-notia)帶來頁面式的側邊欄、分頁和 Bases。兩半各自能用，裝齊才是完整的 Notia。
>
> 主題和外掛共用一個版本號，目前配套版本 0.7.1，建議一起更新。

![Notia：Bases 表格被重塑成資料庫頁面，status、priority 與標籤都是彩色 pill](https://raw.githubusercontent.com/lambda23kimi/lambda23-notia-theme/main/screenshots/main.png)

這是 [Lambda23 Notia](https://community.obsidian.md/themes/lambda23-notia) ([GitHub](https://github.com/lambda23kimi/lambda23-notia-theme)) 主題的配套外掛，在其他主題下也能單獨使用：頁面封面與
圖示、屬性語義色、區塊把手、斜線選單、懸浮喚出的隱藏欄。盡可能原生、
優雅、基本無感，絕不擋路。

![演示](screenshots/demo.gif)

## 亮點功能

### ✨ 讓 Jev 幫你挑 emoji

![圖示選擇器裡「智慧推薦」給出的 emoji 候選](screenshots/listing/listing-auto-emoji.png)

挑圖示這種小事我老是拖著，於是讓 Jev 來挑。Jev 是 System One 的快速
決策模型，外掛預設就按它調。打開頁面圖示，點 **智慧推薦**，它讀這篇
筆記（讀多少你說了算），從我精選的約 250 個 emoji 裡給出排好序的短
名單。點一個、按套用，就完了。候選更多時「換一批」翻頁看，不用再發
一次請求。用別的模型也行，見下面第一條。

- **預設關閉，接口自備**：填自己的服務位址（System One，或任何 OpenAI 相容的聊天接口，本機模型服務也行）、模型名和 API Key。接口怎麼收費是你和服務商之間的事。
- **Key 存哪裡**：Obsidian 1.11.4 以上存在鑰匙圈裡；更舊的版本沒有鑰匙圈，Key 會存在外掛的資料檔裡，設定頁會明確提醒你。
- **位址格式**：遠端接口必須用 https，http 只允許連本機服務（localhost / 127.0.0.1）。OpenAI 相容接口請填以 `/v1` 結尾的 Base URL（我會拼上 `/chat/completions`），或直接填完整的 `…/chat/completions` 位址；只填網域的話我會拼 `/v1/chat/completions`，路徑不符合這兩種形狀的服務商用不了。
- **傳送前先確認**：不點按鈕什麼都不會傳；第一次點會先顯示將要傳送的範圍和目標位址，確認了才傳，改了傳送範圍或位址會重新問。
- **範圍三檔**：標題和屬性；再加上大綱和正文前 800 字（預設）；或正文最多 8000 字。看起來敏感的屬性（金鑰、token、密碼之類）永遠不傳。
- **不開也能用**：就算你永遠不開它，選擇器本身也是完整的系統 emoji 集，有分類、搜尋（英文名，常用集還帶中文關鍵字）和隨機按鈕。

### 🎨 生成你想要的封面

![封面選擇器：庫內圖片與自動生成封面](screenshots/listing/listing-custom-cover.png)

我不想維護一個會同步、會過期的封面圖資料夾，所以封面可以現生成。選擇器分兩邊：一邊是「庫內的圖片」，庫裡已有的圖片都能瀏覽、搜尋，直接選一張；另一邊是「自動生成」：純色、漸變、2–3 色混色、生成圖案四類，一共 35 種風格、12 套配色。預覽就是頁面上 5:1 橫幅的樣子，不用猜裁切；預覽裡可以直接拖曳調整圖案位置。想碰運氣有兩種隨機：「隨機一個」跨類抽，「同類型換一個」只在目前這一類裡換。

存下來的只是 frontmatter 裡的一行：
`cover: "notia-cover:style=hills;palette=warm"`。每次打開頁面，
外掛在本機把它重新渲染成 SVG。沒有圖片檔，不聯網，離線可用；同一行
永遠同一張圖，同步時就是一行普通文字。有一點先說清：只有這個外掛認識
這一行，沒有外掛時封面不會顯示，筆記本身不受影響。

## 功能

- `cover:` / `icon:` 渲染在標題上方，懸浮出現 Add icon / Add cover；
  相容 Banners 與 Pretty Properties 的鍵。限制先說：emoji 搜尋
  認英文名（常用集帶中文關鍵字），其餘關鍵字我還沒在地化；依分類瀏覽和
  隨機按鈕都不受影響。選擇器可以瀏覽庫內已有的圖片，也可以自動生成封面——
  封面可懸浮點「調整位置」拖曳（儲存/取消，防誤拖），位置存 `coverPosition`；頁面 icon 貫穿檔案樹、書籤、標籤欄、Bases 列表、搜尋與反向連結。
- status/priority 語義色 pill，其他列表值雜湊到同一色板；屬性區與 Bases 一致。
- 區塊把手：按住 ⋮⋮ 拖曳就能把整塊搬走，巢狀清單連子樹一起走、有序清單自動重編號、Esc 取消；點擊開選單：上移/下移、複製內容、複製區塊連結，轉換成文字/標題（1–6 級）/待辦/無序/有序清單/引用/程式碼區塊/數學區塊/分隔線/標註（官方 13 種類型），給整塊上文字色或背景色，在上方/下方新增區塊，選取整個區塊，刪除，全部可復原。拖曳是桌面端的；行動端把手跟隨游標，用選單上移/下移。
- 斜線選單支援中文別名（`/標題`、`/待辦`）與拼音別名（`/biaoti`、`/daiban`），輸入法組詞不誤觸。
- 側欄 `+` 新增頁、頁面圖示進檔案樹。
- 自動隱藏圖示欄/狀態欄，滑鼠靠近邊緣或鍵盤焦點落入時再出現；分頁欄預設不隱藏，可在設定開啟（桌面端）。懸浮的側邊欄與圖示欄收成一張安靜的卡片，貼著視窗邊緣。

```yaml
---
cover: "notia-cover:style=hills;palette=warm"
icon: 🚀
status: In progress
priority: High
---
```

功能全部預設開啟、零配置（分頁欄自動隱藏除外），開關在外掛設定並跟隨 App 語言，關掉任一開關會清掉它注入的一切。無遙測、
不建全庫索引。Markdown 保持純 Markdown；只有主動給區塊上色時才寫一個 span 類名，在選單裡清除顏色就還原原文。

隱私：無遙測、無帳號，預設不發網路請求。例外只有兩個，都由你控制：
封面/圖示設為 http(s) 圖片 URL 時，Obsidian 會載入那張圖片；「智慧推薦」 預設關閉，啟用後發什麼、發給誰，上面列表裡寫全了。設定裡的
「測試連接」會把一個合成測試標題和你的 key 發到你設定的 endpoint，
不發筆記內容。

## 安裝

設定 → 社群外掛 → 瀏覽 → 搜尋 **Lambda23 Notia**。需要 Obsidian 1.9+。
問題與想法歡迎到 [GitHub Discussions](https://github.com/lambda23kimi/lambda23-notia/discussions)。
