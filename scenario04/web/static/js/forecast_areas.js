/* 過頂預報自訂範圍（多邊形區域）：GeoJSON／Shapefile 匯入、簡化、區域中心、國界預設區域、地圖手繪。
 * 單機版（RUST_SatDashboard/web/ext/forecast_areas.js）與線上版（scenario04/web/static/js/forecast_areas.js）共用同一份，改一份要複製另一份。
 * 區域格式：{ name, rings: [[[經度, 緯度], …], …], note }；偶奇規則（外環＋內環＝挖洞，多個外環＝多塊）。 */
(function () {
  "use strict";
  var MAX_POINTS = 5000;          // 伺服器上限（每個區域的總點數）
  var TARGET_POINTS = 3000;       // 匯入時簡化到此點數以下（計算速度）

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
  function simplify(rings, target) {
    target = target || TARGET_POINTS;
    var rs = rings.map(ringPts).filter(function (r) { return r.length >= 3; });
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

  // ── 國界預設區域（/api/layers/borders，Natural Earth）──
  var BORDERS = null;
  function borders() {
    if (BORDERS) return Promise.resolve(BORDERS);
    return fetch("/api/layers/borders").then(function (r) { if (!r.ok) throw new Error("無法取得國界資料"); return r.json(); }).then(function (j) {
      BORDERS = (j.features || []).map(function (f, i) {
        var p = f.properties || {};
        var label = (p.NAME_ZHT || p.NAME_ZH || p.NAME || ("國家 " + (i + 1))) + (p.NAME_EN || p.NAME ? "（" + (p.NAME_EN || p.NAME) + "）" : "");
        return { name: String(p.NAME_ZHT || p.NAME_ZH || p.NAME || "").slice(0, 64), label: label, rings: geomRings(f.geometry) };
      }).filter(function (x) { return x.rings.length; }).sort(function (a, b) { return a.label.localeCompare(b.label, "zh-Hant"); });
      // 臺灣：Natural Earth 1:110m 輪廓過於粗糙（地球儀國界圖層也已剔除），改用內建縣市界合併（含澎湖、金門、馬祖）
      return fetch("/api/layers/user_geojson/Taiwan-admin-ploygon.geojson").then(function (r) { return r.ok ? r.json() : null; }).then(function (tw) {
        var rings = tw ? [].concat.apply([], (tw.features || []).map(function (f) { return geomRings(f.geometry); })) : [];
        if (rings.length) BORDERS.unshift({ name: "臺灣", label: "臺灣（含澎湖、金門、馬祖；縣市界合併）", rings: rings });
        return BORDERS;
      }).catch(function () { return BORDERS; });
    });
  }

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
  // opts: { areas: [區域], points: [{name, lat, lon}], onDone: function (rings) }
  function drawMap(opts) {
    var ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center";
    ov.innerHTML = '<div style="background:#161b22;border:1px solid #30363d;border-radius:8px;width:min(1100px,96vw);height:min(760px,92vh);display:flex;flex-direction:column;padding:10px;gap:8px">' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:#c9d1d9;font-size:12.5px">' +
      '<b style="color:#e6edf3">✏ 手繪範圍</b><span>左鍵逐點加入頂點；右鍵或「完成」結束。滾輪縮放、拖曳平移。</span><span style="flex:1"></span>' +
      '<span class="fa-n" style="color:#8b949e"></span>' +
      '<button type="button" class="fa-undo">復原一點</button><button type="button" class="fa-clear">清除</button>' +
      '<button type="button" class="fa-ok pri">完成</button><button type="button" class="fa-cancel">取消</button></div>' +
      '<div class="fa-map" style="flex:1;min-height:0;border-radius:6px;overflow:hidden;background:#0d1117;color:#8b949e;display:flex;align-items:center;justify-content:center">載入地圖中…</div></div>';
    document.body.appendChild(ov);
    var q = function (c) { return ov.querySelector(c); };
    var pts = [], viewer = null, handler = null;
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
      var b0 = null;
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
      fetch("/api/layers/borders").then(function (r) { return r.json(); }).then(function (j) {
        return Cesium.GeoJsonDataSource.load(j, { stroke: Cesium.Color.fromCssColorString("#8b949e"), fill: Cesium.Color.TRANSPARENT, strokeWidth: 1 });
      }).then(function (ds) { viewer.dataSources.add(ds); }).catch(function () {});
      var view = b0 || [118, 20, 124, 27];
      viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(view[0] - 2, view[1] - 2, view[2] + 2, view[3] + 2) });
      var line = viewer.entities.add({ polyline: { positions: new Cesium.CallbackProperty(function () {
        var f = [].concat.apply([], pts); return pts.length ? Cesium.Cartesian3.fromDegreesArray(f.concat(pts.length > 2 ? pts[0] : [])) : [];
      }, false), width: 2, material: Cesium.Color.YELLOW } });
      var dots = viewer.entities.add({ polygon: { hierarchy: new Cesium.CallbackProperty(function () {
        return new Cesium.PolygonHierarchy(pts.length > 2 ? Cesium.Cartesian3.fromDegreesArray([].concat.apply([], pts)) : []);
      }, false), material: Cesium.Color.YELLOW.withAlpha(0.2) } });
      void line; void dots;
      function upd() { q(".fa-n").textContent = pts.length + " 個頂點"; viewer.scene.requestRender(); }
      handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
      handler.setInputAction(function (e) {
        var c = viewer.camera.pickEllipsoid(e.position, viewer.scene.globe.ellipsoid);
        if (!c) return;
        var g = Cesium.Cartographic.fromCartesian(c);
        pts.push([+Cesium.Math.toDegrees(g.longitude).toFixed(5), +Cesium.Math.toDegrees(g.latitude).toFixed(5)]); upd();
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
      handler.setInputAction(function () { finish(); }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
      q(".fa-undo").onclick = function () { pts.pop(); upd(); };
      q(".fa-clear").onclick = function () { pts = []; upd(); };
      function finish() {
        if (pts.length < 3) { alert("至少需要 3 個頂點"); return; }
        var rings = [pts.slice()], e = check(rings);
        if (e) { alert(e); return; }
        close(); opts.onDone(rings);
      }
      q(".fa-ok").onclick = finish;
      upd();
    }).catch(function () { q(".fa-map").textContent = "地圖載入失敗（Cesium）"; });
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
      if (add(c.name || c.label, c.rings, "國界（Natural Earth 1:110m，概略）") !== false) msg("已加入「" + LIST[LIST.length - 1].name + "」" + hint(), true);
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
    countPts: countPts, bbox: bbox, borders: borders, drawMap: drawMap, ui: ui, MAX_POINTS: MAX_POINTS };
})();
