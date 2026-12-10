"""SEO：robots.txt、sitemap.xml、頁面注入的 meta／OG／JSON-LD。"""
import json
import re
import xml.etree.ElementTree as ET

import pytest

from scenario04 import create_app


@pytest.fixture(scope="module")
def client():
    app = create_app()
    app.config["TESTING"] = True
    with app.test_client() as c:
        yield c


def test_robots(client):
    r = client.get("/robots.txt", base_url="https://example.hf.space")
    assert r.status_code == 200 and r.mimetype == "text/plain"
    body = r.get_data(as_text=True)
    assert "Disallow: /api/" in body
    assert "Sitemap: https://example.hf.space/sitemap.xml" in body


def test_sitemap(client):
    r = client.get("/sitemap.xml", base_url="https://example.hf.space")
    assert r.status_code == 200 and r.mimetype == "application/xml"
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    locs = [e.text for e in ET.fromstring(r.data).findall("s:url/s:loc", ns)]
    assert "https://example.hf.space/" in locs
    assert "https://example.hf.space/tracker" in locs
    assert any(u.startswith("https://example.hf.space/story/") for u in locs)
    assert all(u.startswith("https://example.hf.space/") for u in locs)


def test_index_meta(client):
    html = client.get("/").get_data(as_text=True)
    assert html.count('name="description"') == 1
    assert 'property="og:image"' in html and "og_cover.jpg" in html
    assert 'name="twitter:card"' in html
    ld = re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
    assert json.loads(ld.group(1))["@type"] == "WebApplication"
    assert 'rel="canonical"' not in html          # HF 標頭已給 canonical
    assert html.index('name="description"') < html.index("</head>")


def test_story_page_title(client):
    sid = client.get("/api/story/list").get_json()[0]["id"]
    html = client.get(f"/story/{sid}").get_data(as_text=True)
    assert "| SatDashboard</title>" in html
    assert 'property="og:title"' in html


def test_no_inject_on_api_and_unknown(client):
    assert 'og:title' not in client.get("/api/story/list").get_data(as_text=True)
    assert client.get("/static/img/og_cover.jpg").status_code == 200


def test_verification_env(client, monkeypatch):
    monkeypatch.setenv("GOOGLE_SITE_VERIFICATION", "abc123")
    html = client.get("/tracker").get_data(as_text=True)
    assert '<meta name="google-site-verification" content="abc123">' in html


def test_https_behind_proxy(client):
    # HF 代理以 http 轉進來、不帶 X-Forwarded-Proto：對外網址仍應為 https
    body = client.get("/robots.txt", base_url="http://x.hf.space").get_data(as_text=True)
    assert "Sitemap: https://x.hf.space/sitemap.xml" in body
    body = client.get("/robots.txt", base_url="http://127.0.0.1:5013").get_data(as_text=True)
    assert "Sitemap: http://127.0.0.1:5013/sitemap.xml" in body


def test_google_verification_file(client):
    r = client.get("/google0c97d983b6e0d700.html")
    assert r.status_code == 200
    assert r.get_data(as_text=True) == "google-site-verification: google0c97d983b6e0d700.html"
    assert 'og:title' not in r.get_data(as_text=True)
    assert client.get("/google0000000000000000.html").status_code == 404


I18N = "https://rhynowu-atrdc-satdashboard-i18n.hf.space"


def test_i18n_host_english_meta(client):
    html = client.get("/", base_url=I18N).get_data(as_text=True)
    assert 'property="og:locale" content="en_US"' in html
    assert 'og:locale:alternate" content="zh_TW"' in html
    assert "Free online space situational awareness" in html
    assert "<title>SatDashboard — Live 3D Satellite Tracker" in html
    assert "Conjunction Analysis | SatDashboard</title>" not in html   # 品牌名不重複
    ld = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S).group(1))
    assert ld["inLanguage"][0] == "en"
    assert "Satellite tracker</a>" in html           # 英文 noscript
    assert "本頁需啟用 JavaScript" not in html
    t = client.get("/starlink", base_url=I18N).get_data(as_text=True)
    assert 'og:title" content="Starlink Coverage Analysis' in t


def test_zh_host_unchanged(client):
    html = client.get("/", base_url="https://rhynowu-atrdc-satdashboard.hf.space").get_data(as_text=True)
    assert 'property="og:locale" content="zh_TW"' in html
    assert "本頁需啟用 JavaScript" in html
    assert "Satellite tracker</a>" not in html


def test_i18n_story_keeps_story_language(client):
    sid = client.get("/api/story/list").get_json()[0]["id"]
    html = client.get(f"/story/{sid}", base_url=I18N).get_data(as_text=True)
    assert 'og:locale" content="en_US"' not in html
    assert "| SatDashboard</title>" in html


def test_seo_lang_env_override(client, monkeypatch):
    monkeypatch.setenv("SEO_LANG", "en")
    html = client.get("/game").get_data(as_text=True)
    assert 'og:title" content="Debris Cascade' in html


def test_i18n_default_english_ui(client):
    for path in ("/", "/starlink", "/game", "/rpo/cases", "/story"):
        html = client.get(path, base_url=I18N).get_data(as_text=True)
        assert html.count("window.SITE_LANG_DEFAULT='en'") == 1, path
        assert html.index("window.SITE_LANG_DEFAULT='en'") < html.index("</head>")
    zh = client.get("/", base_url="https://rhynowu-atrdc-satdashboard.hf.space").get_data(as_text=True)
    assert "SITE_LANG_DEFAULT='en'" not in zh


def test_i18n_chinese_only_pages_keep_zh_meta(client):
    for path in ("/manual", "/lab"):
        html = client.get(path, base_url=I18N).get_data(as_text=True)
        assert 'og:locale" content="zh_TW"' in html, path


def test_js_default_lang_hooks():
    from pathlib import Path
    root = Path(__file__).resolve().parents[1] / "scenario04" / "web"
    for f in ("static/js/globe.js", "static/js/starlink.js", "static/js/story.js", "static/js/game_core.js",
              "static/js/orbit.js", "static/js/taipei.js", "static/js/track.js", "static/js/rpo3d.js",
              "templates/cable.html", "templates/orbit_tuner.html", "templates/rpo_cases.html", "templates/rpo3d.html"):
        assert "SITE_LANG_DEFAULT" in (root / f).read_text(encoding="utf-8"), f


def test_i18n_tracker_english_meta(client):
    html = client.get("/tracker", base_url=I18N).get_data(as_text=True)
    assert 'og:title" content="Satellite Tracker' in html
    assert "window.SITE_LANG_DEFAULT='en'" in html
    assert 'data-i18n="brand"' in html and 'id="lang"' in html


def test_i18n_forecast_english(client):
    html = client.get("/forecast", base_url=I18N).get_data(as_text=True)
    assert 'og:locale" content="en_US"' in html
    assert html.count("window.SITE_LANG_DEFAULT='en'") == 1
    assert "forecast_i18n.js" in html


def test_html_lang_matches_meta(client):
    import re
    en = client.get("/", base_url=I18N).get_data(as_text=True)
    assert '<html lang="en"' in en
    assert len(re.findall(r"<h1[\s>]", en)) == 1           # noscript 介紹改用 h2，只留頂列 h1
    assert "Space Situational Awareness Dashboard (Advanced)</span></h1>" in en
    zh = client.get("/").get_data(as_text=True)
    assert '<html lang="zh-TW"' in zh and "太空態勢儀表板（進階版）</span></h1>" in zh
    # 多語版的中文介面頁不改 lang
    assert '<html lang="en"' not in client.get("/manual", base_url=I18N).get_data(as_text=True)
