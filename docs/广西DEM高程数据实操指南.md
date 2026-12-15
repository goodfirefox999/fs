# 广西 DEM 高程数据实操指南：下载渠道 + 基准转换 + QGIS 操作 + Python 批量裁剪

适用场景：两广（重点广西博白/玉林/南宁）风水峦头 GIS 分析——山脊山谷提取、坡度、汇水线、水口与相对高差判断。

重要提醒：本文先纠正一个网上流传很广的误区，再给正规、可复现的下载与处理流程。

## 先纠正误区：ASF 上并没有独立的免费"12.5m 全球 DEM"

### 0.1 网上说法的来源

很多教程说"ASF 下载 ALOS 12.5m DEM"，实际情况是：

ASF Vertex 上的 ALOS PALSAR RTC（辐射地形校正 SAR 影像），像素间距被重采样到 12.5m；

该产品自带的 DEM 只是用来做地形校正的辅助数据，原生来源是 SRTM / NED（30m 级），12.5m 是 SAR 影像的分辨率，不是独立高程产品的分辨率。

官方文档（ASF / NASA Earthdata《ALOS-PALSAR RTC User Guide》）明确写明：source DEM 来自 SRTM 或 NED，像素间距被调整到与影像一致，不代表 DEM 本身分辨率。

### 0.2 结论

想在 ASF 直接拿到一张独立、干净、12.5m 分辨率的全球/广西高程栅格，做不到；

ASF 的 12.5m 产品是雷达影像（用于土地覆盖、河道、地表变化识别），不是地形海拔；

免费公开、可独立下载的全球 DEM，主流仍是 30m 级；真正 12.5m 及更高精度的独立 DEM，需要官方依申请或自费航飞 LiDAR（见第 1 节）。

## 广西可获取的 DEM 清单（按精度与获取方式分类）

### 1.1 官方高精度（依申请，个人一般拿不到）

| 数据 | 分辨率 | 基准 | 获取方式 | 说明 |
|---|---|---|---|---|
| 广西 1:10000 DEM | 2.5m | 1985 国家高程 | 全国地理信息资源目录服务系统广西节点 / 广西自然资源厅依申请公开 | 仅覆盖部分重点区域，科研/政务用途审核，个人商用受限 |
| 机载 LiDAR DEM | 0.5–1m | 1985 国家高程 | 仅重点工程/地灾点，需单独委托航飞 | 可穿透植被得到林下真实地面，喀斯特山区最优，但成本高、不公开 |

### 1.2 免费公开、可直接下载（个人开发主力）

| 数据集 | 原生分辨率 | 高程基准 | 下载渠道 | 广西表现 |
|---|---|---|---|---|
| Copernicus DEM GLO-30（欧盟） | 30m | 正高（EGM2008 大地水准面） | Copernicus Open Access Hub / AWS Open Data | 空洞少、垂直稳定，适合全域底图 |
| GEDTM30（OpenGeoHub/OpenLandMap） | 30m | 正高（EGM2008） | OpenLandMap STAC / OpenGeoHub TiTiler / 全球 COG 按窗口取 | 裸地 DTM（去冠层/建筑），密林、喀斯特交叉核对优先；全球 COG 约 432GB，不要整包下载；元数据 `scale=0.1` 是坑，像素值已是米 |
| SRTM GL1（NASA） | 30m | 正高（EGM96） | USGS EarthExplorer、NASA SRTM 官网、地理空间数据云 | 资料最多；密林/陡崖会平滑失真 |
| NASADEM | 30m | 正高（EGM96） | NASA EarthExplorer | SRTM 优化版，去噪、填洼更好，适合水文汇水分析 |
| AW3D30（JAXA ALOS World 3D） | 30m | 正高（EGM96） | JAXA 申请 / 国内镜像站 | 立体摄影测量，山地细节通常优于 SRTM；注意区分同名 AW3D30 DSM（含树冠，不能当地面 DEM 用） |
| ALOS PALSAR RTC（ASF） | 影像 12.5m，DEM 源 30m | —— | ASF Vertex | 是雷达影像，不是独立高程，仅辅助识别地物 |

峦头系统建议：主力用 Copernicus DEM GLO-30 做全域底图；重点片区用 GEDTM30（裸地）与 AW3D30 交叉比对山脊线。GEDTM30 的定位是第二意见层，不是无声替换——实测判定见 `docs/GEDTM30对比-博白玉林窗口实测-2026-11-03.md`。不要下载 AW3D30 DSM。

### 1.3 GEDTM30 的使用边界（2026-11-03 博白/玉林实测）

GEDTM30 是把 Copernicus DEM 与 ALOS World3D 集成、用 ICESat-2/GEDI 训练得到的 30m 裸地 DTM，EGM2008 正高，CC-BY-4.0。它不是"比 GLO-30 更准的同一产品"，而是"去掉树冠/建筑后的地面估计"，两者是产品定义不同：

- **通过 1 像元容差**：连续山脊线（中位 0m、p90 30m、98%+ 在 1 像元内）；主入海口水口（同一口 ±1 像元，面积 −1.3%，IoU 0.943）；海岸线中位/p90（30/30m）。
- **超过容差**：博白平坦盆地的内部 D8 流域（配对点面积 −22.9%，IoU 0.753；终端流域 IoU 0.570，两个终端洼点相距 10.4km）；逐像元坡度等级（13.32% 变类）；填洼体积（−21.1%，深填 −45.2%，是 GED 的优势但确实改变了水文输入）。
- **内部检查点一稳一不稳**：北流附近 +2.4%、IoU 0.970（稳）；博白附近 −22.9%（不稳）。所以不能一刀切，必须逐点双算。
- **博白的 10.4km 出口位移主要是数值伪影**：两边最大汇流点 fdir 都是 254（pysheds 平坦区/无方向哨兵），是低起伏区 D8 平坦解算的死点，不是真实分水岭搬了 10km；但"平地 D8 不可跨数据源移植"这个结论成立。

实操规则：GLO-30 继续做生产底图；GEDTM30 只对"新分析"或"可疑冠层区"做交叉核对；站点级水口/分水岭必须两套都跑 + 现场控制点；绝对高程阈值先在重点地块布 GNSS/水准点，不要套全省常数。

### 1.4 影像底图与可下载影像（与 DEM 互补，不能互相替代）

**关键结论（先看这一句）**：能公开批量下载、允许商用、并能裁切/投影/与 GLO-30 同网格叠加的 10m 级主力只有 **Sentinel-2 L2A**；Landsat 8/9 与 HLS 是 30m 补充；国产 2m 一张图、GF-1/2/6 是申请/审批制；天地图、Esri、Google 以及吉林一号的**在线地图**是"只看不存"的底图。吉林一号要分两个产品看：**在线地图服务**只看不存；**遥感商城的存档影像**可付费下载，但按订单授权。影像回答"地表是什么"，DEM 回答"多高、往哪流"；影像不能补 DEM 的高程，DEM 也不能替影像判读。

| 渠道/产品 | 类型 | 空间分辨率 | 重访/覆盖 | 许可与费用 | 能否批量下载/离线 | 在广西的定位 |
|---|---|---|---|---|---|---|
| Sentinel-2 MSI L2A（ESA/欧盟） | 光学多光谱 | 10m（B02/B03/B04/B08）/20m/60m | 单星 10 天、双星约 5 天；幅宽 290km，产品按约 110km×110km MGRS 图幅切分 | Copernicus Sentinel Data Legal Notice：free, full and open，允许包括商业在内的使用；署名 "Copernicus Sentinel data [Year]" | 可以；CDSE OData/STAC 检索，需免费账号令牌；单景 zip 下载 | **主力影像层**：旱季真彩色、NIR、SCL 云掩膜，重点地块人工判读 |
| Landsat 8/9 OLI/TIRS L2 | 光学多光谱 | 30m 多光谱 / 15m 全色 / 100m 热红外 | 单星 16 天，双星约 8 天；幅宽 185km | 美国公共领域（public domain），免费 | 可以；USGS EarthExplorer / STAC | 30m 长时序补充；比 Sentinel-2 粗，但存档长、云量筛选成熟 |
| HLS v2（HLSS30/HLSL30） | 光学多光谱 | 30m | 2–3 天（Landsat+Sentinel-2 融合） | NASA LP DAAC 免费开放 | 可以；Earthdata Search / LP DAAC | 想把 Landsat 与 Sentinel-2 放到同一网格做时序时用；分辨率仍是 30m |
| MODIS MOD09Q1 / MOD09A1 | 光学多光谱 | 250m / 500m | 8 天合成 | NASA 免费开放 | 可以；LP DAAC / Earthdata | 只做全省物候、大范围植被趋势；不能用于地块级峦头 |
| 2021 全国 2m 一张图（GF1/GF2/GF6/ZY3 等） | 正射影像 | 2m | 全国覆盖；2021 版 19.67TB / 8,037 景 | 国家对地观测科学数据中心：科研免费，需注册申请；**商用未在发布页授权** | 可以；GeoTIFF 分景下载，不是瓦片服务 | 重点地块的高清底图；用前先确认申请用途与商用条款 |
| GF-1 / GF-6 WFV 16m | 光学多光谱 | 16m | 幅宽约 800km，重访数天 | 中国资源卫星应用中心注册申请；16m 宽幅通常可申请，2m 需审批/付费 | 可以；申请通过后下载 | 省级宏观影像；适合看大范围植被/水体，不适合地块边界 |
| GF-1 PMS 2m/8m、GF-2 PMS 0.8m/3.2m、GF-6 PMS 2m/8m | 光学多光谱 | GF-2：0.8m 全色 / 3.2m 多光谱；GF-1/6：2m 全色 / 8m 多光谱 | 幅宽 45–90km | 申请/审批制；2m 级通常科研合作或付费，商用需授权 | 可以；审批后下载，禁止第三方转售 | 需要 1m 级重点地块时用；GF-2 常被口头叫"1m/4m"，实际是 0.8m/3.2m |
| 吉林一号（JL1） | 光学多光谱 | 0.5m 级（精绘/基础/1m 降采样，按产品） | 全国双月度更新（官方口径） | 商业付费；免费仅限活动/兑换码，**不是长期每日免费配额**；商城存档影像按订单授权 | **在线地图**仅授权账号/API；**商城购买**可下载交付文件（需登录、按面积计价） | 预算允许时的 0.5m 重点地块底图；购买前核对最终像元、处理方式和授权 |
| 天地图影像（img/cia） | 在线瓦片底图 | 随级别变化 | 全国；WMTS | 免费 Key，个人/企业配额不同；以控制台为准 | **只看不存**；禁止批量抓取/离线镶嵌 | 合规展示底图、报告插图；不要拿它做全省离线底图 |
| Esri World Imagery | 在线瓦片底图 | 全球 15m 起，部分城市 0.3–1.2m | 全球；XYZ/WMTS | Esri Master License Agreement；在线可视化可用，系统性离线请求被明确禁止 | **只看不存**；批量下载/镶嵌/再分发需 Esri 授权 | 对照查看、找疑点；不要进入交付数据 |
| Google Satellite | 在线瓦片底图 | 随级别变化 | 全球 | Google Maps Platform ToS "No Scraping"；禁止批量下载/预取/存储 | **不建议**；非官方 `mt1.google.com/vt` 端点不受许可保护，可能被封 | 仅个人临时对照；不要写进任何交付物 |
| Maxar / Planet / Airbus | 商业光学 | 0.3–3m | 商业任务/存档 | 单景/订阅报价 | 合同授权 | 高预算、高时效项目；个人项目一般不必 |

**你列的那份清单里最容易踩的 6 个口径坑**：

1. **"Sentinel-2 一景 110km、全省 4–6 景"**：110km 是 L2A 产品图幅（MGRS tile，约 110km×110km，100km 格网步长、相邻约 4.9km 重叠）；290km 是 MSI 成像幅宽；"4–6 景"是数据条带/datatake 口径。按 L2A 图幅算，广西全省单期约需 **50 个左右 MGRS 图幅**（UTM 48/49 两带，48Q/48R/49Q/49R），不是 4–6 景。做无云季度镶嵌时，候选景数还要再乘几倍。
2. **"Sentinel-2 是 CC BY 4.0"**：官方许可不是 CC BY 4.0，而是 **Copernicus Sentinel Data Legal Notice**（free, full and open，允许商业使用，要求署名 "Copernicus Sentinel data [Year]"）。只有某些再分发产品会另标 CC BY 4.0，不要把再分发许可证当成 Sentinel 原始数据许可证。
3. **"GF-2 是 1m/4m"**：GF-2 PMS 的正式指标是 **0.8m 全色 / 3.2m 多光谱**；"1m/4m"是市场口头 rounding。做分辨率预算时按 0.8m/3.2m 算。
4. **"吉林一号有免费每日配额"**：没有长期每日免费配额。免费只出现在双十一/限时活动/兑换码（例如 2024 年双十一每人 10km²），常规使用是商业付费；2026 年上线的在线地图服务是按调用次数/包年付费，系统会先消耗赠送额度。
5. **"天地图个人每日 1 万次"**：这个数字来自二手教程，官方开发许可页只说明要申请 Key、按账号类型分配配额，**没有承诺固定的个人 1 万次/日**；以控制台实际配额为准。
6. **"Esri/Google 免费所以能下载"**：免费的是"在线看"，不是"下载/离线/再分发"。Esri 官方明确禁止通过其他应用或服务系统性请求离线瓦片；Google 官方 ToS 明确禁止 bulk download/scrape。把它们拼成离线底图再交付，属于许可风险，不是技术问题。

**对风水峦头的实际选择**：

- 高程判断继续用 GLO-30 生产、GEDTM30 交叉核对；影像只做"水口、明堂、道路、植被、人工物"的人工对照，不参与高程/坡度/汇流计算。
- 广西旱季（11 月–次年 2 月）的 Sentinel-2 L2A 真彩色 + NIR 是最实用的免费影像组合；重点地块再申请 2m 一张图或买 GF-2/吉林一号 0.5m。
- 需要"影像 + 地形"一起看时，用 QGIS 把影像放在 DEM 山体阴影上方，透明度 40–60%；不要用影像去"修正" DEM 的高程。

**合规红线**：

- 天地图、Esri、Google、吉林一号**在线图**：只在线看/截图做报告插图，不批量下载瓦片、不拼离线底图、不再分发。吉林一号**商城的付费存档影像**不在此列，但必须按采购合同使用，不能转售或超范围分发。
- Sentinel-2：可以商用，但必须保留 "Copernicus Sentinel data [Year]" 署名；修改过的产品要注明 "Contains modified Copernicus Sentinel data [Year]"。
- 2m 一张图：发布页写的是"科研免费"，商用/对外交付前必须向数据中心确认许可；不要把"科研免费"当成"商用免费"。
- GF 系列：按申请/审批用途使用，不转售、不超范围分发；涉密/敏感区域按国家规定处理。

### 1.5 商业亚米级影像采购：吉林一号 vs Pléiades Neo（2026-11-03 核验）

**先分清三件事**：开源下载器解决"怎么下"，不解决"数据从哪来、能不能免费用、能不能离线交付"；在线地图服务不等于可购买存档；商品名里的 "0.5m / 30cm" 要区分原生分辨率、处理后分辨率、交付像元大小。

| 项目 | 吉林一号遥感商城 | Airbus Pléiades Neo |
|---|---|---|
| 入口 | https://www.jl1mall.com/store/ | https://space-solutions.airbus.com/imagery/our-optical-and-radar-satellite-imagery/pleiades-neo/ |
| 最高原生分辨率 | 0.5m 级（不同卫星/产品不同） | 30cm 原生 |
| 检索方式 | 行政区、地图绘制、KML/KMZ、ZIP（需含 .shp 和 .prj） | 按 AOI 查存档/下任务，走官方销售/订购流程 |
| 筛选 | 日期、云量、侧摆角、质量等级、卫星/分辨率 | 日期、分辨率、云量、入射角等（以报价流程为准） |
| 计价/最小面积 | 矢量最小宽度 5km；不足 25km² 按 25km² 计价（页面自动扩充） | 按景/面积/任务报价，需询价 |
| 云量口径 | **整景云量**，不代表所选 AOI 内云量 | 需在报价/预览阶段核对 AOI 内云量 |
| 处理/交付坑 | "0.5m 精绘"由优于 0.5m 数据重采样；"1m 降采样"由 0.5m 降至 1m；商品名不等于原生 | HD15 是由 30cm 经 AI/ML 增强的 15cm 产品，不是原生 15cm |
| 授权 | 按订单/合同；采购前书面确认离线保存、内部处理、商用、成果交付 | 按合同；同样逐项确认 |

**本次实测的库存口径**（重要，别把 0 条当没影像）：

- 吉林一号商城的库存检索接口需要登录令牌（浏览器请求带 `Authorization: Bearer`）。匿名直接调 `/accessapi/archiveSearch/product/v1/search` 会返回 `status=200, totalSize=0`，这是**软鉴权**，不是"广西没有影像"。没有账号就不能下"有/没有"的结论。
- Airbus 没有公开的匿名库存查询接口，广西覆盖、日期、云量、价格都要走官方询价/预览。
- 因此本节只确认"渠道存在、能力与坑"，不确认"广西某 AOI 现成有货"；后者必须登录商城或找销售查库。

**采购前验收清单**（写进询价邮件/合同附件）：

| 验收项 | 要确认的内容 |
|---|---|
| 文件格式 | 优先带坐标 GeoTIFF；JP2/DIMAP 先要样本测试 |
| 几何处理 | 正射产品，不是未正射原始影像 |
| 分辨率 | 原生分辨率、处理方式、最终像元大小（是否降采样/增强） |
| 实际质量 | AOI 内云/雾/山体阴影/拼接缝，不只看整景云量 |
| 时相 | 拍摄日期；是否多日期拼接 |
| 授权 | 本地长期保存、内部处理、商用、成果展示/交付分别允许到什么范围 |
| 样本 | 先买 25km² 或单景样本，在 QGIS 里验证定位、投影、清晰度，再扩大 |

**建议路线**：全区底座继续 Sentinel-2 L2A；重点地块（村口、山口、小流域）先查吉林一号 0.5m 库存，预算允许再询 Pléiades Neo 30cm。不要为了"全省最高清"一次性买全区——成本高、云量/时相难统一，且 30m DEM 的峦头分析并不需要全省亚米级影像。

### 1.6 DEM 许可与 QGIS 免账号取数（2026-11-04 核验）

**先看许可，再看分辨率**。同样是 30m，GLO-30 是 DSM（含树冠/建筑），GEDTM30 和 FABDEM 是裸地 DTM；三者的许可、商用边界和取数方式完全不同。

| 数据 | 类型 | 分辨率 | 许可 | 可商用 | 要账号 | 广西适用 | 取数方式 |
|---|---|---|---|---|---|---|---|
| Copernicus GLO-30 | DSM | 30m | Copernicus DEM 开放许可（以 ESA 产品条款为准） | 可，需遵守条款 | 否 | **生产底图** | AWS COG 按窗口流式读取 / 瓦片下载 |
| GEDTM30 | DTM | 30m | **CC BY 4.0** | 可，需署名 | 否 | **第二意见层** | 单幅全球 COG，`/vsicurl/` 只读所选窗口 |
| FABDEM V1-2 | DTM | 30m | **CC BY-NC-SA 4.0** | **不可**；商用需联系 fabdem@fathom.global | 否 | 仅内部非商业对照 | 按瓦片下载 |
| ANADEM | DTM | 30m | 以发布页为准 | 以发布页为准 | 否 | **不适用：仅南美** | 单幅 COG |
| ALOS AW3D30 | DSM | 30m | JAXA 条款 | 商用前必须核对 | 是（注册） | 交叉核对 | JAXA 申请 / 镜像 |
| NASADEM | DSM | 30m | 公有领域（NASA） | 可 | Earthdata | 水文补充 | EarthExplorer |
| SRTM GL1 | DSM | 30m | 公有领域（NASA） | 可 | 否 / Earthdata | 长时序对照 | USGS / NASA |

**四个最容易踩的坑**：

1. **FABDEM 不是"免费可商用的 GLO-30 升级版"**。它是 CC BY-NC-SA 4.0，**非商业**且要求相同方式共享；商业使用必须单独联系 Fathom。把它放进付费产品的生产链，属于许可风险，不是技术选型问题。
2. **Global DEM Portal 插件不包含 FABDEM**。它提供的是 SRTM GL1、NASADEM、ALOS AW3D30、Copernicus GLO-30、Mapzen、ANADEM、GEDTM30、SRTM GL3、Copernicus GLO-90 九种数据，没有 FABDEM。
3. **ANADEM 只覆盖南美**，对广西没有可用数据。GEDTM30 才是全球 DTM。
4. **OpenTopography 的 QGIS 下载插件需要免费 API key**，不是"免注册"。不想申请 key 就用 Global DEM Portal 或直接 `/vsicurl/`。

**Global DEM Portal（QGIS 插件）**：官方插件库可检索到，MIT 许可，元数据版本 **1.4.1**，支持 QGIS 3.22–4.99；**免账号、免 API key**。它按 1°×1° 瓦片选择下载，可合并、接缝匀色、重投影。GEDTM30（约 403GB）和 ANADEM（约 66GB）是单幅全球 COG，插件只通过 GDAL `/vsicurl/` 读取所选窗口，不会整包下载。上游 README 写明在 QGIS 4.0.3 上端到端验证；**本机只核验了插件元数据、MIT 许可证和上游 README，未实际安装运行该插件**，第一次用请先小窗口试。

**OpenTopography DEM Downloader（QGIS 插件）**：插件库编号 2593，版本 4.2，需在 OpenTopography 注册后申请免费 API key；适合按 AOI 直接取 DEM。**本机未安装运行**，只核验了插件条目与 API key 前提。

**Copernicus AWS COG 流式读取（已实测）**：

```text
https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/
  Copernicus_DSM_COG_10_N23_00_E109_00_DEM/
  Copernicus_DSM_COG_10_N23_00_E109_00_DEM.tif
```

2026-11-04 用 Range 请求实测返回 `206 Partial Content`，
`Content-Range: bytes 0-1023/48851794`，即单瓦片约 48.85MB，支持按需读取。
QGIS 里直接把下面的字符串粘进“添加栅格图层”的源：

```text
/vsicurl/https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/Copernicus_DSM_COG_10_N23_00_E109_00_DEM/Copernicus_DSM_COG_10_N23_00_E109_00_DEM.tif
```

适合单点核查、临时看一块；全省生产仍建议走 06 脚本的瓦片清单下载后本地拼接，避免大量 Range 请求和网络抖动。`scripts/06_build_tile_list.py` 生成的
`dem_tiles_guangxi_urls.txt` 就是这套 URL。

**结论**：生产底图继续 GLO-30；第二意见用 GEDTM30（CC BY 4.0，可商用）；FABDEM 只做内部非商业对照，不进商业交付；影像用 Sentinel-2 L2A 并保留
"Copernicus Sentinel data [Year]" 署名。任何数据源替换都要显式记录，不做无声替换。


## ASF Vertex 操作步骤（下载 ALOS PALSAR RTC 影像，非独立 DEM）

仅当你需要雷达影像辅助识别河道、地表覆盖时使用；纯海拔分析走第 3 节渠道。

注册并登录 NASA Earthdata 账号（https://earthdata.nasa.gov），用同一账号登录 ASF Vertex：https://search.asf.alaska.edu/

顶部 Dataset 选择 ALOS PALSAR Radiometric Terrain Corrected (RTC)（ALOS-1）或 Sentinel-1 RTC。

Area of Interest：

- 方式 A：在地图上框选广西范围（广西经纬度约：经度 104.5°–112.1°E，纬度 20.5°–26.4°N）；
- 方式 B：上传广西边界 GeoJSON（第 5 节），自动裁剪范围。

Additional Filters → File Type 勾选 GeoTIFF；可按年份、轨道方向（Ascending/Descending）筛选。

结果列表中每个场景包含：_rtc.tif（雷达影像）、_dem.tif（辅助地形，源 SRTM/NED）、_mask.tif 等；按需下载。

批量下载：结果页 Download metadata CSV，配合 asf_search Python 包按 URL 批量拉取。

### 2.1 正规独立 DEM 下载渠道（推荐）

USGS EarthExplorer（https://earthexplorer.usgs.gov）：选 SRTM GL1 / NASADEM，框选广西，下载 GeoTIFF。

Copernicus DEM：AWS 公开桶 s3://copernicus-dem-30m/，按瓦片编号下载；或 Copernicus Hub。

JAXA AW3D30：JAXA 网站注册申请；国内可从地理空间数据云等镜像检索。

广西瓦片编号按 1°×1° 或 5°×5° 分块，下载覆盖 104.5–112.1°E、20.9–26.4°N 的全部瓦片即可。

## 高程基准原理（先看懂，再决定要不要转换）

### 3.1 三个高度概念

| 名称 | 符号 | 基准面 | 说明 |
|---|---|---|---|
| 大地高（椭球高） | H | WGS84 / CGCS2000 参考椭球面 | GNSS 接收机直接输出的几何高度 |
| 正高 | H_orth | 大地水准面（EGM96 / EGM2008，近似平均海平面） | SRTM、AW3D30、Copernicus DEM 输出的就是正高 |
| 正常高（1985 国家高程基准 H85） | H85 | 似大地水准面，零点为青岛验潮站 | 国内地形图、师傅口中"海拔"使用的基准 |

### 3.2 换算关系

大地高 H = 正常高 H85 + 高程异常 ζ

=> H85 = H - ζ

ζ（高程异常）由 EGM2008 重力场模型内插得到；广西一带 ζ 约 20–35m（这是"椭球高与海拔差几十米"说法的来源，只在你手里是椭球高时才需要减）。

SRTM / AW3D30 / Copernicus DEM 已经是正高，不需要再减几十米；它与 1985 基准之间只差大地水准面与似大地水准面的微小系统差。

据武汉大学学报对沿海省份 GNSS 水准点的统计，广西 1985 基准相对模型偏差约 -0.022 ~ -0.093m（厘米级）。**口径分歧（显式记录）**：另一种说法认为广西 1985 与 EGM2008 的差异可达几十厘米到一米；两者可能是比较对象/样本/区域不同，本文不替任何一方定论。可确定的是：GLO-30 与 GEDTM30 同为 EGM2008 正高，**两套数据互比不受该分歧影响**；只有与本地地形图/实测海拔对齐时才需要基准校正，且应在重点地块用 GNSS/水准控制点做局部拟合，不要套全省常数。严格测绘需用广西似大地水准面精化模型（广西已建成厘米级第二代模型，但不对外公开）。

### 3.3 给你的实际判断

只做山脊、山谷、坡度、汇水、相对高差分析：直接用下载的正高 DEM，不做基准转换，结论不受影响。

需要和本地地形图、实测海拔数字对齐：在重点山头用 GNSS 实测几个控制点做局部拟合，比套用全球 EGM 更可靠。

只有当输入数据明确标注为 WGS84 椭球高时，才执行第 6 节的基准修正流程。

## QGIS 操作流程（加载 → 裁剪 → 可选基准修正）

### 4.1 安装与基础设置

安装 QGIS 3.34+（原生支持 Apple Silicon / M 芯片）。

项目 → 属性 → CRS：临时使用 EPSG:4326 (WGS84)；出图/量算时可投影到 EPSG:32649 (UTM 49N) 或 CGCS2000 高斯-克吕格投影。

### 4.2 加载 DEM 瓦片

图层 → 添加图层 → 添加栅格图层，选中 data/raw_dem/ 下全部 tif（可多选）。

右键图层 → 属性 → 符号化：选择单波段伪彩色，色带选"地形"（Terrain），便于观察山地起伏。

加载广西边界 GeoJSON（第 5 节）。

### 4.3 按广西边界裁剪（QGIS 图形化方式）

处理工具箱搜索 Clip raster by mask layer（按掩膜层裁剪栅格）。

输入图层：待裁剪 DEM；掩膜层：广西边界 GeoJSON；

匹配 CRS 保持默认；勾选"将裁剪区域外设为透明"；

输出 guangxi_dem.tif；多瓦片重复执行后，用 Merge 工具合并。

### 4.4 生成等高线 / 坡度 / 坡向 / 汇水线（峦头常用，注意顺序）

前置要求：坡度、坡向、汇流累积必须先把 DEM 投影到米制 CRS（桂东 EPSG:32649），在 4326 经纬网上直接算坡度会虚高；水体必须先掩膜再填洼，详见《DEM水文预处理-水体掩膜与假洼地处理.md》。

等高线：工具箱 Contour，间隔 20m（山地）或 10m（重点片区），4326 上即可提取。

坡度：Slope；坡向：Aspect——在米制投影 DEM 上执行；邻域含 nodata 的像元应输出 nodata，不要用均值补边，否则省界/水体边缘会出现一圈假陡壁。

汇水线：先水体掩膜 → 陆地填洼 Fill sinks → Flow direction → Flow accumulation → 按阈值提取河网；开阔湖库不能靠填洼消除，必须先掩膜为 nodata；本数据集内陆主河道本身是真实河床高程，不要用河槽线去切主河道。

本仓库已把上述米制成果预置成 QGIS 工程：打开 `qgis/guangxi_terrain.qgs` 即可看到高程、山体阴影、坡度、坡向、汇流累积、河网和站点层；坡度/坡向/汇流累积默认关闭，按需勾选。样式在 `qgis/styles/`，工程说明见 `qgis/README.md`。工程只做可视化与量测，不含任何吉凶评分。

### 4.5 （仅椭球高数据）基准修正：椭球高 → 正常高

下载 EGM2008 高程异常栅格（GeographicLib 提供 geoid 网格，或从公开 DEM 基准包获取），加载进 QGIS。

处理工具箱 → 栅格计算器（Raster Calculator）：

```
"guangxi_ellipsoid.tif" - "egm2008.tif"
```

即 H85 ≈ H_椭球 - ζ，输出 guangxi_dem_h85.tif。

若需要叠加 1985 基准系统差，可在控制点上量取局部偏差后再做常数/曲面拟合；无控制点时不要硬套全球模型。

### 4.6 3D 地形查看

图层 → 属性 → 3D Viewing：勾选"Enable 3D rendering"，设置垂直缩放系数（广西山地建议 1.5–2.5 倍夸张显示，便于观察）。

切换到 3D 地图视图，叠加天地图·广西最新影像作为底图，即可得到"最新影像 + 真实地形起伏"的对照效果。

### 4.7 QGIS 底图连接串（在线底图，只看不存）

QGIS 里统一用：**图层 → 添加图层 → 添加 XYZ 图层（Add XYZ Layer）→ 新建**，把下面的 URL 粘进去。注意 QGIS 的占位符顺序是 `{z}/{y}/{x}`，不是 `{z}/{x}/{y}`。

| 底图 | URL（把 `YOUR_KEY` 换成天地图 Key） | 建议 CRS | 说明 |
|---|---|---|---|
| 天地图影像（Web Mercator） | `https://t0.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=YOUR_KEY` | EPSG:3857 | 最常用；国内访问稳定；Key 在天地图控制台申请 |
| 天地图影像（经纬度） | `https://t0.tianditu.gov.cn/img_c/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=c&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=YOUR_KEY` | EPSG:4326 | 需要和 4326 数据对齐时用；不要和 3857 底图混用 |
| 天地图影像注记 | `https://t0.tianditu.gov.cn/cia_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cia&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=YOUR_KEY` | EPSG:3857 | 叠在影像上方，透明度按需调低 |
| Esri World Imagery | `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}` | EPSG:3857 | 在线对照可以；**不要批量导出/拼离线底图**，Esri 明确禁止系统性离线请求 |
| Google Satellite（不推荐） | `https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}` | EPSG:3857 | 非官方端点，不受 Google Maps Platform 许可保护；Google ToS 禁止 bulk download/scrape；不要写进交付物 |

使用要点：

1. 天地图 Key 申请：https://console.tianditu.gov.cn/ （或从 https://lbs.tianditu.gov.cn/ 进入控制台）；个人/企业配额不同，以控制台为准。
2. 天地图 `_w` 与 Esri 都是 Web Mercator；如果你的 DEM 是 EPSG:32649，QGIS 会自动实时重投影，显示没问题，但**量算/坡度仍要在 32649 上做**。
3. 在线底图只用于对照。不要用 QGIS 的"导出 → 保存为"去批量导出瓦片，也不要用脚本抓瓦片拼离线底图；这是许可红线，不是技术优化。
4. 报告插图可以用截图，但要保留底图署名/来源；商业交付前先看对应平台的许可条款。

### 4.8 Sentinel-2 在广西的检索与筛选（L2A 实操）

Sentinel-2 不是"底图连接串"，而是"检索 → 下载 → 本地加载"的科学数据。广西的可用窗口和筛选口径如下：

**Step 1：注册 CDSE 账号**

在 https://dataspace.copernicus.eu/ 注册免费账号。检索可以匿名，下载必须登录拿令牌；脚本用环境变量 `CDSE_USERNAME` / `CDSE_PASSWORD` 或 `CDSE_TOKEN`，不要把密码写进命令行。

**Step 2：确定 AOI**

- 广西全省：`--bbox 104.45 20.90 112.06 26.39`
- 博白/玉林重点窗口：`--bbox 109.55 21.45 110.55 23.10`
- 也可以 `--aoi data/guangxi.geojson`，脚本取 GeoJSON 的外接矩形做检索（骨架版不做多边形精确裁切）。

**Step 3：产品类型选 L2A，不选 L1C**

`--product-type S2MSI2A`。L2A 是地表反射率（BOA），已经做过大气校正；L1C 是大气顶（TOA），还要自己跑 Sen2Cor，除非你有特殊需求，否则不要选。

**Step 4：时间选旱季**

广西光学窗口以 **11 月–次年 2 月** 最好；5–9 月云雨多，单景可用率低。做季度镶嵌时，建议按"11 月–1 月"和"2 月–4 月"分段，各取中位数/低云合成，不要把全年混在一起。

**Step 5：云量阈值先严后松**

`--cloud 10` 先筛；如果某个月没有结果，再放到 20。云量是整景元数据，不等于 AOI 内无云；下载后必须用 SCL 云掩膜再检查一遍，尤其是广西常见的低云/雾和山体阴影。

**Step 6：按 MGRS 图幅筛**

广西落在 UTM 48/49 两带、纬度带 Q/R：`48Q`、`48R`、`49Q`、`49R`。博白/玉林窗口在 `49Q`；脚本的 `--tile 49Q` 是按产品名做子串过滤（产品名里含 `T49Q...`）。全省单期约 50 个图幅，不要一次把整个省的所有日期都下载；先用小 bbox + 1–2 个月试。

**Step 7：下载后怎么在 QGIS 里看**

1. L2A 的 zip 解压后是 `*.SAFE/GRANULE/.../IMG_DATA/R10m/*_B04_10m.jp2` 等；QGIS 可以直接拖 `.jp2`。
2. 真彩色：B04（红）→ B03（绿）→ B02（蓝）；NIR 用 B08；SCL 是 20m 云/地物分类，用来掩云。
3. 显示拉伸可以自动，但分析要用原始反射率 DN，不要用拉伸后的显示值。
4. 和 DEM 叠加时，影像保持 UTM 32648/32649，DEM 也用米制；只在最终出图时重采样，不要把 DEM 重投影到 4326 再算坡度。
5. 多景镶嵌先做云掩膜，再做中位数/低分位合成；顺序反了会把云当成地表。

**Step 8：用脚本批量检索/下载**

脚本：`scripts/08_download_sentinel2.py`（仅标准库，不需要 requests）。已内置 `guangxi` / `bobai` 两个 AOI 预设和 MGRS 前缀过滤；`--sort cloud` 会先扫描 `--scan` 条再按整景云量排序；`--min-size 100` 可剔除只覆盖省界的碎图幅；`--bands` 可在下载后只解压需要的波段；`--save-search` 把检索命中的元数据另存为 JSON，方便交给下游脚本或人工复核。

```bash
# 1) 只检索：博白/玉林窗口，按云量从低到高，并把命中清单存档
python3 scripts/08_download_sentinel2.py \
  --region bobai \
  --start 2025-11-01 --end 2026-02-28 \
  --cloud 20 --sort cloud --limit 10 --scan 500 \
  --save-search data/sentinel2/bobai_hits.json \
  --cacert /etc/ssl/cert.pem

# 2) 全省：先筛掉 <100MB 的边缘碎图幅，再看最低云量
python3 scripts/08_download_sentinel2.py \
  --region guangxi \
  --start 2025-11-01 --end 2026-02-28 \
  --cloud 20 --sort cloud --min-size 100 --limit 20 --scan 500 \
  --cacert /etc/ssl/cert.pem

# 3) 确认后下载；--bands 只解压真彩色/NIR/云掩膜
export CDSE_USERNAME='你的CDSE邮箱'
export CDSE_PASSWORD='你的CDSE密码'
python3 scripts/08_download_sentinel2.py \
  --region bobai --start 2025-11-24 --end 2025-11-24 \
  --cloud 5 --sort cloud --limit 1 \
  --download --bands B02,B03,B04,B08,TCI,SCL \
  --out data/sentinel2 --cacert /etc/ssl/cert.pem
```

脚本会生成 `data/sentinel2/manifest.jsonl`（每景的 Id、名称、日期、云量、图幅、大小、下载状态）和 `query.json`（本次查询口径）；`--save-search` 则把本次命中清单（id/name/datetime/cloud_cover/tile/content_length/s3_path）写成独立 JSON，检索阶段即可使用，不必先下载。下载用 `.part` 断点续传，遇到 401 自动刷新令牌，遇到 429/5xx/超时退避重试。`--bands` 会把选中的 JP2 解到 `data/sentinel2/<产品名>.SAFE/`，zip 仍保留。单景 zip 常见数百 MB 到 1GB+，先用小窗口试，确认流程再放大。

云量排序的三个限制（写在脚本输出和这里，避免误读）：

1. `--sort cloud` 只在扫描到的 `--scan` 条内排序，不是全库最小云量；要看全库就把 `--scan` 调大，但会更慢。
2. 云量是整景元数据，不代表 AOI 内无云；下载后必须用 SCL 再掩膜。
3. 省界附近有大量只覆盖几公里的碎图幅，`--min-size 100` 可过滤，但会连带滤掉小 AOI 的部分合法景；按用途取舍。

**本次库存快照（2025-11-01–2026-02-28，CDSE 匿名检索，2026-11-03）**：

- 博白/玉林窗口（`--region bobai`，整景云量 ≤20%）：57 景；按整景云量排序前 5 均为 0.0%，日期 2025-11-24、2026-01-11，图幅 49QCE/49QCF/49QDE/49QDF。
- 广西全省（`--region guangxi`，整景云量 ≤20%）：626 景；扫描前 500 景、剔除 <100MB 碎图幅后 452 景；0.0% 云量的前 8 景日期为 2025-11-24/26、2025-12-14、2025-12-27，图幅 48QVM、48RWP、48RVN、49RDK、49REJ、49RFH/49RFJ/49RFK。
- 这些是**整景云量**，不是 AOI 内云量；且 `--sort cloud` 只在前 500/626 景内排序。它们说明"旱季有大量低云候选"，不替代逐景 SCL/AOI 检查。
- 本次检索结果已落盘：`data/sentinel2/guangxi_hits_2025-11_2026-02.json`（50 景）与 `data/sentinel2/bobai_hits_2025-11_2026-02.json`（20 景），可直接作为下载候选清单复核。

macOS 自带 Python 如果报 `SSL: CERTIFICATE_VERIFY_FAILED`，加 `--cacert /etc/ssl/cert.pem`（或 `export SSL_CERT_FILE=/etc/ssl/cert.pem`）；不要为了省事关掉证书校验。

### 4.9 QGIS 影像/DEM 插件与开源下载器（2026-11-03 核验，DEM 插件 2026-11-04 补）

**先立规矩**：下载器只解决"怎么下"；数据源是否免费、是否允许离线/商用，由数据源许可决定。Google/Esri 底图抓取工具能跑，但不等于拿到授权。

**QGIS 插件（按实用度排序）**：

| 插件 | 数据源 | 能做什么 | 前提/坑 | 核验 |
|---|---|---|---|---|
| Sentinel 2 Image Downloader | CDSE | 按 AOI/日期/云量下载 L2A/L1C；选波段、指数、VRT 合并、快视图 | 需 CDSE 账号；QGIS 3.40.5 有 numpy 兼容问题，README 建议 numpy==1.26.4；仓库 4★，2026-04 仍在更新 | 插件库存在；仓库 caliskanmurat/qgis_sentinel2_image_downloader_plugin |
| Optical Downloader | Microsoft Planetary Computer | 画 AOI 搜 Sentinel-2 L2A / Landsat C2 L2，按 AOI 云量阈值筛选，SCL/QA 掩膜，输出多波段 GeoTIFF | 免账号/API Key；要求 QGIS ≥3.0；0★，2026-08 新插件，先小范围试 | 插件库存在；仓库 iliasmachairas/Optical-Downloader |
| Global DEM Portal | SRTM GL1、NASADEM、AW3D30、GLO-30、Mapzen、ANADEM、GEDTM30、SRTM GL3、GLO-90 | 1°×1° 选块下载、合并、接缝匀色、重投影 | 免账号/API key；GEDTM30/ANADEM 为单幅全球 COG，只按窗口 `/vsicurl/` 读取；本机未安装运行，先小窗口试 | v1.4.1 / MIT / QGIS 3.22–4.99；见 §1.6 |
| OpenTopography DEM Downloader | OpenTopography 托管的 DEM | 按 AOI 检索、下载 DEM | 需注册并申请免费 API key；本机未安装运行 | 插件库编号 2593 / v4.2；见 §1.6 |
| SCP | Landsat / Sentinel-2 | 检索、下载、预处理、分类 | 当前主仓库 README 写 QGIS 4.x；QGIS 3.x 用户要在插件管理器装已发布版本并确认兼容 | 插件库存在；仓库 semiautomaticgit/SemiAutomaticClassificationPlugin |
| SentinelHub | Sentinel Hub 商业服务 | 在线检索/处理 | 需要 Sentinel Hub 账号/订阅；不是免费数据源 | 插件库存在 |
| Planet Explorer / OneAtlas | Planet / Airbus 商业服务 | 商业影像检索 | 需商业账号 | 插件库存在 |

**不装插件也能看 GLO-30**：QGIS 的“添加栅格图层”支持 `/vsicurl/https://...tif`，可直接流式读取 Copernicus AWS 上的 COG，不用整幅下载。URL 格式、实测 Range 结果和省域生产建议见 §1.6。

**两个容易记错的插件名**：

- "Sentinel Download"（`sentinel2_download`）是 **Google Earth Engine → Google Drive** 的下载器，不是 CDSE 直连；用之前要 GEE 账号和云项目。
- **"Multi-Source Imagery Downloader" 在 QGIS 官方插件库检索不到**（2026-11-03）。不要从非官方 ZIP 安装来历不明的插件。

**CLI / Python 下载器（按维护状态排序）**：

| 项目 | 星标/许可/最近更新 | 适用 | 备注 |
|---|---|---|---|
| EODAG | 441★ / Apache-2.0 / 2026-11-03 | 多数据源统一检索/认证/下载（STAC、OData、S3） | 只服务 CDSE 时不必引入；要多源时优先 |
| CDSETool | 107★ / MIT / 2026-11-02 | CDSE 查询+并发下载，CLI/Python | 与 08 脚本定位重叠；功能更全 |
| phidown | 105★ / Apache-2.0 / 2026-10-28 | CDSE OData + S3（s5cmd）下载 | S3 下载需配置 eodata 凭据 |
| cdsodatacli | 6★ / MIT / 2026-10-29 | CDSE OData 查询/下载/缓存 | 偏 S1，S2 也能用 |
| fangdt/cdse-data-download | 25★ / 无许可 / 2024-05 | 单文件中文脚本，GeoJSON AOI | 无许可证=复用有风险；仅参考 |
| dsldonn / armkhudinyan / vudongpham | 6★/7★/2★，2024–2026 | 小型批下载脚本 | 维护/文档有限，不建议做生产依赖 |
| sentinelloader | 46★ / MIT / 2023-03 | 按波段/分辨率下载并镶嵌 | **已过时**：代码走 `apihub.copernicus.eu` + sentinelsat，SciHub 2023-10 关闭后不可用 |
| sentinelsat | 1020★ / GPL-3.0 / 已归档 2024-10 | 旧 SciHub API | 仅历史参考，不能用于 CDSE |
| geedim | 108★ / Apache-2.0 / 2026-10-27 | GEE 云掩膜+少云合成+GeoTIFF 导出 | 需 Google Cloud 项目 + EE 认证；导出的是 EE 数据，不是 Google 地图底图 |
| geemap | 4060★ / MIT / 2026-11-02 | GEE 交互分析/导出 | 同上；适合试验流程 |

**Google 卫星底图抓取工具**：`CovMat/google-map-downloader`（36★/MIT）和 `MohammadrezaNarimaniUCDavis/Google_BaseMap_Download`（3★/无许可）确实存在、能导出带坐标 TIFF；但 Google Maps Platform ToS 明确 No Scraping/禁止批量下载瓦片，工具能力不等于许可。不要用于广西全区离线底图或交付物。

**选型建议**：

- 只下 CDSE → 继续用 `08_download_sentinel2.py`（轻量、无依赖），或 CDSETool。
- 多源（CDSE + USGS + Planetary Computer）→ EODAG。
- 不想离开 QGIS → Sentinel 2 Image Downloader（CDSE）或 Optical Downloader（Planetary Computer，免账号）。
- 要少云合成 → geedim（有 GEE 账号时）。
- 任何"Google/Esri 底图下载器"→ 只做临时对照，不进交付。

## 广西行政边界 GeoJSON 获取（裁剪必需）

阿里云 DataV 地理数据（免费、简单，推荐）：

http://datav.aliyun.com/portal/school/atlas/area_selector

选择"广西壮族自治区"（adcode 450000），下载 GeoJSON，保存为 data/guangxi.geojson。

天地图行政区划（官方，2026 年更新）：

https://cloudcenter.tianditu.gov.cn/administrativeDivision/ 注册后下载 GeoJSON。

备选：GitHub 开源仓库 xiangyuecn/AreaCity-JsSpider-StatsGov 的省市区边界数据。

注意：边界为可视化简化边界，正式测绘请使用自然资源部标准边界。

## Python 批量裁剪与拼接（脚本已随文档交付）

### 6.1 目录结构

```
项目根目录/
├── data/
│   ├── raw_dem/            # 下载的原始 DEM 瓦片（.tif）放这里
│   ├── guangxi.geojson     # 广西边界
│   ├── clipped/            # 脚本自动生成的裁剪中间瓦片
│   ├── guangxi_dem.tif     # 最终拼接结果
│   ├── guangxi_land_metric.tif   # 04 产出的米制陆地 DEM
│   ├── hydro_window/       # 03 分窗 30m 水文成果
│   ├── hydro_downsample/   # 03 全省 90m 大势成果
│   ├── hydro_full/         # 03 全域 30m（大内存，默认不跑）
│   ├── sentinel2/          # 08 下载的 L2A zip、query.json、manifest.jsonl、--save-search 清单；--bands 解出 *.SAFE/ 波段目录
│   ├── gedtm30/            # 07 的 GLO-30/GEDTM30 对比窗口与差异栅格
│   ├── fengshui/           # 站点模板与指标 CSV/GPKG/meta；全区 90m 与博白/玉林窗口 30m 起伏度、水系距离/方位栅格
│   └── egm2008.tif         # 可选：高程异常栅格
├── qgis/
│   ├── guangxi_terrain.qgs # 10 生成的一键工程（QGIS 4.2.3 实测）
│   ├── styles/             # 10 个 QML（地形/水文/起伏度/水系/站点）
│   ├── processing/         # fengshui_terrain_analysis.py（QGIS Processing 壳）
│   ├── preview.png         # 默认视图预览
│   └── README.md
└── scripts/
    ├── clip_dem_guangxi.py
    ├── 03_hydro_preprocess.py
    ├── 04_reproject_to_metric.py
    ├── 05_to_cog.py
    ├── 06_build_tile_list.py
    ├── 07_compare_gedtm30.py
    ├── 08_download_sentinel2.py
    ├── 09_site_terrain_metrics.py
    ├── 10_build_qgis_project.py
    └── fengshui_terrain.py  # 客观地形/水系指标引擎（无评分）+ QGIS 壳共用核心
```

### 6.2 安装依赖

```bash
# 基础 GIS（拼接、投影、裁剪）
uv add rasterio geopandas numpy shapely scipy
# 水文计算（pysheds 0.5 版本约束，详见水文文档 4.5）
uv add pysheds scikit-image "numpy<2.3"
```

numpy 必须保持在 2.3 以下（np.in1d 在 2.4 已移除）；scikit-image 为 resolve_flats 硬依赖；本机实测基线 numpy 2.2.6 / numba 0.68.1 / scikit-image 0.26。

### 6.3 使用步骤

把下载的全部 DEM 瓦片放入 data/raw_dem/；

广西边界保存为 data/guangxi.geojson；

打开脚本顶部配置区：

- 普通正高 DEM：保持 DO_DATUM_CORRECTION = False；
- 椭球高数据：改为 True，并填入 EGM2008_GRID 路径；

运行：

```bash
python scripts/clip_dem_guangxi.py
```

脚本自动完成：逐瓦片按边界裁剪 → 剔除无交集瓦片 → 拼接全域 DEM →（可选）基准修正。

### 6.4 脚本能力说明

自动把边界重投影到与 DEM 相同 CRS，避免裁剪错位；

无交集瓦片自动跳过；

统一 nodata 值，避免拼接出现空洞误判；

基准修正模块独立开关，默认关闭，防止误把正高再减一次 ζ。

### 6.5 后续水文/地形脚本（裁剪拼接完成后使用）

| 脚本 | 作用 | 输入 → 输出 |
|---|---|---|
| 02b_merge_unclipped.py | 38 张原始瓦片不套行政边界直接拼接（消除省界封死导致的边界填高），供未裁切水文链使用 | raw_dem/*.tif → guangxi_unclipped_dem.tif |
| 03_hydro_preprocess.py | 阶段 A nodata 邻接连通判海；阶段 B 填洼→平场→D8 流向→累积→面积阈值河网，支持 regional 分窗 / downsample 90m 大势 / full 全域三模式；`--unclipped` 走未裁切链，`--keep-sea` 让海面以 0m 有效面汇出（只在输出掩掉）；内置 resolve_flats nodata 恢复，河网 mask 直接用比较结果的 Raster | guangxi_dem.tif → 陆地 DEM → hydro_window/、hydro_downsample/、hydro_full/；未裁切输出加 `_unclipped` 后缀 |
| 04_reproject_to_metric.py | 4326 投影到米制（32649 默认 / 32648 / albers），生成坡度、坡向；nodata 邻域直接置 nodata；`--unclipped --metric-only` 只投影陆地未裁切域，`--keep-sea` 投影未掩膜原始 DEM 产 flow metric；`--terrain-only` 不重投影，仅用现有米制 DEM 重算坡度/坡向 | 陆地/原始 DEM → guangxi_land_metric.tif / slope_metric.tif / aspect_metric.tif / guangxi_unclipped_flow_metric.tif |
| 05_to_cog.py | 转 COG（DEFLATE + PREDICTOR=3 浮点预测器，禁用 JPEG，1024 瓦片，内置金字塔） | DEM → guangxi_dem_cog.tif |
| 06_build_tile_list.py | 自动生成广西/东扩广东瓦片编号与 S3 URL（COG_10_N.._00_E.._00_DEM），HEAD 探测剔除 404，追加去重不覆盖 | bbox → dem_tiles_guangxi.txt + dem_tiles_guangxi_urls.txt |
| 07_compare_gedtm30.py | 读取已保存的 GLO-30/GEDTM30 栅格，复算配准、差异、山脊、坡度、填洼、流域指标；不重跑 pysheds 路由 | data/gedtm30/*.tif → compare_summary.json |
| 08_download_sentinel2.py | CDSE OData 检索 Sentinel-2 L2A；内置 guangxi/bobai 预设、MGRS 前缀、整景云量排序、`--min-size` 碎图幅过滤、`--save-search` 命中清单；`--download` 断点续传、令牌刷新、429/5xx/超时退避；`--bands` 只解压指定波段 | bbox/GeoJSON/预设 + 日期 → data/sentinel2/*.zip + query.json + manifest.jsonl + 可选 检索清单 JSON / *.SAFE/ 波段 |
| 09_site_terrain_metrics.py | 站点尺度客观地形指标：点位高程/坡度/坡向/汇流/最近河道；窗口起伏、粗糙度、TRI、TPI；前/后/左/右扇区高差与坡度；16 方向径向地平线角、简化前方可见比例；**不输出吉凶评分** | 站点 CSV/GeoJSON + 米制 DEM/坡度/坡向/河网 → CSV + GPKG + meta.json（60 列） |
| 10_build_qgis_project.py | 用 QGIS 自带 Python 把栅格、站点 GPKG、QML 样式组装成 `.qgs`；写相对路径并逐层 `isValid` 复检 | qgis/styles + data → qgis/guangxi_terrain.qgs |
| fengshui_terrain.py | 客观地形/水系指标引擎：高程统计、坡度/坡向、圆统计优势坡向、多尺度起伏度、最近水系距离/方位、D8 来水/去水；站点表 + 全区 90m / 窗口 30m 栅格；**不输出吉凶评分**；QGIS Processing 壳直接调用同一核心 | 站点 CSV/GeoJSON + 米制 DEM/河网/流向/汇流 → CSV + GPKG + meta + 起伏度/水系多波段 GeoTIFF |

09 的边界必须说清楚：输出的是**地形几何量**，不是"靠山好/明堂差"的判断；地平线角是 16 方向径向近似，不是完整视域分析；`stream_dist_m` 在 `--water-radius` 内没找到河网时是右删失值，必须同时看 `stream_dist_censored`。DEM 采样按像元中心双线性插值（不是像元左上角），避免半像元偏移。脚本内置无需任何栅格的合成自检：

```bash
.venv-dem/bin/python scripts/09_site_terrain_metrics.py --self-test
```

实测 12/12 通过：像元中心采样回代误差 <1e-6；平地前/后地平线 0°、可见比例 1.000；10° 均匀坡（面朝下坡）前/后扇区地平线均值 ∓8.544°（扇区含 22.5° 侧向射线，故小于 10°）、可见比例 1.000；山顶锥（径向坡度 20%）地平线 −11.310°、可见比例 1.000。

04 的坡向曾有一个会静默污染结果的 bug（2026-11-04 修复）：旧版计算坡度时用 `np.hypot(dzdx, dzdy, out=dzdx)` 覆盖了 x 梯度，随后坡向 `arctan2(dzdy, -dzdx)` 实际吃进的是坡度，导致 `aspect_metric.tif` 几乎恒为西向。现改为先算坡向、再算坡度。已有米制 DEM 时不需要重新投影，直接重建坡度/坡向：

```bash
.venv-dem/bin/python scripts/04_reproject_to_metric.py --terrain-only
```

实测耗时约 26 秒；仓库内 `slope_metric.tif` / `aspect_metric.tif` 已用修复后版本重建，8 个 45° 方向桶分布均匀（各约 49.7–53.4 万像元，均值 180.5°）。若你此前用旧版生成过站点指标或派生统计，必须重跑 09。

全省大势默认口径 5 km² 支流 + 50 km² 主河（5 km² 仅作大势显示，统计口径用 50 km²）；2.25 km² 仅分窗细沟参考。跨省/沿海壅水最小的是"未裁切 + keep-sea"链：`02b_merge_unclipped.py` → `04 --unclipped --metric-only --keep-sea` → `03 B downsample --unclipped --keep-sea`（实测最大填高从 +2,451 m 降到 +374 m）。完整顺序、跨 UTM 分带、掩膜策略、内存三模式、pysheds 内部 bug 修法、省界封死与海墙壅水效应，见《DEM水文预处理-水体掩膜与假洼地处理.md》v3.2。

10 依赖 QGIS 自带 Python（系统 Python 没有 `qgis` 模块）：

```bash
QT_QPA_PLATFORM=offscreen \
/Applications/QGIS-final-4_2_3.app/Contents/MacOS/python \
  scripts/10_build_qgis_project.py
```

已在 QGIS 4.2.3 实测：13 个图层全部可加载（6 个基础地形/水文 + 3 个全区 90 m 分析 + 3 个博白/玉林窗口 30 m 分析 + 站点），工程 CRS 为 EPSG:32649，相对路径为 `../data/...`；默认视图只开高程、山体阴影、河网和站点，坡度/坡向/汇流累积与六个分析栅格默认关闭，避免分析层一开就盖住底图。

### 6.6 fengshui_terrain.py：客观地形/水系指标引擎（2026-11-04）

这一层的指标口径参考 `limi124/shanshui-mingtang-fengshui-gis` 的后端统计定义；代码是独立实现，没有复制其评分、mock 回退或硬编码结论。输出全部是几何量，没有任何吉/凶结论。

**指标口径**

| 指标 | 定义 | 注意 |
|---|---|---|
| 高程统计 | 分析窗内有效像元 mean/max/min/std | `--window` 是**半径**；方形窗按奇数边长取 |
| relief | max − min | 与 limi124 后端定义一致；窗越大值越大，必须连同尺度看 |
| terrain_roughness | std / mean | 无量纲；平均高程接近 0 时不稳定，本项目陆地窗口不受影响 |
| terrain_position | mean_slope < 10° → 缓坡台地，否则 坡地区域 | 描述性标签，不含判断 |
| 坡度 | `atan(hypot(gx, gy))` | 中心差分，与 04 修复后口径一致 |
| 坡向 | `atan2(-gx, gy)`，0=北顺时针，平地 NaN | 指下坡方向，不是坡面朝上方向 |
| 优势坡向 | 8 个 45° 桶 + 圆周向量平均 | 同时给 `aspect_mean_deg` 与 `aspect_concentration`（R∈[0,1]）。**R < 0.25 视为无优势方向**：`dominant_aspect="无"`、`aspect_mean_deg` 为空、`aspect_has_dominant=false`，不输出方位角。R=0.1 是噪音，不是弱参考 |
| 多尺度起伏度 | 站点：`--relief-windows`；栅格：`--windows` | **参数是半径**：`relief_1000m` 是 ±1000 m（2001 m 方形窗），不是 1000 m 直径；默认 150/500/1000 |
| 水系距离 | scipy EDT（按米制采样）到最近河网像元 | 搜索半径外记 `water_censored=1`，距离截为半径上限，**不能当真实距离**。汇总只算有命中样本的均值/中位数，并单独报删失率 |
| 水系方位 | 指向最近河网像元的方位角，0=北顺时针 | 最近点是欧氏最近，不是水口/来水方向；站点正好落在河网像元上时方位为空 |
| D8 来水/去水 | 沿 flow_dir 反推上游主支、顺推下游 | `capped=True` 时**不输出方位/方向**；只有未触达上限且路径有效才算 `converged`；汇总均值只统计 converged 样本。注意 `converged` 只表示“没撞追踪上限”，不保证到达流域出口；平地短路径可能终止在局部洼地或省界 |

**CLI**

```bash
# 合成自检（19 项，不读任何栅格）
.venv-dem/bin/python scripts/fengshui_terrain.py self-test

# 站点表（示例为 GEDTM30 裸地；换 Copernicus 只改 --dem 与输出名）
.venv-dem/bin/python scripts/fengshui_terrain.py site \
  --dem data/gedtm30/gedtm30_32649.tif \
  --sites data/fengshui/sites_template.csv \
  --streams data/hydro_window/streams_5km2.tif \
  --flow-dir data/hydro_window/flow_dir.tif \
  --flow-accum data/hydro_window/flow_accumulation.tif \
  --window 500 --water-radius 5000 --channel-distance 20000 \
  --relief-windows 150,1000 \
  --out data/fengshui/fengshui_site_metrics_gedtm30.csv \
  --gpkg data/fengshui/fengshui_site_metrics_gedtm30.gpkg \
  --meta data/fengshui/fengshui_site_metrics_gedtm30.meta.json

# 全区 90 m 栅格（Copernicus 降采样；水系用 50 km² 主河，按陆地掩膜）
.venv-dem/bin/python scripts/fengshui_terrain.py raster \
  --dem data/hydro_downsample/dem_90m.tif \
  --windows 150,500,1000 \
  --relief-out data/fengshui/guangxi_relief_multiscale_90m.tif \
  --streams data/hydro_downsample/streams_50km2.tif \
  --water-out data/fengshui/guangxi_water_distance_bearing_90m.tif \
  --water-radius 5000 --mask data/hydro_downsample/dem_90m.tif

# 博白/玉林窗口 30 m 栅格（GEDTM30 裸地；水系用 5 km² 河网）
.venv-dem/bin/python scripts/fengshui_terrain.py raster \
  --dem data/gedtm30/gedtm30_32649.tif \
  --windows 150,500,1000 \
  --relief-out data/fengshui/gedtm30_relief_multiscale.tif \
  --streams data/hydro_window/streams_5km2.tif \
  --water-out data/fengshui/gedtm30_water_distance_bearing.tif \
  --water-radius 5000 --mask data/gedtm30/gedtm30_32649.tif
```

**实测（博白 3 个示例点，2026-11-04）**

| 点 | DEM | 均高 m | relief m | 均坡 ° | 优势坡向 (R) | 最近水系 | 来水 | 去水 |
|---|---|---|---|---|---|---|---|---|
| demo-bobai-1 | Copernicus | 72.16 | 31.84 | 4.9 | 无 (0.057) | 1847.6 m SE | 未收敛 | 未收敛 |
| demo-bobai-1 | GEDTM30 | 71.23 | 28.65 | 4.1 | 无 (0.065) | 1847.6 m SE | 未收敛 | 未收敛 |
| demo-bobai-2 | Copernicus | 119.74 | 78.01 | 13.6 | 无 (0.157) | 2571.3 m S | E | W |
| demo-bobai-2 | GEDTM30 | 116.54 | 74.60 | 12.07 | 无 (0.162) | 2571.3 m S | E | W |
| demo-bobai-3 | Copernicus | 70.50 | 56.10 | 7.95 | 无 (0.123) | 1358.3 m NE | 未收敛 | W |
| demo-bobai-3 | GEDTM30 | 66.63 | 51.43 | 6.34 | 无 (0.142) | 1358.3 m NE | 未收敛 | W |

两套 DEM 的高程差 0.9–3.9 m、坡度与坡向一致；水系指标完全相同，因为两次用的是同一份 30 m 河网，三个点都在 5 km 内命中，没有删失。三个点的 R 只有 0.057–0.162，全部低于 0.25，因此**不输出方位角**，表里写“无”；这不是“弱参考”，是“没有优势方向”。

来水只收敛 1/3、去水收敛 2/3（20 km 追踪上限）；表里的 E/W 只属于收敛样本，不能外推到“未收敛”点，也不能当成“平均来水方位”。`capped` 的样本在 CSV 里保留路径长度，但方位为空。

**栅格产品（离线预计算，DEM/河网更新后必须重跑）**

*全区 90 m（Copernicus 降采样，矩形网格）*

- `guangxi_relief_multiscale_90m.tif`：3 波段 `relief_150m/500m/1000m`，8808×6935，float32，nodata −9999；按 DEM 有效区统计约 2928 万像元，均值 105.4 / 208.1 / 284.7 m，p95 230.8 / 441.6 / 606.4 m，最大 702.3 / 1146.6 / 1330.3 m；文件约 166 MB；分块 1024 实测 14.5 s。
- `guangxi_water_distance_bearing_90m.tif`：3 波段 `water_dist_m/water_bearing_deg/water_censored`，同一网格，河网为 `streams_50km2.tif`，搜索半径 5 km；用 `dem_90m.tif` 做陆地掩膜后有效像元约 2928 万，命中 2319 万，删失 20.8%，**有命中样本**均值 2199.6 m、中位 2072.0 m；文件约 73 MB；实测 8.9 s。
- 掩膜前整幅矩形（含海面/邻省）的删失率是 61.35%，不能用它代表广西陆地；报告一律引用掩膜后的 20.8%。
- 90 m 产品用于全区大势和 QGIS 背景，不替代 30 m 局部地形分析。

*博白/玉林窗口 30 m（GEDTM30 裸地，不是全区）*

- 窗口范围约 104×183 km（左 349726.56、下 2371991.28、右 453946.56、上 2555351.28，EPSG:32649），只覆盖博白/玉林，**不能写成“全省栅格”**。
- `gedtm30_relief_multiscale.tif`：3 波段，3474×6112，有效像元约 2112 万，均值 50.5 / 103.5 / 148.2 m，p95 138.8 / 293.9 / 410.4 m，最大 352.6 / 607.9 / 818.2 m；文件约 69 MB。
- `gedtm30_water_distance_bearing.tif`：3 波段，同一网格，河网为窗口 5 km² 河网，搜索半径 5 km；有效像元约 2112 万，命中 1718 万，删失 18.6%，有命中样本均值 1074.5 m、中位 902.5 m；文件约 51 MB。
- 同一次 `raster` 命令（起伏度+水系）实测 12.4 s；水系单独 5.3 s。
- 运行环境：Apple arm64、16 GB RAM、分块 1024、DEFLATE + predictor 3。输出是数百 MB 的离线产品；换机器或更新 DEM 后重跑时间会变，不能把本机秒数当保证。

**25 点验证（山地/喀斯特/平原，2026-11-04）**

验证点文件为 `data/fengshui/validation_points.csv`，共 25 点：山地 8、喀斯特 9、平原 8；其中 4 个人工核对点（猫儿山、大石围、桂平、梧州）。DEM 用 Copernicus 30 m，河网用 90 m `streams_50km2.tif`，水系半径 20 km，河道追踪上限 50 km，起伏度窗 1000/3000 m。结果在 `validation_metrics.csv/.gpkg/.meta.json`。

| 组 | 点数 | 有优势坡向 | R 中位 | 20 km 水系删失 | 来水收敛 | 去水收敛 |
|---|---|---|---|---|---|---|
| 山地 | 8 | 3 | 0.200 | 0/8 | 5/8 | 3/8 |
| 喀斯特 | 9 | 1 | 0.088 | 0/9 | 5/9 | 1/9 |
| 平原 | 8 | 2 | 0.069 | 0/8 | 4/8 | 3/8 |

25 点中只有 6 点 R≥0.25；喀斯特组 9 点里只有 1 点（东兰，NW，R=0.412）有优势坡向。这是预期结果：复杂地形里 500 m 窗口的坡向本来就分散，门槛的作用是阻止把噪音写成方位。水系在 20 km 内全部命中；来水收敛 14/25、去水收敛 7/25，其余按 `capped` 排除，不进入任何均值。

| 人工检查点 | 预期 | 实测 | 结论 |
|---|---|---|---|
| 猫儿山 `mt-maoershan` | 公开高程约 2141.5 m（±50 m） | 500 m 窗最大 2117.98 m（−23.5 m，−1.1%）；`relief_1000m` 745.1 m | 通过 |
| 大石围 `ks-dashiwei` | `relief_1000m` > 300 m；公开洞深 613 m | `relief_1000m` 436.17 m；500 m 窗 relief 211.82 m；3000 m 窗 461.74 m | 通过；窗口起伏不等于洞深 |
| 桂平 `pl-guiping` | 水系 < 5 km；下游应向东 | 最近水系 270 m E；局部 D8 首 5 km 方位 NE（西江弯道）；50 km 与 150 km 长追踪都 capped | 水系距离通过；下游方位不可用，不能写成 E/SE |
| 梧州 `pl-wuzhou` | 水系 < 5 km；下游 E | 最近水系 360 m S；下游 E，9.1 km 收敛；上游 capped | 通过（9.1 km 可能到省界，不是河口） |

桂平这一条正好暴露“最近河网 + 长追踪”的边界：最近 50 km² 河元在城东弯道，局部流向 NE 与河道弯道一致，但西江继续向东，50 km 和 150 km 都没走完，所以工具按口径输出“未收敛”，而不是硬给一个 E。梧州的 E 也只表示 9.1 km 内路径终止，可能撞到省界；方向上与已知东流一致，但不能说“到达河口”。

**QGIS Processing 用法**

`qgis/processing/fengshui_terrain_analysis.py` 只是本机壳，核心调 `scripts/fengshui_terrain.py`，没有第二套算法。**它不是可分发包**：依赖本机安装的 QGIS 4.2.3（`/Applications/QGIS-final-4_2_3.app`），换机器要改路径并重新添加脚本。安装：QGIS → 处理工具箱 → 脚本 → 从文件添加脚本，选该文件。参数为 DEM、站点、河网、流向、汇流、统计窗、水系半径、河道追踪上限、起伏度尺度、块大小，以及三个输出（起伏度栅格、水系栅格、站点 CSV）。模块定位顺序：`FENGSHUI_TERRAIN_MODULE` 环境变量 → 从 DEM 路径逐级向上找 `scripts/fengshui_terrain.py` → 脚本自身目录。

已在 QGIS 4.2.3 headless 实测：输出 2 波段起伏度 GeoTIFF、3 波段水系 GeoTIFF、站点 CSV，栅格 EPSG:32649、6112×3474，`isValid=True`，站点记录与 CLI 结果一致。壳没有暴露 `--mask`，水系输出边界以河网栅格为准；需要按陆地掩膜时用 CLI。默认追踪长度是 5 km，做全区/平原分析时在参数里改成 20 km 以上，否则大多数路径会 `capped`。

**输入边界（必须说清）**

本项目从来没有下载过 FABDEM；`find … -iname '*fabdem*'` 为空。当前实测输入是 Copernicus GLO-30 DSM（全区 30 m）与 GEDTM30 30 m 裸地 DTM（**仅博白/玉林 104×183 km 窗口，不是全区**）。若之后拿到 FABDEM，只需把 `--dem` 指向其米制重采样结果（保持与河网同网格或至少同 CRS/分辨率），不需要改代码。DSM 含植被/建筑冠层，做地形与水系时应优先用裸地 DTM；两套结果的差异要按第 1.3 节的口径解释，不能当成同一产品。

**引用声明**：指标口径参考自 `limi124/shanshui-mingtang-fengshui-gis` 项目；本仓库代码为独立实现，未复制上游源码或评分逻辑。再分发前请自行核对该上游仓库的许可证状态。

## 精度局限与峦头使用注意

30m DEM 会平滑小地形：博白、玉林喀斯特峰林的小明堂、小窝穴、陡崖、人工开挖坟地，在 30m 栅格上会被抹平，不能替代现场踏勘。

密林误差：植被冠层会抬高 DEM 读数；若拿到的是 DSM 必须先区分，不能当地面高程。

DEM 用于理气辅助，不替代罗盘实测：坐山朝向、分金仍以现场罗盘/实测角度为准；DEM 只用于宏观山脊、水口、来龙走势判断。

跨数据源比对：重点地块建议同时打开 Copernicus、GEDTM30、AW3D30 三套结果对照，山脊线一致的结论才可靠。GEDTM30 与 GLO-30 在博白/玉林窗口的实测显示：连续山脊线和主入海口水口在 1 像元内一致，但博白平坦盆地的内部 D8 流域（IoU 0.57–0.75）和逐像元坡度等级（13.3% 变类）不一致；详见 `docs/GEDTM30对比-博白玉林窗口实测-2026-11-03.md`。不要把 GEDTM30 当成 GLO-30 的无条件替换。

## 附：主要参考来源

ASF Vertex / NASA Earthdata《ALOS-PALSAR RTC User Guide》（DEM 源为 SRTM/NED 说明）

USGS EarthExplorer（SRTM GL1、NASADEM）

Copernicus DEM GLO-30 产品说明（EGM2008 正高基准）

武汉大学学报信息科学版：中国 1985 高程基准系统差（广西偏差统计）

自然资源部《高程基准与深度基准转换技术规范》

广西自然资源厅：第二代广西似大地水准面精化模型公开说明

rasterio 官方文档（mask / merge / reproject）

影像与在线底图（2026-11-03 核验）：

Copernicus Data Space Ecosystem：Terms and Conditions（Sentinel 数据引用 Legal Notice）——https://dataspace.copernicus.eu/terms-and-conditions

Copernicus Data Space Ecosystem：OData API / Token API——https://documentation.dataspace.copernicus.eu/APIs/OData.html 、https://documentation.dataspace.copernicus.eu/APIs/Token.html

ESA SentiWiki：Sentinel-2 Products（290km 幅宽、约 110km MGRS 图幅）——https://sentiwiki.copernicus.eu/web/s2-products

USGS：Landsat 9 任务与数据说明——https://www.usgs.gov/landsat-missions/landsat-9

NASA LP DAAC：HLS 产品（HLSS30/HLSL30，30m，2–3 天）——https://lpdaac.usgs.gov/products/hlss30v002/

NASA MODIS：Surface Reflectance（MOD09Q1 250m / MOD09A1 500m，8 天）——https://modis.gsfc.nasa.gov/data/dataprod/mod09.php

国家对地观测科学数据中心：2021 年中国 2m/16m 一张图系列数据集（系列 20.77TB / 8,115 景；2m 子集 19.67TB / 8,037 景；科研免费、在线申请）——https://noda.ac.cn/datasharing/theme/viewThemeById?id=6690d6b3494be1036384ea58

中国科学院空天信息创新研究院：2021 年一张图发布说明——http://www.aircas.ac.cn/dtxw/kydt/202407/t20240717_7221900.html

中国资源卫星应用中心：陆地观测卫星数据服务平台——https://data.cresda.cn/

天地图：地图服务列表（img/cia WMTS）——http://lbs.tianditu.gov.cn/server/MapService.html

天地图：应用开发许可申请说明——http://lbs.tianditu.gov.cn/authorization/authorization.html

Esri：ArcGIS Online 离线使用条款（禁止通过其他应用/服务系统性请求离线瓦片）——https://doc.arcgis.com/en/arcgis-online/manage-data/take-maps-offline.htm

Google Maps Platform：Terms of Service（No Scraping / 禁止 bulk download）——https://cloud.google.com/maps-platform/terms

吉林一号网·遥感商城（行政区/KML/KMZ/SHP+PRJ 检索；5km 最小宽度、不足 25km² 按 25km² 计价；整景云量）——https://www.jl1mall.com/store/

Airbus Pléiades Neo（30cm 原生）——https://space-solutions.airbus.com/imagery/our-optical-and-radar-satellite-imagery/pleiades-neo/

Airbus Pléiades Neo HD15（由 30cm 经 AI/ML 增强，非原生 15cm）——https://space-solutions.airbus.com/imagery/our-optical-and-radar-satellite-imagery/pleiades-neo/pleiades-neo-hd15/

QGIS 插件库：Sentinel 2 Image Downloader（CDSE）——https://plugins.qgis.org/plugins/sentinel_downloader/

QGIS 插件库：Optical Downloader（Planetary Computer）——https://plugins.qgis.org/plugins/optical_downloader/

QGIS 插件库：SCP——https://plugins.qgis.org/plugins/SemiAutomaticClassificationPlugin/

CDSETool——https://github.com/CDSETool/CDSETool

EODAG——https://github.com/CS-SI/eodag

phidown——https://github.com/ESA-PhiLab/phidown

cdsodatacli——https://github.com/umr-lops/cdsodatacli

geedim——https://github.com/leftfield-geospatial/geedim

sentinelsat（已归档，仅历史参考）——https://github.com/sentinelsat/sentinelsat

sentinelloader（SciHub 时代，已过时）——https://github.com/flaviostutz/sentinelloader

DEM 许可与免账号取数（2026-11-04 核验）：

FABDEM 数据集主页（V1-2，含下载与许可说明）——https://data.bris.ac.uk/data/dataset/s5hqmjcdj8yo2ibzi9b4ew3sn

FABDEM 许可说明（CC BY-NC-SA 4.0，非商业；商业使用联系 Fathom）——https://gee-community-catalog.org/projects/fabdem/ ；许可证全文——https://creativecommons.org/licenses/by-nc-sa/4.0/

GEDTM30 论文（30m 全球 DTM，数据融合方法）——https://pmc.ncbi.nlm.nih.gov/articles/PMC12296579/

GEDTM30 代码/说明（OpenLandMap）——https://github.com/openlandmap/GEDTM30

Global DEM Portal QGIS 插件（v1.4.1，MIT，免账号/API key）——https://plugins.qgis.org/plugins/global_dem_portal/ ；源码与 README——https://github.com/globaldemportal/globaldemportal-qgis

OpenTopography DEM Downloader（插件库编号 2593，需免费 API key）——https://plugins.qgis.org/plugins/2593/ ；API key 说明——https://opentopography.org/developers

Copernicus DEM AWS 公开桶（GLO-30 COG，支持 Range）——https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/

Copernicus GLO-30 瓦片示例（2026-11-04 实测 206，单瓦片 48,851,794 字节）——https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/Copernicus_DSM_COG_10_N23_00_E109_00_DEM/Copernicus_DSM_COG_10_N23_00_E109_00_DEM.tif

GDAL `/vsicurl/` 虚拟文件系统说明——https://gdal.org/user/virtual_file_systems.html#vsicurl-http-https-ftp-files-random-access
