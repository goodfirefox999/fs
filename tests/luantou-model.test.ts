import { describe, expect, it } from 'vitest'
import {
  DEFAULT_THRESHOLDS,
  EXTERNAL_POINT_KINDS,
  LuanTouError,
  POINT_KINDS,
  POINT_KIND_FACING_HINT,
  POINT_KIND_LABELS,
  cloneLayer,
  createEmptyLayer,
  isExternalKind,
  makeElementId,
  normalizeLayer,
} from '@core/luantou/model'
import { LUANTOU_SCHEMA_VERSION, type LuanTouLayer } from '@core/luantou/types'

function fullLayer(): LuanTouLayer {
  const layer = createEmptyLayer('w_test')
  layer.image = { name: '户型.png', width: 300, height: 300, dataUrl: 'data:image/png;base64,AAAA' }
  layer.calibration = {
    origin: { x: 150, y: 150 },
    axisDeg: 180,
    axisPoints: 'facing',
    northMode: 'manual',
    northDeg: 10,
    sittingDegAtCalibration: 180,
    scale: { ax: 0, ay: 300, bx: 300, by: 300, meters: 3 },
  }
  layer.points = [
    { id: 'p1', kind: 'door', x: 150, y: 290, facingDeg: 180 },
    { id: 'p2', kind: 'toilet', x: 20, y: 20, facingDeg: null },
  ]
  layer.lines = [{ id: 'l1', kind: 'wall', ax: 0, ay: 0, bx: 300, by: 0 }]
  layer.outline = { points: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }], closed: true }
  layer.thresholds = { missingRatio: 0.5, chuanTangAngleDeg: 20, menZaoAngleDeg: 25 }
  return layer
}

describe('建档与默认值', () => {
  it('空图层：版本、归属档案、空图元与默认阈值', () => {
    const layer = createEmptyLayer('w_1')
    expect(layer.schemaVersion).toBe(LUANTOU_SCHEMA_VERSION)
    expect(layer.archiveId).toBe('w_1')
    expect(layer.image).toBeNull()
    expect(layer.calibration.origin).toBeNull()
    expect(layer.calibration.northMode).toBe('sitting')
    expect(layer.points).toEqual([])
    expect(layer.lines).toEqual([])
    expect(layer.outline).toEqual({ points: [], closed: false })
    expect(layer.thresholds).toEqual(DEFAULT_THRESHOLDS)
  })

  it('默认阈值是可调的经验值，缺角 1/3、两个夹角各 30°', () => {
    expect(DEFAULT_THRESHOLDS.missingRatio).toBeCloseTo(1 / 3, 12)
    expect(DEFAULT_THRESHOLDS.chuanTangAngleDeg).toBe(30)
    expect(DEFAULT_THRESHOLDS.menZaoAngleDeg).toBe(30)
  })

  it('点位类型齐全，外部形煞单列且不参与判定', () => {
    expect(POINT_KINDS).toHaveLength(11)
    for (const kind of POINT_KINDS) {
      expect(POINT_KIND_LABELS[kind]).toBeTruthy()
      expect(POINT_KIND_FACING_HINT[kind]).toBeTruthy()
    }
    expect(EXTERNAL_POINT_KINDS).toEqual(['road_bow', 'sharp_corner', 'tian_zhan', 'open_mouth'])
    expect(isExternalKind('door')).toBe(false)
    expect(isExternalKind('road_bow')).toBe(true)
  })

  it('cloneLayer 是深拷贝，改副本不动原件', () => {
    const layer = fullLayer()
    const copy = cloneLayer(layer)
    copy.points[0].x = 999
    copy.outline.points.push({ x: 1, y: 1 })
    expect(layer.points[0].x).toBe(150)
    expect(layer.outline.points).toHaveLength(3)
  })

  it('makeElementId 带前缀且不重复', () => {
    const a = makeElementId('pt')
    const b = makeElementId('pt')
    expect(a.startsWith('pt_')).toBe(true)
    expect(a).not.toBe(b)
  })
})

describe('规范化闸门', () => {
  it('完整图层原样通过', () => {
    const layer = fullLayer()
    const normalized = normalizeLayer(JSON.parse(JSON.stringify(layer)), 'w_test')
    expect(normalized).toEqual(layer)
  })

  it('缺省字段补默认值', () => {
    const normalized = normalizeLayer({ schemaVersion: 1 }, 'w_test')
    expect(normalized.calibration.northMode).toBe('sitting')
    expect(normalized.calibration.axisPoints).toBe('sitting')
    expect(normalized.thresholds).toEqual(DEFAULT_THRESHOLDS)
    expect(normalized.outline).toEqual({ points: [], closed: false })
    expect(normalized.archiveId).toBe('w_test')
  })

  it('读到更高版本一律拒绝', () => {
    expect(() => normalizeLayer({ schemaVersion: LUANTOU_SCHEMA_VERSION + 1 }, 'w_test')).toThrow(
      /高于本程序支持/,
    )
  })

  it('版本缺失或非法直接报错', () => {
    expect(() => normalizeLayer({}, 'w_test')).toThrow(LuanTouError)
    expect(() => normalizeLayer({ schemaVersion: 0 }, 'w_test')).toThrow(LuanTouError)
    expect(() => normalizeLayer({ schemaVersion: 1.5 }, 'w_test')).toThrow(LuanTouError)
    expect(() => normalizeLayer([], 'w_test')).toThrow(LuanTouError)
    expect(() => normalizeLayer(null, 'w_test')).toThrow(LuanTouError)
  })

  it('图元类型、坐标、id 重复一律报错', () => {
    const base = JSON.parse(JSON.stringify(fullLayer()))
    expect(() => normalizeLayer({ ...base, points: [{ id: 'p1', kind: 'door', x: 1, y: 1 }] }, 'w_test')).not.toThrow()
    expect(() => normalizeLayer({ ...base, points: [{ id: 'p1', kind: 'kitchen', x: 1, y: 1 }] }, 'w_test')).toThrow(/点位类型非法/)
    expect(() => normalizeLayer({ ...base, points: [{ id: 'p1', kind: 'door', x: '1', y: 1 }] }, 'w_test')).toThrow(/有限数字/)
    expect(() => normalizeLayer({ ...base, points: [{ id: '', kind: 'door', x: 1, y: 1 }] }, 'w_test')).toThrow(/非空字符串/)
    expect(
      () =>
        normalizeLayer(
          { ...base, points: [{ id: 'dup', kind: 'door', x: 1, y: 1 }, { id: 'dup', kind: 'bed', x: 2, y: 2 }] },
          'w_test',
        ),
    ).toThrow(/重复/)
    expect(() => normalizeLayer({ ...base, lines: [{ id: 'l1', kind: 'wall', ax: 0, ay: 0, bx: 1 }] }, 'w_test')).toThrow(/有限数字/)
    expect(() => normalizeLayer({ ...base, lines: [{ id: 'l1', kind: 'rail', ax: 0, ay: 0, bx: 1, by: 1 }] }, 'w_test')).toThrow(/线段类型非法/)
    expect(() => normalizeLayer({ ...base, outline: { points: 'x', closed: true } }, 'w_test')).toThrow(/数组/)
  })

  it('阈值越界报错，不静默截断', () => {
    const base = JSON.parse(JSON.stringify(fullLayer()))
    expect(() => normalizeLayer({ ...base, thresholds: { missingRatio: 1.2 } }, 'w_test')).toThrow(/缺角比例/)
    expect(() => normalizeLayer({ ...base, thresholds: { chuanTangAngleDeg: 0 } }, 'w_test')).toThrow(/超出范围/)
    expect(() => normalizeLayer({ ...base, thresholds: { menZaoAngleDeg: 200 } }, 'w_test')).toThrow(/超出范围/)
    expect(() => normalizeLayer({ ...base, thresholds: { missingRatio: 'half' } }, 'w_test')).toThrow(/有限数字/)
  })

  it('标定与底图：比例尺实际距离必须为正，底图必须是 data:image/', () => {
    const base = JSON.parse(JSON.stringify(fullLayer()))
    expect(() =>
      normalizeLayer({ ...base, calibration: { ...base.calibration, scale: { ax: 0, ay: 0, bx: 1, by: 1, meters: 0 } } }, 'w_test'),
    ).toThrow(/大于 0/)
    expect(() => normalizeLayer({ ...base, image: { name: 'x', width: 1, height: 1, dataUrl: 'https://example.com/a.png' } }, 'w_test')).toThrow(/data URL/)
    expect(() => normalizeLayer({ ...base, calibration: { northMode: 'guess' } }, 'w_test')).toThrow(/北向来源非法/)
  })

  it('未闭合轮廓的 closed 只能是 true/false，其余按 false', () => {
    const base = JSON.parse(JSON.stringify(fullLayer()))
    expect(normalizeLayer({ ...base, outline: { points: [], closed: 'yes' } }, 'w_test').outline.closed).toBe(false)
  })
})
