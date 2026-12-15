/**
 * 窗口级报告：一次扫描的完整交付物。
 *
 * 与单日报告的区别：单日回答「这一天为什么能用/不能用」，
 * 窗口报告回答「这几个月里哪几天能用、其余为什么不能用」——
 * 后者才是拿去给主事人看的东西，所以它必须同时给出候选清单与排除统计。
 */

import type { ZeRiResult } from '@core/types'
import type { PaipanChart, PaipanReport, PaipanSubRule } from '@core/paipan'
import type { LuanTouLayer } from '@core/luantou/types'
import {
  DEFAULT_LAYERS,
  isLayerOn,
  isPatternRuleId,
  layersNote,
  palaceCellsOf,
  type PalaceCellView,
  type PalaceLayerId,
} from '@core/paipan/layers'
import { RULE_PACK_VERSION } from '@core/zeri/version'
import { EXCLUDED_STAGE_LABELS } from '@core/engines/tiers'
import { luckyHourText } from '@core/zeri/facts'
import { VERIFICATION_LABELS } from '@core/zeri/types'
import {
  XUAN_KONG_PATTERN_SECONDARY_NOTE,
  XUAN_KONG_PATTERN_SECONDARY_TITLE,
} from '@core/engines/xuankongPatterns'
import { PRINT_HINT, REPORT_CSS, TENDENCY_LABEL, escapeHtml, evidenceTag, renderAttribution, tendencySummary } from './shared'
import { renderLuanTouSection } from './luantou'

export interface WindowReportMeta {
  generatedAt: string
  taskLabel: string
  mountShan: string
  sittingDeg: number
  startDate: string
  daysCount: number
  inputHash?: string
  /** 同一坐向的排盘四派，附在报告末尾；缺省则不出这一节 */
  paipan?: PaipanReport
  /** 九宫盘面（运/山/向/流年/流月）；缺省则不出盘面表 */
  paipanChart?: PaipanChart
  /** 分层开关当前状态：导出按此渲染并注明分层状态；缺省＝全显 */
  layers?: PalaceLayerId[]
  /** 当前档案的峦头标注层；缺省则不出该节。坐向沿用本报告的坐山线度（真北） */
  luantou?: LuanTouLayer
  /** 生成时使用的口径说明（如三煞层级、开关状态） */
  policyNotes?: string[]
  /** 与上次保存档案的归因（可选；无档案时不渲染该节） */
  attribution?: { kind: string; narrative: string } | null
}

/** 章节序号：排盘、峦头两节按有无顺延，「说明与边界」永远在最后。 */
const SECTION_NUMERALS = ['八', '九', '十', '十一']

function stat(label: string, value: number | string, hint?: string): string {
  return `<div class="stat"><b>${escapeHtml(value)}</b><span>${escapeHtml(label)}${
    hint ? ` · ${escapeHtml(hint)}` : ''
  }</span></div>`
}

const RULE_HEAD = '<thead><tr><th>规则</th><th>判定</th><th>依据</th><th>证据等级</th></tr></thead>'

/** 排盘条目行：主要区与次级区共用同一渲染，避免两处各写一份。 */
function ruleRows(rules: PaipanSubRule[]): string {
  return rules
    .map(
      (rule) => `
            <tr>
              <td>${escapeHtml(rule.name)}</td>
              <td class="serif verdict-cell">${escapeHtml(rule.verdict ?? '—')}</td>
              <td class="muted">${escapeHtml(rule.reasons.join('；') || rule.dataGap || '—')}</td>
              <td>${evidenceTag(rule.source.evidence)}${
                rule.verification
                  ? `<span class="muted"> · ${escapeHtml(VERIFICATION_LABELS[rule.verification])}</span>`
                  : ''
              }</td>
            </tr>`,
    )
    .join('')
}

/** 九宫盘面表：按当前分层渲染，关闭的层连数值都不出现（洛书九宫排布，3×3）。 */
function boardRows(cells: PalaceCellView[]): string {
  const cellHtml = (cell: PalaceCellView) => {
    const parts: string[] = []
    if (cell.shan !== undefined) parts.push(`山 ${cell.shan}`)
    if (cell.xiang !== undefined) parts.push(`向 ${cell.xiang}`)
    if (cell.yun !== undefined) parts.push(`运 ${cell.yun}`)
    if (cell.annual !== undefined) parts.push(`年 ${cell.annual}`)
    if (cell.monthly !== undefined) parts.push(`月 ${cell.monthly}`)
    return (
      `<td><div class="serif">${escapeHtml(cell.direction)} · ${escapeHtml(cell.trigram)}</div>` +
      `<div class="muted">${escapeHtml(parts.join(' · ') || '—')}</div></td>`
    )
  }
  return [0, 1, 2]
    .map((row) => `<tr>${cells.slice(row * 3, row * 3 + 3).map(cellHtml).join('')}</tr>`)
    .join('')
}

export function renderWindowReportHtml(result: ZeRiResult, meta: WindowReportMeta): string {
  const endDate = (() => {
    const [year, month, day] = meta.startDate.split('-').map(Number)
    const end = new Date(Date.UTC(year, month - 1, day + meta.daysCount - 1))
    return end.toISOString().slice(0, 10)
  })()

  const items = [...result.items].sort((a, b) => a.solarDate.localeCompare(b.solarDate))
  const rejections = [...result.rejections].sort((a, b) => b.count - a.count)

  const candidateRows = items
    .map(
      (item) => `
      <tr>
        <td class="serif">${escapeHtml(item.solarDate)}</td>
        <td>${escapeHtml(item.weekDay)} · ${escapeHtml(item.lunarDate)}</td>
        <td class="serif">${escapeHtml(item.ganZhi)}</td>
        <td>${escapeHtml(item.zhiXing)} · ${escapeHtml(item.xiu)}（${escapeHtml(item.xiuLuck)}）</td>
        <td>${escapeHtml(tendencySummary(item.schools))}</td>
        <td>${escapeHtml(item.matchedYi.slice(0, 4).join('、') || '—')}</td>
        <td>${escapeHtml(item.levelName)}</td>
      </tr>`,
    )
    .join('')

  const rejectionRows = rejections
    .map(
      (item) => `
      <tr>
        <td class="serif">${escapeHtml(item.name)}</td>
        <td>${item.count}</td>
        <td>${escapeHtml(item.review ? '可人工复核后放宽' : '不可放宽')}</td>
        <td>${
          item.luckyStarDays
            ? `${item.luckyStarDays} 天 · ${escapeHtml(item.luckyStarSamples.join('，'))}`
            : '<span class="muted">—</span>'
        }</td>
        <td class="muted">${escapeHtml(item.source)}</td>
      </tr>`,
    )
    .join('')

  const tierRows = result.tiers
    .map(
      (tier) => `
      <tr>
        <td>${escapeHtml(tier.label)}</td>
        <td class="serif">${escapeHtml(tier.item.solarDate)} · ${escapeHtml(tier.item.weekDay)} · ${escapeHtml(tier.item.ganZhi)}日</td>
        <td>${escapeHtml(tier.reason)}</td>
        <td class="muted">${escapeHtml(tier.gap || '—')}</td>
      </tr>`,
    )
    .join('')

  const excludedRows = result.excludedDays
    .map(
      (day) => `
      <tr>
        <td class="serif">${escapeHtml(day.solarDate)} · ${escapeHtml(day.weekDay)} · ${escapeHtml(day.ganZhi)}日</td>
        <td>${escapeHtml(EXCLUDED_STAGE_LABELS[day.stage])}</td>
        <td>${escapeHtml(day.reasons.join('；'))}</td>
      </tr>`,
    )
    .join('')

  const luckyRows = items
    .map(
      (item) => `
      <tr>
        <td class="serif">${escapeHtml(item.solarDate)}</td>
        <td class="serif">${escapeHtml(item.ganZhi)}日</td>
        <td>${escapeHtml(luckyHourText(item.luckyHourDetails))}</td>
      </tr>`,
    )
    .join('')

  // 分层开关：导出按当前状态渲染并注明分层状态；缺省全显＝现行呈现
  const layers = meta.layers ?? DEFAULT_LAYERS
  const showBaZhai = isLayerOn(layers, 'bazhai')
  const showPatterns = isLayerOn(layers, 'patterns')
  const boardSection = meta.paipanChart
    ? `<h3>九宫盘面</h3>
  <p class="note">${escapeHtml(layersNote(layers))}</p>
  <table class="grid"><tbody>${boardRows(palaceCellsOf(meta.paipanChart.chart, layers))}</tbody></table>`
    : ''

  const paipanSection = meta.paipan
    ? `
  <h2>八、排盘（同一坐向）</h2>
  <p class="note">四派回答的不是同一个问题，并列展示，不做跨派合并。</p>
  ${boardSection}
  ${meta.paipan.schools
    .filter((school) => school.school !== 'BA_ZHAI' || showBaZhai)
    .map((school) => {
      const primary = school.subRules.filter(
        (rule) => rule.tier !== 'SECONDARY' && (showPatterns || !isPatternRuleId(rule.ruleId)),
      )
      const secondary = showPatterns
        ? school.subRules.filter((rule) => rule.tier === 'SECONDARY')
        : []
      return `
    <div class="school">
      <div class="school-head">
        <b class="serif">${escapeHtml(school.schoolLabel)}</b>
        <span class="tag">${escapeHtml(TENDENCY_LABEL[school.tendency] ?? school.tendency)}</span>
        ${school.status !== 'FULL' ? '<span class="tag warn">数据不足</span>' : ''}
      </div>
      ${school.partialReason ? `<p class="note">${escapeHtml(school.partialReason)}</p>` : ''}
      <table class="grid">
        ${RULE_HEAD}
        <tbody>${ruleRows(primary)}</tbody>
      </table>
      ${
        secondary.length
          ? `<h3>${escapeHtml(XUAN_KONG_PATTERN_SECONDARY_TITLE)}</h3>
      <p class="note">${escapeHtml(XUAN_KONG_PATTERN_SECONDARY_NOTE)}</p>
      <table class="grid">
        ${RULE_HEAD}
        <tbody>${ruleRows(secondary)}</tbody>
      </table>`
          : ''
      }
      ${school.conflictFlags.map((flag) => `<p class="note warn">${escapeHtml(flag)}</p>`).join('')}
    </div>`
    })
    .join('')}
  ${meta.paipan.dataGaps.length ? `<p class="note">数据缺口：${escapeHtml(meta.paipan.dataGaps.join('；'))}</p>` : ''}
  ${meta.paipan.notes.map((note) => `<p class="note">${escapeHtml(note)}</p>`).join('')}
  `
    : ''

  const luantouSection = meta.luantou
    ? `
  <h2>${meta.paipan ? '九' : '八'}、峦头标注与判定</h2>
  ${renderLuanTouSection(meta.luantou, meta.sittingDeg)}
  `
    : ''
  const tailIndex = (meta.paipan ? 1 : 0) + (meta.luantou ? 1 : 0)
  const tailNumeral = SECTION_NUMERALS[tailIndex]

  const policyList = (meta.policyNotes ?? [])
    .map((note) => `<li>${escapeHtml(note)}</li>`)
    .join('')

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>择日窗口报告 · ${escapeHtml(meta.startDate)} 起 ${escapeHtml(meta.daysCount)} 天</title>
<style>${REPORT_CSS}</style>
</head>
<body>
<div class="sheet">
  <h1>择日窗口报告</h1>
  <p class="meta">
    ${escapeHtml(meta.taskLabel)} · ${escapeHtml(meta.mountShan)}山 ${escapeHtml(meta.sittingDeg)}°（真北）·
    ${escapeHtml(meta.startDate)} 至 ${escapeHtml(endDate)} ·
    生成于 ${escapeHtml(meta.generatedAt)} ·
    规则包 ${escapeHtml(RULE_PACK_VERSION)}
    ${meta.inputHash ? ` · 输入哈希 ${escapeHtml(meta.inputHash.slice(0, 8))}` : ''}
  </p>
  <p class="print-hint">${PRINT_HINT}</p>

  <h2>一、概览</h2>
  <div class="stat-row">
    ${stat('扫描天数', result.scanned)}
    ${stat('前置层排除', result.rejected, '命中大煞即不评分')}
    ${stat('宜忌不符', result.unmatched, '未被排除但不符合用事宜忌')}
    ${stat('候选', items.length)}
  </div>
  <p class="note">
    候选 = 通过前置层、且符合本次用事的通书宜忌。
    排除与不符的天数之和可能大于扫描天数，因为同一天可命中多条。
  </p>

  <h2>二、候选日<span class="count">${items.length} 天</span></h2>
  ${
    items.length
      ? `<table class="grid">
    <thead>
      <tr><th>日期</th><th>星期 / 农历</th><th>日干支</th><th>建除 · 宿</th><th>五派倾向</th><th>宜</th><th>等第</th></tr>
    </thead>
    <tbody>${candidateRows}</tbody>
  </table>
  <p class="note">五派倾向为各派原始输出的计数，不代表合并结论；单日依据请另出「单日复核报告」。</p>`
      : '<p class="verdict bad">本窗口内没有候选日。请查看下方排除统计，确认是条件过严还是窗口本身不宜。</p>'
  }

  <h2>三、前置层排除统计<span class="count">累计 ${rejections.reduce((sum, item) => sum + item.count, 0)} 次</span></h2>
  ${
    rejections.length
      ? `<table class="grid">
    <thead>
      <tr><th>大煞</th><th>天数</th><th>可否放宽</th><th>三吉星仍被排除</th><th>出处</th></tr>
    </thead>
    <tbody>${rejectionRows}</tbody>
  </table>
  <p class="note">同一日可犯多条，故累计次数大于排除天数。「三吉星仍被排除」是「吉星不解大煞」的可见证据。</p>`
      : '<p class="note">本窗口未命中前置层大煞。</p>'
  }

  <h2>四、筛选说明</h2>
  <ul>${result.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>
  ${policyList ? `<h3>本次口径</h3><ul>${policyList}</ul>` : ''}

  <h2>五、三档结论<span class="count">${result.tiers.length} 档</span></h2>
  <p class="note">
    三档在全部 ${result.eligible} 天合格候选中按当前口径排序选取。${escapeHtml(result.tierRule)}
  </p>
  ${
    result.tiers.length
      ? `<table class="grid">
    <thead>
      <tr><th>档</th><th>日期</th><th>理由</th><th>差在</th></tr>
    </thead>
    <tbody>${tierRows}</tbody>
  </table>`
      : '<p class="note">本窗口无合格候选，三档为空。</p>'
  }
  ${result.tierNote ? `<p class="note">${escapeHtml(result.tierNote)}</p>` : ''}

  <h2>六、已排除的日子<span class="count">${result.excludedDays.length} 天</span></h2>
  ${
    result.excludedDays.length
      ? `<table class="grid">
    <thead>
      <tr><th>日期</th><th>阶段</th><th>原因</th></tr>
    </thead>
    <tbody>${excludedRows}</tbody>
  </table>
  <p class="note">同一日命中多项时全部列出；逐日条数恒等于前置层排除与附加条件跳过之和。</p>`
      : '<p class="note">本窗口没有被排除的日子。</p>'
  }

  <h2>七、吉时换算<span class="count">${items.length} 天</span></h2>
  ${
    items.length
      ? `<table class="grid">
    <thead>
      <tr><th>日期</th><th>日干支</th><th>吉时</th></tr>
    </thead>
    <tbody>${luckyRows}</tbody>
  </table>
  <p class="note">时辰按真太阳时划分，钟表时间＝真太阳时 − offset（地方平时修正＋均时差）；未填经度时只显示时支，不换算。</p>`
      : '<p class="note">本窗口没有候选日，无吉时可列。</p>'
  }

  ${paipanSection}
  ${luantouSection}

  <h2>${tailNumeral}、说明与边界</h2>
  <ul>
    <li>本报告为传统规则整理与筛选工具输出，<strong>不构成工程安全、结构鉴定、医疗、法律或规划意见</strong>。</li>
    <li>不承诺准确率；候选日仅表示「未触达本规则集所列禁忌」，不等于适宜施工或必吉。</li>
    <li>每条规则都标了<strong>证据等级</strong>：<strong>核</strong>＝原文已核对、<strong>算</strong>＝已计算验证、<strong>通</strong>＝公认出处但原文未核对、<strong>派</strong>＝流派口径。${
      meta.paipan
        ? '排盘格局层（三般卦／合十／伏吟反吟／入囚／正零神）的判定条件已与三套独立实现逐局对拍（@soul-atelier/xuankong、voidforall/fengshui.skill、Brhiza/mingyu），标「算」，但原文仍未逐条核对；其余规则没有一条达到「核」或「算」，凡标「通」「派」者请勿当作已确认的定论。'
        : '<strong>当前没有任何一条达到「核」或「算」</strong>，凡标「通」「派」者请勿当作已确认的定论。'
    }</li>
    ${
      meta.luantou
        ? '<li>峦头节只输出类型、方位、距离/夹角与依据，<strong>不作吉凶判断，也不提供调整建议</strong>；阈值均为可调的经验默认值，标「派」、原文未核对，不是古法。几何量（方位、距离、夹角、面积、落宫）由本工具计算并有单测覆盖。</li>'
        : ''
    }
    <li>涉及施工、地质、消防与纪念地事项，须由专业人士现场复核后再决定。</li>
  </ul>

  ${renderAttribution(meta.attribution)}

  <footer>
    居境罗盘 · 桌面工作台 · 规则包 ${escapeHtml(RULE_PACK_VERSION)} ·
    本文件为自包含 HTML，可用浏览器「打印为 PDF」归档。
  </footer>
</div>
</body>
</html>`
}
