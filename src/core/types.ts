import type {
  DashaStance,
  EvidenceLevel,
  SchoolConflict,
  SchoolResult,
  SourceRef,
  VerificationStatus,
} from './zeri/types'

export type SceneMode = 'YANG' | 'YIN'
export type Gender = 'M' | 'F'
export type NorthType = 'MAGNETIC' | 'TRUE'
export type InputMethod = 'SENSOR' | 'MANUAL_DEG' | 'MANUAL_SHAN' | 'MAP_LINE'
export type YuanLong = 'TIAN' | 'DI' | 'REN'
export type PalaceId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
export type Period = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
export type StarNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
export type FiveElement = '金' | '木' | '水' | '火' | '土'
export type BirthPrecision = 'DAY' | 'YEAR'
export type JianXiangKind = 'ZHENG' | 'TONG_GONG' | 'YIN_YANG_JIAN' | 'CHU_GUA'
export type ThingBehavior = 'FROM_YI' | 'YI_AND_JI' | 'FROM_JI' | 'ALL_JI'

export interface BirthInfo {
  date: string
  precision?: BirthPrecision
  beforeLiChun?: boolean
  gender?: Gender
}

export interface CompassReading {
  facingDeg: number
  mountDeg: number
  northType: NorthType
  declination: number
  stability: number
  inputMethod: InputMethod
  uncertainty: number
}

export interface YangMember {
  relation: string
  birth: BirthInfo
}

export interface YangData {
  propertyType: 'RESIDENTIAL' | 'OFFICE' | 'SHOP'
  members: YangMember[]
}

export interface YinPerson {
  label: string
  birth: BirthInfo
}

export interface YinTerrain {
  backSupport: 'STRONG' | 'FLAT' | 'HOLLOW'
  frontView: 'OPEN' | 'BLOCKED' | 'TILTED'
  leftRight: 'BALANCED' | 'LEFT_MISS' | 'RIGHT_MISS'
  waterFlow?: string
  notes?: string
}

export interface YinData {
  monumentType: 'SINGLE' | 'COUPLE' | 'ANCESTRAL'
  deceased: YinPerson[]
  descendants: YinPerson[]
  terrain: YinTerrain
  /** 入首龙（二十四山），用于正五行补龙 */
  incomingDragon?: string
}

export interface BaseArchive {
  id: string
  mode: SceneMode
  title: string
  eventYear: number
  period: Period
  reading: CompassReading
  createdAt: number
  updatedAt: number
  schemaVersion: number
  /**
   * 影响结论的输入的 SHA-256（算法见 `core/archive/schema.ts`）。
   *
   * 可选的原因：v1 档案没有这个字段，读取时必须先过 `migrateArchives()`。
   * 新建与更新时一律写入，不依赖它「可能不存在」。
   */
  inputHash?: string
  /** 生成该档案结论时的规则包版本；v1 迁移后为 `legacy-unrecorded` */
  rulePackVersion?: string
  /**
   * 报告锚点（YYYY-MM-DD）：择日预览的起点与月盘所属的月份都以它为准，
   * 而不是「打开报告的那一天」。否则同一份档案隔天打开结论会变，
   * 而 inputHash 没变，归因层只能判「不稳定」。
   *
   * 新建时写入当天；v3 之前的档案迁移时用 `createdAt` 的 UTC 日期回填（UTC 是为了
   * 迁移结果与机器时区无关——同一份档案在任何端读出来必须是同一个值）。
   * 它影响结论，所以参与 inputHash。
   */
  asOfDate?: string
  /**
   * 判定边界口径（v4 起）：晚子时归属、真太阳时是否参与日/时柱、日课钟表时刻。
   *
   * 缺省即现行口径（归当日 / 不按 / 未提供），与桌面工作台档案同名字段同义；
   * 只有偏离默认值才进 inputHash。取值非法时读档直接报错，不静默降级。
   */
  hourClock?: string
  lateZiMode?: LateZiMode
  trueSolarMode?: TrueSolarMode
}

export type Archive = BaseArchive & {
  yang?: YangData
  yin?: YinData
}

export interface PalaceChart {
  palace: PalaceId
  trigram: string
  direction: string
  element: FiveElement
  yun: number
  shan: number
  xiang: number
  annual?: number
  monthly?: number
}

export type PatternCode =
  | 'WANG_SHAN_WANG_XIANG'
  | 'SHANG_SHAN_XIA_SHUI'
  | 'SHUANG_XING_DAO_XIANG'
  | 'SHUANG_XING_DAO_SHAN'
  | 'NORMAL'

export interface XuanKongChart {
  period: number
  sitting: { shan: string; deg: number; palace: PalaceId }
  facing: { shan: string; deg: number; palace: PalaceId }
  palaces: PalaceChart[]
  pattern: PatternCode
  patternLabel: string
  patternTraditional: string
  flags: PatternCode[]
  isJianXiang: boolean
  tiGuaUsed: boolean
  jianKind: JianXiangKind
  warnings: string[]
}

/**
 * 格局判定层（附加层）的格局代码。
 *
 * 与四局 `PatternCode` 并列：四局回答「当运星到哪一宫」，本层回答
 * 「盘面数值关系成不成立」。两者可同盘并存，本层不挤占、不改名四局。
 */
export type XuanKongPatternCode =
  | 'FU_MU_SAN_BAN'
  | 'LIAN_ZHU_SAN_BAN'
  | 'SHAN_HE_SHI'
  | 'XIANG_HE_SHI'
  | 'SHAN_XIANG_HE_SHI'
  | 'QUAN_PAN_FU_YIN_SHAN'
  | 'QUAN_PAN_FU_YIN_XIANG'
  | 'DAN_GONG_FU_YIN_SHAN'
  | 'DAN_GONG_FU_YIN_XIANG'
  | 'QUAN_PAN_FAN_YIN_SHAN'
  | 'QUAN_PAN_FAN_YIN_XIANG'
  | 'DAN_GONG_FAN_YIN_SHAN'
  | 'DAN_GONG_FAN_YIN_XIANG'
  | 'SHAN_RU_QIU'
  | 'XIANG_RU_QIU'
  | 'CHENG_MEN_ZHENG'
  | 'CHENG_MEN_FU'

/** 一条命中的格局：名称、命中宫位/星、依据一句话、出处与核对状态。 */
export interface XuanKongPatternHit {
  code: XuanKongPatternCode
  /** 格局名称，如「单宫伏吟（山星）」 */
  name: string
  /** 命中宫位（洛书宫）：全盘格局列九宫，单宫格局列命中宫，入囚列中宫 */
  palaces: PalaceId[]
  /** 命中宫位与星的可读串，如「离宫（山星 9）」 */
  target: string
  /** 判定依据一句话 */
  basis: string
  /**
   * 口径限制句（如城门）：盘面条件成立不等于现实结论，界面必须与条目一同展示。
   * 只陈述「须结合什么核实」，不宣称已开、已用或有效。
   */
  caveat?: string
  source: SourceRef
  evidence: EvidenceLevel
  verification: VerificationStatus
}

/**
 * 正零神方位：正神取当运数所在洛书宫，零神取（10 − 当运数）所在洛书宫。
 *
 * 它是「当运与方位的关系」，不是命中型格局，所以单列而不进 `hits`。
 * 五运两套对标实现口径不一致且需年份区分前后十年，标为未计算。
 */
export interface XuanKongZhengLing {
  available: boolean
  zhengPalace: PalaceId | null
  lingPalace: PalaceId | null
  target: string
  basis: string
  source: SourceRef
  evidence: EvidenceLevel
  verification: VerificationStatus
  dataGap?: string
}

export interface XuanKongPatternResult {
  hits: XuanKongPatternHit[]
  zhengLing: XuanKongZhengLing
  /** 已实现格局清单：无命中时界面必须展示，不得留空 */
  implemented: string[]
  /** 因各派判定条件分歧而未实现的项目，界面一并列出以免误导为「已穷尽」 */
  unimplemented: string[]
}

export interface MingGuaInfo {
  gua: number
  name: string
  element: FiveElement
  group: 'EAST' | 'WEST'
  groupLabel: string
}

export interface BaZhaiStarInfo {
  code: string
  name: string
  element: FiveElement
  level: 'GOOD' | 'CAUTION'
  modernLabel: string
  suggestion: string
}

export interface BaZhaiPalace {
  palace: PalaceId
  direction: string
  star: BaZhaiStarInfo
}

export interface BaZhaiMemberResult {
  relation: string
  birth: BirthInfo
  effectiveYear: number
  mingGua: MingGuaInfo
  match: 'MATCH' | 'MISMATCH' | 'UNKNOWN'
  matchLabel: string
  palaces: BaZhaiPalace[]
}

export interface BaZhaiHouse {
  sittingShan: string
  gua: number
  name: string
  element: FiveElement
  group: 'EAST' | 'WEST'
  groupLabel: string
  palaces: BaZhaiPalace[]
}

export interface BaZhaiResult {
  house: BaZhaiHouse
  members: BaZhaiMemberResult[]
  notes: string[]
}

/**
 * 一百二十分金的分格：**只承载几何与历法事实**（度数、天干、六十甲子纳音）。
 *
 * 这里刻意没有「旺相／孤虚／空亡」之类的吉凶字段：该口径未经三源核验
 * （施工依据 v1.0 §6.8.1 与附录 E），不得进入数据结构——留在类型里，
 * 迟早会有人再把它接到界面上。要恢复必须先完成附录 E 的核验协议并以 fixture 固化。
 */
export interface FenJinSlot {
  index: number
  mount: string
  subIndex: 0 | 1 | 2 | 3 | 4
  ganZhi: string
  stem: string
  branch: string
  startDeg: number
  endDeg: number
  centerDeg: number
  /** 分格说明：天干 + 几何分格，中性描述 */
  slotNote: string
  nayin: string
  element: FiveElement
}

export interface FenJinResolution {
  slot: FenJinSlot
  offset: number
  isJianXiang: boolean
  warning: string | null
}

export type XianMingRelation =
  | 'SHAN_SHENG_MING'
  | 'BI_HE'
  | 'MING_KE_SHAN'
  | 'MING_SHENG_SHAN'
  | 'SHAN_KE_MING'

export type TabooSeverity = 'AVOID' | 'CAUTION'

export interface TabooHit {
  code: string
  name: string
  severity: TabooSeverity
  detail: string
}

export interface XianMingAnalysis {
  label: string
  birth: BirthInfo
  effectiveYear: number
  ganZhi: string
  nayin: string
  element: FiveElement
  mountElement: FiveElement
  mountRelation: XianMingRelation
  fenJinRelation: XianMingRelation
  tabooHits: TabooHit[]
  verdict: 'SUITABLE' | 'ADJUST' | 'AVOID' | 'UNKNOWN'
  summary: string
  notes: string[]
}

export interface YinMatchResult {
  fenJin: FenJinResolution
  deceased: XianMingAnalysis[]
  verdict: 'SUITABLE' | 'ADJUST' | 'AVOID' | 'UNKNOWN'
  summary: string
  suggestedSlots: FenJinSlot[]
  notes: string[]
}

export interface FlyingChart {
  centerStar: number
  palaces: Array<{ palace: PalaceId; star: number }>
  byPalace: Record<PalaceId, number>
}

export interface AnnualInfo {
  year: number
  yearGanZhi: string
  centerStar: number
  chart: FlyingChart
  taiSui: string
  suiPo: string
  sanShaMountains: string[]
  sanShaDirection: string
}

export interface MonthlyInfo {
  year: number
  monthIndex: number
  monthGanZhi: string
  centerStar: number
  chart: FlyingChart
}

export type ZeRiCategory =
  | 'YANG_RUZHAI'
  | 'YANG_DONGTU'
  | 'YANG_JIAQU'
  | 'YANG_KAISHI'
  | 'YIN_ANZANG'
  | 'YIN_XIUFEN'

/**
 * 三煞硬排除的层级（六条规则：年/月/日/时占山 + 日课相犯两条）。
 * - 'year'：只硬排年家占山，其余降为提示；
 * - 'year_month'（默认）：兴工与阴宅用事中硬排年家、月家占山，日/时占山与相犯两条作提示；
 * - 'all'：四家占山与两条相犯全部硬排。
 * 纯入宅不兴工，占山各条本就不参与判定，层级只影响相犯两条。
 */
export type SanShaLevel = 'year' | 'year_month' | 'all'

/**
 * 晚子时（23:00–24:00）归属口径。默认 `SAME_DAY`（归当日）＝现行行为。
 * - `SAME_DAY`：日柱取当日，时柱按当日日干起；
 * - `NEXT_DAY`：日课整体按次日论（日柱、月年柱与日级事实都取次日）；
 * - `NIGHT_ZI`：夜子时单列，日柱取当日，时柱按次日日干起。
 *
 * 只在日课落在晚子时（时支为子且时刻 ≥ 23:00）时才有区别；判定规则本身不变，只换输入。
 */
export type LateZiMode = 'SAME_DAY' | 'NEXT_DAY' | 'NIGHT_ZI'

/**
 * 真太阳时是否参与日柱 / 时柱判定。默认 `OFF`（不按真太阳时）＝现行行为。
 * - `OFF`：日柱、时柱都按钟表时间；
 * - `DAY_AND_HOUR`：日柱与时柱都按真太阳时（跨日时日柱随之换日）；
 * - `HOUR_ONLY`：日柱按钟表日期，时柱按真太阳时。
 *
 * 经度或日课钟表时刻留空时该口径不生效，界面与导出必须明示，不得静默按 120°E 冒充。
 */
export type TrueSolarMode = 'OFF' | 'DAY_AND_HOUR' | 'HOUR_ONLY'

export interface ZeRiQuery {
  startDate: string
  daysCount: number
  category: ZeRiCategory
  mountShan: string
  familyBirths: BirthInfo[]
  deceasedBirths?: BirthInfo[]
  chongSangMode?: 'reject' | 'warn'
  sanShaMode?: SanShaLevel
  jinShenMode?: 'reject' | 'warn'
  folkMode?: 'reject' | 'warn'
  maxResults?: number
  /** 坐山实际线度，用于玄空大卦抽爻与三煞占山 */
  sittingDeg?: number
  /** 用事年份（决定玄空大卦元运） */
  eventYear?: number
  /** 阴宅入首龙（二十四山） */
  incomingDragon?: string | null
  /** 入宅是否伴随动土、修造、安门 */
  includesConstruction?: boolean
  /** 日课时支 */
  hourBranch?: string | null
  /**
   * 日课钟表时刻（HH:mm，北京时间）。留空＝未提供：晚子时与真太阳时两个口径都无法判定，
   * 界面必须明示「未生效」。填了之后时支以钟表时刻推得，`hourBranch` 不再参与。
   */
  hourClock?: string | null
  /** 晚子时归属口径；缺省 `SAME_DAY`（归当日，现行） */
  lateZiMode?: LateZiMode
  /** 真太阳时是否参与日/时柱；缺省 `OFF`（不按真太阳时，现行） */
  trueSolarMode?: TrueSolarMode
  /** 只保留黄道日 */
  onlyHuangDao?: boolean
  /** 排除二十八宿判凶之日 */
  avoidXiuXiong?: boolean
  /** 玄空大卦爻位排列口径 */
  yaoOrder?: 'ASC' | 'DESC'
  /** 当地经度，用于真太阳时校正 */
  longitudeDeg?: number | null
}

export interface ZeRiRejection {
  name: string
  count: number
  /** 该大煞是否可被人工复核后放宽 */
  review: boolean
  source: string
  /** 其中值煞贡/直星/人专仍被排除的天数（吉星不解大煞的可见证据） */
  luckyStarDays: number
  /** 样例：日期 · 值星 */
  luckyStarSamples: string[]
  /** 为什么会被大面积排除的解释文案（两端共用） */
  guidance: string
}

export interface ZeRiItem {
  solarDate: string
  weekDay: string
  lunarDate: string
  ganZhi: string
  zhiXing: string
  huangDao: boolean
  dayYi: string[]
  dayJi: string[]
  chong: string
  chongShengXiao: string
  sha: string
  matchedYi: string[]
  warnings: string[]
  reasons: string[]
  jiShen: string[]
  xiongSha: string[]
  xiejiYi: string[]
  xiejiJi: string[]
  level: number
  levelName: string
  behavior: ThingBehavior
  xiu: string
  xiuLuck: string
  tianShen: string
  pengZu: string[]
  positions: AuspiciousPositions
  /** 吉时时支名（保留兼容）；钟表时间一律走 luckyHourDetails，不在这里另算 */
  luckyHours: string[]
  /** 吉时换算明细：时支 + 真太阳时时段 + 北京时间钟表区间（未填经度时不换算） */
  luckyHourDetails: LuckyHourDetail[]
  score: number
  /** 五派并列原始输出（仲裁层不合并） */
  schools: SchoolResult[]
  /** 流派之间的分歧，只标记不裁决 */
  conflicts: SchoolConflict[]
  consensus: 'favorable' | 'mixed' | 'unfavorable' | 'rejected' | 'insufficient'
  consensusFavorable: boolean
  /** 被产品端降级为提示的大煞（仅名称，保留既有消费方） */
  dashaWarnings: string[]
  /** 被产品端降级为提示的大煞（结构化：名称 / 理由 / 出处立场），供界面逐条解释 */
  dashaWarned: ZeRiWarnedHit[]
}

/** 一条被降级为提示的大煞；stance 为出处立场分档，界面必须走人话文案而不是裸枚举 */
export interface ZeRiWarnedHit {
  ruleId: string
  name: string
  reason: string
  stance?: DashaStance
}

/**
 * 一条吉时的换算明细。
 *
 * 时辰按真太阳时划分（子时 23:00–01:00，余类推）；钟表时间 = 真太阳时 − offset，
 * offset 由 `trueSolarMinutes` 给出（地方平时修正 + 均时差），全仓只此一处算法。
 * 未提供经度时 `converted` 为假，钟表区间为空，界面只显示时支并注明未换算。
 */
export interface LuckyHourDetail {
  branch: string
  /** 「午时」 */
  label: string
  /** 真太阳时时段，如「11:00–13:00」；跨午夜时标注「次日」 */
  trueSolarRange: string
  /** 北京时间起点，如「12:04」；未换算为 null */
  clockStart: string | null
  clockEnd: string | null
  /** 钟表起点相对候选日的日期偏移：−1 前一日 / 0 当日 / 1 次日 */
  startDayShift: -1 | 0 | 1
  endDayShift: -1 | 0 | 1
  converted: boolean
}

export interface AuspiciousPositions {
  xi: string
  cai: string
  fu: string
  yangGui: string
  yinGui: string
}

/** 排除阶段：前置大煞（硬排除）或附加条件（通书宜忌 / 黄道 / 宿吉） */
export type ZeRiExclusionStage = 'DASHA' | 'EXTRA'

/**
 * 逐日排除记录：每个被排除的日子一条，同一日期只出现一次。
 *
 * 聚合的 `rejections` 只给「哪条规则排除了几天」，用户看不到「我定的这一天为什么被排除」。
 * 这条记录补上逐日粒度；同一日命中多项时全部列出，不只留第一条。
 */
export interface ZeRiExcludedDay {
  solarDate: string
  weekDay: string
  ganZhi: string
  stage: ZeRiExclusionStage
  /** 该日命中的全部原因，一句话一条 */
  reasons: string[]
}

export type ZeRiTierKey = 'FIRST' | 'SECOND' | 'THIRD'

/**
 * 首选 / 次选 / 备选三档中的一档。
 *
 * 分档对象是全窗合格候选池（`ZeRiResult.pool`），不是展示子集（`items`）：
 * 对展示子集分档会把「前 N 天里相对靠前」冒充成「全窗首选」。
 */
export interface ZeRiTier {
  key: ZeRiTierKey
  label: string
  item: ZeRiItem
  /** 一句取舍理由，只由已有字段拼装 */
  reason: string
  /** 次选 / 备选相对首选「差在哪」；首选为空串 */
  gap: string
}

export interface ZeRiResult {
  items: ZeRiItem[]
  /**
   * 全窗合格候选池（日期升序，不受展示上限截断）。
   *
   * 分片计算时每片的 `items` 已被各自的 maxResults 截断，合并后拿不到全池；
   * 三档必须基于全池重算，所以全池随结果一起返回。
   */
  pool: ZeRiItem[]
  /** 完整时间窗内实际扫描的天数，不受展示条数上限影响 */
  scanned: number
  rejected: number
  /** 通过前置层、但被通书宜忌或附加条件跳过的天数 */
  unmatched: number
  /** 通过全部筛选条件、可进入候选池的天数 */
  eligible: number
  /** 候选池是否大于本次展示条数 */
  truncated: boolean
  /** 以下三项把 unmatched 拆开，避免界面把不同原因混成一个数 */
  excludedByAlmanac: number
  excludedByHuangDao: number
  excludedByXiu: number
  rejections: ZeRiRejection[]
  /** 逐日排除记录（日期升序）；条数恒等于 rejected + unmatched */
  excludedDays: ZeRiExcludedDay[]
  /** 首选 / 次选 / 备选三档：全池排序后取前三，不足三档只出实际档数 */
  tiers: ZeRiTier[]
  /** 排序规则原文，供界面明示 */
  tierRule: string
  /** 合格候选不足 3 天时的原因说明；足够时为空串 */
  tierNote: string
  notes: string[]
}

/** 报告页携带的择日扫描摘要；调用方只传候选列表时不存在 */
export interface ZeRiSummary {
  scanned: number
  rejected: number
  unmatched: number
  eligible: number
  truncated: boolean
  excludedDays: ZeRiExcludedDay[]
  tiers: ZeRiTier[]
  tierRule: string
  tierNote: string
}

export interface ReportWarning {
  code: string
  level: 'INFO' | 'CAUTION' | 'DANGER'
  text: string
}

export interface ShuangXingContent {
  id: string
  combo: { shan: number; xiang: number }
  title: string
  classic: { source: string; paraphrase: string }
  analysis: string
  actions: string[]
  yin: { analysis: string; actions: string[] }
  riskLevel: 'balanced' | 'attention' | 'active'
  reviewStatus: string
  version: number
}

export interface PalaceInsight {
  palace: PalaceId
  comboKey: string
  title: string
  analysis: string
  actions: string[]
  riskLevel: string
  locked: boolean
}

export interface Report {
  archiveId: string
  mode: SceneMode
  chart: XuanKongChart
  /** 格局判定层结果（附加层，与四局并列；判定函数与桌面端共用同一处） */
  patterns: XuanKongPatternResult
  annual: AnnualInfo
  monthly?: MonthlyInfo
  bazhai?: BaZhaiResult
  fenjin?: FenJinResolution
  yinMatch?: YinMatchResult
  zeri: ZeRiItem[]
  /**
   * 择日扫描摘要（排除计数、逐日排除记录、三档）。
   * 调用方用 `options.zeri` 直接注入候选列表时不存在——报告页据此如实说明，不得假装已展示。
   */
  zeriSummary?: ZeRiSummary
  insights: PalaceInsight[]
  warnings: ReportWarning[]
  previewPalaces: PalaceId[]
  contentVersion: string
  generatedAt: number
}

export interface ContentBundle {
  version: string
  shuangxing: ShuangXingContent[]
}
