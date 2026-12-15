<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { buildPaipanChart, buildPaipanReport } from '@core/paipan'
import type { PaipanSchoolResult } from '@core/paipan'
import {
  PERIOD_NOTE_PREFIX,
  TUIYUN_YEAR_MAX,
  TUIYUN_YEAR_MIN,
  tuiYunBanner,
  tuiYunInput,
  tuiYunPeriodNote,
  type TuiYunSelection,
} from '@core/paipan/tuiyun'
import {
  PALACE_LAYERS,
  PALACE_LAYER_LABELS,
  isLayerOn,
  isPatternRuleId,
  layersNote,
  palaceCellsOf,
  type PalaceLayerId,
} from '@core/paipan/layers'
import {
  XUAN_KONG_PATTERN_SECONDARY_NOTE,
  XUAN_KONG_PATTERN_SECONDARY_TITLE,
} from '@core/engines/xuankongPatterns'
import { VERIFICATION_LABELS } from '@core/zeri/types'
import { kouJingLine } from '@core/zeri/koujing'
import type { Tendency } from '@core/zeri/types'
import type { PalaceId, XuanKongPatternHit } from '@core/types'
import type { WorkbenchState } from '../workbench'
import ControlPanel from '../components/ControlPanel.vue'
import PaipanGrid from '../components/PaipanGrid.vue'

const props = defineProps<{ state: WorkbenchState; layers: PalaceLayerId[] }>()
const emit = defineEmits<{
  (event: 'toggle-layer', id: PalaceLayerId): void
  (event: 'scan'): void
  (event: 'run'): void
}>()

/** 元运与年星按用事年份取；默认跟随工作台起始日，可单独改。 */
const year = ref(Number(props.state.startDate.slice(0, 4)))
/** 用户手动改过用事年份后，起始日变动不再覆盖它；换档案/重新挂载时重置。 */
const yearOverridden = ref(false)

/**
 * 推运（B5）：按所选年份（及月份）重算流年/流月/太岁/岁破/三煞与元运。
 * 只是「换个时间看盘」：不改档案、不进哈希，退出推运即恢复用事年份的盘。
 */
const tuiYunActive = ref(false)
const tuiYunYear = ref(year.value)
const tuiYunMonth = ref<number | null>(null)

/**
 * 起始日变动时同步用事年份（未手动改过时）与推运年份（未在推运中时）。
 * 左栏的 ControlPanel 与排盘页共用同一份 state：在排盘页改「起始日期」后，
 * 若不同步，盘面会停在旧年份，且 archiveYear 与 year 不一致导致 asOfDate 被丢弃。
 */
watch(
  () => props.state.startDate,
  (value) => {
    const nextYear = Number(value.slice(0, 4))
    if (!Number.isFinite(nextYear) || nextYear < 1900 || nextYear > 2100) return
    if (!yearOverridden.value) year.value = nextYear
    if (!tuiYunActive.value) tuiYunYear.value = year.value
  },
)
const tuiYunSelection = computed<TuiYunSelection>(() => ({
  active: tuiYunActive.value,
  year: tuiYunYear.value,
  month: tuiYunMonth.value,
}))
/** 档案用事年份：推运时它不变，界面与说明都要写清这个区别。 */
const archiveYear = computed(() => {
  const parsed = Number(props.state.startDate.slice(0, 4))
  return Number.isInteger(parsed) && parsed >= 1900 && parsed <= 2100 ? parsed : new Date().getFullYear()
})

/** 用事年份非法（清空、非整数、越界）时回退到起始日年份，不让盘面因 NaN 崩溃。 */
const yearInvalid = computed(() => {
  const value = Number(year.value)
  return !(Number.isInteger(value) && value >= 1900 && value <= 2100)
})
const safeYear = computed(() => (yearInvalid.value ? archiveYear.value : Number(year.value)))

/** 推运输入非法时在界面明示，并退回用事年份的盘，不把异常抛进渲染。 */
const tuiYunError = computed(() => {
  if (!tuiYunActive.value) return ''
  try {
    tuiYunInput(tuiYunSelection.value)
    return ''
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
})

/** 盘面与四派实际采用的时间：推运中取推运时间，否则取用事年份。 */
const effectiveInput = computed(() => {
  if (tuiYunActive.value && !tuiYunError.value) return tuiYunInput(tuiYunSelection.value)
  return {
    year: safeYear.value,
    // 用事年份与起始日同年时，起始日就是用事年内的具体日期：元运按它的立春归属年取；
    // 年份被改成别的年时没有具体日期，按年号取，说明区会写明来源。
    asOfDate: archiveYear.value === safeYear.value ? props.state.startDate : null,
  }
})

function exitTuiYun() {
  tuiYunActive.value = false
  tuiYunYear.value = safeYear.value
}

const TENDENCY_LABEL: Record<Tendency, string> = {
  favorable: '偏合',
  neutral: '中性',
  unfavorable: '偏忌',
  insufficient_data: '数据不足',
}

function tone(tendency: Tendency): string {
  if (tendency === 'favorable') return 'ok'
  if (tendency === 'unfavorable') return 'bad'
  if (tendency === 'insufficient_data') return 'muted'
  return 'warn'
}

const report = computed(() =>
  buildPaipanReport({
    mountShan: props.state.mountShan,
    sittingDeg: props.state.sittingDeg,
    year: effectiveInput.value.year,
    asOfDate: effectiveInput.value.asOfDate,
    members: props.state.subjects
      .filter((person) => person.date)
      .map((person) => ({
        relation: person.label,
        birth: { date: person.date, gender: person.gender },
      })),
    deceased: props.state.deceased
      .filter((person) => person.date)
      .map((person) => ({
        label: person.label,
        birth: { date: person.date, gender: person.gender },
      })),
  }),
)

/** 说明区：推运时把引擎那行元运来源换成推运口径的说法，其余原样。 */
const reportNotes = computed(() => {
  const base = report.value.notes
  if (!tuiYunActive.value || tuiYunError.value) return base
  return [
    tuiYunPeriodNote(tuiYunSelection.value, archiveYear.value),
    ...base.filter((note) => !note.startsWith(PERIOD_NOTE_PREFIX)),
  ]
})

const tuiYunText = computed(() =>
  tuiYunError.value ? '' : tuiYunBanner(tuiYunSelection.value, archiveYear.value),
)

/** 当前口径一行：与择日页、报告页、导出同源同文案。 */
const kouJing = computed(() =>
  kouJingLine({
    lateZiMode: props.state.lateZiMode,
    trueSolarMode: props.state.trueSolarMode,
    hourClock: props.state.hourClock || null,
    longitudeDeg: props.state.longitudeDeg,
  }),
)

const filledMembers = computed(() => props.state.subjects.filter((p) => p.date).length)
const filledDeceased = computed(() => props.state.deceased.filter((p) => p.date).length)

const SECONDARY_TITLE = XUAN_KONG_PATTERN_SECONDARY_TITLE
const SECONDARY_NOTE = XUAN_KONG_PATTERN_SECONDARY_NOTE

/** 分层开关（A7）：状态在 App 里，导出与本页共用同一份 */
const layerOptions = PALACE_LAYERS.map((id) => ({ id, label: PALACE_LAYER_LABELS[id] }))
const layerOn = computed(() => ({
  bazhai: isLayerOn(props.layers, 'bazhai'),
  patterns: isLayerOn(props.layers, 'patterns'),
}))
const layerNote = computed(() => layersNote(props.layers))

/** 盘面：与报告页同一套装配口径；推运中按推运时间取流年/流月与元运 */
const paipanChart = computed(() =>
  buildPaipanChart({
    sittingDeg: props.state.sittingDeg,
    year: effectiveInput.value.year,
    asOfDate: effectiveInput.value.asOfDate,
  }),
)

/** 八宅层关闭时整张卡片不显示；其余三派始终并列 */
const visibleSchools = computed(() =>
  report.value.schools.filter((school) => school.school !== 'BA_ZHAI' || layerOn.value.bazhai),
)

/**
 * 逐宫分析（B1 右栏）：数值与盘面同源（`palaceCellsOf`），按当前分层取，
 * 命中项就是玄空卡片里那份格局判定结果，这里只按宫位重排，不另判、不新增结论。
 */
const palaceCells = computed(() => palaceCellsOf(paipanChart.value.chart, props.layers))

/** 全盘项（九宫逐宫成立）只列一次，不在每宫重复。 */
const wholeHits = computed<XuanKongPatternHit[]>(() =>
  layerOn.value.patterns
    ? paipanChart.value.patterns.hits.filter((hit) => hit.palaces.length === 9)
    : [],
)

/** 单宫命中项：按宫位列出，名称与目标文案与格局清单同源。 */
function palaceHits(palace: PalaceId): XuanKongPatternHit[] {
  if (!layerOn.value.patterns) return []
  return paipanChart.value.patterns.hits.filter(
    (hit) => hit.palaces.length === 1 && hit.palaces[0] === palace,
  )
}

/** 呈现分层：次级区条目（单宫伏吟／反吟）不与其余条目同级平铺。 */
function primaryRules(school: PaipanSchoolResult) {
  return school.subRules.filter(
    (rule) => rule.tier !== 'SECONDARY' && (layerOn.value.patterns || !isPatternRuleId(rule.ruleId)),
  )
}

function secondaryRules(school: PaipanSchoolResult) {
  if (!layerOn.value.patterns) return []
  return school.subRules.filter((rule) => rule.tier === 'SECONDARY')
}
</script>

<template>
  <section class="paipan">
    <header class="bar">
      <div class="left">
        <span class="serif title">排盘</span>
        <span class="chip">{{ state.mountShan }}山 {{ state.sittingDeg }}°</span>
        <span class="chip">主命 {{ filledMembers }}</span>
        <span class="chip">仙命 {{ filledDeceased }}</span>
      </div>
      <div class="right">
        <span v-if="report.needsHumanReview" class="chip warn">含需人工复核项</span>
      </div>
    </header>

    <p class="tip">
      坐向与人员沿用「择日」页的输入，改那边这里会同步。四派并列，不做跨派合并。
    </p>

    <p v-if="report.dataGaps.length" class="alert warn">
      数据缺口：{{ report.dataGaps.join('；') }}
    </p>

    <div class="cols">
      <!-- 左栏：输入与口径，复用择日页同一套控件（同一份工作台状态） -->
      <div class="col left">
        <section class="card year-card">
          <div class="card-title"><span>排盘输入</span></div>
          <label class="field-inline">
            <span class="muted">用事年份</span>
            <input
              v-model.number="year"
              class="input year"
              type="number"
              min="1900"
              max="2100"
              :disabled="tuiYunActive"
              @input="yearOverridden = true"
            />
          </label>
          <p v-if="yearInvalid" class="alert bad">
            用事年份需在 1900–2100 之间，当前按起始日年份 {{ safeYear }} 显示。
          </p>
          <label class="switch tuiyun-switch">
            <input v-model="tuiYunActive" type="checkbox" />
            <span>推运：换个年份（及月份）看盘，不改档案</span>
          </label>
          <template v-if="tuiYunActive">
            <div class="tuiyun-fields">
              <label class="field-inline">
                <span class="muted">推运年份</span>
                <input
                  v-model.number="tuiYunYear"
                  class="input year"
                  type="number"
                  :min="TUIYUN_YEAR_MIN"
                  :max="TUIYUN_YEAR_MAX"
                />
              </label>
              <label class="field-inline">
                <span class="muted">流月</span>
                <select v-model="tuiYunMonth" class="select month">
                  <option :value="null">不选（只看流年）</option>
                  <option v-for="month in 12" :key="month" :value="month">{{ month }} 月</option>
                </select>
              </label>
            </div>
            <button class="btn tuiyun-exit" @click="exitTuiYun">退出推运</button>
            <p v-if="tuiYunError" class="alert bad">{{ tuiYunError }}</p>
          </template>
        </section>
        <div class="panel-wrap scroll">
          <ControlPanel :state="state" @scan="emit('scan')" @run="emit('run')" />
        </div>
      </div>

      <!-- 中栏：九宫盘面与分层开关 -->
      <section class="col center scroll">
        <p v-if="tuiYunActive" class="alert gold tuiyun-banner">{{ tuiYunText }}</p>
        <section class="card board">
          <div class="card-title">
            <span>九宫盘面</span>
            <span class="muted small">分层开关只影响呈现，不进档案与哈希</span>
          </div>
          <div class="layer-bar">
            <button
              v-for="item in layerOptions"
              :key="item.id"
              class="layer-chip"
              :class="{ off: !isLayerOn(layers, item.id) }"
              @click="emit('toggle-layer', item.id)"
            >{{ item.label }}</button>
          </div>
          <p class="muted small layer-note">{{ layerNote }}</p>
          <PaipanGrid :chart="paipanChart.chart" :layers="layers" />
        </section>
      </section>

      <!-- 右栏：解读（口径行、格局清单、逐宫分析） -->
      <aside class="col right scroll">
        <p class="tip koujing">{{ kouJing }}</p>

        <div class="schools">
          <article v-for="school in visibleSchools" :key="school.school" class="card school">
            <header class="head">
              <b class="serif">{{ school.schoolLabel }}</b>
              <span class="chip" :class="tone(school.tendency)">
                {{ TENDENCY_LABEL[school.tendency] }}
              </span>
              <span v-if="school.status !== 'FULL'" class="chip warn">
                {{ school.status === 'PARTIAL' ? '数据不足' : '不可用' }}
              </span>
            </header>

            <p v-if="school.partialReason" class="muted small">{{ school.partialReason }}</p>

            <ul class="rules">
              <li v-for="rule in primaryRules(school)" :key="rule.ruleId">
                <div class="rule-head">
                  <span class="rule-name">{{ rule.name }}</span>
                  <span v-if="rule.needsHumanReview" class="chip mini warn">复核</span>
                  <span
                    v-if="rule.verification"
                    class="chip mini"
                    :class="rule.verification === 'verified_by_human' ? 'ok' : 'muted'"
                  >
                    {{ VERIFICATION_LABELS[rule.verification] }}
                  </span>
                </div>
                <div class="verdict">{{ rule.verdict ?? '—' }}</div>
                <p v-for="(reason, index) in rule.reasons" :key="index" class="reason">{{ reason }}</p>
                <p class="src">{{ rule.source.title }}</p>
              </li>
            </ul>

            <!-- 次级区：结构性必中的单宫伏吟／反吟，小字呈现，不与主要格局同级平铺 -->
            <div v-if="secondaryRules(school).length" class="secondary">
              <p class="secondary-title">{{ SECONDARY_TITLE }}</p>
              <p class="muted small">{{ SECONDARY_NOTE }}</p>
              <ul class="rules secondary-rules">
                <li v-for="rule in secondaryRules(school)" :key="rule.ruleId">
                  <div class="rule-head">
                    <span class="rule-name">{{ rule.name }}</span>
                    <span class="chip mini muted">{{ rule.verdict ?? '—' }}</span>
                    <span v-if="rule.verification" class="chip mini muted">
                      {{ VERIFICATION_LABELS[rule.verification] }}
                    </span>
                  </div>
                  <p v-for="(reason, index) in rule.reasons" :key="index" class="reason">{{ reason }}</p>
                  <p class="src">{{ rule.source.title }}</p>
                </li>
              </ul>
            </div>

            <p v-for="(flag, index) in school.conflictFlags" :key="index" class="conflict">
              {{ flag }}
            </p>
          </article>
        </div>

        <section class="card palaces">
          <div class="card-title">
            <span>逐宫分析</span>
            <span class="muted small">数值与盘面同源，按当前分层显示</span>
          </div>
          <p v-for="hit in wholeHits" :key="hit.code" class="muted small whole-hit">
            {{ hit.name }}：{{ hit.target }}
          </p>
          <ul class="palace-list">
            <li v-for="cell in palaceCells" :key="cell.palace">
              <div class="palace-head">
                <b class="serif">{{ cell.trigram }}宫</b>
                <span class="muted small">{{ cell.direction }}</span>
              </div>
              <div class="palace-stars">
                <span v-if="cell.yun !== undefined" class="chip mini">运 {{ cell.yun }}</span>
                <span v-if="cell.shan !== undefined" class="chip mini">山 {{ cell.shan }}</span>
                <span v-if="cell.xiang !== undefined" class="chip mini">向 {{ cell.xiang }}</span>
                <span v-if="cell.annual !== undefined" class="chip mini">年 {{ cell.annual }}</span>
                <span v-if="cell.monthly !== undefined" class="chip mini">月 {{ cell.monthly }}</span>
              </div>
              <p v-for="hit in palaceHits(cell.palace)" :key="hit.code" class="reason">
                {{ hit.name }}：{{ hit.target }}
              </p>
            </li>
          </ul>
        </section>

        <section class="card notes">
          <div class="card-title"><span>说明</span></div>
          <p v-for="(note, index) in reportNotes" :key="index" class="note">· {{ note }}</p>
        </section>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.paipan {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

/* B1 三栏：左栏输入与口径、中栏盘面、右栏解读；窄窗口（1180×720）下不横向溢出 */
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
  width: 336px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.year-card {
  flex: none;
  padding: 10px 14px;
}

.tuiyun-switch {
  margin-top: 8px;
}

.switch {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-2);
  font-size: 12px;
}

.switch input {
  accent-color: var(--jade);
}

.tuiyun-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.select.month {
  width: auto;
  padding: 4px 6px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: #fff;
  font-size: 12px;
}

.tuiyun-exit {
  margin-top: 8px;
  padding: 4px 12px;
  font-size: 12px;
}

.alert.gold {
  color: #7d5a20;
  border: 1px solid rgba(176, 138, 79, 0.55);
  background: var(--gold-soft);
}

.tuiyun-banner {
  line-height: 1.6;
}

/* 左栏滚动落在这一层：择日页的 ControlPanel 自带 max-height:100% + .scroll，套一层只负责让出高度 */
.panel-wrap {
  flex: 1 1 auto;
  min-height: 0;
}

.col.center {
  flex: 1 1 380px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.col.right {
  flex: 1 1 360px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tip.koujing {
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink-2);
}

.schools {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.palace-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.palace-list li {
  padding-bottom: 8px;
  border-bottom: 1px dashed var(--line);
}

.palace-list li:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.palace-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.palace-head b {
  font-size: 13px;
}

.palace-stars {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.whole-hit {
  margin: 0 0 6px;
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
}

.bar .right {
  margin-left: auto;
}

.title {
  font-size: 15px;
}

.field-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.input.year {
  width: 84px;
  padding: 4px 6px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: #fff;
}

.tip {
  margin: 0;
  color: var(--muted);
  font-size: 11px;
}

.alert {
  margin: 0;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
}

.alert.warn {
  color: var(--gold);
  background: var(--gold-soft);
}

.alert.bad {
  color: var(--clay);
  background: var(--clay-soft);
}

.school {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.head b {
  font-size: 14px;
}

.chip {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  border: 1px solid var(--line);
  color: var(--ink-2);
}

.chip.ok {
  color: var(--jade);
  border-color: var(--jade);
  background: var(--jade-soft);
}

.chip.warn {
  color: var(--gold);
  border-color: var(--gold);
  background: var(--gold-soft);
}

.chip.bad {
  color: var(--clay);
  border-color: var(--clay);
  background: var(--clay-soft);
}

.chip.muted {
  color: var(--muted);
}

.chip.mini {
  padding: 0 5px;
  font-size: 10px;
}

.rules {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rules li {
  padding-bottom: 8px;
  border-bottom: 1px dashed var(--line);
}

.rules li:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.rule-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.rule-name {
  font-size: 12px;
  color: var(--ink-2);
}

.verdict {
  font-family: var(--serif);
  font-size: 13px;
  margin-top: 2px;
}

.reason {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 11px;
}

.src {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 10px;
}

.secondary {
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.secondary-title {
  margin: 0;
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 600;
}

.secondary-rules {
  gap: 6px;
}

.secondary-rules .rule-name {
  font-size: 11px;
}

.secondary-rules .reason {
  font-size: 10px;
}

.small {
  font-size: 11px;
}

.board {
  padding: 12px 14px;
}

.layer-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 0 4px;
}

.layer-chip {
  padding: 3px 10px;
  border: 1px solid var(--jade);
  border-radius: 999px;
  background: var(--jade-soft);
  color: var(--jade);
  font-size: 12px;
}

.layer-chip.off {
  border-color: var(--line);
  background: none;
  color: var(--muted);
  text-decoration: line-through;
}

.layer-note {
  margin: 0 0 8px;
}

.conflict {
  margin: 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--gold-soft);
  color: var(--gold);
  font-size: 11px;
}

.notes {
  margin-top: 2px;
}

.card-title {
  font-family: var(--serif);
  font-size: 14px;
  margin-bottom: 6px;
}

.note {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.65;
}
</style>
