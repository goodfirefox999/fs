# -*- coding: utf-8 -*-
"""
QGIS Processing 脚本：风水地形指标（起伏度 / 水系距离与方向）
=============================================================================
这是 scripts/fengshui_terrain.py 的 QGIS 壳，核心算法不分叉：
  - 多尺度起伏度栅格（max-min）
  - 水系距离、最近水系方位、右删失标记
  - 站点表：高程统计、坡度、坡向、圆统计优势坡向、起伏度、
    最近水系距离/方位、D8 来水/去水方向

用法：
  1. QGIS → 处理工具箱 → 脚本 → 从文件添加脚本，选择本文件。
  2. 选择本地 DEM（米制 CRS）、可选站点/河网/流向/汇流栅格。
  3. 输出栅格会在 QGIS 中自动加载。

模块定位：
  优先使用环境变量 FENGSHUI_TERRAIN_MODULE；
  否则从 DEM 路径逐级向上找 scripts/fengshui_terrain.py。
"""

import importlib.util
import os
import sys
from pathlib import Path

from qgis.core import (
    QgsProcessing,
    QgsProcessingAlgorithm,
    QgsProcessingException,
    QgsProcessingParameterFeatureSource,
    QgsProcessingParameterFileDestination,
    QgsProcessingParameterNumber,
    QgsProcessingParameterRasterDestination,
    QgsProcessingParameterRasterLayer,
    QgsProcessingParameterString,
)


def _load_core(dem_path: str):
    env = os.environ.get("FENGSHUI_TERRAIN_MODULE")
    candidates = []
    if env:
        candidates.append(Path(env))
    dem = Path(dem_path).resolve()
    here = Path(__file__).resolve()
    for base in [dem, *dem.parents, here, *here.parents]:
        candidates.append(base / "scripts" / "fengshui_terrain.py")
        candidates.append(base / "fengshui_terrain.py")
    seen = set()
    for candidate in candidates:
        key = str(candidate)
        if key in seen:
            continue
        seen.add(key)
        if candidate.is_file():
            spec = importlib.util.spec_from_file_location(
                "fengshui_terrain_core", str(candidate))
            if spec is None or spec.loader is None:
                continue
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module
    try:
        import fengshui_terrain as module  # type: ignore
        return module
    except Exception as exc:
        raise QgsProcessingException(
            "找不到 scripts/fengshui_terrain.py。请设置环境变量 "
            "FENGSHUI_TERRAIN_MODULE 指向该文件。原始错误：%s" % exc)


def _parse_windows(text: str) -> list:
    parts = [p.strip() for p in text.replace(";", ",").split(",") if p.strip()]
    values = [float(p) for p in parts]
    if not values:
        raise QgsProcessingException("起伏度窗口不能为空，例如 150,500,1000")
    if any(v <= 0 for v in values):
        raise QgsProcessingException("起伏度窗口必须大于 0")
    return values


class FengshuiTerrainAnalysis(QgsProcessingAlgorithm):
    DEM = "DEM"
    SITES = "SITES"
    STREAMS = "STREAMS"
    FLOW_DIR = "FLOW_DIR"
    FLOW_ACC = "FLOW_ACC"
    WINDOW = "WINDOW"
    WATER_RADIUS = "WATER_RADIUS"
    CHANNEL_DISTANCE = "CHANNEL_DISTANCE"
    RELIEF_WINDOWS = "RELIEF_WINDOWS"
    BLOCK_SIZE = "BLOCK_SIZE"
    RELIEF_OUT = "RELIEF_OUT"
    WATER_OUT = "WATER_OUT"
    SITES_OUT = "SITES_OUT"

    def name(self):
        return "fengshui_terrain_analysis"

    def displayName(self):
        return "风水地形指标（起伏度/水系距离方向）"

    def group(self):
        return "风水地形"

    def groupId(self):
        return "fengshuit"

    def shortHelpString(self):
        return (
            "确定性地形指标，不输出吉凶评分。\n"
            "起伏度 = 方形窗 max-min；水系距离为河网栅格上的欧氏距离，"
            "超过搜索半径记为右删失；来水/去水方向沿 D8 flow_dir 上溯/下溯主支。\n"
            "DEM 与河网必须是米制投影 CRS。"
        )

    def createInstance(self):
        return FengshuiTerrainAnalysis()

    def initAlgorithm(self, config=None):
        self.addParameter(QgsProcessingParameterRasterLayer(
            self.DEM, "DEM（米制投影，GeoTIFF）"))
        self.addParameter(QgsProcessingParameterFeatureSource(
            self.SITES, "站点（点图层，可选）",
            types=[QgsProcessing.TypeVectorPoint], optional=True))
        self.addParameter(QgsProcessingParameterRasterLayer(
            self.STREAMS, "河网栅格（1=河道，可选）", optional=True))
        self.addParameter(QgsProcessingParameterRasterLayer(
            self.FLOW_DIR, "D8 流向栅格（可选）", optional=True))
        self.addParameter(QgsProcessingParameterRasterLayer(
            self.FLOW_ACC, "汇流累积栅格（可选）", optional=True))
        self.addParameter(QgsProcessingParameterNumber(
            self.WINDOW, "站点统计窗半径（米）",
            QgsProcessingParameterNumber.Double, 500.0, minValue=10.0))
        self.addParameter(QgsProcessingParameterNumber(
            self.WATER_RADIUS, "水系搜索半径（米）",
            QgsProcessingParameterNumber.Double, 5000.0, minValue=10.0))
        self.addParameter(QgsProcessingParameterNumber(
            self.CHANNEL_DISTANCE, "来水/去水追踪长度（米）",
            QgsProcessingParameterNumber.Double, 5000.0, minValue=10.0))
        self.addParameter(QgsProcessingParameterString(
            self.RELIEF_WINDOWS, "站点附加起伏度窗口（米，逗号分隔）",
            defaultValue="150,1000"))
        self.addParameter(QgsProcessingParameterNumber(
            self.BLOCK_SIZE, "栅格分块大小（像元，通用 1024）",
            QgsProcessingParameterNumber.Integer, 1024, minValue=128, maxValue=8192))
        self.addParameter(QgsProcessingParameterRasterDestination(
            self.RELIEF_OUT, "输出：多尺度起伏度栅格（可选）", optional=True))
        self.addParameter(QgsProcessingParameterRasterDestination(
            self.WATER_OUT, "输出：水系距离/方位栅格（可选）", optional=True))
        self.addParameter(QgsProcessingParameterFileDestination(
            self.SITES_OUT, "输出：站点指标 CSV（可选）",
            fileFilter="CSV 文件 (*.csv)", optional=True))

    def _raster_path(self, parameters, name, context):
        layer = self.parameterAsRasterLayer(parameters, name, context)
        return layer.source() if layer is not None else None

    def processAlgorithm(self, parameters, context, feedback):
        dem_path = self._raster_path(parameters, self.DEM, context)
        if not dem_path:
            raise QgsProcessingException("必须选择 DEM")
        if not Path(dem_path).is_file():
            raise QgsProcessingException(
                "DEM 必须是本地文件（当前为 %s）。/vsicurl/ 或数据库栅格请先落地。"
                % dem_path)

        core = _load_core(dem_path)
        windows = _parse_windows(self.parameterAsString(
            parameters, self.RELIEF_WINDOWS, context))
        block_size = self.parameterAsInt(parameters, self.BLOCK_SIZE, context)
        relief_out = self.parameterAsOutputLayer(parameters, self.RELIEF_OUT, context)
        water_out = self.parameterAsOutputLayer(parameters, self.WATER_OUT, context)
        sites_out = self.parameterAsFileOutput(parameters, self.SITES_OUT, context)
        streams_path = self._raster_path(parameters, self.STREAMS, context)
        flow_dir_path = self._raster_path(parameters, self.FLOW_DIR, context)
        flow_acc_path = self._raster_path(parameters, self.FLOW_ACC, context)
        results = {}

        feedback.setProgress(5)
        if relief_out:
            feedback.pushInfo("计算多尺度起伏度：%s" % relief_out)
            bands = core.relief_raster(
                Path(dem_path), windows, Path(relief_out),
                block_size=block_size)
            feedback.pushInfo("起伏度波段：%s" % ", ".join(bands))
            results[self.RELIEF_OUT] = relief_out
        feedback.setProgress(45)

        if water_out:
            if not streams_path:
                feedback.reportError("未选择河网栅格，跳过水系距离/方位输出。")
            else:
                feedback.pushInfo("计算水系距离/方位：%s" % water_out)
                bands = core.water_distance_bearing_raster(
                    Path(streams_path), Path(water_out),
                    self.parameterAsDouble(parameters, self.WATER_RADIUS, context),
                    block_size=block_size)
                feedback.pushInfo("水系波段：%s" % ", ".join(bands))
                results[self.WATER_OUT] = water_out
        feedback.setProgress(75)

        if sites_out:
            source = self.parameterAsSource(parameters, self.SITES, context)
            if source is None:
                feedback.reportError("未选择站点图层，跳过站点 CSV。")
            else:
                crs = source.sourceCrs()
                sites = []
                feats = source.getFeatures()
                for feat in feats:
                    geom = feat.geometry()
                    if geom is None or geom.isEmpty():
                        continue
                    if geom.isMultipart():
                        pts = geom.asMultiPoint()
                        if not pts:
                            continue
                        pt = pts[0]
                    else:
                        pt = geom.asPoint()
                    sites.append({"id": str(feat.id()), "lon": pt.x(), "lat": pt.y()})
                    if feedback.isCanceled():
                        break
                if not sites:
                    feedback.reportError("站点图层没有有效点。")
                else:
                    records = core.analyze_points(
                        sites, Path(dem_path),
                        streams_path=Path(streams_path) if streams_path else None,
                        flow_dir_path=Path(flow_dir_path) if flow_dir_path else None,
                        flow_acc_path=Path(flow_acc_path) if flow_acc_path else None,
                        sites_crs=crs.authid() or crs.toWkt(),
                        window_m=self.parameterAsDouble(parameters, self.WINDOW, context),
                        water_radius_m=self.parameterAsDouble(
                            parameters, self.WATER_RADIUS, context),
                        channel_distance_m=self.parameterAsDouble(
                            parameters, self.CHANNEL_DISTANCE, context),
                        relief_windows=windows,
                    )
                    core.write_csv(Path(sites_out), records)
                    feedback.pushInfo("站点 CSV：%s（%d 个点）" % (sites_out, len(records)))
                    results[self.SITES_OUT] = sites_out
        feedback.setProgress(100)
        return results
