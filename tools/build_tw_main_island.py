"""由 Taiwan-admin-ploygon.geojson（22 縣市，含澎湖、金門、馬祖）產生「台灣本島」行政界。

作法：把每個縣市的每一塊多邊形拆開，以共用頂點判定相鄰，取最大的相連群組＝本島
（19 縣市；臺北市、嘉義市以新北市、嘉義縣的內洞相接）。離島（澎湖、金門、馬祖、
小琉球、綠島、蘭嶼、龜山島、外傘頂洲等）不相連，自動排除。

    python tools/build_tw_main_island.py
"""
import json
from pathlib import Path

GEO = Path(__file__).resolve().parents[1] / "scenario04" / "geojson"
SRC = GEO / "Taiwan-admin-ploygon.geojson"
DST = GEO / "Taiwan-main-island-admin.geojson"
TOL = 1e-5   # 頂點比對容許（度）


def main() -> None:
    d = json.loads(SRC.read_text(encoding="utf-8-sig"))
    parts = []   # (feature 序, polygon 座標)
    for fi, f in enumerate(d["features"]):
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        parts += [(fi, p) for p in polys]
    keys = [{(round(x / TOL), round(y / TOL)) for ring in p for x, y, *_ in ring} for _, p in parts]
    par = list(range(len(parts)))

    def find(a: int) -> int:
        while par[a] != a:
            par[a] = par[par[a]]
            a = par[a]
        return a
    for i in range(len(parts)):
        for j in range(i + 1, len(parts)):
            if keys[i] & keys[j]:
                par[find(i)] = find(j)
    groups: dict[int, list[int]] = {}
    for i in range(len(parts)):
        groups.setdefault(find(i), []).append(i)
    main_ids = set(max(groups.values(), key=len))

    feats = []
    for fi, f in enumerate(d["features"]):
        polys = [p for i, (pf, p) in enumerate(parts) if pf == fi and i in main_ids]
        if not polys:
            continue
        geom = {"type": "Polygon", "coordinates": polys[0]} if len(polys) == 1 else {"type": "MultiPolygon", "coordinates": polys}
        feats.append({"type": "Feature", "properties": dict(f.get("properties") or {}), "geometry": geom})
    DST.write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":")),
                   encoding="utf-8", newline="\n")
    print(f"{DST.name}: {len(feats)} 縣市、{sum(len(f['geometry']['coordinates']) if f['geometry']['type'] == 'MultiPolygon' else 1 for f in feats)} 塊（原 {len(d['features'])} 縣市、{len(parts)} 塊）")


if __name__ == "__main__":
    main()
