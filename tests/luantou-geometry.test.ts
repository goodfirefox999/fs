import { describe, expect, it } from 'vitest'
import {
  angleBetweenDeg,
  clipPolygonToRect,
  convexHull,
  distancePx,
  fromNorthFrame,
  hasSelfIntersection,
  imageBearing,
  intersectRects,
  minAreaBoundingRect,
  normalizeDeg,
  pointInPolygon,
  polygonArea,
  polygonBounds,
  polygonCentroid,
  rectArea,
  signedDeg,
  signedPolygonArea,
  toNorthFrame,
} from '@core/luantou/geometry'

const P = (x: number, y: number) => ({ x, y })

describe('角度归一', () => {
  it('normalizeDeg 落在 [0, 360)', () => {
    expect(normalizeDeg(0)).toBe(0)
    expect(normalizeDeg(360)).toBe(0)
    expect(normalizeDeg(-90)).toBe(270)
    expect(normalizeDeg(450)).toBe(90)
    expect(normalizeDeg(-720)).toBe(0)
  })

  it('signedDeg 落在 (−180, 180]', () => {
    expect(signedDeg(0)).toBe(0)
    expect(signedDeg(180)).toBe(180)
    expect(signedDeg(181)).toBe(-179)
    expect(signedDeg(-190)).toBe(170)
    expect(signedDeg(540)).toBe(180)
  })

  it('angleBetweenDeg 取小角，与方向无关', () => {
    expect(angleBetweenDeg(10, 350)).toBeCloseTo(20, 9)
    expect(angleBetweenDeg(350, 10)).toBeCloseTo(20, 9)
    expect(angleBetweenDeg(0, 180)).toBeCloseTo(180, 9)
    expect(angleBetweenDeg(90, 90)).toBe(0)
    expect(angleBetweenDeg(0, 90)).toBeCloseTo(90, 9)
  })
})

describe('图上方位角', () => {
  it('图上正上方为 0°、顺时针为正（像素 y 向下）', () => {
    const origin = P(100, 100)
    expect(imageBearing(origin, P(100, 0))).toBeCloseTo(0, 9)
    expect(imageBearing(origin, P(200, 100))).toBeCloseTo(90, 9)
    expect(imageBearing(origin, P(100, 200))).toBeCloseTo(180, 9)
    expect(imageBearing(origin, P(0, 100))).toBeCloseTo(270, 9)
    expect(imageBearing(origin, P(200, 0))).toBeCloseTo(45, 9)
  })

  it('两点重合时返回 0，不抛错', () => {
    expect(imageBearing(P(5, 5), P(5, 5))).toBe(0)
  })

  it('distancePx 是欧氏距离', () => {
    expect(distancePx(P(0, 0), P(3, 4))).toBe(5)
    expect(distancePx(P(1, 1), P(1, 1))).toBe(0)
  })
})

describe('北向坐标系', () => {
  it('图上真北为 0° 时：e = x 差、n = −y 差', () => {
    const north = toNorthFrame(P(120, 80), P(100, 100), 0)
    expect(north.x).toBeCloseTo(20, 9)
    expect(north.y).toBeCloseTo(20, 9)
  })

  it('图上真北为 90°（指向图右）时：图右是北、图下是东', () => {
    const right = toNorthFrame(P(200, 100), P(100, 100), 90)
    expect(right.x).toBeCloseTo(0, 9)
    expect(right.y).toBeCloseTo(100, 9)
    const down = toNorthFrame(P(100, 200), P(100, 100), 90)
    expect(down.x).toBeCloseTo(100, 9)
    expect(down.y).toBeCloseTo(0, 9)
  })

  it('fromNorthFrame 是 toNorthFrame 的逆', () => {
    const origin = P(150, 150)
    for (const northDeg of [0, 30, 90, 165, 270]) {
      const p = P(213, 77)
      const back = fromNorthFrame(toNorthFrame(p, origin, northDeg), origin, northDeg)
      expect(back.x).toBeCloseTo(p.x, 6)
      expect(back.y).toBeCloseTo(p.y, 6)
    }
  })
})

describe('多边形面积与形心', () => {
  it('鞋带公式：正方形面积与方向无关', () => {
    const square = [P(0, 0), P(100, 0), P(100, 100), P(0, 100)]
    expect(polygonArea(square)).toBe(10000)
    expect(Math.abs(signedPolygonArea(square))).toBe(10000)
    expect(polygonArea([...square].reverse())).toBe(10000)
    expect(signedPolygonArea(square)).toBe(-signedPolygonArea([...square].reverse()))
  })

  it('凹多边形（L 形）面积 = 凹处被扣掉', () => {
    // 300×300 去掉右上 100×100
    const lShape = [P(0, 0), P(200, 0), P(200, 100), P(300, 100), P(300, 300), P(0, 300)]
    expect(polygonArea(lShape)).toBe(80000)
  })

  it('形心：正方形在中心；面积为 0 时返回 null', () => {
    const c = polygonCentroid([P(0, 0), P(100, 0), P(100, 100), P(0, 100)])
    expect(c?.x).toBeCloseTo(50, 9)
    expect(c?.y).toBeCloseTo(50, 9)
    expect(polygonCentroid([P(0, 0), P(10, 0), P(20, 0)])).toBeNull()
  })

  it('polygonBounds / rectArea / intersectRects', () => {
    const bounds = polygonBounds([P(3, 9), P(-2, 4), P(7, -1)])
    expect(bounds).toEqual({ minX: -2, maxX: 7, minY: -1, maxY: 9 })
    expect(polygonBounds([])).toBeNull()
    expect(rectArea({ minX: 0, maxX: 10, minY: 0, maxY: 4 })).toBe(40)
    expect(rectArea({ minX: 5, maxX: 5, minY: 0, maxY: 4 })).toBe(0)
    expect(intersectRects({ minX: 0, maxX: 10, minY: 0, maxY: 10 }, { minX: 5, maxX: 15, minY: 5, maxY: 6 })).toEqual({
      minX: 5,
      maxX: 10,
      minY: 5,
      maxY: 6,
    })
    expect(intersectRects({ minX: 0, maxX: 1, minY: 0, maxY: 1 }, { minX: 2, maxX: 3, minY: 0, maxY: 1 })).toBeNull()
  })
})

describe('多边形裁剪（缺角面积的基础）', () => {
  const rect = { minX: 0, maxX: 100, minY: 0, maxY: 100 }

  it('完全在内：面积不变', () => {
    const inside = [P(10, 10), P(90, 10), P(90, 90), P(10, 90)]
    expect(polygonArea(clipPolygonToRect(inside, rect))).toBeCloseTo(6400, 6)
  })

  it('完全在外：面积为 0', () => {
    const outside = [P(200, 200), P(300, 200), P(300, 300)]
    expect(polygonArea(clipPolygonToRect(outside, rect))).toBeCloseTo(0, 9)
  })

  it('部分相交：面积等于交集面积', () => {
    const half = [P(-50, 0), P(50, 0), P(50, 100), P(-50, 100)]
    expect(polygonArea(clipPolygonToRect(half, rect))).toBeCloseTo(5000, 6)
  })

  it('凹多边形被裁成两块：鞋带面积仍是两块之和', () => {
    // C 形开口向右，裁到 x ∈ [2, 2.5] 的竖条里，得到上下两块
    const cShape = [P(0, 0), P(3, 0), P(3, 1), P(1, 1), P(1, 2), P(3, 2), P(3, 3), P(0, 3)]
    const strip = { minX: 2, maxX: 2.5, minY: 0, maxY: 3 }
    expect(polygonArea(clipPolygonToRect(cShape, strip))).toBeCloseTo(1, 9)
  })

  it('三角形被裁：面积按交集', () => {
    const triangle = [P(0, 0), P(100, 0), P(0, 100)]
    expect(polygonArea(clipPolygonToRect(triangle, rect))).toBeCloseTo(5000, 6)
    // 斜边 x + y = 100 整段落在 [0,50]² 之外：交集就是整个小正方形
    const quarter = { minX: 0, maxX: 50, minY: 0, maxY: 50 }
    expect(polygonArea(clipPolygonToRect(triangle, quarter))).toBeCloseTo(2500, 6)
    // 斜边穿过的小正方形：交集是三角形，面积 1250
    const inner = { minX: 0, maxX: 50, minY: 50, maxY: 100 }
    expect(polygonArea(clipPolygonToRect(triangle, inner))).toBeCloseTo(1250, 6)
  })

  it('空多边形不抛错', () => {
    expect(clipPolygonToRect([], rect)).toEqual([])
  })
})

describe('自交检测', () => {
  it('凸、凹多边形不自交', () => {
    expect(hasSelfIntersection([P(0, 0), P(10, 0), P(10, 10), P(0, 10)])).toBe(false)
    expect(hasSelfIntersection([P(0, 0), P(20, 0), P(20, 5), P(10, 5), P(10, 10), P(20, 10), P(20, 20), P(0, 20)])).toBe(false)
  })

  it('蝴蝶结自交', () => {
    expect(hasSelfIntersection([P(0, 0), P(10, 10), P(10, 0), P(0, 10)])).toBe(true)
  })

  it('少于 4 个顶点不可能自交', () => {
    expect(hasSelfIntersection([P(0, 0), P(1, 1), P(2, 0)])).toBe(false)
  })
})

describe('凸包与最小面积外接矩形', () => {
  it('凸包去掉内部点', () => {
    const hull = convexHull([P(0, 0), P(10, 0), P(10, 10), P(0, 10), P(5, 5), P(2, 3)])
    expect(hull).toHaveLength(4)
    expect(polygonArea(hull)).toBe(100)
  })

  it('轴对齐矩形的最小外接矩形就是它自己', () => {
    const box = minAreaBoundingRect([P(0, 0), P(300, 0), P(300, 200), P(0, 200)])
    expect(box).not.toBeNull()
    expect(box!.area).toBeCloseTo(60000, 6)
    const xs = box!.corners.map((c) => c.x).sort((a, b) => a - b)
    const ys = box!.corners.map((c) => c.y).sort((a, b) => a - b)
    expect(xs[0]).toBeCloseTo(0, 6)
    expect(xs[3]).toBeCloseTo(300, 6)
    expect(ys[0]).toBeCloseTo(0, 6)
    expect(ys[3]).toBeCloseTo(200, 6)
  })

  it('旋转 30° 的矩形：最小外接矩形贴着墙线，面积等于矩形面积', () => {
    const rad = (30 * Math.PI) / 180
    const u = { x: Math.cos(rad), y: Math.sin(rad) }
    const v = { x: -Math.sin(rad), y: Math.cos(rad) }
    const corners = [
      [150, 100],
      [-150, 100],
      [-150, -100],
      [150, -100],
    ].map(([a, b]) => P(200 + a * u.x + b * v.x, 200 + a * u.y + b * v.y))
    const box = minAreaBoundingRect(corners)!
    expect(box.area).toBeCloseTo(60000, 3)
    // 北向坐标系里的轴对齐外接矩形明显更大——这正是不能用它判缺角的原因
    const axisAligned = polygonBounds(corners)!
    expect(rectArea(axisAligned)).toBeGreaterThan(70000)
  })

  it('点不足时返回 null', () => {
    expect(minAreaBoundingRect([P(1, 1)])).toBeNull()
    expect(minAreaBoundingRect([])).toBeNull()
  })
})

describe('点在多边形内', () => {
  const square = [P(0, 0), P(10, 0), P(10, 10), P(0, 10)]

  it('内、外、不足三点', () => {
    expect(pointInPolygon(P(5, 5), square)).toBe(true)
    expect(pointInPolygon(P(15, 5), square)).toBe(false)
    expect(pointInPolygon(P(5, 5), [P(0, 0), P(1, 1)])).toBe(false)
  })
})
