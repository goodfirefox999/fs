/**
 * 晚子时对照（纯呈现辅助）：给定日期 + 钟表时刻，并排列出三种换日口径的日柱 / 时柱。
 *
 * 三种口径（命理界并存，无统一答案）：
 * - 子初换日：23:00 起即算次日，日柱取次日、时干按次日日干起；
 * - 早晚子分柱：日柱仍属当日，时干按次日日干起（盲派八字口径，本程序八字模块使用）；
 * - 子正换日：0 点换日，日柱属当日、时干按当日日干起（本程序择日默认「晚子时＝归当日」）。
 *
 * 计算完全复用择日核心已有的 `resolveCourseHour` + `buildFacts`（与择日三开关同一条链路），
 * 不改任何引擎、不改任何默认值；只把三种口径的结果并排展示。
 */
import type { LateZiMode } from '../types'
import { addDays } from '../utils/date'
import { buildFacts } from '../zeri/facts'
import { resolveCourseHour } from '../zeri/koujing'
import { LATE_ZI_OUTSIDE_NOTE } from './copy'

export type LateZiCompareId = 'ZI_CHU' | 'ZAO_WAN' | 'ZI_ZHENG'

export interface LateZiCompareRow {
  id: LateZiCompareId
  /** 口径名称：子初换日 / 早晚子分柱 / 子正换日 */
  label: string
  /** 换日规则一句话 */
  rule: string
  /** 日柱（干支） */
  dayPillar: string
  /** 时柱（干支） */
  hourPillar: string
  /** 本程序择日对应的晚子时开关取值 */
  zeriMode: LateZiMode
  /** 本程序哪一侧在用这一口径（文案标签） */
  usedBy: string[]
  /** 是否为本程序默认口径（择日默认 / 八字模块） */
  inUse: boolean
}

export interface LateZiCompareResult {
  date: string
  time: string
  /** 是否落在晚子时 23:00–24:00（区间外三口径一致，无分歧） */
  applicable: boolean
  note: string
  rows: LateZiCompareRow[]
}

interface ModeDef {
  id: LateZiCompareId
  label: string
  rule: string
  zeriMode: LateZiMode
  usedBy: string[]
  inUse: boolean
}

const MODE_DEFS: ModeDef[] = [
  {
    id: 'ZI_CHU',
    label: '子初换日',
    rule: '23:00 起即算次日：日柱取次日，时干按次日日干起',
    zeriMode: 'NEXT_DAY',
    usedBy: ['择日「晚子时＝归次日」'],
    inUse: false,
  },
  {
    id: 'ZAO_WAN',
    label: '早晚子分柱',
    rule: '日柱仍属当日，时干按次日日干起',
    zeriMode: 'NIGHT_ZI',
    usedBy: ['八字模块（盲派：0 点换日、早晚子时分排）', '择日「晚子时＝夜子时单列」'],
    inUse: true,
  },
  {
    id: 'ZI_ZHENG',
    label: '子正换日',
    rule: '0 点换日：日柱属当日，时干按当日日干起',
    zeriMode: 'SAME_DAY',
    usedBy: ['择日默认（晚子时＝归当日）'],
    inUse: true,
  },
]

function normalizeDate(date: string): string {
  const text = String(date ?? '').trim()
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!m) throw new Error(`日期格式应为 YYYY-MM-DD：${date}`)
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw new Error(`日期无效：${date}`)
  }
  return text
}

function normalizeTime(time: string): { text: string; minutes: number } {
  const text = String(time ?? '').trim()
  const m = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (!m) throw new Error(`钟表时刻格式应为 HH:mm：${time}`)
  const hh = Number(m[1])
  const mm = Number(m[2])
  if (hh > 23 || mm > 59) throw new Error(`钟表时刻超出 00:00–23:59：${time}`)
  return {
    text: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    minutes: hh * 60 + mm,
  }
}

/**
 * 三口径对照。输入非法日期 / 时刻直接抛错（不猜、不静默降级）。
 * 2027-01-06 23:30 签核样例：子初 丙戌/戊子、早晚子分 乙酉/戊子、子正 乙酉/丙子。
 */
export function compareLateZiPillars(dateInput: string, timeInput: string): LateZiCompareResult {
  const date = normalizeDate(dateInput)
  const { text: time, minutes } = normalizeTime(timeInput)
  const applicable = minutes >= 23 * 60

  const rows: LateZiCompareRow[] = MODE_DEFS.map((def) => {
    const course = resolveCourseHour({
      date,
      hourBranch: null,
      hourClock: time,
      lateZiMode: def.zeriMode,
      trueSolarMode: 'OFF',
      longitudeDeg: null,
    })
    const facts = buildFacts(course.factsDate, course.hourBranch, course.hourStemDate)
    return {
      id: def.id,
      label: def.label,
      rule: def.rule,
      dayPillar: facts.pillars.day.ganZhi,
      hourPillar: facts.pillars.hour?.ganZhi || '—',
      zeriMode: def.zeriMode,
      usedBy: def.usedBy,
      inUse: def.inUse,
    }
  })

  const note = applicable
    ? `${date} ${time} 落在晚子时（23:00–24:00）：三种换日口径并存，日柱或时柱可能不同；` +
      '本程序择日默认按「晚子时＝归当日」（子正换日），八字模块按盲派口径（早晚子分柱）。'
    : LATE_ZI_OUTSIDE_NOTE

  return { date, time, applicable, note, rows }
}

/** 次日日期（供界面提示「子初换日取的是哪一天」；非法输入抛错）。 */
export function nextDayOf(dateInput: string): string {
  return addDays(normalizeDate(dateInput), 1)
}
