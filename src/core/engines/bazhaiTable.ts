/**
 * 八宅双列对照表（A6）：行 = 八个方位，列 = 宅卦游年星 + 每位居住者命卦游年星。
 *
 * 用户要回答的是「哪个方位对宅吉、对我吉、两者都吉」，
 * 原来的「宅卦一张卡 + 每人一张卡」看不出三者关系。
 *
 * 只用现有 `report.bazhai`（house.palaces + members[].palaces），不在界面层硬编码游年表。
 */
import type { BaZhaiResult, PalaceId } from '../types'

export interface BaZhaiCell {
  starName: string
  level: 'GOOD' | 'CAUTION' | 'UNKNOWN'
  modernLabel: string
  /** 宅吉且该居住者吉 */
  doubleGood: boolean
}

export interface BaZhaiRow {
  palace: PalaceId
  direction: string
  house: BaZhaiCell
  members: BaZhaiCell[]
}

export interface BaZhaiTable {
  rows: BaZhaiRow[]
  /** 每列的居住者标识，与 rows[].members 下标一一对应 */
  memberLabels: string[]
  advice: string[]
}

/** 既有提示，保留在对照表下方。 */
export const BAZHAI_TABLE_HINT =
  '分区只作房间功能与动线安排的参考，不替代采光、通风、结构与消防安全判断。'

const DOUBLE_GOOD_ADVICE =
  '客厅等主要活动区优先考虑双吉方；床头、书桌等长期停留处取个人吉方。'

function cellOf(
  houseLevel: 'GOOD' | 'CAUTION',
  memberStar: { name: string; level: 'GOOD' | 'CAUTION'; modernLabel: string } | undefined,
): BaZhaiCell {
  if (!memberStar) {
    return { starName: '未计算', level: 'UNKNOWN', modernLabel: '未注', doubleGood: false }
  }
  return {
    starName: memberStar.name,
    level: memberStar.level,
    modernLabel: memberStar.modernLabel,
    doubleGood: houseLevel === 'GOOD' && memberStar.level === 'GOOD',
  }
}

export function buildBaZhaiTable(bazhai: BaZhaiResult): BaZhaiTable {
  const rows: BaZhaiRow[] = bazhai.house.palaces.map((housePalace) => ({
    palace: housePalace.palace,
    direction: housePalace.direction,
    house: {
      starName: housePalace.star.name,
      level: housePalace.star.level,
      modernLabel: housePalace.star.modernLabel,
      doubleGood: false,
    },
    members: bazhai.members.map((member) =>
      cellOf(
        housePalace.star.level,
        member.palaces.find((item) => item.palace === housePalace.palace)?.star,
      ),
    ),
  }))

  const memberLabels = bazhai.members.map(
    (member) => `${member.relation}（${member.mingGua.name}）`,
  )

  const advice: string[] = [DOUBLE_GOOD_ADVICE]
  for (const member of bazhai.members) {
    if (member.match === 'MATCH') {
      advice.push(`${member.relation}命宅同组：宅卦与命卦同组，双吉方可直接作为主要活动区参考。`)
    } else if (member.match === 'MISMATCH') {
      advice.push(
        `${member.relation}命宅异组：公共活动区先按宅卦吉方安排，个人长期停留处再按本人命卦吉方取舍。`,
      )
    } else {
      advice.push(
        `${member.relation}命宅关系未判定：先按宅卦吉方安排，个人吉方待补齐信息后再取舍。`,
      )
    }
  }

  return { rows, memberLabels, advice }
}
