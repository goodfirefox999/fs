# 风水根目录盘点清单（fengshui-root 分支）

盘点日期：2026-12-15（同日修订：定向采集脚本与指令从公开分支撤下）。范围：项目根目录（风水/）下**不在版本控制**的内容；
`fengshui-mp/`、`zeri/`、`fengshui-collector/` 各自是 `goodfirefox999/fs` 仓库的工作副本，不在本分支范围内。

扫描口径：候选文本文件逐行匹配密钥关键词（api key / secret / token / password / credential / private key 等）、
密钥形状（sk- / AKIA / ghp_ / xox / AIza / LTAI / PEM 私钥块）、邮箱、手机号、身份证号、
凭据头（Authorization / Bearer / Cookie）、个人姓名与本机用户名、绝对个人路径。

已于 2026-12-15 从公开分支 `fengshui-root` 撤下（重写分支历史并 force-push，远程分支不再包含这 6 个文件）。
**本机原件仍完整保留在项目根目录，只是不再进入公开分支**；同仓 `fengshui-collector` 分支为独立采集线，不在本分支范围。
抓取产物本身（`data/cases/forum_scrape/`）是第三方帖子与图片，既含第三方内容又含发帖人信息，随 `data/` 一并不进 git。

## 一、纳入版控（可公开，无密钥，无个人数据）

| 文件 | 大小 | 类型 | 密钥/个人数据 | 处置 |
|---|---|---|---|---|
| `全网调研_优化与修复路线_2026-11-26.md` | 13.7 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `总体实施与优化建议_2026-11-17.md` | 34.8 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `择日程序_深度诊断与优化路线_2026-12-02.md` | 11.5 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `风水全能辅助系统.md` | 14.6 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `风水排盘开源项目_交互逻辑学习报告_2026-12-14.md` | 13.3 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `风水项目_优化待办权威清单_2026-11-26.md` | 23.1 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `风水项目_全量审阅与优化建议_v3_2026-11-19.md` | 34.2 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `风水项目_全量深读实施与优化建议_2026-11-17.md` | 35.5 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `风水项目_排盘优先_开源参考与吸收清单_2026-12-14.md` | 23.3 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `风水项目_独立审阅与优化建议_2026-12-14.md` | 76.3 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `docs/DEM水文预处理-水体掩膜与假洼地处理.md` | 32.9 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `docs/GEDTM30对比-博白玉林窗口实测-2026-11-03.md` | 21.5 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `docs/广西DEM高程数据实操指南.md` | 66.6 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `scripts/02b_merge_unclipped.py` | 3.0 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/03_hydro_preprocess.py` | 20.2 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/04_reproject_to_metric.py` | 10.6 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/05_to_cog.py` | 2.9 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/06_build_tile_list.py` | 5.7 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/07_compare_gedtm30.py` | 12.1 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/08_download_sentinel2.py` | 25.9 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/09_site_terrain_metrics.py` | 28.6 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/10_build_qgis_project.py` | 8.6 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/clip_dem_guangxi.py` | 6.4 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/fetch_dem_tiles.py` | 4.5 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/fengshui_terrain.py` | 56.7 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `scripts/dem_tiles_guangxi.txt` | 682 B | 文本清单 | 未命中 | 纳入 fengshui-root |
| `scripts/dem_tiles_guangxi_urls.txt` | 5.9 KB | 文本清单 | 未命中 | 纳入 fengshui-root |
| `qgis/README.md` | 5.5 KB | 文档 | 未命中 | 纳入 fengshui-root |
| `qgis/preview.png` | 1.2 MB | 预览图 | 未命中 | 纳入 fengshui-root |
| `qgis/processing/fengshui_terrain_analysis.py` | 10.7 KB | 脚本 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/aspect_8.qml` | 8.6 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/dem_hillshade.qml` | 7.1 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/dem_hypsometric.qml` | 8.5 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/flow_accumulation.qml` | 8.5 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/relief_500m.qml` | 3.3 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/sites.qml` | 13.0 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/slope_classes.qml` | 8.5 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/streams.qml` | 8.2 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/water_bearing.qml` | 3.5 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |
| `qgis/styles/water_distance.qml` | 3.4 KB | QGIS 样式 | 未命中 | 纳入 fengshui-root |

合计 40 个文件，约 1.8 MB（原 46 个，已撤下 `scrapers/` 5 个与龙坛采集指令 1 个）。

## 二、已从公开分支撤下的内容（本机原件保留）

| 文件/目录 | 原处置 | 现处置（2026-12-15） |
|---|---|---|
| `scrapers/download_images.py`、`extract_cases.py`、`parse_pw.py`、`scrape_listings.py`、`scrape_wayback.py` | 纳入 fengshui-root | **从公开分支撤下**；本机原件保留在项目根目录 `scrapers/`，不进公开分支 |
| `龙坛灵珠子精华帖采集_Agent工作指令.md` | 纳入 fengshui-root | **从公开分支撤下**；本机原件保留在项目根目录，不进公开分支 |

处理方式：重写 `fengshui-root` 分支历史（新根提交不含上述 6 个文件）后 force-push；远程分支树校验无 `scrapers/`，其余 40 个受控文件逐字节不变。

## 三、不进 git（大文件与二进制备份）

- `data/`：549 个文件，40.7 GB；其中 >50 MB 的 58 个（DEM 栅格、汇流累积、
  河网矢量、哨兵-2 命中清单等）。**本机路径**：`/Users/panshi/Documents/trae_projects/风水/data/`。
  备份建议：整目录拷到外置盘或对象存储（41 GB，按月增量）；栅格可由 `scripts/` 重新生成，但重新下载与重算耗时，
  建议至少保留 `guangxi_land_metric.tif`、`slope_metric.tif`、`aspect_metric.tif` 与 `fengshui/` 下的分析栅格。
  最大的十个文件：
  - `data/guangxi_unclipped_land_dem.tif`（6.1 GB）
  - `data/guangxi_land_dem.tif`（4.0 GB）
  - `data/guangxi_unclipped_metric.tif`（3.1 GB）
  - `data/guangxi_unclipped_flow_metric.tif`（3.1 GB）
  - `data/guangxi_unclipped_dem.tif`（3.1 GB）
  - `data/slope_metric.tif`（2.0 GB）
  - `data/guangxi_land_metric.tif`（2.0 GB）
  - `data/aspect_metric.tif`（2.0 GB）
  - `data/guangxi_dem.tif`（2.0 GB）
  - `data/hydro_downsample_unclipped_masked/dem_filled.tif`（717.5 MB）
- `data/cases/forum_scrape/`：第三方论坛抓取产物（含帖子库与图片），既是抓取内容又含第三方地名与发帖信息，不进 git。

| 文件 | 大小 | 说明 |
|---|---|---|
| `fengshui-collector-initial-2026-11-18.bundle` | 608.7 KB | git 二进制备份（bundle），不进 git |
| `fengshui-mp-initial-2026-11-18.bundle` | 490.6 KB | git 二进制备份（bundle），不进 git |
| `zeri-backup-before-fixup-2026-11-03.bundle` | 742.9 KB | git 二进制备份（bundle），不进 git |
| `zeri-backup-final-2026-11-03.bundle` | 767.3 KB | git 二进制备份（bundle），不进 git |
| `zeri-backup-final2-2026-11-03.bundle` | 784.6 KB | git 二进制备份（bundle），不进 git |
| `zeri-backup-post-rewrite-2026-11-03.bundle` | 746.7 KB | git 二进制备份（bundle），不进 git |
| `zeri-catchup-2026-11-18.bundle` | 1.1 MB | git 二进制备份（bundle），不进 git |
| `release/` | 500.8 MB | 105 个文件，含 `mac-arm64/居境罗盘.app` 构建产物与 `builder-debug.yml`；构建产物不进 git |
| `qgis/guangxi_terrain_attachments.zip` | 1.1 KB | QGIS 附件包（二进制），不进 git |

## 四、不入版控（含个人数据）

| 文件 | 原因（不贴内容） |
|---|---|
| `qgis/guangxi_terrain.qgs` | QGIS 工程头与作者字段写有保存者姓名与本机用户名（个人数据）；**脱敏版不做**，不进版本控制；可由 `scripts/10_build_qgis_project.py` 重新生成（本机原文件保留） |
| `qgis/guangxi_terrain.qgs~` | 同上（QGIS 自动备份，不进版本控制） |

以上未发现任何我方密钥明文；本段没有因疑似密钥而停下的文件。
QGS 工程脱敏版不做；如需重建，运行 `scripts/10_build_qgis_project.py` 即可按脚本重新生成。

## 五、工具缓存与快照（不进 git）

| 路径 | 大小 |
|---|---|
| `.DS_Store` | 8.0 KB |
| `.arts` | 31 B |
| `.bisect` | 0 B |
| `.box-agent` | 14.2 KB |
| `.box-agent-scratch` | 0 B |
| `.codeartsdoer` | 8.0 MB |
| `.freebuff` | 151 B |
| `.merkle-snapshot.json` | 763.1 KB |
| `.omc` | 27.7 KB |
| `.rewrite-verify` | 1.2 MB |
| `.runtime` | 29.9 MB |
| `.screenshots` | 0 B |
| `.security` | 31 B |
| `.venv-dem` | 508.9 MB |
| `.wbapp_np0qL67ILhmCrxQCUnr0Dg.genie` | 169 B |
| `.workbuddy` | 28.0 KB |
| `.workbuddy-ai` | 58.3 KB |
| `.zwork` | 17.2 KB |
| `**/__pycache__/` | Python 字节码缓存 |

## 六、分支上的 .gitignore 覆盖范围

大文件（`data/`、`release/`）、二进制备份（`*.bundle`）、含个人数据的 QGIS 工程、
工具缓存与快照，全部写在 `.gitignore` 里，
即使日后在根目录直接 `git add -A` 也不会误入。

