/**
 * 格局判定层对拍（第二实现：Brhiza/mingyu）。
 *
 * fixture：tests/fixtures/xuankong-patterns-mingyu.json（432 行＝下卦 216 + 替卦 216）
 * 来源：Brhiza/mingyu src/systems/xuankong/combinations.ts（MIT）——只作对标 oracle，不引入为运行时依赖。
 *
 * 它覆盖 voidforall 未实现的三项：单宫伏吟/反吟、入囚、山向合十。
 * 盘面本身由 xuankong-oracle-voidforall.test.ts 钉住（两套 fixture 用同一套 yun + sitDeg），这里只比判定结果。
 * 城门在 mingyu 里是独立函数 castleGate、不在 combinations 内，由 xuankong-chengmen.test.ts 单独对拍。
 */
import { describe, expect, it } from 'vitest'
import oracle from './fixtures/xuankong-patterns-mingyu.json'
import { buildXuanKong } from '@/core/engines/xuankong'
import { detectXuanKongPatterns } from '@/core/engines/xuankongPatterns'
import { PALACES } from '@/core/constants/luoshu'
import type { PalaceId } from '@/core/types'

interface OracleRow {
  yun: number
  sit: string
  sitDeg: number
  kind: string
  hits: Array<{ name: string; palaces?: string[] }>
}

const rows = oracle.rows as unknown as OracleRow[]
const NINE = ['坎', '坤', '震', '巽', '中', '乾', '兑', '艮', '离']

describe('玄空格局判定：与 Brhiza/mingyu 交叉校验', () => {
  it('fixture 覆盖 216 下卦 + 216 替卦', () => {
    expect(rows.filter((row) => row.kind === '下卦')).toHaveLength(216)
    expect(rows.filter((row) => row.kind === '替卦')).toHaveLength(216)
  })

  it('432 行：格局名称与命中宫位逐条一致', () => {
    for (const row of rows) {
      const chart = buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg })
      const ours = detectXuanKongPatterns(chart)
        .hits.filter((hit) => !hit.code.startsWith('CHENG_MEN_'))
        .map((hit) => ({
          name: hit.name,
          palaces: hit.palaces.map((palace) => PALACES[palace as PalaceId].trigram).sort(),
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
      const theirs = row.hits
        .map((hit) => ({ name: hit.name, palaces: [...(hit.palaces ?? NINE)].sort() }))
        .sort((a, b) => a.name.localeCompare(b.name))
      expect(ours, `${row.yun}运 ${row.sit}山 ${row.sitDeg}° ${row.kind}`).toEqual(theirs)
    }
  })

  it('voidforall 未实现的三类格局在本 fixture 中确有覆盖', () => {
    const names = new Set(rows.flatMap((row) => row.hits.map((hit) => hit.name)))
    for (const name of [
      '单宫伏吟（山星）',
      '单宫反吟（向星）',
      '山星入囚',
      '向星入囚',
      '山向合十',
    ]) {
      expect(names.has(name), `fixture 未覆盖「${name}」`).toBe(true)
    }
  })
})
