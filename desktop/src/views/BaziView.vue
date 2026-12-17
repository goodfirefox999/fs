<script setup lang="ts">
/**
 * 八字工作台（吸收自 ZHENYI-ORG/Zhenyi-bazi 的核心能力 + 专业岁运信息架构）。
 *
 * 信息层级（与上游 v2.0 一致）：
 *   原局第一主功 → 大运定阶段 → 流年取应期 → 流月作定位
 * 交互要点：
 *   - 四柱 / 大运 / 流年 / 流月 三级联动，七柱联排；
 *   - 选历史或未来流年 / 流月时，以该节令起点 + 2 分钟重跑判盘引擎，禁止拿「今天」冒充；
 *   - 流月内若含交运节点，明确提示月初状态与节点后不同；
 *   - 键盘 ← → 切换流年（专业岁运页）。
 */
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import {
  analyzeBazi,
  buildBaziFlowMonths,
  buildBaziPreview,
  buildNodeInspector,
  computeBazi,
  coordText,
  getAreas,
  getCities,
  getProvinces,
  pillarNodeRoles,
  relationHints,
  resolveRegion,
  shenshaInfo,
  type BaziChart,
  type BaziFlowMonth,
} from '@core/bazi'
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
  RELATION_LABELS,
  ROOT_STATUS_LABELS,
  STAGE_GATE_LABELS,
  STAGE_STRENGTH_LABELS,
  STATE_REPLAY_LABELS,
  STRATUM_KIND_LABELS,
  TIMEZONE_PRESETS,
  TOMB_STATUS_LABELS,
  ZHENG_FAN_LABELS,
  chartHeader,
  currentDayunIndex,
  dayunIndexForYear,
  formToInput,
  monthHasTransition,
  nodeLabel,
  pillarColumns,
  relationNodesText,
  sevenColumns,
  timelineNow,
  wuxingBars,
  type BaziForm,
} from '../bazi/model'
import { BAZI_KOUJING_CONTRAST_NOTE } from '@core/koujing/copy'
import { compareLateZiPillars } from '@core/koujing/lateZiCompare'
import { renderBaziReportHtml } from '../report/bazi'
import { formatSavedAt, loadSavedProfiles, removeProfile, saveProfile, type SavedBaziProfile } from '../bazi/saved'

const form = reactive<BaziForm>({ ...DEFAULT_BAZI_FORM })
const chart = ref<BaziChart | null>(null)
const error = ref('')
const tab = ref<'chart' | 'luck' | 'judge'>('chart')
const selectedDayunIndex = ref(-1)
const selectedYear = ref<number | null>(null)
const flowMonths = ref<BaziFlowMonth[]>([])
const selectedMonthIndex = ref<number | null>(null)
const exportMessage = ref('')
const exporting = ref(false)
/** 神煞说明弹层（当前查看的神煞名） */
const shaOpen = ref('')
/** 盘面探索：当前选中的四柱节点 id（original.day.stem 等） */
const selectedNodeId = ref('')

const provinces = getProvinces()
const cities = computed(() => getCities(form.provinceCode))
const areas = computed(() => getAreas(form.provinceCode, form.cityCode))
const resolvedRegion = computed(() => resolveRegion(form.provinceCode, form.cityCode, form.areaCode))
const coordLine = computed(() => {
  const lng = Number(form.longitude)
  if (form.longitude.trim() === '' || !Number.isFinite(lng)) return ''
  return coordText(lng, resolvedRegion.value?.latitude ?? null, form.timezoneId, resolvedRegion.value?.quality)
})
const preview = computed(() => (chart.value ? buildBaziPreview(chart.value) : null))
const hints = computed(() => relationHints(judgment.value))
const nodeRoles = computed(() => pillarNodeRoles(judgment.value))
const inspector = computed(() =>
  selectedNodeId.value ? buildNodeInspector(judgment.value, selectedNodeId.value) : null,
)
const shaData = computed(() => (shaOpen.value ? shenshaInfo(shaOpen.value) : null))
const savedProfiles = ref<SavedBaziProfile[]>(loadSavedProfiles())
const savedMessage = ref('')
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

function saveCurrentProfile() {
  const current = chart.value
  if (!current) return
  const pillars = (['year', 'month', 'day', 'hour'] as const)
    .map((k) => current.bazi[`${k}_pillar`].heavenly_stem + current.bazi[`${k}_pillar`].earthly_branch)
    .join(' ')
  const summary = [current.solar_date || '', pillars].filter(Boolean).join(' · ')
  savedProfiles.value = saveProfile(form, summary)
  savedMessage.value = '已保存到本机最近命盘'
}

function loadProfile(entry: SavedBaziProfile) {
  Object.assign(form, { ...DEFAULT_BAZI_FORM }, entry.form)
  savedMessage.value = `已载入「${entry.name}」`
  run()
}

function deleteProfile(id: string) {
  savedProfiles.value = removeProfile(id)
}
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

const dayunList = computed<any[]>(() => chart.value?.da_yun || [])
const selectedDayun = computed<any | null>(
  () => dayunList.value[selectedDayunIndex.value] || null,
)
const liunianList = computed<any[]>(() => selectedDayun.value?.liu_nian || [])
const selectedLiunian = computed<any | null>(
  () => liunianList.value.find((x) => Number(x.year) === selectedYear.value) || null,
)
const selectedMonth = computed<BaziFlowMonth | null>(
  () => (selectedMonthIndex.value === null ? null : flowMonths.value[selectedMonthIndex.value] || null),
)

/** 判盘：选了流年 / 流月就按对应节令起点重算 State Replay；未选时用排盘时的结果。 */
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
const rulesRows = computed<Array<[string, string]>>(() => {
  const rules = chart.value?.paipan_rules || {}
  return Object.entries(rules)
    .filter(([, v]) => v !== undefined && v !== null && String(v) !== '')
    .map(([k, v]) => [k, String(v)])
})

const seven = computed(() =>
  chart.value
    ? sevenColumns(chart.value, selectedDayun.value, selectedLiunian.value, selectedMonth.value)
    : [],
)

const transitionHits = computed(() => monthHasTransition(selectedDayun.value, selectedMonth.value))

const stateReplay = computed<any>(() => judgment.value?.timing?.state_replay || null)
const timingAvailable = computed(() => Boolean(judgment.value?.timing?.available))
const stageGate = computed<any>(() => judgment.value?.timing?.stage_gate || null)
const identitySelected = computed<any[]>(() => {
  const list = judgment.value?.timing?.identity_resolutions || []
  return list.flatMap((x: any) =>
    (x.selected || []).map((c: any) => ({ layer: x.layer, ...c })),
  )
})
const rootChanges = computed<any[]>(() =>
  (judgment.value?.timing?.root_state_snapshot?.states || []).filter((x: any) => x.changed),
)
const tombStates = computed<any[]>(() => [
  ...(judgment.value?.timing?.tomb_state_snapshot?.states || []),
  ...(judgment.value?.timing?.tomb_state_snapshot?.store_actions || []),
])
const fanKe = computed<any>(() => judgment.value?.timing?.fan_ke_wei_zhu || null)
const formations = computed<any[]>(() => {
  const snapshots = judgment.value?.timing?.composite_state?.snapshots || []
  const out: any[] = []
  for (const snap of snapshots) {
    for (const f of snap.formations || []) {
      if (!out.some((x) => x.signature === f.signature)) out.push({ stage: snap.stage, ...f })
    }
  }
  return out
})
const triggers = computed<any[]>(() => judgment.value?.timing?.triggers || [])
const paths = computed<any[]>(() => judgment.value?.gong_paths || [])
const facts = computed<any>(() => judgment.value?.facts || { nodes: [] })
const warnings = computed<string[]>(() => judgment.value?.warnings || [])
const presentation = computed<any>(() => judgment.value?.presentation || null)
const mainline = computed<any>(() => judgment.value?.mainline?.primary || null)

const guestNodes = computed<any[]>(() => {
  const states = judgment.value?.guest_host?.nodeStates || {}
  return Object.values(states).sort((a: any, b: any) => (b.hostWeight || 0) - (a.hostWeight || 0))
})
const qishi = computed<any>(() => judgment.value?.qishi || null)
const intents = computed<any[]>(() => judgment.value?.intents || [])
const evidence = computed<any[]>(() => judgment.value?.evidence || [])
const relations = computed<any[]>(() => judgment.value?.relations || [])

function loadMonths(year: number) {
  const current = chart.value
  if (!current) {
    flowMonths.value = []
    return
  }
  try {
    flowMonths.value = buildBaziFlowMonths(year, current.day_master?.stem || '甲')
  } catch {
    flowMonths.value = []
  }
}

/** 默认定位到「当前真实时间」所在大运 / 流年 / 流月；找不到就落到第一步大运的首个流年。 */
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
  // 当前流月与所选流年一致时，默认选中当前流月，直接看到完整 State Replay
  const liuyuePillar = timing?.liuyue?.pillar
  if (match && liuyuePillar) {
    const idx = flowMonths.value.findIndex((m) => m.pillar === liuyuePillar)
    if (idx >= 0) selectedMonthIndex.value = idx
  }
}

function run() {
  error.value = ''
  exportMessage.value = ''
  const res = computeBazi(formToInput(form))
  if (!res.ok) {
    error.value = res.message
    chart.value = null
    return
  }
  chart.value = res.data
  shaOpen.value = ''
  initSelection()
  selectedNodeId.value = res.data.blind_judgment?.mainline?.primary?.actorNodes?.[0] || ''
}

/** 选中出生地三级后回填经度与时区（仍可手动改经度覆盖）。 */
function applyRegion() {
  const resolved = resolvedRegion.value
  if (!resolved) return
  form.longitude = String(resolved.longitude)
  form.timezoneId = 'Asia/Shanghai'
}

function onProvinceChange() {
  form.cityCode = ''
  form.areaCode = ''
}

function onCityChange() {
  form.areaCode = ''
}

function openShensha(name: string) {
  shaOpen.value = name
}

function closeShensha() {
  shaOpen.value = ''
}

function selectNode(id: string) {
  selectedNodeId.value = id
}

/** 即时排盘：把日期 / 时间填成当前时刻（公历）再排盘。 */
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

function selectMonth(index: number) {
  selectedMonthIndex.value = index
}

function switchYear(step: number) {
  const years = liunianList.value
  if (!years.length) return
  const currentIdx = years.findIndex((x) => Number(x.year) === selectedYear.value)
  const nextIdx = Math.min(years.length - 1, Math.max(0, currentIdx + step))
  if (nextIdx !== currentIdx) selectLiunian(Number(years[nextIdx].year))
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && shaOpen.value) {
    closeShensha()
    return
  }
  if (!chart.value || tab.value !== 'luck') return
  const target = event.target as HTMLElement | null
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    switchYear(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    switchYear(1)
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  run()
})
onUnmounted(() => window.removeEventListener('keydown', onKeydown))

async function exportReport() {
  const current = chart.value
  if (!current) return
  const bridge = window.desktop
  if (!bridge?.exportReport) {
    exportMessage.value = '浏览器预览模式不支持导出，请用桌面端'
    return
  }
  exporting.value = true
  exportMessage.value = ''
  try {
    const html = renderBaziReportHtml(current, {
      generatedAt: new Date().toLocaleString('zh-CN'),
      dayun: selectedDayun.value,
      liunian: selectedLiunian.value,
      month: selectedMonth.value,
      judgment: judgment.value,
    })
    const name = form.name.trim() || '命主'
    const res = await bridge.exportReport({
      html,
      suggestedName: `八字命盘-${name}-${current.solar_date || current.bazi.year_pillar.heavenly_stem + current.bazi.year_pillar.earthly_branch}.html`,
    })
    exportMessage.value = res.ok ? `已导出到 ${res.file}` : '已取消导出'
  } catch (e) {
    exportMessage.value = `导出失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    exporting.value = false
  }
}

function gongTypeLabel(type: string) {
  return GONG_TYPE_LABELS[type] || type || '—'
}
function gongStatusLabel(status: string) {
  return GONG_STATUS_LABELS[status] || status || '—'
}
function ownershipLabel(v: string) {
  return OWNERSHIP_LABELS[v] || v || '—'
}
function directionLabel(v: string) {
  return GONG_DIRECTION_LABELS[v] || v || '—'
}
function zhengFanLabel(v: string) {
  return ZHENG_FAN_LABELS[v] || v || '—'
}
function stateLabel(v: string) {
  return STATE_REPLAY_LABELS[v] || v || '—'
}
function stageGateLabel(v: string) {
  return STAGE_GATE_LABELS[v] || v || '—'
}
function stageStrengthLabel(v: string) {
  return STAGE_STRENGTH_LABELS[v] || v || '—'
}
function identityTypeLabel(v: string) {
  return IDENTITY_TYPE_LABELS[v] || v || '—'
}
function layerLabel(v: string) {
  return LAYER_LABELS[v] || v || ''
}
function relationLabel(v: string) {
  return RELATION_LABELS[v] || v || '—'
}
function capacityLabel(v: string) {
  return CAPACITY_LABELS[v] || v || '—'
}
function rootStatusLabel(v: string) {
  return ROOT_STATUS_LABELS[v] || v || '—'
}
function stratumLabel(v: string) {
  return STRATUM_KIND_LABELS[v] || v || '—'
}
function tombStatusLabel(v: string) {
  return TOMB_STATUS_LABELS[v] || v || '—'
}
function effectLabel(v: string) {
  return EFFECT_LABELS[v] || v || '—'
}
</script>

<template>
  <section class="bazi">
    <header class="bar">
      <div class="left">
        <span class="serif title">八字</span>
        <span class="chip">盲派排盘</span>
        <span v-if="chart" class="chip">
          {{ form.name.trim() || '命主' }} · {{ form.gender === 'male' ? '男' : '女' }}
        </span>
        <span v-if="chart" class="chip">{{ form.gender === 'male' ? '乾造' : '坤造' }}</span>
        <span v-if="chart?.day_master" class="chip">
          日主 {{ chart.day_master.stem }}{{ chart.day_master.element }}
        </span>
        <span v-if="chart?.animal" class="chip">{{ chart.animal }}</span>
      </div>
      <div class="right">
        <button v-if="chart" class="export-btn" :disabled="exporting" @click="exportReport">
          {{ exporting ? '导出中…' : '导出命盘报告' }}
        </button>
      </div>
    </header>
    <p v-if="exportMessage" class="export-msg">{{ exportMessage }}</p>

    <div class="cols">
      <!-- 左栏：输入 -->
      <aside class="col left scroll">
        <section class="card">
          <div class="card-title">
            <span>排盘输入</span>
            <span class="muted small">0 点换日 · 立春分年</span>
          </div>

          <div class="mode-switch">
            <button class="chip" :class="{ on: form.mode === 'datetime' }" @click="form.mode = 'datetime'">
              出生时间
            </button>
            <button class="chip" :class="{ on: form.mode === 'pillars' }" @click="form.mode = 'pillars'">
              四柱直排
            </button>
          </div>

          <label class="field">
            <span class="field-label">姓名（可选）</span>
            <input v-model="form.name" class="input" type="text" placeholder="命主 / 命例名称" />
          </label>

          <div class="row-2">
            <label class="field">
              <span class="field-label">性别</span>
              <select v-model="form.gender" class="select">
                <option value="male">男</option>
                <option value="female">女</option>
              </select>
            </label>
            <template v-if="form.mode === 'datetime'">
              <label class="field">
                <span class="field-label">历法</span>
                <select v-model="form.calendar" class="select">
                  <option value="solar">公历</option>
                  <option value="lunar">农历</option>
                </select>
              </label>
            </template>
          </div>

          <template v-if="form.mode === 'datetime'">
            <div class="row-2">
              <label class="field">
                <span class="field-label">{{ form.calendar === 'lunar' ? '农历日期' : '公历日期' }}</span>
                <input v-model="form.date" class="input" type="date" />
              </label>
              <label class="field">
                <span class="field-label">出生时间</span>
                <input v-model="form.time" class="input" type="time" />
              </label>
            </div>
            <label v-if="form.calendar === 'lunar'" class="switch">
              <input v-model="form.isLeap" type="checkbox" />
              <span>闰月</span>
            </label>

            <div class="field">
              <span class="field-label">出生地（省 / 市 / 区县，选中后自动回填经度）</span>
              <div class="region-grid">
                <select v-model="form.provinceCode" class="select" @change="onProvinceChange">
                  <option value="">省份</option>
                  <option v-for="p in provinces" :key="p.c" :value="p.c">{{ p.n }}</option>
                </select>
                <select v-model="form.cityCode" class="select" :disabled="!cities.length" @change="onCityChange">
                  <option value="">城市</option>
                  <option v-for="c in cities" :key="c.c" :value="c.c">{{ c.n }}</option>
                </select>
                <select v-model="form.areaCode" class="select" :disabled="!areas.length" @change="applyRegion">
                  <option value="">区县</option>
                  <option v-for="a in areas" :key="a.c" :value="a.c">{{ a.n }}</option>
                </select>
              </div>
              <p v-if="resolvedRegion" class="muted small">
                {{ resolvedRegion.label }} · 东经 {{ resolvedRegion.longitude }} ·
                {{ resolvedRegion.quality === 'code-fallback' ? '坐标为行政区中心估算' : '区县代表坐标' }}
              </p>
            </div>
            <div class="row-2">
              <label class="field">
                <span class="field-label">出生地经度（东经为正，西经为负）</span>
                <input v-model="form.longitude" class="input" type="number" step="0.0001" min="-180" max="180" />
              </label>
              <label class="field">
                <span class="field-label">时区</span>
                <select v-model="form.timezoneId" class="select">
                  <option v-for="tz in TIMEZONE_PRESETS" :key="tz.id" :value="tz.id">{{ tz.label }}</option>
                </select>
              </label>
            </div>
            <p v-if="coordLine" class="muted small coord-line">{{ coordLine }}</p>

            <label class="switch">
              <input v-model="form.useTrueSolarTime" type="checkbox" />
              <span>使用真太阳时（经度差 + 均时差；关闭则按民用时间直接排盘，可不填经度）</span>
            </label>
          </template>

          <template v-else>
            <div class="row-2">
              <label class="field">
                <span class="field-label">年柱</span>
                <select v-model="form.pYear" class="select">
                  <option v-for="gz in JIAZI_OPTIONS" :key="gz" :value="gz">{{ gz }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field-label">月柱</span>
                <select v-model="form.pMonth" class="select">
                  <option v-for="gz in JIAZI_OPTIONS" :key="gz" :value="gz">{{ gz }}</option>
                </select>
              </label>
            </div>
            <div class="row-2">
              <label class="field">
                <span class="field-label">日柱</span>
                <select v-model="form.pDay" class="select">
                  <option v-for="gz in JIAZI_OPTIONS" :key="gz" :value="gz">{{ gz }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field-label">时柱</span>
                <select v-model="form.pHour" class="select">
                  <option v-for="gz in JIAZI_OPTIONS" :key="gz" :value="gz">{{ gz }}</option>
                </select>
              </label>
            </div>
            <div class="row-2">
              <label class="field">
                <span class="field-label">出生年份（可选，1600–2200）</span>
                <input v-model="form.birthYear" class="input" type="number" min="1600" max="2200" placeholder="如 1990" />
              </label>
              <label class="field">
                <span class="field-label">起运虚岁（可选，1–10）</span>
                <input v-model="form.qiyunYear" class="input" type="number" min="1" max="10" placeholder="盲派虚岁" />
              </label>
            </div>
            <label class="field">
              <span class="field-label">起运月（可选，0–11）</span>
              <input v-model="form.qiyunMonth" class="input" type="number" min="0" max="11" placeholder="手动补充" />
            </label>
            <p class="tip">四柱直排会校验五虎遁 / 五鼠遁（子时兼容夜子时）；不填出生年份则不虚构大运与流年。</p>
          </template>

          <div class="run-row">
            <button class="btn primary run-btn" @click="run">排 盘</button>
            <button v-if="form.mode === 'datetime'" class="btn run-now" @click="fillNow">即时排盘</button>
          </div>
          <p v-if="error" class="alert bad">{{ error }}</p>
        </section>

        <section class="card">
          <div class="card-title">
            <span>最近命盘</span>
            <button class="linkbtn" :disabled="!chart" @click="saveCurrentProfile">保存当前命盘</button>
          </div>
          <p v-if="savedMessage" class="muted small">{{ savedMessage }}</p>
          <p v-if="!savedProfiles.length" class="muted small">保存后只存在本机浏览器，可随时载入再排。</p>
          <ul class="saved-list">
            <li v-for="entry in savedProfiles" :key="entry.id">
              <button class="saved-row" @click="loadProfile(entry)">
                <b>{{ entry.name }}</b>
                <span class="muted small">{{ entry.summary }}</span>
                <span class="muted small">{{ formatSavedAt(entry.savedAt) }}</span>
              </button>
              <button class="linkbtn del" @click="deleteProfile(entry.id)">删</button>
            </li>
          </ul>
        </section>

        <section v-if="chart" class="card">
          <div class="card-title"><span>本盘口径</span></div>
          <table class="kv">
            <tbody>
              <tr v-for="[key, value] in rulesRows" :key="key">
                <th>{{ key }}</th>
                <td>{{ value }}</td>
              </tr>
            </tbody>
          </table>
          <p class="tip koujing-contrast">{{ BAZI_KOUJING_CONTRAST_NOTE }}</p>
          <p class="tip">
            真太阳时默认开启；关闭后按输入民用时间直接排盘（time_basis = civil）。
            交运只给「某日某时辰」的双时辰窗口，不伪造分钟级古法时刻。
          </p>
        </section>

        <section class="card latezi-card">
          <div class="card-title">
            <span>晚子时对照</span>
            <span class="muted small">择日 vs 八字</span>
          </div>
          <div class="row-2">
            <label class="field">
              <span class="field-label">日期</span>
              <input v-model="lateZiDate" class="input" type="date" />
            </label>
            <label class="field">
              <span class="field-label">钟表时刻</span>
              <input v-model="lateZiTime" class="input" type="time" />
            </label>
          </div>
          <p v-if="lateZiCompare.error" class="alert bad">{{ lateZiCompare.error }}</p>
          <template v-else-if="lateZiCompare.result">
            <p class="muted small latezi-note">{{ lateZiCompare.result.note }}</p>
            <div
              v-for="row in lateZiCompare.result.rows"
              :key="row.id"
              class="latezi-row"
              :class="{ current: row.inUse }"
            >
              <div class="latezi-head">
                <b>{{ row.label }}</b>
                <span class="serif latezi-gz">{{ row.dayPillar }}日 · {{ row.hourPillar }}时</span>
              </div>
              <p class="muted small latezi-rule">{{ row.rule }}</p>
              <div class="latezi-tags">
                <span v-for="u in row.usedBy" :key="u" class="chip mini">{{ u }}</span>
              </div>
            </div>
          </template>
          <p class="tip">纯呈现对照，不改变任何引擎口径与默认值。</p>
        </section>
      </aside>

      <!-- 右栏：命盘 / 岁运 / 判盘 -->
      <section class="col main scroll">
        <template v-if="!chart">
          <section class="card empty">
            <h2 class="serif">八字排盘 · 盲派</h2>
            <p>
              填入出生信息后点击「排盘」。本模块吸收了真一盲派八字排盘的核心能力：
            </p>
            <ul>
              <li><b>排盘口径</b>：0 点换日、早晚子时分排、立春分年、精确节令分月、真太阳时（经度差 + 均时差，支持 IANA 时区与夏令时）。</li>
              <li><b>命盘</b>：四柱、十神、藏干、纳音、旬空、十二长生、胎元 / 命宫 / 身宫 / 胎息、五行评分。</li>
              <li><b>盲派岁运</b>：三日一岁虚岁起运、年命纳音交运（真实时辰窗口）、大运干支五年分运、流年立春切换、流月十二节令。</li>
              <li><b>神煞</b>：结构化规则引擎（原局 + 大运 + 流年）。</li>
              <li><b>盲派判盘</b>：第一主功、宾主体用、墓库状态机、根气分层、阶段门与 State Replay。</li>
            </ul>
            <p class="muted small">命理内容仅作传统文化参考，不构成任何决策建议。</p>
          </section>
        </template>

        <template v-else>
          <!-- 命盘摘要 -->
          <section class="card summary">
            <div class="pillars-big">
              <div v-for="col in columns" :key="col.key" class="pillar-big">
                <span class="muted small">{{ col.label }}</span>
                <span class="god">{{ col.shiShen }}</span>
                <span class="gz"><b class="stem">{{ col.stem }}</b><b class="branch">{{ col.branch }}</b></span>
                <span class="muted small">{{ col.nayin }}</span>
              </div>
            </div>
            <div class="summary-meta">
              <p v-if="chart.lunar?.text" class="muted small">
                农历 {{ chart.lunar.text }} {{ chart.lunar.hour }} · 公历 {{ chart.solar_date }}
              </p>
              <p v-if="chart.use_true_solar_time" class="muted small">
                真太阳时 {{ chart.solar_time }}（{{ chart.solar_time_description }}）
              </p>
              <p v-if="chart.jieqi_desc" class="muted small">{{ chart.jieqi_desc }}</p>
              <div class="wx-bars">
                <div v-for="bar in bars" :key="bar.element" class="wx-row">
                  <span class="wx-el">{{ bar.element }}</span>
                  <span class="wx-track"><span class="wx-fill" :style="{ width: bar.percent + '%' }" /></span>
                  <span class="wx-val">{{ bar.value.toFixed(1) }}</span>
                </div>
              </div>
              <p v-if="strength" class="muted small">
                日主{{ strength.day_wx }}：同党 {{ strength.self_score }} / 异党 {{ strength.other_score }} ·
                {{ strength.strong ? '偏强' : '偏弱' }}（启发式评分，仅作结构参考）
              </p>
            </div>
          </section>

          <div class="tabs">
            <button class="tab" :class="{ on: tab === 'chart' }" @click="tab = 'chart'">基本命盘</button>
            <button class="tab" :class="{ on: tab === 'luck' }" @click="tab = 'luck'">专业岁运</button>
            <button class="tab" :class="{ on: tab === 'judge' }" @click="tab = 'judge'">盲派判盘</button>
          </div>

          <!-- ============ 基本命盘 ============ -->
          <template v-if="tab === 'chart'">
            <section v-if="preview" class="card preview-card">
              <div class="card-title">
                <span>{{ preview.title }}</span>
                <span class="muted small">{{ preview.meta }}</span>
              </div>
              <p class="preview-opening">{{ preview.opening }}</p>
              <p class="preview-visible">{{ preview.visible }}</p>
              <div class="pres-tags">
                <span v-for="tag in preview.tags" :key="tag" class="chip mini">{{ tag }}</span>
              </div>
            </section>
            <section class="card">
              <div class="card-title">
                <span>四柱命盘</span>
                <span class="muted small">十神 / 藏干 / 纳音 / 十二长生 / 空亡 / 神煞</span>
              </div>
              <table class="pillars-table">
                <thead>
                  <tr>
                    <th></th>
                    <th v-for="col in columns" :key="col.key">{{ col.label }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td class="row-label">十神</td>
                    <td v-for="col in columns" :key="col.key">{{ col.shiShen }}</td>
                  </tr>
                  <tr>
                    <td class="row-label">天干</td>
                    <td v-for="col in columns" :key="col.key"><span class="gz-char stem">{{ col.stem }}</span></td>
                  </tr>
                  <tr>
                    <td class="row-label">地支</td>
                    <td v-for="col in columns" :key="col.key"><span class="gz-char branch">{{ col.branch }}</span></td>
                  </tr>
                  <tr>
                    <td class="row-label">藏干</td>
                    <td v-for="col in columns" :key="col.key">
                      <div v-for="h in col.hidden" :key="h.stem" class="hidden-item">
                        {{ h.stem }}<span class="muted">{{ h.label }} · {{ h.shi_shen }}</span>
                      </div>
                      <span v-if="!col.hidden.length" class="muted">—</span>
                    </td>
                  </tr>
                  <tr>
                    <td class="row-label">纳音</td>
                    <td v-for="col in columns" :key="col.key">{{ col.nayin }}</td>
                  </tr>
                  <tr>
                    <td class="row-label">星运</td>
                    <td v-for="col in columns" :key="col.key">{{ col.xingYun }}</td>
                  </tr>
                  <tr>
                    <td class="row-label">自坐</td>
                    <td v-for="col in columns" :key="col.key">{{ col.ziZuo }}</td>
                  </tr>
                  <tr>
                    <td class="row-label">空亡</td>
                    <td v-for="col in columns" :key="col.key">{{ col.kongWang }}</td>
                  </tr>
                  <tr>
                    <td class="row-label">神煞</td>
                    <td v-for="col in columns" :key="col.key">
                      <button type="button" v-for="name in col.shenSha" :key="name" class="chip mini ss" @click="openShensha(name)">{{ name }}</button>
                      <span v-if="!col.shenSha.length" class="muted">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div class="hint-lines">
                <p><span class="row-label">天干留意</span> {{ hints.stem }}</p>
                <p><span class="row-label">地支留意</span> {{ hints.branch }}</p>
              </div>
            </section>

            <section class="card">
              <div class="card-title"><span>基本信息</span></div>
              <table class="kv">
                <tbody>
                  <tr v-for="row in headerRows" :key="row.label">
                    <th>{{ row.label }}</th>
                    <td>{{ row.value }}</td>
                  </tr>
                </tbody>
              </table>
            </section>

            <!-- 大运 -->
            <section class="card">
              <div class="card-title">
                <span>大运</span>
                <span class="muted small">十年一柱 · 前五年运干、后五年运支 · 点击切换</span>
              </div>
              <p v-if="!dayunList.length" class="muted">四柱直排未填写出生年份 / 起运，不生成大运与流年。</p>
              <div v-else class="luck-grid">
                <button
                  v-for="(step, index) in dayunList"
                  :key="step.index"
                  class="luck-cell"
                  :class="{ on: index === selectedDayunIndex }"
                  @click="selectDayun(index)"
                >
                  <span class="muted small">{{ step.start_age }}岁</span>
                  <b class="serif">{{ step.pillar }}</b>
                  <span class="muted small">{{ step.stem_shi_shen }} / {{ step.branch_shi_shen }}</span>
                  <span class="muted small">{{ step.start_year }}起</span>
                </button>
              </div>
              <div v-if="selectedDayun" class="dayun-detail">
                <p>
                  <b class="serif">{{ selectedDayun.pillar }}</b>
                  <span class="chip mini">运干 {{ selectedDayun.heavenly_stem }} {{ selectedDayun.stem_shi_shen }}（{{ selectedDayun.stem_phase?.start_age }}–{{ selectedDayun.stem_phase?.end_age }}岁）</span>
                  <span class="chip mini">运支 {{ selectedDayun.earthly_branch }} {{ selectedDayun.branch_shi_shen }}（{{ selectedDayun.branch_phase?.start_age }}–{{ selectedDayun.branch_phase?.end_age }}岁）</span>
                </p>
                <p class="muted small">
                  起运窗口：{{ selectedDayun.start_event?.window_start || '—' }} — {{ selectedDayun.start_event?.window_end?.split(' ')[1] || '' }} ·
                  运干转支：{{ selectedDayun.stem_to_branch_event?.window_start || '—' }}
                </p>
                <p v-if="(selectedDayun.shen_sha || []).length" class="muted small">
                  大运神煞：<button type="button" v-for="name in selectedDayun.shen_sha" :key="name" class="chip mini ss" @click="openShensha(name)">{{ name }}</button>
                </p>
              </div>
            </section>

            <!-- 流年 -->
            <section v-if="liunianList.length" class="card">
              <div class="card-title">
                <span>流年</span>
                <span class="muted small">立春为界 · 点击切换（岁运页可用 ← → 键）</span>
              </div>
              <div class="luck-grid years">
                <button
                  v-for="ln in liunianList"
                  :key="ln.year"
                  class="luck-cell"
                  :class="{ on: Number(ln.year) === selectedYear, transition: ln.is_transition_year }"
                  @click="selectLiunian(Number(ln.year))"
                >
                  <span class="muted small">{{ ln.year }} · {{ ln.age }}</span>
                  <b class="serif">{{ ln.ganzhi }}</b>
                  <span class="muted small">{{ ln.stem_shi_shen }} / {{ ln.branch_shi_shen }}</span>
                  <span v-if="ln.is_transition_year" class="chip mini warn">交运</span>
                </button>
              </div>
              <p v-if="selectedLiunian?.is_transition_year" class="alert gold">
                {{ selectedLiunian.dayun_phase }}：{{ selectedLiunian.transition_event?.desc || '' }}
              </p>
              <p v-if="selectedLiunian && (selectedLiunian.shen_sha || []).length" class="muted small">
                流年神煞：<button type="button" v-for="name in selectedLiunian.shen_sha" :key="name" class="chip mini ss" @click="openShensha(name)">{{ name }}</button>
              </p>
            </section>

            <!-- 流月 -->
            <section v-if="flowMonths.length" class="card">
              <div class="card-title">
                <span>流月</span>
                <span class="muted small">{{ selectedYear }} 年 · 十二节令切换 · 仅作月份定位</span>
              </div>
              <div class="luck-grid months">
                <button
                  v-for="(m, index) in flowMonths"
                  :key="m.pillar"
                  class="luck-cell"
                  :class="{ on: index === selectedMonthIndex }"
                  @click="selectMonth(index)"
                >
                  <span class="muted small">{{ m.start_term }}起</span>
                  <b class="serif">{{ m.pillar }}</b>
                  <span class="muted small">{{ m.stem_shi_shen }} / {{ m.branch_shi_shen }}</span>
                </button>
              </div>
              <p v-if="selectedMonth" class="muted small">
                {{ selectedMonth.pillar }}：{{ selectedMonth.start_event.window_start }} 起，至 {{ selectedMonth.end_event.window_start }}（{{ selectedMonth.end_term }}）前。
              </p>
            </section>
          </template>

          <!-- ============ 专业岁运 ============ -->
          <template v-else-if="tab === 'luck'">
            <section class="card">
              <div class="card-title">
                <span>七柱联排</span>
                <span class="muted small">
                  {{ selectedLiunian ? `${selectedLiunian.year} ${selectedLiunian.ganzhi}` : '未选流年' }}
                  {{ selectedMonth ? ` · ${selectedMonth.pillar}月` : '' }}
                  · ← → 切换流年
                </span>
              </div>
              <div class="seven-wrap">
                <table class="seven-table">
                  <thead>
                    <tr>
                      <th></th>
                      <th v-for="col in seven" :key="col.key">
                        {{ col.label }}
                        <span v-if="col.sub" class="sub">{{ col.sub }}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td class="row-label">十神</td>
                      <td v-for="col in seven" :key="col.key">{{ col.shiShen }}</td>
                    </tr>
                    <tr>
                      <td class="row-label">天干</td>
                      <td v-for="col in seven" :key="col.key"><span class="gz-char stem">{{ col.stem }}</span></td>
                    </tr>
                    <tr>
                      <td class="row-label">地支</td>
                      <td v-for="col in seven" :key="col.key"><span class="gz-char branch">{{ col.branch }}</span></td>
                    </tr>
                    <tr>
                      <td class="row-label">藏干</td>
                      <td v-for="col in seven" :key="col.key">
                        <div v-for="h in col.hidden" :key="h.stem" class="hidden-item">
                          {{ h.stem }}<span class="muted">{{ h.shi_shen }}</span>
                        </div>
                        <span v-if="!col.hidden.length" class="muted">—</span>
                      </td>
                    </tr>
                    <tr>
                      <td class="row-label">纳音</td>
                      <td v-for="col in seven" :key="col.key">{{ col.nayin }}</td>
                    </tr>
                    <tr>
                      <td class="row-label">神煞</td>
                      <td v-for="col in seven" :key="col.key">
                        <template v-if="col.shenSha === null"><span class="muted">—</span></template>
                        <template v-else>
                          <button type="button" v-for="name in col.shenSha" :key="name" class="chip mini ss" @click="openShensha(name)">{{ name }}</button>
                          <span v-if="!col.shenSha.length" class="muted">—</span>
                        </template>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-if="selectedMonth" class="muted small">
                流月神煞暂按上游口径显示「—」：未建立流月神煞生产规则前不从其它层复制或猜测。
              </p>
              <p v-if="transitionHits.length" class="alert gold">
                所选流月内含有交运节点：{{ transitionHits.join('；') }}。当前历史重演代表流月月初（节令起点 + 2 分钟）状态，
                节点前后需要分别查看，不能把整月视为同一个大运状态。
              </p>
            </section>

            <section class="card">
              <div class="card-title">
                <span>第一主功 · 岁运状态重演</span>
                <span class="muted small">
                  {{ timingAvailable ? `引擎 ${judgment?.engine_version || ''}` : '当前时点未进入大运区间' }}
                </span>
              </div>

              <template v-if="!timingAvailable">
                <p class="muted">{{ judgment?.timing?.note || '当前时间尚未进入已生成的大运交运区间，只展示原局判盘。' }}</p>
              </template>

              <template v-else>
                <div v-if="stateReplay?.available" class="replay-original">
                  <b class="serif">原局第一主功：{{ stateReplay.original?.title || '—' }}</b>
                  <span class="chip mini">{{ gongTypeLabel(stateReplay.original?.type) }}</span>
                  <span class="chip mini">{{ gongStatusLabel(stateReplay.original?.status) }}</span>
                  <span class="muted small">{{ stateReplay.mode }}</span>
                </div>

                <div v-if="stateReplay?.available" class="replay-grid">
                  <div class="replay-cell">
                    <span class="muted small">原局</span>
                    <b class="serif">{{ stateReplay.original?.title || '—' }}</b>
                    <span class="chip mini">{{ gongStatusLabel(stateReplay.original?.status) }}</span>
                  </div>
                  <div class="replay-cell" :class="{ engaged: stateReplay.dayun?.engaged }">
                    <span class="muted small">大运 {{ judgment?.timing?.dayun?.pillar || '' }} · {{ judgment?.timing?.dayun?.phase || '' }}</span>
                    <b class="serif">{{ stateLabel(stateReplay.dayun?.state) }}</b>
                    <span class="muted small">{{ stateReplay.dayun?.engaged ? '已承接主线' : '未承接主线' }}</span>
                    <p v-for="(c, i) in (stateReplay.dayun?.changes || []).slice(0, 4)" :key="i" class="change-line">
                      · {{ c.detail }}
                    </p>
                  </div>
                  <div class="replay-cell" :class="{ engaged: stateReplay.liunian?.engaged }">
                    <span class="muted small">流年 {{ judgment?.timing?.liunian?.year || '' }} {{ judgment?.timing?.liunian?.ganzhi || '' }}</span>
                    <b class="serif">{{ stateLabel(stateReplay.liunian?.state) }}</b>
                    <span class="muted small">{{ stateReplay.liunian?.engaged ? '已承接主线' : '未承接主线' }}</span>
                    <p v-for="(c, i) in (stateReplay.liunian?.changes || []).slice(0, 4)" :key="i" class="change-line">
                      · {{ c.detail }}
                    </p>
                  </div>
                  <div class="replay-cell" :class="{ engaged: stateReplay.liuyue?.engaged }">
                    <span class="muted small">流月 {{ judgment?.timing?.liuyue?.pillar || '—' }}</span>
                    <b class="serif">{{ stateReplay.liuyue ? stateLabel(stateReplay.liuyue.state) : '—' }}</b>
                    <span class="muted small">{{ stateReplay.liuyue?.localization_only ? '仅作月份定位' : (stateReplay.liuyue?.engaged ? '已承接主线' : '未承接主线') }}</span>
                    <p v-for="(c, i) in (stateReplay.liuyue?.changes || []).slice(0, 4)" :key="i" class="change-line">
                      · {{ c.detail }}
                    </p>
                  </div>
                </div>

                <div class="replay-rows">
                  <div class="replay-row">
                    <span class="row-label">大运阶段门</span>
                    <span>
                      <span class="chip mini" :class="stageGate?.engaged ? 'ok' : 'warn'">{{ stageGateLabel(stageGate?.status) }}</span>
                      <span class="chip mini">{{ stageStrengthLabel(stageGate?.strength) }}</span>
                      <span class="muted small">{{ stageGate?.note }}</span>
                    </span>
                  </div>
                  <div class="replay-row">
                    <span class="row-label">当前效应</span>
                    <span>{{ effectLabel(judgment?.timing?.effect) }}</span>
                  </div>
                  <div v-if="identitySelected.length" class="replay-row">
                    <span class="row-label">岁运身份</span>
                    <div class="list-lines">
                      <p v-for="(c, i) in identitySelected.slice(0, 12)" :key="i" class="change-line">
                        <span class="chip mini">{{ layerLabel(c.layer) }}</span>
                        {{ identityTypeLabel(c.type) }}：{{ c.detail }}
                        <span class="chip mini" :class="c.major_eligible ? 'ok' : 'muted'">{{ c.evidence_grade }} 级{{ c.major_eligible ? '' : ' · 仅候选' }}</span>
                      </p>
                    </div>
                  </div>
                  <div v-if="rootChanges.length" class="replay-row">
                    <span class="row-label">根气阶段变化</span>
                    <div class="list-lines">
                      <p v-for="r in rootChanges" :key="r.stemNodeId" class="change-line">
                        {{ r.stemChar }}：{{ capacityLabel(r.original_capacity) }} → {{ capacityLabel(r.current_capacity) }}
                      </p>
                    </div>
                  </div>
                  <div v-if="tombStates.length" class="replay-row">
                    <span class="row-label">墓库当前状态</span>
                    <div class="list-lines">
                      <p v-for="(t, i) in tombStates" :key="i" class="change-line">
                        {{ t.detail || `${t.inmate_char || ''} → ${t.store_char || ''}` }}
                        <span v-if="t.status" class="chip mini">{{ tombStatusLabel(t.status) }}</span>
                      </p>
                    </div>
                  </div>
                  <div v-if="fanKe?.qualified" class="replay-row">
                    <span class="row-label">反客为主</span>
                    <div class="list-lines">
                      <p class="change-line">{{ fanKe.note }}</p>
                      <p v-for="(c, i) in (fanKe.claims || []).slice(0, 4)" :key="i" class="change-line">· {{ c.detail }}</p>
                    </div>
                  </div>
                  <div v-if="formations.length" class="replay-row">
                    <span class="row-label">组合状态</span>
                    <div class="list-lines">
                      <p v-for="(f, i) in formations" :key="i" class="change-line">
                        <span class="chip mini">{{ layerLabel(f.stage) }}</span>
                        {{ f.kind }} {{ (f.branches || []).join('') }}
                        <span v-if="f.newly_formed" class="chip mini warn">首次形成</span>
                        <span class="muted small">转化：{{ f.transformation || 'not_auto_assumed' }}（只确认形成，不自动判化）</span>
                      </p>
                    </div>
                  </div>
                  <div class="replay-row">
                    <span class="row-label">触发依据</span>
                    <div class="list-lines">
                      <p v-for="(t, i) in triggers.slice(0, 12)" :key="i" class="change-line">
                        <span v-if="t.layer" class="chip mini">{{ layerLabel(t.layer) }}</span>
                        {{ t.detail }}
                      </p>
                      <p v-if="!triggers.length" class="muted small">当前时点没有直接应期触发，仅记录结构事实；无直接线索不等于「平稳无事」。</p>
                    </div>
                  </div>
                </div>
                <p class="tip">
                  State Replay 只重演原局第一主功，不允许岁运凭空生成新主题；candidate 只表示结构已改变，
                  具体吉凶 / 完成度仍需语义仲裁，不直接翻译成现实事件。
                </p>
              </template>
            </section>
          </template>

          <!-- ============ 盲派判盘 ============ -->
          <template v-else>
            <section v-if="presentation" class="card">
              <div class="card-title">
                <span>第一主功</span>
                <span class="muted small">{{ presentation.engine_note }}</span>
              </div>
              <p class="presentation-title">
                <b class="serif">{{ presentation.title || '未形成标准主线' }}</b>
                <span class="chip mini">{{ presentation.type_label }}</span>
                <span class="chip mini" :class="mainline?.status === 'effective' ? 'ok' : 'warn'">{{ presentation.status_label }}</span>
                <span v-if="presentation.gong_level_label" class="chip mini">{{ presentation.gong_level_label }}</span>
              </p>
              <p class="presentation-summary">{{ presentation.summary }}</p>
              <p class="muted small">
                主体 {{ presentation.actor?.position }} {{ presentation.actor?.label }}
                <template v-if="presentation.bridge"> → 桥接 {{ presentation.bridge.position }} {{ presentation.bridge.label }}</template>
                → 对象 {{ presentation.target?.position }} {{ presentation.target?.label }}
                · 结果 {{ presentation.result?.position }} {{ presentation.result?.label }}
              </p>
              <div class="pres-tags">
                <span class="chip mini">{{ presentation.ownership_label }}</span>
                <span class="chip mini">{{ presentation.gong_direction_label }}</span>
                <span class="chip mini">{{ presentation.zheng_fan_label }}</span>
                <span class="chip mini">{{ presentation.qishi_label }}</span>
              </div>
              <p v-if="presentation.timing_label" class="muted small">岁运：{{ presentation.timing_label }}</p>
              <p v-if="presentation.secondary" class="muted small">
                次要主线：{{ presentation.secondary.title }} · {{ presentation.secondary.type_label }} · {{ presentation.secondary.status_label }}
              </p>
            </section>

            <section class="card">
              <div class="card-title">
                <span>盘面探索</span>
                <span class="muted small">点击四柱任一字，查看身份 / 宾主 / 根气 / 来源 / 意向 / 关系</span>
              </div>
              <div class="explore-pillars">
                <div v-for="pn in pillarNodes" :key="pn.key" class="explore-pillar">
                  <span class="muted small">{{ pn.label }}</span>
                  <button
                    type="button"
                    class="explore-node stem"
                    :class="[nodeRoles[pn.stemId] || '', { on: selectedNodeId === pn.stemId }]"
                    @click="selectNode(pn.stemId)"
                  >{{ pn.stem }}</button>
                  <button
                    type="button"
                    class="explore-node branch"
                    :class="[nodeRoles[pn.branchId] || '', { on: selectedNodeId === pn.branchId }]"
                    @click="selectNode(pn.branchId)"
                  >{{ pn.branch }}</button>
                </div>
                <div class="explore-legend muted small">
                  <span><i class="dot actor"></i>做功主体</span>
                  <span><i class="dot target"></i>目标 / 承接</span>
                  <span><i class="dot both"></i>主体兼目标</span>
                </div>
              </div>
              <div v-if="inspector" class="inspector">
                <p class="inspector-title">
                  <b class="serif">{{ inspector.title }}</b>
                  <span class="muted small">{{ inspector.positionLabel }}</span>
                </p>
                <div class="inspector-grid">
                  <div class="inspector-item"><span class="muted small">十神</span><b>{{ inspector.tenGod }}</b></div>
                  <div class="inspector-item"><span class="muted small">宾主</span><b>{{ inspector.sideLabel }} · {{ inspector.sideReason }}</b></div>
                  <div class="inspector-item"><span class="muted small">根气</span><b>{{ inspector.rootText }}</b></div>
                  <div class="inspector-item"><span class="muted small">来源</span><b>{{ inspector.originText }}</b></div>
                  <div class="inspector-item"><span class="muted small">当前意向</span><b>{{ inspector.intentText }}</b></div>
                  <div class="inspector-item"><span class="muted small">参与关系</span><b>{{ inspector.relationCount }} 条</b></div>
                </div>
                <p class="change-line">
                  <template v-if="inspector.relations.length">
                    <span v-for="r in inspector.relations" :key="r.relationId" class="chip mini">{{ r.label }}{{ r.others ? ` · ${r.others}` : '' }}</span>
                  </template>
                  <span v-else class="muted small">当前没有进入主图的直接关系。</span>
                </p>
              </div>
              <p v-else class="muted small">点击上方四柱中的任一字查看其当前角色。</p>
            </section>

            <section class="card">
              <div class="card-title">
                <span>候选做功路径</span>
                <span class="muted small">{{ paths.length }} 条 · 先枚举全部候选，再门禁 / 归属 / 裁决</span>
              </div>
              <p v-if="!paths.length" class="muted">未形成候选做功路径，已保守降级为象法辅助。</p>
              <div v-for="path in paths" :key="path.id" class="path-card">
                <div class="path-head">
                  <b class="serif">{{ path.title }}</b>
                  <span class="chip mini">{{ gongTypeLabel(path.type) }}</span>
                  <span class="chip mini" :class="path.status === 'effective' ? 'ok' : 'warn'">{{ gongStatusLabel(path.status) }}</span>
                  <span class="chip mini">{{ path.gong_level || '—' }}</span>
                  <span class="chip mini">{{ ownershipLabel(path.ownership?.result) }}</span>
                  <span class="chip mini">{{ directionLabel(path.gongDirection) }}</span>
                  <span class="chip mini">{{ zhengFanLabel(path.zhengFan) }}</span>
                  <span v-if="path.rank_score !== undefined" class="muted small">序位分 {{ path.rank_score }}</span>
                </div>
                <p class="muted small">
                  主体：{{ (path.actorNodes || []).map((id: string) => nodeLabel(facts, id)).join('、') || '—' }}
                  → 对象：{{ (path.targetNodes || []).map((id: string) => nodeLabel(facts, id)).join('、') || '—' }}
                  <template v-if="path.bridgeNodes?.length">；桥接：{{ path.bridgeNodes.map((id: string) => nodeLabel(facts, id)).join('、') }}</template>
                </p>
                <p v-if="path.rawReason" class="muted small">依据：{{ path.rawReason }}</p>
                <p v-if="(path.ownership?.reasonChain || []).length" class="muted small">
                  归属：{{ path.ownership.reasonChain.join('；') }}
                </p>
                <p v-if="path.ruleId" class="muted small">规则：{{ path.ruleId }}</p>
              </div>
            </section>

            <section class="card">
              <div class="card-title"><span>根气分层</span><span class="muted small">坐下直接根 / 长生墓库余气 / 其它柱外援分开记录，不用总分累加</span></div>
              <table class="roots-table">
                <thead>
                  <tr><th>明干</th><th>承载</th><th>状态</th><th>分层依据</th></tr>
                </thead>
                <tbody>
                  <tr v-for="root in (judgment?.roots || [])" :key="root.stemNodeId">
                    <td>{{ nodeLabel(facts, root.stemNodeId) }}</td>
                    <td>{{ capacityLabel(root.capacity_status) }}</td>
                    <td>{{ rootStatusLabel(root.status) }}</td>
                    <td>
                      <div v-for="(s, i) in root.root_strata" :key="i" class="change-line">
                        <span class="chip mini">{{ stratumLabel(s.kind) }}</span>
                        {{ s.detail }}
                      </div>
                      <span v-if="!root.root_strata.length" class="muted">无根气</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section class="card">
              <div class="card-title"><span>宾主 · 气势 · 意向</span></div>
              <p v-if="qishi?.dominant" class="muted small">
                气势：{{ (qishi.dominant.elements || []).join('、') }} 加权 {{ qishi.dominant.score }}
                <template v-if="qishi.dominant.targetElement"> → 目标五行 {{ qishi.dominant.targetElement }}</template>
                （置信 {{ qishi.dominant.confidence }}）· {{ qishi.note }}
              </p>
              <div class="guest-grid">
                <span v-for="n in guestNodes" :key="n.nodeId" class="guest-chip" :class="n.side">
                  <b>{{ nodeLabel(facts, n.nodeId) }}</b>
                  <span class="muted small">{{ n.side === 'host' ? '主位' : n.side === 'guest' ? '宾位' : '混合' }} · {{ n.hostWeight }}</span>
                </span>
              </div>
              <div v-if="intents.length" class="intents">
                <p v-for="item in intents" :key="item.nodeId" class="change-line">
                  <b>{{ nodeLabel(facts, item.nodeId) }}</b>（{{ item.baseIdentity }}）：
                  {{ (item.intents || []).map((x: any) => `${x.note}（${x.confidence}）`).join('；') || '—' }}
                </p>
              </div>
            </section>

            <section class="card">
              <div class="card-title"><span>关系事实</span><span class="muted small">{{ relations.length }} 条 · 事实与语义分层</span></div>
              <div class="rel-list">
                <span v-for="r in relations" :key="r.id" class="chip mini" :class="{ cand: r.status === 'candidate' }">
                  {{ relationLabel(r.type) }} {{ relationNodesText(facts, r) }}
                </span>
              </div>
            </section>

            <section class="card">
              <div class="card-title"><span>证据链</span><span class="muted small">{{ evidence.length }} 条 · 每条可追溯到规则 ID</span></div>
              <div v-for="ev in evidence" :key="ev.id" class="evidence-row">
                <b>{{ ev.title }}</b>
                <span class="muted small">{{ ev.rule_ids?.join(' / ') }}</span>
                <p v-for="(d, i) in (ev.details || []).slice(0, 8)" :key="i" class="change-line">· {{ d }}</p>
              </div>
            </section>

            <section v-if="warnings.length" class="card">
              <div class="card-title"><span>边界提示</span></div>
              <p v-for="(w, i) in warnings" :key="i" class="note">· {{ w }}</p>
            </section>
          </template>

          <p class="tip footer-tip">
            八字排盘 / 神煞 / 盲派做功判盘核心移植自
            <a href="https://github.com/ZHENYI-ORG/Zhenyi-bazi" target="_blank" rel="noreferrer">ZHENYI-ORG/Zhenyi-bazi</a>（MIT License）。
            命理内容仅作传统文化参考，不构成医疗、投资、法律、婚姻或任何决策建议。
          </p>
        </template>
      </section>
    </div>

    <div v-if="shaOpen && shaData" class="sha-backdrop" @click.self="closeShensha">
      <div class="sha-dialog" role="dialog" aria-modal="true">
        <header class="sha-head">
          <b class="serif">{{ shaOpen }}</b>
          <button class="linkbtn" @click="closeShensha">关闭 ×</button>
        </header>
        <section class="sha-section"><h3>一句话取象</h3><p>{{ shaData.summary }}</p></section>
        <section class="sha-section"><h3>传统提示</h3><p>{{ shaData.traditional }}</p></section>
        <section class="sha-section"><h3>查法</h3><p>{{ shaData.method }}</p><span class="chip mini">{{ shaData.rule }}</span></section>
        <section class="sha-section"><h3>怎么看</h3><p>{{ shaData.detail }}</p></section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.bazi {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
}

.bar .left,
.bar .right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.bar .right {
  margin-left: auto;
  flex-shrink: 0;
}

.title {
  font-size: 15px;
}

.export-btn {
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-2);
  font-size: 12px;
}

.export-btn:hover:not(:disabled) {
  border-color: var(--jade);
  color: var(--jade);
}

.card-title > span:first-child {
  flex-shrink: 0;
}

.cols {
  flex: 1;
  display: flex;
  gap: 12px;
  min-width: 0;
  min-height: 0;
}

.col {
  min-width: 0;
  min-height: 0;
}

.col.left {
  width: 320px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.col.main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mode-switch {
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
}

.row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.field {
  margin-bottom: 8px;
}

.switch {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  color: var(--ink-2);
  font-size: 12px;
  margin-bottom: 8px;
}

.switch input {
  accent-color: var(--jade);
  margin-top: 2px;
}

.run-btn {
  width: 100%;
  margin-top: 4px;
}

.alert.gold {
  color: #7d5a20;
  border: 1px solid rgba(176, 138, 79, 0.55);
  background: var(--gold-soft);
}

.export-msg {
  margin: 0;
  color: var(--jade);
  font-size: 12px;
}

.card-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.kv {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.kv th {
  width: 112px;
  text-align: left;
  color: var(--muted);
  font-weight: 500;
  vertical-align: top;
  padding: 3px 8px 3px 0;
}

.kv td {
  padding: 3px 0;
  word-break: break-word;
}

.empty h2 {
  margin: 0 0 8px;
  font-size: 18px;
}

.empty ul {
  margin: 8px 0;
  padding-left: 18px;
  line-height: 1.8;
}

.summary {
  display: flex;
  gap: 18px;
  align-items: center;
}

.pillars-big {
  display: flex;
  gap: 12px;
}

.pillar-big {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefb;
}

.pillar-big .god {
  font-size: 11px;
  color: var(--ink-2);
}

.pillar-big .gz {
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.15;
  font-size: 24px;
}

.gz .stem,
.gz-char.stem {
  color: var(--ink);
}

.gz .branch,
.gz-char.branch {
  color: var(--jade);
}

.gz-char {
  font-size: 20px;
  font-family: var(--serif);
}

.summary-meta {
  flex: 1;
  min-width: 0;
}

.summary-meta p {
  margin: 2px 0;
}

.wx-bars {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 6px 0;
}

.wx-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
}

.wx-el {
  width: 16px;
  color: var(--ink-2);
}

.wx-track {
  flex: 1;
  height: 6px;
  border-radius: 3px;
  background: rgba(43, 38, 32, 0.08);
  overflow: hidden;
}

.wx-fill {
  display: block;
  height: 100%;
  background: var(--jade);
}

.wx-val {
  width: 34px;
  text-align: right;
  color: var(--muted);
}

.tabs {
  display: flex;
  gap: 6px;
}

.tab {
  padding: 5px 14px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-2);
  font-size: 12px;
}

.tab.on {
  border-color: var(--jade);
  background: var(--jade-soft);
  color: var(--jade);
}

.pillars-table,
.seven-table,
.roots-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

.pillars-table th,
.pillars-table td,
.seven-table th,
.seven-table td {
  text-align: center;
  vertical-align: top;
  padding: 5px 3px;
  font-size: 12px;
  border-bottom: 1px dashed var(--line);
}

.pillars-table th:first-child,
.pillars-table td:first-child,
.seven-table th:first-child,
.seven-table td:first-child {
  width: 46px;
  text-align: left;
}

.row-label {
  color: var(--muted);
  font-size: 11px;
  white-space: nowrap;
}

.hidden-item {
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
}

.hidden-item .muted {
  margin-left: 2px;
  font-size: 10px;
}

.chip.mini.ss {
  margin: 1px 2px 1px 0;
  font-size: 10px;
  padding: 0 5px;
}

.chip.ok {
  border-color: var(--jade);
  color: var(--jade);
  background: var(--jade-soft);
}

.chip.warn {
  border-color: var(--gold);
  color: #8a6a30;
  background: var(--gold-soft);
}

.chip.muted {
  color: var(--muted);
}

.chip.cand {
  border-style: dashed;
  color: var(--muted);
}

.luck-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
}

.luck-grid.years,
.luck-grid.months {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}

.luck-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 6px 4px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefb;
  color: var(--ink);
  text-align: center;
}

.luck-cell b {
  font-size: 15px;
}

.luck-cell.on {
  border-color: var(--jade);
  background: var(--jade-soft);
  box-shadow: 0 0 0 1px var(--jade) inset;
}

.luck-cell.transition {
  border-style: dashed;
}

.luck-cell .small {
  font-size: 10px;
}

.dayun-detail {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.dayun-detail p {
  margin: 4px 0;
}

.seven-wrap {
  overflow-x: auto;
}

.seven-table {
  min-width: 620px;
}

.seven-table th .sub {
  display: block;
  color: var(--muted);
  font-weight: 400;
  font-size: 10px;
}

.seven-table th,
.seven-table td {
  font-size: 11px;
  padding: 4px 2px;
}

.seven-table .gz-char {
  font-size: 17px;
}

.replay-original {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.replay-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 10px;
}

.replay-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefb;
  min-width: 0;
}

.replay-cell.engaged {
  border-color: rgba(63, 107, 90, 0.5);
  background: rgba(63, 107, 90, 0.05);
}

.replay-cell b {
  font-size: 13px;
}

.change-line {
  margin: 2px 0;
  font-size: 11px;
  color: var(--ink-2);
  line-height: 1.55;
  word-break: break-word;
}

.replay-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.replay-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding-bottom: 8px;
  border-bottom: 1px dashed var(--line);
}

.replay-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.replay-row > .row-label {
  width: 86px;
  flex-shrink: 0;
  padding-top: 2px;
}

.list-lines {
  flex: 1;
  min-width: 0;
}

.presentation-title {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin: 0 0 6px;
}

.presentation-title b {
  font-size: 17px;
}

.presentation-summary {
  margin: 0 0 6px;
}

.pres-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 4px 0;
}

.path-card {
  padding: 8px 0;
  border-bottom: 1px dashed var(--line);
}

.path-card:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.path-head {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.path-head b {
  font-size: 13px;
}

.path-card p {
  margin: 3px 0;
}

.roots-table th,
.roots-table td {
  text-align: left;
  vertical-align: top;
  padding: 5px 6px 5px 0;
  font-size: 12px;
  border-bottom: 1px dashed var(--line);
}

.roots-table th {
  color: var(--muted);
  font-weight: 500;
}

.guest-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 0;
}

.guest-chip {
  display: flex;
  flex-direction: column;
  padding: 4px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefb;
  font-size: 11px;
}

.guest-chip.host {
  border-color: rgba(63, 107, 90, 0.45);
  background: rgba(63, 107, 90, 0.06);
}

.guest-chip.guest {
  border-color: rgba(176, 138, 79, 0.45);
  background: rgba(176, 138, 79, 0.06);
}

.intents {
  margin-top: 6px;
}

.rel-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.evidence-row {
  padding: 6px 0;
  border-bottom: 1px dashed var(--line);
}

.evidence-row:last-child {
  border-bottom: none;
}

.evidence-row p {
  margin: 2px 0;
}

.footer-tip {
  margin: 0;
}

.footer-tip a {
  color: var(--jade);
}

.region-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.region-grid .select {
  padding: 5px 4px;
  font-size: 12px;
}

.coord-line {
  margin: -2px 0 8px;
}

.run-row {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}

.run-row .run-btn {
  flex: 1;
  margin-top: 0;
}

.run-now {
  padding: 7px 12px;
  white-space: nowrap;
}

.preview-card {
  border-color: rgba(176, 138, 79, 0.45);
  background: linear-gradient(180deg, rgba(176, 138, 79, 0.06), transparent);
}

.preview-opening {
  margin: 0 0 4px;
  font-family: var(--serif);
  font-size: 14px;
}

.preview-visible {
  margin: 0 0 6px;
  color: var(--ink-2);
  line-height: 1.7;
}

.hint-lines {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.hint-lines p {
  margin: 3px 0;
  font-size: 12px;
}

button.chip.ss {
  font-family: inherit;
  cursor: pointer;
}

button.chip.ss:hover {
  border-color: var(--jade);
  color: var(--jade);
}

.explore-pillars {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.explore-pillar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefb;
}

.explore-node {
  width: 38px;
  height: 38px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface);
  font-family: var(--serif);
  font-size: 22px;
  line-height: 1;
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
  box-shadow: 0 0 0 2px rgba(176, 138, 79, 0.25) inset;
}

.explore-node.target {
  border-color: rgba(94, 85, 72, 0.5);
  background: rgba(94, 85, 72, 0.08);
}

.explore-node.both {
  border-color: var(--clay);
  background: var(--clay-soft);
}

.explore-node.on {
  outline: 2px solid var(--jade);
  outline-offset: 1px;
}

.explore-legend {
  display: flex;
  gap: 10px;
  margin-left: auto;
}

.explore-legend .dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 4px;
  vertical-align: middle;
}

.explore-legend .dot.actor {
  background: var(--gold);
}

.explore-legend .dot.target {
  background: rgba(94, 85, 72, 0.5);
}

.explore-legend .dot.both {
  background: var(--clay);
}

.inspector {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}

.inspector-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 6px;
}

.inspector-title b {
  font-size: 16px;
}

.inspector-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 6px;
}

.inspector-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 5px 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: #fffefb;
  min-width: 0;
}

.inspector-item b {
  font-size: 12px;
  font-weight: 500;
  word-break: break-word;
}

.sha-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(28, 26, 23, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
  padding: 20px;
}

.sha-dialog {
  width: 520px;
  max-width: calc(100vw - 40px);
  max-height: 80vh;
  overflow-y: auto;
  background: var(--surface);
  border-radius: 12px;
  border: 1px solid var(--line);
  padding: 16px 18px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.18);
}

.sha-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.sha-head b {
  font-size: 17px;
}

.sha-section {
  margin-top: 10px;
}

.sha-section h3 {
  margin: 0 0 3px;
  font-size: 12px;
  color: var(--gold);
  font-weight: 600;
  letter-spacing: 0.04em;
}

.sha-section p {
  margin: 0 0 4px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-2);
}

.linkbtn {
  border: none;
  background: none;
  padding: 0;
  color: var(--jade);
  font-size: 12px;
}

.linkbtn:disabled {
  color: var(--muted);
  cursor: default;
}

.linkbtn.del {
  color: var(--clay);
  flex-shrink: 0;
}

.saved-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.saved-list li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-bottom: 6px;
  border-bottom: 1px dashed var(--line);
}

.saved-list li:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.saved-row {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  border: none;
  background: none;
  padding: 0;
  text-align: left;
  color: var(--ink);
}

.saved-row b {
  font-size: 12px;
}

.saved-row:hover b {
  color: var(--jade);
}

.koujing-contrast {
  border-color: rgba(176, 138, 79, 0.45);
  background: var(--gold-soft);
  color: var(--ink-2);
}

.latezi-note {
  margin: 0 0 6px;
  line-height: 1.6;
}

.latezi-row {
  padding: 7px 8px;
  margin-bottom: 6px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefb;
}

.latezi-row.current {
  border-color: rgba(63, 107, 90, 0.45);
  background: rgba(63, 107, 90, 0.05);
}

.latezi-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.latezi-gz {
  font-size: 14px;
  color: var(--jade);
  white-space: nowrap;
}

.latezi-rule {
  margin: 2px 0 4px;
}

.latezi-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
</style>
