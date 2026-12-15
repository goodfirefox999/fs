<script setup lang="ts">
import { computed, ref } from 'vue'
import { buildPaipanChart, buildPaipanReport } from '@core/paipan'
import type { PaipanSchoolResult } from '@core/paipan'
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
    year: year.value,
    // 用事年份与起始日同年时，起始日就是用事年内的具体日期：元运按它的立春归属年取；
    // 年份被改成别的年时没有具体日期，按年号取，report.notes 里会写明来源。
    asOfDate:
      Number(props.state.startDate.slice(0, 4)) === year.value ? props.state.startDate : null,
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

/** 盘面：与报告页同一套装配口径（流年/流月按用事年与起始日） */
const paipanChart = computed(() =>
  buildPaipanChart({
    sittingDeg: props.state.sittingDeg,
    year: year.value,
    asOfDate:
      Number(props.state.startDate.slice(0, 4)) === year.value ? props.state.startDate : null,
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
            <input v-model.number="year" class="input year" type="number" min="1900" max="2100" />
          </label>
        </section>
        <div class="panel-wrap scroll">
          <ControlPanel :state="state" @scan="emit('scan')" @run="emit('run')" />
        </div>
      </div>

      <!-- 中栏：九宫盘面与分层开关 -->
      <section class="col center scroll">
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
          <p v-for="(note, index) in report.notes" :key="index" class="note">· {{ note }}</p>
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
