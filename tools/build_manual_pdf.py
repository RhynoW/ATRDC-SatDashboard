"""操作手冊 HTML → PDF（/manual.pdf）：目錄與章節互相參照可點選，含 PDF 書籤（大綱）與頁碼。

先跑 tools/build_manual.py 產生 scenario04/web/templates/manual.html，再跑本檔：

  py -3.13 tools/build_manual_pdf.py

輸出 scenario04/web/static/docs/SatDashboard_manual.pdf（線上版 /manual.pdf）；
若旁邊有 RUST_SatDashboard，同時複製到 RUST_SatDashboard/web/assets/docs/（單機版內嵌於程式）。
以 Playwright Chromium 列印：內部錨點（#id）在 PDF 內成為可點連結，outline=True 依 h1～h3 產生書籤。
"""
from __future__ import annotations

import re
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "scenario04" / "web" / "templates" / "manual.html"
OUT = ROOT / "scenario04" / "web" / "static" / "docs" / "SatDashboard_manual.pdf"
RUST = ROOT.parent / "RUST_SatDashboard" / "web" / "assets" / "docs" / "SatDashboard_manual.pdf"

PRINT_CSS = """
<style>
@page{size:A4;margin:16mm 14mm 18mm}
html,body{background:#fff!important;color:#1b2430!important;font:10.5pt/1.65 "Microsoft JhengHei","Noto Sans TC",sans-serif}
.layout{display:block!important;max-width:none!important;padding:0!important}
.cover{padding:70mm 0 0;text-align:left;break-after:page}
.cover h1{font-size:28pt;color:#0b2545!important;border:0;margin:0 0 8mm}
.cover blockquote{background:#eef4fa!important;border-left:3pt solid #0b5cad!important;color:#1b2430!important}
nav.toc{display:block!important;position:static!important;max-height:none!important;background:none!important;border:0!important;
  padding:0!important;font-size:10.5pt;break-after:page;overflow:visible!important}
nav.toc .home{display:none!important}
nav.toc .toctitle{font-size:18pt;font-weight:700;color:#0b2545;margin:0 0 4mm}
nav.toc a{color:#0b2545!important;padding:1pt 0}
nav.toc>ul>li{margin-top:3pt}
nav.toc>ul>li>a{font-weight:700}
nav.toc ul ul a{color:#3c4a5c!important}
h1,h2,h3{color:#0b2545!important;break-after:avoid}
h2{break-before:page;border-top:0!important;border-bottom:1.5pt solid #0b5cad;padding-bottom:2pt;margin-top:0!important}
h3{color:#0b5cad!important}
a{color:#0b5cad!important}
table{display:table!important;width:100%;font-size:9pt;overflow:visible!important}
tr{break-inside:avoid}
th{background:#eef2f6!important;color:#1b2430!important}
th,td{border:0.6pt solid #b8c2cf!important}
code{background:#eef2f6!important;color:#1b2430}
pre{background:#f5f7fa!important;border-color:#d0d7e0!important;white-space:pre-wrap}
blockquote{background:#eef4fa!important;color:#1b2430!important}
</style>
"""


def main() -> None:
    html = SRC.read_text(encoding="utf-8")
    # 封面：手冊標題（第一個 h1）與其後的適用版本說明移到目錄前
    m = re.search(r"<h1[^>]*>.*?</h1>\s*(<blockquote>.*?</blockquote>)?", html, re.S)
    if not m:
        raise SystemExit("manual.html 找不到 h1")
    cover = m.group(0)
    html = html[:m.start()] + html[m.end():]
    html = html.replace('<nav class="toc">', '<section class="cover">' + cover + '</section>\n<nav class="toc"><div class="toctitle">目錄</div>', 1)
    html = html.replace("</head>", PRINT_CSS + "</head>", 1)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        pg.set_content(html, wait_until="load")
        pg.emulate_media(media="print")
        pg.pdf(path=str(OUT), format="A4", print_background=True, outline=True, tagged=True,
               display_header_footer=True,
               header_template="<span></span>",
               footer_template='<div style="width:100%;font:8pt Microsoft JhengHei,sans-serif;color:#7d8794;text-align:center">'
                               'ATRDC SatDashboard 操作手冊　<span class="pageNumber"></span> / <span class="totalPages"></span></div>',
               margin={"top": "16mm", "bottom": "18mm", "left": "14mm", "right": "14mm"})
        b.close()
    print(f"{SRC.relative_to(ROOT)} → {OUT.relative_to(ROOT)}（{OUT.stat().st_size / 1e6:.2f} MB）")
    if RUST.parent.parent.exists():
        RUST.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(OUT, RUST)
        print(f"→ {RUST}")


if __name__ == "__main__":
    main()
