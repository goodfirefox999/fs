/**
 * 判盘盘面探索辅助（吸收自上游 result.html 的「关系留意」与「四柱节点查看」交互）。
 *
 * - `relationHints(judgment)`：天干留意 / 地支留意（合冲害破刑三合三会去重摘要）；
 * - `pillarNodeRoles(judgment)`：第一主线主体 / 目标节点角色（用于四柱高亮）；
 * - `buildNodeInspector(judgment, nodeId)`：单个干支节点的位置、十神、宾主、根气、来源、当前意向与参与关系。
 *
 * 只读 `BlindJudgmentResult`，不新增判断。
 */
import type { BlindJudgmentResult } from './judgment/types'

export const INTENT_TYPE_LABELS: Record<string, string> = {
  seek_wealth: '取财',
  seek_authority: '取官',
  output: '输出',
  generate_wealth: '生财',
  control_authority: '制官杀',
  transform_pressure: '官杀化印',
  control_output: '印制食伤',
  control_resource: '财制印',
}

export const INSPECT_RELATION_LABELS: Record<string, string> = {
  generate: '生',
  control: '克',
  stem_combine: '天干合',
  branch_combine: '六合',
  clash: '冲',
  harm: '穿害',
  break: '破',
  punish: '刑',
  tonglu: '通禄',
  tomb_candidate: '墓库候选',
  sanhe: '三合',
  sanhui: '三会',
  sanxing: '三刑成组',
  same_char: '同字',
  stem_branch_combine: '干支自合',
}

const HINT_META: Record<string, { group: 'stem' | 'branch'; label: string }> = {
  stem_combine: { group: 'stem', label: '合' },
  branch_combine: { group: 'branch', label: '合' },
  clash: { group: 'branch', label: '冲' },
  harm: { group: 'branch', label: '害' },
  break: { group: 'branch', label: '破' },
  punish: { group: 'branch', label: '刑' },
  sanhe: { group: 'branch', label: '三合' },
  sanhui: { group: 'branch', label: '三会' },
}

/** 天干 / 地支留意摘要（与上游 relationHintText 同逻辑：按关系类型与字集去重）。 */
export function relationHints(judgment: Partial<BlindJudgmentResult> | null | undefined): {
  stem: string
  branch: string
} {
  const facts: any = judgment?.facts || {}
  const nodes: Record<string, any> = Object.fromEntries((facts.nodes || []).map((n: any) => [n.id, n]))
  const build = (group: 'stem' | 'branch') => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const rel of (judgment?.relations || []) as any[]) {
      const meta = HINT_META[rel.type]
      if (!meta || meta.group !== group) continue
      const relNodes = (rel.nodes || [])
        .map((id: string) => nodes[id])
        .filter((n: any) => n && n.position === (group === 'stem' ? 'stem' : 'branch'))
      if (relNodes.length < 2) continue
      const chars = relNodes.map((n: any) => n.char).filter(Boolean)
      if (chars.length < 2) continue
      const key = `${rel.type}|${[...new Set(chars)].sort().join('')}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(
        rel.type === 'sanhe' || rel.type === 'sanhui'
          ? `${chars.join('')}·${meta.label}${rel.result_element || ''}`
          : `${chars.join('')}${meta.label}`
      )
    }
    return out.length ? out.join('、') : '无明显合冲关系'
  }
  return { stem: build('stem'), branch: build('branch') }
}

export type NodeRole = 'actor' | 'target' | 'both' | ''

/** 第一主线的主体 / 目标节点角色映射（用于四柱节点高亮）。 */
export function pillarNodeRoles(judgment: Partial<BlindJudgmentResult> | null | undefined): Record<string, NodeRole> {
  const primary: any = judgment?.mainline?.primary
  const roles: Record<string, NodeRole> = {}
  if (!primary) return roles
  const actor = new Set<string>(primary.actorNodes || [])
  const target = new Set<string>([
    ...(primary.targetNodes || []),
    ...(primary.resultNodes || []),
    ...(primary.bridgeNodes || []),
  ])
  for (const id of actor) roles[id] = target.has(id) ? 'both' : 'actor'
  for (const id of target) if (!roles[id]) roles[id] = 'target'
  return roles
}

export interface NodeInspectorRelation {
  type: string
  label: string
  others: string
  relationId: string
}

export interface NodeInspector {
  nodeId: string
  title: string
  char: string
  tenGod: string
  positionLabel: string
  side: 'host' | 'guest' | 'mixed' | 'unknown'
  sideLabel: string
  sideReason: string
  rootText: string
  originText: string
  intentText: string
  relationCount: number
  relations: NodeInspectorRelation[]
}

const POSITION_LABELS: Record<string, string> = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' }

const CAPACITY_TEXT: Record<string, string> = {
  strong_direct_root: '坐下直接根 / 禄根',
  strong_qi: '坐下长生得气',
  medium_qi: '坐下墓库 / 中等得气',
  weak_qi: '坐下余气 · 较弱',
  external_support_only: '仅其它柱外援，不作坐下通根',
  unsupported: '未见明确根气',
}

const ORIGIN_TEXT: Record<string, string> = {
  host: '根源偏主位',
  guest: '根源偏宾位',
  mixed: '根源跨主客',
  none: '未见明确来源',
}

/** 单节点探索：把判盘结果里与该节点相关的宾主 / 根气 / 来源 / 意向 / 关系整理成可读字段。 */
export function buildNodeInspector(
  judgment: Partial<BlindJudgmentResult> | null | undefined,
  nodeId: string
): NodeInspector | null {
  const facts: any = judgment?.facts || {}
  const nodes: any[] = facts.nodes || []
  const node = nodes.find((n: any) => n.id === nodeId)
  if (!node) return null

  const sideState: any = (judgment?.guest_host as any)?.nodeStates?.[nodeId] || {}
  const root: any = ((judgment as any)?.roots || []).find((x: any) => x.stemNodeId === nodeId)
  const origin: any = ((judgment as any)?.origins || []).find((x: any) => x.nodeId === nodeId)
  const intent: any = ((judgment as any)?.intents || []).find((x: any) => x.nodeId === nodeId)
  const relationList: any[] = ((judgment?.relations || []) as any[]).filter((r) => (r.nodes || []).includes(nodeId))

  const positionLabel = `${POSITION_LABELS[node.pillar] || ''}${node.position === 'stem' ? '天干' : node.position === 'branch' ? '地支' : '藏干'}`
  const tenGod = node.isDayMaster ? '日主' : node.tenGod || '—'
  const title = `${node.char}${node.tenGod && node.tenGod !== '日元' ? ` · ${node.tenGod}` : node.isDayMaster ? ' · 日主' : ''}`
  const side: NodeInspector['side'] = sideState.side === 'host' || sideState.side === 'guest' || sideState.side === 'mixed' ? sideState.side : 'unknown'
  const sideLabel = side === 'host' ? '主位' : side === 'guest' ? '宾位' : side === 'mixed' ? '主宾之间' : '—'

  let rootText: string
  if (root) {
    rootText = CAPACITY_TEXT[root.capacity_status] || (root.status === 'rooted' ? '有根且较稳' : root.status === 'weak_root' ? '有根但偏弱' : '未见明确根气')
  } else {
    rootText = node.position === 'branch' ? '地支实体' : '—'
  }
  const originText = origin ? ORIGIN_TEXT[origin.sourceSide] || '地支实体' : node.position === 'branch' ? '地支实体' : '—'
  const intentText = (intent?.intents || [])
    .map((x: any) => INTENT_TYPE_LABELS[x.type] || x.type)
    .join('、') || '未形成独立意向'

  const relations: NodeInspectorRelation[] = relationList.slice(0, 8).map((r) => ({
    type: r.type,
    label: INSPECT_RELATION_LABELS[r.type] || r.type,
    others: (r.nodes || [])
      .filter((id: string) => id !== nodeId)
      .map((id: string) => nodes.find((n: any) => n.id === id)?.char || '')
      .filter(Boolean)
      .join('、'),
    relationId: r.id,
  }))

  return {
    nodeId,
    title,
    char: node.char,
    tenGod,
    positionLabel,
    side,
    sideLabel,
    sideReason: sideState.reason || '—',
    rootText,
    originText,
    intentText,
    relationCount: relationList.length,
    relations,
  }
}
