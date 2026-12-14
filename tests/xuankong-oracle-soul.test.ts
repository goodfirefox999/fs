/**
 * 玄空下卦盘面交叉校验（第二 oracle）。
 *
 * fixture：tests/fixtures/xuankong-oracle-soul-atelier.json
 * 来源：@soul-atelier/xuankong v0.4.0（npm，MIT）——只作对标 oracle，不引入为运行时依赖。
 *
 * 盘面星位逐宫比对：运盘 / 山盘 / 向盘。
 * 兼向行分两类：
 *   - ourTiGua=false（同宫比和仍用下卦）：可直接比对；
 *   - ourTiGua=true（我方起替卦）：oracle 只接受坐山名、不实现替卦，
 *     这类行只能断言「我方确实起了替卦」，不能当作替卦期望值。
 */
import { describe, expect, it } from 'vitest'
import oracle from './fixtures/xuankong-oracle-soul-atelier.json'
import { buildXuanKong } from '@/core/engines/xuankong'
import { detectXuanKongPatterns } from '@/core/engines/xuankongPatterns'
import { PALACES } from '@/core/constants/luoshu'
import type { PalaceId } from '@/core/types'

interface OracleRow {
  yun: number
  sitDeg: number
  kind: string
  labels: string[]
  hits: Array<{ name: string; palaces?: string[] }>
  ourTiGua?: boolean
  grid: Record<string, { yun: number; shan: number; xiang: number }>
}

const rows = oracle.rows as unknown as OracleRow[]

const TRIGRAM_PALACE: Record<string, PalaceId> = {
  坎: 1,
  坤: 2,
  震: 3,
  巽: 4,
  中: 5,
  乾: 6,
  兑: 7,
  艮: 8,
  离: 9,
}

function expectGridMatches(row: OracleRow): void {
  const chart = buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg })
  for (const palace of chart.palaces) {
    const expected = row.grid[palace.trigram]
    expect(expected, `${row.yun}运 ${row.sitDeg}° 缺少${palace.trigram}宫`).toBeTruthy()
    expect(
      { yun: palace.yun, shan: palace.shan, xiang: palace.xiang },
      `${row.yun}运 ${row.sitDeg}° ${palace.trigram}宫`,
    ).toEqual(expected)
  }
}

describe('玄空下卦盘面：与 @soul-atelier/xuankong 交叉校验', () => {
  const xiaGua = rows.filter((row) => row.kind === '下卦')
  const jianXiang = rows.filter((row) => row.kind === '兼向')

  it('fixture 覆盖 216 局下卦与每运 4 个兼向代表局', () => {
    expect(xiaGua).toHaveLength(216)
    expect(jianXiang.length).toBeGreaterThanOrEqual(36)
    for (let yun = 1; yun <= 9; yun++) {
      expect(jianXiang.filter((row) => row.yun === yun).length).toBeGreaterThanOrEqual(4)
    }
  })

  it('216 局下卦：运盘、山盘、向盘逐宫一致', () => {
    for (const row of xiaGua) expectGridMatches(row)
  })

  it('兼向但未起替卦（同宫比和）：盘面与 oracle 一致', () => {
    const plain = jianXiang.filter((row) => row.ourTiGua === false)
    expect(plain.length).toBeGreaterThan(0)
    for (const row of plain) {
      expectGridMatches(row)
      expect(buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg }).tiGuaUsed).toBe(false)
    }
  })

  it('兼向且起替卦：oracle 无替卦能力，只断言我方确实起替卦（不比对盘面）', () => {
    const tiGua = jianXiang.filter((row) => row.ourTiGua === true)
    expect(tiGua.length).toBeGreaterThan(0)
    for (const row of tiGua) {
      expect(buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg }).tiGuaUsed).toBe(true)
    }
  })
})

describe('玄空格局：与 @soul-atelier/xuankong 交叉校验', () => {
  const xiaGua = rows.filter((row) => row.kind === '下卦')
  const NINE = ['坎', '坤', '震', '巽', '中', '乾', '兑', '艮', '离']

  it('216 局下卦：格局名称与命中宫位逐条一致（七星打劫未实现、城门另测，不参与比对）', () => {
    for (const row of xiaGua) {
      const result = detectXuanKongPatterns(
        buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg }),
      )
      const ours = result.hits
        .filter((hit) => !hit.code.startsWith('CHENG_MEN_'))
        .map((hit) => ({
          name: hit.name,
          palaces: hit.palaces.map((palace) => PALACES[palace as PalaceId].trigram).sort(),
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
      const theirs = row.hits
        .filter((hit) => !hit.name.includes('打劫'))
        .map((hit) => ({ name: hit.name, palaces: [...(hit.palaces ?? NINE)].sort() }))
        .sort((a, b) => a.name.localeCompare(b.name))
      expect(ours, `${row.yun}运 ${row.sitDeg}°`).toEqual(theirs)
    }
  })
})
