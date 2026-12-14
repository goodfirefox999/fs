/**
 * 玄空格局判定层黄金用例。
 *
 * 每类格局命中与不命中各至少 2 例，线度与期望取自两份对标 fixture：
 * tests/fixtures/xuankong-oracle-voidforall.json（下卦 216 + 替卦 216）、
 * tests/fixtures/xuankong-oracle-soul-atelier.json（下卦 216 + 正零照神表）。
 * 两份 fixture 的来源与许可见各自文件头。
 *
 * 边界用例：父母与连珠互斥；山星合十与向星合十只成立其一；
 * 全盘伏吟／反吟成立时不再列单宫；入囚只在替卦盘出现，同线度的下卦盘不成立。
 */
import { describe, expect, it } from 'vitest'
import soulOracle from './fixtures/xuankong-oracle-soul-atelier.json'
import { buildXuanKong } from '@/core/engines/xuankong'
import {
  detectXuanKongPatterns,
  isConsecutiveTriple,
  isParentTriple,
  partitionPatternHits,
  patternHitOf,
  patternScopeOf,
  XUAN_KONG_PATTERN_IMPLEMENTED,
  XUAN_KONG_PATTERN_UNIMPLEMENTED,
  zhengLingOf,
} from '@/core/engines/xuankongPatterns'
import { PALACES, PALACE_IDS } from '@/core/constants/luoshu'
import type { PalaceId, XuanKongPatternCode, XuanKongPatternResult } from '@/core/types'

function detect(period: number, sittingDeg: number): XuanKongPatternResult {
  return detectXuanKongPatterns(buildXuanKong({ period, sittingDeg }))
}

function hitOf(period: number, sittingDeg: number, code: XuanKongPatternCode) {
  return patternHitOf(detect(period, sittingDeg), code)
}

const NINE: PalaceId[] = [1, 2, 3, 4, 5, 6, 7, 8, 9]

describe('三般卦', () => {
  it('父母三般卦：命中 2 例（2 运艮山下卦、8 运艮山替卦）', () => {
    const hit = hitOf(2, 45, 'FU_MU_SAN_BAN')
    expect(hit?.name).toBe('父母三般卦')
    expect(hit?.palaces).toEqual(NINE)
    expect(hit?.target).toBe('九宫逐宫（运·山·向）')
    expect(hit?.basis).toContain('一四七')
    expect(hitOf(8, 40, 'FU_MU_SAN_BAN')?.palaces).toEqual(NINE)
  })

  it('父母三般卦：不命中 2 例（1 运子山、9 运乾山——后者只有山星合十）', () => {
    expect(hitOf(1, 0, 'FU_MU_SAN_BAN')).toBeUndefined()
    expect(hitOf(9, 315, 'FU_MU_SAN_BAN')).toBeUndefined()
    expect(hitOf(9, 315, 'SHAN_HE_SHI')).toBeTruthy()
  })

  it('连珠三般卦：命中 2 例（3 运巽山下卦、8 运辰山替卦）', () => {
    const hit = hitOf(3, 135, 'LIAN_ZHU_SAN_BAN')
    expect(hit?.name).toBe('连珠三般卦')
    expect(hit?.palaces).toEqual(NINE)
    expect(hitOf(8, 125, 'LIAN_ZHU_SAN_BAN')).toBeTruthy()
  })

  it('连珠三般卦：不命中 2 例，且与父母互斥', () => {
    expect(hitOf(1, 0, 'LIAN_ZHU_SAN_BAN')).toBeUndefined()
    // 2 运艮山是父母三般卦，同盘不得再报连珠
    expect(hitOf(2, 45, 'FU_MU_SAN_BAN')).toBeTruthy()
    expect(hitOf(2, 45, 'LIAN_ZHU_SAN_BAN')).toBeUndefined()
    expect(hitOf(3, 135, 'FU_MU_SAN_BAN')).toBeUndefined()
  })

  it('三数判定：父母要求互不相同且同余，连珠含八九一、九一二', () => {
    expect(isParentTriple(1, 4, 7)).toBe(true)
    expect(isParentTriple(2, 5, 8)).toBe(true)
    expect(isParentTriple(3, 6, 9)).toBe(true)
    expect(isParentTriple(1, 4, 4)).toBe(false)
    expect(isParentTriple(1, 2, 3)).toBe(false)
    expect(isConsecutiveTriple(1, 2, 3)).toBe(true)
    expect(isConsecutiveTriple(8, 9, 1)).toBe(true)
    expect(isConsecutiveTriple(9, 1, 2)).toBe(true)
    expect(isConsecutiveTriple(1, 3, 4)).toBe(false)
    expect(isConsecutiveTriple(2, 2, 3)).toBe(false)
  })
})

describe('合十', () => {
  it('山星合十：命中 2 例（1 运巽山、9 运乾山）', () => {
    const hit = hitOf(1, 135, 'SHAN_HE_SHI')
    expect(hit?.name).toBe('山星合十')
    expect(hit?.target).toBe('九宫逐宫（山星＋运星）')
    expect(hitOf(9, 315, 'SHAN_HE_SHI')).toBeTruthy()
  })

  it('山星合十：不命中 2 例（1 运乾山只有向星合十；2 运艮山是父母三般卦）', () => {
    expect(hitOf(1, 315, 'SHAN_HE_SHI')).toBeUndefined()
    expect(hitOf(1, 315, 'XIANG_HE_SHI')).toBeTruthy()
    expect(hitOf(2, 45, 'SHAN_HE_SHI')).toBeUndefined()
  })

  it('向星合十：命中 2 例（1 运乾山、9 运巽山）', () => {
    expect(hitOf(1, 315, 'XIANG_HE_SHI')?.name).toBe('向星合十')
    expect(hitOf(9, 135, 'XIANG_HE_SHI')?.target).toBe('九宫逐宫（向星＋运星）')
  })

  it('向星合十：不命中 2 例（1 运巽山、3 运午山都只有山星合十）', () => {
    expect(hitOf(1, 135, 'XIANG_HE_SHI')).toBeUndefined()
    expect(hitOf(3, 180, 'XIANG_HE_SHI')).toBeUndefined()
    expect(hitOf(3, 180, 'SHAN_HE_SHI')).toBeTruthy()
  })

  it('山向合十：命中 2 例（1 运巳山替卦、9 运亥山替卦），与山星合十同盘并存', () => {
    const hit = hitOf(1, 155, 'SHAN_XIANG_HE_SHI')
    expect(hit?.name).toBe('山向合十')
    expect(hit?.target).toBe('九宫逐宫（山星＋向星）')
    expect(hitOf(1, 155, 'SHAN_HE_SHI')).toBeTruthy()
    expect(hitOf(9, 335, 'SHAN_XIANG_HE_SHI')).toBeTruthy()
  })

  it('山向合十：不命中 2 例（同山同运的下卦盘不成立）', () => {
    expect(hitOf(1, 150, 'SHAN_XIANG_HE_SHI')).toBeUndefined()
    expect(hitOf(9, 150, 'SHAN_XIANG_HE_SHI')).toBeUndefined()
  })
})

describe('伏吟与反吟', () => {
  it('全盘伏吟（山星）：命中 2 例；全盘成立时不再列单宫', () => {
    expect(hitOf(1, 165, 'QUAN_PAN_FU_YIN_SHAN')?.name).toBe('全盘伏吟（山星）')
    expect(hitOf(2, 45, 'QUAN_PAN_FU_YIN_SHAN')?.palaces).toEqual(NINE)
    expect(hitOf(1, 165, 'DAN_GONG_FU_YIN_SHAN')).toBeUndefined()
    expect(hitOf(2, 45, 'DAN_GONG_FAN_YIN_SHAN')).toBeUndefined()
  })

  it('全盘伏吟（山星）：不命中 2 例', () => {
    expect(hitOf(1, 0, 'QUAN_PAN_FU_YIN_SHAN')).toBeUndefined()
    expect(hitOf(3, 135, 'QUAN_PAN_FU_YIN_SHAN')).toBeUndefined()
  })

  it('全盘反吟（山星）：命中 2 例；全盘成立时不再列单宫', () => {
    expect(hitOf(1, 180, 'QUAN_PAN_FAN_YIN_SHAN')?.name).toBe('全盘反吟（山星）')
    expect(hitOf(2, 30, 'QUAN_PAN_FAN_YIN_SHAN')?.palaces).toEqual(NINE)
    expect(hitOf(1, 180, 'DAN_GONG_FAN_YIN_SHAN')).toBeUndefined()
  })

  it('全盘反吟（山星）：不命中 2 例', () => {
    expect(hitOf(1, 0, 'QUAN_PAN_FAN_YIN_SHAN')).toBeUndefined()
    expect(hitOf(2, 45, 'QUAN_PAN_FAN_YIN_SHAN')).toBeUndefined()
  })

  it('全盘伏吟（向星）：命中 2 例；不命中 2 例', () => {
    expect(hitOf(1, 345, 'QUAN_PAN_FU_YIN_XIANG')?.name).toBe('全盘伏吟（向星）')
    expect(hitOf(2, 225, 'QUAN_PAN_FU_YIN_XIANG')?.palaces).toEqual(NINE)
    expect(hitOf(1, 0, 'QUAN_PAN_FU_YIN_XIANG')).toBeUndefined()
    expect(hitOf(1, 135, 'QUAN_PAN_FU_YIN_XIANG')).toBeUndefined()
  })

  it('全盘反吟（向星）：命中 2 例；不命中 2 例', () => {
    expect(hitOf(1, 0, 'QUAN_PAN_FAN_YIN_XIANG')?.name).toBe('全盘反吟（向星）')
    expect(hitOf(2, 210, 'QUAN_PAN_FAN_YIN_XIANG')?.palaces).toEqual(NINE)
    expect(hitOf(1, 135, 'QUAN_PAN_FAN_YIN_XIANG')).toBeUndefined()
    expect(hitOf(2, 45, 'QUAN_PAN_FAN_YIN_XIANG')).toBeUndefined()
  })

  it('单宫伏吟（山星）：命中 2 例，命中宫位与星位可读', () => {
    expect(hitOf(1, 345, 'DAN_GONG_FU_YIN_SHAN')).toMatchObject({
      name: '单宫伏吟（山星）',
      palaces: [1],
      target: '坎宫（山星 1）',
    })
    expect(hitOf(1, 135, 'DAN_GONG_FU_YIN_SHAN')).toMatchObject({
      palaces: [7],
      target: '兑宫（山星 7）',
    })
  })

  it('单宫伏吟（山星）：不命中 2 例（全盘伏吟盘与单宫反吟盘）', () => {
    expect(hitOf(1, 165, 'DAN_GONG_FU_YIN_SHAN')).toBeUndefined()
    expect(hitOf(1, 0, 'DAN_GONG_FU_YIN_SHAN')).toBeUndefined()
    expect(hitOf(1, 0, 'DAN_GONG_FAN_YIN_SHAN')).toBeTruthy()
  })

  it('单宫反吟（山星）：命中 2 例；不命中 2 例', () => {
    expect(hitOf(1, 0, 'DAN_GONG_FAN_YIN_SHAN')).toMatchObject({
      palaces: [9],
      target: '离宫（山星 1）',
    })
    expect(hitOf(1, 315, 'DAN_GONG_FAN_YIN_SHAN')).toMatchObject({
      palaces: [2],
      target: '坤宫（山星 8）',
    })
    expect(hitOf(1, 180, 'DAN_GONG_FAN_YIN_SHAN')).toBeUndefined()
    expect(hitOf(1, 345, 'DAN_GONG_FAN_YIN_SHAN')).toBeUndefined()
  })

  it('单宫伏吟（向星）：命中 2 例；不命中 2 例', () => {
    expect(hitOf(1, 315, 'DAN_GONG_FU_YIN_XIANG')).toMatchObject({
      palaces: [7],
      target: '兑宫（向星 7）',
    })
    expect(hitOf(1, 165, 'DAN_GONG_FU_YIN_XIANG')).toMatchObject({
      palaces: [1],
      target: '坎宫（向星 1）',
    })
    expect(hitOf(1, 345, 'DAN_GONG_FU_YIN_XIANG')).toBeUndefined()
    expect(hitOf(1, 0, 'DAN_GONG_FU_YIN_XIANG')).toBeUndefined()
  })

  it('单宫反吟（向星）：命中 2 例；不命中 2 例', () => {
    expect(hitOf(1, 30, 'DAN_GONG_FAN_YIN_XIANG')).toMatchObject({
      palaces: [4],
      target: '巽宫（向星 6）',
    })
    expect(hitOf(2, 45, 'DAN_GONG_FAN_YIN_XIANG')).toMatchObject({
      palaces: [8],
      target: '艮宫（向星 2）',
    })
    expect(hitOf(1, 0, 'DAN_GONG_FAN_YIN_XIANG')).toBeUndefined()
    // 1 运乾山的向盘是单宫伏吟，不报单宫反吟
    expect(hitOf(1, 315, 'DAN_GONG_FAN_YIN_XIANG')).toBeUndefined()
    expect(hitOf(1, 315, 'DAN_GONG_FU_YIN_XIANG')).toBeTruthy()
  })

  it('山星与向星分开判定：同盘可一全一单', () => {
    const result = detect(1, 165)
    expect(patternHitOf(result, 'QUAN_PAN_FU_YIN_SHAN')).toBeTruthy()
    expect(patternHitOf(result, 'DAN_GONG_FU_YIN_XIANG')).toBeTruthy()
    expect(patternHitOf(result, 'QUAN_PAN_FU_YIN_XIANG')).toBeUndefined()
  })
})

describe('入囚', () => {
  it('山星入囚：命中 2 例（1 运庚山替卦、7 运庚山替卦）', () => {
    expect(hitOf(1, 260, 'SHAN_RU_QIU')).toMatchObject({
      name: '山星入囚',
      palaces: [5],
      target: '中宫（山星 1）',
    })
    expect(hitOf(7, 260, 'SHAN_RU_QIU')?.target).toBe('中宫（山星 7）')
  })

  it('向星入囚：命中 2 例（1 运甲山替卦、9 运亥山替卦）', () => {
    expect(hitOf(1, 80, 'XIANG_RU_QIU')).toMatchObject({
      name: '向星入囚',
      palaces: [5],
      target: '中宫（向星 1）',
    })
    expect(hitOf(9, 335, 'XIANG_RU_QIU')?.target).toBe('中宫（向星 9）')
  })

  it('入囚：不命中 2 例——同线度的下卦盘与 9 运子山下卦都不成立', () => {
    expect(hitOf(1, 255, 'SHAN_RU_QIU')).toBeUndefined()
    expect(hitOf(1, 75, 'XIANG_RU_QIU')).toBeUndefined()
    expect(hitOf(9, 0, 'SHAN_RU_QIU')).toBeUndefined()
    expect(hitOf(9, 0, 'XIANG_RU_QIU')).toBeUndefined()
  })
})

describe('正零神方位', () => {
  const MINGYU_TABLE: Record<number, { zheng: PalaceId; ling: PalaceId }> = {
    1: { zheng: 1, ling: 9 },
    2: { zheng: 2, ling: 8 },
    3: { zheng: 3, ling: 7 },
    4: { zheng: 4, ling: 6 },
    6: { zheng: 6, ling: 4 },
    7: { zheng: 7, ling: 3 },
    8: { zheng: 8, ling: 2 },
    9: { zheng: 9, ling: 1 },
  }

  it('八运（除五运）正神零神与 Brhiza/mingyu 表一致', () => {
    for (const [period, expected] of Object.entries(MINGYU_TABLE)) {
      const info = zhengLingOf(Number(period))
      expect(info.available, `${period} 运`).toBe(true)
      expect(info.zhengPalace).toBe(expected.zheng)
      expect(info.lingPalace).toBe(expected.ling)
    }
  })

  it('与 soul-atelier fixture 的 zhengLingZhao 输出一致（五运除外）', () => {
    const rows = soulOracle.zhengLing as Array<{
      year: number
      period: number
      zheng: string
      ling: string
    }>
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const info = zhengLingOf(row.period)
      if (row.period === 5) {
        expect(info.available, `${row.year} 年五运`).toBe(false)
        continue
      }
      expect(PALACES[info.zhengPalace as PalaceId].trigram, `${row.year} 年正神`).toBe(row.zheng)
      expect(PALACES[info.lingPalace as PalaceId].trigram, `${row.year} 年零神`).toBe(row.ling)
    }
  })

  it('五运标为未计算：两源口径不一致且须按年份区分前后十年，不自行裁决', () => {
    const info = zhengLingOf(5)
    expect(info.available).toBe(false)
    expect(info.zhengPalace).toBeNull()
    expect(info.lingPalace).toBeNull()
    expect(info.target).toBe('未计算')
    expect(info.dataGap).toBeTruthy()
  })

  it('1 运与 9 运的可读串', () => {
    expect(zhengLingOf(1).target).toBe('正神 正北·坎宫；零神 正南·离宫')
    expect(zhengLingOf(9).target).toBe('正神 正南·离宫；零神 正北·坎宫')
  })
})

describe('结果形状与纪律', () => {
  it('每条命中都带名称、命中宫位、依据、出处与核对状态', () => {
    for (const [period, deg] of [
      [1, 155],
      [2, 45],
      [9, 335],
      [1, 260],
    ]) {
      for (const hit of detect(period, deg).hits) {
        expect(hit.name).toBeTruthy()
        expect(hit.target).toBeTruthy()
        expect(hit.basis).toBeTruthy()
        expect(hit.palaces.length).toBeGreaterThan(0)
        expect(hit.source.id.startsWith('XK_PATTERN_')).toBe(true)
        expect(hit.evidence).toBe('computed')
        expect(hit.verification).toBe('unverified')
      }
    }
  })

  it('判定是纯函数：不改动传入的盘面（含四局 pattern/flags）', () => {
    const chart = buildXuanKong({ period: 8, sittingDeg: 40 })
    const before = JSON.stringify(chart)
    detectXuanKongPatterns(chart)
    expect(JSON.stringify(chart)).toBe(before)
  })

  it('已实现与未实现清单：城门已实现，未实现项如实列出，不冒充已穷尽', () => {
    const result = detect(1, 0)
    expect(result.implemented).toEqual(XUAN_KONG_PATTERN_IMPLEMENTED)
    expect(result.unimplemented).toEqual(XUAN_KONG_PATTERN_UNIMPLEMENTED)
    expect(result.implemented.join()).toContain('城门')
    expect(result.unimplemented.join()).toContain('假城门')
    expect(result.unimplemented.join()).toContain('换运')
    expect(result.unimplemented).toContain('七星打劫')
    expect(result.unimplemented).toContain('照神')
  })

  it('清单口径行：无主要命中时明示「未命中已实现格局」并列已实现清单', () => {
    const empty: XuanKongPatternResult = {
      hits: [],
      zhengLing: zhengLingOf(1),
      implemented: [...XUAN_KONG_PATTERN_IMPLEMENTED],
      unimplemented: [...XUAN_KONG_PATTERN_UNIMPLEMENTED],
    }
    const scope = patternScopeOf(empty)
    expect(scope.verdict).toBe('未命中已实现格局')
    expect(scope.reasons[0]).toContain('父母三般卦')
    expect(scope.reasons[0]).toContain('城门')
    expect(scope.reasons[0]).toContain('正零神方位')
    expect(scope.reasons[1]).toContain('假城门')
    // 1 运子山：主要格局有城门 2 项，次级区有单宫项
    const withHits = detect(1, 0)
    const { primary, secondary } = partitionPatternHits(withHits)
    expect(primary.length).toBeGreaterThan(0)
    expect(secondary.length).toBeGreaterThan(0)
    expect(patternScopeOf(withHits).verdict).toBe(`命中 ${primary.length} 项`)
    expect(patternScopeOf(withHits).reasons.join()).toContain('归入次级区，不计入命中')
  })

  it('呈现分层：单宫伏吟/反吟归次级区，其余格局留在主要区', () => {
    const { primary, secondary } = partitionPatternHits(detect(1, 0))
    // 1 运子山午向：山盘单宫反吟（向盘是全盘反吟，不进次级区）
    expect(secondary.map((hit) => hit.code)).toEqual(['DAN_GONG_FAN_YIN_SHAN'])
    expect(primary.every((hit) => !hit.code.startsWith('DAN_GONG_'))).toBe(true)
    expect(primary.length + secondary.length).toBe(detect(1, 0).hits.length)
  })

  it('只有单宫项时，主要区为空但分支文案仍为「未命中已实现格局」', () => {
    // 1 运丑山未向：无三般卦/合十/全盘/入囚/城门，只有结构性必中的两条单宫项
    const result = detect(1, 30)
    const { primary, secondary } = partitionPatternHits(result)
    expect(primary).toHaveLength(0)
    expect(secondary).toHaveLength(2)
    expect(patternScopeOf(result).verdict).toBe('未命中已实现格局')
    expect(patternScopeOf(result).reasons.join()).toContain('归入次级区，不计入命中')
  })

  it('全盘格局列九宫、单宫格局列命中宫、入囚列中宫', () => {
    const whole = hitOf(2, 45, 'FU_MU_SAN_BAN')
    expect(whole?.palaces).toEqual([...PALACE_IDS])
    expect(hitOf(1, 0, 'DAN_GONG_FAN_YIN_SHAN')?.palaces).toHaveLength(1)
    expect(hitOf(1, 260, 'SHAN_RU_QIU')?.palaces).toEqual([5])
  })
})
