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
