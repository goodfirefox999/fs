<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import AppHeader from '@/components/AppHeader.vue'
import PalaceGrid from '@/components/PalaceGrid.vue'
import type { Archive, PalaceId, PalaceInsight, Report, ZeRiItem } from '@/core/types'
import { PALACES, STARS } from '@/core/constants/luoshu'
import { BEHAVIOR_LABELS } from '@/core/constants/xieji'
import { relationText } from '@/core/engines/xianming'
import {
  buildReport,
  reportModeLabel,
  sittingFacingOf,
  verdictLabel,
  zeriCategoryOf,
} from '@/core/engines/report'
import { buildChain, type ChainStage, type ReportTab } from '@/core/engines/chain'
import { ANNUAL_COVERED_NOTE, annualRowsOf } from '@/core/engines/annualStars'
import { BAZHAI_TABLE_HINT, buildBaZhaiTable } from '@/core/engines/bazhaiTable'
import { ANALYSIS_NOTES } from '@/core/engines/analysisNotes'
import { periodSourceNote } from '@/core/engines/xuankong'
import { annualSourceNote } from '@/core/engines/feixing'
import { kouJingLine } from '@/core/zeri/koujing'
import { explainLinesOf } from '@/core/engines/explain'
import { patternScopeOf, partitionPatternHits } from '@/core/engines/xuankongPatterns'
import {
  XUAN_KONG_PATTERN_SECONDARY_NOTE,
  XUAN_KONG_PATTERN_SECONDARY_TITLE,
} from '@/core/engines/xuankongPatterns'
import { luckyHourText } from '@/core/zeri/facts'
import {
  DEFAULT_LAYERS,
  PALACE_LAYERS,
  PALACE_LAYER_LABELS,
  isLayerOn,
  layersNote,
  toggleLayer,
  type PalaceLayerId,
} from '@/core/paipan/layers'
import { EVIDENCE_LABELS, VERIFICATION_LABELS } from '@/core/zeri/types'
import type { EvidenceLevel, VerificationStatus } from '@/core/zeri/types'
import { readingConfidence } from '@/core/utils/reading'
import { todayYmd } from '@/core/utils/date'
import { useArchiveStore } from '@/stores/archive'
import { useAppStore } from '@/stores/app'
import { useRecentStore } from '@/stores/recent'
import {
  formatTimestamp,
  modeLabel,
  riskLabel,
  sittingFacingText,
  verdictTone,
} from '@/utils/display'

/**
 * 报告页按「形峦 → 理气 → 择日」三段式组织：
 * 上一段缺输入时，下一段的结论只能作参考——这个依赖关系必须让用户一眼看到，
 * 所以总览页放一张可点击的判断链卡片，每段开头说明「这一段在判断什么」。
 *
 * 旧版是六个并列 tab（总览/九宫/分析/八宅或仙命/择日），看不出先后与依赖；
 * 且内容门禁插在「分析」中间，把 7 个宫位藏起来——现在本地运行，内容随包分发，直接展示。
 */

const archiveStore = useArchiveStore()
const appStore = useAppStore()
/** 最近使用（B4）：打开报告即记一条档案摘要，只存 id 与摘要 */
const recentStore = useRecentStore()

const id = ref('')
const archive = ref<Archive | null>(null)
const report = ref<Report | null>(null)
const selectedPalace = ref<PalaceId | null>(null)
const activeTab = ref<ReportTab>('overview')
const loading = ref(true)

const tabs = computed<Array<{ key: ReportTab; label: string }>>(() => [
  { key: 'overview', label: '总览' },
  { key: 'xingluan', label: '形峦' },
  { key: 'liqi', label: '理气' },
  { key: 'zeri', label: '择日' },
])

const pair = computed(() =>
  archive.value ? sittingFacingText(archive.value.reading.facingDeg) : null,
)
const confidence = computed(() =>
  archive.value ? readingConfidence(archive.value.reading) : null,
)
const chain = computed(() =>
  archive.value && report.value ? buildChain(archive.value, report.value) : null,
)
/** 年家五行：输入与 report.ts 的 annualWarnings 同源，重合项只留方位、不重复建议 */
const annualRows = computed(() => {
  if (!archive.value || !report.value) return []
  const sf = sittingFacingOf(archive.value)
  return annualRowsOf({
    annual: report.value.annual,
    sittingShan: sf.sitting.name,
    sittingDeg: sf.sittingDeg,
    sittingGong: sf.sitting.gong,
    facingGong: sf.facing.gong,
  })
})
const bazhaiTable = computed(() =>
  report.value?.bazhai ? buildBaZhaiTable(report.value.bazhai) : null,
)
const selectedCell = computed(() =>
  report.value?.chart.palaces.find((item) => item.palace === selectedPalace.value) ?? null,
)
const selectedInsight = computed(() =>
  report.value?.insights.find((item) => item.palace === selectedPalace.value) ?? null,
)
const selectedMeta = computed(() =>
  selectedPalace.value ? PALACES[selectedPalace.value] : null,
)
const patternName = computed(() => report.value?.chart.patternLabel ?? '')
/** 格局清单口径行：与桌面排盘视图、桌面导出共用同一拼装函数 */
const patternScope = computed(() =>
  report.value ? patternScopeOf(report.value.patterns) : { verdict: '', reasons: [] },
)
/** 呈现分层：单宫伏吟／反吟归次级区，数据层不动 */
const patternParts = computed(() =>
  report.value ? partitionPatternHits(report.value.patterns) : { primary: [], secondary: [] },
)
const SECONDARY_TITLE = XUAN_KONG_PATTERN_SECONDARY_TITLE
const SECONDARY_NOTE = XUAN_KONG_PATTERN_SECONDARY_NOTE
const jianKindLabel = computed(() => {
  const chart = report.value?.chart
  if (!chart) return ''
  if (!chart.isJianXiang) return '下卦'
  return chart.tiGuaUsed ? (chart.jianKind === 'CHU_GUA' ? '出卦·替卦' : '替卦') : '兼而不上替'
})
const currentStage = computed(() =>
  chain.value?.stages.find((item) => item.tab === activeTab.value) ?? null,
)

/**
 * 当前口径一行：与择日页、桌面排盘与导出同源同文案。
 * 口径按档案存：报告页与择日页读同一份档案口径，缺省即现行默认值。
 */
const kouJing = computed(() =>
  kouJingLine({
    lateZiMode: archive.value?.lateZiMode ?? 'SAME_DAY',
    trueSolarMode: archive.value?.trueSolarMode ?? 'OFF',
    hourClock: archive.value?.hourClock || null,
    longitudeDeg: appStore.settings.longitudeDeg,
  }),
)
/** 元运来源：起运年份从哪来必须写清，不让读者猜。 */
const periodNote = computed(() =>
  archive.value ? periodSourceNote(archive.value.eventYear, archive.value.asOfDate ?? null) : '',
)
/** 年盘取年来源：与元运同源，锚点落年内按日期立春归属年取（1 月立春前归上一年）。 */
const annualNote = computed(() =>
  archive.value ? annualSourceNote(archive.value.eventYear, archive.value.asOfDate ?? null) : '',
)
/** 报告头年份行：年盘归属年与档案用事年不同时如实标出，不把乙巳年写成丙午年。 */
const annualHeadline = computed(() => {
  const info = report.value?.annual
  if (!info || !archive.value) return ''
  return info.year === archive.value.eventYear
    ? `${archive.value.eventYear} 年 · ${info.yearGanZhi}`
    : `${archive.value.eventYear} 年 · 年盘 ${info.year} 年（${info.yearGanZhi}）`
})

/**
 * 九宫分层开关（A7）：纯呈现层，不进档案与哈希，重开恢复默认全显。
 * 盘面格内五层由 PalaceGrid 按 layers 渲染；八宅与格局命中标记是各自区块。
 */
const layers = ref<PalaceLayerId[]>([...DEFAULT_LAYERS])
const layerOptions = PALACE_LAYERS.map((id) => ({ id, label: PALACE_LAYER_LABELS[id] }))
const layerOn = computed(() => ({
  bazhai: isLayerOn(layers.value, 'bazhai'),
  patterns: isLayerOn(layers.value, 'patterns'),
}))
const layerNote = computed(() => layersNote(layers.value))

function toggleLayerById(id: PalaceLayerId) {
  layers.value = toggleLayer(layers.value, id)
}

const propertyLabels: Record<string, string> = {
  RESIDENTIAL: '住宅',
  OFFICE: '办公',
  SHOP: '商铺',
}
const monumentLabels: Record<string, string> = {
  SINGLE: '单人纪念位',
  COUPLE: '双人合葬位',
  ANCESTRAL: '家族纪念地',
}
const terrainLabels: Record<string, Record<string, string>> = {
  backSupport: { STRONG: '后有依托', FLAT: '后方平坦', HOLLOW: '后方低洼空缺' },
  frontView: { OPEN: '前方开阔', BLOCKED: '前方遮挡', TILTED: '前方倾斜' },
  leftRight: { BALANCED: '左右均衡', LEFT_MISS: '左侧低矮', RIGHT_MISS: '右侧低矮' },
}

onLoad((query) => {
  id.value = String(query?.id ?? '')
  if (!id.value) id.value = archiveStore.currentId
})

onShow(() => {
  void refresh()
})

async function refresh() {
  loading.value = true
  const found =
    archiveStore.getById(id.value) ||
    (archiveStore.currentId ? archiveStore.getById(archiveStore.currentId) : undefined)
  if (!found) {
    archive.value = null
    report.value = null
    loading.value = false
    return
  }
  archive.value = found
  id.value = found.id
  archiveStore.setCurrent(found.id)
  // 最近使用：报告里的择日预览窗口是「锚点起 90 天」（buildReport 的缺省），摘要照此写
  const { sitting, sittingDeg } = sittingFacingOf(found)
  recentStore.recordArchive(found.id, found.title, {
    category: zeriCategoryOf(found),
    mountShan: sitting.name,
    sittingDeg,
    startDate: found.asOfDate ?? todayYmd(),
    daysCount: 90,
  })
  // 本地模式：内容随包分发，直接使用本地内容包。
  if (!appStore.content) {
    await appStore.loadContent(found.id)
  }
  report.value = buildReport(found, {
    contents: appStore.content,
    unlocked: true,
    longitudeDeg: appStore.settings.longitudeDeg,
  })
  if (!selectedPalace.value) {
    // chart.facing 的字段是 { shan, deg, palace }，没有 gong——旧实现读 .gong 得到 undefined，
    // 九宫详情卡在用户手动点选前不会渲染。
    selectedPalace.value = report.value.chart.facing.palace
  }
  loading.value = false
}

function selectPalace(palace: PalaceId) {
  selectedPalace.value = palace
}

function openInsight(insight: PalaceInsight) {
  selectedPalace.value = insight.palace
}

function goStage(stage: ChainStage) {
  activeTab.value = stage.tab
  uni.pageScrollTo({ scrollTop: 0, duration: 200 })
}

function goBack() {
  uni.navigateBack({
    fail: () => uni.switchTab({ url: '/pages/archive/index' }),
  })
}

function openZeri() {
  if (!archive.value) return
  uni.navigateTo({ url: `/pages/zeri/index?id=${archive.value.id}` })
}

function openPoster() {
  if (!archive.value) return
  uni.navigateTo({ url: `/pages/poster/index?id=${archive.value.id}` })
}

function openGuide() {
  uni.navigateTo({ url: '/pages/guide/index' })
}

function openCompass() {
  if (!archive.value) return
  uni.navigateTo({
    url: `/pages/compass/index?mode=${archive.value.mode}&id=${archive.value.id}`,
  })
}

async function retryContent() {
  if (!archive.value) return
  await appStore.loadContent(archive.value.id, true)
  await refresh()
}

function runStep(action?: string) {
  if (action === 'compass') openCompass()
  else if (action === 'zeri') openZeri()
  else if (action === 'poster') openPoster()
  else if (action === 'guide') openGuide()
}

function starName(num: number) {
  return STARS[num]?.name ?? String(num)
}

function starTheme(num: number) {
  return STARS[num]?.theme ?? ''
}

/** 凶煞一行：过长时截断并标出还剩几项，不静默丢弃。空列表写「未注」——未注与没有是两回事。 */
function xiongShaText(item: ZeRiItem): string {
  if (!item.xiongSha.length) return '未注'
  const head = item.xiongSha.slice(0, 4)
  const rest = item.xiongSha.length - head.length
  return rest > 0 ? `${head.join('、')} +${rest} 项` : head.join('、')
}

function warningClass(level: string) {
  if (level === 'DANGER') return 'danger'
  if (level === 'CAUTION') return 'caution'
  return 'info'
}

function warningLabel(level: string) {
  // 与宫位风险等级同一套措辞：需重点留意 / 需留意 / 提示
  if (level === 'DANGER') return '需重点留意'
  if (level === 'CAUTION') return '需留意'
  return '提示'
}

function statusTone(status: string) {
  if (status === 'ready') return 'jade'
  if (status === 'partial') return 'gold'
  return 'accent'
}

/** 证据等级与核对状态：都走集中定义的人话标签，不把裸枚举给用户看 */
function evidenceLabel(level: EvidenceLevel) {
  return EVIDENCE_LABELS[level] ?? level
}

function verificationLabel(status: VerificationStatus) {
  return VERIFICATION_LABELS[status] ?? status
}
</script>

<template>
  <view class="page report-page">
    <AppHeader
      eyebrow="ENVIRONMENT REPORT"
      :title="archive?.title || '环境分析'"
      :subtitle="archive ? `${reportModeLabel(archive.mode)} · ${archive.eventYear} 年 · 运${archive.period}` : ''"
      back
    >
      <template #right>
        <view v-if="archive" class="chip" @click="openPoster">留档图</view>
      </template>
    </AppHeader>

    <view class="shell">
      <view v-if="loading && !report" class="card empty-card">
        <text class="empty-title serif">正在生成环境档案…</text>
        <text class="hint">九宫排盘、分金与择日筛选需要少量计算时间。</text>
      </view>

      <view v-else-if="!report || !archive" class="card empty-card">
        <text class="empty-title serif">未找到档案</text>
        <text class="hint">档案可能已被删除，或当前链接来自其他设备。</text>
        <button class="btn btn-primary btn-sm" @click="goBack">返回档案列表</button>
      </view>

      <template v-else>
        <view class="report-head">
          <view class="row wrap">
            <text class="chip" :class="archive.mode === 'YANG' ? 'accent' : 'jade'">
              {{ modeLabel(archive.mode) }}
            </text>
            <text v-if="pair" class="chip">{{ pair.text }}</text>
            <text v-if="pair?.isJianXiang" class="chip gold">兼向</text>
            <text v-if="confidence" class="chip" :class="confidence.tone">
              {{ confidence.label }}
            </text>
          </view>
          <text class="report-sub">
            {{ annualHeadline }} · {{ patternName }}
          </text>
        </view>

        <view class="koujing-card">
          <text class="koujing-text">{{ kouJing }}</text>
          <text class="koujing-text">{{ periodNote }}</text>
          <text class="koujing-text">{{ annualNote }}</text>
        </view>

        <scroll-view class="tabs" scroll-x :show-scrollbar="false">
          <view class="tabs-inner">
            <button
              v-for="tab in tabs"
              :key="tab.key"
              class="tab"
              :class="{ active: activeTab === tab.key }"
              @click="activeTab = tab.key"
            >
              {{ tab.label }}
            </button>
          </view>
        </scroll-view>

        <!-- ═══ 总览：判断链 + 结论 + 下一步 ═══ -->
        <view v-if="activeTab === 'overview'" class="tab-body">
          <view v-if="chain" class="card chain-card">
            <text class="eyebrow">CHAIN</text>
            <text class="chain-headline serif">{{ chain.headline }}</text>
            <text class="chain-principle">{{ chain.principle }}</text>
            <view class="chain-list">
              <view
                v-for="stage in chain.stages"
                :key="stage.id"
                class="chain-item"
                @click="goStage(stage)"
              >
                <view class="chain-index" :class="statusTone(stage.status)">
                  <text class="chain-index-num serif">{{ stage.step }}</text>
                </view>
                <view class="chain-body">
                  <view class="chain-row">
                    <text class="chain-title serif">{{ stage.title }}</text>
                    <text class="chain-status" :class="statusTone(stage.status)">
                      {{ stage.statusLabel }}
                    </text>
                  </view>
                  <text class="chain-question">{{ stage.question }}</text>
                  <text class="chain-summary">{{ stage.summary }}</text>
                  <text
                    v-for="(blocker, index) in stage.blockers"
                    :key="index"
                    class="chain-blocker"
                  >
                    缺：{{ blocker }}
                  </text>
                </view>
                <text class="chain-arrow">›</text>
              </view>
            </view>
          </view>

          <view v-if="confidence && !confidence.supportsLineDegree" class="card confidence-card">
            <text class="card-title-text">坐向读数未经罗盘采样</text>
            <text class="hint">{{ confidence.detail }}</text>
            <button class="btn btn-ghost btn-sm" @click="openCompass">重新定向</button>
          </view>

          <view class="card pattern-card">
            <view class="pattern-head">
              <view>
                <text class="eyebrow">PATTERN</text>
                <text class="pattern-title serif">{{ report.chart.patternLabel }}</text>
              </view>
              <text class="chip" :class="report.chart.tiGuaUsed ? 'gold' : 'jade'">
                {{ jianKindLabel }}
              </text>
            </view>
            <text class="pattern-traditional">{{ report.chart.patternTraditional }}</text>
            <view class="metric-grid">
              <view class="metric">
                <text class="metric-label">坐山</text>
                <text class="metric-value serif">{{ report.chart.sitting.shan }}山</text>
              </view>
              <view class="metric">
                <text class="metric-label">朝向</text>
                <text class="metric-value serif">{{ report.chart.facing.shan }}向</text>
              </view>
              <view class="metric">
                <text class="metric-label">运盘</text>
                <text class="metric-value serif">{{ report.chart.period }}运</text>
              </view>
              <view class="metric">
                <text class="metric-label">年星入中</text>
                <text class="metric-value serif">{{ starName(report.annual.centerStar) }}</text>
              </view>
              <view class="metric">
                <text class="metric-label">月星入中</text>
                <text class="metric-value serif">
                  {{ report.monthly ? starName(report.monthly.centerStar) : '—' }}
                </text>
              </view>
              <view class="metric">
                <text class="metric-label">读数方式</text>
                <text class="metric-value serif metric-small">
                  {{ confidence?.isSensor ? '罗盘采样' : '手动输入' }}
                </text>
              </view>
            </view>
            <view class="divider" />
            <view class="annual-info">
              <view
                v-for="row in annualRows"
                :key="row.key"
                class="annual-line"
              >
                <text class="annual-label">{{ row.label }}</text>
                <view class="annual-body">
                  <text class="annual-position">{{ row.position }}</text>
                  <text v-if="row.advice" class="annual-advice">{{ row.advice }}</text>
                  <text v-else class="annual-covered">{{ ANNUAL_COVERED_NOTE }}</text>
                </view>
              </view>
              <text v-if="report.monthly" class="tiny muted">
                当前月：{{ report.monthly.monthGanZhi }}月 · {{ starName(report.monthly.centerStar) }}入中
              </text>
            </view>
          </view>

          <view v-if="report.warnings.length" class="card warnings-card">
            <view class="card-title"><text>需要注意</text></view>
            <view
              v-for="(warning, index) in report.warnings"
              :key="warning.code + index"
              class="warning-row"
            >
              <text class="badge" :class="warningClass(warning.level)">
                {{ warningLabel(warning.level) }}
              </text>
              <text class="warning-text">{{ warning.text }}</text>
            </view>
          </view>

          <view v-if="chain?.nextSteps.length" class="card next-card">
            <view class="card-title"><text>下一步</text></view>
            <view
              v-for="(step, index) in chain.nextSteps"
              :key="index"
              class="next-row"
              :class="{ clickable: Boolean(step.action) }"
              @click="runStep(step.action)"
            >
              <view class="next-body">
                <text class="next-label">{{ step.label }}</text>
                <text class="hint">{{ step.detail }}</text>
              </view>
              <text v-if="step.action" class="next-arrow">›</text>
            </view>
          </view>

          <view class="card info-card">
            <view class="card-title"><text>档案摘要</text></view>
            <view class="summary-row">
              <text class="summary-label">类型</text>
              <text>{{ reportModeLabel(archive.mode) }}</text>
            </view>
            <view v-if="archive.mode === 'YANG' && archive.yang" class="summary-row">
              <text class="summary-label">空间</text>
              <text>{{ propertyLabels[archive.yang.propertyType] }}</text>
            </view>
            <view v-if="archive.mode === 'YANG' && archive.yang" class="summary-row">
              <text class="summary-label">居住者</text>
              <text>{{ archive.yang.members.length }} 人</text>
            </view>
            <view v-if="archive.mode === 'YIN' && archive.yin" class="summary-row">
              <text class="summary-label">纪念位</text>
              <text>{{ monumentLabels[archive.yin.monumentType] }}</text>
            </view>
            <view v-if="archive.mode === 'YIN' && archive.yin" class="summary-row">
              <text class="summary-label">仙命</text>
              <text>{{ archive.yin.deceased.length }} 位</text>
            </view>
            <view v-if="archive.mode === 'YIN' && archive.yin" class="summary-row">
              <text class="summary-label">入首龙</text>
              <text>{{ archive.yin.incomingDragon ? `${archive.yin.incomingDragon}山` : '未确认' }}</text>
            </view>
            <view class="summary-row">
              <text class="summary-label">报告锚点</text>
              <text>{{ archive.asOfDate }}</text>
            </view>
            <view class="summary-row">
              <text class="summary-label">报告生成</text>
              <text>{{ formatTimestamp(report.generatedAt) }}</text>
            </view>
            <view class="summary-row">
              <text class="summary-label">内容版本</text>
              <text>{{ report.contentVersion }}</text>
            </view>
          </view>

          <view v-if="!appStore.content" class="card content-card">
            <text class="content-title serif">完整内容尚未加载</text>
            <text class="content-desc">{{ appStore.contentError || '请重试。' }}</text>
            <button class="btn btn-ghost" :disabled="appStore.contentLoading" @click="retryContent">
              重新加载内容
            </button>
          </view>

          <view class="report-footnote">
            <text>
              本报告依据已录入的坐向、年份与人员信息，按传统人居环境规则整理，仅作文化与环境安排参考。涉及结构、施工、地质、消防与纪念地事项时，请由相应专业人士现场复核。
            </text>
            <button class="plain-button link tiny" @click="openGuide">查看完整使用边界 ›</button>
          </view>
        </view>

        <!-- ═══ 形峦：地形、来龙与线度 ═══ -->
        <view v-else-if="activeTab === 'xingluan'" class="tab-body">
          <view v-if="currentStage" class="card stage-card">
            <text class="eyebrow">STAGE {{ currentStage.step }}</text>
            <text class="stage-title serif">{{ currentStage.title }}</text>
            <text class="stage-question">{{ currentStage.question }}</text>
            <text class="hint">依据：{{ currentStage.basis }}</text>
            <view class="stage-status-row">
              <text class="chain-status" :class="statusTone(currentStage.status)">
                {{ currentStage.statusLabel }}
              </text>
              <text class="stage-summary">{{ currentStage.summary }}</text>
            </view>
            <text
              v-for="(blocker, index) in currentStage.blockers"
              :key="index"
              class="chain-blocker"
            >
              缺：{{ blocker }}
            </text>
          </view>

          <view v-if="archive.mode === 'YIN' && archive.yin" class="card">
            <view class="card-title"><text>地形记录</text></view>
            <view class="summary-row">
              <text class="summary-label">后靠</text>
              <text>{{ terrainLabels.backSupport[archive.yin.terrain.backSupport] }}</text>
            </view>
            <view class="summary-row">
              <text class="summary-label">前朝</text>
              <text>{{ terrainLabels.frontView[archive.yin.terrain.frontView] }}</text>
            </view>
            <view class="summary-row">
              <text class="summary-label">左右</text>
              <text>{{ terrainLabels.leftRight[archive.yin.terrain.leftRight] }}</text>
            </view>
            <view v-if="archive.yin.terrain.waterFlow" class="summary-row">
              <text class="summary-label">水系</text>
              <text class="summary-text">{{ archive.yin.terrain.waterFlow }}</text>
            </view>
            <view v-if="archive.yin.terrain.notes" class="summary-row">
              <text class="summary-label">备注</text>
              <text class="summary-text">{{ archive.yin.terrain.notes }}</text>
            </view>
            <view class="divider" />
            <view class="summary-row">
              <text class="summary-label">入首龙</text>
              <text>
                {{ archive.yin.incomingDragon ? `${archive.yin.incomingDragon}山` : '未确认' }}
              </text>
            </view>
            <text v-if="!archive.yin.incomingDragon" class="hint warn">
              未确认入首龙：理气段的正五行补龙无法计算，将标为数据缺口。
            </text>
            <text class="hint">
              形峦记录只做现状描述，不自动断吉凶；实际判断需结合现场。
            </text>
          </view>

          <view v-else class="card">
            <view class="card-title"><text>阳宅形峦尚未采集</text></view>
            <text class="hint">
              形峦为体、理气为用。本档案目前只有坐向与居住者信息，外局（道路、水系、周边建筑）与内局（门、主、灶与动线）尚未录入，因此理气与择日的结论只能视为「在理气口径下成立」。
            </text>
            <text class="hint">
              需要补充的是：外局道路与水系走向、周边高楼与变压器等形煞候选、门向与主卧/灶位、室内动线。
            </text>
          </view>

          <view v-if="report.fenjin" class="card">
            <view class="card-title">
              <text>线度与分金</text>
              <text class="badge info">{{ report.fenjin.slot.slotNote }}</text>
            </view>
            <view class="fenjin-row">
              <text class="fenjin-name serif">
                {{ report.fenjin.slot.mount }}山 {{ report.fenjin.slot.ganZhi }}
              </text>
              <text class="fenjin-nayin">{{ report.fenjin.slot.nayin }} · {{ report.fenjin.slot.element }}</text>
            </view>
            <text class="tiny muted">
              线度 {{ report.fenjin.slot.startDeg.toFixed(1) }}° – {{ report.fenjin.slot.endDeg.toFixed(1) }}° ·
              偏移 {{ report.fenjin.offset.toFixed(1) }}° ·
              {{ report.fenjin.isJianXiang ? '兼向线度' : '正向线度' }}
            </text>
            <text v-if="report.fenjin.warning" class="hint warn fenjin-warning">
              {{ report.fenjin.warning }}
            </text>
            <text v-if="confidence && !confidence.supportsLineDegree" class="hint warn">
              {{ confidence.label }}：分金线度依赖读数精度，建议用罗盘复测后再据此判断。
            </text>
          </view>
        </view>

        <!-- ═══ 理气：九宫飞星 + 八宅 / 仙命 ═══ -->
        <view v-else-if="activeTab === 'liqi'" class="tab-body">
          <view v-if="currentStage" class="card stage-card">
            <text class="eyebrow">STAGE {{ currentStage.step }}</text>
            <text class="stage-title serif">{{ currentStage.title }}</text>
            <text class="stage-question">{{ currentStage.question }}</text>
            <text class="hint">依据：{{ currentStage.basis }}</text>
            <view class="stage-status-row">
              <text class="chain-status" :class="statusTone(currentStage.status)">
                {{ currentStage.statusLabel }}
              </text>
              <text class="stage-summary">{{ currentStage.summary }}</text>
            </view>
            <text
              v-for="(blocker, index) in currentStage.blockers"
              :key="index"
              class="chain-blocker"
            >
              缺：{{ blocker }}
            </text>
            <text
              v-for="(note, index) in currentStage.notes"
              :key="'n' + index"
              class="hint"
            >
              · {{ note }}
            </text>
          </view>

          <view class="card">
            <view class="card-title">
              <text>九宫飞星</text>
              <text class="tiny muted">点击宫位查看</text>
            </view>
            <view class="layer-bar">
              <text
                v-for="item in layerOptions"
                :key="item.id"
                class="layer-chip"
                :class="{ 'is-off': !isLayerOn(layers, item.id) }"
                @click="toggleLayerById(item.id)"
              >{{ item.label }}</text>
            </view>
            <text class="tiny muted layer-note">{{ layerNote }}</text>
            <PalaceGrid
              :chart="report.chart"
              :selected="selectedPalace"
              :layers="layers"
              @select="selectPalace"
            />
            <view class="legend">
              <text class="legend-item"><text class="dot gold-dot" />五黄</text>
              <text class="legend-item"><text class="dot caution-dot" />二黑 / 七赤</text>
              <text class="legend-item"><text class="dot good-dot" />八白 / 九紫</text>
              <text class="legend-item">运 / 年 / 月</text>
            </view>
          </view>

          <!-- 格局判定层：与四局并列的附加层，判定函数与桌面端共用同一处 -->
          <view v-if="layerOn.patterns" class="card pattern-card">
            <view class="card-title">
              <text>格局清单</text>
              <text class="tiny muted">{{ patternScope.verdict }}</text>
            </view>

            <view v-if="!patternParts.primary.length" class="pattern-empty">
              <text class="pattern-empty-text">未命中已实现格局。</text>
            </view>

            <view
              v-for="hit in patternParts.primary"
              :key="hit.code"
              class="pattern-item"
            >
              <view class="pattern-head">
                <text class="pattern-name serif">{{ hit.name }}</text>
                <text class="chip">{{ hit.target }}</text>
              </view>
              <text class="pattern-basis">{{ hit.basis }}</text>
              <text v-if="hit.caveat" class="pattern-caveat">{{ hit.caveat }}</text>
              <text class="pattern-source">
                {{ hit.source.title }} · {{ evidenceLabel(hit.evidence) }} · {{ verificationLabel(hit.verification) }}
              </text>
            </view>

            <view class="divider" />

            <view class="pattern-item">
              <view class="pattern-head">
                <text class="pattern-name serif">正零神方位</text>
                <text class="chip">{{ report.patterns.zhengLing.target }}</text>
              </view>
              <text class="pattern-basis">{{ report.patterns.zhengLing.basis }}</text>
              <text v-if="report.patterns.zhengLing.dataGap" class="hint warn">
                {{ report.patterns.zhengLing.dataGap }}
              </text>
              <text class="pattern-source">
                {{ report.patterns.zhengLing.source.title }} ·
                {{ evidenceLabel(report.patterns.zhengLing.evidence) }} ·
                {{ verificationLabel(report.patterns.zhengLing.verification) }}
              </text>
            </view>

            <!-- 次级区：单宫伏吟／反吟在结构上必中，不与三般卦、合十等同级平铺 -->
            <view v-if="patternParts.secondary.length" class="pattern-secondary">
              <view class="divider" />
              <text class="pattern-secondary-title">{{ SECONDARY_TITLE }}</text>
              <text class="hint pattern-secondary-note">{{ SECONDARY_NOTE }}</text>
              <view
                v-for="hit in patternParts.secondary"
                :key="hit.code"
                class="pattern-item secondary"
              >
                <view class="pattern-head">
                  <text class="pattern-name secondary serif">{{ hit.name }}</text>
                  <text class="chip">{{ hit.target }}</text>
                </view>
                <text class="pattern-basis secondary">{{ hit.basis }}</text>
                <text class="pattern-source">
                  {{ hit.source.title }} · {{ evidenceLabel(hit.evidence) }} · {{ verificationLabel(hit.verification) }}
                </text>
              </view>
            </view>

            <view class="divider" />

            <text
              v-for="(reason, index) in patternScope.reasons"
              :key="index"
              class="hint pattern-scope"
            >
              {{ reason }}
            </text>
            <text class="hint pattern-scope">
              格局条目只陈述盘面数值关系，不是吉凶结论。
            </text>
          </view>

          <view v-if="selectedCell && selectedMeta && selectedInsight" class="card detail-card">
            <view class="detail-head">
              <view>
                <text class="detail-direction serif">{{ selectedMeta.direction }}</text>
                <text class="detail-trigram">{{ selectedMeta.trigram }}宫 · {{ selectedMeta.element }}</text>
              </view>
              <view class="detail-stars">
                <view class="star-pill">
                  <text class="tiny muted">山星</text>
                  <text class="star-pill-num serif">{{ starName(selectedCell.shan) }}</text>
                </view>
                <view class="star-pill">
                  <text class="tiny muted">向星</text>
                  <text class="star-pill-num serif">{{ starName(selectedCell.xiang) }}</text>
                </view>
              </view>
            </view>

            <view class="detail-meta">
              <text class="chip">运星 {{ starName(selectedCell.yun) }}</text>
              <text v-if="selectedCell.annual" class="chip">年星 {{ starName(selectedCell.annual) }}</text>
              <text v-if="selectedCell.monthly" class="chip">月星 {{ starName(selectedCell.monthly) }}</text>
              <text class="chip" :class="selectedInsight.riskLevel === 'active' ? 'gold' : 'jade'">
                {{ riskLabel(selectedInsight.riskLevel) }}
              </text>
            </view>

            <view class="divider" />

            <text class="detail-title serif">{{ selectedInsight.title }}</text>
            <text class="detail-analysis">{{ selectedInsight.analysis }}</text>

            <template v-if="selectedInsight.actions.length">
              <view class="divider" />
              <text class="detail-subtitle">空间安排参考</text>
              <view class="action-list">
                <text
                  v-for="(action, index) in selectedInsight.actions"
                  :key="index"
                  class="action-item"
                >
                  {{ index + 1 }}. {{ action }}
                </text>
              </view>
            </template>

            <view class="divider" />
            <text class="detail-subtitle">星性提示</text>
            <text class="detail-analysis">
              山星{{ starName(selectedCell.shan) }}：{{ starTheme(selectedCell.shan) }}；向星{{ starName(selectedCell.xiang) }}：{{ starTheme(selectedCell.xiang) }}。
            </text>
          </view>

          <view class="section-divider">
            <text class="section-divider-label">逐宫分析</text>
          </view>

          <view
            v-for="insight in report.insights"
            :key="insight.palace"
            class="card insight-card"
            @click="openInsight(insight)"
          >
            <view class="insight-head">
              <view class="row">
                <text class="insight-palace serif">{{ PALACES[insight.palace].trigram }}宫</text>
                <text class="tiny muted">{{ PALACES[insight.palace].direction }}</text>
              </view>
              <text class="badge" :class="insight.riskLevel === 'active' ? 'caution' : 'info'">
                {{ riskLabel(insight.riskLevel) }}
              </text>
            </view>
            <text class="insight-title serif">{{ insight.title }}</text>
            <text class="insight-text">{{ insight.analysis }}</text>
            <view v-if="insight.actions.length" class="action-list">
              <text
                v-for="(action, index) in insight.actions"
                :key="index"
                class="action-item"
              >
                · {{ action }}
              </text>
            </view>
          </view>

          <view class="section-divider">
            <text class="section-divider-label">
              {{ archive.mode === 'YIN' ? '仙命比对' : '八宅分区' }}
            </text>
          </view>

          <text v-if="report.bazhai && !layerOn.bazhai" class="hint">
            八宅层已隐藏：可在「理气」页的九宫分层开关中打开。
          </text>

          <template v-if="report.bazhai && layerOn.bazhai">
            <view v-if="bazhaiTable" class="card">
              <view class="card-title"><text>八宅对照表</text></view>
              <scroll-view scroll-x class="bazhai-scroll">
                <view class="bazhai-table">
                  <view class="bazhai-tr bazhai-head">
                    <text class="bazhai-th bazhai-dir">方位</text>
                    <text class="bazhai-th">宅卦</text>
                    <text
                      v-for="(label, index) in bazhaiTable.memberLabels"
                      :key="`head-${index}`"
                      class="bazhai-th"
                    >{{ label }}</text>
                  </view>
                  <view
                    v-for="row in bazhaiTable.rows"
                    :key="row.palace"
                    class="bazhai-tr"
                  >
                    <text class="bazhai-td bazhai-dir">{{ row.direction }}</text>
                    <text
                      class="bazhai-td"
                      :class="row.house.level === 'GOOD' ? 'good' : 'caution'"
                    >{{ row.house.starName }}</text>
                    <text
                      v-for="(cell, index) in row.members"
                      :key="`cell-${index}`"
                      class="bazhai-td"
                      :class="{
                        good: cell.level === 'GOOD',
                        caution: cell.level === 'CAUTION',
                        double: cell.doubleGood,
                      }"
                    >{{ cell.starName }}</text>
                  </view>
                </view>
              </scroll-view>
              <text class="tiny muted">双吉＝宅卦吉且该居住者命卦吉。</text>
              <text
                v-for="(advice, index) in bazhaiTable.advice"
                :key="`advice-${index}`"
                class="hint note-line"
              >· {{ advice }}</text>
              <text class="hint member-suggestion">{{ BAZHAI_TABLE_HINT }}</text>
            </view>

            <view class="card">
              <view class="card-title"><text>宅卦</text></view>
              <view class="house-row">
                <view class="house-main">
                  <text class="house-name serif">{{ report.bazhai.house.name }}宅</text>
                  <text class="house-meta">
                    坐{{ report.bazhai.house.sittingShan }}山 · 五行{{ report.bazhai.house.element }} ·
                    {{ report.bazhai.house.groupLabel }}
                  </text>
                </view>
                <text class="badge info">{{ report.bazhai.house.groupLabel }}</text>
              </view>
            </view>

            <view
              v-for="(member, index) in report.bazhai.members"
              :key="index"
              class="card member-card"
            >
              <view class="member-head">
                <view>
                  <text class="member-name serif">{{ member.relation }}</text>
                  <text class="member-meta">
                    命卦 {{ member.mingGua.name }} · {{ member.mingGua.element }} ·
                    {{ member.mingGua.groupLabel }} · 按 {{ member.effectiveYear }} 年计
                  </text>
                </view>
                <text class="badge" :class="member.match === 'MATCH' ? 'info' : 'caution'">
                  {{ member.match === 'MATCH' ? '命宅同组' : '命宅异组' }}
                </text>
              </view>

              <view class="palace-stars">
                <view
                  v-for="palace in member.palaces"
                  :key="palace.palace"
                  class="palace-star"
                  :class="palace.star.level === 'GOOD' ? 'good' : 'caution'"
                >
                  <text class="palace-star-dir">{{ palace.direction }}</text>
                  <text class="palace-star-name serif">{{ palace.star.name }}</text>
                  <text class="palace-star-modern">{{ palace.star.modernLabel }}</text>
                </view>
              </view>
              <text class="hint member-suggestion">
                分区只作房间功能与动线安排的参考，不替代采光、通风、结构与消防安全判断。
              </text>
            </view>

            <view v-if="!report.bazhai.members.length" class="card">
              <text class="hint">尚未录入可计算的居住者出生信息，命卦与八宅分区未生成。</text>
            </view>

            <view class="card notes-card">
              <text v-for="(note, index) in report.bazhai.notes" :key="index" class="hint note-line">
                · {{ note }}
              </text>
            </view>
          </template>

          <template v-if="report.yinMatch">
            <view class="card verdict-card" :class="`tone-${verdictTone(report.yinMatch.verdict)}`">
              <text class="eyebrow">VERDICT</text>
              <text class="verdict-title serif">{{ verdictLabel(report.yinMatch.verdict) }}</text>
              <text class="verdict-summary">{{ report.yinMatch.summary }}</text>
            </view>

            <view
              v-for="(person, index) in report.yinMatch.deceased"
              :key="index"
              class="card person-detail"
            >
              <view class="person-detail-head">
                <view>
                  <text class="person-detail-name serif">{{ person.label }}</text>
                  <text class="person-detail-meta">
                    {{ person.effectiveYear }} 年 {{ person.ganZhi }} · {{ person.nayin }}（{{ person.element }}）
                  </text>
                </view>
                <text class="badge" :class="verdictTone(person.verdict)">
                  {{ verdictLabel(person.verdict) }}
                </text>
              </view>

              <view class="relation-grid">
                <view class="relation-item">
                  <text class="tiny muted">坐山关系</text>
                  <text class="relation-text">{{ relationText(person.mountRelation) }}</text>
                </view>
                <view class="relation-item">
                  <text class="tiny muted">分金关系</text>
                  <text class="relation-text">{{ relationText(person.fenJinRelation) }}</text>
                </view>
              </view>

              <view v-if="person.tabooHits.length" class="taboo-list">
                <view
                  v-for="hit in person.tabooHits"
                  :key="hit.code"
                  class="taboo-row"
                >
                  <text class="badge" :class="hit.severity === 'AVOID' ? 'danger' : 'caution'">
                    {{ hit.severity === 'AVOID' ? '回避项' : '留意项' }}
                  </text>
                  <view class="taboo-main">
                    <text class="taboo-name">{{ hit.name }}</text>
                    <text class="taboo-detail">{{ hit.detail }}</text>
                  </view>
                </view>
              </view>
              <text v-else class="hint">未发现可自动核验的冲山、三煞或五行相克项。</text>
            </view>

            <view class="card notes-card">
              <text v-for="(note, index) in report.yinMatch.notes" :key="index" class="hint note-line">
                · {{ note }}
              </text>
            </view>
          </template>
        </view>

        <!-- ═══ 择日 ═══ -->
        <view v-else class="tab-body">
          <view v-if="currentStage" class="card stage-card">
            <text class="eyebrow">STAGE {{ currentStage.step }}</text>
            <text class="stage-title serif">{{ currentStage.title }}</text>
            <text class="stage-question">{{ currentStage.question }}</text>
            <text class="hint">依据：{{ currentStage.basis }}</text>
            <view class="stage-status-row">
              <text class="chain-status" :class="statusTone(currentStage.status)">
                {{ currentStage.statusLabel }}
              </text>
              <text class="stage-summary">{{ currentStage.summary }}</text>
            </view>
          </view>

          <view class="card">
            <view class="card-title">
              <text>近期候选日</text>
              <button class="plain-button link tiny" @click="openZeri">更多口径与筛选 ›</button>
            </view>
            <text class="hint zeri-intro">
              以下日期先经岁破、月破、三煞、冲山冲命等大煞前置排除，再由正五行、三合、董公、玄空大卦、天星五派并列复核；五派原始结论不合并，分歧只标记不裁决。「条件分」是本项目的筛选启发式（宜忌、黄道、宿吉等条件的加权计数），不是古法，也不代表优劣。施工、安葬等事项仍需结合现场与专业人士意见。
            </text>
            <view v-if="report.zeriSummary" class="zeri-summary">
              <text class="tiny muted">
                扫描 {{ report.zeriSummary.scanned }} 天 · 前置排除 {{ report.zeriSummary.rejected }} 天 ·
                附加条件跳过 {{ report.zeriSummary.unmatched }} 天 · 合格 {{ report.zeriSummary.eligible }} 天。
                逐日排除明细见择日页。
              </text>
              <view v-if="report.zeriSummary.tiers.length" class="zeri-tiers">
                <text class="tiny muted">
                  三档在全部 {{ report.zeriSummary.eligible }} 天合格候选中按当前口径排序选取。
                </text>
                <view
                  v-for="tier in report.zeriSummary.tiers"
                  :key="tier.key"
                  class="zeri-tier"
                >
                  <text class="zeri-tier-label">{{ tier.label }}</text>
                  <text class="tiny">{{ tier.item.solarDate }} · {{ tier.reason }}</text>
                  <text v-if="tier.gap" class="tiny muted">差在：{{ tier.gap }}</text>
                </view>
                <text v-if="report.zeriSummary.tierNote" class="tiny muted">
                  {{ report.zeriSummary.tierNote }}
                </text>
              </view>
            </view>
            <text v-else class="tiny muted">
              本次报告未携带扫描统计与逐日排除明细，请到择日页查看。
            </text>
            <view v-if="report.zeri.length" class="zeri-list">
              <view v-for="item in report.zeri" :key="item.solarDate" class="zeri-item">
                <view class="zeri-date">
                  <text class="zeri-day serif">{{ item.solarDate.slice(5) }}</text>
                  <text class="tiny muted">{{ item.weekDay }}</text>
                </view>
                <view class="zeri-main">
                  <text class="zeri-ganzhi">{{ item.ganZhi }}日 · {{ item.zhiXing }} · {{ item.xiu }}宿</text>
                  <text class="zeri-yi">宜：{{ item.matchedYi.join('、') }}</text>
                  <text class="tiny muted">
                    条件分{{ item.score }}
                    <template v-if="item.level >= 0"> · 等第{{ BEHAVIOR_LABELS[item.behavior] }}</template>
                  </text>
                  <text class="tiny muted">吉时：{{ luckyHourText(item.luckyHourDetails) }}</text>
                  <text class="tiny muted">冲{{ item.chongShengXiao }} · 煞{{ item.sha }}</text>
                  <text class="tiny muted">凶煞：{{ xiongShaText(item) }}</text>
                  <view class="zeri-schools">
                    <text
                      v-for="school in item.schools"
                      :key="school.school"
                      class="chip tiny-chip"
                      :class="{ gold: school.tendency === 'unfavorable', jade: school.tendency === 'favorable' }"
                    >
                      {{ school.schoolLabel }}{{ school.tendency === 'favorable' ? '宜' : school.tendency === 'unfavorable' ? '忌' : school.tendency === 'neutral' ? '平' : '据不足' }}
                    </text>
                    <text v-if="item.conflicts.length" class="chip gold tiny-chip">
                      流派分歧 {{ item.conflicts.length }} 处
                    </text>
                  </view>
                  <text
                    v-for="(line, index) in explainLinesOf(item)"
                    :key="`line-${index}`"
                    class="zeri-warning"
                  >{{ line }}</text>
                </view>
                <text v-if="item.huangDao" class="badge info">黄道</text>
              </view>
            </view>
            <text v-else class="hint">未来范围内暂未筛出符合条件且未冲家属的候选日。</text>
          </view>
        </view>
      </template>

      <view v-if="report" class="card analysis-card">
        <view class="card-title"><text>分析要素说明</text></view>
        <view
          v-for="(note, index) in ANALYSIS_NOTES"
          :key="`note-${index}`"
          class="analysis-row"
        >
          <text class="analysis-title">{{ note.title }}</text>
          <text class="hint">{{ note.text }}</text>
        </view>
      </view>

      <view v-if="report" class="bottom-actions">
        <button class="btn btn-ghost" @click="openCompass">重新定向</button>
        <button class="btn btn-primary" @click="openPoster">生成留档图</button>
      </view>

      <view class="footer-space" />
    </view>
  </view>
</template>

<style scoped>
.report-page {
  min-height: 100vh;
  padding-bottom: calc(48rpx + env(safe-area-inset-bottom));
  background: var(--bg);
  color: var(--ink);
}

.report-page .card {
  border: 1rpx solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: var(--shadow-card);
}

.koujing-card {
  margin: 0 0 20rpx;
  padding: 16rpx 20rpx;
  border: 1rpx solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
}

.koujing-text {
  display: block;
  color: var(--ink-3);
  font-size: 21rpx;
  line-height: 1.65;
}

.layer-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 10rpx;
  margin: 12rpx 0 8rpx;
}

.layer-chip {
  padding: 6rpx 16rpx;
  border: 1rpx solid var(--line-gold);
  border-radius: 999rpx;
  color: var(--ink-2);
  font-size: 22rpx;
  background: var(--surface-warm);
}

.layer-chip.is-off {
  border-color: var(--line);
  color: var(--muted);
  background: transparent;
  text-decoration: line-through;
}

.layer-note {
  display: block;
  margin-bottom: 10rpx;
}

.report-head {
  margin: 12rpx 0 24rpx;
}

.report-head .row {
  gap: 10rpx;
}

.report-head .chip {
  border-color: var(--line-gold);
  background: var(--surface-warm);
  color: var(--ink-3);
}

.report-head .chip.accent {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.report-head .chip.jade {
  border-color: var(--jade);
  background: var(--jade-soft);
  color: var(--jade);
}

.report-head .chip.gold {
  background: var(--gold-soft);
  color: var(--gold);
}

.report-sub {
  display: block;
  margin-top: 14rpx;
  color: var(--muted);
  font-size: 22rpx;
  line-height: 1.6;
  letter-spacing: 0.08em;
}

.tabs {
  margin: 0 calc(-1 * var(--page-padding)) 30rpx;
  white-space: nowrap;
}

.tabs-inner {
  display: inline-flex;
  gap: 12rpx;
  padding: 6rpx var(--page-padding) 10rpx;
}

.tab {
  position: relative;
  flex-shrink: 0;
  min-width: 104rpx;
  min-height: 68rpx;
  margin: 0;
  padding: 0 30rpx;
  border: 1rpx solid var(--line-gold);
  border-radius: 999rpx;
  background: var(--surface-warm);
  box-shadow: none;
  color: var(--ink-3);
  font-size: 24rpx;
  font-weight: 500;
  line-height: 66rpx;
  letter-spacing: 0.12em;
}

.tab::after {
  border: none;
}

.tab.active {
  border-color: var(--accent);
  background: var(--accent);
  box-shadow: 0 4rpx 14rpx var(--accent-soft);
  color: var(--surface);
  font-weight: 600;
}

.tab-body {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
}

.tab-body .card {
  padding: 32rpx;
}

.tab-body .card + .card {
  margin-top: 0;
}

.tab-body .card-title {
  margin-bottom: 20rpx;
  color: var(--ink);
  font-size: 28rpx;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.tab-body .divider {
  height: 1rpx;
  margin: 26rpx 0;
  background: var(--line);
}

/* ═══ 判断链卡片 ═══ */
.chain-card {
  border-color: var(--line-gold) !important;
  background: linear-gradient(160deg, var(--surface) 0%, var(--surface-warm) 100%) !important;
}

.chain-headline {
  display: block;
  margin-top: 10rpx;
  font-size: 32rpx;
  line-height: 1.5;
  color: var(--ink);
}

.chain-principle {
  display: block;
  margin-top: 8rpx;
  color: var(--ink-3);
  font-size: 22rpx;
  line-height: 1.7;
}

.chain-list {
  margin-top: 24rpx;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.chain-item {
  display: flex;
  align-items: flex-start;
  gap: 20rpx;
  padding: 24rpx;
  border-radius: var(--radius);
  border: 1rpx solid var(--line);
  background: var(--surface);
}

.chain-item:active {
  background: var(--surface-warm);
}

.chain-index {
  width: 52rpx;
  height: 52rpx;
  flex-shrink: 0;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--surface-2);
  border: 1rpx solid var(--line-gold);
}

.chain-index.jade {
  background: var(--jade-soft);
  border-color: var(--jade);
}

.chain-index.gold {
  background: var(--gold-soft);
  border-color: var(--gold);
}

.chain-index.accent {
  background: var(--accent-soft);
  border-color: var(--accent);
}

.chain-index-num {
  font-size: 26rpx;
  color: var(--ink-2);
}

.chain-body {
  flex: 1;
  min-width: 0;
}

.chain-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.chain-title {
  font-size: 30rpx;
  color: var(--ink);
}

.chain-status {
  padding: 2rpx 14rpx;
  border-radius: var(--radius-sm);
  font-size: 20rpx;
  background: var(--surface-2);
  color: var(--ink-3);
}

.chain-status.jade {
  background: var(--jade-soft);
  color: var(--jade);
}

.chain-status.gold {
  background: var(--gold-soft);
  color: var(--gold);
}

.chain-status.accent {
  background: var(--accent-soft);
  color: var(--accent);
}

.chain-question {
  display: block;
  margin-top: 6rpx;
  color: var(--ink-2);
  font-size: 24rpx;
}

.chain-summary {
  display: block;
  margin-top: 6rpx;
  color: var(--ink-3);
  font-size: 22rpx;
  line-height: 1.65;
}

.chain-blocker {
  display: block;
  margin-top: 8rpx;
  color: var(--danger);
  font-size: 22rpx;
  line-height: 1.65;
}

.chain-arrow {
  color: var(--gold);
  font-size: 36rpx;
  line-height: 1;
}

/* ═══ 段落说明卡 ═══ */
.stage-card {
  border-left: 5rpx solid var(--gold) !important;
}

.stage-title {
  display: block;
  margin-top: 8rpx;
  font-size: 36rpx;
  color: var(--ink);
}

.stage-question {
  display: block;
  margin-top: 6rpx;
  color: var(--ink-2);
  font-size: 26rpx;
}

.stage-status-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-top: 16rpx;
}

.stage-summary {
  color: var(--ink-3);
  font-size: 22rpx;
}

/* ═══ 读数提示卡 ═══ */
.confidence-card {
  border-left: 5rpx solid var(--gold) !important;
}

.card-title-text {
  display: block;
  margin-bottom: 10rpx;
  font-size: 28rpx;
  font-weight: 600;
  color: var(--ink);
}

/* ═══ 下一步 ═══ */
.next-card {
  border-color: var(--line-gold) !important;
}

.next-row {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 20rpx 0;
  border-top: 1rpx solid var(--line);
}

.next-row:first-of-type {
  border-top: none;
  padding-top: 4rpx;
}

.next-row.clickable:active {
  opacity: 0.7;
}

.next-body {
  flex: 1;
  min-width: 0;
}

.next-label {
  display: block;
  font-size: 26rpx;
  color: var(--ink);
}

.next-arrow {
  color: var(--gold);
  font-size: 36rpx;
}

/* ═══ 段落分隔 ═══ */
.section-divider {
  display: flex;
  align-items: center;
  gap: 20rpx;
  margin: 8rpx 0 -4rpx;
}

.section-divider::before,
.section-divider::after {
  content: '';
  flex: 1;
  height: 1rpx;
  background: var(--line-gold);
}

.section-divider-label {
  color: var(--gold);
  font-size: 22rpx;
  letter-spacing: 0.2em;
}

.pattern-card {
  position: relative;
  overflow: hidden;
  padding-top: 40rpx !important;
  border-color: var(--line-gold) !important;
  background: linear-gradient(155deg, var(--surface) 0%, var(--surface-warm) 100%) !important;
}

.pattern-card::before {
  position: absolute;
  top: 0;
  right: 32rpx;
  left: 32rpx;
  height: 4rpx;
  background: var(--gold);
  content: '';
  opacity: 0.65;
}

.pattern-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20rpx;
  padding-bottom: 24rpx;
  border-bottom: 1rpx solid var(--line-gold);
}

.pattern-head .eyebrow {
  color: var(--gold);
  letter-spacing: 0.2em;
}

.pattern-title {
  display: block;
  margin-top: 10rpx;
  color: var(--ink);
  font-size: 44rpx;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.08em;
}

.pattern-traditional {
  display: block;
  margin-top: 22rpx;
  color: var(--ink-3);
  font-size: 24rpx;
  line-height: 1.8;
  letter-spacing: 0.04em;
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12rpx;
  margin-top: 28rpx;
}

.metric {
  min-width: 0;
  padding: 22rpx 10rpx 20rpx;
  border: 1rpx solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  text-align: center;
}

.metric-label {
  display: block;
  color: var(--muted);
  font-size: 20rpx;
  line-height: 1.4;
  letter-spacing: 0.04em;
}

.metric-value {
  display: block;
  margin-top: 6rpx;
  color: var(--ink);
  font-size: 30rpx;
  font-weight: 600;
  line-height: 1.35;
}

.metric-value.metric-small {
  font-size: 24rpx;
}

.annual-info {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}

.annual-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10rpx 16rpx;
  color: var(--ink-2);
  font-size: 24rpx;
  line-height: 1.6;
}

.annual-label {
  color: var(--gold);
  font-size: 21rpx;
}

.annual-line {
  display: flex;
  align-items: flex-start;
  gap: 14rpx;
  padding: 8rpx 0;
  border-top: 1rpx solid var(--line);
}

.annual-line:first-of-type {
  border-top: none;
}

.annual-body {
  flex: 1;
  min-width: 0;
}

.annual-position {
  display: block;
  color: var(--ink-2);
  font-size: 24rpx;
  line-height: 1.5;
}

.annual-advice {
  display: block;
  margin-top: 2rpx;
  color: var(--muted);
  font-size: 21rpx;
  line-height: 1.6;
}

.annual-covered {
  display: block;
  margin-top: 2rpx;
  color: var(--gold);
  font-size: 21rpx;
  line-height: 1.6;
}

/* ── 八宅对照表 ───────────────────────────────────────────── */

.bazhai-scroll {
  width: 100%;
  white-space: nowrap;
}

.bazhai-table {
  display: inline-block;
  min-width: 100%;
}

.bazhai-tr {
  display: flex;
  border-bottom: 1rpx solid var(--line);
}

.bazhai-head {
  border-bottom: 1rpx solid var(--line-gold);
}

.bazhai-th,
.bazhai-td {
  flex: 0 0 132rpx;
  padding: 12rpx 8rpx;
  font-size: 21rpx;
  line-height: 1.5;
  text-align: center;
}

.bazhai-th {
  color: var(--muted);
  font-size: 20rpx;
}

.bazhai-dir {
  flex: 0 0 108rpx;
  color: var(--ink-2);
  text-align: left;
}

.bazhai-td.good {
  color: var(--jade);
}

.bazhai-td.caution {
  color: var(--gold);
}

.bazhai-td.double {
  font-weight: 600;
  background: rgba(45, 90, 74, 0.08);
}

/* ── 分析要素说明 ─────────────────────────────────────────── */

.analysis-row {
  padding: 12rpx 0;
  border-top: 1rpx solid var(--line);
}

.analysis-row:first-of-type {
  border-top: none;
}

.analysis-title {
  display: block;
  color: var(--ink);
  font-size: 23rpx;
  font-weight: 600;
  line-height: 1.5;
}

.warnings-card {
  border-left: 5rpx solid var(--gold) !important;
  background: var(--surface-warm) !important;
}

.warning-row {
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
  padding: 18rpx 0;
  border-top: 1rpx solid var(--line);
}

.warning-row:first-of-type {
  border-top: none;
  padding-top: 0;
}

.warning-text {
  flex: 1;
  color: var(--ink-2);
  font-size: 24rpx;
  line-height: 1.75;
}

.summary-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 28rpx;
  padding: 18rpx 0;
  border-top: 1rpx solid var(--line);
}

.summary-row:first-of-type {
  border-top: none;
  padding-top: 0;
}

.summary-label {
  flex-shrink: 0;
  color: var(--muted);
  font-size: 24rpx;
  letter-spacing: 0.06em;
}

.summary-text {
  text-align: right;
}

.content-card {
  display: flex;
  flex-direction: column;
  gap: 18rpx;
  border-color: var(--line-gold) !important;
  background: linear-gradient(150deg, var(--surface-warm), var(--surface-2)) !important;
}

.content-title {
  color: var(--ink);
  font-size: 36rpx;
  line-height: 1.45;
}

.content-desc {
  color: var(--ink-2);
  font-size: 24rpx;
  line-height: 1.8;
}

.report-footnote {
  padding: 20rpx 12rpx 8rpx;
  color: var(--muted);
  font-size: 21rpx;
  line-height: 1.85;
}

.report-footnote .tiny {
  display: inline-block;
  margin-top: 14rpx;
  color: var(--accent);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx 20rpx;
  margin-top: 24rpx;
  padding-top: 20rpx;
  border-top: 1rpx solid var(--line);
  color: var(--muted);
  font-size: 20rpx;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 8rpx;
}

.dot {
  display: inline-block;
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
}

.gold-dot {
  background: var(--gold);
}

.caution-dot {
  background: var(--danger);
}

.good-dot {
  background: var(--jade);
}

.detail-card {
  border-top: 4rpx solid var(--jade) !important;
}

.detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20rpx;
}

.detail-direction {
  display: block;
  color: var(--ink);
  font-size: 42rpx;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.08em;
}

.detail-trigram {
  display: block;
  margin-top: 6rpx;
  color: var(--jade);
  font-size: 22rpx;
  line-height: 1.5;
  letter-spacing: 0.06em;
}

.detail-stars {
  display: flex;
  flex-shrink: 0;
  gap: 12rpx;
}

.star-pill {
  display: flex;
  min-width: 88rpx;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
  padding: 14rpx 16rpx;
  border: 1rpx solid var(--line-gold);
  border-radius: var(--radius);
  background: var(--surface-warm);
}

.star-pill-num {
  color: var(--ink);
  font-size: 30rpx;
  font-weight: 600;
}

.detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-top: 24rpx;
}

.detail-meta .chip {
  background: var(--surface-2);
  color: var(--ink-3);
}

.detail-meta .chip.jade {
  background: var(--jade-soft);
  color: var(--jade);
}

.detail-meta .chip.gold {
  background: var(--gold-soft);
  color: var(--gold);
}

.detail-title {
  display: block;
  color: var(--ink);
  font-size: 34rpx;
  font-weight: 600;
  line-height: 1.5;
  letter-spacing: 0.04em;
}

.detail-analysis {
  display: block;
  margin-top: 14rpx;
  color: var(--ink-2);
  font-size: 25rpx;
  line-height: 1.9;
}

.detail-subtitle {
  display: block;
  margin-bottom: 14rpx;
  color: var(--gold);
  font-size: 24rpx;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.action-list {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}

.action-item {
  color: var(--ink-2);
  font-size: 24rpx;
  line-height: 1.8;
}

.insight-card {
  position: relative;
  overflow: hidden;
  padding: 32rpx 32rpx 32rpx 40rpx !important;
  border-color: var(--line-gold) !important;
  background: linear-gradient(105deg, var(--surface-warm), var(--surface)) !important;
  box-shadow: var(--shadow-card) !important;
}

.insight-card::before {
  position: absolute;
  top: 24rpx;
  bottom: 24rpx;
  left: 18rpx;
  width: 3rpx;
  border-radius: 999rpx;
  background: var(--gold);
  content: '';
  opacity: 0.55;
}

.insight-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
}

.insight-head .row {
  gap: 12rpx;
}

.insight-palace {
  color: var(--jade);
  font-size: 30rpx;
}

.insight-title {
  display: block;
  margin-top: 10rpx;
  color: var(--ink);
  font-size: 32rpx;
  line-height: 1.5;
}

.insight-text {
  display: block;
  margin-top: 12rpx;
  color: var(--ink-2);
  font-size: 24rpx;
  line-height: 1.8;
}

.insight-card .action-list {
  margin-top: 20rpx;
  padding: 20rpx 24rpx;
  border-radius: var(--radius-sm);
  background: var(--surface-warm);
}

.house-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
}

.house-main {
  min-width: 0;
}

.house-name {
  display: block;
  color: var(--ink);
  font-size: 36rpx;
  line-height: 1.35;
}

.house-meta {
  display: block;
  margin-top: 8rpx;
  color: var(--muted);
  font-size: 22rpx;
  line-height: 1.7;
}

.member-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20rpx;
}

.member-name {
  display: block;
  color: var(--ink);
  font-size: 32rpx;
}

.member-meta {
  display: block;
  margin-top: 8rpx;
  color: var(--ink-3);
  font-size: 22rpx;
  line-height: 1.7;
}

.palace-stars {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12rpx;
  margin-top: 24rpx;
}

.palace-star {
  padding: 18rpx 8rpx;
  border: 1rpx solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-warm);
  text-align: center;
}

.palace-star.good {
  border-color: var(--jade);
  background: var(--jade-soft);
}

.palace-star.caution {
  border-color: var(--line-gold);
  background: var(--gold-soft);
}

.palace-star-dir {
  display: block;
  color: var(--muted);
  font-size: 19rpx;
}

.palace-star-name {
  display: block;
  margin-top: 6rpx;
  color: var(--ink);
  font-size: 26rpx;
}

.palace-star-modern {
  display: block;
  margin-top: 4rpx;
  color: var(--muted);
  font-size: 19rpx;
}

.member-suggestion {
  display: block;
  margin-top: 20rpx;
  line-height: 1.75;
}

.notes-card {
  border-color: var(--line-gold) !important;
  background: var(--surface-2) !important;
}

.note-line {
  display: block;
  line-height: 1.7;
}

.note-line + .note-line {
  margin-top: 12rpx;
}

.verdict-card {
  border-left: 5rpx solid var(--jade) !important;
  background: var(--jade-soft) !important;
}

.verdict-card.tone-caution {
  border-left-color: var(--gold) !important;
  background: var(--gold-soft) !important;
}

.verdict-card.tone-danger {
  border-left-color: var(--danger) !important;
  background: var(--accent-soft) !important;
}

.verdict-title {
  display: block;
  margin-top: 10rpx;
  color: var(--ink);
  font-size: 40rpx;
  font-weight: 600;
  line-height: 1.4;
}

.verdict-summary {
  display: block;
  margin-top: 14rpx;
  color: var(--ink-2);
  font-size: 25rpx;
  line-height: 1.85;
}

.fenjin-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
}

.fenjin-name {
  color: var(--ink);
  font-size: 36rpx;
  font-weight: 600;
}

.fenjin-nayin {
  color: var(--jade);
  font-size: 24rpx;
}

.fenjin-warning {
  display: block;
  margin-top: 16rpx;
  color: var(--danger);
  line-height: 1.7;
}

.person-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20rpx;
}

.person-detail-name {
  display: block;
  color: var(--ink);
  font-size: 32rpx;
}

.person-detail-meta {
  display: block;
  margin-top: 8rpx;
  color: var(--ink-3);
  font-size: 22rpx;
  line-height: 1.7;
}

.relation-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12rpx;
  margin-top: 24rpx;
}

.relation-item {
  padding: 20rpx;
  border: 1rpx solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-warm);
}

.relation-text {
  display: block;
  margin-top: 6rpx;
  color: var(--ink);
  font-size: 24rpx;
}

.taboo-list {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  margin-top: 24rpx;
}

.taboo-row {
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
  padding-top: 18rpx;
  border-top: 1rpx solid var(--line);
}

.taboo-main {
  flex: 1;
  min-width: 0;
}

.taboo-name {
  display: block;
  color: var(--ink);
  font-size: 25rpx;
  font-weight: 600;
}

.taboo-detail {
  display: block;
  margin-top: 6rpx;
  color: var(--ink-2);
  font-size: 23rpx;
  line-height: 1.75;
}

.zeri-schools {
  display: flex;
  flex-wrap: wrap;
  gap: 6rpx;
  margin-top: 8rpx;
}

.tiny-chip {
  font-size: 18rpx;
}

.zeri-intro {
  display: block;
  margin-bottom: 18rpx;
  line-height: 1.8;
}

.zeri-summary {
  display: block;
  margin-bottom: 18rpx;
  padding: 14rpx 16rpx;
  border: 1rpx solid var(--line);
  border-radius: 12rpx;
  background: rgba(28, 26, 23, 0.032);
}

.zeri-tiers {
  display: block;
  margin-top: 10rpx;
}

.zeri-tier {
  display: block;
  margin-top: 8rpx;
}

.zeri-tier-label {
  display: inline-block;
  margin-right: 10rpx;
  padding: 2rpx 8rpx;
  border: 1rpx solid var(--line-gold);
  border-radius: 5rpx;
  color: var(--gold);
  font-size: 19rpx;
  line-height: 1.4;
}

.zeri-list {
  display: flex;
  flex-direction: column;
}

.zeri-item {
  display: flex;
  align-items: flex-start;
  gap: 20rpx;
  padding: 24rpx 0;
  border-top: 1rpx solid var(--line);
}

.zeri-item:first-of-type {
  border-top: none;
  padding-top: 0;
}

.zeri-date {
  flex-shrink: 0;
  width: 96rpx;
  padding-right: 16rpx;
  border-right: 1rpx solid var(--line-gold);
}

.zeri-day {
  display: block;
  color: var(--ink);
  font-size: 30rpx;
  font-weight: 600;
}

.zeri-main {
  flex: 1;
  min-width: 0;
}

.zeri-ganzhi {
  display: block;
  color: var(--ink-2);
  font-size: 24rpx;
}

.zeri-yi {
  display: block;
  margin-top: 6rpx;
  color: var(--jade);
  font-size: 22rpx;
  line-height: 1.65;
}

.zeri-warning {
  display: block;
  margin-top: 8rpx;
  color: var(--danger);
  font-size: 21rpx;
  line-height: 1.65;
}

.bottom-actions {
  display: flex;
  gap: 18rpx;
  margin-top: 36rpx;
}

.bottom-actions .btn {
  flex: 1;
  border-radius: 999rpx;
}

.footer-space {
  height: calc(32rpx + env(safe-area-inset-bottom));
}

.empty-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20rpx;
  padding: 72rpx 40rpx !important;
  text-align: center;
}

.empty-title {
  color: var(--ink);
  font-size: 34rpx;
}

/* ═══ 格局清单 ═══ */
.pattern-item {
  padding-bottom: 16rpx;
}

/* 只在连续两条之间画分隔线：首条与分隔线之后的那条都不画 */
.pattern-item + .pattern-item {
  padding-top: 16rpx;
  border-top: 1rpx dashed var(--line);
}

.pattern-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12rpx;
}

.pattern-name {
  font-size: 28rpx;
  color: var(--ink);
}

.pattern-basis {
  display: block;
  margin-top: 8rpx;
  color: var(--ink-2);
  font-size: 24rpx;
  line-height: 1.65;
}

.pattern-source {
  display: block;
  margin-top: 6rpx;
  color: var(--muted);
  font-size: 20rpx;
  line-height: 1.6;
}

/* 口径限制句：随条目一同展示，不作结论 */
.pattern-caveat {
  display: block;
  margin-top: 8rpx;
  padding: 10rpx 14rpx;
  border-left: 4rpx solid var(--gold);
  background: var(--gold-soft);
  color: #7D6332;
  font-size: 22rpx;
  line-height: 1.65;
}

/* 次级区：小字 + 独立标题，默认不与主要格局同级平铺 */
.pattern-secondary-title {
  display: block;
  color: var(--ink-2);
  font-size: 24rpx;
  font-weight: 600;
}

.pattern-secondary-note {
  display: block;
  margin-top: 6rpx;
}

.pattern-name.secondary {
  font-size: 24rpx;
  color: var(--ink-2);
}

.pattern-basis.secondary {
  font-size: 22rpx;
  color: var(--ink-3);
}

.pattern-empty {
  padding: 12rpx 0 4rpx;
}

.pattern-empty-text {
  color: var(--ink-2);
  font-size: 26rpx;
}

.pattern-scope {
  display: block;
}
</style>
