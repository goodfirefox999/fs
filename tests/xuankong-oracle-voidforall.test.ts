/**
 * 玄空盘面与格局交叉校验（第三 oracle：voidforall/fengshui.skill）。
 *
 * fixture：tests/fixtures/xuankong-oracle-voidforall.json（432 行＝下卦 216 + 替卦 216）
 * 来源：voidforall/fengshui.skill lib/kanyu/feixing.py（MIT）——只作对标 oracle，不引入为运行时依赖。
 *
 * 比三层：运/山/向三盘逐宫星位、我方四局、oracle 已实现的那部分格局标签。
 * oracle 未实现单宫伏吟/反吟、入囚与山向合十，这三项由 soul-atelier fixture 与黄金用例覆盖。
 */
import { describe, expect, it } from 'vitest'
import oracle from './fixtures/xuankong-oracle-voidforall.json'
import { buildXuanKong } from '@/core/engines/xuankong'
import { detectXuanKongPatterns } from '@/core/engines/xuankongPatterns'
import type { PatternCode, XuanKongPatternCode } from '@/core/types'

interface OracleRow {
  yun: number
  sit: string
  sitDeg: number
  kind: string
  jianKind: string
  labels: string[]
  grid: Record<string, { yun: number; shan: number; xiang: number }>
}

const rows = oracle.rows as unknown as OracleRow[]

/** oracle 四局标签 → 我方 PatternCode（oracle 写「双星到坐」，我方沿用既有「双星到山」，不改名）。 */
const MAIN_PATTERN: Record<string, PatternCode> = {
  旺山旺向: 'WANG_SHAN_WANG_XIANG',
  上山下水: 'SHANG_SHAN_XIA_SHUI',
  双星到向: 'SHUANG_XING_DAO_XIANG',
  双星到坐: 'SHUANG_XING_DAO_SHAN',
}

/** oracle 格局标签（去掉括号说明）→ 我方格局代码；oracle 未实现的不在表内。 */
const LABEL_TO_CODE: Record<string, XuanKongPatternCode> = {
  父母三般卦: 'FU_MU_SAN_BAN',
  连珠三般卦: 'LIAN_ZHU_SAN_BAN',
  山星与运星合十: 'SHAN_HE_SHI',
  向星与运星合十: 'XIANG_HE_SHI',
  山星伏吟: 'QUAN_PAN_FU_YIN_SHAN',
  向星伏吟: 'QUAN_PAN_FU_YIN_XIANG',
  山星反吟: 'QUAN_PAN_FAN_YIN_SHAN',
  向星反吟: 'QUAN_PAN_FAN_YIN_XIANG',
}
const ORACLE_CODES = new Set<XuanKongPatternCode>(Object.values(LABEL_TO_CODE))

function oracleCodesOf(labels: string[]): XuanKongPatternCode[] {
  return labels
    .map((label) => LABEL_TO_CODE[label.split('（')[0]])
    .filter((code): code is XuanKongPatternCode => Boolean(code))
    .sort()
}

function ourCodesOf(row: OracleRow): XuanKongPatternCode[] {
  const chart = buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg })
  return detectXuanKongPatterns(chart)
    .hits.map((hit) => hit.code)
    .filter((code) => ORACLE_CODES.has(code))
    .sort()
}

describe('玄空盘面：与 voidforall/fengshui.skill 交叉校验', () => {
  const xiaGua = rows.filter((row) => row.kind === '下卦')
  const tiGua = rows.filter((row) => row.kind === '替卦')

  it('fixture 覆盖 9 运 × 24 山，下卦与替卦各 216 行', () => {
    expect(xiaGua).toHaveLength(216)
    expect(tiGua).toHaveLength(216)
    for (let yun = 1; yun <= 9; yun++) {
      expect(xiaGua.filter((row) => row.yun === yun)).toHaveLength(24)
      expect(tiGua.filter((row) => row.yun === yun)).toHaveLength(24)
    }
  })

  it('432 行：运盘、山盘、向盘逐宫一致，且起卦方式与行标注一致', () => {
    for (const row of rows) {
      const chart = buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg })
      expect(chart.sitting.shan, `${row.yun}运 ${row.sitDeg}° 坐山`).toBe(row.sit)
      expect(chart.tiGuaUsed, `${row.yun}运 ${row.sitDeg}° 替卦标记`).toBe(row.kind === '替卦')
      for (const palace of chart.palaces) {
        const expected = row.grid[palace.trigram]
        expect(expected, `${row.yun}运 ${row.sitDeg}° 缺少${palace.trigram}宫`).toBeTruthy()
        expect(
          { yun: palace.yun, shan: palace.shan, xiang: palace.xiang },
          `${row.yun}运 ${row.sit}山 ${row.sitDeg}° ${palace.trigram}宫`,
        ).toEqual(expected)
      }
    }
  })

  it('432 行：我方四局与 oracle 主格局一致', () => {
    for (const row of rows) {
      const chart = buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg })
      const label = Object.keys(MAIN_PATTERN).find((name) =>
        row.labels.some((item) => item.startsWith(name)),
      )
      const expected = label ? MAIN_PATTERN[label] : 'NORMAL'
      expect(chart.pattern, `${row.yun}运 ${row.sit}山 ${row.kind}`).toBe(expected)
      // 四局互斥，flags 至多一项；本层不得改动四局语义
      expect(chart.flags.length).toBeLessThanOrEqual(1)
      expect(chart.flags).toEqual(expected === 'NORMAL' ? [] : [expected])
    }
  })

  it('432 行：我方格局命中与 oracle 标签一致（只比 oracle 已实现的部分）', () => {
    for (const row of rows) {
      expect(ourCodesOf(row), `${row.yun}运 ${row.sit}山 ${row.kind}`).toEqual(
        oracleCodesOf(row.labels),
      )
    }
  })
})
