<script setup lang="ts">
import { computed } from 'vue'
import type { PalaceId, XuanKongChart } from '@core/types'
import { isLayerOn, palaceCellsOf, type PalaceLayerId } from '@core/paipan/layers'

const props = defineProps<{ chart: XuanKongChart; layers: PalaceLayerId[] }>()
const emit = defineEmits<{ (event: 'select', palace: PalaceId): void }>()

/** 盘面格内容一律由核心层按分层取出，这里只负责画 */
const cells = computed(() => palaceCellsOf(props.chart, props.layers))
const showPattern = computed(() => isLayerOn(props.layers, 'patterns'))

function tone(star: number): string {
  if (star === 5) return 'gold'
  if (star === 2 || star === 7) return 'caution'
  if (star === 8 || star === 9) return 'good'
  return 'plain'
}
</script>

<template>
  <div class="palace-grid">
    <button
      v-for="cell in cells"
      :key="cell.palace"
      class="cell"
      :class="{ center: cell.palace === 5 }"
      @click="emit('select', cell.palace)"
    >
      <div class="head">
        <span class="dir">{{ cell.direction }}</span>
        <span class="tri serif">{{ cell.trigram }}</span>
      </div>
      <div class="stars">
        <span v-if="cell.shan !== undefined" class="star" :class="tone(cell.shan)">
          <i>山</i><b class="serif">{{ cell.shan }}</b>
        </span>
        <span v-if="cell.xiang !== undefined" class="star" :class="tone(cell.xiang)">
          <i>向</i><b class="serif">{{ cell.xiang }}</b>
        </span>
      </div>
      <div class="foot">
        <span v-if="cell.yun !== undefined">运{{ cell.yun }}</span>
        <span v-if="cell.annual !== undefined">年{{ cell.annual }}</span>
        <span v-if="cell.monthly !== undefined">月{{ cell.monthly }}</span>
      </div>
      <span v-if="cell.palace === 5 && showPattern" class="center-pattern serif">
        {{ chart.patternLabel }}
      </span>
    </button>
  </div>
</template>

<style scoped>
.palace-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.cell {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  min-height: 86px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffdf8;
  text-align: left;
}

.cell.center {
  background: var(--surface-2);
}

.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.dir {
  color: var(--ink-3);
  font-size: 11px;
}

.tri {
  color: var(--gold);
  font-size: 14px;
}

.stars {
  display: flex;
  gap: 8px;
}

.star {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  width: 34px;
  padding: 2px 0;
  border: 1px solid var(--line);
  border-radius: 17px;
  background: #fffefb;
}

.star i {
  font-style: normal;
  font-size: 10px;
  color: var(--muted);
}

.star b {
  font-size: 14px;
  font-weight: 600;
}

.star.good {
  background: var(--jade-soft);
  border-color: rgba(63, 107, 90, 0.3);
}

.star.gold {
  background: var(--gold-soft);
  border-color: rgba(176, 138, 79, 0.4);
}

.star.caution {
  background: var(--clay-soft);
  border-color: rgba(168, 68, 42, 0.3);
}

.foot {
  display: flex;
  gap: 8px;
  color: var(--muted);
  font-size: 11px;
}

.center-pattern {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 4px;
  text-align: center;
  color: var(--clay);
  font-size: 10px;
}
</style>
