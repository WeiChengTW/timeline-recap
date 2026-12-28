# 時間軸回顧

把 Google 地圖的 Timeline.json 做成年度回顧影片。

## 使用

1. 雙擊 `start.bat`（需要 Python 3 和 Chrome 或 Edge），瀏覽器會自動開啟。
2. 選擇或拖進 `Timeline.json`。第一次需要下載沿途地圖，約 1 到 5 分鐘，之後會讀瀏覽器裡的快取。
3. 左邊檢查每段移動，交通工具錯了點圖示改。右邊調整外觀，按「匯出影片」。

沒有檔案可以先按「先用範例試試」，或按「沒有時間軸，用照片做」：網站讀照片的拍攝時間和 GPS 排出行程，住家和交通工具用猜的，都可以改。iPhone 可以裝一個捷徑（`TimelineRecap.shortcut`），在網站選好年份或日期，捷徑就從相簿讀出那段時間的拍攝時間和位置，回來按「貼上」；自己選照片時要在「選項」打開「位置」。Android 請從「檔案」選，相簿會拿掉位置。舊版 Google Takeout 的 zip 或每月 JSON 也能直接選。上傳音樂後可以選卡點方式：「固定拍數」每段走一樣的拍數、超過 400 公里的加倍，「微調時間」只把抵達移到最近的拍點，也可以不卡點；勾選「副歌一進來就抵達第一個地點」會自動找副歌，第一次抵達剛好是副歌開始。

「只看」可以選國家、地點或單趟旅行。配樂可以選段落、調音量和淡入淡出。

空白鍵播放或暫停，左右方向鍵跳到上一段或下一段。

## 檔案

- `core.js` 解析、修正 Google 資料、整理行程
- `render.js` 運鏡與每一格的繪圖（預覽和匯出共用）
- `beat.js` 找出歌曲節拍與副歌；`zip.js` 讀取 Takeout 的 zip；`photo.js` 讀照片的時間和位置、排出行程；`shortcut.py` 產生 iPhone 捷徑，要在登入 iCloud 的 Mac 上簽署，指令寫在檔案開頭
- `app.js`、`app.css`、`index.html` 介面
- `serve.py` 本機伺服器（全部都是靜態檔案，也可以直接放到任何 HTTPS 靜態網站空間）
- `test.mjs` 檢查：`node test.mjs`，加上 Timeline.json 路徑會列出修正清單與行程

## 隱私

Timeline.json、照片和音樂只在瀏覽器裡讀取。用照片排行程時只讀檔頭的時間和位置，不使用照片內容；自己打開「把照片放進影片」才會用到照片本身。勾選「記在這台裝置」才會存進瀏覽器，取消勾選就刪除。只有地圖圖片會向 NASA 和 EOX 下載，對方看得到請求的地圖範圍。台灣與周邊的圖內建在網站裡。

## 授權

- 衛星圖：Sentinel-2 cloudless 2024 by EOX，CC BY-NC-SA 4.0（非商業使用，影片底部的標示請保留）
- `data/taiwan/` 是同一份 Sentinel-2 cloudless 2024 的原始圖磚（未修改），一樣以 CC BY-NC-SA 4.0 授權轉載：https://creativecommons.org/licenses/by-nc-sa/4.0/ ，出處 https://cloudless.eox.at
- 夜間燈光、遠景地球：NASA GIBS（https://earthdata.nasa.gov/gibs ）；縣市界線：Natural Earth（公有領域）
- MapLibre GL JS、Mediabunny（含以 FFmpeg 編譯的 AAC 編碼器）、flag-icons、思源宋體、昭源環方：授權文件在 `vendor/`
