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
  type PalaceLayerId,
} from '@core/paipan/layers'
import {
  XUAN_KONG_PATTERN_SECONDARY_NOTE,
  XUAN_KONG_PATTERN_SECONDARY_TITLE,
} from '@core/engines/xuankongPatterns'
import { VERIFICATION_LABELS } from '@core/zeri/types'
import { kouJingLine } from '@core/zeri/koujing'
import type { Tendency } from '@core/zeri/types'
import type { WorkbenchState } from '../workbench'
import PaipanGrid from '../components/PaipanGrid.vue'

const props = defineProps<{ state: WorkbenchState; layers: PalaceLayerId[] }>()
const emit = defineEmits<{ (event: 'toggle-layer', id: PalaceLayerId): void }>()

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
        <label class="field-inline">
          <span class="muted">用事年份</span>
          <input v-model.number="year" class="input year" type="number" min="1900" max="2100" />
        </label>
        <span v-if="report.needsHumanReview" class="chip warn">含需人工复核项</span>
      </div>
    </header>

    <p class="tip">
      坐向与人员沿用「择日」页的输入，改那边这里会同步。四派并列，不做跨派合并。
    </p>

    <p class="tip">{{ kouJing }}</p>

    <p v-if="report.dataGaps.length" class="alert warn">
      数据缺口：{{ report.dataGaps.join('；') }}
    </p>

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

    <div class="grid">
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

    <section class="card notes">
      <div class="card-title"><span>说明</span></div>
      <p v-for="(note, index) in report.notes" :key="index" class="note">· {{ note }}</p>
    </section>
  </section>
</template>

<style scoped>
.paipan {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  overflow: auto;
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

.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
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
