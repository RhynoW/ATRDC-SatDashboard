"""SupGP 歷史存檔（tools/update_satcat.py archive_supgp）：Alpha-5 編號、曆元解析、同顆同曆元去重。"""
import sys
from datetime import datetime, timezone
from pathlib import Path

import duckdb

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP / "tools"))
import update_satcat as u  # noqa: E402

L1 = "1 60931U 24154A   26329.50000000  .00010000  00000+0  50000-3 0  9990"
L2 = "2 60931  43.0000 100.0000 0001000  90.0000 270.0000 15.30000000 10000"


def test_norad5_and_epoch():
    assert u._norad5("60931") == 60931
    assert u._norad5("A0001") == 100001
    assert u._norad5("Z9999") == 339999
    assert u._norad5("I0001") is None
    assert u._tle_epoch(L1) == datetime(2026, 11, 25, 12, tzinfo=timezone.utc)


def test_archive_dedup(tmp_path):
    p = tmp_path / "h.duckdb"
    l1b = L1.replace("26329.50000000", "26330.00000000")
    assert u.archive_supgp([["starlink", "STARLINK-11204", L1, L2]], "2026-11-26T00:00:00Z", p) == (1, 1)
    # 同一曆元再存一次不重複；新曆元新增
    assert u.archive_supgp([["starlink", "STARLINK-11204", L1, L2], ["starlink", "STARLINK-11204", l1b, L2]], "2026-11-26T08:00:00Z", p) == (1, 2)
    con = duckdb.connect(str(p), read_only=True)
    assert con.execute("select fetched_at from supgp_hist order by epoch_utc").fetchall()[0][0] == "2026-11-26T00:00:00Z"
    con.close()


def _rows(p):
    con = duckdb.connect(str(p), read_only=True)
    try:
        return con.execute("select file, product, line2, downloaded_at from supgp_hist order by norad_id, epoch_utc").fetchall()
    finally:
        con.close()


def test_pred_overwrite_fit_keep(tmp_path):
    p = tmp_path / "h.duckdb"
    l2b = L2.replace("15.30000000", "15.30100000")
    # 擬合：曆元 11-25 12:00 早於下載時間 → fit，第二次不同內容不覆蓋
    u.archive_supgp([["starlink", "S", L1, L2]], "2026-11-26T00:00:00Z", p, {"starlink": "2026-11-26T00:00:00Z"})
    u.archive_supgp([["starlink", "S", L1, l2b]], "2026-11-26T08:00:00Z", p, {"starlink": "2026-11-26T08:00:00Z"})
    assert _rows(p) == [("starlink", "fit", L2, "2026-11-26T00:00:00Z")]
    # 預報：iss 整檔視為預報，同曆元以較新下載覆蓋；較舊的下載不回寫
    q = tmp_path / "q.duckdb"
    u.archive_supgp([["iss", "ISS", L1, L2]], "2026-11-26T00:00:00Z", q, {"iss": "2026-11-26T00:00:00Z"})
    u.archive_supgp([["iss", "ISS", L1, l2b]], "2026-11-26T08:00:00Z", q, {"iss": "2026-11-26T08:00:00Z"})
    assert _rows(q) == [("iss", "pred", l2b, "2026-11-26T08:00:00Z")]
    u.archive_supgp([["iss", "ISS", L1, L2]], "2026-11-26T09:00:00Z", q, {"iss": "2026-11-26T01:00:00Z"})
    assert _rows(q)[0][2] == l2b
    # 一般檔但曆元晚於下載時間 → pred
    r = tmp_path / "r.duckdb"
    u.archive_supgp([["intelsat", "IS", L1, L2]], "2026-11-25T00:00:00Z", r, {"intelsat": "2026-11-25T00:00:00Z"})
    assert _rows(r)[0][1] == "pred"


def test_schema_upgrade(tmp_path):
    p = tmp_path / "old.duckdb"
    con = duckdb.connect(str(p))
    con.execute("""CREATE TABLE supgp_hist (norad_id INTEGER, epoch_utc TIMESTAMP, file VARCHAR, name VARCHAR,
                   line1 VARCHAR, line2 VARCHAR, fetched_at VARCHAR, PRIMARY KEY (norad_id, epoch_utc))""")
    con.execute("INSERT INTO supgp_hist VALUES (60931, '2026-11-25 12:00:00', 'gps', 'G', ?, ?, '2026-11-26T00:00:00Z')", [L1, L2])
    con.close()
    l1b = L1.replace("26329.50000000", "26330.00000000")
    assert u.archive_supgp([["starlink", "S", l1b, L2]], "2026-11-26T08:00:00Z", p) == (1, 2)
    assert [r[:2] for r in _rows(p)] == [("gps", "pred"), ("starlink", "fit")]
    assert _rows(p)[0][3] is None


def test_coverage_warns(tmp_path):
    p = tmp_path / "h.duckdb"
    u.archive_supgp([["starlink", "S", L1, L2]], "2026-11-26T00:00:00Z", p)
    warn = u.supgp_coverage(days=2, path=p)
    assert "starlink" in warn and "oneweb" in warn   # 舊資料與無資料都要警告
