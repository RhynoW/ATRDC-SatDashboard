"""台北覆蓋 / 過頂預報 API（含時間軸版本）。"""
from __future__ import annotations

import threading
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request

from ..config import settings
from ..physics.coverage import (
    cats_version,
    compute_taipei_coverage,
    compute_taipei_coverage_at,
    predict_taipei_passes_at,
)
from ..physics.skypass import compute_sky_window, effective_step_sec, trim_sky_window
from ..services.passes_service import passes_service
from . import json_response, parse_float_arg

bp = Blueprint("passes", __name__)


def _parse_ts() -> datetime:
    """解析 ?ts=… 並夾在時間軸 ±TIMELINE_DAYS 範圍內。"""
    ts_str = request.args.get("ts", "").strip()
    try:
        ts = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
    except (ValueError, TypeError):
        ts = datetime.now(timezone.utc)
    now = datetime.now(timezone.utc)
    ts  = max(ts, now - timedelta(days=settings.TIMELINE_DAYS))
    ts  = min(ts, now + timedelta(days=settings.TIMELINE_DAYS))
    return ts


# 即時覆蓋：前端每 60 s 更新、多分頁／多使用者同時開啟時避免每次都重新傳播 1.1 萬顆。
# 結果的 timestamp 為實際計算時刻，前端據以顯示，故短期沿用不會誤標時間。
_COV_TTL_S = 30
_COV_CACHE: dict[tuple, tuple[float, dict]] = {}
# 時間軸指定時刻：同一 ts 的重複請求（拖曳後放開、切換分頁）直接回快取
_COV_AT_TTL_S = 300
_COV_AT_KEEP = 32
_COV_AT_CACHE: OrderedDict[tuple, tuple[float, dict]] = OrderedDict()


@bp.get("/api/taipei_coverage")
def api_taipei_coverage():
    mask = parse_float_arg(request.args, "mask_deg", settings.MASK_DEG, 0.0, 85.0)
    key = (mask, cats_version())
    hit = _COV_CACHE.get(key)
    if hit and time.monotonic() - hit[0] < _COV_TTL_S:
        return json_response(dict(hit[1], from_cache=True), max_age=60)
    t0 = time.monotonic()
    data = compute_taipei_coverage(mask_deg=mask)
    data["elapsed_sec"] = round(time.monotonic() - t0, 2)
    _COV_CACHE.clear()
    _COV_CACHE[key] = (time.monotonic(), data)
    return json_response(data, max_age=60)


@bp.get("/api/taipei_passes")
def api_taipei_passes():
    hours = parse_float_arg(request.args, "hours",    24.0, 1.0, 72.0)
    step  = parse_float_arg(request.args, "step_sec", 60.0, 10.0, 300.0)
    mask  = parse_float_arg(request.args, "mask_deg", settings.MASK_DEG, 0.0, 85.0)

    status, payload = passes_service.get_or_submit(hours, step, mask)
    if status == "ready":
        return json_response(payload, max_age=300)
    if status == "error":
        return jsonify(payload), 500
    return jsonify({"status": "computing", "retry_after_sec": 5}), 202


@bp.get("/api/taipei_coverage_at")
def api_taipei_coverage_at():
    ts   = _parse_ts()
    mask = parse_float_arg(request.args, "mask_deg", settings.MASK_DEG, 0.0, 85.0)
    key  = (ts.isoformat(), mask, cats_version())
    hit  = _COV_AT_CACHE.get(key)
    if hit and time.monotonic() - hit[0] < _COV_AT_TTL_S:
        return json_response(dict(hit[1], from_cache=True), max_age=60)
    t0   = time.monotonic()
    data = compute_taipei_coverage_at(ts, mask_deg=mask)
    data["elapsed_sec"] = round(time.monotonic() - t0, 2)
    _COV_AT_CACHE[key] = (time.monotonic(), data)
    _COV_AT_CACHE.move_to_end(key)
    while len(_COV_AT_CACHE) > _COV_AT_KEEP:
        _COV_AT_CACHE.popitem(last=False)
    return json_response(data, max_age=60)


@bp.get("/api/taipei_passes_at")
def api_taipei_passes_at():
    ts    = _parse_ts()
    hours = parse_float_arg(request.args, "hours",    24.0, 1.0, 72.0)
    step  = parse_float_arg(request.args, "step_sec", 60.0, 10.0, 300.0)
    mask  = parse_float_arg(request.args, "mask_deg", settings.MASK_DEG, 0.0, 85.0)
    t0    = time.monotonic()
    data  = predict_taipei_passes_at(ts, hours=hours, step_sec=step, mask_deg=mask)
    data["elapsed_sec"] = round(time.monotonic() - t0, 2)
    return json_response(data, max_age=300)


# 天球圖：以「整 5 分鐘」為起點傳播 hours＋5 分鐘的時窗並快取，同一時段內的請求只做截取。
# 原本快取鍵取整到分鐘，而前端每分鐘以新的 ts 自動更新，幾乎不會命中（每次重算約 1.4–4.6 s）。
_SKY_BUCKET_S = 300
_SKY_TTL_S = 300
_SKY_KEEP = 6
_SKY_CACHE: OrderedDict[tuple, tuple[float, dict]] = OrderedDict()
_SKY_LOCKS: dict[tuple, threading.Lock] = {}
_SKY_LOCKS_GUARD = threading.Lock()


def _sky_window(key: tuple, bucket: datetime, hours: float, step: float, mask: float,
                min_el: float) -> dict:
    hit = _SKY_CACHE.get(key)
    if hit and time.monotonic() - hit[0] < _SKY_TTL_S:
        return hit[1]
    with _SKY_LOCKS_GUARD:
        lock = _SKY_LOCKS.setdefault(key, threading.Lock())
    with lock:                       # 同一時段的並行請求只算一次
        hit = _SKY_CACHE.get(key)
        if hit and time.monotonic() - hit[0] < _SKY_TTL_S:
            return hit[1]
        win = compute_sky_window(bucket, hours=hours, step_sec=step, mask_deg=mask,
                                 min_el=min_el, extra_sec=_SKY_BUCKET_S)
        _SKY_CACHE[key] = (time.monotonic(), win)
        _SKY_CACHE.move_to_end(key)
        while len(_SKY_CACHE) > _SKY_KEEP:
            _SKY_CACHE.popitem(last=False)
    with _SKY_LOCKS_GUARD:
        if len(_SKY_LOCKS) > 4 * _SKY_KEEP:
            for k in [k for k in _SKY_LOCKS if k not in _SKY_CACHE and not _SKY_LOCKS[k].locked()]:
                del _SKY_LOCKS[k]
    return win


@bp.get("/api/taipei_sky")
def api_taipei_sky():
    """天球視角過頂軌跡（方位角／仰角）；ts 缺省為現在（取整分鐘）。"""
    ts    = _parse_ts().replace(second=0, microsecond=0)
    hours = parse_float_arg(request.args, "hours",       2.0, 0.5, 6.0)
    step  = parse_float_arg(request.args, "step_sec",   20.0, 10.0, 120.0)
    mask  = parse_float_arg(request.args, "mask_deg", settings.MASK_DEG, 0.0, 85.0)
    min_el = parse_float_arg(request.args, "min_el",    10.0, 0.0, 85.0)
    per_cat = int(parse_float_arg(request.args, "max_per_cat", 25, 1, 60))

    t0 = time.monotonic()
    bucket = ts - timedelta(seconds=(ts.minute * 60) % _SKY_BUCKET_S)
    # 以下情況改以 ts 本身為起點（等同原本的逐分鐘快取），確保結果與直接以 ts 起算者相同：
    #  - 時段起點落在「現在 −1 小時」之前：get_index_for_time() 會改用歷史 TLE，與 ts 用的不同
    #    （過去時刻每次請求本來就要查一次歷史 TLE，不另外共用）；
    #  - 實際步長（長時窗會自動放大，如 6 h → 41 s）不能整除 ts 與時段起點之差，取樣點會錯開。
    if bucket != ts and (
            bucket < datetime.now(timezone.utc) - timedelta(hours=1)
            or (ts - bucket).total_seconds() % effective_step_sec(ts, hours, step)):
        bucket = ts
    key = (bucket.isoformat(), hours, step, mask, min_el, cats_version())
    win = _sky_window(key, bucket, hours, step, mask, min_el)
    data = trim_sky_window(win, ts, hours=hours, min_el=min_el, max_per_cat=per_cat)
    data["elapsed_sec"] = round(time.monotonic() - t0, 2)
    return json_response(data, max_age=120)


_LUNAR_CACHE: dict[tuple, tuple[float, dict]] = {}
_LUNAR_TTL_S = 900


@bp.get("/api/taipei_lunar")
def api_taipei_lunar():
    """台北衛星凌月事件預報（含畫面座標軌跡）；ts 缺省為現在（取整 10 分）。"""
    from ..physics.lunar_transit import find_lunar_transits
    ts = _parse_ts()
    ts = ts.replace(minute=ts.minute - ts.minute % 10, second=0, microsecond=0)
    hours = parse_float_arg(request.args, "hours", 24.0, 1.0, 48.0)
    margin = parse_float_arg(request.args, "near", 0.30, 0.0, 1.0)
    cats = tuple(sorted(c for c in request.args.get("cats", "").split(",") if c.strip()))
    key = (ts.isoformat(), hours, margin, cats)
    now_m = time.monotonic()
    hit = _LUNAR_CACHE.get(key)
    if hit and now_m - hit[0] < _LUNAR_TTL_S:
        return json_response(hit[1], max_age=300)
    t0 = time.monotonic()
    data = find_lunar_transits(ts, hours=hours, near_margin_deg=margin, cats=list(cats) or None)
    data["elapsed_sec"] = round(time.monotonic() - t0, 2)
    if len(_LUNAR_CACHE) > 8:
        _LUNAR_CACHE.clear()
    _LUNAR_CACHE[key] = (now_m, data)
    return json_response(data, max_age=300)
