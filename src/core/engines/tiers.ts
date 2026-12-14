/**
 * 首选 / 次选 / 备选三档：在全窗合格候选池上做确定性排序后取前三。
 *
 * 排序规则（主键 → 次键 → 决胜键），只用已有字段组合，不引入新的权重：
 *   1. 条件分 `score` 降序；
 *   2. 五派同向数降序（口径与候选卡上显示的「同向 n/5」一致：status=FULL 且 tendency=favorable）；
 *   3. 分歧与降级提示数升序（conflicts.length + dashaWarnings.length）；
 *   4. 日期升序（决胜键，日期唯一 ⇒ 全序确定）。
 *
 * 分档对象是 `ZeRiResult.pool`（全窗合格候选），不是 `items`（展示子集）：
 * 对展示子集分档会把「前 N 天里相对靠前」冒充成「全窗首选」。
 *
 * 条件分是本项目的筛选启发式，不是古法，也不代表优劣；三档是结论层，不替代候选列表。
 */
import type { ZeRiExclusionStage, ZeRiItem, ZeRiTier, ZeRiTierKey } from '../types'

export const EXCLUDED_STAGE_LABELS: Record<ZeRiExclusionStage, string> = {
  DASHA: '前置大煞',
  EXTRA: '附加条件',
}

const TIER_KEYS: ZeRiTierKey[] = ['FIRST', 'SECOND', 'THIRD']

const TIER_LABELS: Record<ZeRiTierKey, string> = {
  FIRST: '首选',
  SECOND: '次选',
  THIRD: '备选',
}

/** 排序规则原文：界面必须明示，测试据此钉住口径。 */
export const TIER_RULE =
  '排序规则：先按条件分降序，再按五派同向数降序，再按分歧与降级提示数升序，最后按日期升序。' +
  '只用本工具已有字段组合，不引入新的权重。条件分是本项目的筛选启发式，不是古法，也不代表优劣；' +
  '三档按当前口径与条件排序，不裁决流派分歧。'

/** 五派同向数：与候选卡「同向 n/5」同口径（只数已完整计算的派）。 */
export function favorableCountOf(item: ZeRiItem): number {
  return item.schools.filter(
    (school) => school.status === 'FULL' && school.tendency === 'favorable',
  ).length
}

/** 分歧与降级提示数：越少越靠前。 */
export function flagCountOf(item: ZeRiItem): number {
  return item.conflicts.length + item.dashaWarnings.length
}

/** 确定性比较器：四个键依次比较，日期唯一故不存在并列。 */
export function compareCandidates(a: ZeRiItem, b: ZeRiItem): number {
  if (a.score !== b.score) return b.score - a.score
  const favorable = favorableCountOf(b) - favorableCountOf(a)
  if (favorable !== 0) return favorable
  const flags = flagCountOf(a) - flagCountOf(b)
  if (flags !== 0) return flags
  return a.solarDate < b.solarDate ? -1 : a.solarDate > b.solarDate ? 1 : 0
}

/** 全池排序（返回新数组，不改动入参）。 */
export function rankCandidates(pool: ZeRiItem[]): ZeRiItem[] {
  return [...pool].sort(compareCandidates)
}

/** 一句取舍理由：只由已有字段拼装，不含分数，也不做吉凶裁决。 */
function reasonOf(item: ZeRiItem): string {
  const parts = [`宜${item.matchedYi.join('、')}`, item.huangDao ? '黄道' : '非黄道']
  parts.push(`五派同向 ${favorableCountOf(item)}/5`)
  // 有分歧或降级提示的日子可以入档，但理由里必须同时写出该提示，不得只报喜。
  if (item.conflicts.length) parts.push(`有 ${item.conflicts.length} 处流派分歧`)
  if (item.dashaWarnings.length) parts.push(`有 ${item.dashaWarnings.length} 项降级提示`)
  return parts.join('，')
}

/** 相对首选「差在哪」：按排序键顺序取第一条差异，全部并列时如实说明只差日期。 */
function gapOf(item: ZeRiItem, top: ZeRiItem): string {
  const gaps: string[] = []
  if (item.score < top.score) gaps.push(`条件分低 ${top.score - item.score}`)
  const favorable = favorableCountOf(top) - favorableCountOf(item)
  if (favorable > 0) gaps.push(`五派同向少 ${favorable} 派`)
  if (item.conflicts.length > top.conflicts.length) {
    gaps.push(`多 ${item.conflicts.length - top.conflicts.length} 处流派分歧`)
  }
  if (item.dashaWarnings.length > top.dashaWarnings.length) {
    gaps.push(`多 ${item.dashaWarnings.length - top.dashaWarnings.length} 项降级提示`)
  }
  if (!item.huangDao && top.huangDao) gaps.push('非黄道')
  if (item.matchedYi.length < top.matchedYi.length) {
    gaps.push(`通书宜项少 ${top.matchedYi.length - item.matchedYi.length} 项`)
  }
  if (!gaps.length) gaps.push('与首选各项并列，仅日期靠后')
  return gaps.join('，')
}

/**
 * 在全池上分档。
 *
 * 合格候选不足 3 天时只出实际档数并说明原因，不凑数、不从排除日补位。
 */
export function buildTiers(pool: ZeRiItem[]): { tiers: ZeRiTier[]; note: string } {
  const ranked = rankCandidates(pool)
  const top = ranked[0]
  const tiers: ZeRiTier[] = ranked.slice(0, TIER_KEYS.length).map((item, index) => ({
    key: TIER_KEYS[index],
    label: TIER_LABELS[TIER_KEYS[index]],
    item,
    reason: reasonOf(item),
    gap: index === 0 ? '' : gapOf(item, top),
  }))
  const note = !ranked.length
    ? '本窗无合格候选，三档为空。'
    : ranked.length < TIER_KEYS.length
      ? `本窗仅 ${ranked.length} 天合格，只出 ${ranked.length} 档，不凑数，也不从排除日补位。`
      : ''
  return { tiers, note }
}
