"""兒童版太空小遊戲 /game1～/game4：每頁只載入一個遊戲、四語切換、執行鈕與結果區存在。"""
import re
from pathlib import Path

import pytest

from scenario04 import create_app

JS = Path(__file__).resolve().parents[1] / "scenario04" / "web" / "static" / "js" / "game_kids.js"


@pytest.fixture(scope="module")
def client():
    app = create_app()
    app.config["TESTING"] = True
    with app.test_client() as c:
        yield c


@pytest.mark.parametrize("n,key,panel", [(1, "astro", 's-run'), (2, "collide", 'collide-panel'),
                                         (3, "debris", 'd-run'), (4, "mega", 'mega-panel')])
def test_kid_page_loads_one_game(client, n, key, panel):
    r = client.get(f"/game{n}")
    assert r.status_code == 200
    h = r.get_data(as_text=True)
    assert f'window.GAME_ONLY = "{key}"' in h
    assert f'id="{panel}"' in h
    # 其他遊戲的面板不在這一頁
    others = {"s-run", "collide-panel", "d-run", "mega-panel"} - {panel}
    if key == "debris":
        others.discard("collide-panel")   # 碎片連鎖面板內含相撞小節的空容器
    for o in others:
        assert f'id="{o}"' not in h
    for lang in ("zh", "en", "ja", "ms"):
        assert f'data-lang="{lang}"' in h
    for i in range(1, 5):
        assert f'href="/game{i}"' in h


def test_unknown_kid_game_404(client):
    assert client.get("/game5").status_code == 404


def test_kid_strings_have_four_languages():
    """字典每個項目都有繁中、English、日本語、Bahasa Melayu 四種（選項清單則每項四種）"""
    src = JS.read_text(encoding="utf-8")
    body = src[src.index("var S = {"):src.index("function T(")]
    for m in re.finditer(r"^\s{4}(\w+): \[(.*?)\],?$", body, re.M | re.S):
        if m.group(2).lstrip().startswith("["):
            for item in re.findall(r"\[([^\[\]]*)\]", m.group(2)):
                assert len(re.findall(r'"(?:[^"\\]|\\.)*"', item)) == 4, (m.group(1), item[:40])
        else:
            assert len(re.findall(r'"(?:[^"\\]|\\.)*"', m.group(2))) == 4, m.group(1)
