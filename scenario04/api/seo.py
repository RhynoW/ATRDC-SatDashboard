"""搜尋引擎最佳化（SEO）：robots.txt、sitemap.xml，與每頁注入的 meta／Open Graph／JSON-LD。

做法：after_app_request 對 text/html 回應在 </head> 前插入 SEO 區塊（頁面已有 meta description 者略過），
各模板不必逐一修改。不輸出 HTML canonical：HF 代理已對每個 hf.space 回應加
`Link: <https://huggingface.co/spaces/...>; rel="canonical"`，再加會互相衝突。

語言：多語版 Space（主機名含 "i18n"）輸出英文 meta，其餘輸出繁中；可用環境變數 SEO_LANG=zh|en 強制指定。
StoryMap 案例沒有英文標題，案例頁一律沿用案例本身的語言（JSON 的 lang 欄位，預設繁中）。

搜尋引擎驗證（選用，HF Space 設為 Variables）：
  GOOGLE_SITE_VERIFICATION  Google Search Console「HTML 標記」的 content 值
  BING_SITE_VERIFICATION    Bing Webmaster msvalidate.01 的 content 值
"""
from __future__ import annotations

import json
import os
import re
from datetime import date
from html import escape

from flask import Blueprint, Response, request

bp = Blueprint("seo", __name__)

SITE_NAME = "ATRDC SatDashboard 太空態勢儀表板"
DEFAULT_DESC = ("免費線上太空態勢感知（SSA）儀表板：3D 地球即時顯示全目錄衛星位置（SGP4）、"
                "衛星接近與碰撞機率、過頂預報、單顆衛星追蹤、Starlink 台灣服務分析、"
                "StoryMap 太空事件案例與碎片連鎖模擬。")
KEYWORDS = ("太空態勢感知, SSA, SDA, 衛星追蹤, 衛星即時位置, TLE, SGP4, 衛星過頂預報, "
            "衛星碰撞, 接近分析, Starlink, 低軌衛星, 太空碎片, 凱斯勒效應, CesiumJS, 台灣")
OG_IMAGE = "static/img/og_cover.jpg"

# 路徑 → (標題, 描述)；標題用於 og:title（<title> 仍由模板決定）
PAGES: dict[str, tuple[str, str]] = {
    "/": ("太空態勢儀表板 — 3D 衛星即時位置與接近分析",
          DEFAULT_DESC),
    "/tracker": ("衛星追蹤 — 單顆衛星 3D 即時追蹤與過境倒數",
                 "輸入衛星名稱或 NORAD 編號，3D 地球即時追蹤單顆衛星：軌道根數、地面軌跡、觀測站仰角、"
                 "未來 24 小時過境與地影事件、附近接近目標。"),
    "/track": ("衛星地面軌跡 — 單顆衛星 2D 即時位置",
               "單顆衛星 2D 地面軌跡與即時位置、高度、速度，瀏覽器端 SGP4 計算。"),
    "/forecast": ("衛星過頂預報 — 多地點、最長 62 天",
                  "多中心點衛星過頂預報：仰角門檻、可偵照判定、日照與日出日落，並以歷史 TLE 估算預報誤差，可匯出 CSV。"),
    "/starlink": ("Starlink 台灣服務能力分析",
                  "Starlink 在台灣上空的幾何可用性、RTT 下限估算、天空密度、遮蔽模擬、顆數普查、V3 佈署與離軌名單。"),
    "/story": ("StoryMap 太空事件案例",
               "以 3D 地球敘事呈現太空事件：導航與通訊星系、軌道機動、衛星解體、軍用偵察衛星、發射紀錄等案例。"),
    "/rpo": ("RPO 相對接近 — 兩衛星 3D 接近與碰撞機率",
             "近距離衛星配對的 3D 相對運動、3σ 誤差橢球與碰撞機率（Pc），可切換衛星視角。"),
    "/rpo/cases": ("RPO 案例總覽 — 衛星近距離接近事件",
                   "衛星近距離接近（RPO）案例總覽：相對距離、碰撞機率與 3D 重播。"),
    "/game": ("碎片連鎖 — 太空碎片與凱斯勒效應模擬遊戲",
              "以 NASA 標準解體模型與蒙地卡羅模擬衛星解體與凱斯勒連鎖，體驗太空碎片緩解決策。中／英／日。"),
    "/game1": ("天文觀測夢魘（兒童版）— 衛星越來越多，望遠鏡拍到什麼？",
               "給 12 歲兒童的太空小遊戲：選地點、望遠鏡與衛星數量，拍一張模擬星空照片，看衛星光跡。中／英／日／馬來文。"),
    "/game2": ("衛星相撞（兒童版）— 碎片會飛去哪裡？",
               "給 12 歲兒童的太空小遊戲：選擇誰撞誰、怎麼撞，看碎片數量、速度與 3D 碎片雲。中／英／日／馬來文。"),
    "/game3": ("碎片連鎖（兒童版）— 衛星爆炸會引發連鎖碰撞嗎？",
               "給 12 歲兒童的太空小遊戲：引爆一顆衛星，模擬 10 年內碎片與連鎖碰撞。中／英／日／馬來文。"),
    "/game4": ("百萬顆衛星的未來（兒童版）— 50 年後太空還安全嗎？",
               "給 12 歲兒童的太空小遊戲：當太空交通警察選一個規則，快轉 50 年看碎片變化。中／英／日／馬來文。"),
    "/lab": ("會合與機動實驗室 — Conjunction & Maneuver Lab",
             "衛星會合篩選、碰撞機率與避撞機動的互動實驗室。"),
    "/orbit": ("衛星軌道要素歷史 — 半長軸、傾角、升交點",
               "單顆衛星軌道要素（SMA、傾角、RAAN、近地點幅角）歷史圖，觀察軌道機動與衰減。"),
    "/orbit-tuner": ("軌道六參數調整器 — Orbit Tuner",
                     "互動調整古典軌道六要素（a、e、i、Ω、ω、ν），即時在 3D 地球繪出軌道並產生 STK 指令。"),
    "/taipei": ("台北上空衛星覆蓋分析",
                "各類衛星通過台北上空的時間軸、仰角分布與地面站覆蓋。"),
    "/cable": ("全球海纜態勢 — 台灣海纜與斷纜事件地圖",
               "全球海底電纜互動地圖，標示台灣海纜與斷纜事件。"),
    "/satadmin": ("衛星管理 — 名稱查詢、OBJECT A/B/C 命名推論",
                  "依 NORAD 編號或名稱查詢衛星、OBJECT A/B/C 命名推論、群組管理與 SATCAT 每日異動。"),
    "/obs": ("衛星觀測與身分驗證",
             "觀測紀錄、軌道解與身分主張的交叉驗證：觀測殘差、軌道比對與同次發射物體判讀。"),
    "/launch": ("一箭多星軌道驗證",
                "同次發射物體依軌道分群、沿軌順序、升軌與衰減偵測，並以 SupGP 星曆比對編號互換。"),
    "/manual": ("SatDashboard 操作手冊",
                "ATRDC SatDashboard 太空態勢儀表板完整操作說明，另有可下載的 PDF 版。"),
}

# sitemap 收錄的頁面（不含需參數才有內容者）與相對優先度
SITEMAP: list[tuple[str, str]] = [
    ("/", "1.0"), ("/tracker", "0.9"), ("/story", "0.9"), ("/forecast", "0.8"), ("/starlink", "0.8"),
    ("/game", "0.8"), ("/game1", "0.7"), ("/game2", "0.7"), ("/game3", "0.7"), ("/game4", "0.7"), ("/rpo/cases", "0.7"), ("/rpo", "0.6"), ("/lab", "0.6"), ("/orbit-tuner", "0.6"),
    ("/satadmin", "0.6"), ("/launch", "0.6"), ("/obs", "0.5"), ("/taipei", "0.5"), ("/cable", "0.5"),
    ("/orbit", "0.5"), ("/track", "0.5"), ("/manual", "0.7"),
]

# ── 英文版（多語版 Space）────────────────────────────────────────────────────
SITE_NAME_EN = "ATRDC SatDashboard — Space Situational Awareness"
DEFAULT_DESC_EN = ("Free online space situational awareness (SSA) dashboard: live 3D positions of the full "
                   "satellite catalog (SGP4), conjunction screening and collision probability, satellite pass "
                   "prediction, single-satellite tracker, Starlink coverage over Taiwan, StoryMap case studies "
                   "and a Kessler-syndrome debris simulation. English, Chinese and Japanese.")
KEYWORDS_EN = ("space situational awareness, SSA, SDA, satellite tracker, live satellite map, TLE, SGP4, "
               "satellite pass prediction, conjunction analysis, collision probability, Starlink, LEO, "
               "space debris, Kessler syndrome, CesiumJS, Taiwan")
PAGES_EN: dict[str, tuple[str, str]] = {
    "/": ("SatDashboard — Live 3D Satellite Tracker & Conjunction Analysis", DEFAULT_DESC_EN),
    "/tracker": ("Satellite Tracker — Live 3D Tracking & Pass Countdown",
                 "Track any satellite by name or NORAD ID on a 3D globe: orbital elements, ground track, "
                 "station elevation, passes and eclipse events in the next 24 hours, and nearby objects."),
    "/track": ("Satellite Ground Track — Live 2D Position",
               "2D ground track and live position, altitude and speed of a single satellite, computed in the browser with SGP4."),
    "/forecast": ("Satellite Pass Prediction — Multiple Sites, Up to 62 Days",
                  "Satellite pass forecasts for multiple sites: elevation mask, imaging opportunity, sunlight and "
                  "sunrise/sunset, with forecast error estimated from historical TLEs. CSV export."),
    "/starlink": ("Starlink Coverage Analysis over Taiwan",
                  "Starlink geometric availability over Taiwan, RTT lower bound, sky density, obstruction "
                  "simulation, constellation census, V3 deployment and deorbit list."),
    "/story": ("StoryMap — Space Event Case Studies",
               "3D globe story maps of space events: navigation and communication constellations, orbital "
               "maneuvers, satellite breakups, military reconnaissance satellites and launches."),
    "/rpo": ("RPO — 3D Relative Approach & Collision Probability",
             "3D relative motion of close satellite pairs with 3-sigma covariance ellipsoids and collision probability (Pc)."),
    "/rpo/cases": ("RPO Case Studies — Close Approaches between Satellites",
                   "Rendezvous and proximity operations (RPO) cases: miss distance, collision probability and 3D replay."),
    "/game": ("Debris Cascade — Space Debris & Kessler Syndrome Game",
              "Simulate satellite breakups (NASA Standard Breakup Model) and Kessler cascades with Monte Carlo, "
              "and try debris-mitigation decisions. English, Chinese and Japanese."),
    "/game1": ("Astronomer's Nightmare (Kids) — What Will Telescopes See with More Satellites?",
               "A space mini-game for kids aged 12: pick a place, a telescope and how many satellites, then take a simulated photo of the night sky. English, Chinese, Japanese and Malay."),
    "/game2": ("Satellite Crash (Kids) — Where Does the Debris Go?",
               "A space mini-game for kids aged 12: choose who crashes and how, then see the debris count, crash speed and a 3D debris cloud. English, Chinese, Japanese and Malay."),
    "/game3": ("Debris Chain Reaction (Kids) — Can One Explosion Start a Cascade?",
               "A space mini-game for kids aged 12: blow up a satellite and simulate 10 years of debris and chain-reaction crashes. English, Chinese, Japanese and Malay."),
    "/game4": ("A Million Satellites (Kids) — Will Space Be Safe in 50 Years?",
               "A space mini-game for kids aged 12: be the space traffic police, pick a rule and fast-forward 50 years. English, Chinese, Japanese and Malay."),
    "/lab": ("Conjunction & Maneuver Lab",
             "Interactive lab for conjunction screening, collision probability and collision-avoidance maneuvers."),
    "/orbit": ("Orbital Element History — SMA, Inclination, RAAN",
               "History of a satellite's orbital elements (SMA, inclination, RAAN, argument of perigee) to spot maneuvers and decay."),
    "/orbit-tuner": ("Orbit Tuner — Classical Orbital Elements",
                     "Adjust the six classical orbital elements (a, e, i, Ω, ω, ν) and see the orbit on a 3D globe, with STK commands."),
    "/taipei": ("Satellite Coverage over Taipei",
                "Timeline of satellite passes over Taipei by category, elevation distribution and ground-station coverage."),
    "/cable": ("Global Submarine Cables — Taiwan Cables & Outages",
               "Interactive map of submarine cables with Taiwan cable routes and outage events."),
    "/satadmin": ("Satellite Catalog Manager — Names & OBJECT A/B/C Identification",
                  "Look up satellites by NORAD ID or name, infer OBJECT A/B/C identities, manage groups and review daily SATCAT changes."),
    "/obs": ("Satellite Observations & Identity Verification",
             "Cross-check observations, orbit solutions and identity claims: residuals, orbit comparison and launch-group matching."),
    "/launch": ("Multi-Satellite Launch Verification",
                "Group objects from the same launch by orbit, along-track order, orbit raising and decay, and detect cross-tagged IDs with SupGP."),
    "/manual": ("SatDashboard User Manual",
                "Complete user manual of ATRDC SatDashboard, with a downloadable PDF version (in Chinese)."),
}
_OG_LOCALE = {"zh": "zh_TW", "en": "en_US", "ja": "ja_JP"}
# 有英文介面的頁面：多語版預設英文介面（window.SITE_LANG_DEFAULT）且輸出英文 meta。
# 其餘頁面（過頂預報、衛星管理、觀測、一箭多星、手冊、StoryMap 內容、實驗室）介面為中文，meta 維持繁中。
_EN_UI = {"/", "/starlink", "/rpo", "/rpo/cases", "/game", "/game1", "/game2", "/game3", "/game4", "/orbit", "/orbit-tuner", "/taipei", "/cable", "/track", "/tracker", "/forecast"}
_HEAD_RE = re.compile(r"<head(\s[^>]*)?>", re.I)
_LANG_SCRIPT = "<script>window.SITE_LANG_DEFAULT='en';</script>"
_HTML_LANG_RE = re.compile(r'<html\s+lang="[^"]*"', re.I)
_HTML_LANG = {"zh": "zh-TW", "en": "en", "ja": "ja"}

_NOINDEX_PREFIXES = ("/api/", "/cesium/", "/static/")


def _lang() -> str:
    """meta 語言：SEO_LANG 環境變數優先，否則多語版 Space（主機名含 i18n）為英文。"""
    v = os.environ.get("SEO_LANG", "").strip().lower()
    if v in ("zh", "en"):
        return v
    return "en" if "i18n" in request.host.lower() else "zh"


def _base() -> str:
    """對外網址根。HF 代理不帶 X-Forwarded-Proto（Flask 看到的是 http），故非本機一律 https。"""
    host = request.host
    local = host.split(":")[0] in ("localhost", "127.0.0.1", "::1", "[::1]")
    proto = request.headers.get("X-Forwarded-Proto", "").split(",")[0].strip() or ("http" if local else "https")
    return f"{proto}://{host}"


def _story(sid: str) -> dict | None:
    from .story import _find
    try:
        return _find(sid)
    except Exception:                       # noqa: BLE001 — SEO 不可影響頁面
        return None


def _meta_for(path: str, lang: str = "zh") -> tuple[str, str, str] | None:
    """回傳 (og:title, 描述, meta 語言)。"""
    pages = PAGES_EN if lang == "en" else PAGES
    if path.startswith("/story/"):
        d = _story(path[len("/story/"):])
        if d:
            title = d.get("title") or d["id"]
            # 案例內容沒有英文版：沿用案例本身語言
            slang = str(d.get("lang") or "zh").lower()[:2]
            slang = slang if slang in _OG_LOCALE else "zh"
            desc = d.get("subtitle") or PAGES["/story"][1]
            return f"{title} — StoryMap", desc, slang
        return (*pages["/story"], lang)
    key = path.rstrip("/") or "/"
    if lang == "en" and key not in _EN_UI:
        pages, lang = PAGES, "zh"
    m = pages.get(key)
    return (*m, lang) if m else None


def _block(path: str, title: str, desc: str, lang: str = "zh") -> str:
    en = lang == "en"
    site, kw, ddesc = (SITE_NAME_EN, KEYWORDS_EN, DEFAULT_DESC_EN) if en else (SITE_NAME, KEYWORDS, DEFAULT_DESC)
    base = _base()
    url = base + path
    img = f"{base}/{OG_IMAGE}"
    e = lambda s: escape(s, quote=True)     # noqa: E731
    parts = [
        f'<meta name="description" content="{e(desc)}">',
        f'<meta name="keywords" content="{e(kw)}">',
        '<meta name="robots" content="index,follow,max-image-preview:large">',
        '<meta property="og:type" content="website">',
        f'<meta property="og:site_name" content="{e(site)}">',
        f'<meta property="og:title" content="{e(title)}">',
        f'<meta property="og:description" content="{e(desc)}">',
        f'<meta property="og:url" content="{e(url)}">',
        f'<meta property="og:image" content="{e(img)}">',
        '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">',
        f'<meta property="og:locale" content="{_OG_LOCALE.get(lang, "zh_TW")}">',
        *[f'<meta property="og:locale:alternate" content="{v}">' for k, v in _OG_LOCALE.items() if k != lang],
        '<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:title" content="{e(title)}">',
        f'<meta name="twitter:description" content="{e(desc)}">',
        f'<meta name="twitter:image" content="{e(img)}">',
    ]
    for env, name in (("GOOGLE_SITE_VERIFICATION", "google-site-verification"),
                      ("BING_SITE_VERIFICATION", "msvalidate.01")):
        v = os.environ.get(env, "").strip()
        if v:
            parts.append(f'<meta name="{name}" content="{e(v)}">')
    if path == "/":
        ld = {
            "@context": "https://schema.org", "@type": "WebApplication",
            "name": site, "alternateName": "SatDashboard", "url": base + "/",
            "description": ddesc, "applicationCategory": "ScientificApplication",
            "operatingSystem": "Web browser", "inLanguage": ["en", "zh-TW", "ja"] if en else ["zh-TW", "en", "ja"],
            "isAccessibleForFree": True, "image": img,
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "TWD"},
            "keywords": kw,
        }
        # </ 跳脫，避免字串內容提前結束 <script>
        parts.append('<script type="application/ld+json">'
                     + json.dumps(ld, ensure_ascii=False).replace("</", "<\\/") + "</script>")
    return "\n".join(parts) + "\n"


@bp.app_context_processor
def _inject_seo_lang():
    """模板可用 seo_lang（globe.html 的 noscript 介紹依此切換中英文）。"""
    try:
        return {"seo_lang": _lang()}
    except RuntimeError:                    # 無 request context
        return {"seo_lang": "zh"}


_TITLE_RE = re.compile(r"<title>.*?</title>", re.S)


@bp.after_app_request
def _inject_seo(resp: Response) -> Response:
    if (request.method != "GET" or resp.status_code != 200 or resp.direct_passthrough
            or resp.is_streamed or not resp.mimetype == "text/html"
            or request.path.startswith(_NOINDEX_PREFIXES)):
        return resp
    site_lang = _lang()
    meta = _meta_for(request.path, site_lang)
    if meta is None and site_lang != "en":
        return resp
    try:
        html = resp.get_data(as_text=True)
    except Exception:                       # noqa: BLE001
        return resp
    if site_lang == "en" and _LANG_SCRIPT not in html:
        # 多語版：沒有語言記錄時預設英文介面（各頁 JS 以 localStorage || SITE_LANG_DEFAULT || 'zh' 決定）
        html = _HEAD_RE.sub(lambda m: m.group(0) + _LANG_SCRIPT, html, count=1)
    if meta is not None and meta[2] != "zh":
        # 模板一律寫 lang="zh-TW"；英文介面頁（或其他語言的案例頁）改成實際語言，避免與英文 meta 矛盾
        html = _HTML_LANG_RE.sub(f'<html lang="{_HTML_LANG.get(meta[2], meta[2])}"', html, count=1)
    if meta is None or "</head>" not in html or 'name="description"' in html:
        resp.set_data(html)
        return resp
    title, desc, lang = meta
    if request.path.startswith("/story/") or lang == "en":
        # 案例頁改為案例標題；英文 meta 時 <title> 也換成英文（搜尋結果顯示用）
        full = title if "SatDashboard" in title else f"{title} | SatDashboard"
        html = _TITLE_RE.sub(f"<title>{escape(full)}</title>", html, count=1)
    resp.set_data(html.replace("</head>", _block(request.path, title, desc, lang) + "</head>", 1))
    return resp


# Google Search Console「HTML 檔案」驗證：網站根目錄 /google<token>.html，內容固定一行。
# 預設為本專案帳號的驗證檔；可用 GOOGLE_VERIFICATION_FILES（逗號分隔 token）覆寫或追加。
_GOOGLE_FILE_TOKENS = {"0c97d983b6e0d700"}


@bp.get("/google<token>.html")
def google_verification_file(token: str):
    extra = {t.strip() for t in os.environ.get("GOOGLE_VERIFICATION_FILES", "").split(",") if t.strip()}
    if token not in (_GOOGLE_FILE_TOKENS | extra):
        return Response("Not Found", status=404, mimetype="text/plain")
    return Response(f"google-site-verification: google{token}.html", mimetype="text/html")


@bp.get("/robots.txt")
def robots_txt():
    body = ("User-agent: *\n"
            "Allow: /\n"
            "Disallow: /api/\n"
            "Disallow: /cesium/\n"
            f"Sitemap: {_base()}/sitemap.xml\n")
    return Response(body, mimetype="text/plain", headers={"Cache-Control": "public, max-age=86400"})


@bp.get("/sitemap.xml")
def sitemap_xml():
    from .story import _load_all
    base = _base()
    today = date.today().isoformat()
    urls = [(base + p, today, pr) for p, pr in SITEMAP]
    try:
        stories = _load_all()
    except Exception:                       # noqa: BLE001
        stories = []
    for d in stories:
        upd = str(d.get("updated", ""))[:10]
        urls.append((f"{base}/story/{d['id']}", upd if re.fullmatch(r"\d{4}-\d\d-\d\d", upd) else today, "0.8"))
    rows = "".join(f"<url><loc>{escape(u)}</loc><lastmod>{m}</lastmod><priority>{p}</priority></url>\n"
                   for u, m, p in urls)
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + rows + "</urlset>\n")
    return Response(xml, mimetype="application/xml", headers={"Cache-Control": "public, max-age=3600"})
