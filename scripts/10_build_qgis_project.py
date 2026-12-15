# -*- coding: utf-8 -*-
"""
生成可直接打开的 QGIS 工程（.qgs）
=============================================================================
把已生成的广西米制地形/水文栅格、站点 GPKG 和 qgis/styles 下的 QML
样式组装成一个带图层分组的 QGIS 工程。工程只做可视化与量测，不包含
任何吉凶评分或自动判读。

必须用 QGIS 自带 Python 运行（系统 Python 没有 qgis 模块）：

  QT_QPA_PLATFORM=offscreen \
  /Applications/QGIS-final-4_2_3.app/Contents/MacOS/python \
    scripts/10_build_qgis_project.py

写完后脚本会用新的 QgsProject 重新读取工程，逐层检查 isValid 与渲染器
类型，避免生成“能写出但打不开”的工程。

默认视图只打开高程、山体阴影、河网和站点；坡度、坡向、汇流累积以及
起伏度/水系距离/水系方位保留为关闭状态，便于按需叠加。山体阴影使用
multiply 混合，不遮住高程配色。
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

from qgis.core import (
    Qgis,
    QgsApplication,
    QgsCoordinateReferenceSystem,
    QgsProject,
    QgsRasterLayer,
    QgsVectorLayer,
)
from qgis.PyQt.QtGui import QPainter

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PROJECT = ROOT / "qgis" / "guangxi_terrain.qgs"
STYLES = ROOT / "qgis" / "styles"

# (分组名, [(图层名, 数据, 样式, 默认可见, 混合模式, 不透明度)])
RASTER_GROUPS = [
    ("水文 · 90 m 降采样", [
        ("河网 · 5 km²", ROOT / "data" / "hydro_downsample" / "streams_5km2.tif",
         STYLES / "streams.qml", True, None, 1.0),
        ("汇流累积", ROOT / "data" / "hydro_downsample" / "flow_accumulation.tif",
         STYLES / "flow_accumulation.qml", False, None, 1.0),
    ]),
    ("地形", [
        ("坡向（0=北，顺时针）", ROOT / "data" / "aspect_metric.tif",
         STYLES / "aspect_8.qml", False, None, 1.0),
        ("坡度（度）", ROOT / "data" / "slope_metric.tif",
         STYLES / "slope_classes.qml", False, None, 1.0),
        ("山体阴影", ROOT / "data" / "guangxi_land_metric.tif",
         STYLES / "dem_hillshade.qml", True, "multiply", 0.55),
        ("高程 · GLO-30 DSM", ROOT / "data" / "guangxi_land_metric.tif",
         STYLES / "dem_hypsometric.qml", True, None, 1.0),
    ]),
    ("分析栅格 · 全省 90 m（Copernicus 降采样）", [
        ("起伏度 · 500 m（全省 90 m）",
         ROOT / "data" / "fengshui" / "guangxi_relief_multiscale_90m.tif",
         STYLES / "relief_500m.qml", False, None, 1.0),
        ("水系距离 · 50 km² 主河（全省 90 m）",
         ROOT / "data" / "fengshui" / "guangxi_water_distance_bearing_90m.tif",
         STYLES / "water_distance.qml", False, None, 1.0),
        ("水系方位 · 50 km² 主河（全省 90 m）",
         ROOT / "data" / "fengshui" / "guangxi_water_distance_bearing_90m.tif",
         STYLES / "water_bearing.qml", False, None, 1.0),
    ]),
    ("分析栅格 · 博白/玉林窗口 30 m（GEDTM30）", [
        ("起伏度 · 500 m（窗口 30 m）",
         ROOT / "data" / "fengshui" / "gedtm30_relief_multiscale.tif",
         STYLES / "relief_500m.qml", False, None, 1.0),
        ("水系距离 · 5 km² 河网（窗口 30 m）",
         ROOT / "data" / "fengshui" / "gedtm30_water_distance_bearing.tif",
         STYLES / "water_distance.qml", False, None, 1.0),
        ("水系方位 · 5 km² 河网（窗口 30 m）",
         ROOT / "data" / "fengshui" / "gedtm30_water_distance_bearing.tif",
         STYLES / "water_bearing.qml", False, None, 1.0),
    ]),
]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="生成 QGIS 工程")
    parser.add_argument("--project", type=Path, default=DEFAULT_PROJECT)
    parser.add_argument("--sites", type=Path,
                        default=ROOT / "data" / "fengshui" / "fengshui_site_metrics_gedtm30.gpkg")
    parser.add_argument("--crs", default="EPSG:32649")
    parser.add_argument("--absolute-paths", action="store_true",
                        help="保留绝对路径（默认改写为相对工程目录）")
    return parser.parse_args()


def set_visibility(project: QgsProject, layer, visible: bool) -> None:
    node = project.layerTreeRoot().findLayer(layer.id())
    if node is not None:
        node.setItemVisibilityChecked(visible)


def add_raster(project: QgsProject, group, name: str, path: Path,
               style: Path, visible: bool, blend: str | None,
               opacity: float) -> bool:
    if not path.exists():
        print(f"skip: {name} -> {path} 不存在")
        return False
    layer = QgsRasterLayer(str(path), name, "gdal")
    if not layer.isValid():
        print(f"error: {name} 无法加载 {path}")
        return False
    if style.exists():
        msg, ok = layer.loadNamedStyle(str(style))
        if not ok:
            print(f"warning: {name} 样式加载失败 {style}: {msg}")
    else:
        print(f"warning: 缺少样式 {style}")
    if blend == "multiply":
        layer.setBlendMode(QPainter.CompositionMode.CompositionMode_Multiply)
    if opacity != 1.0:
        layer.setOpacity(opacity)
    project.addMapLayer(layer, False)
    group.addLayer(layer)
    set_visibility(project, layer, visible)
    print(f"add: {name} [{layer.renderer().type()}] visible={visible}")
    return True


def add_sites(project: QgsProject, group, path: Path, name: str) -> bool:
    if not path.exists():
        print(f"skip: 站点 -> {path} 不存在（先跑 09 或 fengshui_terrain.py）")
        return False
    layer = QgsVectorLayer(str(path), name, "ogr")
    if not layer.isValid():
        print(f"error: 站点 GPKG 无法加载 {path}")
        return False
    style = STYLES / "sites.qml"
    if style.exists():
        msg, ok = layer.loadNamedStyle(str(style))
        if not ok:
            print(f"warning: 站点样式加载失败 {style}: {msg}")
    project.addMapLayer(layer, False)
    group.addLayer(layer)
    print(f"add: 站点 ({layer.featureCount()} 个) [{layer.renderer().type()}]")
    return True


def relativize_sources(project_path: Path) -> int:
    text = project_path.read_text(encoding="utf-8")

    def repl(match: re.Match[str]) -> str:
        value = match.group(1)
        if not os.path.isabs(value):
            return match.group(0)
        try:
            rel = os.path.relpath(value, project_path.parent)
        except ValueError:
            return match.group(0)
        if not rel.startswith(".."):
            rel = f"./{rel}"
        return f'source="{rel}"'

    new_text, count = re.subn(r'source="([^"]+)"', repl, text)
    if new_text != text:
        project_path.write_text(new_text, encoding="utf-8")
    return count


def verify(project_path: Path) -> bool:
    project = QgsProject()
    if not project.read(str(project_path)):
        print("verify failed: 工程无法读取")
        return False
    ok = True
    layers = list(project.mapLayers().values())
    for layer in layers:
        valid = layer.isValid()
        kind = "raster" if layer.type() == Qgis.LayerType.Raster else "vector"
        print(f"verify: {layer.name()} <{kind}> valid={valid} src={layer.source()}")
        ok = ok and valid
    print(f"verify: {len(layers)} layers, crs={project.crs().authid()}")
    project.clear()
    return ok


def main() -> int:
    args = parse_args()
    app = QgsApplication([], False)
    app.initQgis()

    args.project.parent.mkdir(parents=True, exist_ok=True)
    project = QgsProject()
    project.setFileName(str(args.project))
    project.setTitle("广西地形 · GLO-30 30 m（客观量，不含吉凶评分）")
    project.setCrs(QgsCoordinateReferenceSystem(args.crs))
    project.writeEntry("Paths", "Absolute", bool(args.absolute_paths))

    root = project.layerTreeRoot()
    site_group = root.addGroup("站点 · 地形 / 水系指标")
    add_sites(project, site_group, args.sites, "站点 · fengshui_terrain 指标")

    for group_name, layers in RASTER_GROUPS:
        group = root.addGroup(group_name)
        for name, path, style, visible, blend, opacity in layers:
            add_raster(project, group, name, path, style, visible, blend, opacity)

    if not project.write():
        print("error: 工程写入失败")
        return 1
    print(f"project: {args.project}")
    if not args.absolute_paths:
        count = relativize_sources(args.project)
        print(f"relative source paths: {count}")
    ok = verify(args.project)
    project.clear()

    # QGIS 4.2 headless 在 exitQgis/解释器析构阶段会段错误，输出完成后直接退出
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0 if ok else 1)


if __name__ == "__main__":
    sys.exit(main())
