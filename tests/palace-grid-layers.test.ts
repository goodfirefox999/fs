// @vitest-environment jsdom
/**
 * 九宫分层开关（A7）回归锁。
 *
 * 钉住：默认全显时盘面渲染与改动前逐字节一致（golden 为改动前捕获）、
 * 逐层关闭后对应数值不再出现在渲染里、格局层关闭时中宫格局标签不渲染。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PalaceGrid from '@/components/PalaceGrid.vue'
import { buildXuanKong } from '@core/engines/xuankong'
import { annualInfo, monthlyForDate } from '@core/engines/feixing'
import { DEFAULT_LAYERS, toggleLayer, type PalaceLayerId } from '@core/paipan/layers'
import type { XuanKongChart } from '@core/types'

const GOLDEN = fs.readFileSync(
  path.resolve(__dirname, 'fixtures/palace-grid-default.html'),
  'utf8',
)

function chartWithLayers(): XuanKongChart {
  const chart = buildXuanKong({ period: 8, sittingDeg: 0 })
  const annual = annualInfo(2026)
  const monthly = monthlyForDate('2026-03-01')
  chart.palaces.forEach((palace) => {
    palace.annual = annual.chart.byPalace[palace.palace]
    palace.monthly = monthly.chart.byPalace[palace.palace]
  })
  return chart
}

function render(layers?: PalaceLayerId[]): string {
  return mount(PalaceGrid, {
    props: layers ? { chart: chartWithLayers(), selected: 5, layers } : { chart: chartWithLayers(), selected: 5 },
  }).html()
}

describe('九宫分层：默认态与改动前逐字节一致', () => {
  it('缺省分层（全显）渲染与 golden 逐字节相同', () => {
    expect(render()).toBe(GOLDEN)
  })

  it('显式传入默认全显与缺省渲染相同', () => {
    expect(render([...DEFAULT_LAYERS])).toBe(GOLDEN)
  })

  it('默认态仍含全部五层数值与中宫格局标签', () => {
    expect(GOLDEN.match(/class="foot-item">运/g)?.length).toBe(9)
    expect(GOLDEN.match(/class="foot-item">年/g)?.length).toBe(9)
    expect(GOLDEN.match(/class="foot-item">月/g)?.length).toBe(9)
    expect(GOLDEN.match(/class="star-label">山/g)?.length).toBe(9)
    expect(GOLDEN.match(/class="star-label">向/g)?.length).toBe(9)
    expect(GOLDEN).toContain('center-pattern')
  })
})

describe('九宫分层：逐层关闭', () => {
  const cases: Array<{ id: PalaceLayerId; marker: RegExp }> = [
    { id: 'yun', marker: /class="foot-item">运/g },
    { id: 'shan', marker: /class="star-label">山/g },
    { id: 'xiang', marker: /class="star-label">向/g },
    { id: 'annual', marker: /class="foot-item">年/g },
    { id: 'monthly', marker: /class="foot-item">月/g },
  ]

  for (const item of cases) {
    it(`关闭「${item.id}」后该层数值不再渲染，其余层不变`, () => {
      const html = render(toggleLayer(DEFAULT_LAYERS, item.id))
      expect(html.match(item.marker)).toBeNull()
      for (const other of cases) {
        if (other.id === item.id) continue
        expect(html.match(other.marker)?.length, `${other.id} 应仍渲染`).toBe(9)
      }
    })
  }

  it('关闭「格局命中标记」后中宫格局标签不渲染', () => {
    const html = render(toggleLayer(DEFAULT_LAYERS, 'patterns'))
    expect(html).not.toContain('center-pattern')
    expect(html.match(/class="foot-item">运/g)?.length).toBe(9)
  })

  it('关闭「八宅」不影响盘面格内数值（八宅是对照表区块）', () => {
    const html = render(toggleLayer(DEFAULT_LAYERS, 'bazhai'))
    expect(html.match(/class="star-label">山/g)?.length).toBe(9)
    expect(html).toContain('center-pattern')
  })

  it('全部关闭后只剩宫位方位', () => {
    const html = render([])
    expect(html).toContain('class="direction"')
    expect(html).not.toContain('class="star-label"')
    expect(html).not.toContain('class="foot-item"')
    expect(html).not.toContain('center-pattern')
  })
})
