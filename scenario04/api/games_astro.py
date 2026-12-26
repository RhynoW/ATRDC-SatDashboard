"""太空小遊戲「天文觀測夢魘」線上版計算核心（Rust 單機版 src/games_astro.rs 的 numpy 移植）。

望遠鏡一次曝光期間，有哪些衛星劃過視野、多亮、多快；以及整夜每次曝光平均被劃幾條。
請求與回應格式與 Rust 版 POST /api/games/astro 相同，前端 games_astro.js 兩版共用。

- 物件：真實目錄（SGP4，sgp4.api.SatrecArray）＋可選的假想 Walker 星座（殼層樣板與 Rust games.rs 相同）
- 指向：赤經赤緯（TEME 視為當日赤道）
- 可見條件：衛星被太陽照到（圓柱形地影）、測站太陽仰角 < −12°（整夜統計）
- 亮度：m = m₁₀₀₀ + 5·log10(距離/1000 km) − 2.5·log10(F(φ)/F(90°))，F 為朗伯球相位函數

與 Rust 版的差異只有運算方式：逐時刻對全部物件做向量運算（Rust 為逐物件、rayon 平行），判定規則逐項相同。
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone

import numpy as np

R_EARTH_KM = 6378.137
_F = 1.0 / 298.257223563
_E2 = _F * (2.0 - _F)
MU = 398600.4418
J2 = 1.08262668e-3
TAU = 2.0 * math.pi

# ── 星座殼層樣板（與 Rust games.rs GROUPS 相同；(高度 km, 傾角°, 軌道面數, 每面顆數)）──
GROUPS = [
    ("starlink", "Starlink", [
        (550.0, 53.0, 72, 22), (540.0, 53.2, 72, 22), (570.0, 70.0, 36, 20), (560.0, 97.6, 6, 58), (560.0, 97.6, 4, 43),
        (340.0, 53.0, 48, 110), (345.0, 46.0, 48, 110), (350.0, 38.0, 48, 110), (360.0, 96.9, 30, 120),
        (525.0, 53.0, 28, 120), (530.0, 43.0, 28, 120), (535.0, 33.0, 28, 120), (604.0, 148.0, 12, 12), (614.0, 115.7, 18, 18)]),
    ("kuiper", "Kuiper", [(630.0, 51.9, 34, 34), (610.0, 42.0, 36, 36), (590.0, 33.0, 28, 28)]),
    ("qianfan", "千帆/Qianfan", [(1060.0, 89.0, 36, 36), (1100.0, 50.0, 60, 60), (1150.0, 70.0, 60, 60), (1200.0, 40.0, 48, 48)]),
    ("guowang", "國網/Guowang", [
        (590.0, 85.0, 16, 30), (600.0, 50.0, 40, 50), (508.0, 55.0, 60, 60),
        (1145.0, 30.0, 48, 36), (1145.0, 45.0, 48, 36), (1145.0, 60.0, 48, 36), (1145.0, 85.0, 48, 36)]),
    ("starmind", "Starmind", [
        (500.0, 53.0, 360, 463), (600.0, 53.0, 360, 463), (700.0, 70.0, 360, 463),
        (800.0, 97.6, 360, 463), (900.0, 53.0, 360, 463), (1002.0, 97.6, 360, 463)]),
]
MAX_SYNTHETIC = 1_000_000
MAX_PLANES = 5000
MAX_PER_PLANE = 5000
MAX_SHELLS = 64
# 群組：0 其他、1 Starlink、2 Kuiper、3 千帆、4 國網、5 Starmind
SYN_MAG = [5.8, 5.8, 6.5, 6.0, 6.0, 5.8]
SYN_NAME = ["假想", "假想 Starlink", "假想 Kuiper", "假想千帆", "假想國網", "假想 Starmind"]
CHUNK = 250_000  # 假想星座分批計算，控制記憶體


class AstroError(ValueError):
    pass


def check_groups(groups: list) -> None:
    """與 Rust check_groups 相同（資安檢測 H-5）"""
    total = sum(int(g.get("total") or 0) for g in groups if g.get("synthetic"))
    if total > MAX_SYNTHETIC:
        raise AstroError("假想衛星總數上限 100 萬顆")
    if len(groups) > 16 or any(isinstance(g.get("shells"), list) and len(g["shells"]) > MAX_SHELLS for g in groups):
        raise AstroError("群組或自訂殼層數量過多")


def scaled_from(shells, total: int):
    ok = []
    for sh in list(shells)[:MAX_SHELLS]:
        try:
            h, i, p, s = float(sh[0]), float(sh[1]), int(sh[2]), int(sh[3])
        except (TypeError, ValueError, IndexError):
            continue
        if math.isfinite(h) and math.isfinite(i) and 100.0 <= h <= 50000.0 and 1 <= p <= MAX_PLANES and 1 <= s <= MAX_PER_PLANE:
            ok.append((h, i, p, s))
    total = min(max(int(total), 0), MAX_SYNTHETIC)
    n0 = sum(p * s for _, _, p, s in ok)
    k = total / max(n0, 1)
    out = []
    for j, (h, i, p, s) in enumerate(ok):
        c = int(min(_round(p * s * k), MAX_SYNTHETIC))
        if c == 0:
            continue
        planes = min(p, c)
        per = max(int(_round(c / planes)), 1)
        out.append((j, (h, i, planes, per)))
    return out


def _round(x: float) -> float:
    """Rust f64::round（四捨五入、遠離零），Python round 為銀行家捨入"""
    return math.floor(x + 0.5) if x >= 0 else -math.floor(-x + 0.5)


def shell_phase(gi: int, j: int, planes: int, per: int):
    m = float(gi * 32 + j + 1)
    fr = math.modf(m * 0.618_033_988_749_895)[0]
    fu = math.modf(m * 0.754_877_666_246_693)[0]
    return TAU * fr / planes, TAU * fu / per


def build_synthetic(reqs: list):
    """假想 Walker 星座 → 各欄位陣列與被取代的目錄群組（與 Rust build_items 相同的排列與上限）"""
    cols = {k: [] for k in ("a", "inc", "raan", "u", "group")}
    replaced = set()
    syn = 0
    for rq in reqs:
        key = rq.get("key")
        gi = next((n for n, g in enumerate(GROUPS) if g[0] == key), None)
        if gi is None or not rq.get("synthetic"):
            continue
        if syn >= MAX_SYNTHETIC:
            break
        replaced.add(GROUPS[gi][1])
        shells = rq.get("shells")
        sh = scaled_from(shells if isinstance(shells, list) and shells else GROUPS[gi][2], int(rq.get("total") or 0))
        for j, (h, inc, p, s) in sh:
            raan0, u0 = shell_phase(gi, j, p, s)
            if syn + p * s > MAX_SYNTHETIC + MAX_SYNTHETIC // 100:
                break
            syn += p * s
            pi = np.repeat(np.arange(p, dtype=np.float64), s)
            si = np.tile(np.arange(s, dtype=np.float64), p)
            cols["raan"].append(raan0 + TAU * pi / p)
            cols["u"].append(u0 + TAU * (si / s + pi / (p * s)))
            cols["a"].append(np.full(p * s, R_EARTH_KM + h))
            cols["inc"].append(np.full(p * s, math.radians(inc)))
            cols["group"].append(np.full(p * s, gi + 1, dtype=np.int8))
    if not cols["a"]:
        return None, replaced
    a = np.concatenate(cols["a"])
    inc = np.concatenate(cols["inc"])
    n = np.sqrt(MU / a ** 3)
    k = 1.5 * J2 * (R_EARTH_KM / a) ** 2
    ci = np.cos(inc)
    return {"a": a, "ci": ci, "si": np.sin(inc), "raan0": np.concatenate(cols["raan"]), "u0": np.concatenate(cols["u"]),
            "raan_dot": -k * n * ci, "u_dot": n * (1.0 + k * (4.0 * ci * ci - 1.0)),
            "group": np.concatenate(cols["group"])}, replaced


def walker_pos(w: dict, dt: float, sl=slice(None)) -> np.ndarray:
    om = w["raan0"][sl] + w["raan_dot"][sl] * dt
    u = w["u0"][sl] + w["u_dot"][sl] * dt
    so, co, su, cu = np.sin(om), np.cos(om), np.sin(u), np.cos(u)
    a, ci, si = w["a"][sl], w["ci"][sl], w["si"][sl]
    return np.stack([a * (co * cu - so * su * ci), a * (so * cu + co * su * ci), a * su * si], axis=1)


# ── 時間與幾何 ────────────────────────────────────────────────────────────
def jd_of(t: datetime) -> float:
    return t.timestamp() / 86400.0 + 2440587.5


def gmst_rad(t: datetime) -> float:
    d = jd_of(t) - 2451545.0
    tc = d / 36525.0
    deg = (280.46061837 + 360.98564736629 * d + 0.000387933 * tc * tc - tc * tc * tc / 38710000.0) % 360.0
    return math.radians(deg)


def sun_dir(t: datetime) -> np.ndarray:
    """低精度太陽方向（Vallado，約 0.01°），當日赤道座標"""
    tc = (jd_of(t) - 2451545.0) / 36525.0
    lon = 280.460 + 36000.771 * tc
    m = math.radians(357.5291092 + 35999.05034 * tc)
    lam = math.radians(lon + 1.914666471 * math.sin(m) + 0.019994643 * math.sin(2.0 * m))
    eps = math.radians(23.439291 - 0.0130042 * tc)
    return np.array([math.cos(lam), math.cos(eps) * math.sin(lam), math.sin(eps) * math.sin(lam)])


def observer_ecef(lat: float, lon: float, h: float) -> tuple[float, float, float]:
    sl, cl = math.sin(math.radians(lat)), math.cos(math.radians(lat))
    so, co = math.sin(math.radians(lon)), math.cos(math.radians(lon))
    n = R_EARTH_KM / math.sqrt(1.0 - _E2 * sl * sl)
    return (n + h) * cl * co, (n + h) * cl * so, (n * (1.0 - _E2) + h) * sl


def obs_teme(o, t: datetime) -> np.ndarray:
    g = gmst_rad(t)
    sg, cg = math.sin(g), math.cos(g)
    return np.array([cg * o[0] - sg * o[1], sg * o[0] + cg * o[1], o[2]])


def alt_of(o, u: np.ndarray, t: datetime) -> float:
    up = obs_teme(o, t)
    up = up / np.linalg.norm(up)
    return math.degrees(math.asin(max(-1.0, min(1.0, float(u @ up)))))


class View:
    def __init__(self, ra_deg: float, dec_deg: float, fov: float):
        ra, dec = math.radians(ra_deg), math.radians(dec_deg)
        self.p = np.array([math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec)])
        e = np.cross([0.0, 0.0, 1.0], self.p)
        self.e = e / np.linalg.norm(e)
        self.n = np.cross(self.p, self.e)
        self.half = fov / 2.0

    def proj(self, r: np.ndarray, o: np.ndarray):
        """位置 (N,3) → 切平面 (x, y, 有效)；x 向東為負以符合天空影像東左西右"""
        d = r - o
        u = d / np.linalg.norm(d, axis=1, keepdims=True)
        c = u @ self.p
        ok = c > 0.05
        cs = np.where(ok, c, 1.0)
        return np.degrees(-(u @ self.e) / cs), np.degrees((u @ self.n) / cs), ok


def seg_hits(ax, ay, bx, by, half: float) -> np.ndarray:
    """線段是否穿過正方形視野（Liang–Barsky，向量版；與 Rust seg_hits 相同）"""
    lo, hi = -half, half
    ina = (ax >= lo) & (ax <= hi) & (ay >= lo) & (ay <= hi)
    inb = (bx >= lo) & (bx <= hi) & (by >= lo) & (by <= hi)
    dx, dy = bx - ax, by - ay
    t0 = np.zeros_like(ax)
    t1 = np.ones_like(ax)
    alive = np.ones(ax.shape, dtype=bool)
    with np.errstate(divide="ignore", invalid="ignore"):
        for p, q in ((-dx, ax - lo), (dx, hi - ax), (-dy, ay - lo), (dy, hi - ay)):
            zero = p == 0.0
            alive &= ~(zero & (q < 0.0))
            r = np.where(zero, 0.0, q / np.where(zero, 1.0, p))
            neg, pos = (p < 0.0) & ~zero, (p > 0.0) & ~zero
            alive &= ~(neg & (r > t1))
            t0 = np.where(neg & (r > t0), r, t0)
            alive &= ~(pos & (r < t0))
            t1 = np.where(pos & (r < t1), r, t1)
    return ina | inb | (alive & (t0 <= t1))


def sunlit(r: np.ndarray, s: np.ndarray) -> np.ndarray:
    d = r @ s
    perp = r - d[:, None] * s[None, :]
    return (d > 0.0) | (np.linalg.norm(perp, axis=1) > R_EARTH_KM)


def mag_at(r: np.ndarray, o: np.ndarray, s: np.ndarray, m0: float) -> float:
    to_obs = o - r
    rng = float(np.linalg.norm(to_obs))
    phi = math.acos(max(-1.0, min(1.0, float(to_obs @ s) / rng)))
    f = (math.sin(phi) + (math.pi - phi) * math.cos(phi)) / math.pi
    return m0 + 5.0 * math.log10(rng / 1000.0) - 2.5 * math.log10(max(f, 1e-4) / (1.0 / math.pi))


def std_mag_cat(name: str, purpose: str) -> float:
    n = (name or "").upper()
    if "ISS (ZARYA)" in n:
        return -1.5
    if n.startswith("CSS (") or "TIANHE" in n:
        return 0.0
    if "STARLINK" in n:
        return 5.8
    if "ONEWAB" in n or "ONEWEB" in n:
        return 7.5
    if "KUIPER" in n:
        return 6.5
    return {"火箭體": 4.5, "碎片": 8.5, "有效載荷": 5.5}.get(purpose or "", 7.0)


# ── 物件集合：目錄（SGP4）＋假想星座 ──────────────────────────────────────
class Objects:
    """catalog：見 build_catalog；syn：build_synthetic 的結果"""

    def __init__(self, catalog: dict | None, syn: dict | None, keep: np.ndarray | None):
        self.cat = catalog
        self.keep = keep  # 目錄中保留的索引（被假想星座取代的群組已排除）
        self.syn = syn
        self.n_syn = 0 if syn is None else len(syn["a"])
        self.n_cat = 0 if keep is None else len(keep)
        self.n = self.n_syn + self.n_cat
        self._sub, self._sub_key = None, None

    def cat_pos(self, t: datetime, rows: np.ndarray | None = None):
        """目錄位置 (len,3) 與有效旗標（SGP4 錯誤、非有限值、|r| 不在 6478–50000 km 時無效，與 Rust sgp4_state 相同）。
        rows：目錄列號（細取樣時只算候選）；None 為全部保留的物件"""
        from sgp4.api import SatrecArray
        jd = jd_of(t)
        ji = math.floor(jd - 0.5) + 0.5
        if rows is None:
            arr, sel = self.cat["sat"], self.keep
        else:
            key = rows.tobytes()
            if self._sub_key != key:
                self._sub = SatrecArray([self.cat["list"][k] for k in rows])
                self._sub_key = key
            arr, sel = self._sub, slice(None)
        e, r, _ = arr.sgp4(np.array([ji]), np.array([jd - ji]))
        r = r[sel, 0, :]
        e = e[sel, 0]
        with np.errstate(invalid="ignore", over="ignore"):
            m2 = np.einsum("ij,ij->i", r, r)
            ok = (e == 0) & np.isfinite(m2) & (m2 > 6478.0 ** 2) & (m2 < 50000.0 ** 2)
        return np.where(ok[:, None], r, 0.0), ok

    def pos(self, t: datetime, dt: float, idx: np.ndarray | None = None):
        """全部（或 idx 指定）物件的位置與有效旗標；索引 0..n_syn 為假想、其後為目錄"""
        parts_r, parts_ok = [], []
        if idx is None:
            if self.n_syn:
                for a in range(0, self.n_syn, CHUNK):
                    parts_r.append(walker_pos(self.syn, dt, slice(a, a + CHUNK)))
                parts_ok.append(np.ones(self.n_syn, dtype=bool))
            if self.n_cat:
                r, ok = self.cat_pos(t)
                parts_r.append(r)
                parts_ok.append(ok)
            return np.concatenate(parts_r), np.concatenate(parts_ok)
        r = np.zeros((len(idx), 3))
        ok = np.ones(len(idx), dtype=bool)
        sm = idx < self.n_syn
        if sm.any():
            r[sm] = walker_pos(self.syn, dt, idx[sm])
        if (~sm).any():
            rc, okc = self.cat_pos(t, self.keep[idx[~sm] - self.n_syn])
            r[~sm] = rc
            ok[~sm] = okc
        return r, ok

    def info(self, i: int):
        """(名稱, 群組, 類別, 標準星等)"""
        if i < self.n_syn:
            g = int(self.syn["group"][i])
            return SYN_NAME[min(g, 5)], g, "假想", SYN_MAG[min(g, 5)]
        k = int(self.keep[i - self.n_syn])
        name, purpose = self.cat["name"][k], self.cat["purpose"][k]
        return name, int(self.cat["group"][k]), purpose, std_mag_cat(name, purpose)


def _any_hit(objs: Objects, view: View, obs, times: list[datetime], dts: list[float], half: float,
             sun: np.ndarray | None) -> np.ndarray:
    """依時間順序逐段判定：第一次「前後兩點皆在指向前方且線段穿過視野」即決定。
    sun 為 None：決定為 True（候選）；否則決定為該時刻是否被照亮。途中 SGP4 失效者決定為 False（與 Rust 相同）。"""
    n = objs.n
    decided = np.zeros(n, dtype=bool)
    val = np.zeros(n, dtype=bool)
    px = py = pv = None
    for t, dt in zip(times, dts):
        r, ok = objs.pos(t, dt)
        o = obs_teme(obs, t)
        und = ~decided
        bad = und & ~ok
        decided |= bad
        x, y, v = view.proj(r, o)
        v &= ok
        if px is not None:
            cand = ~decided & pv & v
            hit = np.zeros(n, dtype=bool)
            if cand.any():
                ci = np.nonzero(cand)[0]
                hit[ci] = seg_hits(px[ci], py[ci], x[ci], y[ci], half)
            if hit.any():
                hi = np.nonzero(hit)[0]
                val[hi] = True if sun is None else sunlit(r[hi], sun)
                decided[hi] = True
        px, py, pv = x, y, v
    return val


def parse_time(s) -> datetime | None:
    if not isinstance(s, str) or not s:
        return None
    try:
        t = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t.astimezone(timezone.utc) if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _num(rq: dict, k: str) -> float:
    v = rq.get(k)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise AstroError(f"參數 {k} 需為數字")
    return float(v)


def build_catalog(rows) -> dict | None:
    """rows：[(名稱, 用途, 星座, line1, line2)] → 目錄（TLE 無法解析者略過）"""
    from sgp4.api import Satrec, SatrecArray
    cats = [g[1] for g in GROUPS]
    out = {"list": [], "name": [], "purpose": [], "const": [], "group": []}
    for name, purpose, const, l1, l2 in rows:
        try:
            s = Satrec.twoline2rv(l1, l2)
        except Exception:  # noqa: BLE001
            continue
        out["list"].append(s)
        out["name"].append(name)
        out["purpose"].append(purpose)
        out["const"].append(const)
        out["group"].append(cats.index(const) + 1 if const in cats else 0)
    if not out["list"]:
        return None
    out["sat"] = SatrecArray(out["list"])
    out["group"] = np.array(out["group"], dtype=np.int8)
    return out


def run(rq: dict, catalog: dict | None) -> dict:
    """catalog：build_catalog 的結果（可為 None）"""
    import time as _time
    t_start = _time.perf_counter()
    lat, lon, h = _num(rq, "lat"), _num(rq, "lon"), _num(rq, "h_km")
    if not (-90.0 <= lat <= 90.0) or not (-10.0 <= h <= 100.0):
        raise AstroError("觀測地點超出範圍")
    ra, dec = _num(rq, "ra_deg"), _num(rq, "dec_deg")
    exp = min(max(_num(rq, "exp_s"), 1.0), 600.0)
    fov = min(max(_num(rq, "fov_deg"), 0.05), 20.0)
    groups = rq.get("groups") or []
    if not isinstance(groups, list) or not all(isinstance(g, dict) for g in groups):
        raise AstroError("groups 格式錯誤")
    check_groups(groups)
    now = datetime.now(timezone.utc)
    t0 = parse_time(rq.get("t")) or now
    tref = parse_time(rq.get("tref")) or now
    obs = observer_ecef(lat, lon, h)
    view = View(ra, dec, fov)

    syn, replaced = build_synthetic(groups)
    keep = None
    if catalog is not None:
        keep = np.array([k for k, c in enumerate(catalog["const"]) if c not in replaced], dtype=np.int64)
    objs = Objects(catalog, syn, keep)

    def at(s: float) -> datetime:
        return t0 + timedelta(milliseconds=int(s * 1000.0))

    def dt_of(t: datetime) -> float:
        return int((t - tref) / timedelta(milliseconds=1)) / 1000.0

    sun0 = sun_dir(t0)
    sun_alt = alt_of(obs, sun0, t0)
    point_alt = alt_of(obs, view.p, t0)

    # 一次曝光：粗篩（每 15 秒一段的線段）→ 細取樣（約 0.25 秒）
    seg = min(15.0, exp)
    nseg = math.ceil(exp / seg)
    offs = [min(k * seg, exp) for k in range(nseg + 1)]
    ts = [at(s) for s in offs]
    cand = np.nonzero(_any_hit(objs, view, obs, ts, [dt_of(t) for t in ts], view.half * 1.3, None))[0]

    streaks, shadowed = [], 0
    nfine = min(max(math.ceil(exp / 0.25), 8), 2400)
    if len(cand):
        lim = view.half * 1.3
        P = [[] for _ in cand]
        mid = [None] * len(cand)
        for k in range(nfine + 1):
            s = exp * k / nfine
            t = at(s)
            r, ok = objs.pos(t, dt_of(t), cand)
            o = obs_teme(obs, t)
            x, y, v = view.proj(r, o)
            inside = ok & v & (np.abs(x) < lim) & (np.abs(y) < lim)
            for j in np.nonzero(inside)[0]:
                P[j].append([_round(x[j] * 1e5) / 1e5, _round(y[j] * 1e5) / 1e5])
                if mid[j] is None:
                    mid[j] = (r[j].copy(), o, s)
        for j, i in enumerate(cand):
            if mid[j] is None:
                continue
            r, o, s_mid = mid[j]
            if not sunlit(r[None, :], sun0)[0]:
                shadowed += 1
                continue
            pts = P[j]
            if len(pts) < 2:
                continue
            name, g, kind, m0 = objs.info(int(i))
            m = mag_at(r, o, sun0, m0)
            a, b = pts[0], pts[-1]
            span_s = exp * (len(pts) - 1) / nfine
            omega = math.hypot(b[0] - a[0], b[1] - a[1]) / max(span_s, 1e-3)
            streaks.append({"name": name, "group": g, "kind": kind, "mag": _round(m * 10.0) / 10.0,
                            "omega": omega, "range_km": _round(float(np.linalg.norm(r - o))), "pts": pts,
                            "r_teme": [_round(float(r[0])), _round(float(r[1])), _round(float(r[2]))],
                            "t_s": _round(s_mid * 100.0) / 100.0})

    # 整夜統計：14 小時內每 10 分鐘一次曝光，天文昏影後、指向仰角 > 20° 才算
    night = []
    if rq.get("night", True) is not False:
        for k in range(84):
            tk = t0 + timedelta(minutes=10 * k)
            s = sun_dir(tk)
            sa = alt_of(obs, s, tk)
            pa = alt_of(obs, view.p, tk)
            row = {"t": tk.isoformat(), "sun_alt": sa, "alt": pa, "n": None}
            if sa <= -12.0 and pa >= 20.0:
                tks = [tk + timedelta(milliseconds=int(x * 1000.0)) for x in offs]
                row["n"] = int(_any_hit(objs, view, obs, tks, [dt_of(t) for t in tks], view.half, s).sum())
            night.append(row)
    return {"t0": t0.isoformat(), "exp_s": exp, "fov_deg": fov, "sun_alt": sun_alt, "point_alt": point_alt,
            "objects": objs.n, "streaks": streaks, "shadowed": shadowed, "night": night,
            "elapsed_s": _time.perf_counter() - t_start}
