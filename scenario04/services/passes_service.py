"""過頂預報非同步服務（Phase 1.3）。

原始碼中的 _passes_executor / _passes_future_cache / _passes_result_cache /
_passes_lock 模組層級共享狀態，改以 PassesService 類別封裝：
大量衛星矩陣運算交由背景執行緒，避免阻塞 Flask main thread。
"""
from __future__ import annotations

import concurrent.futures
import threading
import time
from typing import Any

from ..physics.coverage import predict_taipei_passes

# 預報自「計算當下」起算：結果不可永久沿用（Space 連續執行一天後，回傳的會全是已過去的過頂）。
FRESH_SEC = 600.0      # 10 分鐘內直接回傳
STALE_MAX_SEC = 3600.0  # 10–60 分鐘：先回舊結果並在背景重算；超過 60 分鐘丟棄、重新計算（202）


class PassesService:
    """狀態機：submit → computing（HTTP 202）→ ready（結果快取 FRESH_SEC，逾時背景重算）。"""

    def __init__(self, max_workers: int = 2) -> None:
        self._executor = concurrent.futures.ThreadPoolExecutor(
            max_workers=max_workers, thread_name_prefix="passes_worker")
        self._futures: dict[str, concurrent.futures.Future] = {}
        self._results: dict[str, tuple[float, dict]] = {}   # key → (完成時刻 monotonic, 結果)
        self._lock = threading.Lock()

    @staticmethod
    def cache_key(hours: float, step_sec: float, mask_deg: float) -> str:
        return f"{hours:.1f}_{step_sec:.0f}_{mask_deg:.1f}"

    def _harvest(self, key: str) -> dict | None:
        """背景運算已完成者移入結果快取；失敗回 {"error"}。呼叫端須持鎖。"""
        fut = self._futures.get(key)
        if fut is None or not fut.done():
            return None
        del self._futures[key]
        try:
            self._results[key] = (time.monotonic(), fut.result())
            return None
        except Exception as exc:  # noqa: BLE001
            return {"error": str(exc)}

    def get_or_submit(
        self, hours: float, step_sec: float, mask_deg: float,
    ) -> tuple[str, dict[str, Any] | None]:
        """回傳 (status, payload)：
        - ("ready", result)      結果可用（快取命中時 payload 含 from_cache=True）
        - ("computing", None)    運算已提交或進行中
        - ("error", {"error"})   背景運算拋出例外
        """
        key = self.cache_key(hours, step_sec, mask_deg)
        with self._lock:
            err = self._harvest(key)
            hit = self._results.get(key)
            age = time.monotonic() - hit[0] if hit else None
            if hit and age < FRESH_SEC:
                data = dict(hit[1])
                data["from_cache"] = True
                return "ready", data
            if key not in self._futures:
                if err and not hit:
                    return "error", err
                self._futures[key] = self._executor.submit(
                    predict_taipei_passes, hours, step_sec, mask_deg)
            if hit and age < STALE_MAX_SEC:
                data = dict(hit[1])
                data["from_cache"] = True
                data["stale"] = True       # 背景已在重算，下次請求取得新結果
                return "ready", data
            self._results.pop(key, None)
        return "computing", None


passes_service = PassesService()
