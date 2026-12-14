import { describe, expect, it } from 'vitest'
import { formatArea, formatBearing, formatDeg, formatMeters, formatPercent, UNCALIBRATED } from '@core/luantou/format'
import {
  LUANTOU_CAVEAT,
  LUANTOU_IMPLEMENTED,
  LUANTOU_UNIMPLEMENTED,
  MIN_GRID_HALF,
  judgeLuanTou,
  palaceText,
  thresholdTable,
} from '@core/luantou/judge'
import { createEmptyLayer, DEFAULT_THRESHOLDS } from '@core/luantou/model'
import type { LuanTouLayer, LuanTouPoint } from '@core/luantou/types'

const P = (x: number, y: number) => ({ x, y })

/**
 * 基准图层：300×300 的正方形户型，立极点在中心，图上正上方为真北（手动指定 0°）。
 * 九宫每格 100×100：西北乾 6、正北坎 1、东北艮 8、正西兑 7、中宫 5、正东震 3、西南坤 2、正南离 9、东南巽 4。
 */
function baseLayer(): LuanTouLayer {
  const layer = createEmptyLayer('w_test')
  layer.calibration.origin = P(150, 150)
  layer.calibration.northMode = 'manual'
  layer.calibration.northDeg = 0
  layer.outline = { points: [P(0, 0), P(300, 0), P(300, 300), P(0, 300)], closed: true }
  return layer
}

function point(id: string, kind: LuanTouPoint['kind'], x: number, y: number, facingDeg: number | null = null): LuanTouPoint {
  return { id, kind, x, y, facingDeg }
}

function calibrated(layer: LuanTouLayer): LuanTouLayer {
  // 300 像素 = 3 米 → 1 像素 = 0.01 米
  layer.calibration.scale = { ax: 0, ay: 300, bx: 300, by: 300, meters: 3 }
  return layer
}

describe('缺角', () => {
  it('整宫缺失：落宫、面积占比、差区形心方位与距离', () => {
    const layer = calibrated(baseLayer())
    // 去掉西北角 100×100（L 形缺口，保留内角顶点）
    layer.outline = {
      points: [P(100, 0), P(300, 0), P(300, 300), P(0, 300), P(0, 100), P(100, 100)],
      closed: true,
    }
    const result = judgeLuanTou(layer, 0)

    expect(result.findings).toHaveLength(1)
    const finding = result.findings[0]
    expect(finding.type).toBe('missing_corner')
    expect(finding.name).toBe('缺角')
    expect(finding.palace).toBe(6)
    expect(finding.directionLabel).toBe('乾宫 · 西北')
    expect(finding.inThreshold).toBe(true)
    expect(finding.area!.missingPx2).toBeCloseTo(10000, 6)
    expect(finding.area!.missingM2).toBeCloseTo(1, 6)
    expect(finding.area!.ratioOfPalace).toBeCloseTo(1, 9)
    expect(finding.area!.ratioOfOutline).toBeCloseTo(1 / 9, 9)
    // 差区形心在西北角 (−100, 100)：真北方位 315°，距立极点 1.41 m
    expect(finding.bearingDeg).toBeCloseTo(315, 6)
    expect(finding.distanceMeters).toBeCloseTo(Math.SQRT2, 6)
    expect(finding.basis).toContain('阈值 ≥ 33.3%')
    expect(finding.threshold?.key).toBe('missingRatio')
  })

  it('半宫缺失：形心落在缺口中心而不是宫格中心', () => {
    const layer = baseLayer()
    // 东北角缺 100×50
    layer.outline = { points: [P(0, 0), P(200, 0), P(200, 50), P(300, 50), P(300, 300), P(0, 300)], closed: true }
    const result = judgeLuanTou(layer, 0)

    expect(result.findings).toHaveLength(1)
    const finding = result.findings[0]
    expect(finding.palace).toBe(8)
    expect(finding.area!.missingPx2).toBeCloseTo(5000, 6)
    expect(finding.area!.ratioOfPalace).toBeCloseTo(0.5, 9)
    // 缺口中心 (250, 25)：北向坐标 e = 100、n = 125
    expect(finding.bearingDeg).toBeCloseTo((Math.atan2(100, 125) * 180) / Math.PI, 6)
    expect(finding.distanceMeters).toBeNull() // 未标定比例尺
  })

  it('阈值可调：调到 0.6 后半宫缺失不再列，只留提示', () => {
    const layer = baseLayer()
    layer.outline = { points: [P(0, 0), P(200, 0), P(200, 50), P(300, 50), P(300, 300), P(0, 300)], closed: true }
    layer.thresholds = { ...DEFAULT_THRESHOLDS, missingRatio: 0.6 }
    const result = judgeLuanTou(layer, 0)

    expect(result.findings).toHaveLength(0)
    expect(result.notes.join('；')).toContain('另有 1 宫存在缺失但未达阈值（最大 50.0%，阈值 60.0%）')
  })

  it('两宫同时缺：按洛书宫序列出', () => {
    const layer = baseLayer()
    // 去掉西北角与东南角各 100×100
    layer.outline = {
      points: [P(100, 0), P(300, 0), P(300, 200), P(200, 200), P(200, 300), P(0, 300), P(0, 100)],
      closed: true,
    }
    const result = judgeLuanTou(layer, 0)
    expect(result.findings.map((f) => f.palace)).toEqual([4, 6])
    expect(result.findings[0].directionLabel).toBe('巽宫 · 东南')
  })

  it('规整矩形不缺角', () => {
    const result = judgeLuanTou(baseLayer(), 0)
    expect(result.findings).toHaveLength(0)
    expect(result.boundingRect?.areaPx2).toBeCloseTo(90000, 6)
    expect(result.notes.join('；')).not.toContain('缺角不判定')
  })

  it('户型轴线与正北不重合（兼向）时按墙线取外接矩形，不把规整矩形误报成缺角', () => {
    const layer = createEmptyLayer('w_test')
    layer.calibration.origin = P(200, 200)
    layer.calibration.northMode = 'manual'
    layer.calibration.northDeg = 0
    const rad = (30 * Math.PI) / 180
    const u = { x: Math.cos(rad), y: Math.sin(rad) }
    const v = { x: -Math.sin(rad), y: Math.cos(rad) }
    layer.outline = {
      points: [
        [150, 100],
        [-150, 100],
        [-150, -100],
        [150, -100],
      ].map(([a, b]) => P(200 + a * u.x + b * v.x, 200 + a * u.y + b * v.y)),
      closed: true,
    }
    const result = judgeLuanTou(layer, 0)
    expect(result.findings.filter((f) => f.type === 'missing_corner')).toHaveLength(0)
    expect(result.boundingRect!.areaPx2).toBeCloseTo(60000, 3)
    // 九宫仍按真北旋转，范围覆盖户型
    expect(result.grid!.halfE).toBeGreaterThan(170)
    expect(result.grid!.halfN).toBeGreaterThan(150)
  })

  it('降级：轮廓未闭合不判定并提示', () => {
    const layer = baseLayer()
    layer.outline = { points: [P(100, 0), P(300, 0), P(300, 300), P(0, 300), P(0, 100)], closed: false }
    const result = judgeLuanTou(layer, 0)
    expect(result.findings).toHaveLength(0)
    expect(result.notes).toContain('户型轮廓未闭合：缺角不判定（闭合轮廓后才判）。')
    expect(result.boundingRect).toBeNull()
  })

  it('降级：无轮廓、顶点不足、面积为 0、自交都不判定并各自提示', () => {
    const none = baseLayer()
    none.outline = { points: [], closed: false }
    expect(judgeLuanTou(none, 0).notes).toContain('未标注户型轮廓：缺角不判定。')

    const two = baseLayer()
    two.outline = { points: [P(0, 0), P(300, 0)], closed: true }
    expect(judgeLuanTou(two, 0).notes).toContain('户型轮廓少于 3 个顶点：缺角不判定。')

    const flat = baseLayer()
    flat.outline = { points: [P(0, 0), P(150, 0), P(300, 0)], closed: true }
    expect(judgeLuanTou(flat, 0).notes).toContain('户型轮廓面积为 0：缺角不判定。')

    const bow = baseLayer()
    bow.outline = { points: [P(0, 0), P(300, 300), P(300, 0), P(0, 300)], closed: true }
    expect(judgeLuanTou(bow, 0).notes).toContain('户型轮廓自交：面积没有确定含义，缺角不判定。')
    expect(judgeLuanTou(bow, 0).findings).toHaveLength(0)
  })

  it('降级：未标定立极点或北向时不判定', () => {
    const noOrigin = baseLayer()
    noOrigin.calibration.origin = null
    noOrigin.outline = { points: [P(100, 0), P(300, 0), P(300, 300), P(0, 300), P(0, 100)], closed: true }
    const result = judgeLuanTou(noOrigin, 0)
    expect(result.grid).toBeNull()
    expect(result.findings).toHaveLength(0)
    expect(result.notes).toContain('未标定立极点或北向：缺角不判定。')

    const noNorth = baseLayer()
    noNorth.calibration.northMode = 'sitting'
    noNorth.calibration.northDeg = null
    expect(judgeLuanTou(noNorth, 0).notes).toContain('北向未标定：方位与落宫无法计算，夹角不受影响。')
  })
})

describe('穿堂', () => {
  function layerWithOpenings(): LuanTouLayer {
    const layer = calibrated(baseLayer())
    layer.points = [
      point('door', 'door', 150, 290, 180), // 入户门在南墙，门向朝南（图上 180°）
      point('win', 'window', 150, 10), // 正对的北窗
      point('side', 'window', 280, 150), // 东墙的窗
    ]
    return layer
  }

  it('门朝向线取门向反向（由外向内），与门→窗连线夹角 0° 在阈值内', () => {
    const result = judgeLuanTou(layerWithOpenings(), 0)
    const pairs = result.findings.filter((f) => f.type === 'chuan_tang')
    expect(pairs).toHaveLength(2)
    const [front, side] = pairs
    expect(front.id).toBe('chuan_tang:door:win')
    expect(front.inThreshold).toBe(true)
    expect(front.name).toBe('穿堂（入户门正对窗/阳台门）')
    expect(front.angleDeg).toBeCloseTo(0, 6)
    expect(front.palace).toBe(1)
    expect(front.directionLabel).toBe('坎宫 · 正北')
    expect(front.distanceMeters).toBeCloseTo(2.8, 6)
    expect(front.basis).toContain('门朝向线取门向反向（由外向内）0.0°')

    expect(side.inThreshold).toBe(false)
    expect(side.name).toBe('门—窗/阳台门连线（未在阈值内）')
    expect(side.angleDeg).toBeCloseTo((Math.atan2(130, 140) * 180) / Math.PI, 6)
    expect(side.palace).toBe(3)
  })

  it('夹角按升序排列，越接近正对越靠前', () => {
    const result = judgeLuanTou(layerWithOpenings(), 0)
    const angles = result.findings.filter((f) => f.type === 'chuan_tang').map((f) => f.angleDeg!)
    expect(angles[0]).toBeLessThan(angles[1])
  })

  it('阳台门与窗同样参与', () => {
    const layer = calibrated(baseLayer())
    layer.points = [point('door', 'door', 150, 290, 180), point('bal', 'balcony', 150, 10)]
    const result = judgeLuanTou(layer, 0)
    expect(result.findings[0].id).toBe('chuan_tang:door:bal')
    expect(result.findings[0].inThreshold).toBe(true)
  })

  it('阈值可调：调到 50° 后东墙的窗也进阈值', () => {
    const layer = layerWithOpenings()
    layer.thresholds = { ...DEFAULT_THRESHOLDS, chuanTangAngleDeg: 50 }
    const result = judgeLuanTou(layer, 0)
    expect(result.findings.filter((f) => f.type === 'chuan_tang').every((f) => f.inThreshold)).toBe(true)
  })

  it('降级：门未标朝向、未标门、未标窗/阳台门都不判定并提示', () => {
    const noFacing = calibrated(baseLayer())
    noFacing.points = [point('door', 'door', 150, 290), point('win', 'window', 150, 10)]
    const first = judgeLuanTou(noFacing, 0)
    expect(first.findings).toHaveLength(0)
    expect(first.notes).toContain('入户门未标朝向：穿堂不判定（门朝向线缺失）。')

    const noDoor = calibrated(baseLayer())
    noDoor.points = [point('win', 'window', 150, 10)]
    expect(judgeLuanTou(noDoor, 0).notes).toContain('未标注入户门：穿堂不判定。')

    const noOpening = calibrated(baseLayer())
    noOpening.points = [point('door', 'door', 150, 290, 180)]
    expect(judgeLuanTou(noOpening, 0).notes).toContain('未标注窗或阳台门：穿堂不判定。')
  })

  it('北向未标定时仍出夹角，方位写明未标定', () => {
    const layer = calibrated(baseLayer())
    layer.calibration.northMode = 'sitting'
    layer.calibration.northDeg = null
    layer.points = [point('door', 'door', 150, 290, 180), point('win', 'window', 150, 10)]
    const result = judgeLuanTou(layer, 0)
    expect(result.grid).toBeNull()
    const finding = result.findings[0]
    expect(finding.angleDeg).toBeCloseTo(0, 6)
    expect(finding.palace).toBeNull()
    expect(finding.bearingDeg).toBeNull()
    expect(finding.directionLabel).toBe('未标定')
    expect(finding.distanceMeters).toBeCloseTo(2.8, 6)
  })
})

describe('门灶相对', () => {
  it('灶口朝门：夹角 0° 在阈值内，同时给出灶在门的方位', () => {
    const layer = calibrated(baseLayer())
    layer.points = [point('door', 'door', 150, 290, 180), point('stove', 'stove', 150, 150, 180)]
    const result = judgeLuanTou(layer, 0)
    const finding = result.findings.find((f) => f.type === 'men_zao')!
    expect(finding.inThreshold).toBe(true)
    expect(finding.name).toBe('门灶相对（灶口朝门）')
    expect(finding.angleDeg).toBeCloseTo(0, 6)
    expect(finding.palace).toBe(5)
    expect(finding.distanceMeters).toBeCloseTo(1.4, 6)
    expect(finding.basis).toContain('灶在门的正北方向（方位角 0.0°）')
    expect(finding.basis).toContain('门朝向线与门→灶连线夹角 180.0°')
  })

  it('灶口背门：夹角 180° 不在阈值内', () => {
    const layer = calibrated(baseLayer())
    layer.points = [point('door', 'door', 150, 290, 180), point('stove', 'stove', 150, 150, 0)]
    const finding = judgeLuanTou(layer, 0).findings.find((f) => f.type === 'men_zao')!
    expect(finding.inThreshold).toBe(false)
    expect(finding.name).toBe('门—灶连线（未在阈值内）')
    expect(finding.angleDeg).toBeCloseTo(180, 6)
  })

  it('降级：灶未标朝向时不出阈值结论，只给距离与门侧夹角', () => {
    const layer = calibrated(baseLayer())
    layer.points = [point('door', 'door', 150, 290, 180), point('stove', 'stove', 150, 150)]
    const finding = judgeLuanTou(layer, 0).findings.find((f) => f.type === 'men_zao')!
    expect(finding.inThreshold).toBeNull()
    expect(finding.angleDeg).toBeNull()
    expect(finding.dataGap).toBe('灶未标朝向')
    expect(finding.name).toBe('门—灶连线（灶未标朝向）')
    expect(finding.basis).toContain('门朝向线与门→灶连线夹角 180.0°')
  })

  it('降级：未标门或未标灶都不判定并提示', () => {
    const noStove = calibrated(baseLayer())
    noStove.points = [point('door', 'door', 150, 290, 180)]
    expect(judgeLuanTou(noStove, 0).notes).toContain('未标注灶位：门灶相对不判定。')

    const noDoor = calibrated(baseLayer())
    noDoor.points = [point('stove', 'stove', 150, 150, 180)]
    expect(judgeLuanTou(noDoor, 0).notes).toContain('未标注入户门：门灶相对不判定。')
  })
})

describe('厕占中宫', () => {
  it('厕位落在中宫：与九宫叠加同口径', () => {
    const layer = calibrated(baseLayer())
    layer.points = [point('wc', 'toilet', 160, 140)]
    const result = judgeLuanTou(layer, 0)
    const finding = result.findings.find((f) => f.type === 'toilet_center')!
    expect(finding.name).toBe('厕占中宫')
    expect(finding.palace).toBe(5)
    expect(finding.inThreshold).toBe(true)
    expect(finding.threshold).toBeUndefined()
    expect(finding.basis).toContain('与九宫叠加显示同口径')
    expect(finding.distanceMeters).toBeCloseTo(Math.hypot(10, 10) * 0.01, 6)
  })

  it('中宫边界与落宫同口径：压在中宫东界上归东宫，不算占中宫', () => {
    const layer = baseLayer()
    layer.points = [point('wc', 'toilet', 200, 150)]
    const result = judgeLuanTou(layer, 0)
    expect(result.findings.filter((f) => f.type === 'toilet_center')).toHaveLength(0)
    expect(result.points[0].palace).toBe(3)
    expect(result.notes).toContain('已标注厕位 1 处，均不在中宫。')
  })

  it('降级：未标厕位、未标立极点都不判定并提示', () => {
    expect(judgeLuanTou(baseLayer(), 0).notes).toContain('未标注厕位：厕占中宫不判定。')
    const noOrigin = baseLayer()
    noOrigin.calibration.origin = null
    noOrigin.points = [point('wc', 'toilet', 150, 150)]
    expect(judgeLuanTou(noOrigin, 0).notes).toContain('未标定立极点或北向：厕占中宫不判定。')
  })
})

describe('点位落宫与朝向', () => {
  it('每个点位给出宫位、真北方位、距离与朝向；外部形煞只标注不判定', () => {
    const layer = calibrated(baseLayer())
    layer.points = [
      point('door', 'door', 150, 290, 180),
      point('bed', 'bed', 30, 30, 90),
      point('bow', 'road_bow', 320, 150, 270),
    ]
    const result = judgeLuanTou(layer, 0)
    const [door, bed, bow] = result.points

    expect(door.palace).toBe(9)
    expect(door.palaceLabel).toBe('离宫 · 正南')
    expect(door.bearingDeg).toBeCloseTo(180, 6)
    expect(door.bearingLabel).toBe('180.0°（午山）')
    expect(door.distanceMeters).toBeCloseTo(1.4, 6)
    expect(door.facingDeg).toBeCloseTo(180, 6)
    expect(door.judged).toBe(true)

    expect(bed.palace).toBe(6)
    expect(bed.facingLabel).toBe('90.0°（卯山）')

    expect(bow.judged).toBe(false)
    expect(bow.palace).toBeNull() // 格外（x = 320 在九宫范围外）
    expect(bow.palaceLabel).toBe('格外')
    expect(result.notes).toContain('已标注 1 处外部形煞：仅标注，不判定。')
    // 外部形煞不进任何判定
    expect(result.findings.some((f) => f.id.includes('bow'))).toBe(false)
  })

  it('未标朝向写「未标朝向」；北向未标定时朝向只给图上角度', () => {
    const layer = baseLayer()
    layer.points = [point('door', 'door', 150, 290), point('bed', 'bed', 30, 30, 90)]
    const result = judgeLuanTou(layer, 0)
    expect(result.points[0].facingLabel).toBe('未标朝向')

    const noNorth = baseLayer()
    noNorth.calibration.northMode = 'sitting'
    noNorth.calibration.northDeg = null
    noNorth.points = [point('bed', 'bed', 30, 30, 90)]
    const second = judgeLuanTou(noNorth, 0)
    expect(second.points[0].facingDeg).toBeNull()
    expect(second.points[0].facingLabel).toBe('图上 90.0°（北向未标定）')
    expect(second.points[0].palaceLabel).toBe('未标定')
  })

  it('北向由坐向读数推得：图上方位按北向换算', () => {
    const layer = baseLayer()
    layer.calibration.northMode = 'sitting'
    layer.calibration.northDeg = null
    layer.calibration.axisDeg = 180 // 坐向线指向图下
    layer.calibration.axisPoints = 'sitting'
    layer.points = [point('a', 'door', 150, 10, 0), point('b', 'door', 150, 290, 0)]
    // 坐山线度 0（坐北）：图下就是北
    const result = judgeLuanTou(layer, 0)
    expect(result.north.northDeg).toBe(180)
    expect(result.north.mode).toBe('sitting')
    expect(result.points[0].palace).toBe(9) // 图上是离宫（南）
    expect(result.points[1].palace).toBe(1) // 图下是坎宫（北）
    expect(result.points[1].bearingDeg).toBeCloseTo(0, 6)
    // 坐山线度改成 180（坐南向北）：图上就是北
    const flipped = judgeLuanTou(layer, 180)
    expect(flipped.north.northDeg).toBe(0)
    expect(flipped.points[0].palace).toBe(1)
  })
})

describe('未标定比例尺的降级', () => {
  it('距离与面积一律为 null，界面文案写「未标定」，方位与夹角不受影响', () => {
    const layer = baseLayer()
    layer.outline = { points: [P(100, 0), P(300, 0), P(300, 300), P(0, 300), P(0, 100)], closed: true }
    layer.points = [point('door', 'door', 150, 290, 180), point('win', 'window', 150, 10)]
    const result = judgeLuanTou(layer, 0)

    expect(result.metersPerPixel).toBeNull()
    expect(result.scaleNote).toContain('比例尺未标定')
    expect(result.notes).toContain('比例尺未标定：距离与面积字段为「未标定」。')
    for (const finding of result.findings) {
      expect(finding.distanceMeters).toBeNull()
      expect(formatMeters(finding.distanceMeters)).toBe(UNCALIBRATED)
    }
    expect(result.findings.find((f) => f.type === 'missing_corner')!.area!.missingM2).toBeNull()
    expect(result.points.every((p) => p.distanceMeters === null)).toBe(true)
    // 夹角与方位照常
    expect(result.findings.find((f) => f.type === 'chuan_tang')!.angleDeg).toBeCloseTo(0, 6)
    expect(result.findings.find((f) => f.type === 'missing_corner')!.bearingDeg).toBeCloseTo(315, 6)
    expect(formatArea(10000, null)).toBe(UNCALIBRATED)
  })

  it('标定点重合按未标定处理', () => {
    const layer = baseLayer()
    layer.calibration.scale = { ax: 10, ay: 10, bx: 10, by: 10, meters: 2 }
    expect(judgeLuanTou(layer, 0).metersPerPixel).toBeNull()
  })

  it('标定后给出米与平方米', () => {
    const result = judgeLuanTou(calibrated(baseLayer()), 0)
    expect(result.metersPerPixel).toBeCloseTo(0.01, 12)
    expect(result.scaleNote).toContain('1 像素 ≈ 0.0100 m')
    expect(formatArea(10000, result.metersPerPixel)).toBe('1.00 m²')
  })
})

describe('九宫范围与说明', () => {
  it('立极点在图元外接矩形中心：各宫等分', () => {
    const result = judgeLuanTou(baseLayer(), 0)
    expect(result.grid).toEqual({ origin: P(150, 150), northDeg: 0, halfE: 150, halfN: 150 })
    expect(result.gridNote).toContain('各宫等分外接矩形')
  })

  it('立极点偏离中心：各宫不等宽并写明偏移', () => {
    const layer = baseLayer()
    layer.calibration.origin = P(0, 150)
    const result = judgeLuanTou(layer, 0)
    expect(result.grid!.halfE).toBe(300)
    expect(result.grid!.halfN).toBe(150)
    expect(result.gridNote).toContain('立极点偏离图元外接矩形中心')
    expect(result.gridNote).toContain('各宫不等宽')
  })

  it('无图元时取最小范围', () => {
    const layer = createEmptyLayer('w_test')
    layer.calibration.origin = P(100, 100)
    layer.calibration.northMode = 'manual'
    layer.calibration.northDeg = 0
    const result = judgeLuanTou(layer, 0)
    expect(result.grid).toEqual({ origin: P(100, 100), northDeg: 0, halfE: MIN_GRID_HALF, halfN: MIN_GRID_HALF })
    expect(result.gridNote).toContain('取最小范围')
  })
})

describe('阈值出处与口径', () => {
  it('三条阈值都带出处、证据等级与核对状态，默认值注明无古籍原文出处', () => {
    const table = thresholdTable(DEFAULT_THRESHOLDS)
    expect(table.map((item) => item.key)).toEqual(['missingRatio', 'chuanTangAngleDeg', 'menZaoAngleDeg'])
    for (const item of table) {
      expect(item.evidence).toBe('school')
      expect(item.verification).toBe('unverified')
      expect(item.source.title).toContain('无古籍原文出处')
      expect(item.source.lineageNote).toContain('不得当作古法')
      expect(item.description).toBeTruthy()
    }
    expect(table[0].value).toBeCloseTo(1 / 3, 12)
  })

  it('每条判定都带出处、证据等级与核对状态，且不出现吉凶或化解类措辞', () => {
    const layer = calibrated(baseLayer())
    layer.outline = { points: [P(100, 0), P(300, 0), P(300, 300), P(0, 300), P(0, 100)], closed: true }
    layer.points = [
      point('door', 'door', 150, 290, 180),
      point('win', 'window', 150, 10),
      point('stove', 'stove', 150, 150, 180),
      point('wc', 'toilet', 160, 160),
    ]
    const result = judgeLuanTou(layer, 0)
    expect(result.findings.map((f) => f.type)).toEqual([
      'missing_corner',
      'chuan_tang',
      'men_zao',
      'toilet_center',
    ])
    for (const finding of result.findings) {
      expect(finding.evidence).toBe('school')
      expect(finding.verification).toBe('unverified')
      expect(finding.source.title).toBeTruthy()
      expect(finding.source.lineageNote).toContain('未核对古籍原文')
      expect(finding.source.locus).toContain('单测覆盖')
    }
    // 结论文案（名称与依据）只陈述量与阈值关系；出处里的「不作吉凶判断」是口径说明，不算结论
    const conclusion = result.findings.map((f) => `${f.name}${f.basis}`).join('')
    expect(conclusion).not.toMatch(/[吉凶]|化解|灾|煞气/)
  })

  it('口径句与已实现/未实现清单', () => {
    expect(LUANTOU_CAVEAT).toContain('不作吉凶判断')
    expect(LUANTOU_CAVEAT).toContain('不提供调整建议')
    expect(LUANTOU_IMPLEMENTED).toHaveLength(4)
    expect(LUANTOU_UNIMPLEMENTED.join('；')).toContain('外部形煞')
    expect(LUANTOU_UNIMPLEMENTED.join('；')).toContain('不判定')
  })

  it('宫位文案', () => {
    expect(palaceText(5)).toBe('中宫 · 中宫')
    expect(palaceText(1)).toBe('坎宫 · 正北')
    expect(palaceText(null)).toBe('—')
  })
})

describe('量值文案', () => {
  it('未标定只出现在距离与面积上', () => {
    expect(formatMeters(null)).toBe(UNCALIBRATED)
    expect(formatMeters(1.234)).toBe('1.23 m')
    expect(formatDeg(null)).toBe('—')
    expect(formatDeg(12.34)).toBe('12.3°')
    expect(formatPercent(1 / 3)).toBe('33.3%')
    expect(formatBearing(null)).toBe('北向未标定')
    expect(formatBearing(172.4)).toBe('172.4°（丙山）')
    expect(formatBearing(180)).toBe('180.0°（午山）')
  })
})
