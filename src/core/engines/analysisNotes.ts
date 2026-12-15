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
    title: '交节当日换月、立春当日换年',
    text:
      '月支与月柱按「交节当日即换月」切换，不按交节时刻；同一交节日两种口径会差一天。' +
      '年干支按立春当日切换；玄空元运与年柱同源：择日逐日按日课日期的立春归属年取，' +
      '报告与排盘在用事年内有具体日期时按该日期取，只有用事年号时按年号取并写明来源。',
    basis:
      'src/core/utils/date.ts（monthBranchForDate、liChunYearOfDate、yearGanZhiForDate）、' +
      'src/core/engines/xuankong.ts（periodForDate、periodForEvent、periodSourceNote）',
  },
  {
    title: '晚子时归属口径',
    text:
      '晚子时指 23:00–24:00。默认归当日：日柱取当日，时柱按当日日干起。' +
      '可按档案改为「归次日」（日课整体按次日论）或「夜子时单列」（日柱当日、时柱按次日日干起）；' +
      '两个开关都只换日课取哪一天、时干取哪天，五派判定规则本身不变。' +
      '未填日课钟表时刻时无法区分早子时与晚子时，口径不生效并明示。',
    basis:
      'src/core/zeri/koujing.ts（resolveCourseHour、parseHourClock）、' +
      'src/core/zeri/facts.ts（buildFacts、hourPillarOf、isLateZiMinutes）',
  },
  {
    title: '真太阳时与日时柱口径',
    text:
      '日柱与时柱默认按钟表时间判定，不按真太阳时；可按档案改为「日柱与时柱都按真太阳时」或「只时柱按真太阳时」。' +
      '经度或日课钟表时刻留空时该口径不生效，界面与导出明示「未填经度，真太阳时口径未生效」，不按东经 120° 冒充。' +
      '真太阳时另有两处固定用途：天星派太阳位置（填了经度用真实经度，留空按东经 120°），' +
      '以及吉时钟表时间换算（时辰按真太阳时划分，钟表时间＝真太阳时 − offset，offset 为地方平时修正加均时差；未填经度时不换算）。',
    basis:
      'src/core/zeri/koujing.ts（resolveCourseHour、kouJingLine）、' +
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
