/**
 * 可解释性收尾批次（A3 + A5 + A6 + A8 + 文案修正）的回归锁。
 *
 * A3：出处立场四档人话文案齐全、界面不出现裸枚举、分歧与降级提示逐条可解释；
 * A5：年家五黄 / 二黑推导（含入中宫）与现有 warnings 去重；
 * A6：八宅双列对照表的双吉判定与不丢人；
 * §6：同向分母新文案、gap 组成说明。
 */
import { describe, expect, it } from 'vitest'
import { buildZeRi } from '@core/engines/zeri'
import { buildTiers } from '@core/engines/tiers'
import {
  STANCE_TEXT,
  STANCE_UNKNOWN_TEXT,
  conflictLinesOf,
  explainLinesOf,
  favorableTextOf,
  stanceTextOf,
  warnedLinesOf,
} from '@core/engines/explain'
import { ANNUAL_ADVICE, ANNUAL_COVERED_NOTE, annualRowsOf, annualStarPositions } from '@core/engines/annualStars'
import { buildBaZhaiTable } from '@core/engines/bazhaiTable'
import { ANALYSIS_NOTES } from '@core/engines/analysisNotes'
import { analyzeBaZhai } from '@core/engines/bazhai'
import { annualInfo } from '@core/engines/feixing'
import type { DashaStance } from '@core/zeri/types'
import type { ZeRiItem, ZeRiQuery } from '@core/types'

const QUERY: ZeRiQuery = {
  startDate: '2026-03-01',
  daysCount: 60,
  category: 'YANG_RUZHAI',
  mountShan: '午',
  familyBirths: [{ date: '1990-06-15', gender: 'M' }],
  eventYear: 2026,
  maxResults: 20,
}

const STANCES: DashaStance[] = [
  'OFFICIAL_DELETED',
  'FOLK_ONLY',
  'FOLK_DIVIDED',
  'OFFICIAL_RELAXABLE',
]

function item(solar: string, over: Partial<ZeRiItem> = {}): ZeRiItem {
  return {
    solarDate: solar,
    huangDao: true,
    matchedYi: ['入宅'],
    score: 0,
    schools: [],
    conflicts: [],
    dashaWarnings: [],
    dashaWarned: [],
    warnings: [],
    ...over,
  } as unknown as ZeRiItem
}

describe('A3：出处立场四档人话文案', () => {
  it('四档都有文案，且文案里不出现裸枚举', () => {
    for (const stance of STANCES) {
      expect(STANCE_TEXT[stance], `${stance} 缺文案`).toBeTruthy()
      expect(STANCE_TEXT[stance].length).toBeGreaterThan(8)
      expect(STANCE_TEXT[stance]).not.toContain(stance)
      expect(stanceTextOf(stance)).toBe(STANCE_TEXT[stance])
    }
    expect(stanceTextOf(undefined)).toBe(STANCE_UNKNOWN_TEXT)
  })

  it('真实候选日的降级提示带名称、理由与立场人话，且不漏裸枚举', () => {
    const result = buildZeRi({ ...QUERY, folkMode: 'warn', daysCount: 90 })
    const withWarned = result.pool.filter((entry) => entry.dashaWarned.length > 0)
    expect(withWarned.length, '开启民俗提示后应有降级提示的候选日').toBeGreaterThan(0)

    for (const entry of withWarned) {
      const lines = warnedLinesOf(entry)
      expect(lines).toHaveLength(entry.dashaWarned.length)
      for (const line of lines) {
        expect(line.name).toBeTruthy()
        expect(line.reason).toBeTruthy()
        expect(line.stanceText).toBeTruthy()
        for (const stance of STANCES) expect(line.stanceText).not.toContain(stance)
      }
    }
  })

  it('分歧逐条带派名、issue 原文与驱动规则名；理由句两页共用同一拼装', () => {
    // 入宅类窗口内不出现分歧，动土修造（乾山）稳定产出分歧日
    const result = buildZeRi({
      ...QUERY,
      category: 'YANG_DONGTU',
      mountShan: '乾',
      daysCount: 180,
      maxResults: 60,
    })
    const withConflicts = result.pool.filter((entry) => entry.conflicts.length > 0)
    expect(withConflicts.length, '窗口内应出现流派分歧的候选日').toBeGreaterThan(0)

    for (const entry of withConflicts) {
      const lines = conflictLinesOf(entry)
      expect(lines).toHaveLength(entry.conflicts.length)
      for (const line of lines) {
        expect(line.schools).toBeTruthy()
        expect(line.issue).toBeTruthy()
        expect(line.rules.length).toBeGreaterThan(0)
      }
      // 扁平理由句必须与结构化拼装同源
      const flat = explainLinesOf(entry)
      expect(flat.some((text) => text.startsWith('流派分歧（'))).toBe(true)
    }
  })
})

describe('§6：同向分母与 gap 组成说明', () => {
  it('同向文案按已完整计算的派数现算，并标出天星部分计算', () => {
    const partialTianxing = item('2026-03-01', {
      schools: [
        { status: 'FULL', tendency: 'favorable', school: 'SAN_HE' },
        { status: 'FULL', tendency: 'favorable', school: 'DONG_GONG' },
        { status: 'FULL', tendency: 'unfavorable', school: 'ZHENG_WU_XING' },
        { status: 'FULL', tendency: 'neutral', school: 'XUAN_KONG_DA_GUA' },
        { status: 'PARTIAL', tendency: 'favorable', school: 'TIAN_XING' },
      ] as unknown as ZeRiItem['schools'],
    })
    const text = favorableTextOf(partialTianxing)
    expect(text).toContain('2/4')
    expect(text).toContain('天星派为部分计算，不计入')
    expect(text).not.toContain('/5')
  })

  it('gap 把黄道与宜项折进条件分作组成说明，不读成两条独立差距', () => {
    const top = item('2026-03-01', { score: 5, huangDao: true, matchedYi: ['入宅', '移徙'] })
    const second = item('2026-03-02', { score: 3, huangDao: false, matchedYi: ['入宅'] })
    const { tiers } = buildTiers([top, second])
    expect(tiers[1].gap).toBe('条件分低 2（差在非黄道、通书宜项少 1 项）')
  })

  it('条件分相同而组成项不同时，照实列出组成差异', () => {
    const top = item('2026-03-01', { score: 3, huangDao: true, matchedYi: ['入宅', '移徙'] })
    const second = item('2026-03-02', { score: 3, huangDao: false, matchedYi: ['入宅'] })
    const { tiers } = buildTiers([top, second])
    expect(tiers[1].gap).toBe('非黄道，通书宜项少 1 项')
  })

  it('独立差异（同向数、分歧、降级提示）仍各自单列', () => {
    const top = item('2026-03-01', {
      score: 3,
      schools: [{ status: 'FULL', tendency: 'favorable' }] as unknown as ZeRiItem['schools'],
    })
    const second = item('2026-03-02', {
      score: 3,
      dashaWarnings: ['受死'],
      conflicts: [{ schools: ['SAN_HE', 'DONG_GONG'], issue: '占位', ruleIds: [] }],
    } as unknown as ZeRiItem)
    const { tiers } = buildTiers([top, second])
    expect(tiers[1].gap).toContain('同向少 1 派')
    expect(tiers[1].gap).toContain('多 1 处流派分歧')
    expect(tiers[1].gap).toContain('多 1 项降级提示')
  })
})

describe('A5：年家五黄 / 二黑推导', () => {
  it('2026 年：五黄在正南、二黑在西北（年星入中为一白）', () => {
    const annual = annualInfo(2026)
    expect(annual.centerStar).toBe(1)
    const positions = annualStarPositions(annual)
    const wuHuang = positions.find((entry) => entry.star === 5)!
    const erHei = positions.find((entry) => entry.star === 2)!
    expect(wuHuang.palace).toBe(9)
    expect(wuHuang.direction).toBe('正南')
    expect(wuHuang.inCenter).toBe(false)
    expect(erHei.palace).toBe(6)
    expect(erHei.direction).toBe('西北')
  })

  it('2022 年：五黄入中宫，文案写「入中宫」而不硬套方位', () => {
    const annual = annualInfo(2022)
    expect(annual.centerStar).toBe(5)
    const wuHuang = annualStarPositions(annual).find((entry) => entry.star === 5)!
    expect(wuHuang.palace).toBe(5)
    expect(wuHuang.inCenter).toBe(true)
    expect(wuHuang.direction).toBe('中宫')

    const rows = annualRowsOf({
      annual,
      sittingShan: '午',
      sittingDeg: 180,
      sittingGong: 9,
      facingGong: 1,
    })
    const row = rows.find((entry) => entry.key === 'WU_HUANG')!
    expect(row.position).toBe('入中宫')
  })

  it('年家五行齐全，且与坐山 / 向首重合项只留方位、不重复建议', () => {
    const annual = annualInfo(2026)
    const rows = annualRowsOf({
      annual,
      sittingShan: '午',
      sittingDeg: 180,
      sittingGong: 9,
      facingGong: 1,
    })
    expect(rows.map((row) => row.label)).toEqual(['太岁', '岁破', '三煞', '五黄', '二黑'])

    // 2026 丙午年：太岁在午＝坐山；五黄落离宫＝坐山 → 两者已由「需要注意」覆盖
    const taiSui = rows.find((row) => row.key === 'TAI_SUI')!
    const wuHuang = rows.find((row) => row.key === 'WU_HUANG')!
    expect(taiSui.covered).toBe(true)
    expect(taiSui.advice).toBe('')
    expect(wuHuang.covered).toBe(true)
    expect(wuHuang.advice).toBe('')

    // 未重合项给出低风险行动建议
    const erHei = rows.find((row) => row.key === 'ER_HEI')!
    expect(erHei.covered).toBe(false)
    expect(erHei.advice).toBe(ANNUAL_ADVICE)
    expect(ANNUAL_ADVICE).toContain('请专业人士复核')
    expect(ANNUAL_COVERED_NOTE).toContain('不重复')
    // 建议文案不得出现化解、摆件、保证类字样
    for (const word of ['化解', '摆件', '符', '保证', '必']) {
      expect(ANNUAL_ADVICE).not.toContain(word)
    }
  })
})

describe('A6：八宅双列对照表', () => {
  const bazhai = analyzeBaZhai(
    [
      { relation: '本人', birth: { date: '1990-06-15', gender: 'M' } },
      { relation: '配偶', birth: { date: '1992-03-10', gender: 'F' } },
    ],
    '午',
  )
  const table = buildBaZhaiTable(bazhai)

  it('行数等于宅卦八宫，列数等于居住者人数（不截断丢人）', () => {
    expect(table.rows).toHaveLength(bazhai.house.palaces.length)
    expect(table.memberLabels).toHaveLength(bazhai.members.length)
    for (const row of table.rows) {
      expect(row.members).toHaveLength(bazhai.members.length)
    }
  })

  it('双吉＝宅卦吉且该居住者命卦吉，且确有双吉方位', () => {
    let doubleGood = 0
    for (const row of table.rows) {
      for (const cell of row.members) {
        if (cell.doubleGood) {
          doubleGood++
          expect(row.house.level).toBe('GOOD')
          expect(cell.level).toBe('GOOD')
        } else {
          expect(row.house.level === 'GOOD' && cell.level === 'GOOD').toBe(false)
        }
      }
    }
    expect(doubleGood, '两位居住者与宅卦之间应至少存在一个双吉方位').toBeGreaterThan(0)
  })

  it('建议承认命宅异组并给出取舍顺序，同时保留既有安全提示', () => {
    const mismatch = bazhai.members.filter((member) => member.match === 'MISMATCH')
    for (const member of mismatch) {
      const line = table.advice.find((text) => text.startsWith(member.relation))
      expect(line, `${member.relation} 缺异组建议`).toBeTruthy()
      expect(line).toContain('命宅异组')
      expect(line).toContain('取舍')
    }
    expect(table.advice[0]).toContain('双吉方')
  })
})

describe('A8：分析要素说明', () => {
  it('4–6 条，且每条都带代码依据', () => {
    expect(ANALYSIS_NOTES.length).toBeGreaterThanOrEqual(4)
    expect(ANALYSIS_NOTES.length).toBeLessThanOrEqual(6)
    for (const note of ANALYSIS_NOTES) {
      expect(note.title).toBeTruthy()
      expect(note.text.length).toBeGreaterThan(10)
      expect(note.basis).toContain('src/')
    }
  })

  it('真太阳时一条按引擎实际口径写：默认不按日时柱，留空按东经 120°', () => {
    const note = ANALYSIS_NOTES.find((entry) => entry.title.includes('真太阳时'))!
    expect(note).toBeTruthy()
    expect(note.text).toContain('默认按钟表时间')
    expect(note.text).toContain('未填经度，真太阳时口径未生效')
    expect(note.text).toContain('120')
    expect(note.basis).toContain('trueSolarMinutes')
  })
})
