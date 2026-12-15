/**
 * Layer 5：仲裁层。只做透明加权与冲突标记，不消灭分歧、不裁决谁对谁错。
 *
 * 合议票数口径（2026-12-15 修正）：
 * - 只统计 `status === 'FULL'` 的派别。PARTIAL（如天星派只算太阳）与 UNAVAILABLE
 *   不进分母、不计票，原样列在 `nonVoters` 并写明原因——否则「1 个完整派偏合 +
 *   1 个部分计算派偏合」会被读成「多数流派并宜」。
 * - 「多数」按严格过半计：favorable * 2 > 完整派总数；未过半一律 mixed。
 *   阈值不写魔法数字进比较式，由 `CONSENSUS_FAVORABLE_MIN` 单独声明。
 * - `consensusFavorable` 要求至少 3 个「已完整计算」的派判 favorable。
 */
import type { ZeRiCategory } from '../types'
import type {
  ArbitrationResult,
  DashaResult,
  NonVoter,
  SchoolConflict,
  SchoolId,
  SchoolResult,
} from './types'
import { SCHOOL_LABELS } from './types'
import { weightsFor } from './registry'

/** 合议判 favorable 所需的最少完整派数（外置阈值，避免散落魔法数字）。 */
export const CONSENSUS_FAVORABLE_MIN = 3

function drivingRules(result: SchoolResult): string[] {
  return result.subRules
    .filter((rule) => Math.abs(rule.scoreDelta) >= 1)
    .map((rule) => rule.ruleId)
}

export function arbitrate(
  schools: SchoolResult[],
  dasha: DashaResult,
  category: ZeRiCategory
): ArbitrationResult {
  const weights = weightsFor(category).map((item) => ({
    ...item,
    tendency: schools.find((school) => school.school === item.school)?.tendency ?? ('insufficient_data' as const),
  }))

  const conflicts: SchoolConflict[] = []
  for (let i = 0; i < schools.length; i++) {
    for (let j = i + 1; j < schools.length; j++) {
      const a = schools[i]
      const b = schools[j]
      const opposite =
        (a.tendency === 'favorable' && b.tendency === 'unfavorable') ||
        (a.tendency === 'unfavorable' && b.tendency === 'favorable')
      if (!opposite) continue
      conflicts.push({
        schools: [a.school, b.school] as SchoolId[],
        issue: `${SCHOOL_LABELS[a.school]}判${a.tendency === 'favorable' ? '为宜' : '为忌'}（${a.scoreDelta >= 0 ? '+' : ''}${a.scoreDelta}），${SCHOOL_LABELS[b.school]}判${b.tendency === 'favorable' ? '为宜' : '为忌'}（${b.scoreDelta >= 0 ? '+' : ''}${b.scoreDelta}）；两派依据不同，仲裁层不判定孰是孰非`,
        ruleIds: [...drivingRules(a), ...drivingRules(b)],
      })
    }
  }

  const full = schools.filter((item) => item.status === 'FULL')
  const nonVoters: NonVoter[] = schools
    .filter((item) => item.status !== 'FULL')
    .map((item) => ({
      school: item.school,
      reason:
        item.status === 'PARTIAL'
          ? item.partialReason ?? '部分计算，不计票'
          : '不可用，不计票',
    }))

  const favorable = full.filter((item) => item.tendency === 'favorable').length
  const unfavorable = full.filter((item) => item.tendency === 'unfavorable').length
  const scored = full.filter((item) => item.tendency !== 'insufficient_data').length

  let consensus: ArbitrationResult['consensus'] = 'mixed'
  if (dasha.rejected) consensus = 'rejected'
  else if (full.length === 0 || scored === 0) consensus = 'insufficient'
  else if (favorable * 2 > full.length) consensus = 'favorable'
  else if (unfavorable * 2 > full.length) consensus = 'unfavorable'

  return {
    rejected: dasha.rejected,
    schoolResults: schools,
    consensus,
    conflicts,
    weights,
    nonVoters,
    consensusFavorable: !dasha.rejected && favorable >= CONSENSUS_FAVORABLE_MIN,
  }
}
