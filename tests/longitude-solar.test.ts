/**
 * 经度与真太阳时接入批次的回归锁。
 *
 * 钉住：经度校验、offset 口径（地方平时修正 + 均时差，只此一处）、
 * 吉时区间与跨日标注、留空经度时判定与现状逐字段一致。
 */
import { describe, expect, it } from 'vitest'
import { buildZeRi } from '@core/engines/zeri'
import { sunMountainHit } from '@core/zeri/packs/tianxing'
import {
  LONGITUDE_MAX,
  LONGITUDE_MIN,
  contextFor,
  luckyHourDetailsOf,
  luckyHourText,
  parseLongitude,
  trueSolarMinutes,
  type DayFacts,
} from '@core/zeri/facts'
import { solarLongitude } from '@core/astro/solar'
import type { ZeRiQuery } from '@core/types'

const DATE = '2026-03-01'

function fakeFacts(luckyHours: string[]): DayFacts {
  return { date: DATE, luckyHours } as unknown as DayFacts
}

/** 天星太阳视黄经：直接走 sunMountainHit，不受该日是否被前置大煞排除影响。 */
function sunLongitudeOf(longitudeDeg: number | null): number | undefined {
  const ctx = contextFor({
    category: 'YANG_RUZHAI',
    mountShan: '午',
    eventYear: 2026,
    longitudeDeg,
  })
  return sunMountainHit(DATE, ctx)?.sunLongitude
}

const BASE: ZeRiQuery = {
  startDate: DATE,
  daysCount: 60,
  category: 'YANG_RUZHAI',
  mountShan: '午',
  familyBirths: [{ date: '1990-06-15', gender: 'M' }],
  eventYear: 2026,
  maxResults: 20,
}

describe('经度校验', () => {
  it('留空＝未提供', () => {
    expect(parseLongitude('')).toEqual({ ok: true, value: null })
    expect(parseLongitude('   ')).toEqual({ ok: true, value: null })
  })

  it('范围内保留一位小数', () => {
    expect(parseLongitude('104.1')).toEqual({ ok: true, value: 104.1 })
    expect(parseLongitude('104.123')).toEqual({ ok: true, value: 104.1 })
    expect(parseLongitude('120')).toEqual({ ok: true, value: 120 })
    expect(parseLongitude(String(LONGITUDE_MIN))).toEqual({ ok: true, value: LONGITUDE_MIN })
    expect(parseLongitude(String(LONGITUDE_MAX))).toEqual({ ok: true, value: LONGITUDE_MAX })
  })

  it('超范围与非数字一律报错，不截断', () => {
    for (const text of ['69.9', '140.1', '-104', 'abc', '104.1.2', '1e2']) {
      const parsed = parseLongitude(text)
      expect(parsed.ok, `${text} 应被拒绝`).toBe(false)
      if (!parsed.ok) expect(parsed.error).toBeTruthy()
    }
    expect(LONGITUDE_MIN).toBe(70)
    expect(LONGITUDE_MAX).toBe(140)
  })
})

describe('offset 与吉时区间 fixture', () => {
  it('成都 104.1：offset ＝ 地方平时修正 ＋ 均时差（只此一处算法）', () => {
    const { offset } = trueSolarMinutes(0, 104.1, DATE)
    const eot = solarLongitude(DATE).equationOfTimeMinutes
    expect(offset).toBeCloseTo((104.1 - 120) * 4 + eot, 10)
    expect(offset).toBeCloseTo(-75.9776, 4)
  })

  it('成都：午时不跨日、亥时跨午夜、子时整体落到次日', () => {
    const [zi, wu, hai] = luckyHourDetailsOf(fakeFacts(['子时', '午时', '亥时']), 104.1)
    expect(zi.trueSolarRange).toBe('23:00–次日 01:00')
    expect(zi.clockStart).toBe('00:16')
    expect(zi.clockEnd).toBe('02:16')
    expect(zi.startDayShift).toBe(1)
    expect(zi.endDayShift).toBe(1)

    expect(wu.trueSolarRange).toBe('11:00–13:00')
    expect(wu.clockStart).toBe('12:16')
    expect(wu.clockEnd).toBe('14:16')
    expect(wu.startDayShift).toBe(0)
    expect(wu.endDayShift).toBe(0)

    expect(hai.clockStart).toBe('22:16')
    expect(hai.clockEnd).toBe('00:16')
    expect(hai.startDayShift).toBe(0)
    expect(hai.endDayShift).toBe(1)
  })

  it('乌鲁木齐 87.6：西移量级更大，子时同样整体落到次日', () => {
    const { offset } = trueSolarMinutes(0, 87.6, DATE)
    expect(offset).toBeCloseTo(-141.9776, 4)
    const [zi, wu] = luckyHourDetailsOf(fakeFacts(['子时', '午时']), 87.6)
    expect(zi.clockStart).toBe('01:22')
    expect(zi.clockEnd).toBe('03:22')
    expect(zi.startDayShift).toBe(1)
    expect(wu.clockStart).toBe('13:22')
    expect(wu.clockEnd).toBe('15:22')
    expect(wu.startDayShift).toBe(0)
  })

  it('文案形态：北京时间约 HH:MM–HH:MM；跨日带日期偏移，不出现结束早于开始的裸区间', () => {
    const text = luckyHourText(luckyHourDetailsOf(fakeFacts(['子时', '午时', '亥时']), 104.1))
    expect(text).toContain('午时（北京时间约 12:16–14:16）')
    expect(text).toContain('子时（北京时间约 次日 00:16–02:16）')
    expect(text).toContain('亥时（北京时间约 22:16–次日 00:16）')
  })

  it('未填经度：只显示时支并注明未换算，不得冒充当地时间', () => {
    const details = luckyHourDetailsOf(fakeFacts(['子时', '午时']), null)
    expect(details.every((detail) => !detail.converted)).toBe(true)
    expect(details.every((detail) => detail.clockStart === null && detail.clockEnd === null)).toBe(true)
    expect(luckyHourText(details)).toBe(
      '子时（未填经度，未换算钟表时间）；午时（未填经度，未换算钟表时间）',
    )
  })

  it('空吉时列表写未注', () => {
    expect(luckyHourText([])).toBe('未注')
  })
})

describe('留空经度：判定不变回归', () => {
  it('缺省与显式 null 的结果逐字段一致', () => {
    const implicit = buildZeRi(BASE)
    const explicit = buildZeRi({ ...BASE, longitudeDeg: null })
    expect(JSON.stringify(explicit)).toBe(JSON.stringify(implicit))
  })

  it('留空时吉时明细一律未换算', () => {
    const result = buildZeRi(BASE)
    expect(result.pool.length).toBeGreaterThan(0)
    for (const item of result.pool) {
      expect(item.luckyHourDetails.every((detail) => !detail.converted)).toBe(true)
    }
  })

  it('留空＝天星仍按东经 120°（与显式 120° 完全一致）', () => {
    expect(sunLongitudeOf(null)).toBe(sunLongitudeOf(120))
  })

  it('填成都经度后太阳视黄经与留空不同（纠正静默默认值）', () => {
    expect(sunLongitudeOf(104.1)).not.toBe(sunLongitudeOf(null))
  })
})
