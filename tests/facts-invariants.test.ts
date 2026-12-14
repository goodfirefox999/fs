import { describe, expect, it } from 'vitest'
import { buildFacts } from '@core/zeri/facts'
import { monthBranchForDate, yearGanZhiForDate, addDays } from '@core/utils/date'

/**
 * 排盘事实层的内部一致性不变式。
 *
 * 背景：2026-12-14 实测发现 `pillars.month` 用 lunar 的「交节时刻」口径
 * （getMonthInGanZhiExact），而全引擎的 `monthBranch` 用「交节当日」口径
 * （monthBranchForDate），导致 2026–2030 共 60 天（每年 12 个交节日）
 * 三合/正五行/斗首用旧月柱、建除/月破/三煞用新月支。
 *
 * 这类缺陷 307 个既有测试一个都没抓到，因为它们只钉住单点值、且 pack 测试用手工 stub。
 * 本文件锁死「同一个 facts 对象内部各字段必须自洽」。
 */
describe('排盘事实层不变式', () => {
  it('月柱地支必须等于月支（交节当日口径）', () => {
    const mismatches: string[] = []
    for (let year = 2020; year <= 2040; year += 1) {
      for (let offset = 0; offset < 366; offset += 1) {
        const date = addDays(`${year}-01-01`, offset)
        if (!date.startsWith(String(year))) continue
        const facts = buildFacts(date)
        if (facts.pillars.month.branch !== facts.monthBranch) {
          mismatches.push(
            `${date} 月柱=${facts.pillars.month.ganZhi} 月支=${facts.monthBranch}`,
          )
        }
      }
    }
    expect(mismatches.slice(0, 10)).toEqual([])
  })

  it('年柱地支必须等于立春换年口径', () => {
    const mismatches: string[] = []
    for (let year = 2020; year <= 2040; year += 1) {
      for (let offset = 0; offset < 366; offset += 1) {
        const date = addDays(`${year}-01-01`, offset)
        if (!date.startsWith(String(year))) continue
        const facts = buildFacts(date)
        const expected = yearGanZhiForDate(date)
        if (facts.pillars.year.ganZhi !== expected) {
          mismatches.push(`${date} 年柱=${facts.pillars.year.ganZhi} 期望=${expected}`)
        }
      }
    }
    expect(mismatches.slice(0, 10)).toEqual([])
  })

  it('月支必须等于 monthBranchForDate（防止未来改口径时静默漂移）', () => {
    for (const date of ['2026-02-03', '2026-02-04', '2027-02-04', '2026-12-22']) {
      const facts = buildFacts(date)
      expect(facts.monthBranch, date).toBe(monthBranchForDate(date))
      expect(facts.monthIndex, date).toBeGreaterThanOrEqual(1)
      expect(facts.monthIndex, date).toBeLessThanOrEqual(12)
    }
  })

  it('交节当日与前一日的月柱必须不同（口径回归护栏）', () => {
    // 立春 2027-02-04 09:46 交节：按「交节当日」口径，02-03 属丑月、02-04 属寅月
    const before = buildFacts('2027-02-03')
    const onTerm = buildFacts('2027-02-04')
    expect(before.pillars.month.branch).toBe('丑')
    expect(onTerm.pillars.month.branch).toBe('寅')
  })
})
