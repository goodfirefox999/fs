/**
 * 玄空格局判定层：在既有盘面之上做纯函数判定，不重算盘面、不改起星口径。
 *
 * 只实现判定条件在两套以上独立实现中一致的格局：
 * 三般卦（父母／连珠）、合十（山星与运盘、向星与运盘、山星与向星）、
 * 伏吟与反吟（全盘／单宫，山星与向星分开判）、入囚（山星／向星）、正零神方位。
 * 城门、七星打劫、照神各派判定条件分歧，本批不写判定，只列在 `unimplemented`。
 *
 * 每条结果带名称、命中宫位/星、依据一句话、出处与核对状态：
 * `evidence: 'computed'` 表示判定条件已与独立实现逐局对拍一致，
 * `verification: 'unverified'` 表示原文未逐条核对——两者是不同的事，不得互相顶替。
 * 文案只陈述数值关系，不作吉凶判断，也不给摆件类建议。
 *
 * 与四局 `pattern` / `flags` 是并列关系：四局回答「当运星到哪一宫」，
 * 本层回答「盘面数值关系成不成立」，同盘可并存，本层不挤占、不改名四局。
 */

import type {
  PalaceChart,
  PalaceId,
  XuanKongChart,
  XuanKongPatternCode,
  XuanKongPatternHit,
  XuanKongPatternResult,
  XuanKongZhengLing,
} from '../types'
import type { EvidenceLevel, SourceRef, VerificationStatus } from '../zeri/types'
import { PALACES, PALACE_IDS } from '../constants/luoshu'

const EVIDENCE: EvidenceLevel = 'computed'
const VERIFICATION: VerificationStatus = 'unverified'

const LOCUS = '清·沈竹礽，民国刊本；本项目未逐条核对原书卷次'
const MODERN =
  '判定条件已与三套独立实现逐局对拍：@soul-atelier/xuankong v0.4.0（MIT）下卦 216 局、' +
  'voidforall/fengshui.skill（MIT）下卦 216 局与替卦 216 局、Brhiza/mingyu（MIT）同一批 432 局的判定结果'

function sourceOf(code: string, title: string, lineageNote: string): SourceRef {
  return {
    id: `XK_PATTERN_${code}`,
    title,
    locus: LOCUS,
    modern: MODERN,
    lineageNote,
    evidence: EVIDENCE,
  }
}

const SANBAN_SOURCE = sourceOf(
  'SAN_BAN',
  '《沈氏玄空学》三般卦（父母／连珠）',
  '判定条件（九宫逐宫运·山·向三数成 147/258/369 为父母、相连三数为连珠，两者互斥）' +
    '与 @soul-atelier/xuankong、voidforall/fengshui.skill、Brhiza/mingyu 三套实现一致；' +
    'funfwo/Fengshui 只判中宫一宫，口径更窄，未采用。'
)

const HESHI_SOURCE = sourceOf(
  'HE_SHI',
  '《沈氏玄空学》合十（山星、向星与运盘）',
  '判定条件（九宫逐宫 山星＋运星＝10 或 向星＋运星＝10）与 @soul-atelier/xuankong、' +
    'voidforall/fengshui.skill、Brhiza/mingyu 三套实现一致。'
)

const SHAN_XIANG_HESHI_SOURCE = sourceOf(
  'SHAN_XIANG_HE_SHI',
  '《沈氏玄空学》合十（山星与向星）',
  '判定条件（九宫逐宫 山星＋向星＝10）见于 Brhiza/mingyu 与 funfwo/Fengshui 两套实现，' +
    '并已与 Brhiza/mingyu 在 432 局上逐局对拍一致；@soul-atelier/xuankong 与 voidforall/fengshui.skill ' +
    '的合十只判山、向与运盘，未列此项。本项目按「双源一致」实现；若要收窄到山、向与运盘两项，撤销本条即可。'
)

const FAN_FU_YIN_SOURCE = sourceOf(
  'FAN_FU_YIN',
  '《沈氏玄空学》反吟伏吟',
  '判定条件（盘面逐宫等于元旦盘本宫数为伏吟、与本宫数相加为十为反吟；九宫全中为全盘，' +
    '否则只列数值相合之宫）与 @soul-atelier/xuankong、Brhiza/mingyu 一致；' +
    'voidforall/fengshui.skill 只报全盘，不报单宫。' +
    '非全盘时单宫项在结构上必有一宫命中，属数值关系陈述，不是稀有格局。'
)

const RU_QIU_SOURCE = sourceOf(
  'RU_QIU',
  '《沈氏玄空学》令星入囚',
  '判定条件（中宫山盘或向盘等于当运数）与 @soul-atelier/xuankong、Brhiza/mingyu 一致；' +
    '下卦 216 局在结构上不成立，只在替卦盘出现。Brhiza/mingyu 另有「五运免囚」条款，' +
    '本项目五运盘面不会触发入囚，两口径结果相同。'
)

const ZHENG_LING_SOURCE = sourceOf(
  'ZHENG_LING',
  '《沈氏玄空学》正神零神方位',
  '正神取当运数所在洛书宫、零神取（10 − 当运数）所在洛书宫，与 @soul-atelier/xuankong、' +
    'Brhiza/mingyu 一致；照神三方口径不一，未实现；五运两源口径不一致且须按年份区分前后十年，标为未计算。'
)

/** 已实现格局清单：无命中时界面必须展示，不得留空。 */
export const XUAN_KONG_PATTERN_IMPLEMENTED: string[] = [
  '父母三般卦',
  '连珠三般卦',
  '山星合十',
  '向星合十',
  '山向合十',
  '伏吟（全盘／单宫，山星与向星分别判定）',
  '反吟（全盘／单宫，山星与向星分别判定）',
  '入囚（山星／向星）',
  '正零神方位',
]

/** 因各派判定条件分歧而未实现的项目；界面一并列出，以免被读成「已穷尽」。 */
export const XUAN_KONG_PATTERN_UNIMPLEMENTED: string[] = ['城门', '七星打劫', '照神']

type Plate = 'shan' | 'xiang'

const PLATE_LABEL: Record<Plate, string> = { shan: '山星', xiang: '向星' }

const FU_YIN_WHOLE: Record<Plate, XuanKongPatternCode> = {
  shan: 'QUAN_PAN_FU_YIN_SHAN',
  xiang: 'QUAN_PAN_FU_YIN_XIANG',
}
const FU_YIN_SINGLE: Record<Plate, XuanKongPatternCode> = {
  shan: 'DAN_GONG_FU_YIN_SHAN',
  xiang: 'DAN_GONG_FU_YIN_XIANG',
}
const FAN_YIN_WHOLE: Record<Plate, XuanKongPatternCode> = {
  shan: 'QUAN_PAN_FAN_YIN_SHAN',
  xiang: 'QUAN_PAN_FAN_YIN_XIANG',
}
const FAN_YIN_SINGLE: Record<Plate, XuanKongPatternCode> = {
  shan: 'DAN_GONG_FAN_YIN_SHAN',
  xiang: 'DAN_GONG_FAN_YIN_XIANG',
}

/** 父母三般卦：三个数互不相同且同余（成 147 / 258 / 369）。 */
export function isParentTriple(a: number, b: number, c: number): boolean {
  return a !== b && a !== c && b !== c && a % 3 === b % 3 && b % 3 === c % 3
}

/** 连珠三般卦：三个数互不相同且在 1–9 循环上相连（八九一、九一二亦算）。 */
export function isConsecutiveTriple(a: number, b: number, c: number): boolean {
  if (a === b || a === c || b === c) return false
  const low = Math.min(a, b, c)
  const high = Math.max(a, b, c)
  if (high - low === 2) return true
  const middle = a + b + c - low - high
  return low === 1 && high === 9 && (middle === 2 || middle === 8)
}

function wholeHit(
  code: XuanKongPatternCode,
  name: string,
  target: string,
  basis: string,
  source: SourceRef
): XuanKongPatternHit {
  return {
    code,
    name,
    palaces: [...PALACE_IDS],
    target,
    basis,
    source,
    evidence: EVIDENCE,
    verification: VERIFICATION,
  }
}

function singleHit(
  code: XuanKongPatternCode,
  name: string,
  palace: PalaceChart,
  plate: Plate,
  basis: string,
  source: SourceRef
): XuanKongPatternHit {
  return {
    code,
    name,
    palaces: [palace.palace],
    target: `${PALACES[palace.palace].trigram}宫（${PLATE_LABEL[plate]} ${palace[plate]}）`,
    basis,
    source,
    evidence: EVIDENCE,
    verification: VERIFICATION,
  }
}

/**
 * 正零神方位。
 *
 * 五运标为未计算：两套对标实现对五运的取法不一致（且都须按年份区分前后十年），
 * 本层只有运数、没有年份，不自行裁决。
 */
export function zhengLingOf(period: number): XuanKongZhengLing {
  if (period === 5) {
    return {
      available: false,
      zhengPalace: null,
      lingPalace: null,
      target: '未计算',
      basis: '五运正零神须按年份区分前后十年，两套对标实现取法不一致，本工具不自行裁决。',
      source: ZHENG_LING_SOURCE,
      evidence: EVIDENCE,
      verification: VERIFICATION,
      dataGap: '五运正零神方位未计算：需用事年份，且各派取法不一。',
    }
  }
  const zheng = period as PalaceId
  const ling = (10 - period) as PalaceId
  return {
    available: true,
    zhengPalace: zheng,
    lingPalace: ling,
    target:
      `正神 ${PALACES[zheng].direction}·${PALACES[zheng].trigram}宫；` +
      `零神 ${PALACES[ling].direction}·${PALACES[ling].trigram}宫`,
    basis: `正神取当运数 ${period} 所在洛书宫，零神取 ${10 - period} 所在洛书宫。`,
    source: ZHENG_LING_SOURCE,
    evidence: EVIDENCE,
    verification: VERIFICATION,
  }
}

/**
 * 格局判定：输入既有盘面，输出命中的格局清单与正零神方位。
 *
 * 纯函数：不读年份、不重算盘面，同一盘面必得同一结果。
 */
export function detectXuanKongPatterns(chart: XuanKongChart): XuanKongPatternResult {
  const palaces = chart.palaces
  if (palaces.length !== 9) throw new Error('格局判定需要完整九宫盘面')
  const hits: XuanKongPatternHit[] = []

  // 三般卦：父母与连珠互斥，先判父母。
  if (palaces.every((p) => isParentTriple(p.yun, p.shan, p.xiang))) {
    hits.push(
      wholeHit(
        'FU_MU_SAN_BAN',
        '父母三般卦',
        '九宫逐宫（运·山·向）',
        '九宫每一宫的运、山、向三数互不相同且同余，成一四七、二五八或三六九。',
        SANBAN_SOURCE
      )
    )
  } else if (palaces.every((p) => isConsecutiveTriple(p.yun, p.shan, p.xiang))) {
    hits.push(
      wholeHit(
        'LIAN_ZHU_SAN_BAN',
        '连珠三般卦',
        '九宫逐宫（运·山·向）',
        '九宫每一宫的运、山、向三数为相连三数（九星首尾相接，八九一、九一二亦算）。',
        SANBAN_SOURCE
      )
    )
  }

  // 合十：三种两两组合各自独立判定，可同盘并存。
  if (palaces.every((p) => p.shan + p.yun === 10)) {
    hits.push(
      wholeHit(
        'SHAN_HE_SHI',
        '山星合十',
        '九宫逐宫（山星＋运星）',
        '九宫每一宫的山星与运星相加为十。',
        HESHI_SOURCE
      )
    )
  }
  if (palaces.every((p) => p.xiang + p.yun === 10)) {
    hits.push(
      wholeHit(
        'XIANG_HE_SHI',
        '向星合十',
        '九宫逐宫（向星＋运星）',
        '九宫每一宫的向星与运星相加为十。',
        HESHI_SOURCE
      )
    )
  }
  if (palaces.every((p) => p.shan + p.xiang === 10)) {
    hits.push(
      wholeHit(
        'SHAN_XIANG_HE_SHI',
        '山向合十',
        '九宫逐宫（山星＋向星）',
        '九宫每一宫的山星与向星相加为十。',
        SHAN_XIANG_HESHI_SOURCE
      )
    )
  }

  // 伏吟 / 反吟：山星与向星分开判；全盘成立时不再列单宫（与对标实现同口径）。
  for (const plate of ['shan', 'xiang'] as const) {
    const label = PLATE_LABEL[plate]
    const same = palaces.filter((p) => p[plate] === p.palace)
    const opposite = palaces.filter((p) => p[plate] + p.palace === 10)
    if (same.length === 9) {
      hits.push(
        wholeHit(
          FU_YIN_WHOLE[plate],
          `全盘伏吟（${label}）`,
          `九宫逐宫（${label}）`,
          `九宫${label}逐宫等于元旦盘（洛书）本宫数。`,
          FAN_FU_YIN_SOURCE
        )
      )
    } else if (opposite.length === 9) {
      hits.push(
        wholeHit(
          FAN_YIN_WHOLE[plate],
          `全盘反吟（${label}）`,
          `九宫逐宫（${label}）`,
          `九宫${label}逐宫与元旦盘（洛书）本宫数相加为十。`,
          FAN_FU_YIN_SOURCE
        )
      )
    } else {
      for (const palace of same) {
        hits.push(
          singleHit(
            FU_YIN_SINGLE[plate],
            `单宫伏吟（${label}）`,
            palace,
            plate,
            `${label}在该宫等于元旦盘（洛书）本宫数；非全盘，只列数值相合之宫。`,
            FAN_FU_YIN_SOURCE
          )
        )
      }
      for (const palace of opposite) {
        hits.push(
          singleHit(
            FAN_YIN_SINGLE[plate],
            `单宫反吟（${label}）`,
            palace,
            plate,
            `${label}在该宫与元旦盘（洛书）本宫数相加为十；非全盘，只列数值相合之宫。`,
            FAN_FU_YIN_SOURCE
          )
        )
      }
    }
  }

  // 入囚：中宫山盘或向盘等于当运数。
  const center = palaces.find((p) => p.palace === 5)
  if (!center) throw new Error('格局判定需要中宫')
  if (center.shan === chart.period) {
    hits.push({
      code: 'SHAN_RU_QIU',
      name: '山星入囚',
      palaces: [5],
      target: `中宫（山星 ${center.shan}）`,
      basis: `中宫山星为 ${center.shan}，与当运数相同。`,
      source: RU_QIU_SOURCE,
      evidence: EVIDENCE,
      verification: VERIFICATION,
    })
  }
  if (center.xiang === chart.period) {
    hits.push({
      code: 'XIANG_RU_QIU',
      name: '向星入囚',
      palaces: [5],
      target: `中宫（向星 ${center.xiang}）`,
      basis: `中宫向星为 ${center.xiang}，与当运数相同。`,
      source: RU_QIU_SOURCE,
      evidence: EVIDENCE,
      verification: VERIFICATION,
    })
  }

  return {
    hits,
    zhengLing: zhengLingOf(chart.period),
    implemented: [...XUAN_KONG_PATTERN_IMPLEMENTED],
    unimplemented: [...XUAN_KONG_PATTERN_UNIMPLEMENTED],
  }
}

/** 按代码取命中项，供界面与测试定位；未命中返回 undefined。 */
export function patternHitOf(
  result: XuanKongPatternResult,
  code: XuanKongPatternCode
): XuanKongPatternHit | undefined {
  return result.hits.find((hit) => hit.code === code)
}

/** 清单口径行：两端（小程序报告页、桌面排盘与导出）共用同一拼装，避免各写一份文案。 */
export interface XuanKongPatternScope {
  /** 命中数；无命中时必须是「未命中已实现格局」，不得留空 */
  verdict: string
  reasons: string[]
}

export function patternScopeOf(result: XuanKongPatternResult): XuanKongPatternScope {
  return {
    verdict: result.hits.length ? `命中 ${result.hits.length} 项` : '未命中已实现格局',
    reasons: [
      `已实现：${result.implemented.join('、')}`,
      `未实现（各派判定条件分歧）：${result.unimplemented.join('、')}`,
    ],
  }
}
