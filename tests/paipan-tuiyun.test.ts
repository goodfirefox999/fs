/**
 * 推运（B5）核心口径回归锁。
 *
 * 钉住：推运日期取所选月 15 日、元运跟立春（2023/2024 立春前后）、
 * 跨年流月边界、流年/太岁/岁破/三煞随所选年份联动、非法选择一律报错。
 */
import { describe, expect, it } from 'vitest'
import {
  PERIOD_NOTE_PREFIX,
  TUIYUN_DAY,
  TuiYunError,
  normalizeTuiYun,
  tuiYunBanner,
  tuiYunDate,
  tuiYunInput,
  tuiYunPeriodNote,
} from '@core/paipan/tuiyun'
import { buildPaipanChart } from '@core/paipan'
import { annualInfo, monthlyForDate } from '@core/engines/feixing'
import { periodForDate, periodFromYear, periodSourceNote } from '@core/engines/xuankong'

describe('推运日期与校验', () => {
  it('选了月份取该月 15 日；未选月份返回 null', () => {
    expect(tuiYunDate({ active: true, year: 2024, month: 2 })).toBe(`2024-02-${TUIYUN_DAY}`)
    expect(tuiYunDate({ active: true, year: 2024, month: 12 })).toBe('2024-12-15')
    expect(tuiYunDate({ active: true, year: 2024, month: null })).toBeNull()
  })

  it('非法年份、月份与开关一律报错，不静默取整', () => {
    expect(() => normalizeTuiYun({ active: true, year: 2024, month: 13 })).toThrow(/推运月份非法/)
    expect(() => normalizeTuiYun({ active: true, year: 2024, month: 0 })).toThrow(TuiYunError)
    expect(() => normalizeTuiYun({ active: true, year: 2024.5, month: 1 })).toThrow(/推运年份非法/)
    expect(() => normalizeTuiYun({ active: true, year: 1800, month: 1 })).toThrow(/超出/)
    expect(() => normalizeTuiYun({ active: 'yes', year: 2024, month: 1 })).toThrow(/布尔值/)
    expect(() => normalizeTuiYun(null)).toThrow(/必须是对象/)
  })

  it('交给盘面的输入：年份与推运日期', () => {
    expect(tuiYunInput({ active: true, year: 2027, month: 3 })).toEqual({
      year: 2027,
      asOfDate: '2027-03-15',
    })
    expect(tuiYunInput({ active: true, year: 2027, month: null })).toEqual({
      year: 2027,
      asOfDate: null,
    })
  })
})

describe('跨运年：元运跟立春', () => {
  it('2024 年 1 月（立春前）仍是八运，2 月起九运', () => {
    expect(periodForDate('2024-01-15')).toBe(8)
    expect(periodForDate('2024-02-15')).toBe(9)
    expect(periodForDate('2023-12-15')).toBe(8)
  })

  it('推运盘面的元运随所选年月按立春归属切换', () => {
    const jan = buildPaipanChart({ sittingDeg: 0, ...tuiYunInput({ active: true, year: 2024, month: 1 }) })
    const feb = buildPaipanChart({ sittingDeg: 0, ...tuiYunInput({ active: true, year: 2024, month: 2 }) })
    expect(jan.period).toBe(8)
    expect(feb.period).toBe(9)
    // 年盘与元运同按立春归属年：2024 年 1 月归 2023 癸卯年，2 月归 2024 甲辰年
    expect(jan.annual.year).toBe(2023)
    expect(jan.annual.yearGanZhi).toBe('癸卯')
    expect(jan.annual.centerStar).toBe(4)
    expect(jan.annual.sanShaDirection).toBe('西（申酉戌）')
    expect(feb.annual.year).toBe(2024)
    expect(feb.annual.yearGanZhi).toBe('甲辰')
    expect(feb.annual.centerStar).toBe(3)
    expect(jan.chart.palaces.map((p) => p.yun)).not.toEqual(feb.chart.palaces.map((p) => p.yun))
  })

  it('未选月份时按年号取运，并在说明里写明未做立春归属', () => {
    const chart = buildPaipanChart({
      sittingDeg: 0,
      ...tuiYunInput({ active: true, year: 2024, month: null }),
    })
    expect(chart.period).toBe(periodFromYear(2024))
    expect(chart.monthly).toBeUndefined()
    expect(tuiYunPeriodNote({ active: true, year: 2024, month: null }, 2026)).toContain('未做立春归属')
  })
})

describe('跨年流月边界', () => {
  it('2024 年 1 月是癸卯年丑月；2024 年 12 月是甲辰年子月；2025 年 1 月是甲辰年丑月', () => {
    const jan2024 = monthlyForDate(tuiYunDate({ active: true, year: 2024, month: 1 })!)
    const dec2024 = monthlyForDate(tuiYunDate({ active: true, year: 2024, month: 12 })!)
    const jan2025 = monthlyForDate(tuiYunDate({ active: true, year: 2025, month: 1 })!)
    expect(jan2024.monthIndex).toBe(12)
    expect(jan2024.monthGanZhi).toBe('乙丑')
    expect(dec2024.monthIndex).toBe(11)
    expect(dec2024.monthGanZhi).toBe('丙子')
    expect(jan2025.monthIndex).toBe(12)
    expect(jan2025.monthGanZhi).toBe('丁丑')
  })

  it('推运盘面的流月层随所选月份联动', () => {
    const jan = buildPaipanChart({ sittingDeg: 0, ...tuiYunInput({ active: true, year: 2024, month: 1 }) })
    const dec = buildPaipanChart({ sittingDeg: 0, ...tuiYunInput({ active: true, year: 2024, month: 12 }) })
    for (const palace of jan.chart.palaces) {
      expect(palace.monthly).toBe(jan.monthly!.chart.byPalace[palace.palace])
    }
    expect(jan.chart.palaces.map((p) => p.monthly)).not.toEqual(dec.chart.palaces.map((p) => p.monthly))
  })
})

describe('流年联动：太岁 / 岁破 / 三煞', () => {
  it('换推运年份后年星、太岁、岁破、三煞随之改变', () => {
    const a = annualInfo(2024)
    const b = annualInfo(2025)
    expect(a.yearGanZhi).toBe('甲辰')
    expect(b.yearGanZhi).toBe('乙巳')
    expect(a.taiSui).toBe('辰')
    expect(b.taiSui).toBe('巳')
    expect(a.suiPo).not.toBe(b.suiPo)
    expect(a.sanShaDirection).not.toBe(b.sanShaDirection)
    expect(a.centerStar).not.toBe(b.centerStar)
  })

  it('推运盘面的流年层取所选年份', () => {
    const chart = buildPaipanChart({
      sittingDeg: 0,
      ...tuiYunInput({ active: true, year: 2027, month: 6 }),
    })
    expect(chart.annual.year).toBe(2027)
    expect(chart.annual.yearGanZhi).toBe(annualInfo(2027).yearGanZhi)
    expect(chart.chart.palaces[0].annual).toBe(annualInfo(2027).chart.byPalace[chart.chart.palaces[0].palace])
  })
})

describe('明示：推运年份与档案用事年份', () => {
  it('横幅与说明都写清档案用事年份没变', () => {
    const banner = tuiYunBanner({ active: true, year: 2027, month: 3 }, 2026)
    expect(banner).toContain('推运中')
    expect(banner).toContain('2027 年 3 月')
    expect(banner).toContain('档案用事年份仍是 2026 年')
    expect(banner).toContain('退出推运即恢复')

    const note = tuiYunPeriodNote({ active: true, year: 2027, month: 3 }, 2026)
    expect(note.startsWith(PERIOD_NOTE_PREFIX)).toBe(true)
    expect(note).toContain('2027-03-15')
    expect(note).toContain('立春归属年')
    expect(note).toContain('档案用事年份为 2026 年')
  })

  it('引擎那行元运来源的前缀与推运说明对得上，替换时不会漏', () => {
    expect(periodSourceNote(2026, '2026-03-01').startsWith(PERIOD_NOTE_PREFIX)).toBe(true)
    expect(periodSourceNote(2026, null).startsWith(PERIOD_NOTE_PREFIX)).toBe(true)
  })
})
