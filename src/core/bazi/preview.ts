/**
 * 命局点睛（确定性「命局速览」）。
 *
 * 吸收自上游 `public/assets/preview-engine.js` 的机制：
 * 先取日干 + 月令季节 → 匹配日主取象与季节气象 → 再回接盲派判盘的第一主线 / 归属。
 * 取象数据（十天干取象 `stem_profiles`、五行四季气象 `season_lines`）来自上游
 * `preview-rules-v3.json` 的 `opening_renderer`（ZHENYI-ORG/Zhenyi-bazi，MIT）。
 *
 * 与上游的差异（有意为之）：
 * - 上游预览规则库（348 条）是商业转化文案（「人生作弊指南」+ 渐隐 teaser + 登录 CTA），
 *   本项目是本地无付费墙工具，不复制其营销文案与诱导渐隐；
 * - 这里只保留确定性的「取象 + 主线回接」结构，用中性措辞输出一段可核对的结构速览，
 *   且不引入任何断语、结果承诺或高风险内容。
 */
import imageryRows from './data/stem-imagery.json'
import type { BaziChart } from './types'
import { GONG_STATUS_LABELS, GONG_TYPE_LABELS, OWNERSHIP_LABELS } from './present'

interface StemProfile {
  label: string
  element: string
  image: string
  source: string
}

interface ImageryData {
  stem_profiles: Record<string, StemProfile>
  season_lines: Record<string, string>
  source: string
}

const IMAGERY = imageryRows as unknown as ImageryData

const SEASON_OF_BRANCH: Record<string, string> = {
  寅: '春', 卯: '春', 辰: '春',
  巳: '夏', 午: '夏', 未: '夏',
  申: '秋', 酉: '秋', 戌: '秋',
  亥: '冬', 子: '冬', 丑: '冬',
}

export interface BaziPreview {
  title: string
  /** 开篇：日主取象 + 月令季节气象 */
  opening: string
  /** 主线回接：第一主功 / 归属 / 当前岁运（无主线时说明保守降级） */
  visible: string
  tags: string[]
  meta: string
  ruleId: string
}

/** 日主取象（十天干）。 */
export function stemProfile(stem: string): StemProfile | null {
  return IMAGERY.stem_profiles[stem] || null
}

/** 五行四季气象句。 */
export function seasonLine(element: string, season: string): string {
  return IMAGERY.season_lines[`${element}-${season}`] || ''
}

/** 生成确定性的「命局点睛」：同一命盘输出恒定，不依赖时间、随机数或 AI。 */
export function buildBaziPreview(chart: BaziChart): BaziPreview {
  const dayStem = chart?.bazi?.day_pillar?.heavenly_stem || ''
  const monthBranch = chart?.bazi?.month_pillar?.earthly_branch || ''
  const profile = stemProfile(dayStem)
  const season = SEASON_OF_BRANCH[monthBranch] || ''
  const line = profile ? seasonLine(profile.element, season) : ''
  const opening = profile
    ? `日主${profile.label}（${profile.image}），生于${monthBranch}月（${season}）。${line}`
    : '日主取象暂不可用。'

  const judgment: any = chart?.blind_judgment
  const presentation: any = judgment?.presentation
  const primary: any = judgment?.mainline?.primary
  const parts: string[] = []
  let ruleId = 'BAZI-PREVIEW-FALLBACK'
  if (primary && presentation?.title) {
    ruleId = `BAZI-PREVIEW-MAINLINE-${primary.type || 'unknown'}`
    const typeLabel = GONG_TYPE_LABELS[primary.type] || presentation.type_label || ''
    const statusLabel = GONG_STATUS_LABELS[primary.status] || presentation.status_label || ''
    const ownLabel = OWNERSHIP_LABELS[primary.ownership?.result] || presentation.ownership_label || ''
    parts.push(`命局第一主功：${presentation.title}${typeLabel ? `（${typeLabel}` : ''}${statusLabel ? ` · ${statusLabel}）` : typeLabel ? '）' : ''}。`)
    if (presentation.summary) parts.push(presentation.summary)
    if (ownLabel) parts.push(`成果归属：${ownLabel}。`)
    if (presentation.timing_label) parts.push(`岁运：${presentation.timing_label}。`)
  } else {
    parts.push('当前未形成足够清晰的第一功主线，判盘已保守降级；以下只作日主取象与五行结构参考。')
  }
  const strength: any = chart?.day_master_strength
  if (strength) {
    parts.push(`日主${strength.day_wx || ''}${strength.strong ? '偏强' : '偏弱'}（同党 ${strength.self_score} / 异党 ${strength.other_score}，启发式评分）。`)
  }

  const tags: string[] = []
  if (profile) tags.push(profile.label)
  if (season) tags.push(`${season}令`)
  if (primary?.title) tags.push(primary.title)
  if (primary?.ownership?.result) tags.push(OWNERSHIP_LABELS[primary.ownership.result] || '')
  if (!tags.length) tags.push('命局速览')

  return {
    title: '命局点睛',
    opening,
    visible: parts.join(''),
    tags: tags.filter(Boolean),
    meta: `确定性规则引擎 · 取象来源 ${profile?.source || '—'}`,
    ruleId,
  }
}
