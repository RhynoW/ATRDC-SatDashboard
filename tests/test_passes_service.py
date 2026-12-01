"""PassesService 結果時效：10 分鐘內直接回、10–60 分鐘回舊結果並背景重算、超過 60 分鐘重新計算。

原本結果永久有效，伺服器連續執行一天後 /api/taipei_passes 回傳的全是已過去的過頂。
"""
import concurrent.futures

from scenario04.services import passes_service as ps


class _Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def _svc(monkeypatch):
    clock = _Clock()
    monkeypatch.setattr(ps.time, "monotonic", clock)
    n = {"calls": 0}

    def fake_predict(hours, step, mask):
        n["calls"] += 1
        return {"run": n["calls"]}
    monkeypatch.setattr(ps, "predict_taipei_passes", fake_predict)
    svc = ps.PassesService(max_workers=1)

    def settle():
        for f in list(svc._futures.values()):
            concurrent.futures.wait([f])
    return svc, clock, n, settle


def test_fresh_then_stale_then_expired(monkeypatch):
    svc, clock, n, settle = _svc(monkeypatch)
    assert svc.get_or_submit(24, 900, 10)[0] == "computing"
    settle()
    st, d = svc.get_or_submit(24, 900, 10)
    assert st == "ready" and d["run"] == 1

    clock.t += ps.FRESH_SEC - 1                       # 仍在 10 分鐘內：直接回、不重算
    st, d = svc.get_or_submit(24, 900, 10)
    assert st == "ready" and d["run"] == 1 and "stale" not in d
    settle()
    assert n["calls"] == 1

    clock.t += 2                                      # 逾 10 分鐘：先回舊結果並在背景重算
    st, d = svc.get_or_submit(24, 900, 10)
    assert st == "ready" and d["run"] == 1 and d["stale"] is True
    settle()
    st, d = svc.get_or_submit(24, 900, 10)
    assert st == "ready" and d["run"] == 2 and "stale" not in d

    clock.t += ps.STALE_MAX_SEC + 1                   # 逾 60 分鐘：舊結果不再回傳
    assert svc.get_or_submit(24, 900, 10)[0] == "computing"
    settle()
    st, d = svc.get_or_submit(24, 900, 10)
    assert st == "ready" and d["run"] == 3


def test_error_reported_then_retried(monkeypatch):
    svc, clock, n, settle = _svc(monkeypatch)

    def boom(*a):
        raise RuntimeError("x")
    monkeypatch.setattr(ps, "predict_taipei_passes", boom)
    assert svc.get_or_submit(24, 900, 10)[0] == "computing"
    settle()
    st, d = svc.get_or_submit(24, 900, 10)
    assert st == "error" and d["error"] == "x"
    assert svc.get_or_submit(24, 900, 10)[0] == "computing"   # 下一次請求重新提交
