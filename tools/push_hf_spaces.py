#!/usr/bin/env python3
"""把本地 master 部署到兩個 HF Space，並讓多語版使用自己的 README card。

    python tools/push_hf_spaces.py            # 推送兩個 Space 並等待重建完成
    python tools/push_hf_spaces.py --dry-run  # 只顯示會推送的 commit，不推送

兩個 Space 共用同一份程式（本地 master），差別只在 HF 卡片：
  hf       RhynoWu/ATRDC-SatDashboard       README.md（中文卡片，也是 GitHub README）
  hf-i18n  RhynoWu/ATRDC-SatDashboard-i18n  README_i18n.md（英文卡片）

HF Space 的卡片只能來自 README.md，所以推多語版時，以 master 為父 commit 另建一個
「README.md 換成 README_i18n.md」的 commit，強制推到 hf-i18n 的 main。
因此 hf-i18n/main 永遠是 master 加一個卡片 commit，直接 `git push hf-i18n master:main`
會被拒絕（non-fast-forward）；請改用本工具。工作目錄與 master 都不會被改動。

部署是否生效以 HF runtime API 的 sha 為準（見 .claude/CLAUDE.md 部署注意事項）。
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPACES = {"hf": "RhynoWu/ATRDC-SatDashboard", "hf-i18n": "RhynoWu/ATRDC-SatDashboard-i18n"}
I18N_CARD = "README_i18n.md"


def git(*args: str, inp: str | None = None, env: dict | None = None) -> str:
    r = subprocess.run(["git", *args], cwd=ROOT, input=inp, capture_output=True, text=True, encoding="utf-8",
                       env={**os.environ, **env} if env else None)
    if r.returncode != 0:
        raise SystemExit(f"git {' '.join(args)} 失敗：\n{r.stderr.strip()}")
    return r.stdout.strip()


def i18n_commit(master: str) -> str:
    """以 master 為父，建立 README.md 換成 README_i18n.md 內容的 commit（不動工作目錄）。"""
    card = git("rev-parse", f"{master}:{I18N_CARD}")             # master 裡的 README_i18n.md blob
    entries = []
    for line in git("ls-tree", "-z", master).split("\0"):          # 只換根目錄的 README.md（-z：檔名不加引號）
        if not line:
            continue
        meta, name = line.split("\t", 1)
        if name == "README.md":
            mode, typ, _ = meta.split()
            meta = f"{mode} {typ} {card}"
        entries.append(f"{meta}\t{name}")
    tree = git("mktree", "-z", inp="\0".join(entries) + "\0")
    subject = git("log", "-1", "--format=%s", master)
    # 本機可能沒有全域 git 身分：卡片 commit 沿用 master 的作者
    name, email = git("log", "-1", "--format=%an%x00%ae", master).split("\0")
    ident = {"GIT_AUTHOR_NAME": name, "GIT_AUTHOR_EMAIL": email,
             "GIT_COMMITTER_NAME": name, "GIT_COMMITTER_EMAIL": email}
    return git("commit-tree", tree, "-p", master, "-m", f"card: 多語版 README（{subject}）", env=ident)


def runtime(space: str) -> dict:
    with urllib.request.urlopen(f"https://huggingface.co/api/spaces/{space}/runtime", timeout=30) as r:
        return json.load(r)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--no-wait", action="store_true", help="推送後不等待重建")
    a = ap.parse_args()

    master = git("rev-parse", "master")
    i18n = i18n_commit(master)
    targets = {"hf": master, "hf-i18n": i18n}
    for remote, sha in targets.items():
        print(f"{remote:8s} {SPACES[remote]:36s} <- {sha[:8]}")
    if a.dry_run:
        return 0

    git("push", "hf", "master:main")
    git("push", "--force", "hf-i18n", f"{i18n}:refs/heads/main")
    if a.no_wait:
        return 0

    pending = dict(targets)
    deadline = time.time() + 20 * 60
    while pending and time.time() < deadline:
        time.sleep(20)
        for remote, sha in list(pending.items()):
            d = runtime(SPACES[remote])
            stage, live = d.get("stage"), (d.get("sha") or "")
            if live == sha and stage == "RUNNING":
                print(f"{remote}: RUNNING {sha[:8]}")
                pending.pop(remote)
            elif "ERROR" in str(stage):
                print(f"{remote}: {stage}（sha {live[:8]}）")
                return 1
    if pending:
        print("逾時仍未完成：" + ", ".join(pending))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
