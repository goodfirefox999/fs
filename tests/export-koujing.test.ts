/**
 * 导出复验（口径全开）：晚子时归次日 + 真太阳时（日柱与时柱都按）+ 经度。
 *
 * 钉住：窗口报告与单日报告都原样带出同一句 `kouJingLine`，且结论/计数来自同一份
 * 口径下的评估与扫描结果（不再出现报告口径行与盘面结论各说各话）。
 */
import { describe, expect, it } from 'vitest'
import { buildZeRi, categoryLabel } from '@/core/engines/zeri'
import { evaluateDay } from '@/core/zeri/evaluate'
import { kouJingLine, resolveCourseHour } from '@/core/zeri/koujing'
import { annualSourceNote } from '@/core/engines/feixing'
import { createState, toEvaluationInput, toQuery } from '@desktop/workbench'
import { renderReportHtml } from '@desktop/report/html'
import { renderWindowReportHtml } from '@desktop/report/window'
import { CONSENSUS_LABEL } from '@desktop/report/shared'

function fullKouJingState() {
  const state = createState()
  state.startDate = '2026-03-01'
  state.daysCount = 90
  state.category = 'YANG_DONGTU'
  state.mountShan = '午'
  state.sittingDeg = 180
  state.subjects = [{ label: '主命1', date: '1975-06-01', gender: 'M' }]
  state.hourClock = '00:30'
  state.lateZiMode = 'NEXT_DAY'
  state.trueSolarMode = 'DAY_AND_HOUR'
  state.longitudeDeg = 104.06
  return state
}

describe('导出复验：口径全开', () => {
  const state = fullKouJingState()
  const line = kouJingLine({
    lateZiMode: state.lateZiMode,
    trueSolarMode: state.trueSolarMode,
    hourClock: state.hourClock,
    longitudeDeg: state.longitudeDeg,
  })
  const course = resolveCourseHour({
    date: '2026-03-01',
    hourBranch: null,
    hourClock: state.hourClock,
    lateZiMode: state.lateZiMode,
    trueSolarMode: state.trueSolarMode,
    longitudeDeg: state.longitudeDeg,
  })

  it('口径行写明三项都已生效', () => {
    expect(line).toContain('晚子时＝归次日')
    expect(line).toContain('真太阳时＝日柱与时柱都按真太阳时')
    expect(line).not.toContain('未生效')
    expect(course.trueSolarApplied).toBe(true)
    expect(course.lateZiApplied).toBe(true)
    expect(course.factsDate).toBe('2026-03-01')
    expect(course.hourBranch).toBe('子')
  })

  it('窗口报告与单日报告带同一句口径行，结论与扫描结果一致', () => {
    const result = buildZeRi(toQuery(state))
    expect(result.scanned).toBe(90)
    expect(result.items.length).toBeGreaterThan(0)

    const date = result.items[0].solarDate
    const evaluation = evaluateDay({ date, ...toEvaluationInput(state, date) })

    // 单日报告：口径行原样出现；结论与 evaluation 的仲裁结果一致
    const annualNote = annualSourceNote(Number(date.slice(0, 4)), date)
    const dayHtml = renderReportHtml(evaluation, {
      generatedAt: '2026-12-15 00:00',
      taskLabel: categoryLabel(state.category),
      mountShan: state.mountShan,
      sittingDeg: state.sittingDeg,
      kouJing: line,
      annualNote,
      windowNote: `${state.startDate} 起 ${state.daysCount} 天`,
    })
    expect(dayHtml).toContain(line)
    expect(dayHtml).toContain('年盘口径')
    expect(dayHtml).toContain(annualNote)
    expect(dayHtml).toContain(CONSENSUS_LABEL[evaluation.arbitration.consensus])
    expect(dayHtml).toContain(date)
    if (evaluation.dasha.rejected) expect(dayHtml).toContain('不进入五派评分')

    // 窗口报告：口径行在筛选说明里；概览计数与扫描结果一致，候选日含该日
    const windowHtml = renderWindowReportHtml(result, {
      generatedAt: '2026-12-15 00:00',
      taskLabel: categoryLabel(state.category),
      mountShan: state.mountShan,
      sittingDeg: state.sittingDeg,
      startDate: state.startDate,
      daysCount: state.daysCount,
      policyNotes: [line],
    })
    expect(windowHtml).toContain(line)
    expect(windowHtml).toContain(`<b>${result.scanned}</b><span>扫描天数`)
    expect(windowHtml).toContain(`<b>${result.rejected}</b><span>前置层排除`)
    expect(windowHtml).toContain(`<td class="serif">${date}</td>`)
    // 两份导出的口径行逐字相同
    expect(dayHtml.includes(line) && windowHtml.includes(line)).toBe(true)
  })
})
