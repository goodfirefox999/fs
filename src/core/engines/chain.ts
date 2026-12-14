import type { Archive, Report } from '../types'
import { readingConfidence } from '../utils/reading'

/**
 * 判断链：把「形峦 → 理气 → 择日」三段的现状、依据与缺口显式化。
 *
 * 传统堪舆的判断顺序是「形峦为体、理气为用、择日定其时」：上一段缺输入时，
 * 下一段的结论只能作参考。旧版报告把三段拆成六个并列 tab，用户看不出先后与依赖，
 * 也不知道「缺了什么会让哪一段失效」——本模块就是为回答这两个问题而存在。
 *
 * 本模块只做「现状描述」，不产生任何吉凶结论。
 */

export type ChainStageId = 'xingluan' | 'liqi' | 'zeri'
export type ChainStatus = 'ready' | 'partial' | 'missing' | 'attention'
export type ReportTab = 'overview' | 'xingluan' | 'liqi' | 'zeri'

export interface ChainStage {
  id: ChainStageId
  step: number
  title: string
  /** 这一段在回答什么问题 */
  question: string
  /** 依据什么算 */
  basis: string
  status: ChainStatus
  statusLabel: string
  /** 一句话现状 */
  summary: string
  /** 缺什么（缺了会让本段或下一段降级） */
  blockers: string[]
  /** 需留意但不阻断 */
  notes: string[]
  tab: ReportTab
}

export interface ChainNextStep {
  label: string
  detail: string
  /** 有 action 才是可点击的按钮；没有则只作为提示展示 */
  action?: 'compass' | 'zeri' | 'poster' | 'guide'
}

export interface Chain {
  stages: ChainStage[]
  headline: string
  principle: string
  nextSteps: ChainNextStep[]
}

const STATUS_LABEL: Record<ChainStatus, string> = {
  ready: '已就绪',
  partial: '部分缺失',
  missing: '缺数据',
  attention: '有需留意项',
}

const TERRAIN_BACK: Record<string, string> = {
  STRONG: '后有依托',
  FLAT: '后方平坦',
  HOLLOW: '后方低洼空缺',
}
const TERRAIN_FRONT: Record<string, string> = {
  OPEN: '前方开阔',
  BLOCKED: '前方遮挡',
  TILTED: '前方倾斜',
}
const TERRAIN_SIDE: Record<string, string> = {
  BALANCED: '左右均衡',
  LEFT_MISS: '左侧低矮',
  RIGHT_MISS: '右侧低矮',
}

function stage(
  id: ChainStageId,
  step: number,
  title: string,
  question: string,
  basis: string,
  status: ChainStatus,
  summary: string,
  blockers: string[] = [],
  notes: string[] = [],
): ChainStage {
  return {
    id,
    step,
    title,
    question,
    basis,
    status,
    statusLabel: STATUS_LABEL[status],
    summary,
    blockers,
    notes,
    tab: id,
  }
}

export function buildChain(archive: Archive, report: Report): Chain {
  const confidence = readingConfidence(archive.reading)
  const stages: ChainStage[] = []

  // ── 第一段：形峦（体）──
  if (archive.mode === 'YIN' && archive.yin) {
    const terrain = archive.yin.terrain
    const dragon = archive.yin.incomingDragon
    const terrainText = [
      TERRAIN_BACK[terrain.backSupport],
      TERRAIN_FRONT[terrain.frontView],
      TERRAIN_SIDE[terrain.leftRight],
    ]
      .filter(Boolean)
      .join(' · ')
    const blockers: string[] = []
    let status: ChainStatus = 'ready'
    if (!dragon) {
      status = 'partial'
      blockers.push('未确认入首龙：正五行补龙无法计算，理气段的补龙一项将标为数据缺口')
    }
    stages.push(
      stage(
        'xingluan',
        1,
        '形峦',
        '这块地的地形与来龙是否成立？',
        '地形四项（后靠 / 前朝 / 左右）与入首龙；本项目只记录，不自动断吉凶',
        status,
        dragon ? `${terrainText}；入首龙${dragon}山` : terrainText,
        blockers,
      ),
    )
  } else {
    stages.push(
      stage(
        'xingluan',
        1,
        '形峦',
        '房屋外局与内局形势是否成立？',
        '外局道路水系、内局门主灶与动线；本项目尚未采集这类输入',
        'missing',
        '阳宅外局与内局形势尚未采集',
        ['本档案目前只有坐向与居住者信息，形峦一段无输入；理气与择日结论应视为「仅在理气口径下成立」'],
      ),
    )
  }

  // ── 第二段：理气（用）──
  const liqiNotes: string[] = []
  if (report.chart.isJianXiang) {
    liqiNotes.push(
      report.chart.tiGuaUsed
        ? '坐向落在兼向区并已起替卦，线度精度要求高'
        : '坐向落在兼向区（未起替卦），线度精度要求高',
    )
  }
  if (!confidence.supportsLineDegree) {
    liqiNotes.push(`坐向读数为「${confidence.label}」：${confidence.detail}`)
  }
  const warningCount = report.warnings.length
  if (warningCount) liqiNotes.push(`本段有 ${warningCount} 条需要留意的事项，见总览`)

  if (archive.mode === 'YANG') {
    const members = report.bazhai?.members.length ?? 0
    stages.push(
      stage(
        'liqi',
        2,
        '理气',
        '这套坐向在元运与年月中如何分布？',
        `玄空飞星（${report.chart.period} 运）与八宅命卦；五派并列、不合并成单一吉凶`,
        members > 0 ? 'ready' : 'partial',
        members > 0
          ? `九宫飞星与八宅分区已算出（${members} 位居住者命卦）`
          : '九宫飞星已算出；八宅分区未生成',
        members > 0 ? [] : ['未录入居住者出生信息：命卦与八宅分区未生成'],
        liqiNotes,
      ),
    )
  } else {
    const deceased = report.yinMatch?.deceased.length ?? 0
    stages.push(
      stage(
        'liqi',
        2,
        '理气',
        '这套坐向与分金在元运中如何分布？',
        `玄空飞星（${report.chart.period} 运）、分金线度与仙命比对；五派并列、不合并成单一吉凶`,
        deceased > 0 ? 'ready' : 'partial',
        deceased > 0
          ? `九宫飞星与仙命比对已算出（${deceased} 位仙命）`
          : '九宫飞星与分金已算出；仙命比对未生成',
        deceased > 0 ? [] : ['未录入仙命出生信息：仙命比对未生成'],
        liqiNotes,
      ),
    )
  }

  // ── 第三段：择日（时）──
  const candidates = report.zeri.length
  stages.push(
    stage(
      'zeri',
      3,
      '择日',
      '什么时候动？',
      '大煞前置排除 + 正五行 / 三合 / 董公 / 玄空大卦 / 天星五派并列复核；分歧只标记不裁决',
      candidates > 0 ? 'ready' : 'missing',
      candidates > 0
        ? `自报告锚点日起 90 天内筛出 ${candidates} 个候选日`
        : '自报告锚点日起 90 天内未筛出候选日',
      candidates > 0
        ? []
        : ['当前条件下无候选日：多为大煞前置排除或通书宜忌不匹配，可放宽口径或换时间段再试'],
      ['候选日只表示未触达本规则集所列禁忌，不等于适宜施工'],
    ),
  )

  const headline = stages.map((item) => `${item.title} ${item.statusLabel}`).join(' · ')

  const nextSteps: ChainNextStep[] = []
  if (!confidence.supportsLineDegree) {
    nextSteps.push({
      label: '用罗盘复测坐向',
      detail: `当前为「${confidence.label}」，分金与兼向判断不可靠`,
      action: 'compass',
    })
  }
  if (candidates > 0) {
    nextSteps.push({
      label: `查看 ${candidates} 个择日候选`,
      detail: '逐日看五派倾向、排除原因与分歧标记',
      action: 'zeri',
    })
  }
  const xingluan = stages[0]
  if (xingluan.status !== 'ready') {
    nextSteps.push({
      label: '形峦信息待补充',
      detail: xingluan.blockers[0] ?? '需要补充形峦输入',
    })
  }
  nextSteps.push({
    label: '生成留档图',
    detail: '把坐向、九宫与版本信息导出为图片，便于现场核对',
    action: 'poster',
  })

  return {
    stages,
    headline,
    principle: '形峦为体，理气为用，择日定其时。上一段缺输入时，下一段的结论只能作参考。',
    nextSteps,
  }
}
