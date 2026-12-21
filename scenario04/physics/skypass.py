"""台北天球視角過頂預報：回傳各衛星過頂之逐點方位角／仰角軌跡（供 /taipei 天球圖與動畫使用）。"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

import numpy as np
from sgp4.api import Satrec, jday

from ..config import settings
from ..ingestion.index import get_index_for_time
from .coverage import OVERPASS_CATS, TAIPEI_OBS, get_overpass_candidates
from .propagate import HAS_SATREC_ARRAY

if HAS_SATREC_ARRAY:
    from sgp4.api import SatrecArray as _SatrecArray

logger = logging.getLogger(__name__)

_CHUNK = 400                 # 每批傳播衛星數（限制記憶體）
_MAX_EVALS = 6_000_000       # 衛星×時間點上限，超過則自動放大步長
_SKIP_NAME_TAGS = (" DEB", " R/B")   # 碎片與火箭體：天球圖只顯示運作中衛星
_STATIONARY_DEG = 3.0        # 整個時窗內角位移小於此值視為地球同步（不畫軌跡箭頭）


def _gmst_rad(jds: np.ndarray, frs: np.ndarray) -> np.ndarray:
    t_cent = ((jds - 2451545.0) + frs) / 36525.0
    return np.deg2rad((280.46061837 + 360.98564736629 * (jds - 2451545.0 + frs)
                       + 0.000387933 * t_cent ** 2) % 360.0)


def _subpoint_deg(x: np.ndarray, y: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """ECEF(km) → 星下點大地緯度／經度（度，WGS-84，Bowring 迭代）。"""
    a = 6378.137
    e2 = (1 / 298.257223563) * (2 - 1 / 298.257223563)
    lon = np.arctan2(y, x)
    p = np.hypot(x, y)
    lat = np.arctan2(z, p * (1 - e2))
    for _ in range(3):
        n = a / np.sqrt(1 - e2 * np.sin(lat) ** 2)
        lat = np.arctan2(z + e2 * n * np.sin(lat), p)
    return np.rad2deg(lat), np.rad2deg(lon)


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """布林序列中連續 True 區間（含端點）。"""
    if not mask.any():
        return []
    d = np.diff(np.concatenate(([0], mask.astype(np.int8), [0])))
    return list(zip(np.where(d == 1)[0], np.where(d == -1)[0] - 1))


def predict_taipei_sky_passes(
    ts: datetime,
    hours: float = 2.0,
    step_sec: float = 20.0,
    mask_deg: float = settings.MASK_DEG,
    min_el: float = 10.0,
    max_per_cat: int = 25,
) -> dict[str, Any]:
    """自 ts 起 hours 小時內，各類別最大仰角 ≥ min_el 者之過頂軌跡。

    每類別取最大仰角最高之 max_per_cat 筆（再依升起時間排序），
    track 為 [相對 ts 之秒數, 方位角°(北=0 順時針), 仰角°, 星下點緯度°, 星下點經度°, 高度 km]。
    """
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    ts = ts.replace(second=0, microsecond=0)
    win = compute_sky_window(ts, hours=hours, step_sec=step_sec, mask_deg=mask_deg, min_el=min_el)
    return trim_sky_window(win, ts, hours=hours, min_el=min_el, max_per_cat=max_per_cat)


def compute_sky_window(
    t0: datetime,
    hours: float = 2.0,
    step_sec: float = 20.0,
    mask_deg: float = settings.MASK_DEG,
    min_el: float = 10.0,
    extra_sec: float = 0.0,
) -> dict[str, Any]:
    """傳播 t0 起 hours 小時＋extra_sec 秒的時窗，保留所有過頂（未取各類別前 N 筆、未四捨五入）。

    供 API 以「整 5 分鐘」為起點快取：同一時段內的每分鐘請求只需 trim_sky_window() 截取，
    不必重新傳播（前端每分鐘自動更新一次）。步長上限調整依「請求的 hours」計算，
    使截取結果與直接以 ts 為起點計算者取樣步長相同。
    """
    if t0.tzinfo is None:
        t0 = t0.replace(tzinfo=timezone.utc)
    idx = get_index_for_time(t0)
    candidates = get_overpass_candidates(idx)
    step_sec = _effective_step(candidates, hours, step_sec)
    n_steps = int((hours * 3600 + extra_sec) / step_sec) + 1

    offs = np.arange(n_steps) * step_sec
    times = [t0 + timedelta(seconds=float(s)) for s in offs]
    jd_fr = np.array([jday(t.year, t.month, t.day, t.hour, t.minute,
                           t.second + t.microsecond * 1e-6) for t in times])
    jds = np.ascontiguousarray(jd_fr[:, 0])
    frs = np.ascontiguousarray(jd_fr[:, 1])
    gm = _gmst_rad(jds, frs)
    cg, sg = np.cos(gm), np.sin(gm)

    obs = TAIPEI_OBS
    sl, cl, so, co = obs["sl"], obs["cl"], obs["so"], obs["co"]
    x0, y0, z0 = obs["x0"], obs["y0"], obs["z0"]

    passes: list[dict[str, Any]] = []
    for cat, cfg in OVERPASS_CATS.items():
        nids = candidates.get(cat, [])
        if not nids or not HAS_SATREC_ARRAY:
            continue
        for c0 in range(0, len(nids), _CHUNK):
            chunk = nids[c0:c0 + _CHUNK]
            try:
                sa = _SatrecArray([Satrec.twoline2rv(idx[n]["line1"], idx[n]["line2"])
                                   for n in chunk])
                e_raw, r_raw, _ = sa.sgp4(jds, frs)
            except Exception as exc:  # noqa: BLE001
                logger.warning("天球過頂傳播失敗 cat=%s: %s", cat, exc)
                continue
            xe = cg * r_raw[:, :, 0] + sg * r_raw[:, :, 1]
            ye = -sg * r_raw[:, :, 0] + cg * r_raw[:, :, 1]
            ze = r_raw[:, :, 2]
            dx, dy, dz = xe - x0, ye - y0, ze - z0
            up = cl * co * dx + cl * so * dy + sl * dz
            east = -so * dx + co * dy
            north = -sl * co * dx - sl * so * dy + cl * dz
            rng = np.sqrt(east ** 2 + north ** 2 + up ** 2)
            el = np.rad2deg(np.arcsin(np.clip(up / np.where(rng > 1e-3, rng, 1e-3), -1.0, 1.0)))
            el = np.where(e_raw == 0, el, -90.0)
            az = np.rad2deg(np.arctan2(east, north)) % 360.0
            sub_lat, sub_lon = _subpoint_deg(xe, ye, ze)
            alt = np.sqrt(xe ** 2 + ye ** 2 + ze ** 2) - 6371.0   # 球形地球高度（前端通訊圈用）

            for k in np.where((el >= mask_deg).any(axis=1))[0]:
                nid = chunk[k]
                name = idx[nid]["name"]
                if any(tag in name.upper() for tag in _SKIP_NAME_TAGS):
                    continue
                for a, b in _runs(el[k] >= mask_deg):
                    if float(el[k, a:b + 1].max()) < min_el:   # 整段都達不到，截取後更不可能
                        continue
                    passes.append({
                        "norad_id": nid, "name": name, "cat": cat, "color": cfg["color"],
                        "off": offs[a:b + 1].copy(), "az": az[k, a:b + 1].copy(),
                        "el": el[k, a:b + 1].copy(), "lat": sub_lat[k, a:b + 1].copy(),
                        "lon": sub_lon[k, a:b + 1].copy(), "alt": alt[k, a:b + 1].copy(),
                    })
    return {"t0": t0, "step_sec": float(step_sec), "mask_deg": mask_deg, "passes": passes}


def _effective_step(candidates: dict[str, list[int]], hours: float, step_sec: float) -> float:
    """衛星×時間點超過 _MAX_EVALS 時自動放大步長（依請求的 hours 計算）。"""
    n_all = sum(len(v) for v in candidates.values())
    step_sec = max(10.0, float(step_sec))
    n_steps = int(hours * 3600 / step_sec) + 1
    if n_all and n_all * n_steps > _MAX_EVALS:
        step_sec = max(step_sec, float(np.ceil(hours * 3600 * n_all / _MAX_EVALS)))
    return step_sec


def effective_step_sec(t0: datetime, hours: float, step_sec: float) -> float:
    """compute_sky_window() 實際採用的步長（候選名單已快取，成本低）；API 據以判斷能否共用時段快取。"""
    if t0.tzinfo is None:
        t0 = t0.replace(tzinfo=timezone.utc)
    return _effective_step(get_overpass_candidates(get_index_for_time(t0)), hours, step_sec)


def trim_sky_window(
    win: dict[str, Any], ts: datetime, hours: float, min_el: float, max_per_cat: int,
) -> dict[str, Any]:
    """自 compute_sky_window() 的結果截取 [ts, ts+hours]，套用 min_el 與各類別前 max_per_cat 筆。"""
    step = win["step_sec"]
    delta = (ts - win["t0"]).total_seconds()
    lo = delta
    hi = delta + int(hours * 3600 / step) * step
    eps = 1e-6
    # 第一階段：只算各過頂截取後的最大仰角並排名（Starlink 一個時窗有上千筆，只有前 N 筆需要組軌跡）
    ranked: dict[str, list[tuple]] = {c: [] for c in OVERPASS_CATS}
    for p in win["passes"]:
        off = p["off"]
        if off[-1] < lo - eps or off[0] > hi + eps:
            continue
        a = int(np.searchsorted(off, lo - eps, side="left"))
        b = int(np.searchsorted(off, hi + eps, side="right")) - 1
        if b < a:
            continue
        el = p["el"][a:b + 1]
        mx = int(np.argmax(el))
        if el[mx] < min_el:
            continue
        ranked.setdefault(p["cat"], []).append((round(float(el[mx]), 1), p, a, b, mx))
    by_cat: dict[str, list[dict[str, Any]]] = {}
    for cat, items in ranked.items():
        items.sort(key=lambda q: -q[0])          # 穩定排序：同仰角維持傳播順序（與直接計算相同）
        by_cat[cat] = [_sky_pass_dict(p, a, b, mx, win, lo, hi, delta) for _, p, a, b, mx in items[:max_per_cat]]
    passes: list[dict[str, Any]] = []
    for cat_passes in by_cat.values():
        passes.extend(cat_passes)
    passes.sort(key=lambda q: q["t_rise_utc"])
    return {
        "timestamp": ts.isoformat(),
        "hours": hours,
        "step_sec": step,
        "mask_deg": win["mask_deg"],
        "min_el_deg": min_el,
        "observer": {"lat": settings.TAIPEI_LAT, "lon": settings.TAIPEI_LON,
                     "h_km": settings.TAIPEI_H_KM},
        "categories": {c: {"label": cfg["label"], "sublabel": cfg["sublabel"],
                           "color": cfg["color"]} for c, cfg in OVERPASS_CATS.items()},
        "passes": passes,
    }


def _sky_pass_dict(p: dict, a: int, b: int, mx: int, win: dict, lo: float, hi: float,
                   delta: float) -> dict[str, Any]:
    """單筆過頂截取 [a, b] 後的輸出格式（track 秒數相對於請求的 ts）。"""
    step, eps, off, t0 = win["step_sec"], 1e-6, p["off"], win["t0"]
    el, az = p["el"][a:b + 1], p["az"][a:b + 1]
    clipped_start = bool(off[a] - lo < step - eps)     # 第一點即時窗第一個取樣點
    clipped_end = bool(hi - off[b] < step - eps)       # 最後一點即時窗最後一個取樣點
    track = [[int(off[i] - delta), round(float(p["az"][i]), 1), round(float(p["el"][i]), 1),
              round(float(p["lat"][i]), 2), round(float(p["lon"][i]), 2)]
             + ([round(float(p["alt"][i]), 1)] if "alt" in p else []) for i in range(a, b + 1)]
    stationary = bool(
        clipped_start and clipped_end
        and float(np.ptp(el)) < _STATIONARY_DEG
        and min(float(np.ptp(az)), 360.0 - float(np.ptp(az))) < _STATIONARY_DEG)
    if stationary:
        track = [track[0], track[-1]]
    return {
        "norad_id": p["norad_id"],
        "name": p["name"],
        "cat": p["cat"],
        "color": p["color"],
        "t_rise_utc": (t0 + timedelta(seconds=float(off[a]))).isoformat(),
        "t_max_utc": (t0 + timedelta(seconds=float(off[a + mx]))).isoformat(),
        "t_set_utc": (t0 + timedelta(seconds=float(off[b]))).isoformat(),
        "max_el_deg": round(float(el[mx]), 1),
        "duration_s": int(off[b] - off[a]),
        "clipped_start": clipped_start,
        "clipped_end": clipped_end,
        "stationary": stationary,
        "track": track,
    }
