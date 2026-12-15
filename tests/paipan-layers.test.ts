/**
 * 九宫分层开关（A7）核心层回归锁。
 *
 * 钉住：七层 id 与默认全显、非法值拒绝、切换保持声明顺序、
 * 分层状态文案、盘面格按层取数（关闭层连数值都不返回）、排盘盘面装配。
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_LAYERS,
  PALACE_LAYERS,
  PALACE_LAYER_LABELS,
  PATTERN_RULE_PREFIX,
  isLayerOn,
  isPatternRuleId,
  layerVisibility,
  layersNote,
  normalizeLayers,
  palaceCellsOf,
  toggleLayer,
} from '@core/paipan/layers'
import { buildPaipanChart } from '@core/paipan/chart'
import { buildPaipanReport } from '@core/paipan/report'
import { buildXuanKong } from '@core/engines/xuankong'
import { annualInfo, monthlyForDate } from '@core/engines/feixing'
import { buildZeRi } from '@core/engines/zeri'
import { renderWindowReportHtml } from '@desktop/report/window'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

describe('分层模型', () => {
  it('七层齐全，默认全显', () => {
    expect(PALACE_LAYERS).toEqual(['yun', 'shan', 'xiang', 'annual', 'monthly', 'bazhai', 'patterns'])
    expect(DEFAULT_LAYERS).toEqual([...PALACE_LAYERS])
    expect(Object.keys(PALACE_LAYER_LABELS).sort()).toEqual([...PALACE_LAYERS].sort())
  })

  it('normalizeLayers：非法值与重复一律报错；顺序固定为声明顺序', () => {
    expect(normalizeLayers(['xiang', 'yun'])).toEqual(['yun', 'xiang'])
    expect(normalizeLayers([])).toEqual([])
    expect(() => normalizeLayers('yun')).toThrow(/数组/)
    expect(() => normalizeLayers(['yun', 'nope'])).toThrow(/非法/)
    expect(() => normalizeLayers(['yun', 'yun'])).toThrow(/重复/)
  })

  it('toggleLayer：开关一层，其余层与顺序不变', () => {
    const off = toggleLayer(DEFAULT_LAYERS, 'shan')
    expect(off).toEqual(['yun', 'xiang', 'annual', 'monthly', 'bazhai', 'patterns'])
    expect(toggleLayer(off, 'shan')).toEqual([...DEFAULT_LAYERS])
    expect(isLayerOn(off, 'shan')).toBe(false)
    expect(isLayerOn(off, 'yun')).toBe(true)
  })

  it('layerVisibility 与 layersNote 如实反映显示与隐藏', () => {
    expect(layerVisibility(DEFAULT_LAYERS)).toEqual({
      yun: true,
      shan: true,
      xiang: true,
      annual: true,
      monthly: true,
      bazhai: true,
      patterns: true,
    })
    expect(layersNote(DEFAULT_LAYERS)).toContain('全显')
    const note = layersNote(toggleLayer(DEFAULT_LAYERS, 'annual'))
    expect(note).toContain('已隐藏 流年')
    expect(note).toContain('运盘')
    expect(layersNote([])).toContain('全部隐藏')
  })

  it('isPatternRuleId：只认格局判定层条目', () => {
    expect(isPatternRuleId(`${PATTERN_RULE_PREFIX}_SAN_BAN`)).toBe(true)
    expect(isPatternRuleId(`${PATTERN_RULE_PREFIX}_SCOPE`)).toBe(true)
    expect(isPatternRuleId('XK_PATTERN')).toBe(false)
    expect(isPatternRuleId('XK_PERIOD')).toBe(false)
    expect(isPatternRuleId('BZ_MING_GUA_MATCH')).toBe(false)
  })
})

describe('盘面格按层取数', () => {
  const chart = buildXuanKong({ period: 8, sittingDeg: 0 })
  const annual = annualInfo(2026)
  const monthly = monthlyForDate('2026-03-01')
  chart.palaces.forEach((palace) => {
    palace.annual = annual.chart.byPalace[palace.palace]
    palace.monthly = monthly.chart.byPalace[palace.palace]
  })

  it('默认全显：九格按洛书排布，五层数值齐全', () => {
    const cells = palaceCellsOf(chart, DEFAULT_LAYERS)
    expect(cells.map((cell) => cell.palace)).toEqual([4, 9, 2, 3, 5, 7, 8, 1, 6])
    for (const cell of cells) {
      expect(cell.yun).toBeTypeOf('number')
      expect(cell.shan).toBeTypeOf('number')
      expect(cell.xiang).toBeTypeOf('number')
      expect(cell.annual).toBeTypeOf('number')
      expect(cell.monthly).toBeTypeOf('number')
    }
  })

  it('逐层关闭：只去掉该层数值，其余不动', () => {
    for (const id of ['yun', 'shan', 'xiang', 'annual', 'monthly'] as const) {
      const cells = palaceCellsOf(chart, toggleLayer(DEFAULT_LAYERS, id))
      for (const cell of cells) {
        expect(cell[id], `${id} 应被去掉`).toBeUndefined()
        for (const other of ['yun', 'shan', 'xiang', 'annual', 'monthly'] as const) {
          if (other === id) continue
          expect(cell[other], `${other} 应保留`).toBeTypeOf('number')
        }
      }
    }
  })

  it('区块层（八宅、格局）不影响格内数值', () => {
    const cells = palaceCellsOf(chart, toggleLayer(toggleLayer(DEFAULT_LAYERS, 'bazhai'), 'patterns'))
    expect(cells.every((cell) => cell.shan !== undefined && cell.yun !== undefined)).toBe(true)
  })

  it('盘面没有流年/流月数据时，层开着也不编数', () => {
    const bare = buildXuanKong({ period: 8, sittingDeg: 0 })
    const cells = palaceCellsOf(bare, DEFAULT_LAYERS)
    expect(cells.every((cell) => cell.annual === undefined && cell.monthly === undefined)).toBe(true)
  })
})

describe('排盘盘面装配', () => {
  it('带用事日期：元运与年盘按立春归属年，流年/流月同源', () => {
    const result = buildPaipanChart({ sittingDeg: 0, year: 2024, asOfDate: '2024-02-03' })
    expect(result.period).toBe(8)
    // 2024-02-03 尚未立春：归 2023 癸卯年（入中 4、三煞西），与八运/癸卯年丑月同源
    expect(result.annual.year).toBe(2023)
    expect(result.annual.yearGanZhi).toBe('癸卯')
    expect(result.annual.centerStar).toBe(4)
    expect(result.annual.sanShaDirection).toBe('西（申酉戌）')
    expect(result.monthly?.monthGanZhi).toBe('乙丑')
    expect(result.monthly).toBeDefined()
    expect(result.chart.palaces.every((palace) => palace.annual !== undefined)).toBe(true)
    expect(result.chart.palaces.every((palace) => palace.monthly !== undefined)).toBe(true)
    expect(result.patterns.hits.length).toBeGreaterThanOrEqual(0)
  })

  it('只有年号：按年号取运，不出月盘', () => {
    const result = buildPaipanChart({ sittingDeg: 0, year: 2024 })
    expect(result.period).toBe(9)
    expect(result.monthly).toBeUndefined()
    expect(result.chart.palaces.every((palace) => palace.monthly === undefined)).toBe(true)
  })

  it('日期不在用事年内：元运按年号取，月盘不跨年硬套', () => {
    const result = buildPaipanChart({ sittingDeg: 0, year: 2024, asOfDate: '2023-12-01' })
    expect(result.period).toBe(9)
    expect(result.monthly).toBeUndefined()
  })
})

describe('窗口导出：按分层渲染并注明分层状态', () => {
  const result = buildZeRi({
    startDate: '2026-03-01',
    daysCount: 30,
    category: 'YANG_RUZHAI',
    mountShan: '午',
    familyBirths: [],
    eventYear: 2026,
  })
  const paipan = buildPaipanReport({
    mountShan: '午',
    sittingDeg: 180,
    year: 2026,
    asOfDate: '2026-03-01',
  })
  const paipanChart = buildPaipanChart({ sittingDeg: 180, year: 2026, asOfDate: '2026-03-01' })
  const base = {
    generatedAt: '2026-03-01 00:00',
    taskLabel: '入宅安床',
    mountShan: '午',
    sittingDeg: 180,
    startDate: '2026-03-01',
    daysCount: 30,
  }
  const boardOf = (html: string) => {
    const start = html.indexOf('九宫盘面')
    return html.slice(start, html.indexOf('</table>', start))
  }

  it('默认全显：出盘面表、分层状态行、八宅卡片与格局条目', () => {
    const html = renderWindowReportHtml(result, { ...base, paipan, paipanChart })
    expect(html).toContain('九宫盘面')
    expect(html).toContain('分层：全显')
    expect(html).toContain('>八宅<')
    expect(html).toContain('正零神方位')
    expect(boardOf(html)).toContain('山 ')
    expect(boardOf(html)).toContain('运 ')
  })

  it('关闭八宅与格局层：卡片与格局条目不渲染，分层状态写明已隐藏', () => {
    const layers = toggleLayer(toggleLayer(DEFAULT_LAYERS, 'bazhai'), 'patterns')
    const html = renderWindowReportHtml(result, { ...base, paipan, paipanChart, layers })
    expect(html).toContain('已隐藏 八宅、格局命中标记')
    expect(html).not.toContain('>八宅<')
    expect(html).not.toContain('正零神方位')
  })

  it('关闭盘面层：盘面表里不再出现该层数值', () => {
    const html = renderWindowReportHtml(result, {
      ...base,
      paipan,
      paipanChart,
      layers: toggleLayer(DEFAULT_LAYERS, 'shan'),
    })
    expect(html).toContain('已隐藏 山盘')
    expect(boardOf(html)).not.toContain('山 ')
    expect(boardOf(html)).toContain('向 ')
  })
})

describe('三端同源', () => {
  it('小程序盘面、报告页、桌面盘面、排盘页与导出都引用同一套分层模型', () => {
    for (const file of [
      'src/components/PalaceGrid.vue',
      'src/pages/report/index.vue',
      'desktop/src/components/PaipanGrid.vue',
      'desktop/src/views/PaipanView.vue',
      'desktop/src/report/window.ts',
    ]) {
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8')
      expect(text, `${file} 应引用 core/paipan/layers`).toContain('paipan/layers')
    }
  })
})
