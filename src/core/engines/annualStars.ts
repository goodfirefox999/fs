/**
 * 年家方位 → 行动建议（A5）。
 *
 * `AnnualInfo` 没有五黄 / 二黑的方位字段，但年盘 `chart.byPalace` 已经给出每宫星数，
 * 这里只做推导，不改引擎口径、不新增判定。
 *
 * 行动建议只写低风险的生活建议（宜静、减少大拆大改、请专业人士复核），
 * 与用事类型无关，所以阴宅（仙命）模式同样适用，文案里不出现「入宅」类字样。
 */
import type { AnnualInfo, PalaceId } from '../types'
import { PALACES, PALACE_IDS } from '../constants/luoshu'
import { branchOfMountain } from '../constants/shan24'
import { isInSanShaSector } from './feixing'

export interface AnnualStarPosition {
  star: 5 | 2
  label: string
  palace: PalaceId
  /** 宫位方位名；入中宫时为「中宫」 */
  direction: string
  inCenter: boolean
}

const TARGETS: Array<{ star: 5 | 2; label: string }> = [
  { star: 5, label: '五黄' },
  { star: 2, label: '二黑' },
]

/**
 * 从年盘九宫推导五黄、二黑所在宫位。
 *
 * 飞星盘九宫各持 1–9 一星，所以目标星必能找到；入中宫时 `inCenter` 为真，
 * 界面须写「入中宫」而不是硬套一个方位。
 */
export function annualStarPositions(annual: AnnualInfo): AnnualStarPosition[] {
  return TARGETS.map(({ star, label }) => {
    const palace = PALACE_IDS.find((id) => annual.chart.byPalace[id] === star)
    if (!palace) throw new Error(`年盘九宫未覆盖 ${label}（${star}）`)
    return {
      star,
      label,
      palace,
      direction: PALACES[palace].direction,
      inCenter: palace === 5,
    }
  })
}

export type AnnualRowKey = 'TAI_SUI' | 'SUI_PO' | 'SAN_SHA' | 'WU_HUANG' | 'ER_HEI'

export interface AnnualRow {
  key: AnnualRowKey
  label: string
  /** 方位文本；入中宫时写「入中宫」 */
  position: string
  /** 行动建议；与「需要注意」重合时为空串，避免同一件事报两遍 */
  advice: string
  /** 与坐山 / 向首重合、已由现有 warnings 覆盖时为真 */
  covered: boolean
}

export interface AnnualRowsInput {
  annual: AnnualInfo
  sittingShan: string
  sittingDeg: number
  sittingGong: PalaceId
  facingGong: PalaceId
}

/** 低风险行动建议：与用事类型无关，阴宅同样适用。 */
export const ANNUAL_ADVICE =
  '该方位宜静不宜动，减少大拆大改与堆放；涉及动土改造请专业人士复核。'

export const ANNUAL_COVERED_NOTE = '与坐山或向首重合，已列入「需要注意」，此处不重复。'

/**
 * 年家五行：太岁、岁破、三煞、五黄、二黑。
 *
 * `covered` 的判定与 `report.ts` 的 `annualWarnings` 同源（同一批条件），
 * 重合时只留方位、不重复建议。
 */
export function annualRowsOf(input: AnnualRowsInput): AnnualRow[] {
  const { annual, sittingShan, sittingDeg, sittingGong, facingGong } = input
  const sittingBranch = branchOfMountain(sittingShan)
  const starPalaces = annualStarPositions(annual)
  const wuHuang = starPalaces.find((item) => item.star === 5)!
  const erHei = starPalaces.find((item) => item.star === 2)!

  const row = (
    key: AnnualRowKey,
    label: string,
    position: string,
    covered: boolean,
  ): AnnualRow => ({
    key,
    label,
    position,
    advice: covered ? '' : ANNUAL_ADVICE,
    covered,
  })

  return [
    row('TAI_SUI', '太岁', annual.taiSui, Boolean(sittingBranch) && annual.taiSui === sittingBranch),
    row('SUI_PO', '岁破', annual.suiPo, Boolean(sittingBranch) && annual.suiPo === sittingBranch),
    row('SAN_SHA', '三煞', annual.sanShaDirection, isInSanShaSector(sittingDeg, annual.taiSui)),
    row(
      'WU_HUANG',
      '五黄',
      wuHuang.inCenter ? '入中宫' : wuHuang.direction,
      wuHuang.palace === sittingGong || wuHuang.palace === facingGong,
    ),
    row(
      'ER_HEI',
      '二黑',
      erHei.inCenter ? '入中宫' : erHei.direction,
      erHei.palace === sittingGong || erHei.palace === facingGong,
    ),
  ]
}
