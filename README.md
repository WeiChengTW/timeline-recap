# 時間軸回顧

把 Google 地圖時間軸（`Timeline.json`／舊版 Takeout）或照片的拍攝時間與 GPS 做成旅行回顧影片（MP4）與統計海報，資料只在瀏覽器本機處理、不會上傳。

線上直接使用：https://weichengtw.github.io/timeline-recap/

![時間軸回顧編輯畫面](docs/editor.jpg)

## 畫面預覽

| 衛星空照・彩色路線 | 夜間燈光模式 | 片尾年度統計海報 |
| :---: | :---: | :---: |
| ![衛星空照路線預覽](docs/frame-satellite.jpg) | ![夜間燈光模式預覽](docs/frame-night.jpg) | ![片尾年度統計海報](docs/frame-poster.jpg) |

## 使用

### 1. 開啟網站
- **線上版**：直接開啟 https://weichengtw.github.io/timeline-recap/（純靜態網頁，免安裝；iPhone 請使用 Safari，避免在 LINE 或 Instagram 內建瀏覽器開啟）。
- **本機執行**：下載後在 Windows 雙擊 `start.bat`（或執行 `python serve.py`），需要 Python 3 和 Chrome／Edge，瀏覽器會自動開啟。

### 2. 匯入資料
- **Google 時間軸**：選擇或拖進新版 `Timeline.json`，也可直接選舊版 Google Takeout 的整個 `.zip` 或多份每月 JSON 檔。第一次會下載沿途地圖（約 1 到 5 分鐘），之後會讀瀏覽器快取。
- **沒有時間軸，用照片做**：只讀照片檔頭（EXIF）的拍攝時間和 GPS 排出行程，匯入後可在「行程對嗎？」視窗修改住家、刪掉誤判地點，或手動補上沒拍照的地方。
  - **iPhone**：可安裝已簽署的捷徑（`TravelRecap.shortcut`，網站內建六步驟圖解教學），在網站選好年份或日期與掃描詳細程度（「詳細」每小時、「標準」每天約 1–3 張、「粗略」每天 1 張，預設標準），捷徑讀完相簿的時間與位置後會自動跳回網站按「貼上」；不裝捷徑也可自行選照片（建議一次 50 張以內，並在「選項」打開「位置」）。
  - **Android**：請從「檔案」或「瀏覽」選取原始照片（從相簿選會移除位置）。
  - **電腦**：可直接選整個相機原始照片資料夾（通訊軟體傳過的照片會遺失位置與日期）。
- **先用範例試試**：沒有資料也能先點「先用範例試試」體驗。

### 3. 編輯、配樂與匯出
- **行程與修正**：自動修正 Google 的斷訊跳動與誤判交通工具；左側清單可改交通工具或略過段落；「只看」可篩選國家、地點或單趟旅行；「地點」可改住家與站點名稱或隱藏標記。
- **畫面與照片**：支援衛星空照或夜間燈光底圖、弧線或實際軌跡、彩色或單色路線、13 種交通工具圖示（或一律飛機）、從地球俯衝進場、片尾年度統計；可選擇是否把照片放進各停留點（不放／精選／每一站，每站最多 3 張）。
- **配樂與卡點**：上傳 MP3、M4A 或 WAV，可拖選段落、調音量與淡入淡出。自動偵測節拍（BPM）與副歌，支援「固定拍數」（1–4 拍，超過 400 公里的段落加倍）、「微調時間」（只把抵達移到最近拍點）或「不卡點」；勾選「副歌一進來就抵達第一個地點」會自動對齊副歌起點。
- **匯出**：支援 9:16、4:5、1:1、16:9 比例，720p／1080p／4K 與 30／60 fps 的 MP4（H.264 + AAC）影片（超過 60 秒提供一鍵縮到 60 秒內適合限時動態），也可只存 PNG 統計海報。
- **快捷鍵**：空白鍵播放或暫停，左右方向鍵跳到上一段或下一段。

## 檔案

- `core.js`：解析、修正 Google 時間軸資料、整理行程
- `render.js`：運鏡與每一格的繪圖（預覽和匯出共用）
- `beat.js`：偵測歌曲節拍與副歌
- `zip.js`：讀取 Google Takeout 的 zip
- `photo.js`：讀取照片檔頭的時間與 GPS、解析捷徑清單並排出行程
- `shortcut.py`、`TravelRecap.shortcut`：iPhone 捷徑產生腳本與已簽署的捷徑檔（採 HEIC 優先兩階段掃描與詳細程度參數；重新產生後須在登入 iCloud 的 Mac 上簽署，指令寫在 `shortcut.py` 開頭）
- `app.js`、`app.css`、`index.html`：前端介面與影片／海報匯出流程
- `serve.py`、`start.bat`：本機伺服器（僅允許 `127.0.0.1`／`localhost`；全站皆為靜態檔案，可直接放到 GitHub Pages 或任何 HTTPS 靜態網站空間）
- `data/`、`vendor/`：內建台灣與周邊圖磚、縣市／城市與範例資料，以及前端相依套件與字型
- `docs/`：README 預覽截圖
- `test.mjs`：檢查腳本（執行 `node test.mjs`，加上 `Timeline.json` 路徑會列出修正清單與行程）

## 隱私

Timeline.json、照片和音樂只在瀏覽器裡讀取，不會上傳。用照片或 iPhone 捷徑排行程時只讀拍攝時間和位置，不使用照片內容；自己打開「把照片放進影片」才會用到照片本身。勾選「記在這台裝置」才會存進瀏覽器，取消勾選就刪除。只有地圖圖片會向 NASA 和 EOX 下載，對方看得到請求的地圖範圍。台灣與周邊的圖內建在網站裡。

## 授權

- 衛星圖：Sentinel-2 cloudless 2024 by EOX，CC BY-NC-SA 4.0（非商業使用，影片底部的標示請保留）
- `data/taiwan/` 是同一份 Sentinel-2 cloudless 2024 的原始圖磚（未修改），一樣以 CC BY-NC-SA 4.0 授權轉載：https://creativecommons.org/licenses/by-nc-sa/4.0/ ，出處 https://cloudless.eox.at
- 夜間燈光、遠景地球：NASA GIBS（https://earthdata.nasa.gov/gibs ）；縣市界線：Natural Earth（公有領域）
- MapLibre GL JS、Mediabunny（含以 FFmpeg 編譯的 AAC 編碼器）、flag-icons、思源宋體、昭源環方：授權文件在 `vendor/`
