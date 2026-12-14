import { describe, expect, it } from 'vitest'
import { buildPaipanReport } from '@core/paipan'
import { paipanSourceOf } from '@core/paipan/sources'
import { buildXuanKong, periodFromYear } from '@core/engines/xuankong'
import { detectXuanKongPatterns } from '@core/engines/xuankongPatterns'

const BASE = {
  mountShan: '子',
  sittingDeg: 0,
  year: 2026,
  members: [{ relation: '主命1', birth: { date: '1975-06-01', gender: 'M' as const } }],
  deceased: [{ label: '先父', birth: { date: '1938-04-12', gender: 'M' as const } }],
}

describe('排盘四派并列', () => {
  it('始终返回四张卡片，顺序固定', () => {
    const report = buildPaipanReport(BASE)
    expect(report.schools.map((school) => school.school)).toEqual([
      'BA_ZHAI',
      'XUAN_KONG',
      'FEI_XING',
      'XIAN_MING',
    ])
  })

  it('缺数据时仍出卡片，但标 PARTIAL 并说明原因', () => {
    const report = buildPaipanReport({ mountShan: '子', sittingDeg: 0, year: 2026 })
    expect(report.schools).toHaveLength(4)

    const baZhai = report.schools.find((school) => school.school === 'BA_ZHAI')!
    expect(baZhai.status).toBe('PARTIAL')
    expect(baZhai.partialReason).toContain('出生日期')

    const xianMing = report.schools.find((school) => school.school === 'XIAN_MING')!
    expect(xianMing.status).toBe('PARTIAL')
    expect(xianMing.partialReason).toContain('仙命')

    expect(report.dataGaps.length).toBe(2)
    expect(report.dataGaps.join()).toContain('八宅')
    expect(report.dataGaps.join()).toContain('仙命')
  })

  it('紫白只出事实，不给倾向', () => {
    const report = buildPaipanReport(BASE)
    const feiXing = report.schools.find((school) => school.school === 'FEI_XING')!
    expect(feiXing.tendency).toBe('neutral')
    const ids = feiXing.subRules.map((rule) => rule.ruleId)
    expect(ids).toContain('FX_CENTER')
    expect(ids).toContain('FX_TAISUI')
    expect(ids).toContain('FX_SUIPO')
    expect(ids).toContain('FX_SANSHA')
  })

  it('玄空按用事年份取元运', () => {
    const report = buildPaipanReport(BASE)
    const xuanKong = report.schools.find((school) => school.school === 'XUAN_KONG')!
    expect(xuanKong.extras?.period).toBe(periodFromYear(2026))
    expect(xuanKong.subRules.map((rule) => rule.ruleId)).toContain('XK_PATTERN')
  })

  it('八宅给出成员数与同组数，多成员不同组时列冲突', () => {
    const report = buildPaipanReport({
      ...BASE,
      members: [
        { relation: '主命1', birth: { date: '1975-06-01', gender: 'M' as const } },
        { relation: '主命2', birth: { date: '1980-03-15', gender: 'F' as const } },
      ],
    })
    const baZhai = report.schools.find((school) => school.school === 'BA_ZHAI')!
    expect(baZhai.extras?.totalMembers).toBe(2)
    // 同组数应在 0..2 之间；若恰为 1，必须给出冲突说明
    const matched = Number(baZhai.extras?.matchedMembers)
    expect(matched).toBeGreaterThanOrEqual(0)
    expect(matched).toBeLessThanOrEqual(2)
    if (matched === 1) {
      expect(baZhai.conflictFlags.length).toBeGreaterThan(0)
    }
  })

  it('仙命无数据时倾向为 insufficient_data', () => {
    const report = buildPaipanReport({ ...BASE, deceased: [] })
    const xianMing = report.schools.find((school) => school.school === 'XIAN_MING')!
    expect(xianMing.tendency).toBe('insufficient_data')
  })
})

describe('玄空格局判定层接入排盘', () => {
  const SCOPE_IDS = ['XK_PATTERN_ZHENG_LING', 'XK_PATTERN_SCOPE']

  function patternRules() {
    const report = buildPaipanReport(BASE)
    const xuanKong = report.schools.find((school) => school.school === 'XUAN_KONG')!
    return {
      xuanKong,
      hits: xuanKong.subRules.filter(
        (rule) => rule.ruleId.startsWith('XK_PATTERN_') && !SCOPE_IDS.includes(rule.ruleId),
      ),
    }
  }

  it('玄空卡片带格局条目、正零神与清单口径，且四局条目原样保留', () => {
    const { xuanKong, hits } = patternRules()
    const ids = xuanKong.subRules.map((rule) => rule.ruleId)
    expect(ids).toContain('XK_PATTERN')
    expect(ids).toContain('XK_PATTERN_ZHENG_LING')
    expect(ids).toContain('XK_PATTERN_SCOPE')
    expect(hits.length).toBeGreaterThan(0)
    expect(xuanKong.extras?.patternHits).toBe(hits.length)
  })

  it('每条格局条目带命中宫位/星、依据、证据等级与核对状态', () => {
    for (const rule of patternRules().hits) {
      expect(rule.verdict, `${rule.ruleId} 缺命中宫位/星`).toBeTruthy()
      expect(rule.reasons.length, `${rule.ruleId} 缺依据`).toBeGreaterThan(0)
      expect(rule.source.evidence).toBe('computed')
      expect(rule.verification).toBe('unverified')
      expect(rule.needsHumanReview).toBe(false)
    }
  })

  it('与小程序报告页同源：条目名称与判定函数输出逐条一致', () => {
    const chart = buildXuanKong({ period: periodFromYear(BASE.year), sittingDeg: BASE.sittingDeg })
    const direct = detectXuanKongPatterns(chart)
    expect(patternRules().hits.map((rule) => rule.name)).toEqual(direct.hits.map((hit) => hit.name))
  })

  it('呈现分层：单宫伏吟／反吟标为次级区，其余为主要条目', () => {
    const { hits } = patternRules()
    const secondary = hits.filter((rule) => rule.tier === 'SECONDARY')
    const primary = hits.filter((rule) => rule.tier !== 'SECONDARY')
    expect(secondary.length).toBeGreaterThan(0)
    expect(secondary.every((rule) => rule.name.startsWith('单宫'))).toBe(true)
    expect(primary.every((rule) => !rule.name.startsWith('单宫'))).toBe(true)
  })

  it('城门条目带口径限制句，且清单口径行同步已实现清单', () => {
    const { hits, xuanKong } = patternRules()
    const chengMen = hits.filter((rule) => rule.ruleId.startsWith('XK_PATTERN_CHENG_MEN_'))
    for (const rule of chengMen) {
      expect(rule.reasons.join()).toContain('须结合实地门路、水口与来去水核实')
      expect(rule.reasons.join()).toContain('不判定城门是否已开或已用')
    }
    const scope = xuanKong.subRules.find((rule) => rule.ruleId === 'XK_PATTERN_SCOPE')!
    expect(scope.reasons[0]).toContain('城门（正／副，旺星到位）')
    expect(scope.reasons[1]).toContain('假城门')
  })
})

describe('排盘出处纪律', () => {
  it('每条子规则的出处都来自登记表，且写了流派分歧', () => {
    const report = buildPaipanReport(BASE)
    for (const school of report.schools) {
      for (const rule of school.subRules) {
        expect(rule.source.id, `${school.school}/${rule.ruleId} 缺 source.id`).toBeTruthy()
        expect(rule.source.title, `${school.school}/${rule.ruleId} 缺 source.title`).toBeTruthy()
        expect(
          rule.source.lineageNote,
          `${school.school}/${rule.ruleId} 未写 lineageNote（必须说明该派主张与事实的边界）`,
        ).toBeTruthy()
      }
    }
  })

  it('未登记的出处 key 直接抛错，不静默返回空', () => {
    expect(() => paipanSourceOf('NOT_REGISTERED')).toThrow(/排盘出处/)
  })

  it('四派出处各自独立，不共用一条', () => {
    const ids = ['BA_ZHAI', 'XUAN_KONG', 'FEI_XING', 'XIAN_MING'].map(
      (key) => paipanSourceOf(key).id,
    )
    expect(new Set(ids).size).toBe(4)
  })
})
