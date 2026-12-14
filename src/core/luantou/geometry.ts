/**
 * 峦头几何：自研纯函数，不引 GIS 库。
 *
 * 全部角度都是「顺时针为正」的方位角，差别只在基准：
 * - 图上方位角：图上正上方为 0°；
 * - 真北方位角：真北为 0°，两者相差一个图上真北方向角。
 *
 * 像素坐标 y 向下，所以「顺时针」在 (x, y) 里的方向向量是 (sin β, −cos β)。
 */

import type { ImagePoint } from './types'

export interface Rect {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

const DEG = 180 / Math.PI

/** 归一到 [0, 360)。 */
export function normalizeDeg(deg: number): number {
  const value = ((deg % 360) + 360) % 360
  return value >= 360 ? 0 : value
}

/** 归一到 (−180, 180]。 */
export function signedDeg(deg: number): number {
  const value = normalizeDeg(deg)
  return value > 180 ? value - 360 : value
}

/** 两条方位线的夹角，取 [0, 180] 的小角（与方向无关）。 */
export function angleBetweenDeg(a: number, b: number): number {
  return Math.abs(signedDeg(a - b))
}

/** 从 from 指向 to 的图上方位角；两点重合时返回 0。 */
export function imageBearing(from: ImagePoint, to: ImagePoint): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return 0
  return normalizeDeg(Math.atan2(dx, -dy) * DEG)
}

export function distancePx(a: ImagePoint, b: ImagePoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

/**
 * 图上坐标 → 北向坐标系（e 向东为正、n 向北为正，原点在立极点）。
 *
 * northDeg 是图上真北方向角：北向单位向量 (sin θ, −cos θ)，
 * 东向是其顺时针转 90°（图上是顺时针）：(cos θ, sin θ)。
 */
export function toNorthFrame(p: ImagePoint, origin: ImagePoint, northDeg: number): ImagePoint {
  const rad = (northDeg * Math.PI) / 180
  const vx = p.x - origin.x
  const vy = p.y - origin.y
  return {
    x: vx * Math.cos(rad) + vy * Math.sin(rad),
    y: vx * Math.sin(rad) - vy * Math.cos(rad),
  }
}

/** 北向坐标系 → 图上坐标（`toNorthFrame` 的逆）。 */
export function fromNorthFrame(p: ImagePoint, origin: ImagePoint, northDeg: number): ImagePoint {
  const rad = (northDeg * Math.PI) / 180
  return {
    x: origin.x + p.x * Math.cos(rad) + p.y * Math.sin(rad),
    y: origin.y + p.x * Math.sin(rad) - p.y * Math.cos(rad),
  }
}

/** 有向面积（鞋带公式）；顺时针为负、逆时针为正。 */
export function signedPolygonArea(points: ImagePoint[]): number {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return sum / 2
}

export function polygonArea(points: ImagePoint[]): number {
  return Math.abs(signedPolygonArea(points))
}

export function polygonBounds(points: ImagePoint[]): Rect | null {
  if (!points.length) return null
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  return { minX, maxX, minY, maxY }
}

export function rectArea(rect: Rect): number {
  return Math.max(0, rect.maxX - rect.minX) * Math.max(0, rect.maxY - rect.minY)
}

export function intersectRects(a: Rect, b: Rect): Rect | null {
  const rect: Rect = {
    minX: Math.max(a.minX, b.minX),
    maxX: Math.min(a.maxX, b.maxX),
    minY: Math.max(a.minY, b.minY),
    maxY: Math.min(a.maxY, b.maxY),
  }
  if (rect.maxX <= rect.minX || rect.maxY <= rect.minY) return null
  return rect
}

/**
 * Sutherland–Hodgman：把多边形裁到矩形内。
 *
 * 主体多边形可以是凹多边形：输出可能是带「沿裁剪边折返的退化边」的单个环，
 * 但鞋带公式对这种环的面积仍然正确（退化边来回抵消），
 * 本模块只用它算面积（缺角），不用它做填充渲染。
 */
export function clipPolygonToRect(polygon: ImagePoint[], rect: Rect): ImagePoint[] {
  let output = polygon
  const edges: Array<{
    inside: (p: ImagePoint) => boolean
    cross: (a: ImagePoint, b: ImagePoint) => ImagePoint
  }> = [
    {
      inside: (p) => p.x >= rect.minX,
      cross: (a, b) => intersectVertical(a, b, rect.minX),
    },
    {
      inside: (p) => p.x <= rect.maxX,
      cross: (a, b) => intersectVertical(a, b, rect.maxX),
    },
    {
      inside: (p) => p.y >= rect.minY,
      cross: (a, b) => intersectHorizontal(a, b, rect.minY),
    },
    {
      inside: (p) => p.y <= rect.maxY,
      cross: (a, b) => intersectHorizontal(a, b, rect.maxY),
    },
  ]

  for (const edge of edges) {
    const input = output
    output = []
    if (!input.length) break
    for (let i = 0; i < input.length; i++) {
      const current = input[i]
      const previous = input[(i + input.length - 1) % input.length]
      const currentInside = edge.inside(current)
      const previousInside = edge.inside(previous)
      if (currentInside) {
        if (!previousInside) output.push(edge.cross(previous, current))
        output.push(current)
      } else if (previousInside) {
        output.push(edge.cross(previous, current))
      }
    }
  }
  return output
}

function intersectVertical(a: ImagePoint, b: ImagePoint, x: number): ImagePoint {
  const dx = b.x - a.x
  const t = dx === 0 ? 0 : (x - a.x) / dx
  return { x, y: a.y + (b.y - a.y) * t }
}

function intersectHorizontal(a: ImagePoint, b: ImagePoint, y: number): ImagePoint {
  const dy = b.y - a.y
  const t = dy === 0 ? 0 : (y - a.y) / dy
  return { x: a.x + (b.x - a.x) * t, y }
}

/** 多边形形心；面积为 0 时返回 null。 */
export function polygonCentroid(points: ImagePoint[]): ImagePoint | null {
  let area2 = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const cross = a.x * b.y - b.x * a.y
    area2 += cross
    cx += (a.x + b.x) * cross
    cy += (a.y + b.y) * cross
  }
  if (Math.abs(area2) < 1e-12) return null
  return { x: cx / (3 * area2), y: cy / (3 * area2) }
}

/** Andrew 单调链凸包；返回逆时针顺序（y 向下坐标系里为顺时针视觉方向，不影响用途）。 */
export function convexHull(points: ImagePoint[]): ImagePoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  if (sorted.length < 3) return sorted
  const cross = (o: ImagePoint, a: ImagePoint, b: ImagePoint) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lower: ImagePoint[] = []
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop()
    }
    lower.push(p)
  }
  const upper: ImagePoint[] = []
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop()
    }
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return lower.concat(upper)
}

export interface OrientedRect {
  /** 矩形长边方向角（图上方位角，0–360） */
  angleDeg: number
  /** 四个角点（图上坐标） */
  corners: ImagePoint[]
  area: number
}

/**
 * 最小面积外接矩形（旋转卡尺的朴素实现）。
 *
 * 缺角判定用它而不是「北向坐标系里的轴对齐外接矩形」：
 * 户型轴线与正北不重合（兼向）时，轴对齐外接矩形会在四个角多出空隙，
 * 把一个规整矩形误报成四宫缺角。最小面积外接矩形贴着墙线走，不会有这个问题。
 */
export function minAreaBoundingRect(points: ImagePoint[]): OrientedRect | null {
  const hull = convexHull(points)
  if (hull.length < 2) return null
  let best: OrientedRect | null = null
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]
    const b = hull[(i + 1) % hull.length]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length === 0) continue
    const ux = (b.x - a.x) / length
    const uy = (b.y - a.y) / length
    const vx = -uy
    const vy = ux
    let minU = Infinity
    let maxU = -Infinity
    let minV = Infinity
    let maxV = -Infinity
    for (const p of points) {
      const u = p.x * ux + p.y * uy
      const v = p.x * vx + p.y * vy
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
    const area = (maxU - minU) * (maxV - minV)
    if (best && area >= best.area) continue
    const corner = (u: number, v: number): ImagePoint => ({ x: u * ux + v * vx, y: u * uy + v * vy })
    best = {
      angleDeg: normalizeDeg(Math.atan2(ux, -uy) * DEG),
      corners: [
        corner(minU, minV),
        corner(maxU, minV),
        corner(maxU, maxV),
        corner(minU, maxV),
      ],
      area,
    }
  }
  return best
}

function segmentsIntersect(a: ImagePoint, b: ImagePoint, c: ImagePoint, d: ImagePoint): boolean {
  const orient = (p: ImagePoint, q: ImagePoint, r: ImagePoint) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const d1 = orient(a, b, c)
  const d2 = orient(a, b, d)
  const d3 = orient(c, d, a)
  const d4 = orient(c, d, b)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/**
 * 轮廓是否自交（相邻边共享顶点的不算）。
 *
 * 自交轮廓的面积没有确定含义，缺角判定必须拒绝，而不是给一个抵消后的数。
 */
export function hasSelfIntersection(points: ImagePoint[]): boolean {
  const n = points.length
  if (n < 4) return false
  for (let i = 0; i < n; i++) {
    const a = points[i]
    const b = points[(i + 1) % n]
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const c = points[j]
      const d = points[(j + 1) % n]
      if (segmentsIntersect(a, b, c, d)) return true
    }
  }
  return false
}

/** 射线法：点是否在多边形内（边界上算在内）。 */
export function pointInPolygon(p: ImagePoint, polygon: ImagePoint[]): boolean {
  if (polygon.length < 3) return false
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    if (a.y > p.y !== b.y > p.y) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
      if (p.x < x) inside = !inside
    }
  }
  return inside
}
