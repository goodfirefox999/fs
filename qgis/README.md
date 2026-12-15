# QGIS 工程与样式

![QGIS 预览](preview.png)

`guangxi_terrain.qgs` 由 `scripts/10_build_qgis_project.py` 生成，用 QGIS 4.2.3
实测可打开：13 个图层全部 `isValid=True`，样式随工程加载，工程 CRS 为
`EPSG:32649`（UTM 49N），图层源路径为相对路径（`../data/...`）。

默认视图只打开高程、山体阴影、河网和站点；坡度、坡向、汇流累积以及 6 个
分析栅格（全区 90 m 3 个 + 博白/玉林窗口 30 m 3 个）默认关闭，在图层树中
勾选即可叠加。山体阴影使用 multiply 混合、55% 不透明度，不遮住高程配色。

## 一键打开

在 QGIS 中打开 `qgis/guangxi_terrain.qgs` 即可。工程内图层：

| 分组 | 图层 | 数据 | 样式 | 默认 |
|---|---|---|---|---|
| 地形 | 高程 · GLO-30 DSM | `data/guangxi_land_metric.tif` | `dem_hypsometric.qml` | 开 |
| 地形 | 山体阴影 | 同上 | `dem_hillshade.qml` | 开（multiply 55%） |
| 地形 | 坡度（度） | `data/slope_metric.tif` | `slope_classes.qml` | 关 |
| 地形 | 坡向（0=北，顺时针） | `data/aspect_metric.tif` | `aspect_8.qml` | 关 |
| 水文 · 90 m 降采样 | 汇流累积 | `data/hydro_downsample/flow_accumulation.tif` | `flow_accumulation.qml` | 关 |
| 水文 · 90 m 降采样 | 河网 · 5 km² | `data/hydro_downsample/streams_5km2.tif` | `streams.qml` | 开 |
| 分析栅格 · 全区 90 m（Copernicus 降采样） | 起伏度 · 500 m | `data/fengshui/guangxi_relief_multiscale_90m.tif`（第 2 波段） | `relief_500m.qml` | 关 |
| 分析栅格 · 全区 90 m（Copernicus 降采样） | 水系距离 · 50 km² 主河 | `data/fengshui/guangxi_water_distance_bearing_90m.tif`（第 1 波段） | `water_distance.qml` | 关 |
| 分析栅格 · 全区 90 m（Copernicus 降采样） | 水系方位 · 50 km² 主河 | 同上（第 2 波段） | `water_bearing.qml` | 关 |
| 分析栅格 · 博白/玉林窗口 30 m（GEDTM30） | 起伏度 · 500 m | `data/fengshui/gedtm30_relief_multiscale.tif`（第 2 波段） | `relief_500m.qml` | 关 |
| 分析栅格 · 博白/玉林窗口 30 m（GEDTM30） | 水系距离 · 5 km² 河网 | `data/fengshui/gedtm30_water_distance_bearing.tif`（第 1 波段） | `water_distance.qml` | 关 |
| 分析栅格 · 博白/玉林窗口 30 m（GEDTM30） | 水系方位 · 5 km² 河网 | 同上（第 2 波段） | `water_bearing.qml` | 关 |
| 站点 · 地形 / 水系指标 | 站点 · fengshui_terrain 指标 | `data/fengshui/fengshui_site_metrics_gedtm30.gpkg` | `sites.qml` | 开 |

站点层是 `data/fengshui/sites_template.csv` 的演示输出，不是真实选址结论；
换 09 或 `fengshui_terrain.py` 生成的 GPKG 后，用 10 脚本重建工程即可。
分析栅格由 `scripts/fengshui_terrain.py raster` 生成，值是客观量，不是评分。
全区组来自 Copernicus 30 m 降采样到 90 m，水系为 50 km² 主河并按陆地掩膜；
窗口组只覆盖博白/玉林 104×183 km，**不是全省**，水系为 5 km² 河网。
水系距离在 5 km 外右删失，统计只用命中样本；站点层的优势坡向在 R<0.25 时
写“无”，不输出方位角。

## 手动加载样式

在图层属性 → 符号化 → 右下角“样式” → “加载样式”，选择 `qgis/styles/*.qml`。
各 QML 只控制显示，不改变栅格值。

- `slope_classes.qml`：0–2 / 2–5 / 5–15 / 15–25 / 25–35 / >35° 六档。
- `aspect_8.qml`：八方向离散配色，平坦区（-1）单独显示。
- `flow_accumulation.qml`：<617 像元（90 m 下约 5 km²）透明，1k–100k 蓝色
  透明度渐增，可直接叠加在 hillshade 上。
- `streams.qml`：栅格掩膜样式，0 透明、1 蓝色；不是矢量线样式。
- `sites.qml`：矢量点样式，红色圆点 + 白边。
- `dem_hillshade.qml`：方位角 315°、高度角 45° 的山体阴影渲染器，工程里
  以 multiply 55% 叠加在高程上。
- `relief_500m.qml`：500 m 半径窗起伏度 0–600 m，浅黄到深红；两类产品共用，
  90 m 全区产品的高值会接近上限，读值时看栅格本身而不是颜色。
- `water_distance.qml`：到最近河网距离 0–5000 m，深青到浅灰红；5 km 外是
  右删失，显示为上限色，不能当真实距离。
- `water_bearing.qml`：指向最近河网的方位角 0–360°，按八方向色相渐变；
  河网像元、删失区与无效区为 nodata，不参与着色。

## 重建工程

工程生成依赖 QGIS 自带 Python（系统 Python 没有 `qgis` 模块）：

```bash
QT_QPA_PLATFORM=offscreen \
/Applications/QGIS-final-4_2_3.app/Contents/MacOS/python \
  scripts/10_build_qgis_project.py
```

脚本会重新读取生成的工程并逐层校验。若数据目录或 QGIS 安装路径不同，改脚本
顶部的 `RASTER_GROUPS` 和 `--project` / `--sites` / `--crs` 参数。

## 边界

- 高程是 GLO-30 **DSM**（含植被/建筑冠层），不是裸地 DTM；坡度偏大是产品特性，
  不是脚本误差。GEDTM30 只作第二意见，且只覆盖博白/玉林窗口，见
  `docs/GEDTM30对比-博白玉林窗口实测-2026-11-03.md`。
- 汇流累积和河网来自 90 m 降采样，适合看宏观水系，不适合替代 30 m 或实地水文。
- 水系距离是 5 km 半径内的欧氏距离，超出即右删失；全区 90 m 产品陆地删失率
  20.8%，窗口 30 m 产品 18.6%，统计只对命中样本有效。
- 工程生成依赖本机 QGIS 4.2.3 的 Python，不是可分发包；换机器要改
  `/Applications/QGIS-final-4_2_3.app` 路径。
- 工程只提供客观地形量与可视化，不包含任何“吉/凶”评分或自动判读。
