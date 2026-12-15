# 广西 DEM 水文与地形分析流水线 v3.2
（掩膜 · 米制投影 · 分窗/大势河网 · COG · 东扩）

衔接 `clip_dem_guangxi.py` 拼接成果 `data/guangxi_dem.tif`（27401×19752，EPSG:4326，float32，nodata=-9999）。配套脚本：`02b_merge_unclipped.py`、`03_hydro_preprocess.py`、`04_reproject_to_metric.py`、`05_to_cog.py`、`06_build_tile_list.py`。

v3.1 依据 16GB Mac 本机 downsample 实跑结果修订：补齐 pysheds 三个内部 bug 的机制与修法、阈值改为汇水面积驱动、记录省界封死的边界填高效应与根治路径。v3.2 修正三处表述并补全未裁切链：pysheds 的 Raster 比较语义、阈值取整方式、02b→03/04 的命令链。2026-11-03 补 0.5 节：GEDTM30（DTM）与 GLO-30（DSM）在同一 keep-sea 流水线下的水文敏感性实测。

## 实测核对结论（先看这一节）

### 0.1 4326 算坡度/汇流必须先投影到米制 —— 判断正确，已验收

4326 经纬网水平单位是"度"，直接算坡度会把纬度变形代入、坡度虚高，汇流累积面积口径失真。

实测 32649 投影后 30m 坡度有效 263.07M 像元：均值 18.42°、中位 18.09°、P90 35.33°、P95 39.86°、P99 48.41°、最大 76.62°；>15° 57.63%、>25° 31.63%、>30° 19.46%、>45° 2.01%、>60° 仅 0.038%；博白窗口均值 13.22°（比全省缓约 5°）。旧版贴边 60–85° 假陡壁已清零，最大 76.62° 为真实喀斯特崖。

只量相对高差、看山脊走势不需要投影；坡度、坡向、汇流累积、河网提取必须先转米制。

### 0.2 填洼"吸收"开阔水面 —— 实测确认：填洼吸收不了，必须先掩膜

海岸对照窗口（钦州/北海，3303×1800）实测：

- 不掩膜：426,814 个海面 0 值像元过完 fill_pits → fill_depressions，仍有 421,756 个（98.8%）保持 0，并有 10,192 个河网像元落在海面上；
- 掩膜后：海面伪河网归零，窗口河网像元从 68,162 降到 58,048（约 15% 的"河道"原本是海面伪影）。

机制：fill_pits / fill_depressions 只能填被高地包围的封闭小洼地；湖面、海面、水库是平坦低值面，不是封闭洼地，填完仍是平地。**但把水面置 nodata 也不能算对**：pysheds 只把栅格边缘当出口，nodata 是墙，沿海流域会被抬到内陆溢出口（未裁切 + 掩海实测最大 +2,451 m，见 4.6.1）。正确做法拆成两件事：① 流向/累积用原始水面参与路由（海=0 m 有效汇水面，`--keep-sea`）；② 只在累积与河网输出上掩掉水面。上表的"掩膜后伪河网归零"仍然成立，因为 10,192 个差异全部是海面像元，陆地河网像元 58,048 不变。

### 0.3 反向风险：本数据集的 0 值几乎全是海，不要去切主河道（重要修正）

实测 GLO-30 的 0 值像元 99.9% 是 DataV 广西边界内的近海海域（22.0°N 以北仅 10 个）；

抽样邕江、郁江、浔江、西江、柳江、漓江、龙滩、西津、澄碧河等 12 处江河库塘，DEM 给出的都是真实河床/库盆高程（53–89 m），不是 0；

因此：外部 water_mask 只应覆盖面状湖库，不要用 OSM/JRC 河槽线去切割主河道——否则会把完好河道切成 nodata 沟、人为断网。

### 0.4 全域阶段 B 在 16GB 机器上跑不动（内存实测外推）

pysheds 约 140 字节/格（0.64M 格 0.46GB、16M 格 2.61GB 实测）；全域 5.50 亿格 ≈ 77GB；

时间不是瓶颈（numba 编译后 16M 格全链路 6.3 秒，全域约 4 分钟），瓶颈是内存；

本流水线采用 (a) 组合路线：全省 90m 降采样看大势来龙 + 30m 分窗跑博白/玉林等重点片区。

### 0.5 DTM vs DSM 对水文结论的影响（博白/玉林窗口实测，2026-11-03）

数据：GLO-30（DSM，含冠层）vs GEDTM30（30m 裸地 DTM，EGM2008，CC-BY-4.0）。同一 EPSG:32649 30m 网格（3474×6112，陆地 16,356,017 格），同一 keep-sea 流水线（海=0m 参与路由，仅在累积/河网输出掩海），同一 5km² 阈值。完整报告见 `docs/GEDTM30对比-博白玉林窗口实测-2026-11-03.md`。

| 指标 | GLO-30 | GEDTM30 | 变化 |
|---|---:|---:|---:|
| 填洼体积 | 2.5703 km³ | 2.0282 km³ | −21.1% |
| >5m 深填像元 | 122,734 | 67,248 | −45.2% |
| 最大填深 | 42.70 m | 42.18 m | 基本不变 |
| 河网像元（5km²） | 144,637 | 148,359 | +2.57% |
| 主入海口面积 | 638.3 km² | 629.9 km² | −1.3%，IoU 0.943 |
| 北流内部流域 | 730.5 km² | 748.0 km² | +2.4%，IoU 0.970 |
| 博白内部流域（配对点） | 2,598.0 km² | 2,003.8 km² | −22.9%，IoU 0.753 |
| 博白内部流域（终端点） | 2,598.0 km² | 2,849.8 km² | +9.7%，IoU 0.570，出口相距 10.4km |

结论与限制：

- **DTM 确实减少深填**：体积 −21%、>5m 深填 −45%，符合去冠层后假洼地减少的预期；但河网也变了 +2.5%，不是"等价且更干净"，**若换 GED 必须整套重跑河网，不能混用**。
- **主入海口水口稳、分水岭边界不稳**：同一出口 ±1 像元，面积 −1.3%，IoU 0.943；但流域边界 p90 1.1/3.3km，站点级分水岭不能照搬。
- **内部检查点一稳一不稳**：北流 +2.4%/IoU 0.970（稳）；博白 −22.9%/IoU 0.753（不稳）。说明不能一刀切，必须本地检查点。
- **博白 10.4km 的出口位移主要是数值伪影**：两边最大汇流点 fdir 都是 254（pysheds 的平坦区/无方向哨兵），是低起伏区 D8 平坦解算的死点，不是真实分水岭搬了 10.4km；但"平地 D8 不可跨数据源移植"这个结论成立。
- **站点级水口/分水岭**：两套 30m 数据都必须逐点双算 + 现场控制点；高价值地块用无人机 LiDAR/实测，30m 数据切换解决不了小明堂/小窝穴。

实操定位：GLO-30 继续做生产底图；GEDTM30 作为"裸地第二意见层"，优先用于密林/喀斯特的可疑冠层区、填洼异常排查、宏观山脊交叉核对。不要无声替换已有结论。

## 完整处理流水线（严格按顺序执行）

```
guangxi_dem.tif（4326 拼接成果，已完成）
        │
        ├─ 脚本 03 阶段A：海域/面状湖库掩膜（4326）
        │     输出 guangxi_land_dem.tif（陆地，水体=nodata）
        │
        ├─ 脚本 04：投影到米制 + 坡度/坡向
        │     输入 guangxi_land_dem.tif
        │     输出 guangxi_land_metric.tif、slope_metric.tif、aspect_metric.tif
        │
        ├─ 脚本 03 阶段B：填洼 → 平场 → D8 流向 → 汇流累积 → 多档阈值河网
        │     RUN_MODE=regional    分窗 30m  -> data/hydro_window/
        │     RUN_MODE=downsample  全省 90m  -> data/hydro_downsample/
        │     RUN_MODE=full        全域 30m  -> data/hydro_full/（仅大内存）
        │
        ├─ 脚本 05：定型后转 COG 压缩分发
        └─ 脚本 06：按需生成东扩广东瓦片清单，回到下载阶段补片

未裁切链（根治省界封死与海墙壅水，见 4.6.1 / 4.7）：
raw_dem/*.tif
   └─ 02b_merge_unclipped.py → guangxi_unclipped_dem.tif（4326）
        ├─ 04 --unclipped --metric-only --keep-sea → guangxi_unclipped_flow_metric.tif
        │    └─ 03 B downsample --unclipped --keep-sea → data/hydro_downsample_unclipped/
        └─ 03 A --unclipped → guangxi_unclipped_land_dem.tif
             └─ 04 --unclipped --metric-only → guangxi_unclipped_metric.tif（陆地坡度/成图）
```

顺序原则：掩膜在 4326 上先做；填洼、流向、累积、坡度在米制网格上做。

### 运行命令（.venv-dem 环境内）

```bash
cd /Users/panshi/Documents/trae_projects/风水

# 阶段 A：海域/湖库掩膜（先跑掩膜；04 完成后再触发阶段 B）
python scripts/03_hydro_preprocess.py

# 投影米制 + 坡度坡向
python scripts/04_reproject_to_metric.py

# 阶段 B：先 downsample 出全省大势，再把 RUN_MODE=regional 跑重点分窗
python scripts/03_hydro_preprocess.py

# 推荐：未裁切 + 海面汇出（跨省/沿海壅水最小，见 4.6.1）
python scripts/02b_merge_unclipped.py
python scripts/04_reproject_to_metric.py --unclipped --metric-only --keep-sea
python scripts/03_hydro_preprocess.py B downsample --unclipped --keep-sea

# 可选：分析定型后再压 COG
python scripts/05_to_cog.py
```

## 投影分带选择（广西跨带，不能一张 32649 硬套全省）

| 目标 CRS | 覆盖经度 | 覆盖区域 | 用途 |
|---|---|---|---|
| EPSG:32649 UTM 49N（中央 111°E）默认 | 108°–114°E | 桂林、柳州、梧州、玉林、博白、贵港、南宁东部 | 主分析区，坡度/汇流首选 |
| EPSG:32648 UTM 48N（中央 105°E） | 102°–108°E | 百色、河池、崇左西部、南宁西部 | 桂西片区单独投影 |
| albers（内置等积投影，中央 108°E，标准纬 24°/26°） | 全省 | 全域一张坡度/坡向对比图 | 避免跨 UTM 带横向变形 |

博白、玉林 109.5°–110.2°E 落在 49N 带内，32649 变形最小；

全省统一坡度图用 albers；分别做桂东、桂西流域再切对应 UTM 带；

脚本 04 顶部 TARGET_CRS 切换 32649 / 32648 / albers，重跑即可。

## 2.1 重采样与 nodata

地形连续表面用 bilinear（双线性），禁止 nearest（最近邻生成阶梯状假坡）；

输出像元保持 30m，不做加密；nodata 前后保持 -9999。

## 2.2 坡度/坡向的 nodata 处理（已修复，对齐 GDAL slope）

中心像元或任一差分邻居为 nodata 时，该像元直接输出 nodata；不再用全域均值填充邻域——旧做法会在省界、每块水体边缘生成一圈 60–85° 的假陡壁（实测 236,839 个边缘像元 mean 56.8°、p90 84.1°，只占境内 0.09% 却贡献 59.3% 的 >60° 像元），并在直方图 76–88° 形成非地形二次隆起。

## 水体掩膜方案（脚本 03 阶段 A，nodata 邻接连通判海）

### 3.1 判水策略（v3.1 种子算法，本机实测通过）

外部面状湖库（可选 water_mask_guangxi.tif，1=水 0=陆）先置 nodata，只盖湖库面，不缓冲、不切主河道；

低地连通域 + nodata 邻接判海：对高程 ≤ SEA_THRESHOLD（默认 0.0m）的有效像元单独做 8 连通域标记；凡与现有 nodata（海域/边界）8 邻接的连通域整体判海置 nodata；不挨 nodata 的内陆孤立低地连通域保留；

沿海滩涂若残留，把 SEA_THRESHOLD 提到 5.0m；实测本数据集保持 0.0 即可。

旧写法把 nodata 种子并入低地一起标记，在边界裁切栅格上会漏判（海域不触及图幅边缘）；v3.1 改为"低地单独标记 → 检查是否与 nodata 邻接"，内湖不误掩。

### 3.2 阶段 A 本机实测结果

判海 959,276 像元 / 47 个连通域；保留内陆孤立低地 13,354 像元；

降到 90m 后，落在保留低地上的河网仅 21 个像元，SEA_THRESHOLD=0.0 无需上调。

### 3.3 外部面状湖库数据源（免费，仅用于湖库面）

| 数据源 | 分辨率 | 用途 | 获取 |
|---|---|---|---|
| JRC Global Surface Water (GSW) | 30m | 常年水体频次 occurrence>50% 提取湖库面 | GEE 按广西 bbox 导出 |
| OSM 矢量面状水体栅格化 | 跟随 OSM | natural=water、landuse=reservoir 面要素，不要纳入 waterway 线状河槽 | Geofabrik .osm.pbf 提取面要素后栅格化 |

### 3.4 填洼抬升异常的防控

旧流程最大填洼抬升 +1,273 m（贴海量元被填到 1,274m），>200m 的 14 个像元 100% 紧贴 nodata；连通判海先排除贴海低地后该类异常消失。若重跑仍出现 >200m 抬升像元，先定位其是否紧贴 nodata 边界。

## 水文计算（脚本 03 阶段 B，米制网格，三模式）

流程：fill_pits（局部数据小坑）→ fill_depressions（封闭洼地）→ resolve_flats（平场）→ D8 流向 → 汇流累积 → 多档阈值河网。

### 4.1 pysheds 0.5 三个内部 bug（v3.1 已在脚本内修复，务必保留）

#### Bug 1：resolve_flats 对 nodata 无保护（机制已按源码订正）

源码（pysheds 0.5 `sgrid.py:2190`）：`resolve_flats` 在 `:2222` 取出 `nodata_cells`，`:2221` 仍留着 `# TODO: Should these be used?`，函数体从未使用该掩码；`:2242` `inflated_dem = np.asarray(dem + eps * drainage_gradient)` 对**整个数组**加 eps 梯度；形参 `nodata_out` 也从未被使用；

订正：v3.1 曾写"nodata 会被加成 -9998.999…"。2026-11-03 用合成 DEM 与本项目 DEM 复测，`resolve_flats` 后 nodata 像元的实际增量为 **0**（这些像元不进入 flat 候选），污染不是必然发生；但源码确实没有任何保护，不能把"实测为 0"当成保证。旧记录里的"海面出现河网、初级阈值命中 18.4%"不是 resolve_flats 的 eps 造成的，而是海面作为有效低值参与路由的独立问题（见 4.6.1）；

同链风险：`fill_pits` 填坑前把 nodata 临时改成 `dem.max()+1`（`sgrid.py:2082`），随后写回 `nodata_out`；`fill_depressions`（`sgrid.py:2131`）调用 `_priority_flood` 原地改写输入并返回同一块内存（`_sgrid.py:1941`），且忽略自己的 `nodata_out`。因此不能假设 pysheds 调用前后输入数组不变；

修法：`read_raster` 之后、任何 fill/flat 之前先冻结 `nodata_cells`；`resolve_flats` 返回后用该掩码把 nodata 压回 -9999，再 flowdir / accumulation。脚本 03 已按此顺序实现。

#### Bug 2：extract_river_network 的 mask 必须是 Raster（机制已订正）

`_input_handler`（pysheds 0.5 `sgrid.py:2382`）强制 `isinstance(data, Raster)`，否则 `TypeError: Data must be a Raster`；

`Raster` 继承 `numpy.ndarray`（`sview.py: Raster.__mro__ = Raster → ndarray`），且 numpy 的比较结果为原数组子类，所以 `acc > cells` 返回的仍是 `Raster`，可直接传入——**本机实测 `type(dem > 100)` 为 `pysheds.sview.Raster`**，脚本保持 `grid.extract_river_network(fdir, acc > cells)` 写法；

真正会报错的是两件事：① 先 `np.asarray(acc) > cells`，子类被剥掉，变成普通 ndarray；② 手工用 `Raster(bool_arr, acc.viewfinder)` 显式构造，bool 数组无法表示 viewfinder 里的 `nodata=-9999`，`_validate_nodata` 抛 `TypeError: 'nodata' value not representable in dtype of array`（用 `metadata={"nodata": 0.0}` 也救不了，校验看的是 viewfinder 而非 metadata）；

结论：不要 `np.asarray`，也不要手工构造布尔 Raster，直接用比较结果。脚本内已留注释防止"顺手转换"。

#### Bug 3：阈值必须按汇水面积换算，不能写死像元数

30m 像元面积 900 m²、90m 像元面积 8100 m²；同一汇水面积在两种网格上的累积像元阈值差 9 倍。脚本改为配置 km² 面积，按像元面积自动 `round(area·1e6 / cell_area)` 换算。取 round 而非 ceil：4.4 表内 617 / 278 / 2222 / 6173 都是四舍五入结果（ceil 会各多 1 像元），保证文档数字与脚本可复现一致。

### 4.2 三种运行模式（配置区 RUN_MODE）

| 模式 | 网格 | 内存 | 适用 | 输出目录 |
|---|---|---|---|---|
| regional（默认） | 30m 分窗 | 16GB 可行 | 博白/玉林等重点片区水口、来龙 | data/hydro_window/ |
| downsample | 90m 全省大势 | 低 | 先看全省来龙大局、山系走向 | data/hydro_downsample/ |
| full | 30m 全域 | 约 77GB | 仅大内存工作站 | data/hydro_full/ |

分窗范围用 WINDOW_LONLAT（经纬度框，脚本自动转米制），示例博白+玉林 (109.55, 21.45, 110.55, 23.10)；也可填 WINDOW_METRIC 米制框；

downsample 用 DOWNSAMPLE_FACTOR=3 把 30m 降到 90m；

配置 UNCLIPPED_METRIC_DEM 指向未裁切拼接域时，三种模式都优先从该域取数（见 4.7）。

### 4.3 输出成果（各模式目录下，按阈值分文件）

| 文件 | 说明 |
|---|---|
| window_dem.tif / dem_90m.tif | 进入水文计算的窗口/降采样 DEM |
| dem_filled.tif | 填洼平场后的水文 DEM（nodata 已压回） |
| flow_dir.tif | D8 流向编码 |
| flow_accumulation.tif | 汇流累积（米制像元数） |
| streams_{面积}km2.tif | 各阈值河网栅格（1=河道） |
| river_network_{面积}km2.geojson | 各阈值河网矢量，QGIS 叠加真实水系核对 |

### 4.4 阈值口径与本机敏感性实测（90m 全省大势）

像元面积 8100 m²；阈值像元数 = round(面积km² × 10⁶ / 8100)。

| 汇水面积 | 90m 阈值像元 | 河网像元 | 密度 km/km² | 评价 |
|---|---|---|---|---|
| 2.25 km² | 278 | 1,152,175 | 0.436 | 过密，全省图看不出主脉，仅分窗细沟参考 |
| 5 km² | 617 | 799,603 | 0.303 | 支流层，适合大势显示；伪河道偏多，不用于统计 |
| 18 km² | 2,222 | 434,345 | 0.165 | 中间档 |
| 50 km² | 6,173 | 259,046 | 0.098 | 主河层，对齐全国水利普查口径 |

全省大势推荐口径：5 km² 支流 + 50 km² 主河（脚本 AREA_KM2_90M=[5.0, 50.0]，已默认）；本表是裁切域掩海基线；未裁切 keep-sea 同阈值密度为 0.301 / 0.099（4.7），差异 <1%，阈值口径无需改动；

30m 分窗 AREA_KM2_30M=[5.0]（=5556 像元）；需要细沟时再追加 2.25 km²；

30m 像元 900 m²：5 km² → 5556 像元，50 km² → 55556 像元。

**阈值口径的外部依据（2026-11 检索核对）**：现行 SL/T、CH/T、GB/T 没有规定 DEM 提取河网的集水面积数值；可引的官方口径是第一次全国水利普查 / 河湖名录以 **50 km² 起算河流**（全国 45203 条、总长 150.85 万 km，平均河网密度 0.16 km/km²；[水利部公报](http://www.mwr.gov.cn//zzsc/tjgb/dycqgslpcgb/files/basic-html/page3.html)）。SL/T 534 生态清洁小流域为 5–50 km²，山洪灾害调查小流域为 10–50 km²。30m 湿润区论文实测阈值 0.81–5.4 km² 不等（桃溪 0.81、鲁朗 3、祁连山 5.4）。所以 5 km² 属"可辩护的显示下限"，50 km² 才是统计口径；若嫌支流层噪点，把 90m 支流档换成 10 km²（1235 像元）。

**广西密度对照**：水利志/地情口径 ≥50 km² 河流 987 条、3.4 万 km ÷ 23.76 万 km² = **0.144 km/km²**（[中国水利知识](https://www.shuizhishi.cn/c/2020-04-09/520555.shtml)）；同口径全国 0.16、长江流域 0.36，广西偏低主因是喀斯特地下排水（地下河 >2 km 者 593 条、约 1 万 km，不计入地表密度）。广西政府网另有"1364 条 >50 km² 河流"的口径，说明条数本身随统计口径浮动，引用时必须注明"≥50 km²、是否含地下河"。

**本表密度的误差方向**：密度按"河网像元数 × 像元边长"估算，D8 对角步长的真实长度是 √2×边长；若对角段约占一半，会系统性**低估约 15%**（极端情形 29%）。再叠加 90m 网格比 1:5 万矢量粗、阈值化后双像元宽等影响，0.303 应读作"≥0.30 的量级下界"，不能与 0.144（矢量分级量算）直接比口径。

### 4.5 分窗使用告诫（实测记录）

分窗 D8 只累计窗内来水：跨窗大河入窗处汇流读数偏小（实测郁江·兴业处仅 256 像元 / 0.2 km²，因左右江在窗外）；跨流域汇水面积不能用分窗累积量判断，大局汇水关系以 90m 全省大势为准；

v3.1 实测焦点窗口（博白+玉林 109.55°–110.55°E / 21.45°–23.10°N，米制 3474×6112，裁切域 + 掩海）18.75 秒跑完：5 km² 阈值 147,561 像元、1,656 条 link、总长 5,281.9 km、密度 0.301 km/km²，峰内存 3.15 GB；

v3.2 同窗口未裁切 + keep-sea（3473×6111，源栅格不同导致差 1 像元）18.7 秒：5 km² 阈值 186,568 像元、2,103 条 link、总长 6,683.9 km、密度 0.298 km/km²，峰内存 2.87 GB；比 v3.1 多出的河网来自窗内沿海流域——v3.1 把海当墙，这些流域的出口被堵；

旧版 `data/hydro_bobai_yulin/` 的 v2 成果已废弃：其 `river_network.geojson` 坐标无效（x −173…−155、y 10.9…23.9，不是 EPSG:32649），4,063 link / 10,632 km / 0.55 km/km² 不能再用；有效成果在 `data/hydro_window/`（EPSG:32649，bounds 349,726–453,917 / 2,374,931–2,555,351）。该目录已改名为 `data/hydro_bobai_yulin_DEPRECATED/`，避免 QGIS 误加载。

### 4.6 省界封死导致的边界填高效应（必须知晓的口径限制）

DataV 行政边界把出境河口封死，priority flood 对无出口流域会填到溢出口：最大填高 +2110.9 m（33 像元，全部距 nodata 1 像元）；>200m 填高 21,746 像元（占陆地 0.074%）；

河网落在 >200m 填洼区的 0.17–0.20%、落在 >20m 填洼区约 9%；

省内大势可用，但跨省流域的汇水面积不可信。

### 4.6.1 第二层壅水：海面 nodata 就是墙（v3.2 实测，重要）

只做未裁切拼接、仍按 v3.1 把海置 nodata，并不能根治：2026-11-03 实测 38 张瓦片未裁切 90m 域，最大填高 **+2,451 m**（一个 0.34 m 的沿海像元被填到 2,451 m），>200 m 填高 9,113 像元，>500 m 71 像元。原因不是省界，而是海本身：pysheds 只把栅格边缘当出口，nodata 海面在 `_d8_flowdir_numba` 里被 skip，等于一圈墙；沿海流域找不到出海口，只能填到内陆溢出口。未裁切域的海面越大，壅水反而可能越高。

修法：**流向/累积时让海保留为 0 m 有效面，只在输出时掩掉**。本机实测（同一未裁切 90m 域）：

| 口径 | 最大填高 | >500m | >200m | >200m 且 dem<10m |
|---|---|---|---|---|
| 裁切域 + 掩海（v3.1 基线） | +2,110.9 m | 54 | 21,746 | 33 |
| 未裁切域 + 掩海 | +2,451 m | 71 | 9,113 | 71 |
| 未裁切 + keep-sea（v3.2） | **+374 m** | **0** | 9,050 | **0** |

keep-sea 后剩下的 >200 m 填高全部位于桂西/桂北内陆（105.2–107.5°E、23.0–25.3°N），原高程 250–1,081 m，是喀斯特封闭洼地/坡立谷被填到真实溢出口，不再是海墙伪影；沿海 10 m 以下的 >200 m 填高为 0。5 km² / 50 km² 河网像元分别为 1,350,265 / 442,931，密度 0.301 / 0.099，与掩海口径差异 <0.4%，说明该修法只改流向不改阈值口径。

命令链（推荐口径）：

```bash
python scripts/02b_merge_unclipped.py
python scripts/04_reproject_to_metric.py --unclipped --metric-only --keep-sea
python scripts/03_hydro_preprocess.py B downsample --unclipped --keep-sea
```

输出在 `data/hydro_downsample_unclipped/`；`flow_accumulation.tif` 与 `streams_*.tif` 中海面（dem ≤ 0.5 m）置 0，河网 mask 为 `(acc > 阈值) & (dem > 0.5)`。

前提与边界：keep-sea 需要未裁切域提供**连续到图幅边缘的海面**；裁切域没有海缓冲，海面仍可能被封死，所以不要用裁切 + keep-sea 代替未裁切。湖库掩膜若把湖面置 nodata，同样会造墙；本项目当前未提供 external water mask，lake 以原始 DEM 水面参与路由。

### 4.7 根治路径：未裁切拼接域先算水文，算完再裁（已实现，实跑通过）

机制（源码级）：pysheds 0.5 `_priority_flood` 用 `_first_true1d(mask, invert=True)` 从四条边向内取第一个有效像元作种子；`_d8_flowdir_numba` 对越界邻域直接 skip，绝不向栅格外排水。所以栅格边缘被当作唯一出口。按行政边界裁切后，真实出境河口被切掉，边缘变成一圈"高墙"，无出口流域只能被抬到最低边缘像元（溢出口）。WhiteboxTools `FillDepressions` 的源码注释也明确其目标是把每格排到 "an outlet located along the grid edge"；Barnes et al. (2021) 把出口定义为 ocean、designated sink 或 map edge（[论文](https://esurf.copernicus.org/articles/9/105/2021/)）。

现代做法：**累积必须在裁切前完成**。标准修法是外扩缓冲后拼接未裁瓦片；缓冲经验 10–30 km（0.1–0.3°），本项目直接使用整张 GLO-30 瓦片（约 1° 量级，远大于下限）。

完整命令链（推荐 keep-sea，五个脚本都已交付）：

```bash
python scripts/02b_merge_unclipped.py                                  # 38 张不裁切 merge
python scripts/04_reproject_to_metric.py --unclipped --metric-only --keep-sea
python scripts/03_hydro_preprocess.py B downsample --unclipped --keep-sea
```

如果还需要未裁切的陆地 DEM（坡度/坡向、成图），再补一条 `03 A --unclipped` + `04 --unclipped --metric-only`（掩海版），两者互不覆盖。

本机实测（2026-11-03，同一未裁切域）：

| 步骤 | 结果 | 耗时 / 峰内存 |
|---|---|---|
| 02b merge | 38 张，32401×25201，104–113°E / 20–27°N，有效 4.9248 亿像元，3.1 GB | — |
| 03 A --unclipped（可选陆地链） | 判海 29,060,414 像元 / 24 连通域，保留内陆低地 69,918，输出 6.1 GB | 23.2 s / 7.6 GB |
| 04 --unclipped --metric-only（掩海，陆地链） | 31431×26479 @30m，3.1 GB | 27.7 s / 6.9 GB |
| 04 --unclipped --metric-only --keep-sea | 31431×26479 @30m，3.1 GB | 27.5 s / 7.6 GB |
| 03 B downsample --unclipped --keep-sea | 10477×8827 @90m；最大填高 +374 m；5 km² 1,350,265 像元 / 44,942 link，50 km² 442,931 / 4,654；密度 0.301 / 0.099 | 69.5 s / 9.85 GB |
| 对照：掩海链 03 B | 最大填高 +2,451 m；5 km² 1,349,667 像元 / 44,472 link；50 km² 441,739 / 4,421 | 79 s / 8.75 GB |

注意：

- keep-sea 是推荐口径；掩海链保留仅作对照，沿海流域会残留海墙壅水；
- 未裁切域只用于 flow routing；坡度/坡向与成图仍用裁切域成果，或算完后按广西边界裁；
- `04 --metric-only`/`--keep-sea` 跳过坡度/坡向，避免对大域做无用的坡面计算；
- 输出目录按 `--unclipped` 自动加后缀：`data/hydro_downsample_unclipped/`；掩海对照在 `data/hydro_downsample_unclipped_masked/`；裁切基线在 `data/hydro_downsample/`；
- `UNCLIPPED_METRIC_DEM` 配置项仍可用于"配置即生效"的掩海版；keep-sea 走 `UNCLIPPED_FLOW_METRIC`；
- 验收标准：裁切后广西边界上不应残留大累积值像元；若仍有，说明缓冲不够或水面被当成墙。

### 4.8 pysheds 0.5 环境坑（本机实测可用基线）

```bash
uv add pysheds scikit-image geopandas scipy "numpy<2.3"
```

numpy 必须 pin <2.3：accumulation 使用 np.in1d，numpy 2.4 已移除；

必须装 scikit-image：resolve_flats 无条件调用 skimage.measure.label，缺失即 NameError；

numba/llvmlite 与 numpy 版本匹配；本机实测基线：numpy 2.2.6 / numba 0.68.1 / scikit-image 0.26；

numba 首次运行会编译，之后 16M 格全链路约 6 秒。

### 4.9 备选专业工具

若山地真实陡坎被纯填洼抹平，可改用 Whitebox BreachDepressions（穿凿洼地、保陡坎）→ FillDepressions → D8Pointer → D8FlowAccumulation → ExtractStreams；Whitebox 官方文档明说 "BreachDepressions should be preferred over depression filling in most cases"，更推荐 `BreachDepressionsLeastCost`（限制搜索半径、最小高程改动）。喀斯特峰丛洼地、坡立谷、人工陡坎尤其适合 breach：只切窄槽，保留原始高程与封闭洼地；深单像元噪声坑可先 `--fill_pits` 避免挖出深沟（[源码](https://github.com/jblindsay/whitebox-tools/blob/master/whitebox-tools-app/src/tools/hydro_analysis/breach_depressions.rs)）。纯峦头大势 pysheds 已足够。

## COG 压缩（脚本 05，分析定型后再做）

### 5.1 DEM 压缩要点（依据 Copernicus 官方 COG 规范）

高程连续浮点值，禁用 JPEG 有损压缩；

DEFLATE + PREDICTOR=3（浮点预测器；PREDICTOR=2 是整型水平差分，不适用于浮点）；

瓦片 BLOCKSIZE=1024（与 GLO-30 官方一致，被 16 整除）；

OVERVIEW=AUTO 由 COG 驱动自动建金字塔、平均重采样；超 4GB 自动 BIGTIFF；COG 自带金字塔，不再需要独立 .ovr。

### 5.2 接口订正（已核对 rasterio 1.5.2 源码）

rasterio.shutil.copy 真实签名为 copy(src, dst, driver=None, strict=True, **creation_options)：

压缩/瓦片/金字塔选项必须作为关键字参数直传；不存在 creation_options= 字典参数，也不存在 copy_src_overviews 参数；

旧写法把选项塞进 creation_options= 不会生效，脚本已订正。

### 5.3 输出

data/guangxi_dem_cog.tif，可直接上传对象存储做流式按需读取，供 Web/小程序瓦片服务调用。

## 东扩广东（脚本 06，追来龙时使用）

### 6.1 场景

博白往云雾山、南岭方向追溯来龙时，广西东缘 112°E 之外的粤西、粤北地形需要补片。

### 6.2 操作

脚本顶部 MODE = "expand_gd"（bbox 104°–115°E，21°–26°N）；

东扩模式不做广西边界求交（否则 E113/114/115 会被整体剔除）；生成时 CHECK_EXISTENCE_HTTP=True 逐个 HEAD 探测，自动剔除 404 海面瓦片；

APPEND_EXISTING=True 把新编号合并进现有 38 张清单去重，不覆盖已下载编号；

fetch_dem_tiles.py 读取纯编号清单断点续传下载到 raw_dem/；另存 dem_tiles_guangxi_urls.txt（编号+URL 两列）供人工核对；

重跑 clip_dem_guangxi.py 时扩大边界范围（或新建粤西边界 GeoJSON）重新拼接；

投影：112°–115°E 跨 49N（108–114）与 50N（114–120）交界，跨 114°E 东段需切 32650，或统一改用 Albers。

### 6.3 瓦片命名（官方规则，已对 S3 实测 200/404 核对）

目录/文件：Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM[.tif]

URL：https://copernicus-dem-30m.s3.amazonaws.com/<name>/<name>.tif

COG_10 的 10 是弧秒（1 弧秒≈30m，即 GLO-30）；GLO-90 才是 COG_30，不要把"30 米"误写成 COG_30（实测 404）；

纬度后、经度后都要带 _00（N21_00、E109_00）；

实测存在性：N20 整行 404、N21E115 为海面 404；N21–N26、E112–E115 其余大部分 200。

## 成果校验清单（必做）

河网对位：river_network_*km2.geojson 叠加天地图/OSM 真实水系，主流走向与汇入关系一致；

水面无伪河：湖库、海面内部不出现河道线；出现即掩膜漏项，补掩膜后重跑阶段 A/B；

海域无汇水：keep-sea 口径下海面作为 0m 有效面参与路由，但 `flow_accumulation.tif` 与 `streams_*.tif` 的海面已置 0；掩海口径下海面为 nodata，本就不参与累积。两种口径都要求海面内部不出现河道线；

坡度合理性：统计坡度时先剔除紧贴 nodata 的 1 像元邻域环带；有效域内对照 0.1 节统计量；若有效域内普遍 60–80°，才说明仍在 4326 上计算；

填洼抬升检查：>500m 抬升像元应全部位于 nodata 1 像元内；不存在连片 >200m 异常抬升区；

平坦区死点检查：流向输出里 254/255 是 pysheds 的平坦/无方向哨兵（本窗口 GLO 4,642 个、GED 4,247 个，约 80% 在网格边界）。高累积点若出现 254/255，先查平坦区解算/水体掩膜，**不得直接当成真实出水口**；站点级水口/分水岭需两套 DEM 双算 + 现场控制点；

跨省口径标注：裁切域成果的跨省流域汇水面积标注"不可信"，大势判断以未裁切 90m 成果为准；

跨缝复查：拼接缝相邻像元差与全域基线一致，无拼缝假脊（已实测 p99 24–31m，基线 27m）；

重点山头抽查：博白、菱塘周边山头与卫星影像、实地对照；30m 栅格平滑小窝穴、小明堂，DEM 仅作大势参考，坐山分金以现场罗盘实测为准。

## 工程与民俗边界

D8 河网、汇水方向是地形水文模拟，用于辅助识别来龙、水口大势；

三合十二长生水法、龙门八局水法仍需现场罗盘量取水口方位与来去水，不可用 DEM 河网替代理气结论；

水库、人工改道河段以现状卫星影像与现场为准，DEM 只反映自然地形趋势。

## 参考来源

Copernicus DEM GLO-30 官方 readme（S3 桶命名规则、PREDICTOR=3、1024 瓦片、海洋赋 0）；

GDAL COG 驱动文档：压缩、瓦片、概视图创建选项；

rasterio 1.5.2 shutil.pyx：copy(src, dst, driver, strict, **creation_options) 签名；

pysheds 0.5 源码（本机 .venv-dem 核对）：`sgrid.py:2382` `_input_handler` 的 `isinstance(Raster)` 校验、`sgrid.py:1382` `extract_river_network` 的 `mask_overrides`、`sview.py` `Raster.__new__` 的 `_validate_nodata`、`_sgrid.py:1941` `_priority_flood` 的边缘种子/原地改写/`_d8_flowdir_numba` 越界 skip、`sgrid.py:2190/2221/2222/2242` `resolve_flats` 的 nodata 未保护、`sgrid.py:2057/2082/2094` `fill_pits` 的 nodata 临时改写、`sgrid.py:2131/2157` `fill_depressions` 忽略 `nodata_out`；

WhiteboxTools 源码与文档：`fill_depressions.rs`（"outlet located along the grid edge"）、`breach_depressions.rs`（"should be preferred over depression filling"）、`breach_depressions_least_cost.rs`；

Barnes et al. 2021, *Earth Surface Dynamics* 9:105（溢出口与地图边缘出口定义）https://esurf.copernicus.org/articles/9/105/2021/ ；

第一次全国水利普查公报（≥50 km² 河流 45203 条、150.85 万 km、平均密度 0.16 km/km²）http://www.mwr.gov.cn//zzsc/tjgb/dycqgslpcgb/files/basic-html/page3.html ；

中国水利知识·广西河流（≥50 km² 河流 987 条、3.4 万 km、密度 0.144 km/km²）https://www.shuizhishi.cn/c/2020-04-09/520555.shtml ；广西政府网"1364 条 >50 km² 河流"口径 http://www.gxzf.gov.cn/mlgxi/gxjj/xmtz/t27767974.shtml ；

SL/T 534 生态清洁小流域（5–50 km²）、山洪灾害调查小流域（10–50 km²）口径；

EPSG.io：UTM 48N/49N/50N 覆盖经度范围；CH/T 9008.2 数字高程模型数学基础；

广西自然资源厅：CGCS2000 高斯-克吕格 3° 分带与似大地水准面精化说明。
