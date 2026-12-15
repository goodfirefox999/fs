/**
 * 九宫分层显示（A7）：纯呈现层的开关模型，三端同源。
 *
 * 开关状态**不进档案、不进 inputHash**：它只决定盘面与相邻区块显示哪些层，
 * 关闭后再打开即恢复，重开应用回到默认全显。
 *
 * 默认全显＝现行呈现：运/山/向/流年/流月是盘面格内的数值层；
 * 八宅与格局命中标记是各自区块（对照表、格局清单），不往格子里塞新内容，
 * 这样默认态与改动前逐字节一致。
 */
import type { PalaceId, XuanKongChart } from '../types'
import { GRID_ORDER, PALACES } from '../constants/luoshu'

export const PALACE_LAYERS = [
  'yun',
  'shan',
  'xiang',
  'annual',
  'monthly',
  'bazhai',
  'patterns',
] as const

export type PalaceLayerId = (typeof PALACE_LAYERS)[number]

export const PALACE_LAYER_LABELS: Record<PalaceLayerId, string> = {
  yun: '运盘',
  shan: '山盘',
  xiang: '向盘',
  annual: '流年',
  monthly: '流月',
  bazhai: '八宅',
  patterns: '格局命中标记',
}

/** 默认全显（与现行呈现一致） */
export const DEFAULT_LAYERS: PalaceLayerId[] = [...PALACE_LAYERS]

/** 校验一组层 id：必须是已知 id 的子集且不重复，非法一律报错，不静默丢弃。 */
export function normalizeLayers(value: unknown): PalaceLayerId[] {
  if (!Array.isArray(value)) throw new Error('分层开关必须是数组')
  const seen = new Set<PalaceLayerId>()
  for (const item of value) {
    if (typeof item !== 'string' || !(PALACE_LAYERS as readonly string[]).includes(item)) {
      throw new Error(`分层开关非法：${JSON.stringify(item)}`)
    }
    if (seen.has(item as PalaceLayerId)) throw new Error(`分层开关重复：${item}`)
    seen.add(item as PalaceLayerId)
  }
  // 顺序固定为声明顺序，导出与文案不随点击顺序漂移
  return PALACE_LAYERS.filter((id) => seen.has(id))
}

export function isLayerOn(layers: readonly PalaceLayerId[], id: PalaceLayerId): boolean {
  return layers.includes(id)
}

/** 切换一层；保持声明顺序，便于直接写回状态与导出。 */
export function toggleLayer(layers: readonly PalaceLayerId[], id: PalaceLayerId): PalaceLayerId[] {
  const next = new Set(layers)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return PALACE_LAYERS.filter((item) => next.has(item))
}

/** 格局判定层条目（命中、正零神、清单口径）在排盘卡片里的 ruleId 前缀。 */
export const PATTERN_RULE_PREFIX = 'XK_PATTERN'

/** 该条目是否属于「格局命中标记」层：排盘卡片与导出按此显隐。 */
export function isPatternRuleId(ruleId: string): boolean {
  return ruleId.startsWith(`${PATTERN_RULE_PREFIX}_`)
}

/** 各层是否显示：盘面格内五层与两个区块层一一对应。 */
export interface LayerVisibility {
  yun: boolean
  shan: boolean
  xiang: boolean
  annual: boolean
  monthly: boolean
  bazhai: boolean
  patterns: boolean
}

export function layerVisibility(layers: readonly PalaceLayerId[]): LayerVisibility {
  return {
    yun: isLayerOn(layers, 'yun'),
    shan: isLayerOn(layers, 'shan'),
    xiang: isLayerOn(layers, 'xiang'),
    annual: isLayerOn(layers, 'annual'),
    monthly: isLayerOn(layers, 'monthly'),
    bazhai: isLayerOn(layers, 'bazhai'),
    patterns: isLayerOn(layers, 'patterns'),
  }
}

/** 分层状态文案：导出与界面共用，必须写清当前显示与已隐藏的层。 */export function layersNote(layers: readonly PalaceLayerId[]): string {
  const shown = PALACE_LAYERS.filter((id) => isLayerOn(layers, id))
  const hidden = PALACE_LAYERS.filter((id) => !isLayerOn(layers, id))
  if (!hidden.length) return '分层：全显（运盘、山盘、向盘、流年、流月、八宅、格局命中标记）。'
  if (!shown.length) return '分层：全部隐藏（仅显示宫位方位）。'
  return (
    `分层：显示 ${shown.map((id) => PALACE_LAYER_LABELS[id]).join('、')}；` +
    `已隐藏 ${hidden.map((id) => PALACE_LAYER_LABELS[id]).join('、')}。`
  )
}

export interface PalaceCellView {
  palace: PalaceId
  trigram: string
  direction: string
  /** 运/山/向/流年/流月：对应层关闭时为 undefined，界面不渲染该数值 */
  yun?: number
  shan?: number
  xiang?: number
  annual?: number
  monthly?: number
}

/**
 * 按分层取出九宫格内容（洛书九宫排布顺序）。
 *
 * 只做「取哪几个数」，不重算盘面：关闭的层连数值都不返回，
 * 界面与导出都不可能把隐藏层偷偷画出来。
 */
export function palaceCellsOf(
  chart: XuanKongChart,
  layers: readonly PalaceLayerId[],
): PalaceCellView[] {
  const visible = layerVisibility(layers)
  return GRID_ORDER.map((palace) => {
    const cell = chart.palaces.find((item) => item.palace === palace)
    if (!cell) throw new Error(`盘面缺少宫位 ${palace}`)
    const meta = PALACES[palace]
    const view: PalaceCellView = {
      palace,
      trigram: meta.trigram,
      direction: meta.direction,
    }
    if (visible.yun) view.yun = cell.yun
    if (visible.shan) view.shan = cell.shan
    if (visible.xiang) view.xiang = cell.xiang
    if (visible.annual && cell.annual !== undefined) view.annual = cell.annual
    if (visible.monthly && cell.monthly !== undefined) view.monthly = cell.monthly
    return view
  })
}
