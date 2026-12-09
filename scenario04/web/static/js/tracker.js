'use strict';
/* 單顆衛星追蹤畫面（/tracker?norad=）
 * - 資料：/api/sat_tle（TLE 兩行與基本資料）、/api/mission/config（觀測站）、/api/conjunctions（目前接近掃描）、
 *   /api/tles（同星座或同國別的鄰近衛星），其餘全在瀏覽器端以 satellite.js（SGP4）計算
 * - 3D：Cesium，目標衛星、未來一圈（慣性系快照）與過去部分軌道、地面軌跡、可見範圍、觀測站連線
 * - 左側目標詳情（國別：中國標紅、其他灰色）、右側追蹤摘要（過境倒數、過境／事件序列／近距離）、底部儀表列
 * - 時間：Cesium 時鐘，可即時或快轉；過境與事件以目前時鐘時間為準，超出掃描範圍時重算
 * - 單機版（RUST_SatDashboard web/ext/）與線上版（scenario04/web/static/js/）共用同一檔，內容須一致：
 *   單機版頁面直接載入 Cesium，線上版用 _cesium_loader.html 的 window.loadCesium；線上版沒有 /api/mission/config 時用預設觀測站
 * - 介面中／英：語言記錄與地球儀共用（localStorage starlink_lang），沒有記錄時用 window.SITE_LANG_DEFAULT（線上多語版為 en），
 *   日文記錄顯示英文；頁面靜態文字以 data-i18n／data-i18n-title／data-i18n-ph 標記 */
(function () {
  const RE = 6378.137, MU = 398600.4418, AU = 149597870.7, D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const MASK = 10;                 // 過境仰角門檻（度）
  const NBR_MAX = 3000;            // 鄰近衛星上限
  // 預設觀測站（與單機版 src/mission.rs STATIONS 相同）
  const DEFAULT_STATIONS = [
    { id: 'ncu_csrsr', name: '國立中央大學 太空及遙測研究中心（中壢）', short: '中大 太空及遙測研究中心', lat: 24.9683, lon: 121.1950, h_km: 0.14,
      name_en: 'NCU Center for Space and Remote Sensing Research (Zhongli)', short_en: 'NCU CSRSR' },
    { id: 'taipei', name: '台北（參考點）', short: '台北', lat: 25.0330, lon: 121.5654, h_km: 0.01, name_en: 'Taipei (reference point)', short_en: 'Taipei' },
  ];
  // ── 介面語言 ──
  const I18N = {
    title: ['衛星追蹤 — SatDashboard', 'Satellite Tracker — SatDashboard'], title_sat: ['{0} — 衛星追蹤', '{0} — Satellite Tracker'],
    brand: ['衛星追蹤', 'TRACKER'], q_ph: ['搜尋名稱或 NORAD 編號', 'Search name or NORAD ID'],
    live: ['● 即時', '● LIVE'], back_live: ['● 回到即時', '● BACK TO LIVE'], live_t: ['即時', 'Live'], ff_t: ['時間快轉 {0} 倍', 'Fast-forward {0}×'],
    globe: ['地球儀', 'Globe'], globe_t: ['回 3D 地球儀', 'Back to the 3D globe'],
    h_left: ['◂ 目標詳情', '◂ TARGET DETAILS'], country: ['國別', 'Country'],
    s_orbit: ['軌道資料', 'Orbit'], epoch: ['TLE 曆元', 'TLE epoch'], otype: ['軌道類型', 'Orbit type'],
    n: ['平均運動（圈/日）', 'Mean motion (rev/day)'], ecc: ['離心率 e', 'Eccentricity e'], inc: ['傾角 i', 'Inclination i'],
    raan: ['升交點赤經 Ω', 'RAAN Ω'], argp: ['近地點幅角 ω', 'Arg. of perigee ω'], nu: ['真近點角 ν（目前）', 'True anomaly ν (now)'],
    period: ['週期', 'Period'], pa: ['近／遠地點', 'Perigee / apogee'],
    s_basic: ['基本資料', 'Basic info'], pur: ['用途', 'Object type'], era: ['年代', 'Age in orbit'], con: ['星座', 'Constellation'],
    age: ['資料年齡', 'Data age'], src: ['資料來源', 'Data source'], sun: ['日照', 'Sunlight'], s_tle: ['TLE 原文', 'Raw TLE'],
    lk_track: ['2D 地面軌跡 ›', '2D ground track ›'], lk_orbit: ['軌道要素歷史 ›', 'Orbital element history ›'],
    h_right: ['◂ 追蹤摘要', '◂ TRACKING SUMMARY'], st_lbl: ['觀測站（仰角 ≥ {0}°）', 'Ground station (elevation ≥ {0}°)'],
    tab_pass: ['過境', 'Passes'], tab_evt: ['事件序列', 'Events'], tab_conj: ['近距離', 'Nearby'],
    chip: ['追蹤中', 'TRACKING'], lock_t: ['鏡頭跟隨衛星', 'Camera follows the satellite'], earth_t: ['看整個地球', 'Whole Earth'], tw_t: ['台灣上空', 'Over Taiwan'],
    c_pos: ['目前位置', 'Position'], c_look: ['觀測站視角', 'Station look angle'], c_pass: ['24 小時過境', 'Passes in 24 h'],
    c_np: ['次數', 'Count'], c_mx: ['最高仰角', 'Max elev.'], c_tt: ['可見總時', 'Visible'], c_sun: ['日照狀態', 'Sunlight'],
    c_q: ['資料品質', 'Data quality'], c_q2: ['TLE 年齡（3 天內綠、7 天內黃）', 'TLE age (green ≤ 3 d, yellow ≤ 7 d)'],
    c_cj: ['近距離目標', 'Nearby objects'], loading: ['載入中…', 'Loading…'],
    local: ['本地', 'local'], speed: ['速度 {0} km/s', 'Speed {0} km/s'], near_circ: ['近圓軌道', 'Near-circular'],
    azr: ['方位 {0}°・距離 {1} km', 'Az {0}° · range {1} km'], lit: ['日照', 'Sunlit'], shadow: ['地影', 'Eclipse'],
    lit_b: ['日照區', 'In sunlight'], shadow_b: ['地影中', "In Earth's shadow"],
    exit_at: ['離開地影 {0}（{1} 後）', 'Exits shadow {0} (in {1})'], enter_at: ['進入地影 {0}（{1} 後）', 'Enters shadow {0} (in {1})'],
    hi_ecl: ['高軌道：地影只在春分、秋分前後', 'High orbit: eclipses only near the equinoxes'],
    no_enter: ['24 小時內不會進入地影', 'No eclipse in the next 24 h'], no_exit: ['24 小時內不會離開地影', 'Stays in shadow for the next 24 h'],
    days: ['{0} 天', '{0} d'], mins: ['{0} 分', '{0} min'], mmss: ['{0} 分 {1} 秒', '{0} min {1} s'],
    always: ['持續可見', 'Always visible'], always_cd: ['— 持續 —', '— CONTINUOUS —'],
    always_sub: ['高軌道：相對 {0} 幾乎不動，仰角約 {1}°', 'High orbit: nearly fixed relative to {0}, elevation about {1}°'],
    in_pass: ['過境中・剩餘', 'In pass · remaining'], gt24: ['> 24 小時', '> 24 h'], max_at: ['最高仰角 {0}°（{1}）', 'Max elevation {0}° ({1})'],
    next: ['距下次過境', 'Next pass in'], next_sub: ['升起 {0}・最高 {1}°', 'Rises {0} · max {1}°'],
    no_pass: ['24 小時內沒有仰角 ≥ {0}° 的過境', 'No pass above {0}° in the next 24 h'],
    up_now: ['（已在空中）', '(already up)'], max: ['最高', 'Max'], list_note: ['時間為本地時間；過境門檻仰角 {0}°。', 'Times are local; pass threshold elevation {0}°.'],
    no_pass_st: ['{0} 在 24 小時內沒有仰角 ≥ {1}° 的過境。', 'No pass above {1}° from {0} in the next 24 h.'],
    k_aos: ['升起（AOS）', 'Rise (AOS)'], k_max: ['最高仰角', 'Max elevation'], k_los: ['落下（LOS）', 'Set (LOS)'],
    k_sun: ['離開地影', 'Exit shadow'], k_shadow: ['進入地影', 'Enter shadow'],
    k_asc: ['升交點（北向過赤道）', 'Ascending node (northbound)'], k_desc: ['降交點（南向過赤道）', 'Descending node (southbound)'],
    elev: ['仰角 {0}°', 'elev. {0}°'], lon: ['經度 {0}°', 'lon {0}°'], cyl: ['圓柱地影模型', 'Cylindrical shadow model'], no_evt: ['沒有事件。', 'No events.'],
    cj_fail: ['接近掃描失敗：{0}', 'Proximity scan failed: {0}'], cj_wait: ['全目錄接近掃描中…（第一次約需數秒）', 'Scanning the full catalog… (first run takes a few seconds)'],
    cj_sub: ['目前接近掃描（≤ {0} km）', 'Current proximity scan (≤ {0} km)'], cj_sub0: ['目前接近掃描', 'Current proximity scan'],
    cj_none: ['目前沒有其他目標在 {0} km 內。', 'No other object within {0} km right now.'],
    cj_note: ['取自全目錄接近掃描（目前時刻、前 {0} 對、共 {1} 對）。點一下切換追蹤該目標。', 'From the full-catalog proximity scan (current epoch, top {0} of {1} pairs). Click an object to track it.'],
    unknown: ['未知', 'Unknown'], tip: ['{0}（{1}）・點一下切換追蹤', '{0} ({1}) · click to track'],
    ld: ['載入 NORAD {0} …', 'Loading NORAD {0} …'], ld_fail: ['找不到 NORAD {0} 的 TLE：{1}<br>請用左上角搜尋其他衛星', 'No TLE for NORAD {0}: {1}<br>Use the search box at top left to pick another satellite'],
    sgp4_fail: ['{0}：SGP4 外推失敗（TLE 過舊或已再入）', '{0}: SGP4 propagation failed (TLE too old or object decayed)'],
    no_match: ['沒有符合的衛星', 'No matching satellites'], pick: ['請用左上角搜尋要追蹤的衛星', 'Use the search box at top left to pick a satellite'],
    cesium_fail: ['Cesium 載入失敗，請重新整理頁面', 'Failed to load Cesium; please reload the page'],
    ty_HEO: ['HEO（高橢圓）', 'HEO (highly elliptical)'], ty_GEO: ['GEO／GSO', 'GEO / GSO'], ty_HIGH: ['高軌道', 'High orbit'],
  };
  // 資料庫分類值（中文）→ 英文；查不到時顯示原文
  const VAL_EN = {
    '美國': 'United States', '俄羅斯/蘇聯': 'Russia / USSR', '中國': 'China', '英國': 'United Kingdom', '法國': 'France', '日本': 'Japan',
    '印度': 'India', '台灣': 'Taiwan', '韓國': 'South Korea', '以色列': 'Israel', '澳洲': 'Australia', '盧森堡': 'Luxembourg',
    '德國': 'Germany', '義大利': 'Italy', '加拿大': 'Canada', '西班牙': 'Spain', '巴西': 'Brazil', '阿根廷': 'Argentina', '伊朗': 'Iran',
    '北韓': 'North Korea', '印尼': 'Indonesia', '土耳其': 'Turkey', '阿聯': 'UAE', '新加坡': 'Singapore', '荷蘭': 'Netherlands',
    '芬蘭': 'Finland', '瑞典': 'Sweden', '挪威': 'Norway', '國際': 'International', '其他': 'Other', '不明': 'Unknown',
    '有效載荷': 'Payload', '碎片': 'Debris', '火箭體': 'Rocket body', '不明物體': 'Unknown object',
    '載人太空站': 'Crewed space station', '技術驗證': 'Technology demonstration', '光學遙測': 'Optical remote sensing',
    '高分': 'Gaofen', '風雲': 'Fengyun', '其他衛星': 'Other', '中國IoT(天啟/行雲)': 'China IoT (Tianqi / Xingyun)',
  };
  const LANG_KEY = 'starlink_lang';
  let LANG = (() => { try { return localStorage.getItem(LANG_KEY); } catch (e) { return null; } })() || window.SITE_LANG_DEFAULT || 'zh';
  if (LANG !== 'zh') LANG = 'en';                // 日文等沒有翻譯的語言顯示英文
  const L = () => (LANG === 'en' ? 1 : 0);
  const T = (k, ...a) => { const v = I18N[k]; let s = v ? v[L()] : k; a.forEach((x, i) => { s = s.split('{' + i + '}').join(x); }); return s; };
  const SEP = () => (LANG === 'en' ? ' · ' : '・');
  const V = v => {                               // 分類值翻譯
    if (v == null || v === '' || LANG !== 'en') return v;
    if (VAL_EN[v]) return VAL_EN[v];
    let m = /^[^\x00-\x7f]+\/(.+)$/.exec(v); if (m) return m[1];                       // 遙感/Yaogan → Yaogan
    m = /^([<>]?\s*[\d.]+(?:\s*[–-]\s*[\d.]+)?)\s*年$/.exec(v); if (m) return m[1] + ' yr';   // 1–5 年 → 1–5 yr
    return v;
  };
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const wrap180 = x => ((x + 540) % 360) - 180;
  const stN = st => (LANG === 'en' && st.name_en) || st.name, stS = st => (LANG === 'en' && st.short_en) || st.short;

  let viewer, satEnt, nbrPts;
  let SAT = null, REC = null, EL = null;      // EL：TLE 根數
  let STATIONS = [], STI = 0;
  let SCAN = null, CONJ = null, CONJ_ERR = null;
  let NBR = [];
  let CUR = null;                              // 目前時刻狀態（每幀更新）
  let ORB = { fut: [], past: [], gt: [], foot: [] }, orbAt = 0, orbReal = 0;
  let lastUi = 0, lastNbr = 0, wantScroll = false;

  // ── 計算 ──
  function sunEci(date) {
    const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
    const L = (280.460 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * D2R;
    const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R, eps = (23.439 - 0.0000004 * n) * D2R;
    const r = (1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g)) * AU;
    return { x: r * Math.cos(lam), y: r * Math.cos(eps) * Math.sin(lam), z: r * Math.sin(eps) * Math.sin(lam) };
  }
  function sunlit(p, date) {          // 圓柱地影
    const s = sunEci(date), sr = Math.hypot(s.x, s.y, s.z), sx = s.x / sr, sy = s.y / sr, sz = s.z / sr;
    const proj = p.x * sx + p.y * sy + p.z * sz;
    return proj > 0 || Math.hypot(p.x - proj * sx, p.y - proj * sy, p.z - proj * sz) > RE;
  }
  function stateAt(date, rec) {
    const pv = satellite.propagate(rec || REC, date);
    if (!pv || !pv.position || isNaN(pv.position.x)) return null;
    const gmst = satellite.gstime(date), gd = satellite.eciToGeodetic(pv.position, gmst);
    return { date, eci: pv.position, vel: pv.velocity, ecf: satellite.eciToEcf(pv.position, gmst),
      lat: gd.latitude * R2D, lon: wrap180(gd.longitude * R2D), alt: gd.height };
  }
  const og = st => ({ latitude: st.lat * D2R, longitude: st.lon * D2R, height: st.h_km || 0 });
  function look(s, st) {
    const la = satellite.ecfToLookAngles(og(st), s.ecf);
    return { az: la.azimuth * R2D, el: la.elevation * R2D, range: la.rangeSat };
  }
  const cart = e => new Cesium.Cartesian3(e.x * 1000, e.y * 1000, e.z * 1000);
  const clockDate = () => Cesium.JulianDate.toDate(viewer.clock.currentTime);

  function parseTle(l1, l2) {
    const yy = +l1.substr(18, 2), doy = +l1.substr(20, 12);
    const epoch = new Date(Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) + (doy - 1) * 86400000);
    const n = +l2.substr(52, 11), e = +('0.' + l2.substr(26, 7).trim());
    const a = Math.cbrt(MU / Math.pow(n * 2 * Math.PI / 86400, 2));
    const per = a * (1 - e) - RE, apo = a * (1 + e) - RE, P = 1440 / n;
    let type = 'LEO';
    if (e > 0.25) type = 'HEO';
    else if (P > 1300 && P < 1600) type = 'GEO';
    else if (apo > 2000 && apo < 30000) type = 'MEO';
    else if (apo >= 30000) type = 'HIGH';
    return { epoch, n, e, i: +l2.substr(8, 8), raan: +l2.substr(17, 8), w: +l2.substr(34, 8), M: +l2.substr(43, 8), a, per, apo, P, type };
  }
  function trueAnomaly(s) {          // 瞬時根數的真近點角
    const r = s.eci, v = s.vel, rm = Math.hypot(r.x, r.y, r.z), v2 = v.x * v.x + v.y * v.y + v.z * v.z;
    const rv = r.x * v.x + r.y * v.y + r.z * v.z, k = v2 - MU / rm;
    const e = { x: (k * r.x - rv * v.x) / MU, y: (k * r.y - rv * v.y) / MU, z: (k * r.z - rv * v.z) / MU };
    const em = Math.hypot(e.x, e.y, e.z);
    if (em < 1e-5) return null;
    let nu = Math.acos(Math.max(-1, Math.min(1, (e.x * r.x + e.y * r.y + e.z * r.z) / (em * rm)))) * R2D;
    return rv < 0 ? 360 - nu : nu;
  }
  // 二分法找 f 變號的時刻（f(a) 與 f(b) 異號）
  function refine(a, b, f) {
    const fa = f(a);
    for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if ((f(m) > 0) === (fa > 0)) a = m; else b = m; }
    return (a + b) / 2;
  }

  // 過境與事件序列：觀測站 STI，從 t0 起 26 小時，20 秒一步
  function scan(t0) {
    const st = STATIONS[STI], step = SAT && EL.P > 600 ? 120000 : 20000, t1 = t0 + 26 * 3600000;
    const elAt = t => { const s = stateAt(new Date(t)); return s ? look(s, st).el - MASK : -99; };
    const litAt = t => { const s = stateAt(new Date(t)); return s && sunlit(s.eci, s.date) ? 1 : -1; };
    const latAt = t => { const s = stateAt(new Date(t)); return s ? s.lat : 0; };
    const passes = [], evts = [];
    let prev = null, cur = null;
    for (let t = t0; t <= t1; t += step) {
      const s = stateAt(new Date(t));
      if (!s) break;
      const el = look(s, st).el, lit = sunlit(s.eci, s.date), lat = s.lat;
      if (!prev) { if (el >= MASK) cur = { aos: null, max: el, tmax: t }; }
      else {
        if (prev.el < MASK && el >= MASK) cur = { aos: refine(prev.t, t, elAt), max: el, tmax: t };
        if (cur && el > cur.max) { cur.max = el; cur.tmax = t; }
        if (prev.el >= MASK && el < MASK && cur) { cur.los = refine(prev.t, t, elAt); passes.push(cur); cur = null; }
        if (prev.lit !== lit) evts.push({ t: refine(prev.t, t, litAt), k: lit ? 'sun' : 'shadow' });
        if (EL.P < 600) {
          if (prev.lat < 0 && lat >= 0) evts.push({ t: refine(prev.t, t, latAt), k: 'asc' });
          if (prev.lat > 0 && lat <= 0) evts.push({ t: refine(prev.t, t, latAt), k: 'desc' });
        }
      }
      prev = { t, el, lit, lat };
    }
    if (cur) { cur.los = null; passes.push(cur); }
    passes.forEach(p => {             // 最高仰角細算（±一步內每 2 秒）
      let best = p.max, bt = p.tmax;
      for (let t = p.tmax - step; t <= p.tmax + step; t += 2000) { const e = elAt(t) + MASK; if (e > best) { best = e; bt = t; } }
      p.max = best; p.tmax = bt;
      if (p.aos) evts.push({ t: p.aos, k: 'aos', p });
      evts.push({ t: p.tmax, k: 'max', p });
      if (p.los) evts.push({ t: p.los, k: 'los', p });
    });
    evts.sort((a, b) => a.t - b.t);
    return { t0, t1, passes, evts, st };
  }

  // ── 3D ──
  function initViewer() {
    viewer = new Cesium.Viewer('cesium', {
      baseLayer: false, animation: false, timeline: false, geocoder: false, homeButton: false, sceneModePicker: false,
      baseLayerPicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
      terrainProvider: new Cesium.EllipsoidTerrainProvider(), shouldAnimate: true,
    });
    viewer.clock.clockStep = Cesium.ClockStep.SYSTEM_CLOCK_MULTIPLIER;
    viewer.clock.clockRange = Cesium.ClockRange.UNBOUNDED;
    viewer.clock.currentTime = Cesium.JulianDate.now();
    viewer.clock.multiplier = 1;
    const sc = viewer.scene;
    sc.globe.baseColor = Cesium.Color.fromCssColorString('#0b1016');
    sc.backgroundColor = Cesium.Color.BLACK;
    // 暗色、低彩度底圖，讓軌道與連線突出（兩版都有的「地形+海底地形 5.4K」；線上版的 default 是含雲圖）
    viewer.imageryLayers.add(Cesium.ImageryLayer.fromProviderAsync(
      Cesium.SingleTileImageryProvider.fromUrl('/api/globe_texture/topo', { rectangle: Cesium.Rectangle.fromDegrees(-180, -90, 180, 90) }),
      { brightness: 0.62, saturation: 0.12, contrast: 1.25, gamma: 1.15 }));
    const lines = sc.primitives.add(new Cesium.PolylineCollection());
    const addGeo = (url, col) => fetch(url).then(r => r.json()).then(fc => {
      const mat = Cesium.Material.fromType('Color', { color: col });
      (fc.features || []).forEach(f => {
        const g = f.geometry; if (!g) return;
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        polys.forEach(poly => poly.forEach(ring => {
          const a = []; ring.forEach(c => a.push(c[0], c[1], 1500));
          if (a.length >= 6) lines.add({ positions: Cesium.Cartesian3.fromDegreesArrayHeights(a), width: 1, material: mat });
        }));
      });
    }).catch(() => {});
    addGeo('/api/layers/borders', Cesium.Color.WHITE.withAlpha(0.25));
    addGeo('/api/layers/user_geojson/Taiwan-admin-ploygon.geojson', Cesium.Color.WHITE.withAlpha(0.3));

    nbrPts = sc.primitives.add(new Cesium.PointPrimitiveCollection());

    const red = () => SAT && SAT.country === '中國';
    const col = a => (red() ? Cesium.Color.fromCssColorString('#ff3b30') : Cesium.Color.fromCssColorString('#4fd1ff')).withAlpha(a);
    const ring = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><circle cx="22" cy="22" r="18" fill="none" stroke="#ffffff" stroke-opacity=".75" stroke-width="1.6"/></svg>');
    satEnt = viewer.entities.add({
      position: new Cesium.CallbackProperty(() => CUR ? cart(CUR.ecf) : undefined, false),
      point: { pixelSize: 9, color: new Cesium.CallbackProperty(() => col(1), false), outlineColor: Cesium.Color.WHITE, outlineWidth: 1.5 },
      billboard: { image: ring, width: 44, height: 44 },
      label: { text: new Cesium.CallbackProperty(() => SAT ? SAT.name : '', false), font: '600 12px Consolas, "Microsoft JhengHei"',
        fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(16, -16), horizontalOrigin: Cesium.HorizontalOrigin.LEFT },
      viewFrom: new Cesium.Cartesian3(-2.5e6, -2.5e6, 1.8e6),
    });
    const poly = (get, width, material) => viewer.entities.add({ polyline: {
      positions: new Cesium.CallbackProperty(get, false), width, material, arcType: Cesium.ArcType.NONE } });
    poly(() => ORB.fut, 2, new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(() => col(0.9), false)));
    poly(() => ORB.past, 1.5, new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(() => col(0.35), false)));
    poly(() => ORB.gt, 1.5, new Cesium.PolylineDashMaterialProperty({ color: Cesium.Color.WHITE.withAlpha(0.35), dashLength: 12 }));
    poly(() => ORB.foot, 1.2, new Cesium.ColorMaterialProperty(Cesium.Color.fromCssColorString('#c9d65a').withAlpha(0.45)));
    poly(() => CUR ? [cart(CUR.ecf), Cesium.Cartesian3.fromDegrees(CUR.lon, CUR.lat, 0)] : [], 1, new Cesium.ColorMaterialProperty(Cesium.Color.WHITE.withAlpha(0.3)));

    // 滑鼠：鄰近衛星提示與點選切換
    const tip = document.createElement('div');
    tip.style.cssText = 'position:absolute;z-index:8;pointer-events:none;background:#0e1115ee;border:1px solid #2a313b;border-radius:4px;padding:3px 7px;font:11px Consolas,"Microsoft JhengHei";color:#f0f3f6;display:none';
    document.body.appendChild(tip);
    const h = new Cesium.ScreenSpaceEventHandler(sc.canvas);
    let lastPick = 0;
    h.setInputAction(m => {
      const now = performance.now(); if (now - lastPick < 80) return; lastPick = now;
      const p = sc.pick(m.endPosition), d = p && p.id && p.id.norad ? p.id : null;
      if (d) { tip.textContent = T('tip', d.name, d.norad); tip.style.left = (m.endPosition.x + 14) + 'px'; tip.style.top = (m.endPosition.y + 10) + 'px'; tip.style.display = 'block'; sc.canvas.style.cursor = 'pointer'; }
      else { tip.style.display = 'none'; sc.canvas.style.cursor = ''; }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
    h.setInputAction(m => {
      const p = sc.pick(m.position);
      if (p && p.id && p.id.norad) { tip.style.display = 'none'; load(p.id.norad); }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    viewer.clock.onTick.addEventListener(tick);
  }

  function stationEntities() {
    STATIONS.forEach((st, i) => {
      const pos = Cesium.Cartesian3.fromDegrees(st.lon, st.lat, (st.h_km || 0) * 1000);
      viewer.entities.add({ position: pos, point: { pixelSize: 6, color: Cesium.Color.fromCssColorString('#c9d65a'), outlineColor: Cesium.Color.BLACK, outlineWidth: 1 },
        label: { text: new Cesium.CallbackProperty(() => stS(st), false), font: '11px "Microsoft JhengHei"', fillColor: Cesium.Color.fromCssColorString('#c9d65a'), outlineColor: Cesium.Color.BLACK, outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new Cesium.Cartesian2(0, 14 + 12 * i), distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2.5e7) } });
      viewer.entities.add({ polyline: {
        positions: new Cesium.CallbackProperty(() => CUR ? [pos, cart(CUR.ecf)] : [], false),
        show: new Cesium.CallbackProperty(() => !!(CUR && CUR.looks && CUR.looks[i].el > 0), false),
        width: 1.5, arcType: Cesium.ArcType.NONE,
        material: new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(() => Cesium.Color.fromCssColorString('#c9d65a').withAlpha(CUR && CUR.looks && CUR.looks[i].el >= MASK ? 0.95 : 0.4), false)) } });
    });
  }

  // 未來一圈（以目前 GMST 轉到地固系 → 畫面上是封閉的軌道）、過去 0.35 圈、未來一圈地面軌跡、可見範圍
  function rebuildOrbit(t) {
    const P = EL.P * 60000, g0 = satellite.gstime(new Date(t)), N = 200;
    const fut = [], past = [], gt = [];
    for (let k = 0; k <= N; k++) {
      const tt = new Date(t + k / N * P), pv = satellite.propagate(REC, tt);
      if (pv && pv.position && !isNaN(pv.position.x)) {
        fut.push(cart(satellite.eciToEcf(pv.position, g0)));
        const gd = satellite.eciToGeodetic(pv.position, satellite.gstime(tt));
        gt.push(Cesium.Cartesian3.fromRadians(gd.longitude, gd.latitude, 3000));
      }
      const tp = new Date(t - 0.35 * P + k / N * 0.35 * P), pp = satellite.propagate(REC, tp);
      if (pp && pp.position && !isNaN(pp.position.x)) past.push(cart(satellite.eciToEcf(pp.position, g0)));
    }
    ORB.fut = fut; ORB.past = past; ORB.gt = EL.P < 600 ? gt : [];
    orbAt = t; orbReal = performance.now();
  }
  function footprint(s) {           // 仰角 0° 的可見範圍（小圓）
    const lam = Math.acos(RE / (RE + Math.max(s.alt, 1))), la1 = s.lat * D2R, lo1 = s.lon * D2R, out = [];
    for (let b = 0; b <= 360; b += 4) {
      const br = b * D2R, la2 = Math.asin(Math.sin(la1) * Math.cos(lam) + Math.cos(la1) * Math.sin(lam) * Math.cos(br));
      const lo2 = lo1 + Math.atan2(Math.sin(br) * Math.sin(lam) * Math.cos(la1), Math.cos(lam) - Math.sin(la1) * Math.sin(la2));
      out.push(Cesium.Cartesian3.fromRadians(lo2, la2, 2000));
    }
    return out;
  }

  function updateNeighbors(d) {
    if (!NBR.length) return;
    const g = satellite.gstime(d);
    NBR.forEach(n => {
      const pv = satellite.propagate(n.rec, d);
      if (pv && pv.position && !isNaN(pv.position.x)) { n.pt.position = cart(satellite.eciToEcf(pv.position, g)); n.pt.show = true; }
      else n.pt.show = false;
    });
  }

  // ── 每幀 ──
  function tick() {
    if (!REC) return;
    const d = clockDate(), t = d.getTime();
    const s = stateAt(d);
    if (!s) { CUR = null; return; }
    s.looks = STATIONS.map(st => look(s, st));
    CUR = s;
    const real = performance.now();
    if (Math.abs(t - orbAt) > 30000 || real - orbReal > 5000) rebuildOrbit(t);
    if (real - lastNbr > 2000) { lastNbr = real; updateNeighbors(d); }
    if (SCAN && (t < SCAN.t0 || t > SCAN.t1 - 2 * 3600000)) { SCAN = scan(t - 2 * 3600000); renderLists(); }
    if (real - lastUi > 200) { lastUi = real; ORB.foot = footprint(s); ui(d, s); }
  }

  // ── 畫面文字 ──
  const fmtT = ms => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };
  const fmtDT = ms => { const d = new Date(ms); return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + fmtT(ms); };
  const dur = ms => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000); return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); };
  const mmss = ms => { const s = Math.round(ms / 1000); return T('mmss', Math.floor(s / 60), pad(s % 60)); };

  function ui(d, s) {
    const t = d.getTime(), iso = d.toISOString();
    $('cdate').textContent = iso.slice(0, 10) + SEP() + T('local') + ' ' + fmtT(t);
    $('ctime').textContent = iso.slice(11, 19) + 'Z';
    const live = viewer.clock.multiplier === 1 && Math.abs(t - Date.now()) < 5000;
    document.querySelectorAll('#mode button').forEach(b => b.classList.toggle('on', live ? b.dataset.m === '1' : (+b.dataset.m === viewer.clock.multiplier && b.dataset.m !== '1')));
    document.querySelector('#mode .live').textContent = T(!live && viewer.clock.multiplier === 1 ? 'back_live' : 'live');

    const sp = Math.hypot(s.vel.x, s.vel.y, s.vel.z);
    $('k_alt').textContent = s.alt.toFixed(1) + ' km';
    $('k_ll').textContent = Math.abs(s.lat).toFixed(3) + '°' + (s.lat >= 0 ? 'N' : 'S') + '  ' + Math.abs(s.lon).toFixed(3) + '°' + (s.lon >= 0 ? 'E' : 'W');
    $('k_v').textContent = T('speed', sp.toFixed(3));
    const nu = trueAnomaly(s);
    $('e_nu').textContent = nu == null ? T('near_circ') : nu.toFixed(1) + '°';

    const lk = s.looks[STI], st = STATIONS[STI];
    if (lk) {
      $('k_el').textContent = lk.el.toFixed(1) + '°';
      $('k_el').className = 'big' + (lk.el >= MASK ? ' y' : '');
      $('k_az').textContent = T('azr', lk.az.toFixed(1), Math.round(lk.range).toLocaleString());
      $('k_st').textContent = stS(st);
      const e = Math.max(0, Math.min(90, lk.el));
      if (e <= 0) $('g_el').setAttribute('d', '');
      else { const th = Math.PI - e / 90 * Math.PI; $('g_el').setAttribute('d', 'M6 36 A26 26 0 0 1 ' + (32 + 26 * Math.cos(th)).toFixed(2) + ' ' + (36 - 26 * Math.sin(th)).toFixed(2)); }
    }
    const lit = sunlit(s.eci, d);
    $('k_sun').textContent = T(lit ? 'lit' : 'shadow');
    $('k_sun').className = 'big' + (lit ? ' y' : '');
    $('b_sun').textContent = T(lit ? 'lit_b' : 'shadow_b');
    const nx = SCAN && SCAN.evts.find(e => e.t > t && (e.k === 'sun' || e.k === 'shadow'));
    $('k_sun2').textContent = nx ? T(nx.k === 'sun' ? 'exit_at' : 'enter_at', fmtT(nx.t), dur(nx.t - t)) : T(EL.P > 600 ? 'hi_ecl' : lit ? 'no_enter' : 'no_exit');

    const age = (t - EL.epoch.getTime()) / 86400000;
    $('k_age').textContent = T('days', age.toFixed(1));
    $('k_age').className = 'big ' + (age < 3 ? 'g' : age < 7 ? 'o' : 'r');
    $('b_age').textContent = T('days', age.toFixed(1));

    // 過境倒數
    if (SCAN) {
      const inP = SCAN.passes.find(p => (p.aos == null || p.aos <= t) && (p.los == null || p.los > t));
      const nextP = SCAN.passes.find(p => p.aos != null && p.aos > t);
      if (inP && inP.aos == null && inP.los == null) {
        $('cdlbl').textContent = T('always'); $('cd').textContent = T('always_cd'); $('cd').className = 'in';
        $('cdsub').textContent = T('always_sub', stS(st), lk ? lk.el.toFixed(1) : '—');
      } else if (inP) {
        $('cdlbl').textContent = T('in_pass'); $('cd').className = 'in';
        $('cd').textContent = inP.los ? dur(inP.los - t) : T('gt24');
        $('cdsub').textContent = T('max_at', inP.max.toFixed(1), fmtT(inP.tmax));
      } else if (nextP) {
        $('cdlbl').textContent = T('next'); $('cd').className = '';
        $('cd').textContent = dur(nextP.aos - t);
        $('cdsub').textContent = T('next_sub', fmtDT(nextP.aos), nextP.max.toFixed(1));
      } else {
        $('cdlbl').textContent = T('next'); $('cd').className = ''; $('cd').textContent = '--:--:--';
        $('cdsub').textContent = T('no_pass', MASK);
      }
      const fut = SCAN.passes.filter(p => (p.los == null || p.los > t) && (p.aos == null || p.aos < t + 86400000));
      $('k_np').textContent = fut.length;
      $('k_mx').textContent = fut.length ? Math.max.apply(null, fut.map(p => p.max)).toFixed(0) + '°' : '—';
      const tot = fut.reduce((a, p) => a + ((p.los || t + 86400000) - Math.max(p.aos || t, t)), 0);
      $('k_tt').textContent = fut.length ? T('mins', Math.round(tot / 60000)) : '—';
      // 列表的過去／未來樣式
      document.querySelectorAll('#tab_pass .it,#tab_evt .it').forEach(el => el.classList.toggle('past', +el.dataset.end < t));
      if (wantScroll) { wantScroll = false; ['tab_pass', 'tab_evt'].forEach(scrollTab); }
    }
  }

  function renderLists() {
    if (!SCAN) return;
    const st = SCAN.st;
    $('tab_pass').innerHTML = SCAN.passes.length ? SCAN.passes.map(p => {
      const always = p.aos == null && p.los == null;
      return '<div class="it" data-end="' + (p.los || 9e15) + '"><span class="ic" style="background:' + (p.max >= 45 ? '#c9d65a' : '#7d8794') + '"></span><div class="m"><b>' +
        (always ? T('always') : (p.aos ? fmtDT(p.aos) : T('up_now')) + ' → ' + (p.los ? fmtT(p.los) : '…')) + '</b><span>' + esc(stS(st)) +
        (p.aos && p.los ? SEP() + mmss(p.los - p.aos) : '') + '</span></div><div class="r">' + T('max') + '<br><b style="color:#f0f3f6">' + p.max.toFixed(1) + '°</b></div></div>';
    }).join('') + '<div class="empty">' + T('list_note', MASK) + '</div>'
      : '<div class="empty">' + T('no_pass_st', esc(stS(st)), MASK) + '</div>';
    const K = { aos: [T('k_aos'), '#c9d65a'], max: [T('k_max'), '#f0f3f6'], los: [T('k_los'), '#7d8794'], sun: [T('k_sun'), '#f2a73b'],
      shadow: [T('k_shadow'), '#3b4452'], asc: [T('k_asc'), '#4fd1ff'], desc: [T('k_desc'), '#2f6f8a'] };
    $('tab_evt').innerHTML = SCAN.evts.length ? SCAN.evts.map(e => {
      const k = K[e.k];
      const sub = e.p ? esc(stS(st)) + SEP() + T('elev', e.k === 'max' ? e.p.max.toFixed(1) : MASK) : (e.k === 'asc' || e.k === 'desc' ? T('lon', stateAt(new Date(e.t)).lon.toFixed(1)) : T('cyl'));
      return '<div class="it" data-end="' + e.t + '"><span class="ic" style="background:' + k[1] + '"></span><div class="m"><b>' + k[0] + '</b><span>' + sub + '</span></div><div class="r">' + fmtDT(e.t) + '</div></div>';
    }).join('') : '<div class="empty">' + T('no_evt') + '</div>';
    wantScroll = true;
  }

  // 清單捲到第一筆尚未結束的項目（隱藏的分頁量不到位置，切換分頁時再捲一次）
  function scrollTab(k) {
    const box = $(k), el = box.querySelector('.it:not(.past)');
    if (el && box.offsetParent) box.scrollTop = Math.max(0, el.offsetTop - box.offsetTop - 4);
  }

  function renderConj() {
    const box = $('tab_conj');
    if (CONJ_ERR) { box.innerHTML = '<div class="empty">' + T('cj_fail', esc(CONJ_ERR)) + '</div>'; $('k_cj').textContent = '—'; return; }
    if (!CONJ) { box.innerHTML = '<div class="empty">' + T('cj_wait') + '</div>'; $('k_cj').textContent = '…'; return; }
    if (!SAT) return;
    const id = SAT.norad_id;
    const mine = (CONJ.pairs || []).filter(p => p.primary_norad === id || p.secondary_norad === id).map(p => {
      const a = p.primary_norad === id;
      return { norad: a ? p.secondary_norad : p.primary_norad, name: a ? p.secondary_name : p.primary_name, purpose: a ? p.secondary_purpose : p.primary_purpose, miss: p.miss_km, pc: p.Pc_str, risk: p.risk_level };
    });
    const RC = { RED: '#ff3b30', AMBER: '#f2a73b', GREEN: '#3fb950' };
    $('k_cj').textContent = mine.length;
    $('k_cj').className = 'big' + (mine.some(m => m.risk === 'RED') ? ' r' : mine.length ? ' o' : '');
    $('k_cj2').textContent = T('cj_sub', CONJ.threshold_km);
    box.innerHTML = (mine.length ? mine.map(m => '<div class="it click" data-n="' + m.norad + '"><span class="ic" style="background:' + (RC[m.risk] || '#7d8794') + '"></span><div class="m"><b>' +
      esc(m.name) + '</b><span>' + [m.norad, esc(V(m.purpose) || ''), 'Pc ' + esc(m.pc)].join(SEP()) + '</span></div><div class="r"><b style="color:#f0f3f6">' + m.miss.toFixed(2) + ' km</b><br>›</div></div>').join('')
      : '<div class="empty">' + T('cj_none', CONJ.threshold_km) + '</div>') +
      '<div class="empty">' + T('cj_note', CONJ.max_pairs || '', CONJ.count) + '</div>';
    box.querySelectorAll('.it.click').forEach(el => el.onclick = () => load(+el.dataset.n));
  }

  function renderLeft() {
    const s = SAT, e = EL;
    $('sname').innerHTML = esc(s.name) + '<small>' + s.norad_id + '</small>';
    $('chipn').textContent = s.name;
    const red = s.country === '中國';
    $('flag').textContent = V(s.country) || T('unknown');
    $('flag').className = red ? 'red' : 'gray';
    $('e_epoch').textContent = e.epoch.toISOString().slice(0, 16).replace('T', ' ') + 'Z';
    $('e_type').textContent = I18N['ty_' + e.type] ? T('ty_' + e.type) : e.type;
    $('e_n').textContent = e.n.toFixed(4);
    $('e_e').textContent = e.e.toFixed(4);
    $('e_i').textContent = e.i.toFixed(2) + '°';
    $('e_raan').textContent = e.raan.toFixed(1) + '°';
    $('e_w').textContent = e.w.toFixed(1) + '°';
    $('e_p').textContent = T('mins', e.P.toFixed(1));
    $('e_pa').textContent = Math.round(e.per) + '／' + Math.round(e.apo) + ' km';
    $('b_pur').textContent = V(s.purpose) || '—';
    $('b_era').textContent = V(s.era) || '—';
    $('b_con').textContent = V(s.constellation) || '—';
    $('tle').textContent = s.line1 + '\n' + s.line2;
    $('lk_track').href = '/track?norad=' + s.norad_id;
    $('lk_orbit').href = '/orbit?norad=' + s.norad_id;
    document.title = T('title_sat', s.name);
  }

  // 鄰近衛星：同星座（有星座時）或同國別的酬載
  function loadNeighbors() {
    nbrPts.removeAll(); NBR = [];
    const s = SAT, q = s.constellation && s.constellation !== '—' ? 'ftype=constellation&fval=' + encodeURIComponent(s.constellation)
      : 'ftype=country&fval=' + encodeURIComponent(s.country || '') + '&payload_only=1';
    const id = s.norad_id;
    fetch('/api/tles?' + q).then(r => r.json()).then(j => {
      if (!SAT || SAT.norad_id !== id) return;
      const c = (s.country === '中國' ? Cesium.Color.fromCssColorString('#ff7b72') : Cesium.Color.fromCssColorString('#8fb8d8')).withAlpha(0.75);
      (j.satellites || []).filter(x => x.norad_id !== id).slice(0, NBR_MAX).forEach(x => {
        let rec; try { rec = satellite.twoline2satrec(x.line1, x.line2); } catch (e) { return; }
        NBR.push({ rec, pt: nbrPts.add({ position: Cesium.Cartesian3.ZERO, pixelSize: 3.5, color: c, show: false, id: { norad: x.norad_id, name: x.name } }) });
      });
      lastNbr = 0;
    }).catch(() => {});
  }

  async function load(id) {
    id = +id;
    if (!id) return;
    $('load').style.display = 'flex'; $('load').textContent = T('ld', id);
    let j;
    try {
      const r = await fetch('/api/sat_tle?norad_id=' + id);
      j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error || r.status);
    } catch (e) { $('load').innerHTML = T('ld_fail', id, esc(e.message)); setTimeout(() => { $('load').style.display = 'none'; }, 3500); return; }
    const rec = satellite.twoline2satrec(j.line1, j.line2);
    if (!stateAt(clockDate(), rec)) { $('load').textContent = T('sgp4_fail', j.name); setTimeout(() => { $('load').style.display = 'none'; }, 3500); return; }
    SAT = j; REC = rec; EL = parseTle(j.line1, j.line2);
    history.replaceState(null, '', '/tracker?norad=' + id);
    viewer.trackedEntity = undefined; $('b_lock').classList.remove('on');
    renderLeft();
    const t = clockDate().getTime();
    rebuildOrbit(t);
    SCAN = scan(t - 2 * 3600000);
    renderLists(); renderConj(); loadNeighbors();
    tick();
    flyEarth(1.6);
    $('load').style.display = 'none';
  }

  function flyEarth(duration) {
    if (!CUR) return;
    const h = Math.max(1.6e7, CUR.alt * 1000 * 2.6 + 1.2e7);
    viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(CUR.lon, CUR.lat, h), duration: duration == null ? 1.2 : duration });
  }

  function initUi() {
    // 搜尋
    let timer = null, results = [];
    const q = $('q'), box = $('qres');
    q.addEventListener('input', () => {
      clearTimeout(timer);
      const v = q.value.trim();
      if (v.length < 2) { box.style.display = 'none'; return; }
      timer = setTimeout(() => fetch('/api/search?q=' + encodeURIComponent(v)).then(r => r.json()).then(j => {
        results = j.results || [];
        box.innerHTML = results.length ? results.map(r => '<div data-n="' + r.norad_id + '"><span class="n">' + r.norad_id + '</span><span>' + esc(r.name) + '</span><span class="c" style="color:' + (r.country === '中國' ? '#ff3b30' : '') + '">' + esc(V(r.country) || '') + '</span></div>').join('')
          : '<div style="cursor:default;color:#7d8794">' + T('no_match') + '</div>';
        box.style.display = 'block';
        box.querySelectorAll('div[data-n]').forEach(el => el.onclick = () => { box.style.display = 'none'; q.value = ''; load(+el.dataset.n); });
      }).catch(() => {}), 250);
    });
    q.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const v = q.value.trim();
      const n = /^\d+$/.test(v) ? +v : results[0] && results[0].norad_id;
      if (n) { box.style.display = 'none'; q.value = ''; load(n); }
    });
    document.addEventListener('click', e => { if (!$('srch').contains(e.target)) box.style.display = 'none'; });
    // 時間
    document.querySelectorAll('#mode button').forEach(b => b.onclick = () => {
      const m = +b.dataset.m;
      if (m === 1) viewer.clock.currentTime = Cesium.JulianDate.now();
      viewer.clock.multiplier = m;
    });
    // 分頁
    document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
      document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
      ['pass', 'evt', 'conj'].forEach(k => { $('tab_' + k).style.display = k === b.dataset.t ? '' : 'none'; });
      scrollTab('tab_' + b.dataset.t);
    });
    $('stsel').onchange = () => { STI = +$('stsel').value; if (REC) { SCAN = scan(clockDate().getTime() - 2 * 3600000); renderLists(); } };
    // 鏡頭
    $('b_lock').onclick = () => {
      const on = viewer.trackedEntity !== satEnt;
      viewer.trackedEntity = on ? satEnt : undefined;
      $('b_lock').classList.toggle('on', on);
    };
    $('b_earth').onclick = () => { viewer.trackedEntity = undefined; $('b_lock').classList.remove('on'); flyEarth(); };
    $('b_tw').onclick = () => { viewer.trackedEntity = undefined; $('b_lock').classList.remove('on'); viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(121, 23.7, 9e6), duration: 1.2 }); };
    document.querySelectorAll('#lang button').forEach(b => b.onclick = () => setLang(b.dataset.l));
    applyLang();
  }

  // 套用語言到靜態文字（data-i18n／data-i18n-title／data-i18n-ph）
  function applyLang() {
    document.documentElement.lang = LANG === 'en' ? 'en' : 'zh-TW';
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = T(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = T(el.dataset.i18nTitle); });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = T(el.dataset.i18nPh); });
    document.querySelectorAll('#mode button[data-m]').forEach(b => { if (b.dataset.m !== '1') b.title = T('ff_t', b.dataset.m); });
    document.querySelectorAll('#lang button').forEach(b => b.classList.toggle('on', b.dataset.l === LANG));
    $('stlbl').textContent = T('st_lbl', MASK);
    if (!SAT) document.title = T('title');
  }
  function setLang(l) {
    LANG = l === 'en' ? 'en' : 'zh';
    try { localStorage.setItem(LANG_KEY, LANG); } catch (e) { /* 私密模式 */ }
    applyLang();
    if (STATIONS.length) fillStations();
    if (SAT) { renderLeft(); renderLists(); renderConj(); }
    if (CUR) ui(clockDate(), CUR);
  }
  function fillStations() {
    $('stsel').innerHTML = STATIONS.map((s, i) => '<option value="' + i + '"' + (i === STI ? ' selected' : '') + '>' + esc(stN(s)) + '</option>').join('');
  }

  async function main() {
    initViewer();
    initUi();
    try {
      const c = await fetch('/api/mission/config').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
      STATIONS = (c.stations || []).map(s => {
        const d = DEFAULT_STATIONS.find(x => x.id === s.id);          // 同 id 的預設站沿用英文名
        return Object.assign({}, s, { short: s.name.replace(/（.*?）/g, '').replace(/^國立中央大學\s*/, '中大 ').trim() },
          d && s.name === d.name ? { name_en: d.name_en, short_en: d.short_en } : {});
      });
    } catch (e) { /* 沒有任務規劃設定 */ }
    if (!STATIONS.length) STATIONS = DEFAULT_STATIONS.slice();
    fillStations();
    stationEntities();
    renderConj();
    fetch('/api/conjunctions?threshold_km=50&max_pairs=2000').then(r => r.json()).then(j => { if (j.error) throw new Error(j.error); CONJ = j; renderConj(); })
      .catch(e => { CONJ_ERR = e.message; renderConj(); });
    const p = new URLSearchParams(location.search);
    await load(p.get('norad') || p.get('id') || 25544);
    if (!SAT) { $('load').style.display = 'flex'; $('load').textContent = T('pick'); setTimeout(() => { $('load').style.display = 'none'; }, 2500); }
  }
  if (window.Cesium) main();
  else if (typeof window.loadCesium === 'function') window.loadCesium(main, () => { $('load').textContent = T('cesium_fail'); });
})();
