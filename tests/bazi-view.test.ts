/**
 * 八字工作台呈现层与导出报告测试。
 *
 * 覆盖：
 * - 时间锚点换算（北京时间字符串 ↔ UTC ISO，节令起点 + 2 分钟）；
 * - 七柱联排 / 四柱列 / 五行条取数；
 * - 流月内交运节点提示；
 * - 导出报告自包含、关键章节齐全、用户输入正确转义。
 */
import { describe, expect, it } from 'vitest'
import { computeBazi, buildBaziFlowMonths } from '@core/bazi'
import {
  DEFAULT_BAZI_FORM,
  addMinutesLocal,
  chinaLocalToIso,
  currentDayunIndex,
  dayunIndexForYear,
  formToInput,
  monthHasTransition,
  pillarColumns,
  sevenColumns,
  timelineNow,
  wuxingBars,
} from '@desktop/bazi/model'
import { renderBaziReportHtml } from '@desktop/report/bazi'

function sampleChart() {
  const r = computeBazi(formToInput({ ...DEFAULT_BAZI_FORM, name: '示例' }))
  if (!r.ok) throw new Error(r.message)
  return r.data
}

describe('八字工作台：呈现层辅助', () => {
  it('北京时间字符串与 UTC ISO 换算', () => {
    expect(chinaLocalToIso('2026-03-05 21:58:49')).toBe('2026-03-05T13:58:49.000Z')
    expect(chinaLocalToIso('2026-02-04 04:02:12')).toBe('2026-02-03T20:02:12.000Z')
    expect(chinaLocalToIso('bad')).toBeNull()
    expect(addMinutesLocal('2026-03-05 21:58:49', 2)).toBe('2026-03-05 22:00:49')
    expect(addMinutesLocal('2026-12-31 23:59:30', 2)).toBe('2027-01-01 00:01:30')
  })

  it('岁运重演时点：流月取节令起点 + 2 分钟，只选流年取立春 + 2 分钟', () => {
    const chart = sampleChart()
    const months = buildBaziFlowMonths(2026, chart.day_master.stem)
    expect(timelineNow(months[0], null)).toBe('2026-02-03T20:04:12.000Z')
    const liunian = chart.da_yun[0].liu_nian[0]
    expect(timelineNow(null, liunian)).toBe(chinaLocalToIso(addMinutesLocal(liunian.liunian_start_event.window_start, 2)))
    expect(timelineNow(null, null)).toBeNull()
  })

  it('四柱列与七柱联排取数一致', () => {
    const chart = sampleChart()
    const cols = pillarColumns(chart)
    expect(cols.map((c) => c.label)).toEqual(['年柱', '月柱', '日柱', '时柱'])
    expect(cols.map((c) => c.stem + c.branch)).toEqual(['庚午', '壬午', '辛亥', '癸巳'])
    expect(cols[0].shiShen).toBe('劫财')
    expect(cols[2].shiShen).toBe('日元')
    expect(cols[0].hidden.map((h) => h.stem)).toEqual(['丁', '己'])
    expect(cols[0].nayin).toBe('路旁土')
    expect(cols[0].shenSha).toContain('天乙贵人')

    const dayun = chart.da_yun[0]
    const liunian = dayun.liu_nian[0]
    const month = buildBaziFlowMonths(Number(liunian.year), chart.day_master.stem)[0]
    const seven = sevenColumns(chart, dayun, liunian, month)
    expect(seven.map((c) => c.label)).toEqual(['流月', '流年', '大运', '年柱', '月柱', '日柱', '时柱'])
    // 流月神煞未建立生产规则：保持 null，由界面显示「—」
    expect(seven[0].shenSha).toBeNull()
    expect(seven[1].shenSha).toEqual(liunian.shen_sha)
    expect(seven[2].stem + seven[2].branch).toBe(dayun.pillar)
    // 只传四柱也能出四列
    expect(sevenColumns(chart, null, null, null)).toHaveLength(4)
  })

  it('大运定位与流月内交运节点提示', () => {
    const chart = sampleChart()
    expect(dayunIndexForYear(chart, 1996)).toBe(0)
    expect(dayunIndexForYear(chart, 2005)).toBe(0)
    expect(dayunIndexForYear(chart, 2006)).toBe(1)
    // 1990 年生人 1996 年才起运：当前时间早已进入后面的大运，不应为 -1
    expect(currentDayunIndex(chart, new Date('2026-12-17T05:00:00Z'))).toBeGreaterThanOrEqual(0)

    // 构造一个「流月内含起运节点」的场景：2007 年戊寅大运起运在 2007-12-20 亥时
    const qiyunChart = computeBazi({
      birthday: '2005-03-15',
      birth_time: '10:00',
      gender: 'male',
      use_true_solar_time: false,
    })
    expect(qiyunChart.ok).toBe(true)
    if (!qiyunChart.ok) return
    const dy0 = qiyunChart.data.da_yun[0]
    const months = buildBaziFlowMonths(2007, qiyunChart.data.day_master.stem)
    const hits = months
      .map((m) => ({ m, hits: monthHasTransition(dy0, m) }))
      .filter((x) => x.hits.length)
    expect(hits.length).toBeGreaterThanOrEqual(1)
    expect(hits[0].hits.join('')).toMatch(/起运|运干转运支/)
    // 不含交运的月份不误报
    expect(monthHasTransition(dy0, months[0])).toEqual([])
  })

  it('五行条按木火土金水固定顺序且总和约 100%', () => {
    const chart = sampleChart()
    const bars = wuxingBars(chart)
    expect(bars.map((b) => b.element)).toEqual(['木', '火', '土', '金', '水'])
    const sum = bars.reduce((s, b) => s + b.percent, 0)
    expect(sum).toBeGreaterThan(99)
    expect(sum).toBeLessThan(101)
  })
})

describe('八字导出报告（自包含 HTML）', () => {
  it('包含命盘、大运、七柱、State Replay、判盘与出处边界', () => {
    const chart = sampleChart()
    const dayun = chart.da_yun[0]
    const liunian = dayun.liu_nian[0]
    const month = buildBaziFlowMonths(Number(liunian.year), chart.day_master.stem)[0]
    const html = renderBaziReportHtml(chart, {
      generatedAt: '2026-12-17 13:30:00',
      dayun,
      liunian,
      month,
      judgment: chart.blind_judgment,
    })
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    for (const section of [
      '八字命盘报告',
      '基本信息',
      '四柱命盘',
      '大运（盲派',
      '七柱联排',
      '第一主功 · 岁运状态重演',
      '盲派判盘',
      '排盘口径',
      '神煞（原局）',
      'ZHENYI-ORG/Zhenyi-bazi',
      '不构成医疗、投资、法律、婚姻或任何决策建议',
    ]) {
      expect(html, `报告缺少「${section}」`).toContain(section)
    }
    expect(html).toContain('>辛<')
    expect(html).toContain('>亥<')
    expect(html).toContain('流月')
    expect(html).not.toContain('<script')
  })

  it('用户可控文本（姓名）转义，不注入标签', () => {
    const chart = sampleChart()
    chart.name = undefined
    const html = renderBaziReportHtml(chart, { generatedAt: 'x' })
    expect(html).not.toContain('<img src=x')
    // 直接用含标签的字段验证转义入口（chart 的展示字段都走 escapeHtml）
    const poisoned = { ...chart, solar_date: '<img src=x onerror=alert(1)>' }
    const out = renderBaziReportHtml(poisoned as any, { generatedAt: 'x' })
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(out).not.toContain('<img src=x')
  })

  it('四柱直排无年份时报告不虚构大运流年', () => {
    const r = computeBazi({
      name: '直排',
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '己巳', month: '丙子', day: '丙寅', hour: '甲午' },
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const html = renderBaziReportHtml(r.data, { generatedAt: 'x' })
    expect(html).toContain('四柱直排未填写出生年份 / 起运，不生成大运与流年')
    expect(html).toContain('不虚构当前大运')
  })
})
