import { describe, expect, it } from 'vitest'
import { buildChain } from '@/core/engines/chain'
import { buildReport } from '@/core/engines/report'
import { periodFromYear } from '@/core/engines/xuankong'
import type { Archive } from '@/core/types'

/**
 * 判断链：形峦 → 理气 → 择日。
 * 关键契约：缺输入必须显式降级（partial / missing）并给出 blocker，
 * 不能让「没有形峦数据」和「形峦没问题」在界面上长得一样。
 */

function archive(patch: Partial<Archive> = {}): Archive {
  const eventYear = 2026
  return {
    id: 'a_chain',
    mode: 'YANG',
    title: '测试',
    eventYear,
    period: periodFromYear(eventYear) as Archive['period'],
    reading: {
      facingDeg: 180,
      mountDeg: 0,
      northType: 'MAGNETIC',
      declination: 0,
      stability: 0,
      inputMethod: 'MANUAL_DEG',
      uncertainty: 1,
    },
    createdAt: 1,
    updatedAt: 1,
    schemaVersion: 3,
    asOfDate: '2026-06-01',
    rulePackVersion: 'test',
    inputHash: 'x',
    yang: { propertyType: 'RESIDENTIAL', members: [] },
    ...patch,
  } as Archive
}

function chainOf(a: Archive) {
  return buildChain(a, buildReport(a, { unlocked: true, contents: null }))
}

describe('判断链', () => {
  it('三段顺序固定为 形峦 → 理气 → 择日', () => {
    const chain = chainOf(archive())
    expect(chain.stages.map((s) => s.id)).toEqual(['xingluan', 'liqi', 'zeri'])
    expect(chain.stages.map((s) => s.step)).toEqual([1, 2, 3])
    expect(chain.principle).toContain('形峦为体')
  })

  it('阳宅没有外局数据时，形峦必须是 missing 且带 blocker', () => {
    const chain = chainOf(archive())
    const xingluan = chain.stages[0]
    expect(xingluan.status).toBe('missing')
    expect(xingluan.blockers.length).toBeGreaterThan(0)
    expect(xingluan.summary).toContain('尚未采集')
  })

  it('阳宅未录入居住者时，理气降级为 partial 并说明缺什么', () => {
    const chain = chainOf(archive())
    const liqi = chain.stages[1]
    expect(liqi.status).toBe('partial')
    expect(liqi.blockers.join('')).toContain('居住者')
  })

  it('阴宅有入首龙时形峦 ready，缺入首龙时 partial 且点名补龙', () => {
    const base: Partial<Archive> = {
      mode: 'YIN',
      yang: undefined,
      yin: {
        monumentType: 'SINGLE',
        deceased: [],
        descendants: [],
        terrain: { backSupport: 'STRONG', frontView: 'OPEN', leftRight: 'BALANCED' },
      },
    }
    const without = chainOf(archive(base))
    expect(without.stages[0].status).toBe('partial')
    expect(without.stages[0].blockers.join('')).toContain('入首龙')

    const withDragon = chainOf(
      archive({ ...base, yin: { ...(base.yin as NonNullable<Archive['yin']>), incomingDragon: '艮' } }),
    )
    expect(withDragon.stages[0].status).toBe('ready')
    expect(withDragon.stages[0].summary).toContain('入首龙艮山')
  })

  it('手动输入的坐向必须在理气段留下可信度提示', () => {
    const chain = chainOf(archive())
    const liqi = chain.stages[1]
    expect(liqi.notes.join('')).toContain('手动输入度数')
  })

  it('未采样读数时，下一步必须给出「用罗盘复测」', () => {
    const chain = chainOf(archive())
    expect(chain.nextSteps.some((s) => s.action === 'compass')).toBe(true)
  })

  it('headline 覆盖三段状态', () => {
    const chain = chainOf(archive())
    expect(chain.headline).toContain('形峦')
    expect(chain.headline).toContain('理气')
    expect(chain.headline).toContain('择日')
  })
})
