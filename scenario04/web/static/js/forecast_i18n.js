/* 過頂預報頁中／英介面（單機版 web/ext/ 與線上版 static/js/ 共用同一檔，內容須一致）
 * - 不改 forecast.js／forecast_areas.js：以 MutationObserver 監看整頁，文字節點與 placeholder／title 屬性
 *   和翻譯表相符就換成英文；含數字或名稱的訊息用樣板（{0}…）或正規式比對；alert／confirm／prompt 訊息一併翻譯
 * - 語言記錄與地球儀共用（localStorage starlink_lang）；沒有記錄時用 window.SITE_LANG_DEFAULT（線上多語版為 en）；
 *   日文記錄顯示英文。切回中文時還原原本的文字
 * - CSV 檔與簡要版 A／B 的欄位名稱依客戶格式維持中文，不在此翻譯 */
(function () {
  'use strict';
  var KEY = 'starlink_lang';
  var lang = (function () { try { return localStorage.getItem(KEY); } catch (e) { return null; } })() || window.SITE_LANG_DEFAULT || 'zh';
  if (lang !== 'zh') lang = 'en';
  var CJK = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;
  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  // ── 完全相符 ──
  var EXACT = {
    '過頂預報 — SatDashboard': 'Satellite Pass Prediction — SatDashboard',
    '🛰 過頂預報': '🛰 Satellite Pass Prediction',
    '多中心點・偵照角度・日照・歷史誤差估算，輸出 CSV': 'Multiple sites · imaging angle · sunlight · historical error estimate · CSV export',
    '🗂 衛星管理': '🗂 Satellite manager', '← 3D 地球儀': '← 3D globe',
    '中心點與預報範圍': 'Sites and forecast area',
    '名稱': 'Name', '緯度': 'Latitude', '經度': 'Longitude', '高度 m': 'Altitude m', '範圍半徑 km': 'Radius km', '備註': 'Note',
    '＋ 新增中心點': '＋ Add site', '從地面 POI 加入': 'Add from ground POIs',
    '儲存為常用中心點（寫入地面 POI）': 'Save as favorite sites (to ground POIs)',
    '依名稱寫回地面 POI：同名更新、新名稱新增為關注地點': 'Write back to ground POIs by name: an existing name is updated, a new name is added as a site of interest',
    '半徑 0＝只看中心點（用中心點的實際仰角與離天底角判定）；半徑 > 0＝衛星偵照範圍與該圓形區域有交集就算可偵照。':
      'Radius 0 = the site point only (judged by the actual elevation and off-nadir angle at the site); radius > 0 = imageable when the satellite’s imaging footprint intersects that circle.',
    '自訂範圍（多邊形區域）': 'Custom areas (polygons)',
    '使用': 'Use', '點數': 'Points', '範圍（西, 南, 東, 北）': 'Extent (W, S, E, N)',
    '✏ 在地圖上繪製': '✏ Draw on map', '📂 匯入 GeoJSON／Shapefile': '📂 Import GeoJSON / Shapefile',
    '載入國界中…': 'Loading borders…', '加入國界範圍': 'Add country area', '儲存範圍清單': 'Save area list',
    '範圍清單存在這個瀏覽器。勾選「使用」的範圍與上方中心點一起計算：衛星偵照範圍（或可見範圍）與多邊形有交集就算過頂／可偵照；仰角、方位、日照以範圍中心計。 Shapefile 請一起選 .shp、.dbf、.prj（或打包成 .zip），GeoJSON 選 .geojson／.json；座標須為 WGS84 經緯度。點數過多時自動簡化到 3,000 點以下。':
      'The area list is stored in this browser. Areas marked “Use” are computed together with the sites above: a pass counts (or is imageable) when the satellite’s imaging footprint (or visibility footprint) intersects the polygon; elevation, azimuth and sunlight are taken at the area center. For a Shapefile select .shp, .dbf and .prj together (or a .zip); for GeoJSON select .geojson / .json. Coordinates must be WGS84 longitude/latitude. Large polygons are simplified to under 3,000 points.',
    '勾選「使用」的範圍與上方中心點一起計算：衛星偵照範圍（或可見範圍）與多邊形有交集就算過頂／可偵照；仰角、方位、日照以範圍中心計。 Shapefile 請一起選 .shp、.dbf、.prj（或打包成 .zip），GeoJSON 選 .geojson／.json；座標須為 WGS84 經緯度。點數過多時自動簡化到 3,000 點以下。':
      'Areas marked “Use” are computed together with the sites above: a pass counts (or is imageable) when the satellite’s imaging footprint (or visibility footprint) intersects the polygon; elevation, azimuth and sunlight are taken at the area center. For a Shapefile select .shp, .dbf and .prj together (or a .zip); for GeoJSON select .geojson / .json. Coordinates must be WGS84 longitude/latitude. Large polygons are simplified to under 3,000 points.',
    '衛星屬性（簡要版輸出用：衛星隸屬、解析度）': 'Satellite attributes (for the brief outputs: affiliation, resolution)',
    '簡要版檔案 A 的「衛星隸屬」「解析度」取自此表；隸屬空白＝依 SATCAT 國別（中國顯示為「中共」）。「國際名稱」用目前顯示名稱，可到「衛星管理」更名。 CSV 欄位：NORAD,名稱,衛星隸屬,解析度,備註（匯入時依 NORAD 合併，名稱欄忽略）。存在這個瀏覽器，計算時隨請求送出、伺服器不保存。':
      'The affiliation and resolution columns of brief file A come from this table; a blank affiliation uses the SATCAT country. The international name is the current display name (rename it in the Satellite manager). CSV columns: NORAD,名稱,衛星隸屬,解析度,備註 (merged by NORAD on import; the name column is ignored). Stored in this browser and sent with each run; the server does not keep it.',
    '簡要版檔案 A 的「衛星隸屬」「解析度」取自此表；隸屬空白＝依 SATCAT 國別（中國顯示為「中共」）。「國際名稱」用目前顯示名稱，可到「衛星管理」更名。 CSV 欄位：NORAD,名稱,衛星隸屬,解析度,備註（匯入時依 NORAD 合併，名稱欄忽略）。存在本機資料目錄（user_private），不上傳。':
      'The affiliation and resolution columns of brief file A come from this table; a blank affiliation uses the SATCAT country. The international name is the current display name (rename it in the Satellite manager). CSV columns: NORAD,名稱,衛星隸屬,解析度,備註 (merged by NORAD on import; the name column is ignored). Stored in the local data folder (user_private); nothing is uploaded.',
    '衛星隸屬': 'Affiliation', '解析度': 'Resolution',
    '＋ 新增': '＋ Add', '匯入 CSV': 'Import CSV', '匯出 CSV': 'Export CSV', '儲存屬性表': 'Save attributes',
    '衛星': 'Satellites', '載入群組中…': 'Loading groups…',
    '群組來自「衛星管理」，存在這個瀏覽器。線上版一次最多 300 顆。': 'Groups come from the Satellite manager and are stored in this browser. The online version handles up to 300 satellites per run.',
    '另外指定 NORAD ID（逗號、空白或換行分隔）': 'Additional NORAD IDs (separated by commas, spaces or new lines)',
    '例：25544 48274': 'e.g. 25544 48274',
    '時間與判定條件': 'Time and criteria', '開始時間': 'Start', '結束時間': 'End', '（日期空白＝現在）': '(blank date = now)',
    '時間為 24 小時制（例：08:00、23:30），依下方時區；期間最長 62 天。': 'Times use the 24-hour clock (e.g. 08:00, 23:30) in the time zone below; up to 62 days.',
    '時區（CSV 顯示）': 'Time zone (CSV)', 'UTC+8（台灣）': 'UTC+8 (Taiwan)',
    '仰角門檻（°）': 'Elevation mask (°)', '中心點看衛星的最低仰角': 'Minimum elevation of the satellite seen from the site',
    '偵照角度（°）': 'Imaging angle (°)', '所有衛星一律用此角度': 'Use this angle for all satellites',
    '（未勾選：群組有設定就用群組的，沒有才用此值）': ' (unchecked: use the group setting when there is one, otherwise this value)',
    '只輸出可偵照': 'Imageable only', '只列出偵照範圍涵蓋中心點／區域的過頂': 'List only passes whose imaging footprint covers the site / area',
    '日照篩選': 'Sunlight filter', '光學衛星只保留日照時段': 'Optical satellites: sunlit passes only',
    '不篩選（全部列出並標示）': 'No filter (list all, flagged)', '全部衛星只保留日照時段': 'All satellites: sunlit passes only',
    '太陽仰角 ≥': 'Sun elevation ≥', '° 視為日照': '° counts as sunlit',
    '歷史誤差估算': 'Historical error', '用近': 'Use the last', '天的 TLE 估算預報誤差': 'days of TLEs to estimate the forecast error',
    '開始計算': 'Run', '結果': 'Results',
    '⬇ 過頂清單 CSV': '⬇ Passes CSV', '⬇ 日出日落 CSV': '⬇ Sunrise/sunset CSV', '⬇ 歷史誤差 CSV': '⬇ Historical error CSV',
    '⬇ 簡要版 A CSV': '⬇ Brief A CSV', '⬇ 簡要版 B CSV': '⬇ Brief B CSV',
    '經過日期、衛星隸屬、衛星種類、國際名稱、解析度、開始／結束時間（可偵照時段）': 'Date, affiliation, type, international name, resolution, start/end of the imaging window (column names in Chinese)',
    '經過日期、國際名稱、過頂時間 HHMM-HHMM、種類': 'Date, international name, pass time HHMM-HHMM, type (column names in Chinese)',
    '（表格只顯示前 300 筆，完整資料請下載 CSV）': '(The table shows the first 300 rows; download the CSV for the full data)',
    '⬇ 資料新鮮度 CSV': '⬇ Data freshness CSV',
    '每顆衛星使用的 TLE 曆元（UTC，到毫秒）、分析當下的資料年齡與新鮮度，最舊的排前面': 'TLE epoch (UTC, to the millisecond) of every satellite, data age at analysis time and freshness, oldest first (column names in Chinese)',
    '資料新鮮度': 'Data freshness', '新鮮': 'Fresh', '尚可': 'OK', '偏舊': 'Aging', '過期': 'Stale', '無法判讀': 'Unreadable',
    'TLE 曆元（UTC）': 'TLE epoch (UTC)', '資料年齡': 'Data age', '新鮮度': 'Freshness', '預報結束距曆元': 'End − epoch', '過頂筆數': 'Passes', '結束時預估誤差 s': 'Est. error at end (s)',
    '新鮮度依分析當下的資料年齡分級：≤1 天新鮮、≤3 天尚可、≤7 天偏舊、>7 天過期。資料越舊、預報越遠，過頂時間誤差越大。': 'Freshness is graded by data age at analysis time: ≤1 day fresh, ≤3 days OK, ≤7 days aging, >7 days stale. Older data and longer horizons mean larger pass-time errors.',
    '簡要版選項：': 'Brief options:', '種類：': 'Types:', '簡要版 B 只輸出 4 欄（不含 NORAD、中心點）': 'Brief B with 4 columns only (no NORAD, site)',
    '只輸出經過日期、國際名稱、過頂時間、種類': 'Only date, international name, pass time and type',
    '電子偵察': 'SIGINT', '光學': 'Optical', '雷達': 'Radar', '其他': 'Other',
    '中心點': 'Site', '群組': 'Group', '開始': 'Start', '結束': 'End', '最高仰角': 'Max elev.', '最小離天底角': 'Min off-nadir',
    '偵照角度': 'Imaging angle', '可偵照時段': 'Imaging window', '日照': 'Sunlit', '夜間': 'Night', '太陽仰角': 'Sun elev.', '預估誤差 s': 'Est. error s',
    '過頂': 'Passes', '可偵照': 'Imageable', '筆過頂': 'passes',
    '歷史 TLE 預報誤差（所選衛星合併）：': 'Historical TLE forecast error (selected satellites combined):',
    '提前天數': 'Lead days', '樣本': 'Samples', '位置誤差中位數 km': 'Median position error km', '位置 p90 km': 'Position p90 km',
    '時間誤差中位數 s': 'Median time error s', '時間 p90 s': 'Time p90 s',
    '期間內沒有符合條件的過頂': 'No matching passes in this period',
    '刪除': 'Delete', '（尚無地面 POI）': '(no ground POIs yet)', '依 SATCAT': 'From SATCAT',
    '勾選上層群組即包含所有子群組。': 'Checking a parent group includes all its subgroups.',
    '尚無群組，可到「衛星管理」建立，或直接在下方輸入 NORAD ID。': 'No groups yet. Create them in the Satellite manager, or enter NORAD IDs below.',
    '每個中心點都需要名稱與經緯度': 'Every site needs a name, latitude and longitude',
    '請至少設定一個中心點，或勾選一個自訂範圍': 'Set at least one site, or check a custom area',
    '已送出…': 'Submitted…', '完成': 'Done', '請選擇結束日期': 'Choose an end date',
    '開始時間格式錯誤，請用 24 小時制 HH:MM（例：08:00）': 'Invalid start time; use 24-hour HH:MM (e.g. 08:00)',
    '結束時間格式錯誤，請用 24 小時制 HH:MM（例：23:30）': 'Invalid end time; use 24-hour HH:MM (e.g. 23:30)',
    '結束時間必須晚於開始時間': 'The end must be after the start', '結束時間必須晚於開始時間（開始＝現在）': 'The end must be after the start (start = now)',
    '檔案是空的': 'The file is empty',
    '找不到 NORAD 欄（第一列需為欄名：NORAD,名稱,衛星隸屬,解析度,備註）': 'No NORAD column found (the first row must be the header: NORAD,名稱,衛星隸屬,解析度,備註)',
    '瀏覽器無法儲存（可能是私密瀏覽模式）': 'The browser cannot save (private browsing?)',
    '瀏覽器無法儲存（可能是私密瀏覽模式或空間不足）': 'The browser cannot save (private browsing, or out of space?)',
    '請先登入': 'Please sign in first', '準備中': 'Preparing', '計算日出日落': 'Computing sunrise/sunset',
    // 自訂範圍（forecast_areas.js）
    '沒有可用的多邊形': 'No usable polygon', '範圍太大（經度跨度需小於 180°）': 'Area too large (longitude span must be under 180°)', '緯度超出範圍': 'Latitude out of range',
    'GeoJSON 沒有多邊形（Polygon／MultiPolygon）': 'The GeoJSON has no polygons (Polygon / MultiPolygon)',
    '座標不是經緯度（看起來是投影座標），請先轉成 WGS84（EPSG:4326）': 'Coordinates are not longitude/latitude (they look projected); convert to WGS84 (EPSG:4326) first',
    '.shp 檔頭錯誤': 'Invalid .shp header', '不是有效的 .zip': 'Not a valid .zip',
    '請一起選 .shp（以及 .dbf、.prj），或選打包好的 .zip': 'Select the .shp together with the .dbf and .prj, or a packed .zip',
    '沒有 .prj，且座標不是經緯度（看起來是投影座標），請先轉成 WGS84': 'No .prj and the coordinates are not longitude/latitude (they look projected); convert to WGS84 first',
    'Shapefile 沒有多邊形': 'The Shapefile has no polygons', '無法取得國界資料': 'Cannot load border data',
    '臺灣本島（不含澎湖、金門、馬祖及其他離島；縣市界合併）': 'Taiwan main island (excluding Penghu, Kinmen, Matsu and other islets; counties merged)',
    '臺灣（含澎湖、金門、馬祖；縣市界合併）': 'Taiwan (incl. Penghu, Kinmen and Matsu; counties merged)',
    '✏ 手繪範圍': '✏ Draw area', '📍 大頭針': '📍 Pins', '✏ 畫線': '✏ Draw', '復原一點': 'Undo point', '清除線段': 'Clear line',
    '取消': 'Cancel', '載入地圖中…': 'Loading map…', '📍 大頭針（角點）': '📍 Pins (corners)', '加入': 'Add',
    '可輸入十進位或度分秒；緯度在前。也可在「大頭針」模式直接點地圖。': 'Enter decimal degrees or DMS, latitude first. In Pins mode you can also click the map.',
    '依大頭針順序圍成範圍': 'Make an area from the pins in order', '清除大頭針': 'Clear pins', '尚無大頭針': 'No pins yet',
    '地圖移到此點': 'Move the map here',
    '左鍵釘大頭針；拖曳大頭針可移動；右鍵大頭針刪除。': 'Left-click to drop a pin; drag a pin to move it; right-click a pin to delete it.',
    '左鍵逐點加頂點（點大頭針即吸附該角點）；右鍵或「完成」結束。': 'Left-click to add vertices (clicking a pin snaps to it); right-click or “Done” to finish.',
    '游標：—': 'Cursor: —',
    '看不懂這個座標，請用「緯度, 經度」或度分秒（例：22°30′15″N 120°15′30″E）': 'Cannot read that coordinate; use “lat, lon” or DMS (e.g. 22°30′15″N 120°15′30″E)',
    '至少需要 3 支大頭針': 'At least 3 pins are needed', '至少需要 3 個頂點': 'At least 3 vertices are needed',
    '地圖載入失敗（Cesium）': 'Failed to load the map (Cesium)',
    '尚無自訂範圍。可在地圖上繪製、匯入 GeoJSON／Shapefile，或選國界加入。': 'No custom areas yet. Draw one on the map, import a GeoJSON / Shapefile, or add a country.',
    '合併為一個區域，名稱': 'Merge into one area named', '全選': 'Select all', '全不選': 'Select none',
    '請勾選至少一個圖徵': 'Check at least one feature', '讀取中…': 'Reading…',
    '選國家／地區（國界）…': 'Choose a country / region (borders)…', '（無法取得國界資料）': '(cannot load border data)',
    '請先選國家／地區': 'Choose a country / region first', '範圍名稱': 'Area name', '每個範圍都需要名稱': 'Every area needs a name',
  };
  // ── 樣板：{n} 為任意文字（取出後再翻一次）──
  var TPL = [
    ['共 {0} 天', 'Total {0} days'],
    ['預報期間最長 {0} 天（目前 {1} 天）', 'The forecast period is at most {0} days (currently {1})'],
    ['中心點加自訂範圍最多 30 個（目前 {0} 個）', 'Sites plus custom areas: at most 30 (currently {0})'],
    ['名稱重複：「{0}」（中心點與自訂範圍的名稱需各不相同）', 'Duplicate name: “{0}” (sites and custom areas need distinct names)'],
    ['「{0}」已在中心點清單中', '“{0}” is already in the site list'],
    ['NORAD 重複：{0}', 'Duplicate NORAD: {0}'], ['已儲存 {0} 筆', 'Saved {0} rows'], ['（{0} 筆）', '({0} rows)'],
    ['已儲存 {0} 個範圍（本瀏覽器）', 'Saved {0} areas (this browser)'], ['已儲存 {0} 個範圍', 'Saved {0} areas'],
    ['已寫入地面 POI（本瀏覽器）：更新 {0} 個、新增 {1} 個。在地球儀勾選「📍 地面 POI」圖層即可看到（地球儀已開啟時，切回該分頁會自動更新）',
      'Saved to ground POIs (this browser): {0} updated, {1} added. Turn on the “📍 Ground POIs” layer on the globe to see them (an open globe tab refreshes when you switch back).'],
    ['已寫入地面 POI（本瀏覽器）：更新 {0} 個、新增 {1} 個；失敗：{2}', 'Saved to ground POIs (this browser): {0} updated, {1} added; failed: {2}'],
    ['已寫入地面 POI：更新 {0} 個、新增 {1} 個。在地球儀勾選「📍 地面 POI」圖層即可看到（地球儀已開啟時，切回該分頁會自動更新）',
      'Saved to ground POIs: {0} updated, {1} added. Turn on the “📍 Ground POIs” layer on the globe to see them (an open globe tab refreshes when you switch back).'],
    ['已匯入：更新 {0} 筆、新增 {1} 筆；請按「儲存屬性表」', 'Imported: {0} updated, {1} added; press “Save attributes”'],
    ['已匯入：更新 {0} 筆、新增 {1} 筆、略過 {2} 列（NORAD 不正確）；請按「儲存屬性表」', 'Imported: {0} updated, {1} added, {2} rows skipped (invalid NORAD); press “Save attributes”'],
    ['計算過頂（{0} 顆 × {1} 個中心點 × {2} 天）', 'Computing passes ({0} satellites × {1} sites × {2} days)'],
    ['歷史誤差估算（近 {0} 天 TLE）', 'Estimating historical error (last {0} days of TLEs)'],
    ['期間 {0} ～ {1}（{2} 天）・{3} 顆衛星・{4} 個中心點・共', 'Period {0} – {1} ({2} days) · {3} satellites · {4} sites · total'],
    ['不在目前目錄、未計算：{0}', 'Not in the current catalog, skipped: {0}'],
    ['環數 {0} 超過上限 {1}', 'Ring count {0} exceeds the limit of {1}'], ['點數 {0} 超過上限 {1}', 'Point count {0} exceeds the limit of {1}'],
    ['GeoJSON 座標系統為 {0}，請先轉成 WGS84 經緯度（EPSG:4326）', 'The GeoJSON coordinate system is {0}; convert to WGS84 longitude/latitude (EPSG:4326) first'],
    ['.shp 圖形類型 {0} 不是多邊形（Polygon）', '.shp shape type {0} is not a polygon'],
    ['{0} 是投影座標（{1}），請先在 QGIS 轉成 WGS84 經緯度（EPSG:4326）再匯入', '{0} uses projected coordinates ({1}); convert it to WGS84 longitude/latitude (EPSG:4326) in QGIS before importing'],
    ['看不懂這個座標：{0}', 'Cannot read this coordinate: {0}'], ['游標：{0}', 'Cursor: {0}'], ['已加入 P{0}：{1}', 'Added P{0}: {1}'],
    ['已依 P1→P{0} 圍成範圍；可拖曳大頭針微調，按「完成」加入。', 'Made an area from P1→P{0}; drag pins to adjust, then press “Done” to add it.'],
    ['清除全部 {0} 支大頭針？', 'Clear all {0} pins?'],
    ['{0} 個頂點（{1} 個在大頭針上）・{2} 支大頭針', '{0} vertices ({1} on pins) · {2} pins'], ['{0} 個頂點・{1} 支大頭針', '{0} vertices · {1} pins'],
    ['{0}（{1} 環）', '{0} ({1} rings)'], ['檔案內有 {0} 個多邊形圖徵，勾選要加入的：', 'The file has {0} polygon features; check the ones to add:'],
  ];
  // ── 正規式（選擇性片段）──
  var SENS = { '光學': 'optical', '雷達': 'radar', '電子偵察': 'SIGINT', '其他': 'other' };
  var HINT = '；要保留請按「儲存範圍清單」', HINT_EN = '; press “Save area list” to keep it';
  var RX = [
    [/^(.*)（(\d+) \/ (\d+) 顆）$/, function (m) { return tr(m[1]) + ' (' + m[2] + ' / ' + m[3] + ' satellites)'; }],
    [/^（(\d+) 顆(?:・(光學|雷達|電子偵察|其他))?(?:・偵照 ([\d.]+)°)?）$/, function (m) {
      return '(' + m[1] + ' satellites' + (m[2] ? ' · ' + SENS[m[2]] : '') + (m[3] ? ' · imaging ' + m[3] + '°' : '') + ')'; }],
    [/^(.*)（(關注地點|觀測站)(?:・([\d.]+) km)?）$/, function (m) {
      return m[1] + ' (' + (m[2] === '關注地點' ? 'site of interest' : 'observatory') + (m[3] ? ' · ' + m[3] + ' km' : '') + ')'; }],
    [/^(.+)（(\d+) s）$/, function (m) { return m[1] + ' (' + m[2] + ' s)'; }],
    [/^已加入 (\d+) 個範圍(（點數過多，已自動簡化）)?(；要保留請按「儲存範圍清單」)?$/, function (m) {
      return 'Added ' + m[1] + ' areas' + (m[2] ? ' (too many points; simplified automatically)' : '') + (m[3] ? HINT_EN : ''); }],
    [/^已加入「(.+)」(；要保留請按「儲存範圍清單」)?$/, function (m) { return 'Added “' + m[1] + '”' + (m[2] ? HINT_EN : ''); }],
  ];
  var MAP = {};
  Object.keys(EXACT).forEach(function (k) { MAP[norm(k)] = EXACT[k]; });
  TPL.forEach(function (p) {
    var zh = norm(p[0]), en = p[1], idx = [], src = '^';
    zh.split(/(\{\d\})/).forEach(function (part) {
      var m = /^\{(\d)\}$/.exec(part);
      if (m) { idx.push(+m[1]); src += '(.+?)'; } else src += part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    });
    var re = new RegExp(src + '$');
    RX.push([re, function (mm) { var a = []; idx.forEach(function (n, i) { a[n] = tr(mm[i + 1]); }); return en.replace(/\{(\d)\}/g, function (_, n) { return a[+n]; }); }]);
  });
  function tr(s) {
    if (lang !== 'en' || s == null) return s;
    var k = norm(s);
    if (!CJK.test(k)) return s;
    if (MAP[k] != null) return MAP[k];
    for (var i = 0; i < RX.length; i++) { var m = RX[i][0].exec(k); if (m) return RX[i][1](m); }
    return s;
  }

  // ── DOM ──
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1 };
  function doText(n) {
    var p = n.parentNode; if (!p || SKIP[p.nodeName]) return;
    var d = n.data;
    if (lang === 'en') {
      if (n.__en === d || !CJK.test(d)) return;
      var t = tr(d); if (t === d) return;
      n.__zh = d; n.__en = d.match(/^\s*/)[0] + t + d.match(/\s*$/)[0]; n.data = n.__en;
    } else if (n.__en != null) {
      if (n.data === n.__en) n.data = n.__zh;
      n.__en = null;
    }
  }
  function doAttr(el) {
    if (!el.getAttribute) return;
    ['placeholder', 'title'].forEach(function (a) {
      var v = el.getAttribute(a); if (v == null) return;
      var zk = '__zh_' + a, ek = '__en_' + a;
      if (lang === 'en') {
        if (el[ek] === v) return;
        var t = tr(v); if (t !== v) { el[zk] = v; el[ek] = t; el.setAttribute(a, t); }
      } else if (el[ek] != null) { if (v === el[ek]) el.setAttribute(a, el[zk]); el[ek] = null; }
    });
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1) return;
    doAttr(root);
    if (SKIP[root.nodeName]) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null), n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttr(n); }
  }
  new MutationObserver(function (ms) {
    if (lang !== 'en') return;
    ms.forEach(function (m) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') doText(m.target);
      else doAttr(m.target);
    });
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title'] });

  // alert／confirm／prompt 的訊息
  ['alert', 'confirm'].forEach(function (f) { var o = window[f]; window[f] = function (m) { return o.call(window, tr(String(m))); }; });
  var oPrompt = window.prompt; window.prompt = function (m, d) { return oPrompt.call(window, tr(String(m)), d); };

  function setLang(l) {
    lang = l === 'en' ? 'en' : 'zh';
    try { localStorage.setItem(KEY, lang); } catch (e) { /* 私密模式 */ }
    apply();
  }
  function apply() {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant';
    walk(document.documentElement);
    // 線上版的分頁標題由伺服器依網址語言改寫（多語版為英文），切換時另外處理
    if (lang === 'zh' && !CJK.test(document.title)) document.title = '過頂預報 — SatDashboard';
    else if (lang === 'en' && CJK.test(document.title)) document.title = tr(document.title) === document.title ? 'Satellite Pass Prediction — SatDashboard' : tr(document.title);
    var box = document.getElementById('fi18n-lang');
    if (box) box.querySelectorAll('button').forEach(function (b) { b.style.color = b.dataset.l === lang ? '#e6edf3' : ''; b.style.background = b.dataset.l === lang ? '#30363d' : ''; });
  }
  function init() {
    var hdr = document.getElementById('hdr');
    if (hdr && !document.getElementById('fi18n-lang')) {
      var box = document.createElement('span');
      box.id = 'fi18n-lang'; box.style.cssText = 'display:inline-flex;gap:0';
      box.innerHTML = '<button type="button" data-l="zh" style="border-radius:5px 0 0 5px">中</button><button type="button" data-l="en" style="border-radius:0 5px 5px 0;border-left:0">EN</button>';
      box.querySelectorAll('button').forEach(function (b) { b.onclick = function () { setLang(b.dataset.l); }; });
      hdr.appendChild(box);
    }
    apply();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.FI18N = { tr: tr, setLang: setLang, lang: function () { return lang; } };
})();
