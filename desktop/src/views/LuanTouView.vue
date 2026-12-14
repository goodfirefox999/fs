<script setup lang="ts">
/**
 * 峦头手动标注（桌面端）。
 *
 * 只做手动标注 + 规则判定：底图导入、立极点与北向标定、两点距离标定、
 * 点位 / 墙线 / 动线 / 户型轮廓、九宫叠加显示，以及缺角、穿堂、门灶相对、厕占中宫四类判定。
 * 判定结果只给「类型 + 方位 + 距离/夹角 + 依据」，不作吉凶判断，也不给调整建议。
 *
 * 图层按当前档案 id 独立存储（见 `../luantou/store.ts`）；未关联档案时不能标注。
 */
import { computed, reactive, ref } from 'vue'
import type { WorkbenchState } from '../workbench'
import { useLuanTouStore } from '../luantou/store'
import { loadImageFile } from '../luantou/image'
import { buildOverlay } from '@core/luantou/overlay'
import {
  LUANTOU_CAVEAT,
  LUANTOU_IMPLEMENTED,
  LUANTOU_UNIMPLEMENTED,
  judgeLuanTou,
} from '@core/luantou/judge'
import {
  DEFAULT_THRESHOLDS,
  LINE_KIND_LABELS,
  POINT_KINDS,
  POINT_KIND_FACING_HINT,
  POINT_KIND_LABELS,
  isExternalKind,
  makeElementId,
} from '@core/luantou/model'
import { distancePx, imageBearing, normalizeDeg } from '@core/luantou/geometry'
import { formatArea, formatDeg, formatMeters } from '@core/luantou/format'
import { EVIDENCE_LABELS, VERIFICATION_LABELS } from '@core/zeri/types'
import type { ImagePoint, LuanTouPointKind, LuanTouThresholds } from '@core/luantou/types'

const props = defineProps<{ state: WorkbenchState; archiveId: string; archiveTitle: string }>()
const emit = defineEmits<{ 'export-report': [] }>()

const store = reactive(useLuanTouStore())
const layer = computed(() => store.layer)
const result = computed(() => (layer.value ? judgeLuanTou(layer.value, props.state.sittingDeg) : null))
const overlay = computed(() =>
  layer.value && result.value ? buildOverlay(layer.value, result.value) : null,
)

type Tool = 'select' | 'origin' | 'axis' | 'scale' | 'point' | 'facing' | 'wall' | 'path' | 'outline'
type Selection =
  | { type: 'point'; id: string }
  | { type: 'line'; id: string }
  | { type: 'vertex'; index: number }

const TOOLS: Array<{ key: Tool; label: string; hint: string }> = [
  { key: 'select', label: '选择/移动', hint: '点选图元后可拖动；在右侧改属性或删除' },
  { key: 'origin', label: '立极点', hint: '在图上点立极点（九宫中心、方位与距离的基准）' },
  { key: 'axis', label: '坐向线', hint: '先在右侧选指向（坐山/向首），再在图上点该方向' },
  { key: 'scale', label: '比例尺', hint: '在图上依次点两个已知距离的点，再填实际距离（米）' },
  { key: 'point', label: '点位', hint: '点位置；选中的点位可再点「标朝向」' },
  { key: 'wall', label: '墙线', hint: '依次点两个端点' },
  { key: 'path', label: '动线', hint: '依次点两个端点' },
  { key: 'outline', label: '轮廓', hint: '逐个点顶点，结束时点「闭合轮廓」' },
]

const tool = ref<Tool>('select')
const pointKind = ref<LuanTouPointKind>('door')
const showGrid = ref(true)
const message = ref('')
const pending = ref<ImagePoint | null>(null)
const pendingScale = ref<{ ax: number; ay: number; bx: number; by: number } | null>(null)
const scaleMeters = ref<number | null>(null)
const selected = ref<Selection | null>(null)
const svgRef = ref<SVGSVGElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const toolHint = computed(() => TOOLS.find((item) => item.key === tool.value)?.hint ?? '')

const selectedPoint = computed(() => {
  const sel = selected.value
  if (sel?.type !== 'point') return null
  return layer.value?.points.find((item) => item.id === sel.id) ?? null
})
const selectedLine = computed(() => {
  const sel = selected.value
  if (sel?.type !== 'line') return null
  return layer.value?.lines.find((item) => item.id === sel.id) ?? null
})
const selectedReport = computed(() => {
  const point = selectedPoint.value
  if (!point) return null
  return result.value?.points.find((item) => item.id === point.id) ?? null
})

const canEdit = computed(() => !!layer.value && !store.readOnly)
const canSave = computed(() => canEdit.value && !!props.archiveId)

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function toImagePoint(event: MouseEvent | PointerEvent): ImagePoint | null {
  const svg = svgRef.value
  const viewBox = overlay.value?.viewBox
  if (!svg || !viewBox) return null
  const rect = svg.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return null
  const scale = Math.min(rect.width / viewBox.width, rect.height / viewBox.height)
  const offsetX = (rect.width - viewBox.width * scale) / 2
  const offsetY = (rect.height - viewBox.height * scale) / 2
  return {
    x: viewBox.x + (event.clientX - rect.left - offsetX) / scale,
    y: viewBox.y + (event.clientY - rect.top - offsetY) / scale,
  }
}

function pickTool(next: Tool) {
  tool.value = next
  pending.value = null
  message.value = ''
}

function onCanvasClick(event: MouseEvent) {
  const point = toImagePoint(event)
  if (!point || !layer.value) return
  if (!canEdit.value) {
    message.value = '标注层只读，无法修改'
    return
  }
  if (tool.value === 'origin') {
    store.mutate((draft) => {
      draft.calibration.origin = { x: round1(point.x), y: round1(point.y) }
    })
    message.value = '已标定立极点'
  } else if (tool.value === 'axis') {
    const origin = layer.value.calibration.origin
    if (!origin) {
      message.value = '先标定立极点，再标定坐向线'
      return
    }
    const deg = round1(imageBearing(origin, point))
    store.mutate((draft) => {
      draft.calibration.axisDeg = deg
      draft.calibration.northMode = 'sitting'
      draft.calibration.sittingDegAtCalibration = props.state.sittingDeg
    })
    message.value = `坐向线图上方位 ${deg}°，已按工作台坐山线度 ${props.state.sittingDeg}° 推得北向`
  } else if (tool.value === 'scale') {
    if (!pending.value) {
      pending.value = { x: round1(point.x), y: round1(point.y) }
      message.value = '再点第二个点'
      return
    }
    if (distancePx(pending.value, point) < 1) {
      message.value = '两点重合，请重新点'
      pending.value = null
      return
    }
    pendingScale.value = {
      ax: pending.value.x,
      ay: pending.value.y,
      bx: round1(point.x),
      by: round1(point.y),
    }
    pending.value = null
    message.value = '在右侧填入这两点的实际距离（米）后点「确定」'
  } else if (tool.value === 'point') {
    const id = makeElementId('pt')
    store.mutate((draft) => {
      draft.points.push({
        id,
        kind: pointKind.value,
        x: round1(point.x),
        y: round1(point.y),
        facingDeg: null,
      })
    })
    selected.value = { type: 'point', id }
    message.value = `已添加${POINT_KIND_LABELS[pointKind.value]}；点「标朝向」可在图上点选朝向`
  } else if (tool.value === 'facing') {
    const target = selectedPoint.value
    if (!target) {
      message.value = '先选中一个点位'
      tool.value = 'select'
      return
    }
    const deg = round1(imageBearing(target, point))
    const id = target.id
    store.mutate((draft) => {
      const item = draft.points.find((entry) => entry.id === id)
      if (item) item.facingDeg = deg
    })
    message.value = `已标朝向：图上方位 ${deg}°`
    tool.value = 'select'
  } else if (tool.value === 'wall' || tool.value === 'path') {
    if (!pending.value) {
      pending.value = { x: round1(point.x), y: round1(point.y) }
      message.value = '再点另一个端点'
      return
    }
    const start = pending.value
    pending.value = null
    if (distancePx(start, point) < 1) {
      message.value = '两端点重合，未添加'
      return
    }
    const id = makeElementId('ln')
    store.mutate((draft) => {
      draft.lines.push({
        id,
        kind: tool.value === 'wall' ? 'wall' : 'path',
        ax: start.x,
        ay: start.y,
        bx: round1(point.x),
        by: round1(point.y),
      })
    })
    selected.value = { type: 'line', id }
    message.value = `已添加${tool.value === 'wall' ? LINE_KIND_LABELS.wall : LINE_KIND_LABELS.path}`
  } else if (tool.value === 'outline') {
    store.mutate((draft) => {
      draft.outline.points.push({ x: round1(point.x), y: round1(point.y) })
      draft.outline.closed = false
    })
    selected.value = { type: 'vertex', index: (layer.value?.outline.points.length ?? 1) - 1 }
    message.value = `轮廓现有 ${layer.value?.outline.points.length ?? 0} 个顶点；结束时点「闭合轮廓」`
  }
}

interface DragState {
  kind: 'point' | 'vertex' | 'lineA' | 'lineB'
  id: string
  index: number
  moved: boolean
}

const drag = ref<DragState | null>(null)

function startDrag(
  kind: DragState['kind'],
  id: string,
  index: number,
  event: PointerEvent,
): void {
  event.stopPropagation()
  if (kind === 'point') selected.value = { type: 'point', id }
  else if (kind === 'vertex') selected.value = { type: 'vertex', index }
  else selected.value = { type: 'line', id }
  if (tool.value !== 'select' || !canEdit.value) return
  if (!store.beginDrag()) return
  drag.value = { kind, id, index, moved: false }
  svgRef.value?.setPointerCapture?.(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  const current = drag.value
  if (!current) return
  const point = toImagePoint(event)
  if (!point) return
  current.moved = true
  store.dragChange((draft) => {
    if (current.kind === 'point') {
      const item = draft.points.find((entry) => entry.id === current.id)
      if (item) {
        item.x = round1(point.x)
        item.y = round1(point.y)
      }
    } else if (current.kind === 'vertex') {
      const vertex = draft.outline.points[current.index]
      if (vertex) {
        vertex.x = round1(point.x)
        vertex.y = round1(point.y)
      }
    } else {
      const line = draft.lines.find((entry) => entry.id === current.id)
      if (!line) return
      if (current.kind === 'lineA') {
        line.ax = round1(point.x)
        line.ay = round1(point.y)
      } else {
        line.bx = round1(point.x)
        line.by = round1(point.y)
      }
    }
  })
}

function onPointerUp() {
  if (!drag.value) return
  store.endDrag(drag.value.moved)
  drag.value = null
}

/** 点线段本体只选中，不拖动：拖端点用「选择/移动」工具下的端点手柄。 */
function selectLine(id: string, event: PointerEvent): void {
  event.stopPropagation()
  selected.value = { type: 'line', id }
}

function beginFacing() {
  if (!selectedPoint.value) {
    message.value = '先选中一个点位'
    return
  }
  tool.value = 'facing'
  message.value = `在图上点「${POINT_KIND_LABELS[selectedPoint.value.kind]}」的${POINT_KIND_FACING_HINT[selectedPoint.value.kind]}方向`
}

function setPointKind(event: Event) {
  const point = selectedPoint.value
  const value = (event.target as HTMLSelectElement).value as LuanTouPointKind
  if (!point || !POINT_KINDS.includes(value)) return
  const id = point.id
  store.mutate((draft) => {
    const item = draft.points.find((entry) => entry.id === id)
    if (item) item.kind = value
  })
}

function setPointCoord(axis: 'x' | 'y', event: Event) {
  const point = selectedPoint.value
  const value = Number((event.target as HTMLInputElement).value)
  if (!point || !Number.isFinite(value)) return
  const id = point.id
  store.mutate((draft) => {
    const item = draft.points.find((entry) => entry.id === id)
    if (item) item[axis] = round1(value)
  })
}

function setPointFacing(event: Event) {
  const point = selectedPoint.value
  const raw = (event.target as HTMLInputElement).value.trim()
  const id = point?.id
  if (!id) return
  store.mutate((draft) => {
    const item = draft.points.find((entry) => entry.id === id)
    if (!item) return
    item.facingDeg = raw === '' ? null : round1(normalizeDeg(Number(raw)))
  })
}

function setLineKind(event: Event) {
  const line = selectedLine.value
  const value = (event.target as HTMLSelectElement).value
  if (!line || (value !== 'wall' && value !== 'path')) return
  const id = line.id
  store.mutate((draft) => {
    const item = draft.lines.find((entry) => entry.id === id)
    if (item) item.kind = value
  })
}

function removeSelected() {
  const sel = selected.value
  if (!sel) return
  store.mutate((draft) => {
    if (sel.type === 'point') draft.points = draft.points.filter((item) => item.id !== sel.id)
    else if (sel.type === 'line') draft.lines = draft.lines.filter((item) => item.id !== sel.id)
    else draft.outline.points.splice(sel.index, 1)
  })
  selected.value = null
}

function removePoint(id: string) {
  store.mutate((draft) => {
    draft.points = draft.points.filter((item) => item.id !== id)
  })
  if (selected.value?.type === 'point' && selected.value.id === id) selected.value = null
}

function removeLine(id: string) {
  store.mutate((draft) => {
    draft.lines = draft.lines.filter((item) => item.id !== id)
  })
  if (selected.value?.type === 'line' && selected.value.id === id) selected.value = null
}

function closeOutline() {
  if ((layer.value?.outline.points.length ?? 0) < 3) {
    message.value = '轮廓至少要 3 个顶点才能闭合'
    return
  }
  store.mutate((draft) => {
    draft.outline.closed = true
  })
  message.value = '轮廓已闭合，可以判缺角'
}

function reopenOutline() {
  store.mutate((draft) => {
    draft.outline.closed = false
  })
}

function popVertex() {
  store.mutate((draft) => {
    draft.outline.points.pop()
    draft.outline.closed = false
  })
  selected.value = null
}

function clearOutline() {
  store.mutate((draft) => {
    draft.outline = { points: [], closed: false }
  })
  selected.value = null
}

function setAxisPoints(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (value !== 'sitting' && value !== 'facing') return
  store.mutate((draft) => {
    draft.calibration.axisPoints = value
    draft.calibration.sittingDegAtCalibration = props.state.sittingDeg
  })
}

function clearAxis() {
  store.mutate((draft) => {
    draft.calibration.axisDeg = null
  })
}

function setNorthMode(mode: 'sitting' | 'manual') {
  const current = result.value?.north.northDeg ?? 0
  store.mutate((draft) => {
    draft.calibration.northMode = mode
    if (mode === 'manual' && draft.calibration.northDeg === null) {
      draft.calibration.northDeg = round1(current)
    }
  })
}

function setManualNorth(event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(value)) return
  store.mutate((draft) => {
    draft.calibration.northMode = 'manual'
    draft.calibration.northDeg = round1(normalizeDeg(value))
  })
}

function clearOrigin() {
  store.mutate((draft) => {
    draft.calibration.origin = null
  })
}

function confirmScale() {
  const target = pendingScale.value
  const meters = Number(scaleMeters.value)
  if (!target) {
    message.value = '先用「比例尺」工具在图上点两个点'
    return
  }
  if (!(meters > 0)) {
    message.value = '请填入大于 0 的实际距离（米）'
    return
  }
  store.mutate((draft) => {
    draft.calibration.scale = { ...target, meters }
  })
  pendingScale.value = null
  scaleMeters.value = null
  message.value = `比例尺已标定：${meters} m`
}

function clearScale() {
  store.mutate((draft) => {
    draft.calibration.scale = null
  })
  pendingScale.value = null
  scaleMeters.value = null
}

function setThreshold(key: keyof LuanTouThresholds, event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(value) || value <= 0) {
    message.value = '阈值必须是大于 0 的数'
    return
  }
  if (key === 'missingRatio' && value > 1) {
    message.value = '缺角比例阈值不能大于 1'
    return
  }
  if (key !== 'missingRatio' && value > 180) {
    message.value = '夹角阈值不能大于 180°'
    return
  }
  store.mutate((draft) => {
    draft.thresholds[key] = value
  })
}

function resetThresholds() {
  store.mutate((draft) => {
    draft.thresholds = { ...DEFAULT_THRESHOLDS }
  })
  message.value = '阈值已恢复默认值（经验口径）'
}

async function onImagePicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const loaded = await loadImageFile(file)
    store.mutate((draft) => {
      draft.image = loaded
    })
    message.value = `已导入底图 ${loaded.name}（${loaded.width}×${loaded.height}），只存本机、不上传`
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
}

function clearImage() {
  store.mutate((draft) => {
    draft.image = null
  })
}

async function saveLayer() {
  const ok = await store.save()
  message.value = ok ? '标注层已保存' : store.errorMessage || '保存失败'
}

function undoStep() {
  if (store.undo()) message.value = '已撤销上一步'
}

function thresholdText(key: keyof LuanTouThresholds): string {
  const item = result.value?.thresholds.find((entry) => entry.key === key)
  if (!item) return ''
  return item.unit === '比例' ? `${(item.value * 100).toFixed(1)}%` : `${item.value.toFixed(1)}°`
}
</script>

<template>
  <section class="luantou">
    <header class="bar">
      <div class="left">
        <span class="serif title">峦头</span>
        <span class="muted">手动标注 · 四类判定</span>
        <template v-if="archiveId">
          <span class="chip">归属：{{ archiveTitle || archiveId }}</span>
          <span v-if="store.readOnly" class="chip bad">只读</span>
          <span v-else-if="store.dirty" class="chip warn">有未保存改动</span>
          <span v-else class="chip ok">已保存</span>
        </template>
        <span v-else class="chip warn">先保存档案才有归属</span>
      </div>
      <div class="right">
        <button class="btn" :disabled="!store.canUndo()" @click="undoStep">撤销</button>
        <button class="btn primary" :disabled="!canSave || store.saving" @click="saveLayer">
          {{ store.saving ? '保存中…' : '保存标注层' }}
        </button>
        <button class="btn" :disabled="!archiveId" @click="emit('export-report')">
          窗口报告（含峦头节）
        </button>
      </div>
    </header>

    <p v-if="store.errorMessage" class="alert bad">{{ store.errorMessage }}</p>

    <div v-if="!archiveId" class="empty">
      <p class="serif">当前工作台未关联档案</p>
      <p class="muted">
        标注层按档案归属存储：先到「档案」页把当前工作台保存为档案，再回来标注。
        标注层只存本机、不进档案的输入哈希；导出档案 JSON 不含标注层。
      </p>
    </div>

    <template v-else-if="layer && result && overlay">
      <div class="toolbar">
        <div class="tools">
          <button
            v-for="item in TOOLS"
            :key="item.key"
            class="tool"
            :class="{ on: tool === item.key }"
            :disabled="!canEdit"
            @click="pickTool(item.key)"
          >
            {{ item.label }}
          </button>
        </div>
        <label v-if="tool === 'point'" class="inline">
          <span class="muted">点位类型</span>
          <select v-model="pointKind" class="select mini">
            <option v-for="kind in POINT_KINDS" :key="kind" :value="kind">
              {{ POINT_KIND_LABELS[kind] }}{{ isExternalKind(kind) ? '（仅标注）' : '' }}
            </option>
          </select>
        </label>
        <label class="inline">
          <input v-model="showGrid" type="checkbox" />
          <span class="muted">九宫叠加</span>
        </label>
        <span class="hint muted">{{ toolHint }}</span>
      </div>

      <p v-if="message" class="alert ok">{{ message }}</p>

      <div class="stage">
        <div class="canvas-wrap">
          <svg
            ref="svgRef"
            class="canvas"
            :viewBox="`${overlay.viewBox.x} ${overlay.viewBox.y} ${overlay.viewBox.width} ${overlay.viewBox.height}`"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
          >
            <rect
              class="bg"
              :x="overlay.viewBox.x"
              :y="overlay.viewBox.y"
              :width="overlay.viewBox.width"
              :height="overlay.viewBox.height"
              fill="transparent"
              @click="onCanvasClick"
            />
            <image
              v-if="overlay.image"
              :href="overlay.image.href"
              :x="overlay.image.x"
              :y="overlay.image.y"
              :width="overlay.image.width"
              :height="overlay.image.height"
              preserveAspectRatio="none"
            />
            <g v-if="showGrid && overlay.cells.length" class="grid">
              <g v-for="cell in overlay.cells" :key="cell.palace">
                <polygon :points="cell.points" class="cell" />
                <text :x="cell.cx" :y="cell.cy" class="cell-label">{{ cell.label }}</text>
              </g>
            </g>
            <polygon v-if="overlay.boundingRect" :points="overlay.boundingRect" class="bbox" />
            <polygon
              v-if="overlay.outline"
              :points="overlay.outline.points"
              :class="['outline', { closed: overlay.outline.closed }]"
            />
            <g class="lines">
              <line
                v-for="line in overlay.lines"
                :key="line.id"
                :x1="line.x1"
                :y1="line.y1"
                :x2="line.x2"
                :y2="line.y2"
                :class="['seg', line.kind, { on: selected?.type === 'line' && selected.id === line.id }]"
                @pointerdown="selectLine(line.id, $event)"
              />
            </g>
            <g v-if="overlay.axis" class="axis">
              <line :x1="overlay.axis.x1" :y1="overlay.axis.y1" :x2="overlay.axis.x2" :y2="overlay.axis.y2" />
              <text :x="overlay.axis.x2" :y="overlay.axis.y2" class="mark">
                {{ layer.calibration.axisPoints === 'sitting' ? '坐' : '向' }}
              </text>
            </g>
            <g v-if="overlay.northArrow" class="north">
              <line
                :x1="overlay.northArrow.x1"
                :y1="overlay.northArrow.y1"
                :x2="overlay.northArrow.x2"
                :y2="overlay.northArrow.y2"
              />
              <text :x="overlay.northArrow.x2" :y="overlay.northArrow.y2" class="mark">北</text>
            </g>
            <g v-if="overlay.scale" class="scale">
              <line :x1="overlay.scale.x1" :y1="overlay.scale.y1" :x2="overlay.scale.x2" :y2="overlay.scale.y2" />
              <text :x="overlay.scale.x2" :y="overlay.scale.y2" class="mark">{{ overlay.scale.label }}</text>
            </g>
            <circle
              v-if="overlay.origin"
              :cx="overlay.origin.x"
              :cy="overlay.origin.y"
              r="6"
              class="origin"
            />
            <g v-for="point in overlay.points" :key="point.id" class="pt">
              <line
                v-if="point.facingX !== null && point.facingY !== null"
                :x1="point.x"
                :y1="point.y"
                :x2="point.facingX"
                :y2="point.facingY"
                class="facing"
              />
              <circle
                :cx="point.x"
                :cy="point.y"
                r="7"
                :class="['dot', point.kind, { on: selected?.type === 'point' && selected.id === point.id }]"
                @pointerdown="startDrag('point', point.id, -1, $event)"
              />
              <text :x="point.x + 10" :y="point.y - 10" class="pt-label">
                {{ point.label }}{{ point.judged ? '' : '（仅标注）' }}
              </text>
            </g>
            <template v-if="tool === 'select' && canEdit">
              <circle
                v-for="(vertex, index) in layer.outline.points"
                :key="`v-${index}`"
                :cx="vertex.x"
                :cy="vertex.y"
                r="4"
                :class="['handle', { on: selected?.type === 'vertex' && selected.index === index }]"
                @pointerdown="startDrag('vertex', '', index, $event)"
              />
              <template v-for="line in overlay.lines" :key="`h-${line.id}`">
                <circle
                  :cx="line.x1"
                  :cy="line.y1"
                  r="4"
                  class="handle"
                  @pointerdown="startDrag('lineA', line.id, -1, $event)"
                />
                <circle
                  :cx="line.x2"
                  :cy="line.y2"
                  r="4"
                  class="handle"
                  @pointerdown="startDrag('lineB', line.id, -1, $event)"
                />
              </template>
            </template>
            <circle v-if="pending" :cx="pending.x" :cy="pending.y" r="5" class="pending" />
          </svg>
        </div>

        <aside class="panel scroll">
          <section v-if="selectedPoint" class="card selected-card">
            <div class="card-title"><span>选中点位</span></div>
            <div class="field">
              <label class="field-label">类型</label>
              <select class="select" :value="selectedPoint.kind" @change="setPointKind">
                <option v-for="kind in POINT_KINDS" :key="kind" :value="kind">
                  {{ POINT_KIND_LABELS[kind] }}{{ isExternalKind(kind) ? '（仅标注）' : '' }}
                </option>
              </select>
            </div>
            <div class="field two">
              <label class="field-label">
                x
                <input
                  class="input"
                  type="number"
                  step="1"
                  :value="selectedPoint.x"
                  @change="setPointCoord('x', $event)"
                />
              </label>
              <label class="field-label">
                y
                <input
                  class="input"
                  type="number"
                  step="1"
                  :value="selectedPoint.y"
                  @change="setPointCoord('y', $event)"
                />
              </label>
            </div>
            <div class="field">
              <label class="field-label">
                朝向角（图上方位，图上正上方为 0°、顺时针）：{{ POINT_KIND_FACING_HINT[selectedPoint.kind] }}
              </label>
              <div class="seg-row">
                <input
                  class="input"
                  type="number"
                  step="0.1"
                  min="0"
                  max="359.9"
                  placeholder="未标朝向"
                  :value="selectedPoint.facingDeg ?? ''"
                  @change="setPointFacing"
                />
                <button class="btn mini" :disabled="!canEdit" @click="beginFacing">标朝向</button>
              </div>
            </div>
            <dl v-if="selectedReport" class="readout">
              <div>
                <dt>落宫</dt>
                <dd>{{ selectedReport.palaceLabel }}</dd>
              </div>
              <div>
                <dt>方位</dt>
                <dd>{{ selectedReport.bearingLabel }}</dd>
              </div>
              <div>
                <dt>距立极点</dt>
                <dd>{{ formatMeters(selectedReport.distanceMeters) }}</dd>
              </div>
              <div>
                <dt>朝向</dt>
                <dd>{{ selectedReport.facingLabel }}</dd>
              </div>
            </dl>
            <button class="btn mini danger" :disabled="!canEdit" @click="removeSelected">删除该点位</button>
          </section>

          <section v-if="selectedLine" class="card selected-card">
            <div class="card-title"><span>选中线段</span></div>
            <div class="field">
              <label class="field-label">类型</label>
              <select class="select" :value="selectedLine.kind" @change="setLineKind">
                <option value="wall">{{ LINE_KIND_LABELS.wall }}</option>
                <option value="path">{{ LINE_KIND_LABELS.path }}</option>
              </select>
            </div>
            <p class="tip">
              端点 A ({{ selectedLine.ax }}, {{ selectedLine.ay }}) · 端点 B ({{ selectedLine.bx }},
              {{ selectedLine.by }})；在「选择/移动」工具下可拖端点。
            </p>
            <button class="btn mini danger" :disabled="!canEdit" @click="removeSelected">删除该线段</button>
          </section>

          <section class="card">
            <div class="card-title"><span>标定</span></div>
            <dl class="readout">
              <div>
                <dt>立极点</dt>
                <dd>
                  <template v-if="layer.calibration.origin">
                    ({{ layer.calibration.origin.x }}, {{ layer.calibration.origin.y }})
                    <button class="linkbtn" :disabled="!canEdit" @click="clearOrigin">清除</button>
                  </template>
                  <template v-else>
                    未标定
                    <button class="linkbtn" :disabled="!canEdit" @click="pickTool('origin')">去标定</button>
                  </template>
                </dd>
              </div>
              <div>
                <dt>工作台坐山线度</dt>
                <dd class="serif">{{ state.sittingDeg }}°（真北）</dd>
              </div>
              <div>
                <dt>图上坐向线</dt>
                <dd>
                  <template v-if="layer.calibration.axisDeg !== null">
                    {{ layer.calibration.axisDeg }}°
                    <button class="linkbtn" :disabled="!canEdit" @click="clearAxis">清除</button>
                  </template>
                  <template v-else>
                    未标定
                    <button class="linkbtn" :disabled="!canEdit" @click="pickTool('axis')">去标定</button>
                  </template>
                </dd>
              </div>
            </dl>
            <div class="field">
              <label class="field-label">坐向线指向</label>
              <select
                class="select"
                :value="layer.calibration.axisPoints"
                :disabled="!canEdit"
                @change="setAxisPoints"
              >
                <option value="sitting">坐山方向</option>
                <option value="facing">向首方向</option>
              </select>
            </div>
            <div class="field">
              <label class="field-label">北向来源</label>
              <div class="seg-row">
                <button
                  class="btn mini"
                  :class="{ on: layer.calibration.northMode === 'sitting' }"
                  :disabled="!canEdit"
                  @click="setNorthMode('sitting')"
                >
                  按坐向读数
                </button>
                <button
                  class="btn mini"
                  :class="{ on: layer.calibration.northMode === 'manual' }"
                  :disabled="!canEdit"
                  @click="setNorthMode('manual')"
                >
                  手动指定
                </button>
              </div>
              <input
                v-if="layer.calibration.northMode === 'manual'"
                class="input"
                type="number"
                step="0.1"
                min="0"
                max="359.9"
                :value="layer.calibration.northDeg ?? ''"
                :disabled="!canEdit"
                @change="setManualNorth"
              />
            </div>
            <p class="tip">{{ result.north.note }}</p>

            <div class="field">
              <label class="field-label">比例尺（两点标定）</label>
              <p class="tip">{{ result.scaleNote }}</p>
              <div v-if="pendingScale" class="scale-row">
                <input
                  v-model.number="scaleMeters"
                  class="input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="实际距离（米）"
                />
                <button class="btn mini" @click="confirmScale">确定</button>
              </div>
              <button
                v-if="layer.calibration.scale"
                class="linkbtn"
                :disabled="!canEdit"
                @click="clearScale"
              >
                清除比例尺
              </button>
            </div>
            <p class="tip">{{ result.gridNote }}</p>
          </section>

          <section class="card">
            <div class="card-title"><span>底图</span></div>
            <p class="tip">
              导入后在本机降采样（长边 ≤ 1600 像素）并转 data URL 存入标注层，只存本机、不上传；
              报告导出时内嵌或写明「底图未内嵌」。
            </p>
            <input
              ref="fileInput"
              class="hidden-file"
              type="file"
              accept="image/*"
              @change="onImagePicked"
            />
            <div class="seg-row">
              <button class="btn mini" :disabled="!canEdit" @click="fileInput?.click()">导入底图…</button>
              <button
                v-if="layer.image"
                class="btn mini"
                :disabled="!canEdit"
                @click="clearImage"
              >
                清除底图
              </button>
            </div>
            <p v-if="layer.image" class="tip">
              当前：{{ layer.image.name }}（{{ layer.image.width }}×{{ layer.image.height }}）
            </p>
          </section>

          <section class="card">
            <div class="card-title"><span>图元</span></div>
            <p class="tip">
              点位 {{ layer.points.length }} · 线段 {{ layer.lines.length }}（墙线
              {{ layer.lines.filter((line) => line.kind === 'wall').length }}、动线
              {{ layer.lines.filter((line) => line.kind === 'path').length }}）
            </p>
            <ul v-if="layer.points.length" class="items">
              <li v-for="item in result.points" :key="item.id" :class="{ on: selected?.type === 'point' && selected.id === item.id }">
                <button class="item-main" @click="selected = { type: 'point', id: item.id }">
                  <b>{{ item.label }}</b>
                  <span class="muted">{{ item.palaceLabel }}</span>
                  <span class="muted">{{ formatMeters(item.distanceMeters) }}</span>
                </button>
                <button class="linkbtn danger" :disabled="!canEdit" @click="removePoint(item.id)">删</button>
              </li>
            </ul>
            <ul v-if="layer.lines.length" class="items">
              <li v-for="line in layer.lines" :key="line.id" :class="{ on: selected?.type === 'line' && selected.id === line.id }">
                <button class="item-main" @click="selected = { type: 'line', id: line.id }">
                  <b>{{ LINE_KIND_LABELS[line.kind] }}</b>
                  <span class="muted">({{ line.ax }}, {{ line.ay }}) → ({{ line.bx }}, {{ line.by }})</span>
                </button>
                <button class="linkbtn danger" :disabled="!canEdit" @click="removeLine(line.id)">删</button>
              </li>
            </ul>
            <div class="outline-box">
              <p class="tip">
                户型轮廓：{{ layer.outline.points.length }} 个顶点 ·
                {{ layer.outline.closed ? '已闭合' : '未闭合（缺角不判定）' }}
                <template v-if="result.boundingRect">
                  · 外接矩形面积 {{ formatArea(result.boundingRect.areaPx2, result.metersPerPixel) }}
                </template>
              </p>
              <div class="seg-row">
                <button
                  class="btn mini"
                  :disabled="!canEdit || layer.outline.closed || layer.outline.points.length < 3"
                  @click="closeOutline"
                >
                  闭合轮廓
                </button>
                <button
                  class="btn mini"
                  :disabled="!canEdit || !layer.outline.closed"
                  @click="reopenOutline"
                >
                  重新开口
                </button>
                <button
                  class="btn mini"
                  :disabled="!canEdit || !layer.outline.points.length"
                  @click="popVertex"
                >
                  撤销顶点
                </button>
                <button
                  class="btn mini danger"
                  :disabled="!canEdit || !layer.outline.points.length"
                  @click="clearOutline"
                >
                  清空
                </button>
              </div>
            </div>
          </section>

          <section class="card">
            <div class="card-title"><span>判定</span></div>
            <p class="tip">{{ LUANTOU_CAVEAT }}</p>
            <ul v-if="result.findings.length" class="findings">
              <li
                v-for="finding in result.findings"
                :key="finding.id"
                :class="{ dim: finding.inThreshold === false }"
              >
                <div class="f-head">
                  <b class="serif">{{ finding.name }}</b>
                  <span class="chip">{{ finding.directionLabel }}</span>
                  <span v-if="finding.threshold" class="chip" :class="finding.inThreshold ? 'on' : 'muted'">
                    {{ finding.inThreshold ? '在阈值内' : finding.inThreshold === null ? '无法判定' : '未在阈值内' }}
                  </span>
                </div>
                <div class="f-q">
                  距离 {{ formatMeters(finding.distanceMeters) }} · 夹角 {{ formatDeg(finding.angleDeg) }}
                  <template v-if="finding.area">
                    · 缺 {{ formatArea(finding.area.missingPx2, result.metersPerPixel) }}
                  </template>
                </div>
                <p class="basis">{{ finding.basis }}</p>
                <p class="src">
                  出处：{{ finding.source.title }} · {{ EVIDENCE_LABELS[finding.evidence] }} ·
                  {{ VERIFICATION_LABELS[finding.verification] }}
                </p>
                <p v-if="finding.threshold" class="src">
                  阈值出处：{{ finding.threshold.source.title }}
                </p>
              </li>
            </ul>
            <div v-else class="no-hit">
              <p class="serif">本次标注未命中已实现判定</p>
              <p class="tip">已实现：{{ LUANTOU_IMPLEMENTED.join('；') }}</p>
            </div>
            <ul v-if="result.notes.length" class="notes">
              <li v-for="(note, index) in result.notes" :key="index">{{ note }}</li>
            </ul>
          </section>

          <section class="card">
            <div class="card-title"><span>阈值与出处</span></div>
            <div v-for="item in result.thresholds" :key="item.key" class="field">
              <label class="field-label">
                {{ item.label }}（当前 {{ thresholdText(item.key) }}）
              </label>
              <input
                class="input"
                type="number"
                :step="item.unit === '比例' ? 0.01 : 1"
                :min="item.unit === '比例' ? 0.01 : 1"
                :max="item.unit === '比例' ? 1 : 180"
                :value="item.value"
                :disabled="!canEdit"
                @change="setThreshold(item.key, $event)"
              />
              <p class="tip">{{ item.description }}</p>
              <p class="src">
                {{ item.source.title }} · {{ EVIDENCE_LABELS[item.evidence] }} ·
                {{ VERIFICATION_LABELS[item.verification] }}
              </p>
            </div>
            <button class="btn mini" :disabled="!canEdit" @click="resetThresholds">恢复默认值</button>
          </section>

          <section class="card">
            <div class="card-title"><span>口径与未做事项</span></div>
            <p class="tip">已实现：{{ LUANTOU_IMPLEMENTED.join('；') }}</p>
            <ul class="notes">
              <li v-for="(item, index) in LUANTOU_UNIMPLEMENTED" :key="index">{{ item }}</li>
            </ul>
          </section>
        </aside>
      </div>
    </template>

    <div v-else class="empty"><p class="muted">正在读取标注层…</p></div>
  </section>
</template>

<style scoped>
.luantou {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
}

.bar {
  display: flex;
  align-items: center;
  gap: 12px;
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

.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
}

.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tool {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-2);
  font-size: 12px;
}

.tool.on {
  border-color: var(--jade);
  background: var(--jade-soft);
  color: var(--jade);
}

.tool:disabled {
  opacity: 0.5;
  cursor: default;
}

.inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.select.mini {
  width: auto;
  padding: 3px 6px;
  font-size: 12px;
}

.hint {
  font-size: 11px;
}

.stage {
  flex: 1;
  display: flex;
  gap: 12px;
  min-height: 0;
}

.canvas-wrap {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #fff;
  overflow: hidden;
}

.canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  user-select: none;
}

.panel {
  width: 360px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-right: 2px;
}

.card {
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
}

.card-title {
  font-family: var(--serif);
  font-size: 14px;
  margin-bottom: 8px;
}

.field {
  margin-bottom: 10px;
}

.field.two {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.field-label {
  display: block;
  color: var(--muted);
  font-size: 11px;
  margin-bottom: 4px;
}

.seg-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.scale-row {
  display: flex;
  gap: 6px;
  margin-top: 6px;
}

.btn.mini {
  padding: 4px 10px;
  font-size: 12px;
}

.btn.mini.on {
  border-color: var(--jade);
  background: var(--jade-soft);
  color: var(--jade);
}

.btn.mini.danger {
  color: var(--clay);
}

.linkbtn {
  border: none;
  background: none;
  color: var(--jade);
  padding: 0 4px;
  font-size: 11px;
}

.linkbtn.danger {
  color: var(--clay);
}

.linkbtn:disabled {
  opacity: 0.5;
  cursor: default;
}

.readout {
  margin: 0 0 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.readout > div {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  padding-bottom: 4px;
  border-bottom: 1px dashed var(--line);
}

.readout dt {
  color: var(--muted);
  flex-shrink: 0;
}

.readout dd {
  margin: 0;
  text-align: right;
}

.tip {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.6;
}

.src {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.5;
}

.alert {
  margin: 0;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
}

.alert.bad {
  color: var(--clay);
  background: var(--clay-soft);
}

.alert.ok {
  color: var(--jade);
  background: var(--jade-soft);
}

.empty {
  padding: 40px 16px;
  text-align: center;
  border: 1px dashed var(--line);
  border-radius: 10px;
}

.empty p {
  margin: 4px 0;
}

.hidden-file {
  display: none;
}

.items {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.items li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border-radius: 6px;
  border: 1px solid transparent;
}

.items li.on {
  border-color: var(--jade);
  background: var(--jade-soft);
}

.item-main {
  flex: 1;
  display: flex;
  gap: 8px;
  align-items: baseline;
  border: none;
  background: none;
  text-align: left;
  padding: 0;
  font-size: 12px;
}

.outline-box {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.findings {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.findings li {
  padding-bottom: 8px;
  border-bottom: 1px dashed var(--line);
}

.findings li.dim {
  opacity: 0.72;
}

.f-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.f-q {
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-2);
}

.basis {
  margin: 4px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--ink-2);
}

.no-hit {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface-2);
}

.no-hit p {
  margin: 0;
}

.notes {
  margin: 8px 0 0;
  padding-left: 18px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.6;
}

/* SVG 图元：底图与纯展示图层不拦点击，否则点在图上落不到画布（点击只由 .bg 接收） */
.canvas image,
.cell,
.bbox,
.outline,
.axis,
.north,
.scale,
.facing,
.origin,
.pending {
  pointer-events: none;
}

.cell {
  fill: rgba(63, 107, 90, 0.04);
  stroke: rgba(63, 107, 90, 0.55);
  stroke-width: 1;
  stroke-dasharray: 6 4;
}

.cell-label {
  font-size: 13px;
  fill: rgba(63, 107, 90, 0.75);
  text-anchor: middle;
  dominant-baseline: middle;
  pointer-events: none;
}

.bbox {
  fill: none;
  stroke: rgba(176, 138, 79, 0.8);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.outline {
  fill: rgba(43, 38, 32, 0.05);
  stroke: #2b2620;
  stroke-width: 2;
  stroke-dasharray: 8 5;
}

.outline.closed {
  stroke-dasharray: none;
}

.seg {
  stroke: #5e5548;
  stroke-width: 3;
  stroke-linecap: round;
}

.seg.path {
  stroke: #b08a4f;
  stroke-dasharray: 8 6;
}

.seg.on {
  stroke: #3f6b5a;
}

.axis line {
  stroke: #b08a4f;
  stroke-width: 2;
}

.north line {
  stroke: #a8442a;
  stroke-width: 2;
}

.scale line {
  stroke: #2b2620;
  stroke-width: 2;
}

.mark {
  font-size: 13px;
  fill: #2b2620;
  paint-order: stroke;
  stroke: #fff;
  stroke-width: 3px;
}

.origin {
  fill: #a8442a;
  stroke: #fff;
  stroke-width: 2;
}

.facing {
  stroke: #3f6b5a;
  stroke-width: 2;
}

.dot {
  fill: #3f6b5a;
  stroke: #fff;
  stroke-width: 2;
  cursor: pointer;
}

.dot.on {
  fill: #a8442a;
}

.dot.road_bow,
.dot.sharp_corner,
.dot.tian_zhan,
.dot.open_mouth {
  fill: #8a7f70;
}

.pt-label {
  font-size: 12px;
  fill: #2b2620;
  paint-order: stroke;
  stroke: #fff;
  stroke-width: 3px;
  pointer-events: none;
}

.handle {
  fill: #fff;
  stroke: #3f6b5a;
  stroke-width: 1.5;
  cursor: move;
}

.handle.on {
  fill: #3f6b5a;
}

.pending {
  fill: none;
  stroke: #a8442a;
  stroke-width: 2;
}
</style>
