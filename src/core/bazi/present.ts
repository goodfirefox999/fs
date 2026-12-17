/**
 * 八字呈现层辅助（桌面端与小程序共用）：把核心引擎的命盘 / 判盘结果翻成界面可直接渲染的行列。
 *
 * 只做「取数 + 中文标签 + 时间锚点换算」，不改任何计算口径；
 * 所有数值仍以 `./compute` / `./chart` 的输出为准。
 */
import { JIAZI_60 } from '../constants/nayin60'
import type { BaziChart, BaziFlowMonth, BaziHiddenStem, BaziInput } from './types'
import { resolveRegion } from './regions'

export type BaziGender = 'male' | 'female'
export type BaziMode = 'datetime' | 'pillars'
export type BaziCalendar = 'solar' | 'lunar'

export interface BaziForm {
  mode: BaziMode
  name: string
  gender: BaziGender
  calendar: BaziCalendar
  isLeap: boolean
  date: string
  time: string
  longitude: string
  timezoneId: string
  useTrueSolarTime: boolean
  /** 出生地三级代码（可空；选中后自动回填经度与时区） */
  provinceCode: string
  cityCode: string
  areaCode: string
  /** 四柱直排（六十甲子） */
  pYear: string
  pMonth: string
  pDay: string
  pHour: string
  /** 四柱直排可选：出生年份与手动起运虚岁 / 月 */
  birthYear: string
  qiyunYear: string
  qiyunMonth: string
}

export const DEFAULT_BAZI_FORM: BaziForm = {
  mode: 'datetime',
  name: '',
  gender: 'male',
  calendar: 'solar',
  isLeap: false,
  date: '1990-06-15',
  time: '12:00',
  longitude: '118.752',
  timezoneId: 'Asia/Shanghai',
  useTrueSolarTime: true,
  provinceCode: '34',
  cityCode: '3418',
  areaCode: '341802',
  pYear: '庚午',
  pMonth: '壬午',
  pDay: '辛亥',
  pHour: '甲午',
  birthYear: '',
  qiyunYear: '',
  qiyunMonth: '',
}

export const TIMEZONE_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'Asia/Shanghai', label: 'Asia/Shanghai（中国标准时间）' },
  { id: 'Asia/Hong_Kong', label: 'Asia/Hong_Kong（香港）' },
  { id: 'Asia/Macau', label: 'Asia/Macau（澳门）' },
  { id: 'Asia/Taipei', label: 'Asia/Taipei（台北）' },
  { id: 'Asia/Tokyo', label: 'Asia/Tokyo（东京）' },
  { id: 'Asia/Singapore', label: 'Asia/Singapore（新加坡）' },
  { id: 'Europe/London', label: 'Europe/London（伦敦）' },
  { id: 'Europe/Paris', label: 'Europe/Paris（巴黎）' },
  { id: 'America/New_York', label: 'America/New_York（纽约）' },
  { id: 'America/Los_Angeles', label: 'America/Los_Angeles（洛杉矶）' },
  { id: 'Australia/Sydney', label: 'Australia/Sydney（悉尼）' },
  { id: 'UTC', label: 'UTC（世界时）' },
]

export const JIAZI_OPTIONS = JIAZI_60

/** 三级代码对应的出生地路径文字；未选完整时返回空串。 */
export function regionNameOf(form: Pick<BaziForm, 'provinceCode' | 'cityCode' | 'areaCode'>): string {
  const resolved = resolveRegion(form.provinceCode, form.cityCode, form.areaCode)
  return resolved ? resolved.label : ''
}

export function formToInput(form: BaziForm): BaziInput {
  if (form.mode === 'pillars') {
    return {
      name: form.name.trim(),
      gender: form.gender,
      input_mode: 'pillars',
      direct_pillars: { year: form.pYear, month: form.pMonth, day: form.pDay, hour: form.pHour },
      direct_birth_year: form.birthYear.trim(),
      direct_qiyun_year: form.qiyunYear.trim(),
      direct_qiyun_month: form.qiyunMonth.trim(),
    }
  }
  return {
    name: form.name.trim(),
    gender: form.gender,
    birthday: form.date,
    birth_time: form.time,
    is_lunar: form.calendar === 'lunar',
    is_leap: form.calendar === 'lunar' && form.isLeap,
    use_true_solar_time: form.useTrueSolarTime,
    longitude: form.longitude.trim(),
    timezone_id: form.timezoneId.trim(),
    birth_region: regionNameOf(form),
  }
}

/** 把北京时间字符串（YYYY-MM-DD HH:mm[:ss]）换算为 UTC ISO，用于岁运定位。 */
export function chinaLocalToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(local)
  if (!m) return null
  const [y, mo, d, hh, mi, ss] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)]
  return new Date(Date.UTC(y, mo - 1, d, hh - 8, mi, ss)).toISOString()
}

/** 在「北京时间字符串」上加若干分钟（纯日历算术，不依赖运行机器时区）。 */
export function addMinutesLocal(local: string, minutes: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(local)
  if (!m) return local
  const base = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0))
  const d = new Date(base + minutes * 60000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

/**
 * 岁运重演时点：选了流月 → 该月节令起点 + 2 分钟；只选流年 → 该年立春 + 2 分钟。
 * 与上游 v2.0 专业岁运页一致：禁止用「今天」的状态冒充历史 / 未来月份。
 */
export function timelineNow(month: BaziFlowMonth | null, liunian: any | null): string | null {
  if (month?.start_event?.window_start) {
    return chinaLocalToIso(addMinutesLocal(month.start_event.window_start, 2))
  }
  if (liunian?.liunian_start_event?.window_start) {
    return chinaLocalToIso(addMinutesLocal(liunian.liunian_start_event.window_start, 2))
  }
  return null
}

/** 当前选中的流月内是否含大运交接节点（起运 / 运干转支 / 交出）。 */
export function monthHasTransition(dayun: any, month: BaziFlowMonth | null): string[] {
  if (!dayun || !month) return []
  const start = month.start_event?.window_start || ''
  const end = month.end_event?.window_start || ''
  const hits: string[] = []
  const inside = (ws?: string) => Boolean(ws && start && end && ws >= start && ws < end)
  if (inside(dayun.start_event?.window_start)) hits.push(`大运起运（${dayun.start_event.desc || dayun.start_event.window_start}）`)
  if (inside(dayun.stem_to_branch_event?.window_start)) {
    hits.push(`运干转支（${dayun.stem_to_branch_event.desc || dayun.stem_to_branch_event.window_start}）`)
  }
  if (inside(dayun.end_event?.window_start)) hits.push(`本步大运交出（${dayun.end_event.desc || dayun.end_event.window_start}）`)
  return hits
}

// ---------------------------------------------------------------------------
// 中文标签
// ---------------------------------------------------------------------------

export const GONG_TYPE_LABELS: Record<string, string> = {
  zhi_yong: '制用',
  he_yong: '合用',
  hua_yong: '化用',
  sheng_yong: '生用',
  xie_yong: '泄用',
  mu_yong: '墓用',
  composite: '复合做功',
  xiang_fallback: '象法辅助',
}

export const GONG_STATUS_LABELS: Record<string, string> = {
  effective: '有效成立',
  conditional: '条件成立',
  intent_only: '只有意向',
  broken: '主线受损',
  invalid: '不成立',
}

export const OWNERSHIP_LABELS: Record<string, string> = {
  mostly_native: '成果主要归主',
  shared: '主客共享成果',
  mostly_external: '成果更多落在外部',
  unclear: '归属仍需校验',
}

export const GONG_DIRECTION_LABELS: Record<string, string> = {
  forward: '顺向做功',
  reverse: '反向做功',
  internal: '主位内部做功',
  external: '外部做功',
  mixed: '内外混合',
  unclear: '方向待定',
}

export const ZHENG_FAN_LABELS: Record<string, string> = {
  zheng: '正局',
  fan: '反局',
  mixed: '正反混合',
  unclear: '正反局暂不强判',
}

export const RELATION_LABELS: Record<string, string> = {
  stem_combine: '天干五合',
  stem_clash: '天干相冲',
  branch_combine: '地支六合',
  clash: '冲',
  harm: '穿害',
  break: '破',
  punish: '刑',
  same_char: '同字',
  generate: '生',
  control: '克',
  sanhe: '三合',
  sanhui: '三会',
  sanxing: '三刑',
  tomb_candidate: '墓库候选',
  tonglu: '通禄',
  stem_branch_combine: '干支自合',
}

export const CAPACITY_LABELS: Record<string, string> = {
  strong_direct_root: '坐下直接根（强）',
  strong_qi: '强气得承',
  medium_qi: '中等得气',
  weak_qi: '弱得气',
  external_support_only: '仅外部支持',
  unsupported: '无根气支持',
  luck_strengthened: '岁运增强',
}

export const ROOT_STATUS_LABELS: Record<string, string> = {
  rooted: '有根',
  weak_root: '根气偏弱',
  rootless: '无根',
}

export const STRATUM_KIND_LABELS: Record<string, string> = {
  seat_direct_root: '坐下藏同干',
  seat_lu_root: '坐固定禄',
  seat_longsheng_qi: '坐长生得气',
  seat_tomb_qi: '坐墓库得气',
  seat_residual_qi: '坐余气得气',
  external_lu_support: '外部禄援',
  external_same_stem_support: '外部同干支持',
  external_same_element_support: '外部同气支持',
  luck_lu_root: '岁运禄根',
  luck_direct_root: '岁运直接根',
  luck_same_stem_support: '岁运同干支持',
}

export const STATE_REPLAY_LABELS: Record<string, string> = {
  maintained: '维持原状',
  stage_engaged: '阶段承接',
  altered_candidate: '结构改变（候选）',
  strengthened_candidate: '增强（候选）',
  transformed_candidate: '转化（候选）',
}

export const STAGE_GATE_LABELS: Record<string, string> = {
  engaged: '已承接主线',
  quiet: '未承接主线',
  context_only: '仅生克背景',
}

export const STAGE_STRENGTH_LABELS: Record<string, string> = {
  explicit: '直接身份 / 结构命中',
  replay_confirmed: 'State Replay 确认',
  shengke_context_only: '仅普通生克背景',
  quiet: '未承接',
}

export const IDENTITY_TYPE_LABELS: Record<string, string> = {
  same_stem_appearance: '同天干到位',
  same_branch_appearance: '同地支到位',
  tonglu_appearance: '固定禄到位',
  yuanshen_appearance: '固定原身到位',
  hidden_stem_appearance: '原局藏干透出',
  hidden_form_appearance: '原局明干以藏干形式出现',
  half_lu_candidate: '半禄候选（B 级）',
  school_priority_hint: '课堂顺序提示（B 级）',
}

export const LAYER_LABELS: Record<string, string> = {
  original: '原局',
  dayun: '大运',
  liunian: '流年',
  liuyue: '流月',
}

export const TOMB_STATUS_LABELS: Record<string, string> = {
  contained: '已入墓（稳定对应）',
  blocked_by_chou_wei_clash: '丑未冲阻断',
  needs_arbitration: '待仲裁',
  candidate: '候选',
}

export const EFFECT_LABELS: Record<string, string> = {
  neutral: '中性（只记结构事实）',
  stage_context: '阶段背景',
  activated: '已引动',
  identity_triggered: '身份触发',
  unknown: '未知',
}

export const CONFIDENCE_LABELS: Record<string, string> = {
  high: '高',
  medium: '中',
  low: '低',
}

export const ZHENG_FAN_PATH_LABELS = ZHENG_FAN_LABELS

// ---------------------------------------------------------------------------
// 四柱 / 七柱联排
// ---------------------------------------------------------------------------

export interface BaziPillarColumn {
  key: 'year' | 'month' | 'day' | 'hour'
  label: string
  shiShen: string
  stem: string
  branch: string
  hidden: BaziHiddenStem[]
  nayin: string
  xingYun: string
  ziZuo: string
  kongWang: string
  shenSha: string[]
}

const PILLAR_KEYS: Array<'year' | 'month' | 'day' | 'hour'> = ['year', 'month', 'day', 'hour']
const PILLAR_LABELS: Record<string, string> = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' }

export function pillarColumns(chart: BaziChart): BaziPillarColumn[] {
  return PILLAR_KEYS.map((key) => {
    const pillar = chart.bazi[`${key}_pillar` as 'year_pillar']
    return {
      key,
      label: PILLAR_LABELS[key],
      shiShen: chart.shi_shen[`${key}_stem`] || '—',
      stem: pillar.heavenly_stem,
      branch: pillar.earthly_branch,
      hidden: chart.hidden_stems[key] || [],
      nayin: chart.nayin?.[key] || '—',
      xingYun: chart.xing_yun?.[key] || '—',
      ziZuo: chart.zi_zuo?.[key] || '—',
      kongWang: chart.kong_wang?.[key] || '—',
      shenSha: chart.shen_sha?.[key] || [],
    }
  })
}

export interface SevenColumn {
  key: string
  label: string
  shiShen: string
  branchGod: string
  stem: string
  branch: string
  hidden: BaziHiddenStem[]
  nayin: string
  shenSha: string[] | null
  sub?: string
}

/** 七柱联排：流月 | 流年 | 大运 | 年柱 | 月柱 | 日柱 | 时柱。 */
export function sevenColumns(
  chart: BaziChart,
  dayun: any | null,
  liunian: any | null,
  month: BaziFlowMonth | null
): SevenColumn[] {
  const cols: SevenColumn[] = []
  if (month) {
    cols.push({
      key: 'liuyue',
      label: '流月',
      shiShen: month.stem_shi_shen,
      branchGod: month.branch_shi_shen,
      stem: month.heavenly_stem,
      branch: month.earthly_branch,
      hidden: month.hidden_stems || [],
      nayin: month.nayin || '—',
      // 上游未建立流月神煞生产规则：显示 —，不从其它层复制或猜测
      shenSha: null,
      sub: `${month.start_term}起`,
    })
  }
  if (liunian) {
    cols.push({
      key: 'liunian',
      label: '流年',
      shiShen: liunian.stem_shi_shen || '—',
      branchGod: liunian.branch_shi_shen || '—',
      stem: liunian.heavenly_stem,
      branch: liunian.earthly_branch,
      hidden: liunian.hidden_stems || [],
      nayin: liunian.nayin || '—',
      shenSha: liunian.shen_sha || [],
      sub: liunian.age || '',
    })
  }
  if (dayun) {
    cols.push({
      key: 'dayun',
      label: '大运',
      shiShen: dayun.stem_shi_shen || '—',
      branchGod: dayun.branch_shi_shen || '—',
      stem: dayun.heavenly_stem,
      branch: dayun.earthly_branch,
      hidden: dayun.hidden_stems || [],
      nayin: dayun.nayin || '—',
      shenSha: dayun.shen_sha || [],
      sub: dayun.start_year ? `${dayun.start_year}年起 · ${dayun.start_age}岁` : '',
    })
  }
  for (const col of pillarColumns(chart)) {
    cols.push({
      key: col.key,
      label: col.label,
      shiShen: col.shiShen,
      branchGod: col.hidden[0]?.shi_shen || '—',
      stem: col.stem,
      branch: col.branch,
      hidden: col.hidden,
      nayin: col.nayin,
      shenSha: col.shenSha,
    })
  }
  return cols
}

/** 根据流年年份找到它所属的大运下标（找不到时回退到当前 / 第一个）。 */
export function dayunIndexForYear(chart: BaziChart, year: number): number {
  const list: any[] = chart.da_yun || []
  if (!list.length) return -1
  for (let i = 0; i < list.length; i++) {
    const step = list[i]
    const start = Number(step.start_year || 0)
    if (!start) continue
    if (year >= start && year < start + 10) return i
  }
  // 未起运 / 超出范围：取最近的一步
  const first = Number(list[0].start_year || 0)
  if (first && year < first) return 0
  return list.length - 1
}

/** 依据当前时间（北京时间）找到所在大运下标；找不到返回 -1。 */
export function currentDayunIndex(chart: BaziChart, now = new Date()): number {
  const list: any[] = chart.da_yun || []
  const china = new Date(now.getTime() + 8 * 3600 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const clock = `${china.getUTCFullYear()}-${pad(china.getUTCMonth() + 1)}-${pad(china.getUTCDate())} ${pad(china.getUTCHours())}:${pad(china.getUTCMinutes())}`
  for (let i = 0; i < list.length; i++) {
    const start = list[i].start_event?.window_start || ''
    const end = list[i].end_event?.window_start || ''
    if (start && clock >= start && (!end || clock < end)) return i
  }
  return -1
}

/** 从判盘 facts 里取节点中文标签（如「时柱天干 癸 · 食神」）。 */
export function nodeLabel(facts: any, id: string): string {
  const node = (facts?.nodes || []).find((n: any) => n.id === id)
  if (!node) return id || '—'
  const pillar = PILLAR_LABELS[node.pillar] || node.pillar || ''
  const pos =
    node.position === 'hidden_stem'
      ? `${node.hiddenLevel || '藏干'}`
      : node.position === 'stem'
        ? '天干'
        : '地支'
  const god = node.tenGod && node.tenGod !== '日元' ? ` · ${node.tenGod}` : node.isDayMaster ? ' · 日主' : ''
  return `${pillar}${pos} ${node.char}${god}`
}

/** 从判盘 facts 里取节点的短标签（如「癸 · 食神」）。 */
export function shortNodeLabel(facts: any, id: string): string {
  const node = (facts?.nodes || []).find((n: any) => n.id === id)
  if (!node) return id || '—'
  const god = node.tenGod && node.tenGod !== '日元' ? ` · ${node.tenGod}` : node.isDayMaster ? ' · 日主' : ''
  return `${node.char}${god}`
}

export function relationNodesText(facts: any, relation: any): string {
  return (relation?.nodes || []).map((id: string) => shortNodeLabel(facts, id)).join(' ↔ ')
}

/** 命盘头部信息（用于摘要卡与导出报告）。 */
export function chartHeader(chart: BaziChart): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = []
  const lunar = chart.lunar || {}
  if (lunar.text) rows.push({ label: '农历', value: `${lunar.text} ${lunar.hour || ''}`.trim() })
  if (chart.solar_date) rows.push({ label: '公历', value: chart.solar_date })
  if (chart.civil_time) rows.push({ label: '输入民用时间', value: chart.civil_time })
  if (chart.use_true_solar_time) {
    rows.push({ label: '真太阳时', value: chart.solar_time || chart.effective_time || '—' })
  }
  if (chart.solar_time_description) rows.push({ label: '校时说明', value: chart.solar_time_description })
  if (chart.jieqi_desc) rows.push({ label: '节令', value: chart.jieqi_desc })
  if (chart.animal) rows.push({ label: '生肖', value: chart.animal })
  const dm = chart.day_master || {}
  rows.push({ label: '日主', value: `${dm.stem || ''}${dm.element || ''}（${dm.yin_yang || ''}）` })
  if (chart.taiyuan) rows.push({ label: '胎元 / 胎息', value: `${chart.taiyuan}（${chart.taiyuan_nayin || '—'}） / ${chart.taixi || '—'}（${chart.taixi_nayin || '—'}）` })
  if (chart.minggong) rows.push({ label: '命宫 / 身宫', value: `${chart.minggong}（${chart.minggong_nayin || '—'}） / ${chart.shenggong || '—'}（${chart.shenggong_nayin || '—'}）` })
  if (chart.qiyun) {
    const q = chart.qiyun
    const method = q.method === 'blind_day_div_3' ? `盲派三日一岁，${q.source_days} 天折算` : q.method === 'manual_blind' ? '四柱直排手动起运' : String(q.method || '')
    rows.push({ label: '起运', value: `${q.year} 虚岁${q.month ? ` ${q.month} 个月` : ''}${method ? `（${method}）` : ''}` })
  }
  if (chart.jiaoyun?.desc) rows.push({ label: '交运', value: chart.jiaoyun.desc })
  if (chart.jiaoyun?.first_event?.window_start) {
    const ev = chart.jiaoyun.first_event
    rows.push({ label: '首次交运窗口', value: `${ev.window_start} — ${ev.window_end.split(' ')[1] || ''}（${ev.hour_branch}时）` })
  }
  return rows
}

/** 五行评分条：按木火土金水固定顺序返回百分比。 */
export function wuxingBars(chart: BaziChart): Array<{ element: string; value: number; percent: number }> {
  const score = chart.wu_xing_score || {}
  const order = ['木', '火', '土', '金', '水']
  const total = order.reduce((sum, el) => sum + (Number(score[el]) || 0), 0) || 1
  return order.map((element) => {
    const value = Number(score[element]) || 0
    return { element, value, percent: Math.round((value / total) * 1000) / 10 }
  })
}
