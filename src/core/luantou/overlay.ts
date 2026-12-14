/**
 * 叠加显示用的几何：把标注层与判定结果换算成图上坐标。
 *
 * 桌面标注界面（交互）与报告导出（静态 SVG）都从这里取几何，
 * 两处不再各算一遍——否则迟早出现「界面里的九宫和报告里的九宫对不上」。
 */

import { PALACES } from '../constants/luoshu'
import { fromNorthFrame, polygonBounds } from './geometry'
import { buildGrid } from './grid'
import type { LuanTouResult } from './judge'
import { LINE_KIND_LABELS, POINT_KIND_LABELS, isExternalKind } from './model'
import type { ImagePoint, LuanTouLayer, LuanTouLineKind, LuanTouPointKind } from './types'
import type { PalaceId } from '../types'

export interface OverlayViewBox {
  x: number
  y: number
  width: number
  height: number
}

export interface OverlayCell {
  palace: PalaceId
  /** 宫名，如「坎宫 · 正北」 */
  label: string
  /** SVG polygon 的 points 属性 */
  points: string
  cx: number
  cy: number
}

export interface OverlayPoint {
  id: string
  kind: LuanTouPointKind
  label: string
  x: number
  y: number
  /** 朝向线终点；未标朝向为 null */
  facingX: number | null
  facingY: number | null
  palaceLabel: string
  judged: boolean
}

export interface OverlayLine {
  id: string
  kind: LuanTouLineKind
  label: string
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface OverlaySegment {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface LuanTouOverlay {
  viewBox: OverlayViewBox
  image: { href: string; x: number; y: number; width: number; height: number } | null
  cells: OverlayCell[]
  /** 缺角用的外接矩形（SVG polygon points） */
  boundingRect: string | null
  outline: { points: string; closed: boolean } | null
  lines: OverlayLine[]
  points: OverlayPoint[]
  origin: ImagePoint | null
  /** 图上坐向线 */
  axis: OverlaySegment | null
  northArrow: OverlaySegment | null
  scale: (OverlaySegment & { label: string }) | null
}

const FACING_LENGTH = 34

function pointsAttr(points: ImagePoint[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
}

export function buildOverlay(layer: LuanTouLayer, result: LuanTouResult): LuanTouOverlay {
  const image = layer.image
    ? { href: layer.image.dataUrl, x: 0, y: 0, width: layer.image.width, height: layer.image.height }
    : null

  const elements: ImagePoint[] = [
    ...layer.outline.points,
    ...layer.points.map((p) => ({ x: p.x, y: p.y })),
    ...layer.lines.flatMap((line) => [
      { x: line.ax, y: line.ay },
      { x: line.bx, y: line.by },
    ]),
  ]
  if (layer.calibration.origin) elements.push(layer.calibration.origin)
  const bounds = polygonBounds(elements)
  const viewBox: OverlayViewBox = image
    ? { x: 0, y: 0, width: image.width, height: image.height }
    : bounds
      ? {
          x: Math.min(bounds.minX, 0) - 120,
          y: Math.min(bounds.minY, 0) - 120,
          width: Math.max(bounds.maxX - bounds.minX, 240) + 240,
          height: Math.max(bounds.maxY - bounds.minY, 180) + 240,
        }
      : { x: 0, y: 0, width: 800, height: 600 }

  const frame = result.grid
  const cells: OverlayCell[] = frame
    ? buildGrid(frame).map((cell) => {
        const corners = [
          fromNorthFrame({ x: cell.rect.minX, y: cell.rect.minY }, frame.origin, frame.northDeg),
          fromNorthFrame({ x: cell.rect.maxX, y: cell.rect.minY }, frame.origin, frame.northDeg),
          fromNorthFrame({ x: cell.rect.maxX, y: cell.rect.maxY }, frame.origin, frame.northDeg),
          fromNorthFrame({ x: cell.rect.minX, y: cell.rect.maxY }, frame.origin, frame.northDeg),
        ]
        const center = fromNorthFrame(
          { x: (cell.rect.minX + cell.rect.maxX) / 2, y: (cell.rect.minY + cell.rect.maxY) / 2 },
          frame.origin,
          frame.northDeg,
        )
        return {
          palace: cell.palace,
          label: `${PALACES[cell.palace].trigram}宫 · ${PALACES[cell.palace].direction}`,
          points: pointsAttr(corners),
          cx: center.x,
          cy: center.y,
        }
      })
    : []

  const origin = layer.calibration.origin
  const reach = frame ? Math.max(Math.min(frame.halfE, frame.halfN) * 0.6, 48) : 80
  const axisDeg = layer.calibration.axisDeg
  const axis: OverlaySegment | null =
    origin && axisDeg !== null
      ? {
          x1: origin.x,
          y1: origin.y,
          x2: origin.x + Math.sin((axisDeg * Math.PI) / 180) * reach,
          y2: origin.y - Math.cos((axisDeg * Math.PI) / 180) * reach,
        }
      : null
  const northArrow: OverlaySegment | null =
    origin && result.north.northDeg !== null
      ? {
          x1: origin.x,
          y1: origin.y,
          x2: origin.x + Math.sin((result.north.northDeg * Math.PI) / 180) * reach,
          y2: origin.y - Math.cos((result.north.northDeg * Math.PI) / 180) * reach,
        }
      : null

  const scale = layer.calibration.scale
  const reports = new Map(result.points.map((item) => [item.id, item]))

  return {
    viewBox,
    image,
    cells,
    boundingRect: result.boundingRect ? pointsAttr(result.boundingRect.corners) : null,
    outline: layer.outline.points.length
      ? { points: pointsAttr(layer.outline.points), closed: layer.outline.closed }
      : null,
    lines: layer.lines.map((line) => ({
      id: line.id,
      kind: line.kind,
      label: LINE_KIND_LABELS[line.kind],
      x1: line.ax,
      y1: line.ay,
      x2: line.bx,
      y2: line.by,
    })),
    points: layer.points.map((point) => {
      const report = reports.get(point.id)
      const facing = point.facingDeg
      return {
        id: point.id,
        kind: point.kind,
        label: POINT_KIND_LABELS[point.kind],
        x: point.x,
        y: point.y,
        facingX: facing === null ? null : point.x + Math.sin((facing * Math.PI) / 180) * FACING_LENGTH,
        facingY: facing === null ? null : point.y - Math.cos((facing * Math.PI) / 180) * FACING_LENGTH,
        palaceLabel: report ? report.palaceLabel : '未标定',
        judged: !isExternalKind(point.kind),
      }
    }),
    origin,
    axis,
    northArrow,
    scale: scale
      ? { x1: scale.ax, y1: scale.ay, x2: scale.bx, y2: scale.by, label: `${scale.meters} m` }
      : null,
  }
}
