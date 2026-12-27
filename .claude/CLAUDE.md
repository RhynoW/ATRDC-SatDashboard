- 請用繁體中文回答

## 部署注意事項

- **本地分支是 `master`，但 `hf` remote（Hugging Face Space）實際建置的分支是 `main`，兩者已分岔。**
  - `git push hf master` 只會更新 hf 上的 `master` ref，**不會觸發 Space 重新建置**，Space 會停留在舊版且不報錯（`git push` 顯示成功，容易誤判為已部署）。
  - 正確作法：`git push hf master:main`（把本地 master 推到 hf 的 main 分支）。
  - 部署後務必用 `curl -s https://huggingface.co/api/spaces/RhynoWu/ATRDC-SatDashboard/runtime` 確認回傳的 `sha` 已更新為新 commit，且 `stage` 回到 `RUNNING`；不要只看 `git push` 沒有報錯就當作已上線。
  - `origin`（GitHub）沒有這個問題，`git push origin master` 即可。
- **兩個 Space 請用 `python tools/push_hf_spaces.py` 一起部署**（會等兩邊 runtime sha 更新、RUNNING）。
  多語版 `hf-i18n`（ATRDC-SatDashboard-i18n）的 HF 卡片來自 `README_i18n.md`：工具以 master 為父另建一個
  「README.md 換成 README_i18n.md」的 commit 強制推到 hf-i18n 的 main。所以 hf-i18n/main 永遠比 master 多一個卡片 commit，
  直接 `git push hf-i18n master:main` 會被拒絕；不要改用 `--force` 硬推 master，否則多語版卡片會變回中文。

## 線上版跑的是 Rust 版（2026-12-27 起）

- 兩個 Space 的 `Dockerfile` 不再跑本 repo 的 Python（scenario04/），而是建置時自 GitHub `RhynoW/Sat_TraingDataExtension`
  以 sparse checkout 取 `RUST_SatDashboard/`（`ARG RUST_REF=<commit>`），在 Linux 編譯後以 `SATDASH_PUBLIC=1`（公開網站模式）執行。
  **只改 scenario04 的 Python 程式碼，線上版不會變。**
- 更新線上版的步驟：
  1. 在 RUST_SatDashboard 修改並 commit，推到 GitHub：`git push origin HEAD:master` 與 `git push origin HEAD:feat/rust-satdashboard`（在上層 repo 執行）。
  2. 把本 repo `Dockerfile` 的 `RUST_REF` 改成新的完整 commit sha，commit 並 `git push origin master`。
  3. `python tools/push_hf_spaces.py`（建置約 4～5 分鐘），再用 runtime API 確認 sha 與 RUNNING，並開 `/api/about` 看版本。
  4. 要先驗證可推到私人試用 Space `RhynoWu/ATRDC-SatDashboard-Rust`（同一份 Dockerfile，卡片 app_port 5013）。
- 資料庫：容器啟動時自 dataset `RhynoWu/satdashboard-db` 下載；`tools/publish_db_to_dataset.py` 上傳後重啟 Space 的流程不變。
- 公開網站模式會停用並隱藏單機版專用功能（任務規劃、拍攝排程、訂單、離線準備、STK 資料更新、帳號、線上更新、網路圖磚代理）；
  所有訪客都是檢視者。多語版（主機名含 i18n）輸出英文 meta 並預設英文介面（Rust `src/seo.rs`，對應原 `scenario04/api/seo.py`）。
- DuckDB 連結官方預編 libduckdb（版本須與 Rust `duckdb` crate 對應，例 crate 1.10506.1 ↔ v1.5.6）；
  升級 duckdb crate 時要一起改 Dockerfile 的下載網址。`bundled` 從原始碼編會超過 HF 30 分鐘建置上限。
- 退回 Python 版：`git mv Dockerfile.python Dockerfile`（原 Dockerfile 另存），commit 後 `push_hf_spaces.py`。
