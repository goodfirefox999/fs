/**
 * 排盘页盘面：玄空九宫 + 流年/流月叠加 + 格局判定层。
 *
 * 与报告页 `buildReport` 同一套装配口径，只是入口参数不同：
 * 桌面工作台没有小程序那套 `Archive`，只有坐向、用事年与扫描起始日。
 * 盘面数值一律来自既有引擎，这里只做装配，不重算、不改口径。
 */
import type { AnnualInfo, MonthlyInfo, XuanKongChart, XuanKongPatternResult } from '../types'
import { annualInfoForEvent, monthlyForDate } from '../engines/feixing'
import { buildXuanKong, periodForEvent, type WuHuangPolicy } from '../engines/xuankong'
import { detectXuanKongPatterns } from '../engines/xuankongPatterns'

export interface PaipanChartInput {
  sittingDeg: number
  /** 用事年份：决定年盘与（无日期时的）元运的立春归属年 */
  year: number
  /**
   * 用事日期（YYYY-MM-DD，可选）：落在用事年内时元运按它的立春归属年取，
   * 否则按年号取。缺省＝只有年号。
   */
  asOfDate?: string | null
  /** 流月所属日期；缺省＝用事日期落在用事年内时取它，否则不出月盘 */
  monthlyDate?: string | null
  wuHuangPolicy?: WuHuangPolicy
}

export interface PaipanChart {
  chart: XuanKongChart
  patterns: XuanKongPatternResult
  annual: AnnualInfo
  monthly?: MonthlyInfo
  /** 实际采用的元运（1–9） */
  period: number
}

export function buildPaipanChart(input: PaipanChartInput): PaipanChart {
  const period = periodForEvent(input.year, input.asOfDate)
  const chart = buildXuanKong({
    period,
    sittingDeg: input.sittingDeg,
    wuHuangPolicy: input.wuHuangPolicy,
  })
  const annual = annualInfoForEvent(input.year, input.asOfDate)
  const inEventYear =
    Boolean(input.asOfDate) && Number((input.asOfDate as string).slice(0, 4)) === input.year
  const monthDate = input.monthlyDate ?? (inEventYear ? (input.asOfDate as string) : null)
  const monthly = monthDate ? monthlyForDate(monthDate) : undefined
  chart.palaces.forEach((palace) => {
    palace.annual = annual.chart.byPalace[palace.palace]
    if (monthly) palace.monthly = monthly.chart.byPalace[palace.palace]
  })
  return { chart, patterns: detectXuanKongPatterns(chart), annual, monthly, period }
}
