/**
 * 年盘立春口径（2026-12-16 签核）。
 *
 * 年盘（年干支、入中、太岁/岁破/三煞方位）与年柱、玄空元运、流月同源：
 * 按日期的立春归属年取（立春当日及以后归当年，立春前归上一年），不再按公历年号。
 * 覆盖：核心工具、桌面排盘/推运、窗口报告排盘节、小程序报告锚点、单日/窗口导出。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  annualInfo,
  annualInfoForDate,
  annualInfoForEvent,
  annualSourceNote,
} from '@/core/engines/feixing'
import { periodForDate, periodFromYear } from '@/core/engines/xuankong'
import { liChunYearOfDate, yearGanZhiForDate, addDays } from '@/core/utils/date'
import { buildPaipanChart, buildPaipanReport } from '@core/paipan'
import { buildReport } from '@/core/engines/report'
import { migrateArchive } from '@/core/archive/migrate'
import { evaluateDay } from '@/core/zeri/evaluate'
import { buildZeRi, categoryLabel } from '@/core/engines/zeri'
import { renderReportHtml } from '@desktop/report/html'
import { renderWindowReportHtml } from '@desktop/report/window'
import { createState, toEvaluationInput, toQuery } from '@desktop/workbench'
import type { Archive } from '@/core/types'

const FIXTURES = path.resolve(__dirname, 'fixtures')

function annualYear(date: string) {
  return annualInfoForDate(date)
}

describe('年盘边界：立春当日切换', () => {
  it('2024-02-03 年盘癸卯/入中4/三煞西；2024-02-04 甲辰/入中3/三煞南', () => {
    const before = annualYear('2024-02-03')
    expect(before.year).toBe(2023)
    expect(before.yearGanZhi).toBe('癸卯')
    expect(before.centerStar).toBe(4)
    expect(before.taiSui).toBe('卯')
    expect(before.suiPo).toBe('酉')
    expect(before.sanShaDirection).toBe('西（申酉戌）')
    expect(before.sanShaMountains).toEqual(['申', '酉', '戌'])
    expect(periodForDate('2024-02-03')).toBe(8)

    const onLiChun = annualYear('2024-02-04')
    expect(onLiChun.year).toBe(2024)
    expect(onLiChun.yearGanZhi).toBe('甲辰')
    expect(onLiChun.centerStar).toBe(3)
    expect(onLiChun.taiSui).toBe('辰')
    expect(onLiChun.suiPo).toBe('戌')
    expect(onLiChun.sanShaDirection).toBe('南（巳午未）')
    expect(onLiChun.sanShaMountains).toEqual(['巳', '午', '未'])
    expect(periodForDate('2024-02-04')).toBe(9)
  })

  it('2027-01-15 归 2026 丙午；2030-01-01 归 2029 己酉', () => {
    const a = annualYear('2027-01-15')
    expect(a.year).toBe(2026)
    expect(a.yearGanZhi).toBe('丙午')
    expect(a.centerStar).toBe(1)
    expect(a.taiSui).toBe('午')
    expect(a.sanShaDirection).toBe('北（亥子丑）')

    const b = annualYear('2030-01-01')
    expect(b.year).toBe(2029)
    expect(b.yearGanZhi).toBe('己酉')
    expect(b.centerStar).toBe(7)
    expect(b.taiSui).toBe('酉')
    expect(b.sanShaDirection).toBe('东（寅卯辰）')
  })

  it('2020–2040 逐日不变式：年盘、年柱、元运同属立春归属年', () => {
    let date = '2020-01-01'
    const end = '2040-12-31'
    let count = 0
    while (date <= end) {
      const y = liChunYearOfDate(date)
      const info = annualInfoForDate(date)
      expect(info.year, date).toBe(y)
      expect(info.yearGanZhi, date).toBe(yearGanZhiForDate(date))
      expect(info.centerStar, date).toBe(annualInfo(y).centerStar)
      expect(periodForDate(date), date).toBe(periodFromYear(info.year))
      // 年支与年柱一致
      expect(info.taiSui, date).toBe(info.yearGanZhi.slice(1))
      count += 1
      date = addDays(date, 1)
    }
    expect(count).toBe(7671)
  })

  it('annualInfoForEvent：日期在年内按日期，缺日期或跨年日期退回年号并在文案写明', () => {
    const jan = annualInfoForEvent(2024, '2024-01-15')
    expect(jan.year).toBe(2023)
    expect(jan.yearGanZhi).toBe('癸卯')
    expect(annualSourceNote(2024, '2024-01-15')).toBe(
      '流年紫白年盘：按 2024-01-15 的立春归属年（2023 年）取，为癸卯年。',
    )

    const yearOnly = annualInfoForEvent(2024, null)
    expect(yearOnly).toEqual(annualInfo(2024))
    expect(annualSourceNote(2024, null)).toContain('按年号取（甲辰年）')
    expect(annualSourceNote(2024, null)).toContain('未做立春归属')

    // 日期不在用事年内：与 periodForEvent 同一边界，不拿别年日期冒充
    expect(annualInfoForEvent(2024, '2025-06-01')).toEqual(annualInfo(2024))
    expect(annualSourceNote(2024, '2025-06-01')).toContain('未做立春归属')
  })
})

describe('年盘口径影响面全覆盖', () => {
  it('桌面推运/排盘：2024 年 1 月年盘与元运同归 2023/八运，2 月归 2024/九运', () => {
    const janChart = buildPaipanChart({ sittingDeg: 0, year: 2024, asOfDate: '2024-01-15' })
    expect(janChart.period).toBe(8)
    expect(janChart.annual.year).toBe(2023)
    expect(janChart.annual.yearGanZhi).toBe('癸卯')
    expect(janChart.monthly?.monthGanZhi).toBe('乙丑')
    const janReport = buildPaipanReport({ mountShan: '子', sittingDeg: 0, year: 2024, asOfDate: '2024-01-15' })
    const feiXing = janReport.schools.find((school) => school.school === 'FEI_XING')!
    expect(feiXing.subRules[0].reasons.join()).toContain('2023 年（癸卯）')
    expect(janReport.notes).toContain(
      '流年紫白年盘：按 2024-01-15 的立春归属年（2023 年）取，为癸卯年。',
    )

    const febChart = buildPaipanChart({ sittingDeg: 0, year: 2024, asOfDate: '2024-02-15' })
    expect(febChart.period).toBe(9)
    expect(febChart.annual.year).toBe(2024)
    expect(febChart.annual.yearGanZhi).toBe('甲辰')
    expect(febChart.monthly?.monthGanZhi).toBe('丙寅')
  })

  it('小程序报告锚点：锚点 2026-01-01 的年盘为 2025 乙巳（入中2、三煞东），与九运/戊子月同源', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'archive-v4.json'), 'utf8')) as Archive
    const archive = migrateArchive(raw)
    const report = buildReport(archive, { unlocked: true, contents: null })
    expect(report.annual.year).toBe(2025)
    expect(report.annual.yearGanZhi).toBe('乙巳')
    expect(report.annual.centerStar).toBe(2)
    expect(report.annual.taiSui).toBe('巳')
    expect(report.annual.sanShaDirection).toBe('东（寅卯辰）')
    expect(report.monthly?.monthGanZhi).toBe('戊子')
    expect(annualSourceNote(archive.eventYear, archive.asOfDate ?? null)).toBe(
      '流年紫白年盘：按 2026-01-01 的立春归属年（2025 年）取，为乙巳年。',
    )
    // 锚点落在同一年内时，盘面的年星层与年盘同源
    expect(report.chart.palaces[0].annual).toBe(report.annual.chart.byPalace[report.chart.palaces[0].palace])
  })

  it('窗口报告排盘节：1 月用事日期带出年盘来源说明与 2023 癸卯年盘', () => {
    const state = createState()
    state.startDate = '2024-01-15'
    state.daysCount = 30
    state.mountShan = '午'
    state.sittingDeg = 180
    const result = buildZeRi(toQuery(state))
    const paipan = buildPaipanReport({
      mountShan: state.mountShan,
      sittingDeg: state.sittingDeg,
      year: 2024,
      asOfDate: '2024-01-15',
    })
    const paipanChart = buildPaipanChart({ sittingDeg: state.sittingDeg, year: 2024, asOfDate: '2024-01-15' })
    const html = renderWindowReportHtml(result, {
      generatedAt: '2026-12-16 00:00',
      taskLabel: categoryLabel(state.category),
      mountShan: state.mountShan,
      sittingDeg: state.sittingDeg,
      startDate: state.startDate,
      daysCount: state.daysCount,
      paipan,
      paipanChart,
    })
    expect(html).toContain('流年紫白年盘：按 2024-01-15 的立春归属年（2023 年）取，为癸卯年。')
    expect(html).toContain('2023 年（癸卯）')
    expect(html).not.toContain('2024 年（甲辰）')
  })

  it('单日导出：1 月日课带年盘口径行，年柱与年盘同归 2023 癸卯', () => {
    const evaluation = evaluateDay({
      date: '2024-01-15',
      category: 'YANG_DONGTU',
      mountShan: '午',
      sittingDeg: 180,
      eventYear: 2024,
      hourBranch: '午',
      subjects: [],
      deceased: [],
    })
    expect(evaluation.facts.pillars.year.ganZhi).toBe('癸卯')
    const note = annualSourceNote(2024, '2024-01-15')
    const html = renderReportHtml(evaluation, {
      generatedAt: '2026-12-16 00:00',
      taskLabel: '动土修造',
      mountShan: '午',
      sittingDeg: 180,
      annualNote: note,
    })
    expect(html).toContain('年盘口径')
    expect(html).toContain(note)
    expect(html).toContain('癸卯')
  })

  it('桌面工作台状态：单日导出参数与年度口径一致（通过 toEvaluationInput 的日期）', () => {
    const state = createState()
    state.startDate = '2026-03-01'
    state.daysCount = 30
    const evaluation = evaluateDay({
      date: '2026-02-03',
      ...toEvaluationInput(state, '2026-02-03'),
    })
    expect(evaluation.facts.pillars.year.ganZhi).toBe('乙巳')
    expect(annualInfoForDate('2026-02-03').yearGanZhi).toBe('乙巳')
  })
})
