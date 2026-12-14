/**
 * 择日可解释性批次（A1 + A2 + A4）的回归锁。
 *
 * A1：逐日排除记录与计数对账、分片与整窗等价；
 * A4：三档在全窗合格候选池上分档（不是展示子集）、并列决胜确定、不足 3 天不凑数。
 */
import { describe, expect, it } from 'vitest'
import { buildZeRi, mergeZeRiResults } from '@core/engines/zeri'
import { TIER_RULE, buildTiers, rankCandidates } from '@core/engines/tiers'
import { addDays } from '@core/utils/date'
import type { SchoolConflict, SchoolResult } from '@core/zeri/types'
import type { ZeRiExcludedDay, ZeRiItem, ZeRiQuery } from '@core/types'

const QUERY: ZeRiQuery = {
  startDate: '2026-03-01',
  daysCount: 60,
  category: 'YANG_RUZHAI',
  mountShan: '午',
  familyBirths: [{ date: '1990-06-15', gender: 'M' }],
  eventYear: 2026,
  maxResults: 20,
}

function favorable(): SchoolResult {
  return { status: 'FULL', tendency: 'favorable' } as unknown as SchoolResult
}

function conflict(): SchoolConflict {
  return { schools: ['SAN_HE', 'DONG_GONG'], issue: '占位', ruleIds: [] } as unknown as SchoolConflict
}

function item(solar: string, over: Partial<ZeRiItem> = {}): ZeRiItem {
  return {
    solarDate: solar,
    huangDao: true,
    matchedYi: ['入宅'],
    score: 0,
    schools: [],
    conflicts: [],
    dashaWarnings: [],
    ...over,
  } as unknown as ZeRiItem
}

function dayKey(day: ZeRiExcludedDay): string {
  return `${day.solarDate}|${day.stage}|${day.reasons.join('；')}`
}

function hitRule(day: ZeRiExcludedDay, name: string): boolean {
  return day.reasons.some((reason) => reason === name || reason.startsWith(`${name}：`))
}

describe('A1：逐日排除记录与计数对账', () => {
  const result = buildZeRi(QUERY)

  it('scanned = rejected + unmatched + eligible；逐日记录条数 = rejected + unmatched 且日期唯一', () => {
    expect(result.rejected + result.unmatched + result.eligible).toBe(result.scanned)
    expect(result.excludedDays).toHaveLength(result.rejected + result.unmatched)
    expect(new Set(result.excludedDays.map((day) => day.solarDate)).size).toBe(
      result.excludedDays.length,
    )
    expect(result.pool).toHaveLength(result.eligible)
  })

  it('逐日记录的阶段划分与两个计数器一致', () => {
    expect(result.excludedDays.filter((day) => day.stage === 'DASHA')).toHaveLength(result.rejected)
    expect(result.excludedDays.filter((day) => day.stage === 'EXTRA')).toHaveLength(result.unmatched)
  })

  it('附加条件计数器口径不变：三项之和恒等于 unmatched（每日本身只记一次）', () => {
    expect(
      result.excludedByAlmanac + result.excludedByHuangDao + result.excludedByXiu,
    ).toBe(result.unmatched)
  })

  it('聚合 rejections 的口径不变：每条规则的天数 = 逐日记录中命中该规则的天数', () => {
    expect(result.rejections.length).toBeGreaterThan(0)
    for (const rejection of result.rejections) {
      const days = result.excludedDays.filter(
        (day) => day.stage === 'DASHA' && hitRule(day, rejection.name),
      )
      expect(days, `规则「${rejection.name}」的聚合天数与逐日记录不一致`).toHaveLength(
        rejection.count,
      )
    }
  })

  it('每条记录都带日期、星期、干支与至少一条原因', () => {
    for (const day of result.excludedDays) {
      expect(day.solarDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(day.weekDay).toContain('星期')
      expect(day.ganZhi).toHaveLength(2)
      expect(day.reasons.length).toBeGreaterThan(0)
    }
  })

  it('附加条件命中多项时全部列出，不只留第一条', () => {
    const strict = buildZeRi({ ...QUERY, daysCount: 90, onlyHuangDao: true, avoidXiuXiong: true })
    const multi = strict.excludedDays.filter(
      (day) => day.stage === 'EXTRA' && day.reasons.length > 1,
    )
    expect(multi.length, '开启黄道与宿吉两个附加条件后应出现同日命中多项的日子').toBeGreaterThan(0)
  })
})

describe('A1：分片与整窗等价', () => {
  it('同一查询分片合并后，逐日排除集合、计数与三档都与整窗一致', () => {
    const whole = buildZeRi({ ...QUERY, daysCount: 60 })
    const parts = [0, 15, 30, 45].map((offset) =>
      buildZeRi({
        ...QUERY,
        startDate: addDays(QUERY.startDate, offset),
        daysCount: 15,
      }),
    )
    const merged = mergeZeRiResults(parts, {
      displayLimit: 20,
      startDate: QUERY.startDate,
      daysCount: 60,
      category: QUERY.category,
    })

    expect(merged.scanned).toBe(whole.scanned)
    expect(merged.rejected).toBe(whole.rejected)
    expect(merged.unmatched).toBe(whole.unmatched)
    expect(merged.eligible).toBe(whole.eligible)
    expect(merged.excludedDays.map(dayKey).sort()).toEqual(whole.excludedDays.map(dayKey).sort())
    expect(merged.tiers.map((tier) => tier.item.solarDate)).toEqual(
      whole.tiers.map((tier) => tier.item.solarDate),
    )
  })
})

describe('A4：三档在全窗合格候选池上分档', () => {
  it('最优日在展示截断之外时仍入首选', () => {
    const pool = [
      item('2026-03-01', { score: 1 }),
      item('2026-03-02', { score: 2 }),
      item('2026-03-03', { score: 5 }),
    ]
    const shown = pool.slice(0, 2)
    const { tiers } = buildTiers(pool)
    expect(shown.some((entry) => entry.solarDate === '2026-03-03')).toBe(false)
    expect(tiers[0].label).toBe('首选')
    expect(tiers[0].item.solarDate).toBe('2026-03-03')
  })

  it('引擎结果的三档来自全池：maxResults 截断不影响首选', () => {
    const full = buildZeRi({ ...QUERY, daysCount: 90, maxResults: 60 })
    const narrow = buildZeRi({ ...QUERY, daysCount: 90, maxResults: 1 })
    expect(full.pool.length).toBeGreaterThan(1)
    expect(narrow.items).toHaveLength(1)
    expect(narrow.tiers[0].item.solarDate).toBe(rankCandidates(full.pool)[0].solarDate)
    // 三档日子只可能来自合格候选池，不可能来自排除日
    const excluded = new Set(narrow.excludedDays.map((day) => day.solarDate))
    for (const tier of narrow.tiers) {
      expect(excluded.has(tier.item.solarDate)).toBe(false)
      expect(narrow.pool.some((entry) => entry.solarDate === tier.item.solarDate)).toBe(true)
    }
  })

  it('并列决胜：条件分 → 同向数 → 分歧与降级提示数 → 日期', () => {
    // 条件分并列，同向数多者先
    const a = item('2026-03-05', { score: 3, schools: [favorable(), favorable()] })
    const b = item('2026-03-01', { score: 3, schools: [favorable()] })
    expect(rankCandidates([b, a]).map((entry) => entry.solarDate)).toEqual([
      '2026-03-05',
      '2026-03-01',
    ])

    // 条件分与同向数并列，分歧与降级提示少者先
    const c = item('2026-03-02', { score: 3, schools: [favorable()], conflicts: [conflict()] })
    const d = item('2026-03-09', { score: 3, schools: [favorable()] })
    expect(rankCandidates([c, d]).map((entry) => entry.solarDate)).toEqual([
      '2026-03-09',
      '2026-03-02',
    ])

    // 全部并列，日期早者先
    const e = item('2026-03-07', { score: 3 })
    const f = item('2026-03-03', { score: 3 })
    expect(rankCandidates([e, f]).map((entry) => entry.solarDate)).toEqual([
      '2026-03-03',
      '2026-03-07',
    ])
  })

  it('合格候选不足 3 天时只出实际档数并说明原因，不凑数', () => {
    const one = buildTiers([item('2026-03-01', { score: 2 })])
    expect(one.tiers.map((tier) => tier.label)).toEqual(['首选'])
    expect(one.note).toContain('本窗仅 1 天合格')

    const two = buildTiers([item('2026-03-01'), item('2026-03-02')])
    expect(two.tiers).toHaveLength(2)
    expect(two.note).toContain('本窗仅 2 天合格')

    const none = buildTiers([])
    expect(none.tiers).toHaveLength(0)
    expect(none.note).toContain('三档为空')
  })

  it('理由由已有字段拼装：写出分歧与降级提示，不报喜不报忧', () => {
    const { tiers } = buildTiers([
      item('2026-03-01', {
        score: 4,
        conflicts: [conflict()],
        dashaWarnings: ['受死'],
      }),
      item('2026-03-02', { score: 2, huangDao: false }),
    ])
    expect(tiers[0].reason).toContain('1 处流派分歧')
    expect(tiers[0].reason).toContain('1 项降级提示')
    expect(tiers[0].gap).toBe('')
    // 次选必须写清差在哪
    expect(tiers[1].gap).toContain('条件分低 2')
    expect(tiers[1].gap).toContain('非黄道')
    // 不得出现裁决词
    for (const tier of tiers) {
      expect(tier.reason).not.toContain('最吉')
      expect(tier.reason).not.toContain('最佳')
      expect(tier.reason).not.toContain('100%')
    }
  })

  it('排序规则原文随结果下发，界面据此明示', () => {
    const result = buildZeRi({ ...QUERY, daysCount: 30 })
    expect(result.tierRule).toBe(TIER_RULE)
    expect(result.tierRule).toContain('条件分降序')
    expect(result.tierRule).toContain('已完整计算的派中同向数降序')
    expect(result.tierRule).toContain('日期升序')
  })
})
