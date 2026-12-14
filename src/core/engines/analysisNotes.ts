/**
 * 分析要素说明（A8）：报告末尾固定列出，讲清本工具实际怎么算。
 *
 * 每条都按引擎实际口径写，不写做不到的承诺。代码依据见各项 `basis` 字段。
 */
export interface AnalysisNote {
  title: string
  text: string
  /** 代码依据文件，回报与核对时按图索骥 */
  basis: string
}

export const ANALYSIS_NOTES: AnalysisNote[] = [
  {
    title: '交节当日换月',
    text: '月支与月柱按「交节当日即换月」切换，不按交节时刻；同一交节日两种口径会差一天。',
    basis: 'src/core/utils/date.ts（monthBranchForDate）、src/core/zeri/facts.ts（月柱取 getMonthInGanZhi）',
  },
  {
    title: '立春当日换年',
    text: '年干支按立春当日切换；玄空大卦元运按用事年份的立春归属。',
    basis: 'src/core/utils/date.ts（liChunOfYear、yearGanZhiForDate）',
  },
  {
    title: '真太阳时只用于天星与吉时换算',
    text:
      '日柱与时柱仍按钟表时间判定，未接入真太阳时；真太阳时只用于两处：' +
      '天星派太阳位置（填了经度用真实经度，留空按东经 120°），以及吉时钟表时间换算' +
      '（时辰按真太阳时划分，钟表时间＝真太阳时 − offset，offset 为地方平时修正加均时差；' +
      '未填经度时不换算，只显示时支并注明）。',
    basis:
      'src/core/zeri/facts.ts（trueSolarMinutes、luckyHourDetailsOf）、' +
      'src/core/zeri/packs/tianxing.ts（longitudeDeg ?? 120）',
  },
  {
    title: '读数方式与可信度',
    text:
      '只有罗盘采样才谈稳定度；手动输入按「按山名选取」与「手动输入度数」分别说明这条读数' +
      '能支撑到什么精度，涉及分金、兼向与替卦时建议用罗盘复核。',
    basis: 'src/core/utils/reading.ts（readingConfidence）',
  },
  {
    title: '证据等级与未考证标记',
    text:
      '每条规则标证据等级（原文已核对／已计算验证／公认出处原文未核对／流派口径／已删除）；' +
      '规则出处仍标 verification_status=unverified，需人工核对后方可视为确认。',
    basis: 'src/core/zeri/types.ts（EvidenceLevel）、src/core/engines/zeri.ts（notes 口径行）',
  },
  {
    title: '条件分与三档排序是本项目启发式',
    text:
      '条件分是宜忌、黄道、宿吉等条件的加权计数，不是古法，也不代表优劣；' +
      '首选／次选／备选按当前口径与条件排序，不裁决流派分歧。',
    basis: 'src/core/engines/zeri.ts（score）、src/core/engines/tiers.ts（TIER_RULE）',
  },
]
