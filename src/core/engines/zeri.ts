import type {
  AuspiciousPositions,
  ZeRiCategory,
  ZeRiExcludedDay,
  ZeRiItem,
  ZeRiQuery,
  ZeRiRejection,
  ZeRiResult,
} from '../types'
import { branchOfMountain, getMountain } from '../constants/shan24'
import { addDays, solarOf, weekdayLabel } from '../utils/date'
import { evaluateDay } from '../zeri/evaluate'
import { guidanceFor } from '../zeri/dasha'
import { THREE_LUCKY_STARS, dongGongStarOf } from '../zeri/tables/donggong'
import { ZERI_CATEGORY_LABELS } from '../constants/xieji'
import { TIER_RULE, buildTiers } from './tiers'

const CATEGORY_TERMS: Record<ZeRiCategory, string[]> = {
  YANG_RUZHAI: ['入宅', '移徙', '安床'],
  YANG_DONGTU: ['动土', '修造', '起基', '拆卸'],
  YANG_JIAQU: ['嫁娶', '结婚姻', '纳采', '订盟'],
  YANG_KAISHI: ['开市', '交易', '立券', '纳财'],
  YIN_ANZANG: ['安葬', '启钻', '破土'],
  YIN_XIUFEN: ['修坟', '立碑', '谢土'],
}

// 五派只给「本派规则倾向」，不输出单一吉凶结论；
// 文案避免把倾向读成事实断言或单一裁决。
const TENDENCY_LABELS: Record<string, string> = {
  favorable: '偏扶',
  neutral: '平',
  unfavorable: '偏慎',
  insufficient_data: '据不足',
}

export function buildZeRi(query: ZeRiQuery): ZeRiResult {
  const terms = CATEGORY_TERMS[query.category]
  if (!terms) throw new Error(`未知择日类别: ${query.category}`)
  const daysCount = Math.max(1, Math.min(180, Math.round(query.daysCount)))
  const maxResults = Math.max(1, Math.min(60, query.maxResults ?? 12))
  const startSolar = solarOf(query.startDate)
  const mountMeta = getMountain(query.mountShan)
  const mountBranch = branchOfMountain(query.mountShan)
  const eventYear = query.eventYear ?? Number(query.startDate.slice(0, 4))

  const rejectionMap = new Map<string, ZeRiRejection>()
  const rejectionDays = new Map<string, Set<string>>()
  const candidates: ZeRiItem[] = []
  const excludedDays: ZeRiExcludedDay[] = []
  let scanned = 0
  let rejected = 0
  let unmatched = 0
  let excludedByAlmanac = 0
  let excludedByHuangDao = 0
  let excludedByXiu = 0

  // 完整扫描时间窗，不用展示条数提前截断扫描：
  // 否则「扫描 90 天、排除 30 天」会变成只扫描前 12 天的假统计。
  for (let offset = 0; offset < daysCount; offset++) {
    const date = startSolar.next(offset).toYmd()
    scanned++

    const evaluation = evaluateDay({
      date,
      category: query.category,
      mountShan: query.mountShan,
      sittingDeg: query.sittingDeg ?? mountMeta.centerDeg,
      eventYear,
      incomingDragon: query.incomingDragon ?? null,
      subjects: query.familyBirths,
      deceased: query.deceasedBirths ?? [],
      hourBranch: query.hourBranch ?? null,
      hourClock: query.hourClock ?? null,
      lateZiMode: query.lateZiMode,
      trueSolarMode: query.trueSolarMode,
      sanShaPolicy: query.sanShaMode ?? 'year_month',
      chongSangPolicy: query.chongSangMode ?? 'reject',
      jinShenPolicy: query.jinShenMode ?? 'reject',
      folkPolicy: query.folkMode ?? 'reject',
      includesConstruction: query.includesConstruction ?? false,
      yaoOrder: query.yaoOrder ?? 'ASC',
      longitudeDeg: query.longitudeDeg ?? null,
    })

    if (evaluation.dasha.rejected) {
      rejected++
      const star = dongGongStarOf(evaluation.facts.monthBranch, evaluation.facts.pillars.day.ganZhi)
      const lucky = THREE_LUCKY_STARS.includes(star)
      for (const hit of evaluation.dasha.hits) {
        let days = rejectionDays.get(hit.ruleId)
        if (!days) {
          days = new Set<string>()
          rejectionDays.set(hit.ruleId, days)
        }
        const firstHitToday = !days.has(date)
        days.add(date)
        let found = rejectionMap.get(hit.ruleId)
        if (!found) {
          found = {
            name: hit.name,
            count: 0,
            // 以规则自身声明的「是否允许降级」为准。此前用不可放宽清单反推，
            // 会把纯入宅本不适用的三煞占山误标成「可复核后放宽」。
            review: hit.negotiable,
            source: hit.source.title,
            luckyStarDays: 0,
            luckyStarSamples: [],
            guidance: guidanceFor(hit.ruleId, evaluation.context),
          }
          rejectionMap.set(hit.ruleId, found)
        }
        if (firstHitToday) {
          found.count += 1
          if (lucky) {
            found.luckyStarDays += 1
            if (found.luckyStarSamples.length < 3) found.luckyStarSamples.push(`${date} 值${star}`)
          }
        }
      }
      // 逐日记录：该日命中的大煞全部列出，不只留第一条。
      excludedDays.push({
        solarDate: date,
        weekDay: evaluation.facts.weekDay,
        ganZhi: evaluation.facts.pillars.day.ganZhi,
        stage: 'DASHA',
        reasons: evaluation.dasha.hits.map((hit) =>
          hit.reason ? `${hit.name}：${hit.reason}` : hit.name,
        ),
      })
      continue
    }

    const facts = evaluation.facts
    const dayYi = facts.almanacYi
    const dayJi = facts.almanacJi
    const { matchedYi, termInJi } = evaluateCategoryTerms(query.category, dayYi, dayJi)
    // 逐日记录要列出该日命中的全部附加条件，但计数器口径不变：
    // 仍按「通书宜忌 → 黄道 → 宿吉」的先后只记首个命中阶段，unmatched 每日本身只记一次。
    const almanacMiss = !matchedYi.length || termInJi.length > 0
    const huangDaoMiss = Boolean(query.onlyHuangDao) && facts.tianShenLuck !== '吉'
    const xiuMiss = Boolean(query.avoidXiuXiong) && facts.xiuLuck !== '吉'
    if (almanacMiss || huangDaoMiss || xiuMiss) {
      unmatched++
      if (almanacMiss) excludedByAlmanac++
      else if (huangDaoMiss) excludedByHuangDao++
      else excludedByXiu++
      const reasons: string[] = []
      if (termInJi.length) reasons.push(`通书忌${termInJi.join('、')}`)
      if (!matchedYi.length) reasons.push(`通书未宜${terms.join('、')}`)
      if (huangDaoMiss) reasons.push('非黄道日')
      if (xiuMiss) reasons.push('宿判凶')
      excludedDays.push({
        solarDate: date,
        weekDay: facts.weekDay,
        ganZhi: facts.pillars.day.ganZhi,
        stage: 'EXTRA',
        reasons,
      })
      continue
    }

    const shensha = facts.shensha
    const huangDao = facts.tianShenLuck === '吉'
    const applyYi = shensha.behavior !== 'FROM_JI'
    const applyJi = shensha.behavior !== 'FROM_YI'
    const yiMatched = applyYi && shensha.yiCategories.includes(query.category)
    const jiMatched = applyJi && shensha.jiCategories.includes(query.category)

    const warnings: string[] = []
    const reasons: string[] = [`宜项含${matchedYi.join('、')}`]
    // 口径改变了「日课取哪一天」时逐日写明，避免候选日与日柱对不上时被当成缺陷。
    const course = evaluation.course
    if (course.factsDate !== date) {
      warnings.push(
        `按当前口径，本日日课取 ${course.factsDate} 的日柱与日级事实（候选日 ${date}）`,
      )
    }
    if (course.hourStemDate !== course.factsDate) {
      warnings.push('夜子时单列：日柱取当日，时柱按次日日干起')
    }
    if (huangDao) reasons.push(`黄道日（${facts.tianShen}）`)
    if (mountBranch) reasons.push(`不冲坐山${mountMeta.name}`)
    if (yiMatched) {
      reasons.push(`协纪吉神并见：${shensha.yiGods.map((god) => god.name).join('、')}`)
    }
    if (jiMatched) {
      warnings.push(
        `《协纪辨方书》起例中${shensha.jiGods.map((god) => god.name).join('、')}忌本类用事，建议避开或请专业人士复核。`
      )
    }
    if (shensha.level >= 0) {
      reasons.push(`宜忌等第${shensha.levelName}（${shensha.behaviorLabel}）`)
    }
    // 降级提示与流派分歧改由结构化字段（dashaWarned / conflicts）承载：
    // 压缩成一句会让用户只看到「有分歧」而看不到为什么，这里不再重复塞进 warnings。
    const tianxing = evaluation.schools.find((school) => school.school === 'TIAN_XING')
    if (tianxing?.partialReason) {
      warnings.push(`天星流派为部分计算：${tianxing.partialReason}`)
    }
    const reviewCount = evaluation.schools
      .flatMap((school) => school.subRules)
      .filter((rule) => rule.needsHumanReview).length
    if (reviewCount) {
      reasons.push(`${reviewCount} 条规则标注为待人工复核`)
    }

    const positions: AuspiciousPositions = {
      xi: facts.positions.xi,
      cai: facts.positions.cai,
      fu: facts.positions.fu,
      yangGui: facts.positions.yangGui,
      yinGui: facts.positions.yinGui,
    }

    let score = 0
    if (yiMatched) score += 2
    if (jiMatched) score -= 2
    if (shensha.behavior === 'FROM_YI') score += 1
    if (shensha.behavior === 'FROM_JI') score -= 1
    if (huangDao) score += 1
    if (facts.xiuLuck === '吉') score += 1
    if (matchedYi.length > 1) score += 1

    candidates.push({
      solarDate: date,
      weekDay: facts.weekDay,
      lunarDate: facts.lunarText,
      ganZhi: facts.pillars.day.ganZhi,
      zhiXing: facts.zhiXing,
      huangDao,
      dayYi,
      dayJi,
      chong: facts.chongDesc,
      chongShengXiao: facts.chongShengXiao,
      sha: facts.sha,
      matchedYi,
      warnings,
      reasons,
      jiShen: facts.jiShen,
      xiongSha: facts.xiongSha,
      xiejiYi: yiMatched ? shensha.yiGods.map((god) => god.name) : [],
      xiejiJi: jiMatched ? shensha.jiGods.map((god) => god.name) : [],
      level: shensha.level,
      levelName: shensha.levelName,
      behavior: shensha.behavior,
      xiu: facts.xiu,
      xiuLuck: facts.xiuLuck,
      tianShen: facts.tianShen,
      pengZu: facts.pengZu,
      positions,
      luckyHours: facts.luckyHours,
      luckyHourDetails: evaluation.luckyHourDetails,
      score,
      schools: evaluation.schools,
      conflicts: evaluation.arbitration.conflicts,
      consensus: evaluation.arbitration.consensus,
      consensusFavorable: evaluation.arbitration.consensusFavorable,
      dashaWarnings: evaluation.dasha.warned.map((hit) => hit.name),
      dashaWarned: evaluation.dasha.warned.map((hit) => ({
        ruleId: hit.ruleId,
        name: hit.name,
        reason: hit.reason,
        stance: hit.stance,
      })),
    })
  }

  const items = candidates.slice(0, maxResults)
  const eligible = candidates.length
  const truncated = eligible > items.length
  const rejections = Array.from(rejectionMap.values()).sort((a, b) => b.count - a.count)
  // 三档在全池上分档：items 只是日期序展示子集，不能拿来分档。
  const { tiers, note: tierNote } = buildTiers(candidates)
  const notes = [
    `筛选范围：${query.startDate} 起 ${daysCount} 天，用途为${categoryLabel(query.category)}。`,
    '前置层规则：不可放宽项只收历法事实与官书明文——岁破、月破、日破、时破、冲坐山、冲主命与仙命、四离四绝、协纪等第「诸事皆忌」，加上兴工口径下的年家三煞占山；' +
      '三煞按「占山四条」（年/月/日/时，看坐山是否落煞方，煞方由该柱自身地支的三合局起）与「日课相犯两条」（日支犯年煞、时支犯日煞，看四柱自身，不构成对坐山的排除）分层，' +
      '默认在兴工与阴宅用事中硬排年家、月家占山，日家、时家与相犯两条列为提示；' +
      '金神七煞限修造与入宅；受死按《协纪辨方书》卷六「龙虎、罪至、受死三辰并仍旧历从删」恒列为提示，不随开关升级为排除。' +
      '四废、往亡、十恶大败、大败、杨公忌按「民俗神煞」开关处理（杨公忌官书未列明文，默认按通书排除属显式声明的偏离），重丧另有开关，降级后仍原样列出。',
    '月支与太岁按交节当日、立春当日切换；玄空大卦元运按日课日期的立春归属年取。',
    query.category === 'YANG_RUZHAI'
      ? (query.includesConstruction
          ? '本次入宅勾选了「伴随动土、修造或安门」，已按兴工类恢复年家与月家三煞占山硬排除。'
          : '本次按纯入宅（不兴工）计算，年家与月家三煞占山不适用；若实际包含动土、修造或安门，请改用「动土修造」或勾选伴随修造，勿以本结果用于兴工。')
      : '',
    `本次完整扫描 ${scanned} 天：前置层排除 ${rejected} 天，附加条件跳过 ${unmatched} 天` +
      `（通书宜忌 ${excludedByAlmanac}、黄道 ${excludedByHuangDao}、宿吉 ${excludedByXiu}），` +
      `符合全部条件 ${eligible} 天，当前按日期升序展示 ${items.length} 天。`,
    '正五行、三合、董公、玄空大卦、天星五派并列输出，仲裁层只做透明加权与冲突标记，不合并任何一派的原始结论。',
    '天星派仅计算太阳（误差界已标注），太阴与五星四余未计算；玄空大卦的日课配卦映射存在流派分歧，均标注待人工复核。',
    '规则出处全部标注 verification_status=unverified，需人工核对后方可视为确认。',
    '择日结果为民俗日程参考，不替代施工、气象、地质、消防与安全评估。',
  ]
  if (!mountBranch && query.mountShan) {
    notes.push(`${query.mountShan}山不属于十二地支山，日支冲山规则未直接套用，建议用实体罗盘复核兼向。`)
  }
  if (query.incomingDragon) {
    notes.push(`入首龙按${query.incomingDragon}山参与补龙判定；未采集时补龙规则显式标记数据缺口。`)
  }
  if (!query.hourBranch) {
    notes.push('未指定日课时支，调候与日破、时破规则不参与判定。')
  }

  if (!items.length && rejections.length) {
    const top = [...rejections].sort((a, b) => b.count - a.count)[0]
    notes.unshift(`当前条件下无候选日：主因「${top.name}」排除 ${top.count}/${scanned} 天。${top.guidance}`)
  }

  return {
    items,
    pool: candidates,
    scanned,
    rejected,
    unmatched,
    eligible,
    truncated,
    excludedByAlmanac,
    excludedByHuangDao,
    excludedByXiu,
    rejections,
    excludedDays,
    tiers,
    tierRule: TIER_RULE,
    tierNote,
    notes,
  }
}

/** 按日期升序排序并按日期去重（保留先出现的一条）。分片日期区间本不重叠，去重是合并语义的兜底。 */
function sortByDateUnique<T extends { solarDate: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of [...list].sort((a, b) =>
    a.solarDate < b.solarDate ? -1 : a.solarDate > b.solarDate ? 1 : 0,
  )) {
    if (seen.has(item.solarDate)) continue
    seen.add(item.solarDate)
    out.push(item)
  }
  return out
}

/**
 * 合并多个分片计算结果（小程序择日页分片计算用）。
 *
 * 分片只改「何时出结果」，不改任何判定口径：逐日累加的计数器直接求和；
 * 全池与逐日排除记录按日期排序去重后拼接；items 由全池按日期序截断到展示上限
 * （各片 items 已被各自 maxResults 截断，合并后必须回到全池再截断一次）；
 * 三档在合并后的全池上重算——按片分档会把「片内排名靠前」冒充成「全窗首选」；
 * rejections 按 name 聚合；notes 保留各片一致的固定说明，重建含片内数字的范围行与汇总行。
 * 单元测试：tests/merge-zeri.test.ts。
 */
export function mergeZeRiResults(
  parts: ZeRiResult[],
  options: { displayLimit: number; startDate: string; daysCount: number; category: ZeRiCategory },
): ZeRiResult {
  if (!parts.length) throw new Error('mergeZeRiResults：parts 为空')

  const rawPool: ZeRiItem[] = []
  const rawExcluded: ZeRiExcludedDay[] = []
  let scanned = 0
  let rejected = 0
  let unmatched = 0
  let eligible = 0
  let excludedByAlmanac = 0
  let excludedByHuangDao = 0
  let excludedByXiu = 0
  const byName = new Map<string, ZeRiRejection>()

  for (const part of parts) {
    rawPool.push(...part.pool)
    rawExcluded.push(...part.excludedDays)
    scanned += part.scanned
    rejected += part.rejected
    unmatched += part.unmatched
    eligible += part.eligible
    excludedByAlmanac += part.excludedByAlmanac
    excludedByHuangDao += part.excludedByHuangDao
    excludedByXiu += part.excludedByXiu
    for (const rej of part.rejections) {
      const got = byName.get(rej.name)
      if (got) {
        got.count += rej.count
        got.luckyStarDays += rej.luckyStarDays
        got.luckyStarSamples = [...got.luckyStarSamples, ...rej.luckyStarSamples]
        got.review = got.review || rej.review
      } else {
        byName.set(rej.name, { ...rej })
      }
    }
  }
  const pool = sortByDateUnique(rawPool)
  const excludedDays = sortByDateUnique(rawExcluded)
  const shown = pool.slice(0, Math.max(1, options.displayLimit))
  const rejections = [...byName.values()].sort((a, b) => b.count - a.count)
  const { tiers, note: tierNote } = buildTiers(pool)

  // notes：保留各片一致的固定说明（去重），重建含片内数字的范围行与汇总行。
  const scopeRe = /^筛选范围：/
  const summaryRe = /^本次完整扫描 /
  const emptyRe = /^当前条件下无候选日：/
  const seen = new Set<string>()
  const notes: string[] = [
    `筛选范围：${options.startDate} 起 ${options.daysCount} 天，用途为${categoryLabel(options.category)}。`,
  ]
  let summaryInserted = false
  for (const note of parts[0].notes) {
    if (scopeRe.test(note) || summaryRe.test(note) || emptyRe.test(note)) continue
    const key = note.trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    notes.push(note)
  }
  notes.push(
    `本次完整扫描 ${scanned} 天：前置层排除 ${rejected} 天，附加条件跳过 ${unmatched} 天` +
      `（通书宜忌 ${excludedByAlmanac}、黄道 ${excludedByHuangDao}、宿吉 ${excludedByXiu}），` +
      `符合全部条件 ${eligible} 天，当前按日期升序展示 ${shown.length} 天。`,
  )
  summaryInserted = true
  if (!pool.length && rejections.length) {
    const top = [...rejections].sort((a, b) => b.count - a.count)[0]
    notes.unshift(`当前条件下无候选日：主因「${top.name}」排除 ${top.count}/${scanned} 天。${top.guidance}`)
  }
  void summaryInserted

  return {
    items: shown,
    pool,
    scanned,
    rejected,
    unmatched,
    eligible,
    truncated: eligible > shown.length,
    excludedByAlmanac,
    excludedByHuangDao,
    excludedByXiu,
    rejections,
    excludedDays,
    tiers,
    tierRule: TIER_RULE,
    tierNote,
    notes,
  }
}

/** 通书宜项与用事类别的匹配结果；桌面端日历复用，避免两处口径不同。 */export function evaluateCategoryTerms(
  category: ZeRiCategory,
  dayYi: string[],
  dayJi: string[],
): { matchedYi: string[]; termInJi: string[] } {
  const terms = CATEGORY_TERMS[category] ?? []
  return {
    matchedYi: terms.filter((term) => dayYi.includes(term)),
    termInJi: terms.filter((term) => dayJi.includes(term)),
  }
}

/**
 * 日历标记用的候选日集合：取全窗合格候选池 `pool`，不取被展示上限截断的 `items`。
 * 截断时若用 `items`，第 maxResults 天之后的合格日会被月历错画成「窗口外」。
 */
export function candidateDateSet(result: ZeRiResult): Set<string> {
  return new Set(result.pool.map((item) => item.solarDate))
}

export function schoolTendencyLabel(tendency: string): string {
  return TENDENCY_LABELS[tendency] ?? tendency
}

export function categoryLabel(category: ZeRiCategory): string {
  return ZERI_CATEGORY_LABELS[category] ?? category
}

export function defaultZeRiRange(today: string): { startDate: string; endDate: string } {
  return { startDate: today, endDate: addDays(today, 89) }
}
