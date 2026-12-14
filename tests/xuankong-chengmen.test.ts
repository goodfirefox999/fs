/**
 * 城门（最小口径）双源对拍与黄金用例。
 *
 * fixture：tests/fixtures/xuankong-chengmen-oracles.json（432 行＝下卦 216 + 替卦 216）
 * 来源：@soul-atelier/xuankong v0.4.0 `chengMen`（MIT）与 Brhiza/mingyu `castleGate`（MIT）——
 * 两者只作对标 oracle，不引入为运行时依赖。
 *
 * 比对按集合：两源输出的条目顺序在 54 行不同（顺序差不是定义差）。
 */
import { describe, expect, it } from 'vitest'
import oracle from './fixtures/xuankong-chengmen-oracles.json'
import { buildXuanKong } from '@/core/engines/xuankong'
import { CHENG_MEN_CAVEAT, chengMenHits, detectXuanKongPatterns } from '@/core/engines/xuankongPatterns'
import { PALACES } from '@/core/constants/luoshu'
import type { PalaceId } from '@/core/types'

interface OracleRow {
  yun: number
  sit: string
  sitDeg: number
  kind: string
  facing: string
  soul: Array<{ role: string; gong: number }>
  mingyu: Array<{ role: string; gong: number }>
}

const rows = oracle.rows as unknown as OracleRow[]

function ourHits(yun: number, sittingDeg: number) {
  return chengMenHits(buildXuanKong({ period: yun, sittingDeg }))
}

function norm(list: Array<{ role: string; gong: number }>): string {
  return list
    .map((item) => `${item.role}@${item.gong}`)
    .sort()
    .join(',')
}

function oursAsRoleGong(yun: number, sittingDeg: number) {
  return ourHits(yun, sittingDeg).map((hit) => ({
    role: hit.name,
    gong: hit.palaces[0] as number,
  }))
}

describe('城门：与两套 oracle 全量对拍', () => {
  it('fixture 覆盖 216 下卦 + 216 替卦', () => {
    expect(rows.filter((row) => row.kind === '下卦')).toHaveLength(216)
    expect(rows.filter((row) => row.kind === '替卦')).toHaveLength(216)
  })

  it('432 行：我方城门命中与 soul-atelier、mingyu 两源集合一致（名称+宫位+正副）', () => {
    for (const row of rows) {
      const ours = norm(oursAsRoleGong(row.yun, row.sitDeg))
      expect(ours, `${row.yun}运 ${row.sitDeg}° ${row.kind} · soul`).toBe(norm(row.soul))
      expect(ours, `${row.yun}运 ${row.sitDeg}° ${row.kind} · mingyu`).toBe(norm(row.mingyu))
    }
  })

  it('两源自身集合一致（顺序差不算定义差）', () => {
    for (const row of rows) {
      expect(norm(row.soul), `${row.yun}运 ${row.sitDeg}°`).toBe(norm(row.mingyu))
    }
  })
})

describe('城门：黄金用例', () => {
  it('命中样例 1：1 运子山午向，正副城门同中（巽为正、坤为副）', () => {
    const hits = ourHits(1, 0)
    expect(hits.map((hit) => hit.name)).toEqual(['正城门', '副城门'])
    expect(hits[0]).toMatchObject({
      code: 'CHENG_MEN_ZHENG',
      palaces: [4],
      target: '巽宫（东南）',
    })
    expect(hits[1]).toMatchObject({
      code: 'CHENG_MEN_FU',
      palaces: [2],
      target: '坤宫（西南）',
    })
    expect(hits[0].basis).toContain('运盘星9入中')
    expect(hits[0].basis).toContain('旺星到位')
  })

  it('命中样例 2：1 运卯山酉向只中正城门（坤宫）', () => {
    const hits = ourHits(1, 90)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ name: '正城门', palaces: [2] })
  })

  it('命中样例 3：1 运甲山庚向只中副城门（乾宫）', () => {
    const hits = ourHits(1, 75)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ name: '副城门', palaces: [6] })
  })

  it('不命中样例 1：1 运壬山丙向', () => {
    expect(ourHits(1, 345)).toHaveLength(0)
  })

  it('不命中样例 2：1 运丑山未向', () => {
    expect(ourHits(1, 30)).toHaveLength(0)
  })

  it('正城门恒为与向首宫洛书数差 5 的邻宫，副城门为另一邻宫', () => {
    for (const row of rows) {
      const chart = buildXuanKong({ period: row.yun, sittingDeg: row.sitDeg })
      for (const hit of chengMenHits(chart)) {
        const isZheng = hit.name === '正城门'
        const diff = Math.abs((hit.palaces[0] as number) - chart.facing.palace)
        expect(diff === 5, `${row.yun}运 ${row.sitDeg}° ${hit.name}`).toBe(isZheng)
      }
    }
  })

  it('每条城门命中都带口径限制句、证据等级与核对状态，且并入格局清单', () => {
    const result = detectXuanKongPatterns(buildXuanKong({ period: 1, sittingDeg: 0 }))
    const hits = result.hits.filter((hit) => hit.code.startsWith('CHENG_MEN_'))
    expect(hits).toHaveLength(2)
    for (const hit of hits) {
      expect(hit.caveat).toBe(CHENG_MEN_CAVEAT)
      expect(hit.caveat).toContain('须结合实地门路、水口与来去水核实')
      expect(hit.caveat).toContain('不判定城门是否已开或已用')
      expect(hit.evidence).toBe('computed')
      expect(hit.verification).toBe('unverified')
      expect(hit.source.title).toContain('城门')
    }
    expect(result.implemented.join()).toContain('城门')
    expect(result.unimplemented.join()).toContain('假城门')
    expect(result.unimplemented.join()).toContain('换运')
  })

  it('命中宫位是可读的卦名与方位，不是裸数字', () => {
    const hit = ourHits(1, 0)[0]
    expect(hit.target).toBe(`${PALACES[hit.palaces[0] as PalaceId].trigram}宫（${PALACES[hit.palaces[0] as PalaceId].direction}）`)
  })
})
