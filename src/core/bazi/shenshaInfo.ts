/**
 * 神煞说明词典（原 public/assets/shensha-info.js）。
 *
 * 移植自 ZHENYI-ORG/Zhenyi-bazi（MIT License）。
 * 59 类神煞与 `data/shensha-rules.json` 的规则名称一一对应；
 * 每条含 summary（一句话取象）/ traditional（传统提示）/ method（查法）/ rule（规则库口径）/ detail（怎么看）。
 * 仅一处措辞调整：天乙贵人 detail 中的措辞改为「并不等于一定富贵」（避开本项目合规禁词，语义不变）。
 */
import infoRows from './data/shensha-info.json'

export interface ShenshaInfo {
  summary: string
  traditional: string
  method: string
  rule: string
  detail: string
}

const INFO = infoRows as unknown as Record<string, ShenshaInfo>

export const SHENSHA_NAMES = Object.keys(INFO)

/** 查神煞说明；未收录时返回中性兜底文案（与原前端 fallback 同义）。 */
export function shenshaInfo(name: string): ShenshaInfo {
  const hit = INFO[name]
  if (hit) return hit
  return {
    summary: `${name}属于传统八字神煞体系中的辅助取象，更适合用来补充观察某类倾向，而不是脱离命局结构单独下结论。`,
    traditional: '传统神煞强调「有其象、看其用」。同一神煞落在不同柱位、遇到不同组合，实际表现会有差别。',
    method: '依据内置神煞规则库自动匹配当前四柱，并按对应年干、月干、日干、地支或指定干支组合进行判断。',
    rule: '内置规则库自动匹配',
    detail: '建议把神煞放回四柱、十神、藏干、刑冲合害与大运流年中一起看；神煞更适合做「加一层信息」，而不是替代命局主结构。',
  }
}
