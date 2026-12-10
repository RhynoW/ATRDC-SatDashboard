/* 過頂預報頁（線上版，api/forecast.py）：群組、更名、常用中心點存在瀏覽器（satadmin_store.js），隨請求送到伺服器，伺服器不保存 */
(function () {
  'use strict';
  var JOB = null, TIMER = null, S = window.SAStore;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function msg(id, t, ok) { var el = $(id); el.textContent = t || ''; el.className = 'msg ' + (ok ? 'ok' : 'bad'); }
  function api(method, url, body) {
    var o = { method: method, headers: {} };
    if (body !== undefined) { o.body = JSON.stringify(body); o.headers['Content-Type'] = 'application/json'; }
    return fetch(url, o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; });
    });
  }
  function tzh() { return parseFloat($('tz').value); }
  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(new Date(iso).getTime() + tzh() * 3600000);
    return d.toISOString().replace('T', ' ').slice(5, 19);
  }

  // ── 中心點 ──
  function siteRow(s) {
    var tr = document.createElement('tr');
    tr.innerHTML = '<td><input class="s-name" style="width:130px"/></td><td><input class="s-lat" type="number" step="0.0001" style="width:100px"/></td>' +
      '<td><input class="s-lon" type="number" step="0.0001" style="width:100px"/></td><td><input class="s-alt" type="number" step="1" style="width:80px"/></td>' +
      '<td><input class="s-r" type="number" min="0" max="3000" step="1" style="width:80px"/></td><td><input class="s-note" style="width:160px"/></td>' +
      '<td><button class="dan">刪除</button></td>';
    tr.querySelector('.s-name').value = s.name || '';
    tr.querySelector('.s-lat').value = s.lat != null ? s.lat : '';
    tr.querySelector('.s-lon').value = s.lon != null ? s.lon : '';
    tr.querySelector('.s-alt').value = s.alt_m || 0;
    tr.querySelector('.s-r').value = s.radius_km || 0;
    tr.querySelector('.s-note').value = s.note || '';
    tr.querySelector('button').onclick = function () { tr.remove(); };
    document.querySelector('#sites tbody').appendChild(tr);
  }
  function sites() {
    return Array.prototype.map.call(document.querySelectorAll('#sites tbody tr'), function (tr) {
      var g = function (c) { return tr.querySelector(c).value; };
      return { name: g('.s-name').trim(), lat: parseFloat(g('.s-lat')), lon: parseFloat(g('.s-lon')), alt_m: parseFloat(g('.s-alt')) || 0, radius_km: parseFloat(g('.s-r')) || 0, note: g('.s-note') };
    });
  }
  function addSite() { siteRow({ name: '', lat: '', lon: '', alt_m: 0, radius_km: 0 }); }
  function saveSites() {
    var s = sites();
    if (s.some(function (x) { return !x.name || isNaN(x.lat) || isNaN(x.lon); })) { msg('site-msg', '每個中心點都需要名稱與經緯度'); return; }
    upsertPois(s).then(function (r) {
      msg('site-msg', '已寫入地面 POI（本瀏覽器）：更新 ' + r.updated + ' 個、新增 ' + r.added + ' 個' + (r.errors.length ? '；失敗：' + r.errors.join('；') : '。在地球儀勾選「📍 地面 POI」圖層即可看到（地球儀已開啟時，切回該分頁會自動更新）'), !r.errors.length);
      return loadPois();
    });
  }
  /* 依名稱寫回地面 POI：同名更新座標／半徑／備註並保留類型，新名稱新增為關注地點 */
  function upsertPois(list) {
    var B = window.OBS_BACKEND, res = { updated: 0, added: 0, errors: [] };
    return B.load().then(function (d) {
      return list.reduce(function (p, s) {
        return p.then(function () {
          var old = d.pois.find(function (x) { return String(x.name).toUpperCase() === s.name.toUpperCase(); });
          if (old) return B.update('pois', old.id, Object.assign({}, old, { name: s.name, lat: s.lat, lon: s.lon, alt_m: s.alt_m, radius_km: s.radius_km, note: s.note }))
            .then(function () { res.updated++; }, function (e) { res.errors.push(s.name + '：' + e.message); });
          return B.add('pois', [Object.assign({ kind: 'site' }, s)]).then(function (r) { if (r.added) res.added++; else res.errors.push(s.name + '：' + r.errors.map(function (e) { return e.msg; }).join('；')); });
        });
      }, Promise.resolve());
    }).then(function () { return res; });
  }
  function loadPois() { return window.OBS_BACKEND.load().then(function (d) { POIS = d.pois || []; fillPoiSel(); return POIS; }); }

  // ── 從地面 POI 加入（與「觀測與身分驗證」共用同一份 POI 清單）──
  var POIS = [];
  function fillPoiSel() {
    var sel = $('poi-sel'); if (!sel) return;
    sel.innerHTML = POIS.length ? POIS.map(function (p, i) { return '<option value="' + i + '">' + esc(p.name) + '（' + (p.kind === 'site' ? '關注地點' : '觀測站') + (p.radius_km ? '・' + p.radius_km + ' km' : '') + '）</option>'; }).join('')
      : '<option value="">（尚無地面 POI）</option>';
  }
  function addPoi() {
    var p = POIS[+$('poi-sel').value]; if (!p) return;
    var dup = sites().some(function (s) { return s.name.toUpperCase() === String(p.name).toUpperCase(); });
    if (dup) { msg('site-msg', '「' + p.name + '」已在中心點清單中'); return; }
    siteRow({ name: p.name, lat: p.lat, lon: p.lon, alt_m: p.alt_m || 0, radius_km: p.radius_km || 0, note: p.note || '' });
  }


  // ── 群組 ──
  var SENS = { optical: '光學', radar: '雷達', sigint: '電子偵察', other: '其他' };
  function loadGroups() {
    var gs = S.data().groups.map(function (g) { return { id: g.id, name: g.name, path: S.path(g.id), count_total: S.allMembers(g.id).length, eff_sensor: S.effSensor(g.id), eff_look_deg: S.effLook(g.id) }; })
      .sort(function (a, b) { return a.path.localeCompare(b.path, 'zh-Hant'); });
    $('groups').innerHTML = gs.length ? gs.map(function (g) {
      var depth = (g.path.match(/ \/ /g) || []).length;
      return '<label style="padding-left:' + (depth * 18) + 'px"><input type="checkbox" class="g-chk" value="' + g.id + '"/> ' + esc(g.name) +
        ' <span class="muted">（' + g.count_total + ' 顆' + (g.eff_sensor ? '・' + (SENS[g.eff_sensor] || g.eff_sensor) : '') + (g.eff_look_deg != null ? '・偵照 ' + g.eff_look_deg + '°' : '') + '）</span></label>';
    }).join('') + '<div class="muted" style="margin-top:4px">勾選上層群組即包含所有子群組。</div>' :
      '尚無群組，可到「衛星管理」建立，或直接在下方輸入 NORAD ID。';
  }
  /* 勾選的群組（含子群組）→ 衛星清單，每顆帶直屬群組的路徑、感測器、偵照角度 */
  function selectedSats(groups) {
    var out = {}, list = [];
    groups.forEach(function (gid) {
      S.descendants(gid).forEach(function (sub) {
        var g = S.group(sub); if (!g) return;
        g.members.forEach(function (n) {
          if (out[n]) return;
          out[n] = 1; list.push({ norad: n, group: S.path(sub), sensor: S.effSensor(sub), look_deg: S.effLook(sub) });
        });
      });
    });
    return list;
  }


  // 衛星屬性存在這個瀏覽器（localStorage），計算時隨請求送出，伺服器不保存
  var ATTR_KEY = 'atrdc_sat_attrs_v1';
  var ATTRB = {
    load: function () {
      var v = [];
      try { v = JSON.parse(localStorage.getItem(ATTR_KEY) || '[]'); } catch (e) { v = []; }
      if (!Array.isArray(v)) v = [];
      var nm = S.data().names || {};
      return Promise.resolve(v.map(function (a) { return Object.assign({}, a, { name: nm[a.norad] ? nm[a.norad].name : '' }); }));
    },
    save: function (rows) {
      try { localStorage.setItem(ATTR_KEY, JSON.stringify(rows)); } catch (e) { return Promise.reject(new Error('瀏覽器無法儲存（可能是私密瀏覽模式）')); }
      return Promise.resolve(rows.length);
    }
  };

  // ── 衛星屬性（簡要版輸出用：衛星隸屬、解析度；兩版共用，儲存方式見 ATTRB）──
  function attrRow(a) {
    var tr = document.createElement('tr');
    tr.innerHTML = '<td><input class="a-norad" type="number" min="1" style="width:90px"/></td><td class="a-name muted"></td>' +
      '<td><input class="a-own" style="width:100px"/></td><td><input class="a-res" style="width:140px"/></td><td><input class="a-note" style="width:200px"/></td>' +
      '<td><button class="dan">刪除</button></td>';
    tr.querySelector('.a-norad').value = a.norad || '';
    tr.querySelector('.a-name').textContent = a.name || '';
    tr.querySelector('.a-own').value = a.owner || '';
    tr.querySelector('.a-own').placeholder = a.default_owner || '依 SATCAT';
    tr.querySelector('.a-res').value = a.resolution || '';
    tr.querySelector('.a-note').value = a.note || '';
    tr.querySelector('button').onclick = function () { tr.remove(); };
    document.querySelector('#attrs tbody').appendChild(tr);
  }
  function attrsFromTable() {
    return Array.prototype.map.call(document.querySelectorAll('#attrs tbody tr'), function (tr) {
      var g = function (c) { return tr.querySelector(c).value.trim(); };
      return { norad: parseInt(g('.a-norad'), 10) || 0, owner: g('.a-own'), resolution: g('.a-res'), note: g('.a-note'), name: tr.querySelector('.a-name').textContent };
    }).filter(function (a) { return a.norad > 0 && (a.owner || a.resolution || a.note); });
  }
  var ATTRS = [];
  function loadAttrs() {
    return ATTRB.load().then(function (rows) {
      ATTRS = rows || [];
      document.querySelector('#attrs tbody').innerHTML = '';
      ATTRS.forEach(attrRow);
      $('attr-count').textContent = ATTRS.length ? '（' + ATTRS.length + ' 筆）' : '';
    }).catch(function (e) { msg('attr-msg', e.message); });
  }
  function saveAttrs() {
    var rows = attrsFromTable(), seen = {}, dup = [];
    rows.forEach(function (a) { if (seen[a.norad]) dup.push(a.norad); seen[a.norad] = 1; });
    if (dup.length) { msg('attr-msg', 'NORAD 重複：' + dup.join(', ')); return; }
    ATTRB.save(rows.map(function (a) { return { norad: a.norad, owner: a.owner, resolution: a.resolution, note: a.note }; }))
      .then(function (n) { msg('attr-msg', '已儲存 ' + n + ' 筆', true); return loadAttrs(); })
      .catch(function (e) { msg('attr-msg', e.message); });
  }
  function addAttr() { attrRow({}); }
  function parseCsv(text) {
    var rows = [], row = [], f = '', q = false, i, c;
    text = text.replace(/^\uFEFF/, '');
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim(); }); });
  }
  function readTextAuto(f) {  // Excel 預設「CSV（逗號分隔）」在中文 Windows 是 Big5：非合法 UTF-8 就改用 Big5 解碼
    return f.arrayBuffer().then(function (b) {
      try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('big5').decode(b); }
    });
  }
  function importAttrs(inp) {
    var file = inp.files && inp.files[0]; if (!file) return;
    readTextAuto(file).then(function (text) {
      var rows = parseCsv(text); inp.value = '';
      if (!rows.length) { msg('attr-msg', '檔案是空的'); return; }
      var h = rows[0].map(function (x) { return x.trim().toUpperCase(); });
      var col = function (keys) { return h.findIndex(function (x) { return keys.some(function (k) { return x.indexOf(k) >= 0; }); }); };
      var cn = col(['NORAD']), co = col(['隸屬']), cr = col(['解析度', 'RESOLUTION']), ce = col(['備註', 'NOTE']);
      if (cn < 0) { msg('attr-msg', '找不到 NORAD 欄（第一列需為欄名：NORAD,名稱,衛星隸屬,解析度,備註）'); return; }
      var cur = {}, upd = 0, add = 0, bad = 0;
      document.querySelectorAll('#attrs tbody tr').forEach(function (tr) { var n = parseInt(tr.querySelector('.a-norad').value, 10); if (n) cur[n] = tr; });
      rows.slice(1).forEach(function (r) {
        var n = parseInt(String(r[cn] || '').trim(), 10);
        if (!(n > 0)) { bad++; return; }
        var v = { owner: co >= 0 ? (r[co] || '').trim() : null, resolution: cr >= 0 ? (r[cr] || '').trim() : null, note: ce >= 0 ? (r[ce] || '').trim() : null };
        var tr = cur[n];
        if (tr) {
          if (v.owner !== null) tr.querySelector('.a-own').value = v.owner;
          if (v.resolution !== null) tr.querySelector('.a-res').value = v.resolution;
          if (v.note !== null) tr.querySelector('.a-note').value = v.note;
          upd++;
        } else {
          attrRow({ norad: n, owner: v.owner || '', resolution: v.resolution || '', note: v.note || '' });
          cur[n] = document.querySelector('#attrs tbody tr:last-child'); add++;
        }
      });
      $('attr-card').open = true;
      msg('attr-msg', '已匯入：更新 ' + upd + ' 筆、新增 ' + add + ' 筆' + (bad ? '、略過 ' + bad + ' 列（NORAD 不正確）' : '') + '；請按「儲存屬性表」', true);
    });
  }
  function exportAttrs() {
    var q = function (s) { s = String(s == null ? '' : s); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    var lines = ['NORAD,名稱,衛星隸屬,解析度,備註'].concat(attrsFromTable().map(function (a) { return [a.norad, a.name, a.owner, a.resolution, a.note].map(q).join(','); }));
    var url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' }));
    var el = document.createElement('a'); el.href = url; el.download = 'sat_attrs.csv'; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function attrsBody() {
    var o = {}; ATTRS.forEach(function (a) { o[a.norad] = { owner: a.owner || '', resolution: a.resolution || '' }; }); return o;
  }

  // ── 預報期間：開始／結束日期＋24 小時制時間（依所選時區）──
  var MAX_DAYS = 62;
  function hhmm(v) {
    v = String(v || '').trim().replace('：', ':');
    if (!v) return 0;
    var m = /^(\d{1,2}):?(\d{2})$/.exec(v);
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return +m[1] * 60 + +m[2];
  }
  // 日期欄＋時間欄 → UTC 毫秒；日期空白回傳 undefined，時間格式錯誤回傳 null
  function localMs(dId, tId) {
    var d = $(dId).value;
    if (!d) return undefined;
    var mins = hhmm($(tId).value);
    if (mins == null) return null;
    return Date.parse(d + 'T00:00:00Z') + mins * 60000 - tzh() * 3600000;
  }
  function dateInTz(ms) { return new Date(ms + tzh() * 3600000).toISOString().slice(0, 10); }
  function period() {
    var st = localMs('start-d', 'start-t'), en = localMs('end-d', 'end-t');
    if (st === null) return { err: '開始時間格式錯誤，請用 24 小時制 HH:MM（例：08:00）' };
    if (en === null) return { err: '結束時間格式錯誤，請用 24 小時制 HH:MM（例：23:30）' };
    if (en === undefined) return { err: '請選擇結束日期' };
    if (st === undefined) st = Date.now();
    var days = (en - st) / 86400000;
    if (!(days > 0)) return { err: '結束時間必須晚於開始時間' + ($('start-d').value ? '' : '（開始＝現在）') };
    if (days > MAX_DAYS + 1e-9) return { err: '預報期間最長 ' + MAX_DAYS + ' 天（目前 ' + days.toFixed(1) + ' 天）' };
    return { start: st, days: Math.round(days * 10000) / 10000 };
  }
  function showSpan() {
    var p = period();
    msg('span-info', p.err ? p.err : '共 ' + (Math.round(p.days * 10) / 10) + ' 天', !p.err);
  }
  function initPeriod() {
    $('end-d').value = dateInTz(Date.now() + 31 * 86400000);
    ['start-d', 'start-t', 'end-d', 'end-t', 'tz'].forEach(function (id) { $(id).addEventListener('change', showSpan); });
    Array.prototype.forEach.call(document.querySelectorAll('.hhmm'), function (el) {
      el.addEventListener('blur', function () {   // 0830、8:30 → 08:30
        var m = hhmm(el.value);
        if (m != null && el.value.trim()) el.value = ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2);
      });
    });
    showSpan();
  }

  // ── 執行 ──
  function setLook(v) { $('look').value = v; }
  function run() {
    var s0 = sites();
    if (s0.some(function (x) { return !x.name || isNaN(x.lat) || isNaN(x.lon); })) { msg('run-msg', '每個中心點都需要名稱與經緯度'); return; }
    var s = s0.concat(AREAS.used());
    if (!s.length) { msg('run-msg', '請至少設定一個中心點，或勾選一個自訂範圍'); return; }
    if (s.length > 30) { msg('run-msg', '中心點加自訂範圍最多 30 個（目前 ' + s.length + ' 個）'); return; }
    var seen = {}, dup = s.filter(function (x) { var k = x.name.toUpperCase(); if (seen[k]) return true; seen[k] = 1; return false; })[0];
    if (dup) { msg('run-msg', '名稱重複：「' + dup.name + '」（中心點與自訂範圍的名稱需各不相同）'); return; }
    var groups = Array.prototype.map.call(document.querySelectorAll('.g-chk:checked'), function (c) { return c.value; });
    var norads = ($('norads').value.match(/\d+/g) || []).map(Number);
    var sp = period();
    if (sp.err) { msg('run-msg', sp.err); return; }
    var start = new Date(sp.start).toISOString().replace(/\.\d{3}Z$/, 'Z');
    var names = {}; Object.keys(S.data().names).forEach(function (k) { names[k] = S.data().names[k].name; });
    var body = { sites: s, sats: selectedSats(groups), names: names, norads: norads, start: start, days: sp.days, mask_deg: parseFloat($('mask').value),
      look_deg: parseFloat($('look').value), look_override: $('look-ov').checked, only_coverable: $('only-cov').checked, daylight: $('daylight').value,
      sun_min_deg: parseFloat($('sunmin').value) || 0, tz_hours: tzh(), error_estimate: $('err').checked, history_days: parseFloat($('hist').value) || 60 , attrs: attrsBody() };
    $('run').disabled = true; msg('run-msg', '已送出…', true); $('prog').style.width = '0';
    api('POST', '/api/forecast/run', body).then(function (j) { JOB = j.job_id; poll(); })
      .catch(function (e) { msg('run-msg', e.message); $('run').disabled = false; });
  }
  function poll() {
    clearTimeout(TIMER);
    api('GET', '/api/forecast/jobs/' + JOB).then(function (j) {
      $('prog').style.width = (j.total ? Math.round(100 * j.done / j.total) : 0) + '%';
      $('stage').textContent = j.stage + '（' + j.done + ' / ' + j.total + ' 顆）';
      if (j.state === 'running') { TIMER = setTimeout(poll, 800); return; }
      $('run').disabled = false;
      if (j.state === 'error') { msg('run-msg', j.error); return; }
      msg('run-msg', '完成', true); $('stage').textContent = '';
      show(j);
    }).catch(function (e) { msg('run-msg', e.message); $('run').disabled = false; });
  }
  // 簡要版選項：種類篩選（A、B 都套用）、B 只輸出 4 欄；選擇記在瀏覽器
  var BRIEF_BASE = '', BRIEF_KEY = 'fc_brief_opt';
  function briefOpt() {
    var types = [].slice.call(document.querySelectorAll('.bo-type')).filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
    return { compact: $('bo-compact').checked, types: types, all: types.length === document.querySelectorAll('.bo-type').length };
  }
  function briefLinks() {
    var o = briefOpt(), q = [];
    if (!o.all) q.push('types=' + encodeURIComponent(o.types.join(',')));
    var qa = q.length ? '?' + q.join('&') : '';
    if (o.compact) q.push('compact=1');
    var qb = q.length ? '?' + q.join('&') : '';
    if (BRIEF_BASE) { $('dl-brief-a').href = BRIEF_BASE + 'brief_a.csv' + qa; $('dl-brief-b').href = BRIEF_BASE + 'brief_b.csv' + qb; }
    try { localStorage.setItem(BRIEF_KEY, JSON.stringify({ compact: o.compact, types: o.types })); } catch (e) { }
  }
  function initBrief() {
    try {
      var o = JSON.parse(localStorage.getItem(BRIEF_KEY) || 'null');
      if (o) {
        $('bo-compact').checked = !!o.compact;
        document.querySelectorAll('.bo-type').forEach(function (c) { c.checked = (o.types || []).indexOf(c.value) >= 0; });
      }
    } catch (e) { }
    document.querySelectorAll('#brief-opt input').forEach(function (c) { c.addEventListener('change', briefLinks); });
  }
  // 資料新鮮度：每顆衛星的 TLE 曆元（UTC）與分析當下的資料年齡
  var FRESH_CLS = { '新鮮': 'yes', '尚可': '', '偏舊': 'warn', '過期': 'bad', '無法判讀': 'bad' };
  function utcMs(iso) { return iso ? String(iso).replace('T', ' ').replace('Z', '').replace(/(\.\d{3})\d*/, '$1') : ''; }
  function epMs(iso) { var t = utcMs(iso); return t && t.indexOf('.') < 0 ? t + '.000' : t; }
  function age(h) { return h == null ? '' : h < 48 ? h.toFixed(1) + ' 小時' : (h / 24).toFixed(2) + ' 天'; }
  function freshBox(fs, rows) {
    if (!fs) { $('freshbox').innerHTML = ''; return; }
    var cnt = (fs.counts || []).filter(function (c) { return c.n; }).map(function (c) {
      return '<span class="' + (FRESH_CLS[c.level] || '') + '">' + esc(c.level) + ' ' + c.n + '</span>';
    }).join('・');
    var o = fs.oldest;
    $('freshbox').innerHTML = '<details style="margin:8px 0"><summary style="cursor:pointer"><b>資料新鮮度</b>（分析時間 ' + esc(utcMs(fs.analyzed)) + ' UTC）：' + cnt +
      (o ? '<span class="muted">　最舊：' + esc(o.name) + '（' + o.norad_id + '）TLE ' + esc(epMs(o.tle_epoch)) + ' UTC，' + age(o.age_h) + '前</span>' : '') +
      (isFinite(fs.max_lead_end_d) && fs.max_lead_end_d != null ? '<span class="muted">　最長外推 ' + fs.max_lead_end_d + ' 天</span>' : '') + '</summary>' +
      '<div class="muted" style="margin:6px 0">新鮮度依分析當下的資料年齡分級：≤1 天新鮮、≤3 天尚可、≤7 天偏舊、&gt;7 天過期。資料越舊、預報越遠，過頂時間誤差越大。</div>' +
      '<div class="tw" style="max-height:320px"><table><thead><tr><th>NORAD</th><th>名稱</th><th>群組</th><th>TLE 曆元（UTC）</th><th>資料年齡</th><th>新鮮度</th><th>預報結束距曆元</th><th>過頂筆數</th><th>結束時預估誤差 s</th></tr></thead><tbody>' +
      rows.map(function (f) {
        return '<tr><td class="num">' + f.norad_id + '</td><td>' + esc(f.name) + '</td><td>' + esc(f.group) + '</td><td class="mono">' + esc(epMs(f.tle_epoch)) + '</td><td class="num">' + age(f.age_h) +
          '</td><td class="' + (FRESH_CLS[f.level] || '') + '">' + esc(f.level) + '</td><td class="num">' + (f.lead_end_d != null ? f.lead_end_d + ' 天' : '') + '</td><td class="num">' + f.passes +
          '</td><td class="num">' + (f.est_err_end_s != null ? '±' + f.est_err_end_s : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></details>';
  }
  function show(j) {
    var s = j.summary;
    $('result').style.display = '';
    var base = '/api/forecast/jobs/' + j.id + '/';
    $('dl-passes').href = base + 'passes.csv'; $('dl-sun').href = base + 'sun.csv'; $('dl-err').href = base + 'errors.csv'; $('dl-fresh').href = base + 'freshness.csv';
    BRIEF_BASE = base; briefLinks();
    $('sum').innerHTML = '期間 ' + esc(fmt(s.start)) + ' ～ ' + esc(fmt(s.end)) + '（' + s.days + ' 天）・' + s.sats + ' 顆衛星・' + s.sites + ' 個中心點・共 <b>' + s.passes.toLocaleString() + '</b> 筆過頂' +
      (s.not_in_catalog.length ? '<div class="muted">不在目前目錄、未計算：' + s.not_in_catalog.join(', ') + '</div>' : '') +
      '<table style="width:auto;margin-top:8px"><thead><tr><th>中心點</th><th>過頂</th><th>可偵照</th><th>日照</th></tr></thead><tbody>' +
      s.per_site.map(function (p) { return '<tr><td>' + esc(p.site) + '</td><td class="num">' + p.passes + '</td><td class="num">' + p.coverable + '</td><td class="num">' + p.sunlit + '</td></tr>'; }).join('') + '</tbody></table>';
    freshBox(s.fresh, j.fresh || []);
    var fe = s.fleet_error || [];
    $('errbox').innerHTML = fe.length ? '<div class="muted" style="margin:8px 0 4px">歷史 TLE 預報誤差（所選衛星合併）：</div><table style="width:auto;margin-bottom:10px"><thead><tr><th>提前天數</th><th>樣本</th><th>位置誤差中位數 km</th><th>位置 p90 km</th><th>時間誤差中位數 s</th><th>時間 p90 s</th></tr></thead><tbody>' +
      fe.map(function (e) { return '<tr><td class="num">' + e.lead_days + '</td><td class="num">' + e.n + '</td><td class="num">' + e.pos_med_km + '</td><td class="num">' + e.pos_p90_km + '</td><td class="num">' + e.time_med_s + '</td><td class="num">' + e.time_p90_s + '</td></tr>'; }).join('') +
      '</tbody></table>' : '';
    document.querySelector('#pv tbody').innerHTML = (j.preview || []).map(function (p) {
      var img = p.coverable ? fmt(p.img_start).slice(6) + '–' + fmt(p.img_end).slice(6) + '（' + p.img_duration_s + ' s）' : '<span class="no">—</span>';
      return '<tr><td>' + esc(p.site) + '</td><td class="num">' + p.norad_id + '</td><td>' + esc(p.name) + '</td><td>' + esc(p.group) + '</td><td>' + fmt(p.start) + '</td><td>' + fmt(p.tca) +
        '</td><td>' + fmt(p.end).slice(6) + '</td><td class="num">' + p.max_el_deg + '°</td><td class="num">' + p.min_off_nadir_deg + '°</td><td class="num">' + p.look_deg + '°</td><td>' + img +
        '</td><td class="' + (p.sunlit ? 'yes' : 'no') + '">' + (p.sunlit ? '日照' : '夜間') + '</td><td class="num">' + p.sun_el_deg + '°</td><td class="num">' + (p.est_err_s != null ? '±' + p.est_err_s : '') + '</td></tr>';
    }).join('') || '<tr><td colspan="14" class="muted">期間內沒有符合條件的過頂</td></tr>';
  }

  // 自訂範圍（多邊形區域）：存在這個瀏覽器（localStorage）
  var AREA_KEY = 'atrdc_forecast_areas_v1';
  var AREAS = window.ForecastAreas.ui({
    canSave: true,
    load: function () { try { return Promise.resolve(JSON.parse(localStorage.getItem(AREA_KEY) || '[]')); } catch (e) { return Promise.resolve([]); } },
    save: function (list) {
      try { localStorage.setItem(AREA_KEY, JSON.stringify(list)); } catch (e) { return Promise.reject(new Error('瀏覽器無法儲存（可能是私密瀏覽模式或空間不足）')); }
      return Promise.resolve('已儲存 ' + list.length + ' 個範圍（本瀏覽器）');
    },
  }, sites);
  window.FC = { addPoi: addPoi, addSite: addSite, saveSites: saveSites, run: run, setLook: setLook, areas: AREAS,
    addAttr: addAttr, saveAttrs: saveAttrs, importAttrs: importAttrs, exportAttrs: exportAttrs };
  initPeriod();
  initBrief();
  loadAttrs();
  // 舊版常用中心點（只存在本瀏覽器）一次性併入地面 POI；之後中心點一律取自地面 POI 的「關注地點」
  var legacy = S.loadSites(), MIG = 'atrdc_forecast_sites_migrated';
  var mig = (function () { try { return localStorage.getItem(MIG); } catch (e) { return '1'; } })();
  (legacy && legacy.length && !mig ? upsertPois(legacy).then(function () { try { localStorage.setItem(MIG, '1'); } catch (e) { /* 忽略 */ } }) : Promise.resolve())
    .then(loadPois).then(function (pois) {
      var st = pois.filter(function (p) { return p.kind === 'site'; });
      if (st.length) st.forEach(siteRow);
      else return api('GET', '/api/forecast/sites').then(function (j) { j.sites.forEach(siteRow); });
    });
  loadGroups();
})();
