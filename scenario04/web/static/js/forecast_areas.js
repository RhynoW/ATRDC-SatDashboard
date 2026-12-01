/* 過頂預報自訂範圍（多邊形區域）：GeoJSON／Shapefile 匯入、簡化、區域中心、國界預設區域、地圖手繪。
 * 單機版（RUST_SatDashboard/web/ext/forecast_areas.js）與線上版（scenario04/web/static/js/forecast_areas.js）共用同一份，改一份要複製另一份。
 * 區域格式：{ name, rings: [[[經度, 緯度], …], …], note }；偶奇規則（外環＋內環＝挖洞，多個外環＝多塊）。 */
(function () {
  "use strict";
  var MAX_POINTS = 5000;          // 伺服器上限（每個區域的總點數）
  var TARGET_POINTS = 3000;       // 匯入時簡化到此點數以下（計算速度）
  var MAX_RINGS = 100;            // 伺服器上限（每個區域的環數）

  // ── 幾何 ──
  function unit(lat, lon) {
    var la = lat * Math.PI / 180, lo = lon * Math.PI / 180;
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  }
  function ringPts(r) {
    var v = r.map(function (p) { return [+p[0], +p[1]]; });
    while (v.length > 1 && v[0][0] === v[v.length - 1][0] && v[0][1] === v[v.length - 1][1]) v.pop();
    return v;
  }
  // 區域中心（與伺服器 Poly 相同：各頂點單位向量和的方向）→ [lat, lon]
  function center(rings) {
    var c = [0, 0, 0];
    rings.forEach(function (r) { ringPts(r).forEach(function (p) { var u = unit(p[1], p[0]); c[0] += u[0]; c[1] += u[1]; c[2] += u[2]; }); });
    var n = Math.hypot(c[0], c[1], c[2]) || 1;
    return [Math.asin(Math.max(-1, Math.min(1, c[2] / n))) * 180 / Math.PI, Math.atan2(c[1], c[0]) * 180 / Math.PI];
  }
  function countPts(rings) { return rings.reduce(function (a, r) { return a + ringPts(r).length; }, 0); }
  function bbox(rings) {
    var b = [180, 90, -180, -90];
    rings.forEach(function (r) { r.forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); });
    return b;
  }
  // Douglas–Peucker（經緯度平面，經度乘 cos 緯度）
  function dp(pts, tol) {
    if (pts.length <= 4) return pts;
    var keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    var stack = [[0, pts.length - 1]];
    while (stack.length) {
      var s = stack.pop(), a = pts[s[0]], b = pts[s[1]], cl = Math.cos((a[1] + b[1]) / 2 * Math.PI / 180);
      var dx = (b[0] - a[0]) * cl, dy = b[1] - a[1], L = Math.hypot(dx, dy), best = -1, bi = -1;
      for (var i = s[0] + 1; i < s[1]; i++) {
        var px = (pts[i][0] - a[0]) * cl, py = pts[i][1] - a[1];
        var d = L < 1e-12 ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / L;
        if (d > best) { best = d; bi = i; }
      }
      if (best > tol) { keep[bi] = 1; stack.push([s[0], bi], [bi, s[1]]); }
    }
    return pts.filter(function (_, i) { return keep[i]; });
  }
  // 簡化到 target 點以下；太小的環（簡化後不足 3 點）丟掉。回傳 {rings, tol}
  // 平面近似面積（排序用）
  function ringArea(r) {
    var a = 0, cl = Math.cos((r[0] ? r[0][1] : 0) * Math.PI / 180);
    for (var i = 0, n = r.length; i < n; i++) { var p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
    return Math.abs(a) * cl / 2;
  }
  // 環數超過上限時保留面積最大的 MAX_RINGS 個（例如國界的小島），維持原順序
  function capRings(rs) {
    if (rs.length <= MAX_RINGS) return rs;
    var keep = rs.map(function (r, i) { return [ringArea(r), i]; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, MAX_RINGS)
      .map(function (x) { return x[1]; }).sort(function (a, b) { return a - b; });
    return keep.map(function (i) { return rs[i]; });
  }
  function simplify(rings, target) {
    target = target || TARGET_POINTS;
    var rs0 = rings.map(ringPts).filter(function (r) { return r.length >= 3; });
    var rs = capRings(rs0);
    if (rs.length < rs0.length) { var r1 = simplify(rs, target); return { rings: r1.rings, tol: r1.tol || 1e-9 }; }
    if (countPts(rs) <= target) return { rings: rs, tol: 0 };
    for (var tol = 0.002; tol < 5; tol *= 1.6) {
      var out = rs.map(function (r) { var c = r.concat([r[0]]); var s = dp(c, tol); s.pop(); return s; }).filter(function (r) { return r.length >= 3; });
      if (countPts(out) <= target) return { rings: out, tol: tol };
    }
    return { rings: rs, tol: -1 };
  }
  function check(rings) {
    var n = countPts(rings), b = bbox(rings);
    if (!rings.length) return "沒有可用的多邊形";
    if (rings.length > MAX_RINGS) return "環數 " + rings.length + " 超過上限 " + MAX_RINGS;
    if (n > MAX_POINTS) return "點數 " + n + " 超過上限 " + MAX_POINTS;
    var lons = [];
    rings.forEach(function (r) { r.forEach(function (p) { lons.push(p[0]); }); });
    var c = center(rings), span = 0;
    lons.forEach(function (lo) { var d = Math.abs(((lo - c[1] + 540) % 360) - 180); span = Math.max(span, d); });
    if (span * 2 >= 180) return "範圍太大（經度跨度需小於 180°）";
    if (!(b[1] >= -90 && b[3] <= 90)) return "緯度超出範圍";
    return null;
  }

  // ── GeoJSON ──
  function geomRings(g) {
    if (!g) return [];
    if (g.type === "Polygon") return g.coordinates.map(function (r) { return r.map(function (p) { return [p[0], p[1]]; }); });
    if (g.type === "MultiPolygon") return [].concat.apply([], g.coordinates.map(function (pl) { return pl.map(function (r) { return r.map(function (p) { return [p[0], p[1]]; }); }); }));
    if (g.type === "GeometryCollection") return [].concat.apply([], g.geometries.map(geomRings));
    return [];
  }
  function featName(props, i) {
    props = props || {};
    var keys = ["name", "NAME", "Name", "名稱", "NAME_ZHT", "NAME_ZH", "COUNTYNAME", "TOWNNAME", "name_zh", "NAME_EN", "ADMIN", "title", "id"];
    for (var k = 0; k < keys.length; k++) if (props[keys[k]] != null && String(props[keys[k]]).trim()) return String(props[keys[k]]).trim().slice(0, 64);
    return "區域 " + (i + 1);
  }
  function parseGeoJSON(text) {
    var j = JSON.parse(text);
    if (j.crs && j.crs.properties && j.crs.properties.name && !/CRS84|4326/i.test(j.crs.properties.name))
      throw new Error("GeoJSON 座標系統為 " + j.crs.properties.name + "，請先轉成 WGS84 經緯度（EPSG:4326）");
    var feats = j.type === "FeatureCollection" ? j.features : (j.type === "Feature" ? [j] : [{ type: "Feature", geometry: j, properties: {} }]);
    var out = [];
    feats.forEach(function (f, i) {
      var rings = geomRings(f.geometry);
      if (rings.length) out.push({ name: featName(f.properties, i), rings: rings });
    });
    if (!out.length) throw new Error("GeoJSON 沒有多邊形（Polygon／MultiPolygon）");
    var probe = out[0].rings[0][0];
    if (Math.abs(probe[0]) > 180 || Math.abs(probe[1]) > 90) throw new Error("座標不是經緯度（看起來是投影座標），請先轉成 WGS84（EPSG:4326）");
    return out;
  }

  // ── Shapefile（.shp＋.dbf＋.prj＋.cpg，或打包成 .zip）──
  function parseShp(buf) {
    var dv = new DataView(buf), feats = [], off = 100;
    if (dv.getInt32(0, false) !== 9994) throw new Error(".shp 檔頭錯誤");
    var type = dv.getInt32(32, true);
    if ([5, 15, 25].indexOf(type) < 0) throw new Error(".shp 圖形類型 " + type + " 不是多邊形（Polygon）");
    while (off + 8 <= buf.byteLength) {
      var len = dv.getInt32(off + 4, false) * 2, p = off + 8;
      var st = dv.getInt32(p, true);
      if (st === 0) { feats.push(null); off += 8 + len; continue; }
      var np = dv.getInt32(p + 36, true), npt = dv.getInt32(p + 40, true);
      var parts = [];
      for (var i = 0; i < np; i++) parts.push(dv.getInt32(p + 44 + i * 4, true));
      var pb = p + 44 + np * 4, rings = [];
      for (var k = 0; k < np; k++) {
        var a = parts[k], b = k + 1 < np ? parts[k + 1] : npt, r = [];
        for (var j = a; j < b; j++) r.push([dv.getFloat64(pb + j * 16, true), dv.getFloat64(pb + j * 16 + 8, true)]);
        rings.push(r);
      }
      feats.push(rings);
      off += 8 + len;
    }
    return feats;
  }
  function parseDbf(buf, enc) {
    var dv = new DataView(buf), n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true);
    var dec;
    try { dec = new TextDecoder(enc || "utf-8", { fatal: !enc }); } catch (e) { dec = new TextDecoder("utf-8"); }
    var fields = [];
    for (var o = 32; o < hl - 1; o += 32) {
      var name = String.fromCharCode.apply(null, new Uint8Array(buf, o, 11)).replace(/\0.*$/, "").trim();
      fields.push({ name: name, len: dv.getUint8(o + 16) });
    }
    var rows = [];
    function decode(bytes) {
      try { return dec.decode(bytes); } catch (e) { try { return new TextDecoder("big5").decode(bytes); } catch (e2) { return ""; } }
    }
    for (var i = 0; i < n; i++) {
      var p = hl + i * rl + 1, row = {};
      fields.forEach(function (f) { row[f.name] = decode(new Uint8Array(buf, p, f.len)).replace(/\0/g, "").trim(); p += f.len; });
      rows.push(row);
    }
    return rows;
  }
  // .zip（只支援 store 與 deflate；deflate 用瀏覽器內建 DecompressionStream）
  function unzip(buf) {
    var dv = new DataView(buf), out = {}, jobs = [];
    var eocd = -1;
    for (var i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return Promise.reject(new Error("不是有效的 .zip"));
    var cnt = dv.getUint16(eocd + 10, true), cd = dv.getUint32(eocd + 16, true);
    for (var k = 0; k < cnt; k++) {
      var method = dv.getUint16(cd + 10, true), csize = dv.getUint32(cd + 20, true), nlen = dv.getUint16(cd + 28, true);
      var elen = dv.getUint16(cd + 30, true), clen = dv.getUint16(cd + 32, true), lho = dv.getUint32(cd + 42, true);
      var name = new TextDecoder().decode(new Uint8Array(buf, cd + 46, nlen));
      var lnl = dv.getUint16(lho + 26, true), lel = dv.getUint16(lho + 28, true), data = buf.slice(lho + 30 + lnl + lel, lho + 30 + lnl + lel + csize);
      (function (name, method, data) {
        if (method === 0) out[name] = data;
        else if (method === 8 && window.DecompressionStream) {
          jobs.push(new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer().then(function (b) { out[name] = b; }));
        }
      })(name, method, data);
      cd += 46 + nlen + elen + clen;
    }
    return Promise.all(jobs).then(function () { return out; });
  }
  function readAll(files) {
    return Promise.all(Array.prototype.map.call(files, function (f) { return f.arrayBuffer().then(function (b) { return [f.name, b]; }); }))
      .then(function (list) {
        var zips = list.filter(function (x) { return /\.zip$/i.test(x[0]); });
        var plain = {};
        list.forEach(function (x) { if (!/\.zip$/i.test(x[0])) plain[x[0]] = x[1]; });
        return zips.reduce(function (p, z) {
          return p.then(function () { return unzip(z[1]).then(function (m) { Object.keys(m).forEach(function (k) { plain[k.split("/").pop()] = m[k]; }); }); });
        }, Promise.resolve()).then(function () { return plain; });
      });
  }
  function parseShapefile(files) {
    return readAll(files).then(function (m) {
      var names = Object.keys(m);
      var shp = names.filter(function (n) { return /\.shp$/i.test(n); });
      if (!shp.length) throw new Error("請一起選 .shp（以及 .dbf、.prj），或選打包好的 .zip");
      var out = [];
      shp.forEach(function (sn) {
        var base = sn.replace(/\.shp$/i, "");
        var get = function (ext) { var k = names.filter(function (n) { return n.toLowerCase() === (base + ext).toLowerCase(); })[0]; return k ? m[k] : null; };
        var prj = get(".prj"), cpg = get(".cpg"), dbf = get(".dbf");
        if (prj) {
          var w = new TextDecoder().decode(prj);
          if (/PROJCS|PROJCRS/i.test(w)) throw new Error(base + " 是投影座標（" + (w.match(/PROJCS\["([^"]+)"/) || [0, "投影座標"])[1] + "），請先在 QGIS 轉成 WGS84 經緯度（EPSG:4326）再匯入");
        }
        var enc = cpg ? new TextDecoder().decode(cpg).trim().toLowerCase() : null;
        if (enc && /^(950|big5|cp950)$/.test(enc)) enc = "big5";
        if (enc && /^(65001|utf-?8)$/.test(enc)) enc = "utf-8";
        var geoms = parseShp(m[sn]);
        var rows = dbf ? parseDbf(dbf, enc) : [];
        geoms.forEach(function (rings, i) {
          if (!rings || !rings.length) return;
          out.push({ name: featName(rows[i], out.length) + (shp.length > 1 && !rows[i] ? "（" + base + "）" : ""), rings: rings });
        });
        if (out.length && !prj) {
          var p0 = out[0].rings[0][0];
          if (Math.abs(p0[0]) > 180 || Math.abs(p0[1]) > 90) throw new Error("沒有 .prj，且座標不是經緯度（看起來是投影座標），請先轉成 WGS84");
        }
      });
      if (!out.length) throw new Error("Shapefile 沒有多邊形");
      return out;
    });
  }

  // ── 國界預設區域（/api/layers/borders，Natural Earth 1:50m）──
  // 縣市界合併成一個區域（偶奇規則：新北市內洞＋臺北市外環仍判在範圍內）
  function mergeCounties(fc) { return fc ? [].concat.apply([], (fc.features || []).map(function (f) { return geomRings(f.geometry); })) : []; }
  var BORDERS = null;
  function borders() {
    if (BORDERS) return Promise.resolve(BORDERS);
    return fetch("/api/layers/borders").then(function (r) { if (!r.ok) throw new Error("無法取得國界資料"); return r.json(); }).then(function (j) {
      BORDERS = (j.features || []).map(function (f, i) {
        var p = f.properties || {};
        var label = (p.NAME_ZHT || p.NAME_ZH || p.NAME || ("國家 " + (i + 1))) + (p.NAME_EN || p.NAME ? "（" + (p.NAME_EN || p.NAME) + "）" : "");
        return { name: String(p.NAME_ZHT || p.NAME_ZH || p.NAME || "").slice(0, 64), label: label, rings: geomRings(f.geometry), note: "國界（Natural Earth 1:50m）" };
      }).filter(function (x) { return x.rings.length; }).sort(function (a, b) { return a.label.localeCompare(b.label, "zh-Hant"); });
      // 臺灣：Natural Earth 輪廓較粗（地球儀國界圖層也已剔除），改用內建縣市界合併
      var get = function (f) { return fetch("/api/layers/user_geojson/" + f).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
      return Promise.all([get("Taiwan-admin-ploygon.geojson"), get("Taiwan-main-island-admin.geojson")]).then(function (a) {
        var main = mergeCounties(a[1]), all = mergeCounties(a[0]);
        if (main.length) BORDERS.unshift({ name: "臺灣本島", label: "臺灣本島（不含澎湖、金門、馬祖及其他離島；縣市界合併）", rings: main, note: "臺灣本島縣市界合併" });
        if (all.length) BORDERS.unshift({ name: "臺灣", label: "臺灣（含澎湖、金門、馬祖；縣市界合併）", rings: all, note: "縣市界合併" });
        return BORDERS;
      });
    });
  }

  // ── 座標文字（警戒區公告常用度分秒）──
  // 支援：「22.5, 120.3」（緯度在前）、「22°30'15"N 120°15'30"E」、「N22 30 15 E120 15 30」、「北緯22度30分 東經120度15分」、
  // 「223015N 1201530E」（緊湊 DDMMSS／DDDMMSS）；有 N/S/E/W 時依字母決定經緯，沒有時依序為緯度、經度。回傳 {lat, lon} 或 null
  function parseCoord(text) {
    var t = String(text || "").toUpperCase()
      .replace(/北緯|北纬/g, " N ").replace(/南緯|南纬/g, " S ").replace(/東經|东经/g, " E ").replace(/西經|西经/g, " W ")
      .replace(/(\d)\s*-\s*(?=\d)/g, "$1 ").replace(/[°º度′'’分″"”秒,，;；:：/]/g, " ");
    var toks = t.match(/-?\d+(?:\.\d+)?|[NSEW]/g);
    if (!toks) return null;
    var comps = [], cur = null;
    toks.forEach(function (k) {
      if (/[NSEW]/.test(k)) {
        if (cur && cur.nums.length && !cur.h && !cur.prefix) { cur.h = k; cur = null; }
        else { cur = { nums: [], h: k, prefix: true }; comps.push(cur); }
      } else {
        if (!cur) { cur = { nums: [], h: null, prefix: false }; comps.push(cur); }
        cur.nums.push(k);
      }
    });
    // 沒有字母、全部數字在同一組：對半拆成緯度、經度
    if (comps.length === 1 && !comps[0].h && comps[0].nums.length % 2 === 0 && comps[0].nums.length >= 2) {
      var a = comps[0].nums, h = a.length / 2;
      comps = [{ nums: a.slice(0, h), h: null }, { nums: a.slice(h), h: null }];
    }
    if (comps.length !== 2) return null;
    function val(c, isLon) {
      var n = c.nums;
      if (!n.length || n.length > 3) return NaN;
      if (n.length === 1) {
        var ip = n[0].replace(/^-/, "").split(".")[0];
        if (ip.length >= 4) {                       // 緊湊格式 DDMM(SS) / DDDMM(SS)
          var dd = isLon ? 3 : 2;
          if (ip.length !== dd + 2 && ip.length !== dd + 4) return NaN;
          var frac = n[0].indexOf(".") >= 0 ? "." + n[0].split(".")[1] : "";
          n = [ip.slice(0, dd), ip.slice(dd, dd + 2)].concat(ip.length === dd + 4 ? [ip.slice(dd + 2) + frac] : []);
          if (n.length === 2) n[1] += frac;
        }
      }
      var d = +n[0], m = n.length > 1 ? +n[1] : 0, sec = n.length > 2 ? +n[2] : 0;
      if (m < 0 || m >= 60 || sec < 0 || sec >= 60) return NaN;
      var neg = d < 0 || String(n[0]).charAt(0) === "-";
      var v = Math.abs(d) + m / 60 + sec / 3600;
      if (neg || c.h === "S" || c.h === "W") v = -v;
      return v;
    }
    var latC, lonC;
    if (comps[0].h && comps[1].h) {
      latC = comps.filter(function (c) { return c.h === "N" || c.h === "S"; })[0];
      lonC = comps.filter(function (c) { return c.h === "E" || c.h === "W"; })[0];
      if (!latC || !lonC) return null;
    } else if (/[EW]/.test(comps[0].h || "") || /[NS]/.test(comps[1].h || "")) { latC = comps[1]; lonC = comps[0]; }
    else { latC = comps[0]; lonC = comps[1]; }
    var lat = val(latC, false), lon = val(lonC, true);
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat: +lat.toFixed(6), lon: +lon.toFixed(6) };
  }
  function fmtDMS(v, isLon) {
    var h = isLon ? (v < 0 ? "W" : "E") : (v < 0 ? "S" : "N"), a = Math.abs(v);
    var d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), sec = (mf - m) * 60;
    if (+sec.toFixed(1) >= 60) { sec = 0; m += 1; }
    if (m >= 60) { m = 0; d += 1; }
    return d + "°" + (m < 10 ? "0" : "") + m + "′" + (sec < 10 ? "0" : "") + sec.toFixed(1) + "″" + h;
  }
  function fmtLL(lat, lon) { return lat.toFixed(5) + ", " + lon.toFixed(5) + "（" + fmtDMS(lat, false) + " " + fmtDMS(lon, true) + "）"; }

  // ── 地圖手繪（Cesium 2D；第一次使用時載入 Cesium）──
  function loadCesium() {
    if (window.Cesium) return Promise.resolve();
    function js(src) {
      return new Promise(function (ok, bad) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function () { s.remove(); bad(); }; document.head.appendChild(s); });
    }
    function css(h) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = h; document.head.appendChild(l); }
    var local = "/cesium/", cdn = "https://cdn.jsdelivr.net/npm/cesium@1.114.0/Build/Cesium/";
    window.CESIUM_BASE_URL = local; css(local + "Widgets/widgets.css");
    return js(local + "Cesium.js").catch(function () { window.CESIUM_BASE_URL = cdn; css(cdn + "Widgets/widgets.css"); return js(cdn + "Cesium.js"); });
  }
  // 大頭針在同一頁面內保留（關掉手繪視窗再開仍在），方便先標角點、再分次圍成範圍
  var PINS = [];
  // opts: { areas: [區域], points: [{name, lat, lon}], onDone: function (rings) }
  function drawMap(opts) {
    var ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center";
    var btn = "padding:3px 9px;border-radius:5px;border:1px solid #30363d;background:#21262d;color:#c9d1d9;cursor:pointer;font-size:12.5px";
    ov.innerHTML = '<div style="background:#161b22;border:1px solid #30363d;border-radius:8px;width:min(1240px,97vw);height:min(800px,94vh);display:flex;flex-direction:column;padding:10px;gap:8px">' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:#c9d1d9;font-size:12.5px">' +
      '<b style="color:#e6edf3">✏ 手繪範圍</b>' +
      '<span style="display:inline-flex;border:1px solid #30363d;border-radius:6px;overflow:hidden">' +
      '<button type="button" class="fa-m" data-m="pin" style="' + btn + ';border:0;border-radius:0">📍 大頭針</button>' +
      '<button type="button" class="fa-m" data-m="draw" style="' + btn + ';border:0;border-radius:0">✏ 畫線</button></span>' +
      '<span class="fa-hint" style="color:#8b949e"></span><span style="flex:1"></span>' +
      '<span class="fa-n" style="color:#8b949e"></span>' +
      '<button type="button" class="fa-undo">復原一點</button><button type="button" class="fa-clear">清除線段</button>' +
      '<button type="button" class="fa-ok pri">完成</button><button type="button" class="fa-cancel">取消</button></div>' +
      '<div style="flex:1;min-height:0;display:flex;gap:8px">' +
      '<div style="flex:1;min-width:0;position:relative">' +
      '<div class="fa-map" style="position:absolute;inset:0;border-radius:6px;overflow:hidden;background:#0d1117;color:#8b949e;display:flex;align-items:center;justify-content:center">載入地圖中…</div>' +
      '<div class="fa-xy" style="position:absolute;left:8px;bottom:8px;z-index:2;background:rgba(13,17,23,.85);border:1px solid #30363d;border-radius:5px;padding:3px 8px;color:#e6edf3;font:12px/1.4 Consolas,monospace;pointer-events:none">游標：—</div></div>' +
      '<div style="width:300px;flex-shrink:0;display:flex;flex-direction:column;gap:6px;color:#c9d1d9;font-size:12.5px;min-height:0">' +
      '<b style="color:#e6edf3">📍 大頭針（角點）</b>' +
      '<div style="display:flex;gap:4px"><input class="fa-pin-in" placeholder="例：22°30\'15&quot;N 120°15\'30&quot;E" style="flex:1;min-width:0"/>' +
      '<button type="button" class="fa-pin-add">加入</button></div>' +
      '<div class="fa-pin-msg" style="color:#8b949e;font-size:11.5px">可輸入十進位或度分秒；緯度在前。也可在「大頭針」模式直接點地圖。</div>' +
      '<div class="fa-pins" style="flex:1;min-height:0;overflow:auto;border:1px solid #21262d;border-radius:6px;padding:4px"></div>' +
      '<div style="display:flex;gap:4px;flex-wrap:wrap"><button type="button" class="fa-pin-poly pri">依大頭針順序圍成範圍</button>' +
      '<button type="button" class="fa-pin-clear">清除大頭針</button></div></div></div></div>';
    document.body.appendChild(ov);
    var q = function (c) { return ov.querySelector(c); };
    var pts = [], viewer = null, handler = null, mode = PINS.length ? "draw" : "pin";
    function close() { if (handler) handler.destroy(); if (viewer) viewer.destroy(); ov.remove(); }
    q(".fa-cancel").onclick = close;
    loadCesium().then(function () {
      var el = q(".fa-map"); el.textContent = "";
      Cesium.Ion.defaultAccessToken = "";
      viewer = new Cesium.Viewer(el, {
        sceneMode: Cesium.SceneMode.SCENE2D, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
        navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
        baseLayer: new Cesium.ImageryLayer(new Cesium.SingleTileImageryProvider({ url: "/api/globe_texture/default", rectangle: Cesium.Rectangle.fromDegrees(-180, -90, 180, 90), tileWidth: 2048, tileHeight: 1024 })),
      });
      viewer.cesiumWidget.creditContainer.style.display = "none";
      viewer.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
      var scene = viewer.scene, b0 = null;
      (opts.areas || []).forEach(function (a) {
        a.rings.forEach(function (r) {
          var flat = [].concat.apply([], r.map(function (p) { return [p[0], p[1]]; }));
          viewer.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(flat.concat(flat.slice(0, 2))), width: 2, material: Cesium.Color.ORANGE.withAlpha(0.8) } });
        });
        var bb = bbox(a.rings); b0 = b0 ? [Math.min(b0[0], bb[0]), Math.min(b0[1], bb[1]), Math.max(b0[2], bb[2]), Math.max(b0[3], bb[3])] : bb;
      });
      (opts.points || []).forEach(function (p) {
        if (!isFinite(p.lat) || !isFinite(p.lon)) return;
        viewer.entities.add({ position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat), point: { pixelSize: 7, color: Cesium.Color.CYAN },
          label: { text: p.name || "", font: "12px sans-serif", pixelOffset: new Cesium.Cartesian2(0, -14), fillColor: Cesium.Color.CYAN } });
      });
      // 國界（伺服器已剔除粗糙的臺灣輪廓）＋臺灣縣市界
      ["/api/layers/borders", "/api/layers/user_geojson/Taiwan-admin-ploygon.geojson"].forEach(function (u) {
        fetch(u).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }).then(function (j) {
          return Cesium.GeoJsonDataSource.load(j, { stroke: Cesium.Color.fromCssColorString("#8b949e"), fill: Cesium.Color.TRANSPARENT, strokeWidth: 1 });
        }).then(function (ds) { if (viewer && !viewer.isDestroyed()) { viewer.dataSources.add(ds); scene.requestRender(); } }).catch(function () {});
      });
      if (!b0 && PINS.length) b0 = bbox([PINS.map(function (p) { return [p.lon, p.lat]; })]);
      var view = b0 || [118, 20, 124, 27];
      viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(view[0] - 2, view[1] - 2, view[2] + 2, view[3] + 2) });

      // 頂點：[經度, 緯度]，或 {pin: 大頭針}（吸附在大頭針上，移動大頭針時一起移動）
      function vtx() { return pts.map(function (v) { return v.pin ? [v.pin.lon, v.pin.lat] : v; }); }
      viewer.entities.add({ polyline: { positions: new Cesium.CallbackProperty(function () {
        var p = vtx(), f = [].concat.apply([], p); return p.length ? Cesium.Cartesian3.fromDegreesArray(f.concat(p.length > 2 ? p[0] : [])) : [];
      }, false), width: 2, material: Cesium.Color.YELLOW } });
      viewer.entities.add({ polygon: { hierarchy: new Cesium.CallbackProperty(function () {
        var p = vtx(); return new Cesium.PolygonHierarchy(p.length > 2 ? Cesium.Cartesian3.fromDegreesArray([].concat.apply([], p)) : []);
      }, false), material: Cesium.Color.YELLOW.withAlpha(0.2) } });

      // 大頭針
      var pinBuilder = new Cesium.PinBuilder(), PIN_COLOR = Cesium.Color.fromCssColorString("#f85149");
      function pinEntity(p) {
        p.ent = viewer.entities.add({
          position: new Cesium.CallbackProperty(function () { return Cesium.Cartesian3.fromDegrees(p.lon, p.lat); }, false),
          billboard: { image: pinBuilder.fromColor(PIN_COLOR, 34).toDataURL(), verticalOrigin: Cesium.VerticalOrigin.BOTTOM },
          label: { text: new Cesium.CallbackProperty(function () { return "P" + (PINS.indexOf(p) + 1); }, false), font: "bold 12px sans-serif",
            fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM, pixelOffset: new Cesium.Cartesian2(0, -36) },
        });
      }
      PINS.forEach(pinEntity);
      function addPin(lat, lon) { var p = { lat: +lat.toFixed(6), lon: +lon.toFixed(6) }; PINS.push(p); pinEntity(p); upd(); return p; }
      function removePin(p) {
        pts = pts.map(function (v) { return v.pin === p ? [p.lon, p.lat] : v; });   // 已用到的頂點保留原座標
        viewer.entities.remove(p.ent); PINS.splice(PINS.indexOf(p), 1); upd();
      }
      var toWin = (Cesium.SceneTransforms.worldToWindowCoordinates || Cesium.SceneTransforms.wgs84ToWindowCoordinates).bind(Cesium.SceneTransforms);
      function pinWin(p) { return toWin(scene, Cesium.Cartesian3.fromDegrees(p.lon, p.lat)); }
      // 游標下的大頭針：尖端在座標點、圖示往上約 34 px；以「到圖示中軸線段」的距離取最近者（重疊時不會選錯）
      function pinAt(pos) {
        var best = null, bd = 1e9;
        PINS.forEach(function (p) {
          var w = pinWin(p);
          if (!w) return;
          var dx = pos.x - w.x, dy = pos.y - w.y, ey = Math.max(-26, Math.min(0, dy));
          var d = Math.hypot(dx, dy - ey);
          if (d < bd) { bd = d; best = p; }
        });
        return bd <= 12 ? best : null;
      }
      function ll(pos) {
        var c = viewer.camera.pickEllipsoid(pos, scene.globe.ellipsoid);
        if (!c) return null;
        var g = Cesium.Cartographic.fromCartesian(c);
        return { lat: Cesium.Math.toDegrees(g.latitude), lon: Cesium.Math.toDegrees(g.longitude) };
      }

      function renderPins() {
        var box = q(".fa-pins");
        if (!PINS.length) { box.innerHTML = '<div style="color:#8b949e;padding:4px">尚無大頭針</div>'; return; }
        box.innerHTML = PINS.map(function (p, i) {
          return '<div style="display:flex;gap:4px;align-items:center;margin:2px 0"><b style="width:26px;color:#f85149">P' + (i + 1) + "</b>" +
            '<input class="fa-pe" data-i="' + i + '" value="' + p.lat.toFixed(6) + ", " + p.lon.toFixed(6) + '" title="' + fmtDMS(p.lat, false) + " " + fmtDMS(p.lon, true) +
            '" style="flex:1;min-width:0;font:12px Consolas,monospace"/>' +
            '<button type="button" class="fa-pg" data-i="' + i + '" title="地圖移到此點">◎</button>' +
            '<button type="button" class="fa-px" data-i="' + i + '" title="刪除">✕</button></div>';
        }).join("");
        box.querySelectorAll(".fa-pe").forEach(function (inp) {
          inp.onchange = function () {
            var p = PINS[+inp.dataset.i], c = parseCoord(inp.value);
            if (!c) { q(".fa-pin-msg").textContent = "看不懂這個座標：" + inp.value; inp.value = p.lat.toFixed(6) + ", " + p.lon.toFixed(6); return; }
            p.lat = c.lat; p.lon = c.lon; upd();
          };
        });
        box.querySelectorAll(".fa-px").forEach(function (b) { b.onclick = function () { removePin(PINS[+b.dataset.i]); }; });
        box.querySelectorAll(".fa-pg").forEach(function (b) {
          b.onclick = function () { var p = PINS[+b.dataset.i]; viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, viewer.camera.positionCartographic.height) }); };
        });
      }
      function setMode(m) {
        mode = m;
        ov.querySelectorAll(".fa-m").forEach(function (b) { var on = b.dataset.m === m; b.style.background = on ? "#1f6feb" : "#21262d"; b.style.color = on ? "#fff" : "#c9d1d9"; });
        q(".fa-hint").textContent = m === "pin"
          ? "左鍵釘大頭針；拖曳大頭針可移動；右鍵大頭針刪除。"
          : "左鍵逐點加頂點（點大頭針即吸附該角點）；右鍵或「完成」結束。";
      }
      function upd() {
        var nPin = pts.filter(function (v) { return v.pin; }).length;
        q(".fa-n").textContent = pts.length + " 個頂點" + (nPin ? "（" + nPin + " 個在大頭針上）" : "") + "・" + PINS.length + " 支大頭針";
        renderPins(); scene.requestRender();
      }

      // 滑鼠事件：移動顯示經緯度；按住大頭針拖曳移動；點擊依模式釘針或加頂點
      handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
      var drag = null;   // {pin, x, y, moved}
      handler.setInputAction(function (e) {
        var p = pinAt(e.position);
        if (p) {
          var w = pinWin(p);   // 記住抓取點與尖端的偏移，拖曳時尖端不會跳到游標上
          drag = { pin: p, x: e.position.x, y: e.position.y, ox: e.position.x - w.x, oy: e.position.y - w.y, moved: false };
          scene.screenSpaceCameraController.enableInputs = false;
        }
      }, Cesium.ScreenSpaceEventType.LEFT_DOWN);
      handler.setInputAction(function (e) {
        var c = ll(e.endPosition);
        q(".fa-xy").textContent = c ? "游標：" + fmtLL(c.lat, c.lon) : "游標：—";
        if (drag) {
          if (!drag.moved && Math.hypot(e.endPosition.x - drag.x, e.endPosition.y - drag.y) < 4) return;
          var t = ll(new Cesium.Cartesian2(e.endPosition.x - drag.ox, e.endPosition.y - drag.oy));
          if (t) { drag.moved = true; drag.pin.lat = +t.lat.toFixed(6); drag.pin.lon = +t.lon.toFixed(6); scene.requestRender(); }
          q(".fa-xy").textContent = "P" + (PINS.indexOf(drag.pin) + 1) + "：" + fmtLL(drag.pin.lat, drag.pin.lon);
        }
        scene.canvas.style.cursor = drag && drag.moved ? "grabbing" : (pinAt(e.endPosition) ? "grab" : (mode === "pin" ? "crosshair" : "default"));
      }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
      var skipClick = false;
      handler.setInputAction(function () {
        if (drag) { skipClick = drag.moved; if (drag.moved) upd(); drag = null; }
        scene.screenSpaceCameraController.enableInputs = true;
      }, Cesium.ScreenSpaceEventType.LEFT_UP);
      handler.setInputAction(function (e) {
        if (skipClick) { skipClick = false; return; }
        var hit = pinAt(e.position);
        if (mode === "pin") {
          if (hit) return;
          var c = ll(e.position); if (c) addPin(c.lat, c.lon);
          return;
        }
        if (hit) { pts.push({ pin: hit }); upd(); return; }
        var c2 = ll(e.position);
        if (c2) { pts.push([+c2.lon.toFixed(5), +c2.lat.toFixed(5)]); upd(); }
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
      handler.setInputAction(function (e) {
        var hit = pinAt(e.position);
        if (mode === "pin") { if (hit) removePin(hit); return; }
        finish();
      }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);

      ov.querySelectorAll(".fa-m").forEach(function (b) { b.onclick = function () { setMode(b.dataset.m); }; });
      q(".fa-undo").onclick = function () { pts.pop(); upd(); };
      q(".fa-clear").onclick = function () { pts = []; upd(); };
      function addTyped() {
        var inp = q(".fa-pin-in"), c = parseCoord(inp.value);
        if (!c) { q(".fa-pin-msg").textContent = "看不懂這個座標，請用「緯度, 經度」或度分秒（例：22°30′15″N 120°15′30″E）"; return; }
        addPin(c.lat, c.lon); inp.value = "";
        q(".fa-pin-msg").textContent = "已加入 P" + PINS.length + "：" + fmtLL(c.lat, c.lon);
        var r = viewer.camera.computeViewRectangle();
        if (r && !Cesium.Rectangle.contains(r, Cesium.Cartographic.fromDegrees(c.lon, c.lat))) {
          viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(c.lon, c.lat, viewer.camera.positionCartographic.height) });
        }
      }
      q(".fa-pin-add").onclick = addTyped;
      q(".fa-pin-in").onkeydown = function (e) { if (e.key === "Enter") addTyped(); };
      q(".fa-pin-poly").onclick = function () {
        if (PINS.length < 3) { q(".fa-pin-msg").textContent = "至少需要 3 支大頭針"; return; }
        pts = PINS.map(function (p) { return { pin: p }; }); setMode("draw"); upd();
        q(".fa-pin-msg").textContent = "已依 P1→P" + PINS.length + " 圍成範圍；可拖曳大頭針微調，按「完成」加入。";
      };
      q(".fa-pin-clear").onclick = function () {
        if (PINS.length && !confirm("清除全部 " + PINS.length + " 支大頭針？")) return;
        PINS.slice().forEach(removePin);
      };
      function finish() {
        var p = vtx();
        if (p.length < 3) { alert("至少需要 3 個頂點"); return; }
        var rings = [p.map(function (x) { return [+x[0].toFixed(6), +x[1].toFixed(6)]; })], e = check(rings);
        if (e) { alert(e); return; }
        close(); opts.onDone(rings);
      }
      q(".fa-ok").onclick = finish;
      setMode(mode); upd();
    }).catch(function (err) { console.error(err); q(".fa-map").textContent = "地圖載入失敗（Cesium）"; });
  }


  // ── 頁面介面（兩版過頂預報頁共用；元素 id：areas、area-msg、area-pick、country-sel、btn-save-areas）──
  // store: { load: () => Promise<[區域]>, save: (list) => Promise<訊息>, canSave: bool }；getSites: () => 目前中心點（手繪時顯示）
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function ui(store, getSites) {
    var $ = function (id) { return document.getElementById(id); };
    var LIST = [];
    function msg(t, ok) { var el = $("area-msg"); el.textContent = t || ""; el.className = "msg " + (ok ? "ok" : "bad"); }
    function render() {
      var tb = document.querySelector("#areas tbody");
      tb.innerHTML = LIST.length ? "" : '<tr><td colspan="6" class="muted">尚無自訂範圍。可在地圖上繪製、匯入 GeoJSON／Shapefile，或選國界加入。</td></tr>';
      LIST.forEach(function (a, i) {
        var b = bbox(a.rings), tr = document.createElement("tr");
        tr.innerHTML = '<td><input type="checkbox" class="a-use"/></td><td><input class="a-name" style="width:150px" maxlength="64"/></td>' +
          '<td class="num">' + countPts(a.rings) + "（" + a.rings.length + " 環）</td><td>" + b.map(function (x) { return x.toFixed(2); }).join(", ") +
          '</td><td><input class="a-note" style="width:160px"/></td><td><button class="dan">刪除</button></td>';
        tr.querySelector(".a-use").checked = a.use !== false;
        tr.querySelector(".a-name").value = a.name;
        tr.querySelector(".a-note").value = a.note || "";
        tr.querySelector(".a-use").onchange = function (e) { a.use = e.target.checked; };
        tr.querySelector(".a-name").onchange = function (e) { a.name = e.target.value.trim(); };
        tr.querySelector(".a-note").onchange = function (e) { a.note = e.target.value; };
        tr.querySelector("button").onclick = function () { LIST.splice(i, 1); render(); };
        tb.appendChild(tr);
      });
    }
    function uniqueName(n) {
      var base = (n || "區域").slice(0, 60), name = base, k = 2;
      var taken = function (x) { return LIST.some(function (a) { return a.name === x; }); };
      while (taken(name)) name = base + "-" + (k++);
      return name;
    }
    // 回傳簡化容差（0＝未簡化）；失敗回傳 false
    function add(name, rings, note) {
      var s = simplify(rings), e = check(s.rings);
      if (e) { msg("「" + name + "」" + e); return false; }
      LIST.push({ name: uniqueName(name), rings: s.rings.map(function (r) { return r.map(function (p) { return [+p[0].toFixed(5), +p[1].toFixed(5)]; }); }), note: note || "", use: true });
      render();
      return s.tol;
    }
    function hint() { return store.canSave ? "；要保留請按「儲存範圍清單」" : ""; }
    // 匯入：列出圖徵供勾選，可合併為一個區域
    function pick(feats) {
      var box = $("area-pick");
      box.innerHTML = '<div class="muted" style="margin:6px 0">檔案內有 ' + feats.length + " 個多邊形圖徵，勾選要加入的：</div>" +
        '<div style="max-height:180px;overflow:auto;border:1px solid #21262d;border-radius:6px;padding:4px 8px">' +
        feats.map(function (f, i) { return '<label style="display:block"><input type="checkbox" class="ap" value="' + i + '"' + (feats.length <= 20 ? " checked" : "") + "> " + esc(f.name) + ' <span class="muted">（' + countPts(f.rings) + " 點）</span></label>"; }).join("") +
        '</div><div class="row" style="margin-top:6px"><label><input type="checkbox" id="ap-merge"> 合併為一個區域，名稱</label><input id="ap-name" style="width:160px" maxlength="64"/>' +
        '<button id="ap-all">全選</button><button id="ap-none">全不選</button><button class="pri" id="ap-ok">加入</button><button id="ap-cancel">取消</button></div>';
      $("ap-name").value = feats.length === 1 ? feats[0].name : "匯入範圍";
      $("ap-all").onclick = function () { box.querySelectorAll(".ap").forEach(function (c) { c.checked = true; }); };
      $("ap-none").onclick = function () { box.querySelectorAll(".ap").forEach(function (c) { c.checked = false; }); };
      $("ap-cancel").onclick = function () { box.innerHTML = ""; };
      $("ap-ok").onclick = function () {
        var sel = Array.prototype.filter.call(box.querySelectorAll(".ap"), function (c) { return c.checked; }).map(function (c) { return feats[+c.value]; });
        if (!sel.length) { msg("請勾選至少一個圖徵"); return; }
        var n0 = LIST.length, simp = false;
        if ($("ap-merge").checked) {
          simp = add($("ap-name").value.trim() || "匯入範圍", [].concat.apply([], sel.map(function (f) { return f.rings; }))) > 0;
        } else {
          sel.forEach(function (f) { if (add(f.name, f.rings) > 0) simp = true; });
        }
        if (LIST.length > n0) { box.innerHTML = ""; msg("已加入 " + (LIST.length - n0) + " 個範圍" + (simp ? "（點數過多，已自動簡化）" : "") + hint(), true); }
      };
    }
    function importFiles(input) {
      var files = input.files;
      if (!files || !files.length) return;
      msg("讀取中…", true);
      var js = Array.prototype.filter.call(files, function (f) { return /\.(geo)?json$/i.test(f.name); });
      var p = js.length
        ? Promise.all(js.map(function (f) { return f.text().then(parseGeoJSON); })).then(function (a) { return [].concat.apply([], a); })
        : parseShapefile(files);
      p.then(function (feats) { msg(""); pick(feats); }).catch(function (e) { msg(e.message || String(e)); }).then(function () { input.value = ""; });
    }
    function fillCountries() {
      var sel = $("country-sel");
      borders().then(function (list) {
        sel.innerHTML = '<option value="">選國家／地區（國界）…</option>' + list.map(function (c, i) { return '<option value="' + i + '">' + esc(c.label) + "</option>"; }).join("");
      }).catch(function () { sel.innerHTML = '<option value="">（無法取得國界資料）</option>'; });
    }
    function addCountry() {
      var i = $("country-sel").value;
      if (i === "") { msg("請先選國家／地區"); return; }
      var c = BORDERS[+i];
      if (add(c.name || c.label, c.rings, c.note) !== false) msg("已加入「" + LIST[LIST.length - 1].name + "」" + hint(), true);
    }
    function draw() {
      drawMap({ areas: LIST, points: getSites(), onDone: function (rings) {
        var n = prompt("範圍名稱", "自繪範圍");
        if (n === null) return;
        if (add(n.trim() || "自繪範圍", rings) !== false) msg("已加入「" + LIST[LIST.length - 1].name + "」" + hint(), true);
      } });
    }
    function asSites(list) {
      return list.map(function (a) {
        var c = center(a.rings);
        return { name: a.name, lat: +c[0].toFixed(5), lon: +c[1].toFixed(5), alt_m: 0, radius_km: 0, note: a.note || "", rings: a.rings };
      });
    }
    function save() {
      if (LIST.some(function (a) { return !a.name; })) { msg("每個範圍都需要名稱"); return; }
      store.save(asSites(LIST)).then(function (t) { msg(t, true); }).catch(function (e) { msg(e.message); });
    }
    // 計算用：勾選「使用」的範圍（中心點欄位只供顯示，伺服器以多邊形重算）
    function used() { return asSites(LIST.filter(function (a) { return a.use !== false; })); }
    if (!store.canSave && $("btn-save-areas")) $("btn-save-areas").style.display = "none";
    store.load().then(function (l) { LIST = (l || []).map(function (a) { return { name: a.name, rings: a.rings, note: a.note || "", use: true }; }); render(); })
      .catch(function () { render(); });
    fillCountries();
    return { importFiles: importFiles, addCountry: addCountry, draw: draw, save: save, used: used,
      setCanSave: function (v) { store.canSave = v; if ($("btn-save-areas")) $("btn-save-areas").style.display = v ? "" : "none"; } };
  }

  window.ForecastAreas = { parseGeoJSON: parseGeoJSON, parseShapefile: parseShapefile, simplify: simplify, center: center, check: check,
    countPts: countPts, bbox: bbox, borders: borders, drawMap: drawMap, ui: ui, MAX_POINTS: MAX_POINTS,
    parseCoord: parseCoord, fmtDMS: fmtDMS, mergeCounties: mergeCounties };
})();
