"""天文觀測夢魘線上版（scenario04/api/games_astro.py，Rust games_astro.rs 的 numpy 移植）"""
import numpy as np
import pytest

from scenario04.api import games_astro as ga

BASE = dict(lat=23.4686, lon=120.8736, h_km=2.862, ra_deg=250.0, dec_deg=35.0, fov_deg=3.5, exp_s=30,
            t="2026-12-26T10:15:00Z", tref="2026-12-26T10:15:00Z", night=False)
MEGA = [{"key": "starlink", "synthetic": True, "total": 100000}, {"key": "kuiper", "synthetic": True, "total": 20000},
        {"key": "qianfan", "synthetic": True, "total": 10000}]


def test_seg_hits_matches_scalar_cases():
    ax = np.array([0.0, -5.0, -5.0, -5.0, 3.0])
    ay = np.array([0.0, 0.0, 5.0, 3.0, 3.0])
    bx = np.array([9.0, 5.0, 5.0, 5.0, 4.0])
    by = np.array([9.0, 0.0, -5.0, 3.0, 4.0])
    # 端點在內、水平穿過、對角穿過、在上方平行通過、完全在外
    assert ga.seg_hits(ax, ay, bx, by, 1.0).tolist() == [True, True, True, False, False]


def test_starmind_template_about_one_million():
    w, replaced = ga.build_synthetic([{"key": "starmind", "synthetic": True, "total": 1_000_000}])
    assert 990_000 <= len(w["a"]) <= 1_010_000
    assert replaced == {"Starmind"}
    assert set(np.unique(w["group"]).tolist()) == {5}


def test_synthetic_total_capped_across_groups():
    reqs = [{"key": k, "synthetic": True, "total": 1_000_000} for k in ("starlink", "kuiper", "starmind")]
    with pytest.raises(ga.AstroError):
        ga.check_groups(reqs)
    w, _ = ga.build_synthetic(reqs)
    assert len(w["a"]) <= ga.MAX_SYNTHETIC + ga.MAX_SYNTHETIC // 100


def test_walker_radius_and_period():
    w, _ = ga.build_synthetic([{"key": "kuiper", "synthetic": True, "total": 1000}])
    r = ga.walker_pos(w, 0.0)
    assert np.allclose(np.linalg.norm(r, axis=1), w["a"])


def test_run_more_streaks_with_more_satellites():
    a = ga.run(dict(BASE, groups=MEGA), None)
    b = ga.run(dict(BASE, groups=[{"key": "starmind", "synthetic": True, "total": 1_000_000}]), None)
    assert a["objects"] == 130072 and b["objects"] > 990_000
    assert len(b["streaks"]) > len(a["streaks"]) > 0
    s = a["streaks"][0]
    assert set(s) >= {"name", "group", "kind", "mag", "omega", "range_km", "pts", "r_teme", "t_s"}
    assert s["kind"] == "假想" and len(s["pts"]) >= 2
    assert any(x["name"] == "假想 Starmind" for x in b["streaks"])


def test_bad_request():
    with pytest.raises(ga.AstroError):
        ga.run(dict(BASE, lat="x"), None)
    with pytest.raises(ga.AstroError):
        ga.run(dict(BASE, groups=[{"key": "starmind", "synthetic": True, "total": 2_000_000}]), None)
