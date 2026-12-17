/**
 * 八字排盘模块（吸收自 ZHENYI-ORG/Zhenyi-bazi，MIT License）。
 *
 * 能力范围：
 * - 四柱排盘：0 点换日 / 早晚子时分排 / 立春分年 / 精确节令分月 / 真太阳时（含 IANA 时区与夏令时）
 * - 十神、藏干、纳音、旬空、十二长生、胎元 / 命宫 / 身宫 / 胎息
 * - 盲派虚岁起运（三日一岁，余一舍余二进）、年命纳音交运（真实时辰窗口）、大运干支五年分运
 * - 流年（立春为界）、流月（十二节令）、小运、四柱大限、五行评分
 * - 结构化神煞规则引擎（原局 + 大运 + 流年）
 * - 盲派做功判盘（第一主功、宾主体用、墓库状态机、根气分层、阶段门、State Replay）
 *
 * 与 `core/zeri` 的关系：择日侧仍以 lunar-javascript 为历法事实源；
 * 本模块是独立的八字命理口径（盲派），不改变择日与排盘四派的既有结论。
 */

export { computeBazi, buildBaziFlowMonths, analyzeBazi } from './compute'
export { LocalChartAdapter } from './chart'
export { LocalPaipan } from './calendar'
export { TrueSolarTimeCalculator } from './solarTime'
export { ShenShaMatcher } from './shensha'
export { WuXingScorer } from './wuxing'
export { BlindJudgmentEngine } from './judgment/engine'
export type {
  BaziChart,
  BaziFlowMonth,
  BaziHiddenStem,
  BaziInput,
  BaziPillar,
  BaziResult,
  BaziShiShen,
} from './types'
export type { BlindJudgmentResult, GongPath, JudgmentPresentation, RelationFact } from './judgment/types'
export * from './present'
export { SHENSHA_NAMES, shenshaInfo, type ShenshaInfo } from './shenshaInfo'
export {
  coordQualityNote,
  coordText,
  friendlyCity,
  getArea,
  getAreas,
  getCities,
  getCity,
  getProvince,
  getProvinces,
  isVirtualCity,
  regionPath,
  resolveRegion,
  type RegionArea,
  type RegionCity,
  type RegionProvince,
  type ResolvedRegion,
} from './regions'
export {
  INTENT_TYPE_LABELS,
  INSPECT_RELATION_LABELS,
  buildNodeInspector,
  pillarNodeRoles,
  relationHints,
  type NodeInspector,
  type NodeInspectorRelation,
  type NodeRole,
} from './inspect'
export { buildBaziPreview, seasonLine, stemProfile, type BaziPreview } from './preview'
