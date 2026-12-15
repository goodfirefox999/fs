/**
 * 推运（B5）：排盘页按所选年份（及月份）重算流年/流月飞星、太岁/岁破/三煞方位与玄空元运。
 *
 * 纪律：
 * - 推运只是「换个时间看盘」：**不改档案、不进 `inputHash`**，退出推运即恢复用事年份的盘。
 * - 元运跟立春口径不变：选了月份时按该月 15 日的立春归属年取运，未选月份时按年号取。
 *   取 15 日是因为「交节当日换月」，月中不受交节边界影响，流月与元运都不会在月首月尾跳变。
 * - 界面必须明示推运年份与档案用事年份的区别，不得让用户把推运盘当成档案结论。
 */
import { liChunYearOfDate } from '../utils/date'
import { periodForDate, periodFromYear } from '../engines/xuankong'

export const TUIYUN_YEAR_MIN = 1900
export const TUIYUN_YEAR_MAX = 2100
/** 流月取所选月份的这一天：月中，避开交节边界。 */
export const TUIYUN_DAY = 15

export interface TuiYunSelection {
  /** 是否处于推运 */
  active: boolean
  year: number
  /** 1–12；null＝只看流年，不出流月 */
  month: number | null
}

export class TuiYunError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TuiYunError'
  }
}

function checkYear(year: unknown): number {
  if (typeof year !== 'number' || !Number.isInteger(year)) {
    throw new TuiYunError(`推运年份非法：${JSON.stringify(year)}`)
  }
  if (year < TUIYUN_YEAR_MIN || year > TUIYUN_YEAR_MAX) {
    throw new TuiYunError(`推运年份超出 ${TUIYUN_YEAR_MIN}–${TUIYUN_YEAR_MAX}：${year}`)
  }
  return year
}

function checkMonth(month: unknown): number | null {
  if (month === null || month === undefined) return null
  if (typeof month !== 'number' || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new TuiYunError(`推运月份非法：${JSON.stringify(month)}`)
  }
  return month
}

/** 校验一组推运选择；非法一律报错，不静默取整。 */
export function normalizeTuiYun(value: unknown): TuiYunSelection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TuiYunError('推运选择必须是对象')
  }
  const raw = value as Record<string, unknown>
  if (typeof raw.active !== 'boolean') throw new TuiYunError('推运开关必须是布尔值')
  return {
    active: raw.active,
    year: checkYear(raw.year),
    month: checkMonth(raw.month),
  }
}

/** 推运日期：选了月份取该月 15 日；未选月份返回 null（元运按年号取、不出流月）。 */
export function tuiYunDate(selection: TuiYunSelection): string | null {
  const { year, month } = normalizeTuiYun(selection)
  if (month === null) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(TUIYUN_DAY).padStart(2, '0')}`
}

/** 推运生效时交给盘面与四派报告的年份与日期。 */
export function tuiYunInput(selection: TuiYunSelection): { year: number; asOfDate: string | null } {
  const normalized = normalizeTuiYun(selection)
  return { year: normalized.year, asOfDate: tuiYunDate(normalized) }
}

/** 说明区里引擎那行元运来源的前缀；推运时这一行要换成推运口径的说法。 */
export const PERIOD_NOTE_PREFIX = '玄空元运：'

/** 推运时的元运来源说明：写清按哪个日期的立春归属年取，以及档案用事年份没变。 */
export function tuiYunPeriodNote(selection: TuiYunSelection, archiveYear: number): string {
  const { year, month } = normalizeTuiYun(selection)
  const date = tuiYunDate(selection)
  if (date === null) {
    return (
      `${PERIOD_NOTE_PREFIX}推运年份 ${year} 未选月份，按年号取，为 ${periodFromYear(year)} 运，未做立春归属；` +
      `档案用事年份为 ${archiveYear} 年。`
    )
  }
  return (
    `${PERIOD_NOTE_PREFIX}推运时间 ${date}（${year} 年 ${month} 月取 ${TUIYUN_DAY} 日）的立春归属年` +
    `（${liChunYearOfDate(date)} 年）取，为 ${periodForDate(date)} 运；档案用事年份为 ${archiveYear} 年。`
  )
}

/** 推运横幅：明示推运年份与档案用事年份的区别。 */
export function tuiYunBanner(selection: TuiYunSelection, archiveYear: number): string {
  const { year, month } = normalizeTuiYun(selection)
  const scope = month === null ? `${year} 年（未选月份，不出流月）` : `${year} 年 ${month} 月`
  return (
    `推运中：流年、流月飞星、太岁、岁破、三煞方位与玄空元运按 ${scope} 重算。` +
    `档案用事年份仍是 ${archiveYear} 年，本页不改动档案；退出推运即恢复。`
  )
}
