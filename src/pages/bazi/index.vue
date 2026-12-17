<script setup lang="ts">
/**
 * 小程序 / H5 八字排盘页（吸收自 ZHENYI-ORG/Zhenyi-bazi 的盲派排盘与专业岁运架构）。
 *
 * 与桌面端共用 `@/core/bazi` 的确定性引擎与呈现层（`@/core/bazi/present`）；
 * 移动端只做布局适配，不复制一套算法。
 */
import { computed, reactive, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppHeader from '@/components/AppHeader.vue'
import { BAZI_KOUJING_CONTRAST_NOTE } from '@/core/koujing/copy'
import { compareLateZiPillars } from '@/core/koujing/lateZiCompare'
import {
  analyzeBazi,
  buildBaziFlowMonths,
  buildBaziPreview,
  buildNodeInspector,
  computeBazi,
  getAreas,
  getCities,
  getProvinces,
  pillarNodeRoles,
  relationHints,
  resolveRegion,
  shenshaInfo,
  type BaziChart,
  type BaziFlowMonth,
} from '@/core/bazi'
import {
  CAPACITY_LABELS,
  DEFAULT_BAZI_FORM,
  EFFECT_LABELS,
  GONG_DIRECTION_LABELS,
  GONG_STATUS_LABELS,
  GONG_TYPE_LABELS,
  IDENTITY_TYPE_LABELS,
  JIAZI_OPTIONS,
  LAYER_LABELS,
  OWNERSHIP_LABELS,
  ROOT_STATUS_LABELS,
  STAGE_GATE_LABELS,
  STATE_REPLAY_LABELS,
  TIMEZONE_PRESETS,
  ZHENG_FAN_LABELS,
  chartHeader,
  currentDayunIndex,
  formToInput,
  monthHasTransition,
  nodeLabel,
  pillarColumns,
  sevenColumns,
  timelineNow,
  wuxingBars,
  type BaziForm,
} from '@/core/bazi/present'

const form = reactive<BaziForm>({ ...DEFAULT_BAZI_FORM })
const chart = ref<BaziChart | null>(null)
const error = ref('')
const tab = ref<'chart' | 'luck' | 'judge'>('chart')
const selectedDayunIndex = ref(-1)
const selectedYear = ref<number | null>(null)
const flowMonths = ref<BaziFlowMonth[]>([])
const selectedMonthIndex = ref<number | null>(null)
const shaOpen = ref('')
const selectedNodeId = ref('')
/** 晚子时对照：默认展示签核样例 2027-01-06 23:30 */
const lateZiDate = ref('2027-01-06')
const lateZiTime = ref('23:30')
const lateZiCompare = computed<{ result: ReturnType<typeof compareLateZiPillars> | null; error: string }>(() => {
  try {
    return { result: compareLateZiPillars(lateZiDate.value, lateZiTime.value), error: '' }
  } catch (e) {
    return { result: null, error: e instanceof Error ? e.message : String(e) }
  }
})

const provinces = getProvinces()
const cities = computed(() => getCities(form.provinceCode))
const areas = computed(() => getAreas(form.provinceCode, form.cityCode))
const resolvedRegion = computed(() => resolveRegion(form.provinceCode, form.cityCode, form.areaCode))
const provinceLabels = computed(() => provinces.map((p) => p.n))
const cityLabels = computed(() => cities.value.map((c) => c.n))
const areaLabels = computed(() => areas.value.map((a) => a.n))
const provinceIndex = computed(() => Math.max(0, provinces.findIndex((p) => p.c === form.provinceCode)))
const cityIndex = computed(() => Math.max(0, cities.value.findIndex((c) => c.c === form.cityCode)))
const areaIndex = computed(() => Math.max(0, areas.value.findIndex((a) => a.c === form.areaCode)))

const timezoneLabels = TIMEZONE_PRESETS.map((t) => t.label)
const timezoneIndex = computed(() => {
  const idx = TIMEZONE_PRESETS.findIndex((t) => t.id === form.timezoneId)
  return idx >= 0 ? idx : 0
})
const jiaziIndex = (value: string) => Math.max(0, JIAZI_OPTIONS.indexOf(value))

const dayunList = computed<any[]>(() => chart.value?.da_yun || [])
const selectedDayun = computed<any | null>(() => dayunList.value[selectedDayunIndex.value] || null)
const liunianList = computed<any[]>(() => selectedDayun.value?.liu_nian || [])
const selectedLiunian = computed<any | null>(
  () => liunianList.value.find((x) => Number(x.year) === selectedYear.value) || null,
)
const selectedMonth = computed<BaziFlowMonth | null>(
  () => (selectedMonthIndex.value === null ? null : flowMonths.value[selectedMonthIndex.value] || null),
)
const judgment = computed<any | null>(() => {
  const current = chart.value
  if (!current) return null
  const now = timelineNow(selectedMonth.value, selectedLiunian.value)
  if (!now) return current.blind_judgment || null
  try {
    return analyzeBazi(current, { now })
  } catch {
    return current.blind_judgment || null
  }
})
const columns = computed(() => (chart.value ? pillarColumns(chart.value) : []))
const headerRows = computed(() => (chart.value ? chartHeader(chart.value) : []))
const bars = computed(() => (chart.value ? wuxingBars(chart.value) : []))
const strength = computed<any>(() => chart.value?.day_master_strength || null)
const seven = computed(() =>
  chart.value ? sevenColumns(chart.value, selectedDayun.value, selectedLiunian.value, selectedMonth.value) : [],
)
const transitionHits = computed(() => monthHasTransition(selectedDayun.value, selectedMonth.value))
const stateReplay = computed<any>(() => judgment.value?.timing?.state_replay || null)
const timingAvailable = computed(() => Boolean(judgment.value?.timing?.available))
const stageGate = computed<any>(() => judgment.value?.timing?.stage_gate || null)
const identitySelected = computed<any[]>(() =>
  (judgment.value?.timing?.identity_resolutions || []).flatMap((x: any) =>
    (x.selected || []).map((c: any) => ({ layer: x.layer, ...c })),
  ),
)
const rootChanges = computed<any[]>(() =>
  (judgment.value?.timing?.root_state_snapshot?.states || []).filter((x: any) => x.changed),
)
const triggers = computed<any[]>(() => judgment.value?.timing?.triggers || [])
const paths = computed<any[]>(() => judgment.value?.gong_paths || [])
const facts = computed<any>(() => judgment.value?.facts || { nodes: [] })
const presentation = computed<any>(() => judgment.value?.presentation || null)
const mainline = computed<any>(() => judgment.value?.mainline?.primary || null)
const warnings = computed<string[]>(() => judgment.value?.warnings || [])
const roots = computed<any[]>(() => judgment.value?.roots || [])
const qishi = computed<any>(() => judgment.value?.qishi || null)
const preview = computed(() => (chart.value ? buildBaziPreview(chart.value) : null))
const hints = computed(() => relationHints(judgment.value))
const nodeRoles = computed(() => pillarNodeRoles(judgment.value))
const inspector = computed(() =>
  selectedNodeId.value ? buildNodeInspector(judgment.value, selectedNodeId.value) : null,
)
const shaData = computed(() => (shaOpen.value ? shenshaInfo(shaOpen.value) : null))
const pillarNodes = computed(() =>
  columns.value.map((col) => ({
    key: col.key,
    label: col.label,
    stemId: `original.${col.key}.stem`,
    branchId: `original.${col.key}.branch`,
    stem: col.stem,
    branch: col.branch,
  })),
)
const guestNodes = computed<any[]>(() => {
  const states = judgment.value?.guest_host?.nodeStates || {}
  return Object.values(states)
    .sort((a: any, b: any) => (b.hostWeight || 0) - (a.hostWeight || 0))
    .slice(0, 12)
})

function labelOf(map: Record<string, string>, key: string) {
  return map[key] || key || '—'
}

function loadMonths(year: number) {
  const current = chart.value
  if (!current) return
  try {
    flowMonths.value = buildBaziFlowMonths(year, current.day_master?.stem || '甲')
  } catch {
    flowMonths.value = []
  }
}

function initSelection() {
  const current = chart.value
  selectedMonthIndex.value = null
  selectedYear.value = null
  if (!current || !dayunList.value.length) {
    selectedDayunIndex.value = -1
    flowMonths.value = []
    return
  }
  let di = currentDayunIndex(current)
  if (di < 0) di = 0
  selectedDayunIndex.value = di
  const years: any[] = dayunList.value[di]?.liu_nian || []
  const timing = current.blind_judgment?.timing
  const nowYear = Number(timing?.liunian?.year || new Date().getFullYear())
  const match = years.find((x) => Number(x.year) === nowYear)
  const year = match ? nowYear : Number(years[0]?.year || 0) || null
  selectedYear.value = year
  if (!year) {
    flowMonths.value = []
    return
  }
  loadMonths(year)
  const liuyuePillar = timing?.liuyue?.pillar
  if (match && liuyuePillar) {
    const idx = flowMonths.value.findIndex((m) => m.pillar === liuyuePillar)
    if (idx >= 0) selectedMonthIndex.value = idx
  }
}

function run() {
  error.value = ''
  const res = computeBazi(formToInput(form))
  if (!res.ok) {
    error.value = res.message
    chart.value = null
    uni.showToast({ title: res.message, icon: 'none' })
    return
  }
  chart.value = res.data
  shaOpen.value = ''
  initSelection()
  selectedNodeId.value = res.data.blind_judgment?.mainline?.primary?.actorNodes?.[0] || ''
}

function applyRegion() {
  const resolved = resolvedRegion.value
  if (!resolved) return
  form.longitude = String(resolved.longitude)
  form.timezoneId = 'Asia/Shanghai'
}
function onProvincePick(e: any) {
  const p = provinces[Number(e.detail.value)]
  if (!p) return
  form.provinceCode = p.c
  form.cityCode = ''
  form.areaCode = ''
}
function onCityPick(e: any) {
  const c = cities.value[Number(e.detail.value)]
  if (!c) return
  form.cityCode = c.c
  form.areaCode = ''
}
function onAreaPick(e: any) {
  const a = areas.value[Number(e.detail.value)]
  if (!a) return
  form.areaCode = a.c
  applyRegion()
}
function onLateZiDate(e: any) {
  lateZiDate.value = e.detail.value
}
function onLateZiTime(e: any) {
  lateZiTime.value = e.detail.value
}
function fillNow() {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  form.mode = 'datetime'
  form.calendar = 'solar'
  form.isLeap = false
  form.date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  form.time = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  run()
}

function selectDayun(index: number) {
  selectedDayunIndex.value = index
  selectedMonthIndex.value = null
  const years: any[] = dayunList.value[index]?.liu_nian || []
  selectedYear.value = years.length ? Number(years[0].year) : null
  if (selectedYear.value) loadMonths(selectedYear.value)
  else flowMonths.value = []
}

function selectLiunian(year: number) {
  selectedYear.value = year
  selectedMonthIndex.value = null
  loadMonths(year)
}

function onDateChange(e: any) {
  form.date = e.detail.value
}
function onTimeChange(e: any) {
  form.time = e.detail.value
}
function onTimezoneChange(e: any) {
  const idx = Number(e.detail.value)
  if (TIMEZONE_PRESETS[idx]) form.timezoneId = TIMEZONE_PRESETS[idx].id
}
function onPillarChange(key: 'pYear' | 'pMonth' | 'pDay' | 'pHour', e: any) {
  const idx = Number(e.detail.value)
  if (JIAZI_OPTIONS[idx]) form[key] = JIAZI_OPTIONS[idx]
}

onLoad(() => {
  run()
})
</script>

<template>
  <view class="page">
    <AppHeader
      title="八字排盘"
      eyebrow="BAZI · 盲派"
      back
      subtitle="0 点换日 · 立春分年 · 精确节令 · 真太阳时"
    />
    <view class="shell">
      <!-- 输入 -->
      <view class="card">
        <view class="card-head">
          <text class="card-title serif">排盘输入</text>
          <view class="mode-switch">
            <text class="mode-chip" :class="{ on: form.mode === 'datetime' }" @click="form.mode = 'datetime'">出生时间</text>
            <text class="mode-chip" :class="{ on: form.mode === 'pillars' }" @click="form.mode = 'pillars'">四柱直排</text>
          </view>
        </view>

        <view class="row">
          <text class="label">姓名</text>
          <input v-model="form.name" class="input" placeholder="可选" />
        </view>

        <view class="row two">
          <view class="half">
            <text class="label">性别</text>
            <view class="seg">
              <text class="seg-item" :class="{ on: form.gender === 'male' }" @click="form.gender = 'male'">男</text>
              <text class="seg-item" :class="{ on: form.gender === 'female' }" @click="form.gender = 'female'">女</text>
            </view>
          </view>
          <view v-if="form.mode === 'datetime'" class="half">
            <text class="label">历法</text>
            <view class="seg">
              <text class="seg-item" :class="{ on: form.calendar === 'solar' }" @click="form.calendar = 'solar'">公历</text>
              <text class="seg-item" :class="{ on: form.calendar === 'lunar' }" @click="form.calendar = 'lunar'">农历</text>
            </view>
          </view>
        </view>

        <template v-if="form.mode === 'datetime'">
          <view class="row two">
            <view class="half">
              <text class="label">{{ form.calendar === 'lunar' ? '农历日期' : '公历日期' }}</text>
              <picker mode="date" :value="form.date" @change="onDateChange">
                <view class="picker">{{ form.date }}</view>
              </picker>
            </view>
            <view class="half">
              <text class="label">出生时间</text>
              <picker mode="time" :value="form.time" @change="onTimeChange">
                <view class="picker">{{ form.time }}</view>
              </picker>
            </view>
          </view>
          <view v-if="form.calendar === 'lunar'" class="row">
            <text class="label">闰月</text>
            <switch :checked="form.isLeap" color="#B03A2E" @change="(e: any) => (form.isLeap = e.detail.value)" />
          </view>
          <view class="row two">
            <view class="half">
              <text class="label">出生地经度</text>
              <input v-model="form.longitude" class="input" type="digit" placeholder="东经正 / 西经负" />
            </view>
            <view class="half">
              <text class="label">时区</text>
              <picker mode="selector" :range="timezoneLabels" :value="timezoneIndex" @change="onTimezoneChange">
                <view class="picker">{{ form.timezoneId }}</view>
              </picker>
            </view>
          </view>
          <view class="row">
            <text class="label">出生地（省 / 市 / 区县，自动回填经度）</text>
            <view class="region-row">
              <picker mode="selector" :range="provinceLabels" :value="provinceIndex" @change="onProvincePick">
                <view class="picker small">{{ provinces[provinceIndex]?.n || '省份' }}</view>
              </picker>
              <picker mode="selector" :range="cityLabels" :value="cityIndex" :disabled="!cityLabels.length" @change="onCityPick">
                <view class="picker small">{{ cities[cityIndex]?.n || '城市' }}</view>
              </picker>
              <picker mode="selector" :range="areaLabels" :value="areaIndex" :disabled="!areaLabels.length" @change="onAreaPick">
                <view class="picker small">{{ areas[areaIndex]?.n || '区县' }}</view>
              </picker>
            </view>
            <text v-if="resolvedRegion" class="mini muted">
              {{ resolvedRegion.label }} · 东经 {{ resolvedRegion.longitude }} ·
              {{ resolvedRegion.quality === 'code-fallback' ? '坐标为行政区中心估算' : '区县代表坐标' }}
            </text>
          </view>
          <view class="row switch-row">
            <view class="switch-text">
              <text class="label">使用真太阳时</text>
              <text class="hint">经度差 + 均时差；关闭则按民用时间直接排盘</text>
            </view>
            <switch
              :checked="form.useTrueSolarTime"
              color="#B03A2E"
              @change="(e: any) => (form.useTrueSolarTime = e.detail.value)"
            />
          </view>
        </template>

        <template v-else>
          <view class="row two">
            <view class="half">
              <text class="label">年柱</text>
              <picker mode="selector" :range="JIAZI_OPTIONS" :value="jiaziIndex(form.pYear)" @change="(e: any) => onPillarChange('pYear', e)">
                <view class="picker">{{ form.pYear }}</view>
              </picker>
            </view>
            <view class="half">
              <text class="label">月柱</text>
              <picker mode="selector" :range="JIAZI_OPTIONS" :value="jiaziIndex(form.pMonth)" @change="(e: any) => onPillarChange('pMonth', e)">
                <view class="picker">{{ form.pMonth }}</view>
              </picker>
            </view>
          </view>
          <view class="row two">
            <view class="half">
              <text class="label">日柱</text>
              <picker mode="selector" :range="JIAZI_OPTIONS" :value="jiaziIndex(form.pDay)" @change="(e: any) => onPillarChange('pDay', e)">
                <view class="picker">{{ form.pDay }}</view>
              </picker>
            </view>
            <view class="half">
              <text class="label">时柱</text>
              <picker mode="selector" :range="JIAZI_OPTIONS" :value="jiaziIndex(form.pHour)" @change="(e: any) => onPillarChange('pHour', e)">
                <view class="picker">{{ form.pHour }}</view>
              </picker>
            </view>
          </view>
          <view class="row two">
            <view class="half">
              <text class="label">出生年份（可选）</text>
              <input v-model="form.birthYear" class="input" type="number" placeholder="如 1990" />
            </view>
            <view class="half">
              <text class="label">起运虚岁（可选）</text>
              <input v-model="form.qiyunYear" class="input" type="number" placeholder="1–10" />
            </view>
          </view>
          <view class="row">
            <text class="label">起运月（可选）</text>
            <input v-model="form.qiyunMonth" class="input" type="number" placeholder="0–11" />
          </view>
        </template>

        <view class="btn-row">
          <button class="primary-btn" @click="run">排 盘</button>
          <button v-if="form.mode === 'datetime'" class="ghost-btn" @click="fillNow">即时排盘</button>
        </view>
        <text v-if="error" class="error-text">{{ error }}</text>
        <text class="mini muted koujing-note">{{ BAZI_KOUJING_CONTRAST_NOTE }}</text>
      </view>

      <!-- 晚子时对照（纯呈现） -->
      <view class="card latezi-card">
        <view class="card-head">
          <text class="card-title serif">晚子时对照</text>
          <text class="mini muted">择日 vs 八字</text>
        </view>
        <view class="row two">
          <view class="half">
            <text class="label">日期</text>
            <picker mode="date" :value="lateZiDate" @change="onLateZiDate">
              <view class="picker">{{ lateZiDate }}</view>
            </picker>
          </view>
          <view class="half">
            <text class="label">钟表时刻</text>
            <picker mode="time" :value="lateZiTime" @change="onLateZiTime">
              <view class="picker">{{ lateZiTime }}</view>
            </picker>
          </view>
        </view>
        <text v-if="lateZiCompare.error" class="error-text">{{ lateZiCompare.error }}</text>
        <template v-else-if="lateZiCompare.result">
          <text class="mini muted latezi-note">{{ lateZiCompare.result.note }}</text>
          <view
            v-for="row in lateZiCompare.result.rows"
            :key="row.id"
            class="latezi-row"
            :class="{ current: row.inUse }"
          >
            <view class="latezi-head">
              <text class="strong">{{ row.label }}</text>
              <text class="serif latezi-gz">{{ row.dayPillar }}日 · {{ row.hourPillar }}时</text>
            </view>
            <text class="mini muted">{{ row.rule }}</text>
            <view class="tag-row">
              <text v-for="u in row.usedBy" :key="u" class="ss-chip">{{ u }}</text>
            </view>
          </view>
        </template>
        <text class="mini muted">纯呈现对照，不改变任何引擎口径与默认值。</text>
      </view>

      <template v-if="chart">
        <!-- 摘要 -->
        <view class="card summary-card">
          <view class="pillars-big">
            <view v-for="col in columns" :key="col.key" class="pillar-big">
              <text class="mini muted">{{ col.label }}</text>
              <text class="mini god">{{ col.shiShen }}</text>
              <text class="gz stem">{{ col.stem }}</text>
              <text class="gz branch">{{ col.branch }}</text>
              <text class="mini muted">{{ col.nayin }}</text>
            </view>
          </view>
          <text v-if="chart.lunar?.text" class="meta">农历 {{ chart.lunar.text }} {{ chart.lunar.hour }} · 公历 {{ chart.solar_date }}</text>
          <text v-if="chart.use_true_solar_time" class="meta">真太阳时 {{ chart.solar_time }}（{{ chart.solar_time_description }}）</text>
          <text v-if="chart.jieqi_desc" class="meta">{{ chart.jieqi_desc }}</text>
          <view class="wx-bars">
            <view v-for="bar in bars" :key="bar.element" class="wx-row">
              <text class="wx-el">{{ bar.element }}</text>
              <view class="wx-track"><view class="wx-fill" :style="{ width: bar.percent + '%' }" /></view>
              <text class="wx-val">{{ bar.value.toFixed(1) }}</text>
            </view>
          </view>
          <text v-if="strength" class="meta">
            日主{{ strength.day_wx }}：同党 {{ strength.self_score }} / 异党 {{ strength.other_score }} ·
            {{ strength.strong ? '偏强' : '偏弱' }}（启发式评分）
          </text>
        </view>

        <!-- 命局点睛 -->
        <view v-if="preview" class="card preview-card">
          <view class="card-head">
            <text class="card-title serif">{{ preview.title }}</text>
            <text class="mini muted">{{ preview.meta }}</text>
          </view>
          <text class="preview-opening">{{ preview.opening }}</text>
          <text class="preview-visible">{{ preview.visible }}</text>
          <view class="tag-row">
            <text v-for="tag in preview.tags" :key="tag" class="ss-chip">{{ tag }}</text>
          </view>
        </view>

        <!-- 页签 -->
        <view class="tabs">
          <text class="tab" :class="{ on: tab === 'chart' }" @click="tab = 'chart'">基本命盘</text>
          <text class="tab" :class="{ on: tab === 'luck' }" @click="tab = 'luck'">专业岁运</text>
          <text class="tab" :class="{ on: tab === 'judge' }" @click="tab = 'judge'">盲派判盘</text>
        </view>

        <!-- 基本命盘 -->
        <template v-if="tab === 'chart'">
          <view class="card">
            <text class="card-title serif">四柱命盘</text>
            <scroll-view scroll-x class="table-scroll">
              <view class="ptable">
                <view class="prow head">
                  <text class="pcell label"></text>
                  <text v-for="col in columns" :key="col.key" class="pcell">{{ col.label }}</text>
                </view>
                <view class="prow">
                  <text class="pcell label">十神</text>
                  <text v-for="col in columns" :key="col.key" class="pcell">{{ col.shiShen }}</text>
                </view>
                <view class="prow">
                  <text class="pcell label">天干</text>
                  <text v-for="col in columns" :key="col.key" class="pcell gz stem">{{ col.stem }}</text>
                </view>
                <view class="prow">
                  <text class="pcell label">地支</text>
                  <text v-for="col in columns" :key="col.key" class="pcell gz branch">{{ col.branch }}</text>
                </view>
                <view class="prow">
                  <text class="pcell label">藏干</text>
                  <view v-for="col in columns" :key="col.key" class="pcell">
                    <text v-for="h in col.hidden" :key="h.stem" class="hidden-line">{{ h.stem }}·{{ h.shi_shen }}</text>
                    <text v-if="!col.hidden.length" class="muted">—</text>
                  </view>
                </view>
                <view class="prow">
                  <text class="pcell label">纳音</text>
                  <text v-for="col in columns" :key="col.key" class="pcell">{{ col.nayin }}</text>
                </view>
                <view class="prow">
                  <text class="pcell label">星运</text>
                  <text v-for="col in columns" :key="col.key" class="pcell">{{ col.xingYun }}</text>
                </view>
                <view class="prow">
                  <text class="pcell label">自坐</text>
                  <text v-for="col in columns" :key="col.key" class="pcell">{{ col.ziZuo }}</text>
                </view>
                <view class="prow">
                  <text class="pcell label">空亡</text>
                  <text v-for="col in columns" :key="col.key" class="pcell">{{ col.kongWang }}</text>
                </view>
                <view class="prow">
                  <text class="pcell label">神煞</text>
                  <view v-for="col in columns" :key="col.key" class="pcell">
                    <text v-for="name in col.shenSha" :key="name" class="ss-chip tap" @click="shaOpen = name">{{ name }}</text>
                    <text v-if="!col.shenSha.length" class="muted">—</text>
                  </view>
                </view>
              </view>
            </scroll-view>
            <view class="hint-lines">
              <text class="mini"><text class="muted">天干留意：</text>{{ hints.stem }}</text>
              <text class="mini"><text class="muted">地支留意：</text>{{ hints.branch }}</text>
            </view>
          </view>

          <view class="card">
            <text class="card-title serif">基本信息</text>
            <view v-for="row in headerRows" :key="row.label" class="kv-row">
              <text class="kv-k">{{ row.label }}</text>
              <text class="kv-v">{{ row.value }}</text>
            </view>
          </view>

          <view class="card">
            <view class="card-head">
              <text class="card-title serif">大运</text>
              <text class="mini muted">十年一柱 · 前五年运干、后五年运支</text>
            </view>
            <text v-if="!dayunList.length" class="muted">四柱直排未填写出生年份 / 起运，不生成大运与流年。</text>
            <scroll-view v-else scroll-x class="luck-scroll">
              <view class="luck-row">
                <view
                  v-for="(step, index) in dayunList"
                  :key="step.index"
                  class="luck-cell"
                  :class="{ on: index === selectedDayunIndex }"
                  @click="selectDayun(index)"
                >
                  <text class="mini muted">{{ step.start_age }}岁</text>
                  <text class="luck-gz serif">{{ step.pillar }}</text>
                  <text class="mini muted">{{ step.start_year }}起</text>
                </view>
              </view>
            </scroll-view>
            <view v-if="selectedDayun" class="detail-box">
              <text class="detail-line">
                {{ selectedDayun.pillar }}：运干 {{ selectedDayun.heavenly_stem }}（{{ selectedDayun.stem_shi_shen }}，{{ selectedDayun.stem_phase?.start_age }}–{{ selectedDayun.stem_phase?.end_age }}岁）·
                运支 {{ selectedDayun.earthly_branch }}（{{ selectedDayun.branch_shi_shen }}，{{ selectedDayun.branch_phase?.start_age }}–{{ selectedDayun.branch_phase?.end_age }}岁）
              </text>
              <text class="mini muted">起运窗口：{{ selectedDayun.start_event?.window_start || '—' }}</text>
              <text v-if="(selectedDayun.shen_sha || []).length" class="mini muted">
                大运神煞：{{ selectedDayun.shen_sha.join('、') }}
              </text>
            </view>
          </view>

          <view v-if="liunianList.length" class="card">
            <view class="card-head">
              <text class="card-title serif">流年</text>
              <text class="mini muted">立春为界 · 点击切换</text>
            </view>
            <view class="grid-5">
              <view
                v-for="ln in liunianList"
                :key="ln.year"
                class="grid-cell"
                :class="{ on: Number(ln.year) === selectedYear, transition: ln.is_transition_year }"
                @click="selectLiunian(Number(ln.year))"
              >
                <text class="mini muted">{{ ln.year }}</text>
                <text class="luck-gz serif">{{ ln.ganzhi }}</text>
                <text class="mini muted">{{ ln.age }}</text>
              </view>
            </view>
            <text v-if="selectedLiunian?.is_transition_year" class="warn-box">
              {{ selectedLiunian.dayun_phase }}：{{ selectedLiunian.transition_event?.desc || '' }}
            </text>
            <text v-if="selectedLiunian && (selectedLiunian.shen_sha || []).length" class="mini muted">
              流年神煞：{{ selectedLiunian.shen_sha.join('、') }}
            </text>
          </view>

          <view v-if="flowMonths.length" class="card">
            <view class="card-head">
              <text class="card-title serif">流月</text>
              <text class="mini muted">{{ selectedYear }} 年 · 十二节令</text>
            </view>
            <view class="grid-4">
              <view
                v-for="(m, index) in flowMonths"
                :key="m.pillar"
                class="grid-cell"
                :class="{ on: index === selectedMonthIndex }"
                @click="selectedMonthIndex = index"
              >
                <text class="mini muted">{{ m.start_term }}起</text>
                <text class="luck-gz serif">{{ m.pillar }}</text>
                <text class="mini muted">{{ m.stem_shi_shen }}</text>
              </view>
            </view>
            <text v-if="selectedMonth" class="mini muted">
              {{ selectedMonth.pillar }}：{{ selectedMonth.start_event.window_start }} 起，至 {{ selectedMonth.end_event.window_start }}（{{ selectedMonth.end_term }}）前。
            </text>
          </view>
        </template>

        <!-- 专业岁运 -->
        <template v-else-if="tab === 'luck'">
          <view class="card">
            <view class="card-head">
              <text class="card-title serif">七柱联排</text>
              <text class="mini muted">{{ selectedLiunian ? `${selectedLiunian.year} ${selectedLiunian.ganzhi}` : '未选流年' }}{{ selectedMonth ? ` · ${selectedMonth.pillar}` : '' }}</text>
            </view>
            <scroll-view scroll-x class="table-scroll">
              <view class="seven">
                <view class="srow head">
                  <text class="scell label"></text>
                  <text v-for="col in seven" :key="col.key" class="scell">{{ col.label }}</text>
                </view>
                <view class="srow">
                  <text class="scell label">十神</text>
                  <text v-for="col in seven" :key="col.key" class="scell">{{ col.shiShen }}</text>
                </view>
                <view class="srow">
                  <text class="scell label">天干</text>
                  <text v-for="col in seven" :key="col.key" class="scell gz stem">{{ col.stem }}</text>
                </view>
                <view class="srow">
                  <text class="scell label">地支</text>
                  <text v-for="col in seven" :key="col.key" class="scell gz branch">{{ col.branch }}</text>
                </view>
                <view class="srow">
                  <text class="scell label">藏干</text>
                  <view v-for="col in seven" :key="col.key" class="scell">
                    <text v-for="h in col.hidden" :key="h.stem" class="hidden-line">{{ h.stem }}·{{ h.shi_shen }}</text>
                  </view>
                </view>
                <view class="srow">
                  <text class="scell label">纳音</text>
                  <text v-for="col in seven" :key="col.key" class="scell">{{ col.nayin }}</text>
                </view>
                <view class="srow">
                  <text class="scell label">神煞</text>
                  <view v-for="col in seven" :key="col.key" class="scell">
                    <template v-if="col.shenSha === null"><text class="muted">—</text></template>
                    <template v-else>
                      <text v-for="name in col.shenSha" :key="name" class="ss-chip tap" @click="shaOpen = name">{{ name }}</text>
                      <text v-if="!col.shenSha.length" class="muted">—</text>
                    </template>
                  </view>
                </view>
              </view>
            </scroll-view>
            <text v-if="selectedMonth" class="mini muted">流月神煞暂显示「—」：未建立流月神煞生产规则前不猜测。</text>
            <text v-if="transitionHits.length" class="warn-box">
              所选流月内含交运节点：{{ transitionHits.join('；') }}。当前重演代表流月月初状态，节点前后需分别查看。
            </text>
          </view>

          <view class="card">
            <text class="card-title serif">第一主功 · 岁运状态重演</text>
            <template v-if="!timingAvailable">
              <text class="muted">{{ judgment?.timing?.note || '当前时间尚未进入大运交运区间。' }}</text>
            </template>
            <template v-else>
              <view v-if="stateReplay?.available" class="replay-origin">
                <text class="serif strong">原局：{{ stateReplay.original?.title || '—' }}</text>
                <text class="mini muted">{{ labelOf(GONG_TYPE_LABELS, stateReplay.original?.type) }} · {{ labelOf(GONG_STATUS_LABELS, stateReplay.original?.status) }}</text>
              </view>
              <view v-if="stateReplay?.available" class="replay-grid">
                <view class="replay-cell" :class="{ engaged: stateReplay.dayun?.engaged }">
                  <text class="mini muted">大运 {{ judgment?.timing?.dayun?.pillar }} {{ judgment?.timing?.dayun?.phase }}</text>
                  <text class="replay-state serif">{{ labelOf(STATE_REPLAY_LABELS, stateReplay.dayun?.state) }}</text>
                </view>
                <view class="replay-cell" :class="{ engaged: stateReplay.liunian?.engaged }">
                  <text class="mini muted">流年 {{ judgment?.timing?.liunian?.year }} {{ judgment?.timing?.liunian?.ganzhi }}</text>
                  <text class="replay-state serif">{{ labelOf(STATE_REPLAY_LABELS, stateReplay.liunian?.state) }}</text>
                </view>
                <view class="replay-cell" :class="{ engaged: stateReplay.liuyue?.engaged }">
                  <text class="mini muted">流月 {{ judgment?.timing?.liuyue?.pillar || '—' }}</text>
                  <text class="replay-state serif">{{ stateReplay.liuyue ? labelOf(STATE_REPLAY_LABELS, stateReplay.liuyue.state) : '—' }}</text>
                </view>
              </view>
              <view class="kv-row">
                <text class="kv-k">阶段门</text>
                <text class="kv-v">{{ labelOf(STAGE_GATE_LABELS, stageGate?.status) }} · {{ stageGate?.note }}</text>
              </view>
              <view class="kv-row">
                <text class="kv-k">当前效应</text>
                <text class="kv-v">{{ labelOf(EFFECT_LABELS, judgment?.timing?.effect) }}</text>
              </view>
              <view v-if="identitySelected.length" class="kv-row">
                <text class="kv-k">岁运身份</text>
                <view class="kv-v">
                  <text v-for="(c, i) in identitySelected.slice(0, 8)" :key="i" class="line-item">
                    [{{ labelOf(LAYER_LABELS, c.layer) }}] {{ labelOf(IDENTITY_TYPE_LABELS, c.type) }}：{{ c.detail }}（{{ c.evidence_grade }}级{{ c.major_eligible ? '' : '·仅候选' }}）
                  </text>
                </view>
              </view>
              <view v-if="rootChanges.length" class="kv-row">
                <text class="kv-k">根气变化</text>
                <view class="kv-v">
                  <text v-for="r in rootChanges" :key="r.stemNodeId" class="line-item">
                    {{ r.stemChar }}：{{ labelOf(CAPACITY_LABELS, r.original_capacity) }} → {{ labelOf(CAPACITY_LABELS, r.current_capacity) }}
                  </text>
                </view>
              </view>
              <view class="kv-row">
                <text class="kv-k">触发依据</text>
                <view class="kv-v">
                  <text v-for="(t, i) in triggers.slice(0, 8)" :key="i" class="line-item">
                    [{{ labelOf(LAYER_LABELS, t.layer) }}] {{ t.detail }}
                  </text>
                  <text v-if="!triggers.length" class="muted">当前时点没有直接应期触发，仅记录结构事实。</text>
                </view>
              </view>
            </template>
            <text class="mini muted">
              State Replay 只重演原局第一主功；candidate 只表示结构已改变，具体吉凶 / 完成度仍需语义仲裁。
            </text>
          </view>
        </template>

        <!-- 盲派判盘 -->
        <template v-else>
          <view v-if="presentation" class="card">
            <text class="card-title serif">第一主功</text>
            <view class="pres-title">
              <text class="serif strong">{{ presentation.title || '未形成标准主线' }}</text>
              <text class="ss-chip">{{ presentation.type_label }}</text>
              <text class="ss-chip" :class="mainline?.status === 'effective' ? 'ok' : 'warn'">{{ presentation.status_label }}</text>
              <text v-if="presentation.gong_level_label" class="ss-chip">{{ presentation.gong_level_label }}</text>
            </view>
            <text class="pres-summary">{{ presentation.summary }}</text>
            <text class="mini muted">
              主体 {{ presentation.actor?.position }} {{ presentation.actor?.label }}
              <template v-if="presentation.bridge"> → 桥接 {{ presentation.bridge.position }} {{ presentation.bridge.label }}</template>
              → 对象 {{ presentation.target?.position }} {{ presentation.target?.label }}
            </text>
            <view class="tag-row">
              <text class="ss-chip">{{ presentation.ownership_label }}</text>
              <text class="ss-chip">{{ presentation.gong_direction_label }}</text>
              <text class="ss-chip">{{ presentation.zheng_fan_label }}</text>
              <text class="ss-chip">{{ presentation.qishi_label }}</text>
            </view>
            <text v-if="presentation.timing_label" class="mini muted">岁运：{{ presentation.timing_label }}</text>
          </view>

          <view class="card">
            <text class="card-title serif">盘面探索</text>
            <text class="mini muted">点击四柱任一字，查看身份 / 宾主 / 根气 / 来源 / 意向 / 关系</text>
            <view class="explore-row">
              <view v-for="pn in pillarNodes" :key="pn.key" class="explore-pillar">
                <text class="mini muted">{{ pn.label }}</text>
                <text
                  class="explore-node stem"
                  :class="[nodeRoles[pn.stemId] || '', { on: selectedNodeId === pn.stemId }]"
                  @click="selectedNodeId = pn.stemId"
                >{{ pn.stem }}</text>
                <text
                  class="explore-node branch"
                  :class="[nodeRoles[pn.branchId] || '', { on: selectedNodeId === pn.branchId }]"
                  @click="selectedNodeId = pn.branchId"
                >{{ pn.branch }}</text>
              </view>
            </view>
            <view v-if="inspector" class="inspector">
              <text class="detail-line"><text class="strong">{{ inspector.title }}</text> · {{ inspector.positionLabel }}</text>
              <view class="inspector-grid">
                <view class="inspector-item"><text class="mini muted">十神</text><text class="mini">{{ inspector.tenGod }}</text></view>
                <view class="inspector-item"><text class="mini muted">宾主</text><text class="mini">{{ inspector.sideLabel }} · {{ inspector.sideReason }}</text></view>
                <view class="inspector-item"><text class="mini muted">根气</text><text class="mini">{{ inspector.rootText }}</text></view>
                <view class="inspector-item"><text class="mini muted">来源</text><text class="mini">{{ inspector.originText }}</text></view>
                <view class="inspector-item"><text class="mini muted">当前意向</text><text class="mini">{{ inspector.intentText }}</text></view>
                <view class="inspector-item"><text class="mini muted">参与关系</text><text class="mini">{{ inspector.relationCount }} 条</text></view>
              </view>
              <view class="tag-row">
                <text v-for="r in inspector.relations" :key="r.relationId" class="ss-chip">{{ r.label }}{{ r.others ? ` · ${r.others}` : '' }}</text>
                <text v-if="!inspector.relations.length" class="mini muted">当前没有进入主图的直接关系。</text>
              </view>
            </view>
          </view>

          <view class="card">
            <view class="card-head">
              <text class="card-title serif">候选做功路径</text>
              <text class="mini muted">{{ paths.length }} 条</text>
            </view>
            <text v-if="!paths.length" class="muted">未形成候选做功路径，已保守降级为象法辅助。</text>
            <view v-for="path in paths" :key="path.id" class="path-item">
              <view class="pres-title">
                <text class="serif strong">{{ path.title }}</text>
                <text class="ss-chip">{{ labelOf(GONG_TYPE_LABELS, path.type) }}</text>
                <text class="ss-chip" :class="path.status === 'effective' ? 'ok' : 'warn'">{{ labelOf(GONG_STATUS_LABELS, path.status) }}</text>
                <text class="ss-chip">{{ path.gong_level || '—' }}</text>
                <text class="ss-chip">{{ labelOf(OWNERSHIP_LABELS, path.ownership?.result) }}</text>
                <text class="ss-chip">{{ labelOf(GONG_DIRECTION_LABELS, path.gongDirection) }}</text>
                <text class="ss-chip">{{ labelOf(ZHENG_FAN_LABELS, path.zhengFan) }}</text>
              </view>
              <text class="mini muted">
                主体：{{ (path.actorNodes || []).map((id: string) => nodeLabel(facts, id)).join('、') || '—' }}
                → 对象：{{ (path.targetNodes || []).map((id: string) => nodeLabel(facts, id)).join('、') || '—' }}
              </text>
              <text v-if="path.rawReason" class="mini muted">依据：{{ path.rawReason }}</text>
              <text v-if="(path.ownership?.reasonChain || []).length" class="mini muted">
                归属：{{ path.ownership.reasonChain.join('；') }}
              </text>
            </view>
          </view>

          <view class="card">
            <text class="card-title serif">根气分层</text>
            <view v-for="root in roots" :key="root.stemNodeId" class="root-item">
              <text class="detail-line">
                <text class="strong">{{ nodeLabel(facts, root.stemNodeId) }}</text>
                ：{{ labelOf(CAPACITY_LABELS, root.capacity_status) }} · {{ labelOf(ROOT_STATUS_LABELS, root.status) }}
              </text>
              <text v-for="(s, i) in root.root_strata" :key="i" class="mini muted">· {{ s.detail }}</text>
              <text v-if="!root.root_strata.length" class="mini muted">无根气</text>
            </view>
          </view>

          <view class="card">
            <text class="card-title serif">宾主 · 气势</text>
            <text v-if="qishi?.dominant" class="mini muted">
              气势：{{ (qishi.dominant.elements || []).join('、') }} → 目标五行 {{ qishi.dominant.targetElement || '—' }}（{{ qishi.dominant.confidence }}）
            </text>
            <view class="guest-row">
              <text v-for="n in guestNodes" :key="n.nodeId" class="ss-chip">
                {{ nodeLabel(facts, n.nodeId) }} · {{ n.side === 'host' ? '主' : n.side === 'guest' ? '宾' : '混' }} {{ n.hostWeight }}
              </text>
            </view>
          </view>

          <view v-if="warnings.length" class="card">
            <text class="card-title serif">边界提示</text>
            <text v-for="(w, i) in warnings" :key="i" class="mini muted line-item">· {{ w }}</text>
          </view>
        </template>

        <text class="footer-note">
          排盘 / 神煞 / 盲派做功判盘核心移植自 ZHENYI-ORG/Zhenyi-bazi（MIT License）。
          命理内容仅作传统文化参考，不构成医疗、投资、法律、婚姻或任何决策建议。
        </text>
      </template>
    </view>

    <view v-if="shaOpen && shaData" class="sha-mask" @click.self="shaOpen = ''">
      <view class="sha-sheet">
        <view class="sha-head">
          <text class="serif strong">{{ shaOpen }}</text>
          <text class="sha-close" @click="shaOpen = ''">关闭 ×</text>
        </view>
        <view class="sha-section"><text class="sha-title">一句话取象</text><text class="mini">{{ shaData.summary }}</text></view>
        <view class="sha-section"><text class="sha-title">传统提示</text><text class="mini">{{ shaData.traditional }}</text></view>
        <view class="sha-section"><text class="sha-title">查法</text><text class="mini">{{ shaData.method }}</text><text class="ss-chip">{{ shaData.rule }}</text></view>
        <view class="sha-section"><text class="sha-title">怎么看</text><text class="mini">{{ shaData.detail }}</text></view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 60rpx;
}

.shell {
  max-width: 1040rpx;
  margin: 0 auto;
  padding: 0 var(--page-padding);
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.card {
  background: var(--surface);
  border-radius: var(--radius-lg);
  border: 1rpx solid var(--line);
  padding: 28rpx;
  display: flex;
  flex-direction: column;
  gap: 14rpx;
  box-shadow: var(--shadow-card);
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}

.card-title {
  font-size: 32rpx;
  color: var(--ink);
}

.mode-switch {
  display: flex;
  gap: 8rpx;
}

.mode-chip {
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  border: 1rpx solid var(--line-strong);
  color: var(--ink-3);
  font-size: 24rpx;
}

.mode-chip.on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.row {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8rpx;
}

.row.two {
  flex-direction: row;
  align-items: flex-start;
  gap: 16rpx;
}

.half {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.label {
  font-size: 24rpx;
  color: var(--ink-3);
}

.hint {
  font-size: 22rpx;
  color: var(--muted);
}

.input,
.picker {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  text-align: left;
  min-height: 72rpx;
  padding: 14rpx 18rpx;
  border-radius: var(--radius);
  border: 1rpx solid var(--line-strong);
  background: #fffefb;
  font-size: 28rpx;
  color: var(--ink);
  display: flex;
  align-items: center;
}

.seg {
  display: flex;
  gap: 8rpx;
}

.seg-item {
  flex: 1;
  text-align: center;
  padding: 12rpx 0;
  border-radius: var(--radius);
  border: 1rpx solid var(--line-strong);
  background: #fffefb;
  font-size: 26rpx;
  color: var(--ink-3);
}

.seg-item.on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.switch-row {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.label {
  display: block;
  text-align: left;
}

.switch-text {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  flex: 1;
}

.primary-btn {
  width: 100%;
  margin-top: 8rpx;
  background: var(--accent);
  color: #fff8ee;
  border-radius: 999rpx;
  font-size: 30rpx;
  padding: 16rpx 0;
  border: none;
}

.primary-btn::after {
  border: none;
}

.error-text {
  color: var(--danger);
  font-size: 24rpx;
}

.muted {
  color: var(--muted);
}

.mini {
  font-size: 22rpx;
  line-height: 1.6;
}

.strong {
  font-weight: 600;
}

.summary-card {
  gap: 10rpx;
}

.pillars-big {
  display: flex;
  gap: 12rpx;
}

.pillar-big {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 12rpx 4rpx;
  border: 1rpx solid var(--line);
  border-radius: var(--radius);
  background: #fffefb;
}

.pillar-big .god {
  color: var(--ink-3);
}

.gz {
  font-family: var(--serif);
  font-size: 44rpx;
  line-height: 1.25;
}

.gz.stem {
  color: var(--ink);
}

.gz.branch {
  color: var(--jade);
}

.meta {
  font-size: 24rpx;
  color: var(--ink-3);
  line-height: 1.6;
}

.wx-bars {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
  margin: 6rpx 0;
}

.wx-row {
  display: flex;
  align-items: center;
  gap: 10rpx;
  font-size: 22rpx;
}

.wx-el {
  width: 32rpx;
  color: var(--ink-3);
}

.wx-track {
  flex: 1;
  height: 12rpx;
  border-radius: 6rpx;
  background: rgba(28, 26, 23, 0.08);
  overflow: hidden;
}

.wx-fill {
  height: 100%;
  background: var(--jade);
  border-radius: 6rpx;
}

.wx-val {
  width: 64rpx;
  text-align: right;
  color: var(--muted);
}

.tabs {
  display: flex;
  gap: 10rpx;
}

.tab {
  flex: 1;
  text-align: center;
  padding: 14rpx 0;
  border-radius: 999rpx;
  border: 1rpx solid var(--line-strong);
  background: var(--surface);
  color: var(--ink-3);
  font-size: 26rpx;
}

.tab.on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.table-scroll {
  width: 100%;
  white-space: nowrap;
}

.ptable {
  min-width: 640rpx;
}

.prow,
.srow {
  display: flex;
  align-items: flex-start;
  border-bottom: 1rpx dashed var(--line);
  padding: 8rpx 0;
}

.prow.head,
.srow.head {
  color: var(--muted);
  font-size: 24rpx;
}

.pcell,
.scell {
  flex: 1;
  min-width: 130rpx;
  text-align: center;
  font-size: 24rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.6;
  word-break: break-all;
}

.pcell.label,
.scell.label {
  flex: 0 0 84rpx;
  min-width: 84rpx;
  text-align: left;
  color: var(--muted);
  font-size: 22rpx;
}

.pcell.gz {
  font-size: 40rpx;
}

.scell.gz {
  font-size: 34rpx;
}

.seven {
  min-width: 880rpx;
}

.hidden-line {
  font-size: 20rpx;
  color: var(--ink-3);
  line-height: 1.5;
}

.ss-chip {
  display: inline-block;
  margin: 2rpx 4rpx 2rpx 0;
  padding: 2rpx 10rpx;
  border-radius: 999rpx;
  border: 1rpx solid var(--line-strong);
  font-size: 20rpx;
  color: var(--ink-3);
}

.ss-chip.ok {
  border-color: var(--jade);
  color: var(--jade);
  background: var(--jade-soft);
}

.ss-chip.warn {
  border-color: var(--gold);
  color: var(--gold);
  background: var(--gold-soft);
}

.kv-row {
  display: flex;
  gap: 16rpx;
  padding: 6rpx 0;
  border-bottom: 1rpx dashed var(--line);
}

.kv-k {
  flex: 0 0 120rpx;
  font-size: 24rpx;
  color: var(--muted);
}

.kv-v {
  flex: 1;
  font-size: 24rpx;
  color: var(--ink-2);
  line-height: 1.6;
  word-break: break-word;
}

.luck-scroll {
  width: 100%;
  white-space: nowrap;
}

.luck-row {
  display: flex;
  gap: 10rpx;
}

.luck-cell,
.grid-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2rpx;
  padding: 12rpx 10rpx;
  border-radius: var(--radius);
  border: 1rpx solid var(--line);
  background: #fffefb;
}

.luck-cell {
  min-width: 120rpx;
}

.grid-5 {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8rpx;
}

.grid-4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8rpx;
}

.luck-cell.on,
.grid-cell.on {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.grid-cell.transition {
  border-style: dashed;
}

.luck-gz {
  font-size: 32rpx;
  color: var(--ink);
}

.detail-box {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  padding-top: 10rpx;
  border-top: 1rpx dashed var(--line);
}

.detail-line {
  font-size: 24rpx;
  color: var(--ink-2);
  line-height: 1.6;
}

.warn-box {
  font-size: 24rpx;
  color: var(--gold);
  background: var(--gold-soft);
  border-radius: var(--radius);
  padding: 12rpx 16rpx;
  line-height: 1.6;
}

.replay-origin {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.replay-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10rpx;
}

.replay-cell {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  padding: 12rpx;
  border-radius: var(--radius);
  border: 1rpx solid var(--line);
  background: #fffefb;
}

.replay-cell.engaged {
  border-color: rgba(45, 90, 74, 0.5);
  background: var(--jade-soft);
}

.replay-state {
  font-size: 26rpx;
  color: var(--ink);
}

.pres-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8rpx;
}

.pres-summary {
  font-size: 26rpx;
  color: var(--ink-2);
  line-height: 1.6;
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6rpx;
}

.path-item,
.root-item {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
  padding: 12rpx 0;
  border-bottom: 1rpx dashed var(--line);
}

.path-item:last-child,
.root-item:last-child {
  border-bottom: none;
}

.guest-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6rpx;
}

.line-item {
  display: block;
  font-size: 24rpx;
  line-height: 1.6;
  color: var(--ink-2);
}

.footer-note {
  font-size: 22rpx;
  color: var(--muted);
  line-height: 1.6;
  padding: 10rpx 4rpx;
}

.region-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8rpx;
}

.picker.small {
  padding: 12rpx 8rpx;
  font-size: 22rpx;
  min-height: 60rpx;
  justify-content: center;
}

.btn-row {
  display: flex;
  gap: 12rpx;
  align-items: stretch;
}

.btn-row .primary-btn {
  flex: 1;
}

.ghost-btn {
  background: var(--surface);
  color: var(--accent);
  border: 1rpx solid var(--accent);
  border-radius: 999rpx;
  font-size: 26rpx;
  padding: 0 28rpx;
  line-height: 1.4;
}

.ghost-btn::after {
  border: none;
}

.preview-card {
  border-color: var(--line-gold);
  background: linear-gradient(180deg, rgba(160, 128, 72, 0.07), transparent);
}

.preview-opening {
  font-size: 26rpx;
  color: var(--ink);
  line-height: 1.7;
  font-family: var(--serif);
}

.preview-visible {
  font-size: 24rpx;
  color: var(--ink-2);
  line-height: 1.7;
}

.hint-lines {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  padding-top: 10rpx;
  border-top: 1rpx dashed var(--line);
}

.ss-chip.tap {
  border-color: var(--line-gold);
  color: var(--accent);
}

.explore-row {
  display: flex;
  gap: 12rpx;
}

.explore-pillar {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
  padding: 10rpx 4rpx;
  border: 1rpx solid var(--line);
  border-radius: var(--radius);
  background: #fffefb;
}

.explore-node {
  width: 68rpx;
  height: 68rpx;
  line-height: 68rpx;
  text-align: center;
  border-radius: 14rpx;
  border: 1rpx solid var(--line);
  font-family: var(--serif);
  font-size: 38rpx;
}

.explore-node.stem {
  color: var(--ink);
}

.explore-node.branch {
  color: var(--jade);
}

.explore-node.actor {
  border-color: var(--gold);
  background: var(--gold-soft);
}

.explore-node.target {
  border-color: var(--line-strong);
  background: var(--surface-2);
}

.explore-node.both {
  border-color: var(--danger);
  background: var(--danger-soft);
}

.explore-node.on {
  border-color: var(--accent);
  box-shadow: 0 0 0 4rpx var(--accent-soft);
}

.inspector {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding-top: 12rpx;
  border-top: 1rpx dashed var(--line);
}

.inspector-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8rpx;
}

.inspector-item {
  display: flex;
  flex-direction: column;
  gap: 2rpx;
  padding: 8rpx 12rpx;
  border: 1rpx solid var(--line);
  border-radius: var(--radius-sm);
  background: #fffefb;
}

.sha-mask {
  position: fixed;
  inset: 0;
  z-index: 99;
  background: rgba(28, 26, 23, 0.4);
  display: flex;
  align-items: flex-end;
}

.sha-sheet {
  width: 100%;
  max-height: 78vh;
  overflow-y: auto;
  background: var(--surface);
  border-radius: 28rpx 28rpx 0 0;
  padding: 28rpx 32rpx calc(36rpx + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 14rpx;
}

.sha-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sha-head .strong {
  font-size: 34rpx;
}

.sha-close {
  color: var(--muted);
  font-size: 24rpx;
}

.sha-section {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.sha-title {
  font-size: 22rpx;
  color: var(--gold);
  font-weight: 600;
  letter-spacing: 0.06em;
}

.koujing-note {
  display: block;
  margin-top: 10rpx;
  line-height: 1.6;
}

.latezi-note {
  line-height: 1.6;
}

.latezi-row {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  padding: 12rpx 14rpx;
  border: 1rpx solid var(--line);
  border-radius: var(--radius);
  background: #fffefb;
}

.latezi-row.current {
  border-color: rgba(45, 90, 74, 0.45);
  background: var(--jade-soft);
}

.latezi-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10rpx;
}

.latezi-gz {
  font-size: 30rpx;
  color: var(--jade);
  white-space: nowrap;
}
</style>
