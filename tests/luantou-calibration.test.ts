import { describe, expect, it } from 'vitest'
import { metersPerPixel, northFromAxis, resolveNorth } from '@core/luantou/calibration'
import { createEmptyLayer } from '@core/luantou/model'
import type { LuanTouCalibration } from '@core/luantou/types'

function calibration(overrides: Partial<LuanTouCalibration> = {}): LuanTouCalibration {
  return { ...createEmptyLayer('w_test').calibration, ...overrides }
}

describe('由坐向线推图上真北', () => {
  it('坐向线指向坐山：真北 = 坐向线图上方位 − 坐山线度', () => {
    // 坐向线指向图下（180°），坐山线度 0（坐北）：图下就是北
    expect(northFromAxis(180, 'sitting', 0)).toBe(180)
    // 坐向线指向图下，坐山线度 90（坐东向西）：北在图右
    expect(northFromAxis(180, 'sitting', 90)).toBe(90)
    // 兼向：坐山线度 15
    expect(northFromAxis(180, 'sitting', 15)).toBe(165)
  })

  it('坐向线指向向首：真北 = 坐向线图上方位 −（坐山线度 + 180）', () => {
    // 向首指向图上（0°），坐山线度 180（坐南向北）：向首就是北
    expect(northFromAxis(0, 'facing', 180)).toBe(0)
    expect(northFromAxis(90, 'facing', 270)).toBe(0)
    expect(northFromAxis(10, 'facing', 0)).toBe(190)
  })
})

describe('北向解析', () => {
  it('坐向读数模式：北向随工作台坐山线度变化', () => {
    const first = resolveNorth(calibration({ axisDeg: 180, axisPoints: 'sitting' }), 0)
    expect(first.northDeg).toBe(180)
    expect(first.mode).toBe('sitting')
    expect(first.deltaDeg).toBe(0)
    expect(first.note).toContain('由图上坐向线')
    expect(first.note).toContain('改罗盘页或择日页的坐山线度后，本图层北向随之变化')

    const second = resolveNorth(calibration({ axisDeg: 180, axisPoints: 'sitting' }), 20)
    expect(second.northDeg).toBe(160)
  })

  it('手动模式：给出与按坐向读数推得值的差，且说明不随罗盘读数自动变化', () => {
    const resolved = resolveNorth(
      calibration({ northMode: 'manual', northDeg: 12, axisDeg: 180, axisPoints: 'sitting' }),
      0,
    )
    expect(resolved.northDeg).toBe(12)
    expect(resolved.mode).toBe('manual')
    expect(resolved.fromSittingDeg).toBe(180)
    expect(resolved.deltaDeg).toBe(-168)
    expect(resolved.note).toContain('手动指定')
    expect(resolved.note).toContain('相差 -168.0°')
    expect(resolved.note).toContain('不会随罗盘页读数自动变化')
  })

  it('手动模式但未标坐向线：仍给北向，对照值为空', () => {
    const resolved = resolveNorth(calibration({ northMode: 'manual', northDeg: 350 }), 180)
    expect(resolved.northDeg).toBe(350)
    expect(resolved.fromSittingDeg).toBeNull()
    expect(resolved.deltaDeg).toBeNull()
    expect(resolved.note).toContain('无法与坐向读数对照')
  })

  it('未标定：坐向模式缺坐向线、坐山线度非法时都不编北向', () => {
    const noAxis = resolveNorth(calibration(), 180)
    expect(noAxis.northDeg).toBeNull()
    expect(noAxis.mode).toBeNull()
    expect(noAxis.note).toContain('北向未标定')

    const badSitting = resolveNorth(calibration({ axisDeg: 180 }), Number.NaN)
    expect(badSitting.northDeg).toBeNull()

    const manualWithoutValue = resolveNorth(calibration({ northMode: 'manual' }), 180)
    expect(manualWithoutValue.northDeg).toBeNull()
  })
})

describe('比例尺', () => {
  it('两点标定：米 / 像素', () => {
    expect(metersPerPixel({ ax: 0, ay: 0, bx: 100, by: 0, meters: 2 })).toBeCloseTo(0.02, 12)
    expect(metersPerPixel({ ax: 0, ay: 0, bx: 3, by: 4, meters: 1 })).toBeCloseTo(0.2, 12)
  })

  it('未标定、两端重合、距离非正一律按未标定处理', () => {
    expect(metersPerPixel(null)).toBeNull()
    expect(metersPerPixel({ ax: 5, ay: 5, bx: 5, by: 5, meters: 2 })).toBeNull()
    expect(metersPerPixel({ ax: 0, ay: 0, bx: 100, by: 0, meters: 0 })).toBeNull()
    expect(metersPerPixel({ ax: 0, ay: 0, bx: 100, by: 0, meters: -1 })).toBeNull()
  })
})
