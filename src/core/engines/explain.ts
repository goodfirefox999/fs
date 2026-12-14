/**
 * 分歧与俗忌的解释拼装：择日页、报告页与桌面端共用同一套文案逻辑。
 *
 * 现状缺口：候选卡把分歧压成「流派之间存在分歧：X 与 Y」，把降级提示压成一句，
 * 出处立场（stance）完全不上界面。这里只做解释拼装，不新增任何仲裁结论，
 * 也不改变判定口径——是否排除仍由大煞层与用户设置决定。
 */
import type { DashaStance } from '../zeri/types'
import type { ZeRiItem } from '../types'

/**
 * 出处立场四档的人话文案：集中定义在这一处，界面不得出现裸枚举。
 *
 * 四档语义对应 `dasha.ts` 的 `DASHA_STANCE`：
 * 官书从删（恒提示）／原书未载通书沿用／两说并存／官书明文但本包可降。
 */
export const STANCE_TEXT: Record<DashaStance, string> = {
  OFFICIAL_DELETED: '官书明文删驳，通书仍沿用；本工具恒列为提示，不随开关升级为排除。',
  FOLK_ONLY: '官书未列明文，通书沿用；当前按你的设置只提示不排除。',
  FOLK_DIVIDED: '官书与民俗两说并存；本工具不替你选边，当前按你的设置只提示不排除。',
  OFFICIAL_RELAXABLE: '官书明文列出，本包允许降级；当前按你的设置只提示不排除。',
}

/** 无立场分档时（非民俗类条目）的固定说法；不返回空串，避免界面留白。 */
export const STANCE_UNKNOWN_TEXT = '出处立场未分档。'

export function stanceTextOf(stance?: DashaStance): string {
  return stance ? STANCE_TEXT[stance] : STANCE_UNKNOWN_TEXT
}

export interface ConflictLine {
  /** 涉及哪几派 */
  schools: string
  /** 分歧原文要点 */
  issue: string
  /** 驱动规则名；拿不到名字时退回 ruleId */
  rules: string[]
}

/** 按 ruleId 从五派原始输出里取规则名；取不到就退回 ruleId，不编名字。 */
export function ruleNamesOf(item: ZeRiItem, ruleIds: string[]): string[] {
  const nameOf = new Map<string, string>()
  for (const school of item.schools) {
    for (const rule of school.subRules) nameOf.set(rule.ruleId, rule.name)
  }
  return ruleIds.map((id) => nameOf.get(id) ?? id)
}

/** 分歧逐条展开：派名 + issue 原文 + 驱动规则名。 */
export function conflictLinesOf(item: ZeRiItem): ConflictLine[] {
  return item.conflicts.map((conflict) => ({
    schools: conflict.schools
      .map((id) => item.schools.find((school) => school.school === id)?.schoolLabel ?? id)
      .join(' · '),
    issue: conflict.issue,
    rules: ruleNamesOf(item, conflict.ruleIds),
  }))
}

export interface WarnedLine {
  name: string
  reason: string
  stanceText: string
}

/** 降级提示逐条展开：名称 + 理由 + 出处立场人话。 */
export function warnedLinesOf(item: ZeRiItem): WarnedLine[] {
  return item.dashaWarned.map((hit) => ({
    name: hit.name,
    reason: hit.reason,
    stanceText: stanceTextOf(hit.stance),
  }))
}

/** 分歧区固定说明：计数是规则计数，不是吉凶裁决。 */
export const CONFLICT_COUNT_NOTE =
  '分歧里的加减计数是各派的规则计数，不是吉凶裁决；本工具只标记分歧，不合并任何一派的结论。'

/**
 * 扁平理由句：报告页择日列表与桌面端共用。
 *
 * 两页不得各写一份文案逻辑——分歧与降级提示都由上面的结构化拼装函数产出，
 * 这里只负责拼成可直接渲染的句子。
 */
export function explainLinesOf(item: ZeRiItem): string[] {
  const lines: string[] = []
  for (const line of conflictLinesOf(item)) {
    const rules = line.rules.length ? line.rules.join('、') : '未注'
    lines.push(`流派分歧（${line.schools}）：${line.issue}；驱动规则：${rules}`)
  }
  for (const line of warnedLinesOf(item)) {
    // 理由原文有的以句号收尾、有的没有：统一去掉句尾句号再用分号接立场人话
    const reason = line.reason.replace(/。$/, '')
    lines.push(`降级提示「${line.name}」：${reason}；${line.stanceText}`)
  }
  lines.push(...item.warnings)
  return lines
}

/**
 * 同向文案。
 *
 * 天星派恒为部分计算（只算太阳），不计入同向数，所以分母不是五。
 * 分母按「已完整计算的派数」现算，不写死，避免某派未启用时文案与实际不符。
 */
export function favorableTextOf(item: ZeRiItem): string {
  const full = item.schools.filter((school) => school.status === 'FULL')
  const same = full.filter((school) => school.tendency === 'favorable').length
  const tianxing = item.schools.find((school) => school.school === 'TIAN_XING')
  const note = tianxing && tianxing.status !== 'FULL' ? '（天星派为部分计算，不计入）' : ''
  return `已完整计算的派中 ${same}/${full.length} 派同向${note}`
}
