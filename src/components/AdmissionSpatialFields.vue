<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Maximize2, Minimize2, Pencil, Trash2 } from 'lucide-vue-next'
import AdminSelect from './AdminSelect.vue'
import AdmissionSpatialMap from './AdmissionSpatialMap.vue'
import { airportFences, routeLength, spatialConflicts, spatialLabels, spatialRuleError, type AirportPoint, type SpatialRule } from '@/data/admissionSpatial'
import { newLocalId } from '@/services/airportStore'
import type { Severity } from '@/types'

const rules = defineModel<SpatialRule[]>({ required: true })
const props = defineProps<{ fitHeight?: boolean; dashboardOverview?: boolean }>()
const kind = ref<'polygon' | 'route'>()
const editing = ref<string>()
const points = ref<AirportPoint[]>([])
const name = ref('')
const note = ref('')
const severity = ref<Severity>('一般')
const buffer = ref<number | string>('')
const confirmSeconds = ref<number | string>('')
const error = ref('')
const drawingWorkspace = ref<HTMLDivElement>()
const nativeFullscreen = ref(false)
const expanded = ref(false)
const fullscreen = computed(() => nativeFullscreen.value || expanded.value)
const conflicts = computed(() => spatialConflicts(rules.value))
const editingRule = computed(() => rules.value.find(rule => rule.id === editing.value))
const mapRules = computed(() => rules.value.filter(rule => rule.id !== editing.value))

function toggleFence(rule: SpatialRule) {
  rules.value = rules.value.some(item => item.id === rule.id)
    ? rules.value.filter(item => item.id !== rule.id) : [...rules.value, rule]
}
function start(next: 'polygon' | 'route', rule?: SpatialRule) {
  editing.value = rule?.id
  kind.value = next
  points.value = rule ? (rule.kind === 'polygon' ? rule.coordinates.slice(0, -1) : [...rule.coordinates]) : []
  name.value = rule?.name ?? ''
  note.value = rule?.note ?? ''
  severity.value = rule?.severity ?? '一般'
  buffer.value = rule?.kind === 'route' ? rule.buffer : ''
  confirmSeconds.value = rule?.kind === 'route' ? rule.confirmSeconds : 0
  error.value = ''
}
function cancel() { kind.value = undefined; editing.value = undefined; error.value = '' }
function move(index: number, point: AirportPoint) {
  points.value = points.value.map((previous, position) => index === position ? point : previous)
}
function save() {
  if (!kind.value) return
  const base = { id: editing.value ?? newLocalId(), name: name.value.trim(), note: note.value.trim(), severity: severity.value }
  const rule: SpatialRule = kind.value === 'route'
    ? { ...base, kind: 'route', coordinates: [...points.value], buffer: Number(buffer.value), confirmSeconds: Number(confirmSeconds.value) }
    : { ...base, kind: 'polygon', coordinates: points.value.length ? [...points.value, points.value[0]] : [] }
  error.value = spatialRuleError(rule)
  if (error.value) return
  rules.value = editing.value ? rules.value.map(item => item.id === editing.value ? rule : item) : [...rules.value, rule]
  cancel()
}

function updateFullscreen() {
  nativeFullscreen.value = Boolean(drawingWorkspace.value && document.fullscreenElement === drawingWorkspace.value)
}

async function toggleFullscreen() {
  const workspace = drawingWorkspace.value
  if (!workspace) return
  if (expanded.value) {
    expanded.value = false
    return
  }
  if (nativeFullscreen.value) {
    await document.exitFullscreen()
    return
  }
  try {
    if (document.fullscreenEnabled && workspace.requestFullscreen) await workspace.requestFullscreen()
    else expanded.value = true
  } catch {
    expanded.value = true
  }
}

function closeExpanded(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !expanded.value || event.defaultPrevented || drawingWorkspace.value?.querySelector(':popover-open')) return
  expanded.value = false
}

onMounted(() => {
  document.addEventListener('fullscreenchange', updateFullscreen)
  document.addEventListener('keydown', closeExpanded)
})
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', updateFullscreen)
  document.removeEventListener('keydown', closeExpanded)
})
defineExpose({ isDrawing: () => Boolean(kind.value) })
</script>

<template>
  <div class="spatial-fields" :class="{ 'is-fit': fitHeight }">
    <div class="spatial-options">
      <fieldset>
        <legend>已有围栏禁区</legend>
        <label v-for="fence in airportFences" :key="fence.id">
          <input type="checkbox" :checked="rules.some(rule => rule.id === fence.id)" @change="toggleFence(fence)" />{{ fence.name }}
        </label>
      </fieldset>
      <ul v-if="rules.length" class="spatial-rules">
        <li v-for="rule in rules" :key="rule.id">
          <div><strong>{{ rule.name }}</strong><small>{{ spatialLabels[rule.kind] }} · {{ rule.severity }}<template v-if="rule.kind === 'route'"> · {{ Math.round(routeLength(rule.coordinates)) }} 米 · 允许偏离 {{ rule.buffer }} 米<template v-if="!props.fitHeight"> · 确认 {{ rule.confirmSeconds }} 秒</template></template></small></div>
          <button v-if="rule.kind !== 'fence'" type="button" class="alarm-icon-button" title="编辑规则"
            :aria-label="'编辑' + rule.name" :disabled="!!kind" @click="start(rule.kind, rule)"><Pencil :size="16" aria-hidden="true" /></button>
          <button type="button" class="alarm-icon-button remove-rule" title="移除规则"
            :aria-label="'移除' + rule.name" :disabled="editingRule?.id === rule.id"
            @click="rules = rules.filter(item => item.id !== rule.id)"><Trash2 :size="16" aria-hidden="true" /></button>
        </li>
      </ul>
      <p v-for="conflict in conflicts" :key="conflict" class="spatial-warning">{{ conflict }}，研判时禁区规则优先。</p>
    </div>
    <div ref="drawingWorkspace" class="spatial-draw" :class="{ 'is-fullscreen': fullscreen }">
      <div class="spatial-draw-controls">
        <div class="spatial-toolbar" role="group" aria-label="地图绘制操作">
          <button type="button" class="review-secondary" :disabled="!!kind" @click="start('polygon')">绘制禁区</button>
          <button type="button" class="review-secondary" :disabled="!!kind" @click="start('route')">绘制路径</button>
          <template v-if="kind">
            <button type="button" class="review-secondary" :disabled="!points.length" @click="points = points.slice(0, -1)">撤销顶点</button>
            <button type="button" class="review-secondary" :disabled="!points.length" @click="points = []">重新绘制</button>
            <button type="button" class="review-secondary" @click="cancel">取消绘制</button>
            <button type="button" class="review-primary" @click="save">完成绘制</button>
          </template>
          <button v-if="fitHeight" type="button" class="review-secondary spatial-fullscreen-toggle" @click="toggleFullscreen">
            <Minimize2 v-if="fullscreen" :size="16" aria-hidden="true" />
            <Maximize2 v-else :size="16" aria-hidden="true" />
            {{ fullscreen ? '退出全屏' : '全屏绘制' }}
          </button>
        </div>
        <div v-if="kind" class="spatial-properties">
          <label>{{ kind === 'polygon' ? '禁区名称' : '路径名称' }}<input v-model="name" maxlength="80" /></label>
          <AdminSelect v-model="severity" label="风险等级" :options="(['一般', '严重'] as const)" />
          <label v-if="kind === 'route'">允许偏离距离（米）<input v-model.number="buffer" type="number" min="1" /></label>
          <label v-if="kind === 'route' && !props.fitHeight">偏离确认时长（秒）<input v-model.number="confirmSeconds" type="number" min="0" step="1" /></label>
          <label>规则说明<input v-model="note" maxlength="160" /></label>
        </div>
        <p v-if="error" role="alert" class="spatial-warning">{{ error }}</p>
      </div>
      <AdmissionSpatialMap :rules="mapRules" :drawing="kind ? points : undefined" :dashboard-overview="dashboardOverview"
        @add="point => points = [...points, point]" @move="move" />
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped>
.spatial-fields, .spatial-draw, .spatial-draw-controls, .spatial-options { display: grid; gap: 10px; align-content: start; }
.spatial-fields.is-fit { grid-template-rows: auto minmax(min-content, 1fr); align-content: stretch; }
.is-fit .spatial-options { max-height: 28vh; overflow: auto; }
.is-fit .spatial-draw { --plan-map-min-height: 230px; align-content: stretch; }
.spatial-toolbar, .spatial-rules li { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
.spatial-fields button:disabled { opacity: .5; cursor: not-allowed; }
.remove-rule:hover:enabled { color: #ad2636; background: #fff0f1; }
.spatial-rules { list-style: none; margin: 0; padding: 0; }
.spatial-rules li { border-bottom: 1px solid var(--admin-border); padding: 7px 0; }
.spatial-rules li div { flex: 1; min-width: 120px; }
.spatial-rules small { display: block; color: var(--admin-muted); }
.spatial-options fieldset { margin: 0; border: 1px solid var(--admin-border); border-radius: 5px; }
.spatial-options label { display: inline-flex; align-items: center; gap: 5px; margin-right: 12px; }
.spatial-draw { grid-template-rows: auto minmax(var(--plan-map-min-height, 330px), 1fr); }
.spatial-draw.is-fullscreen {
  --plan-map-min-height: 140px;
  position: fixed;
  inset: 0;
  z-index: 1100;
  width: 100%;
  height: 100dvh;
  padding: clamp(10px, 1.5vw, 20px);
  overflow: auto;
  background: var(--admin-surface, #fff);
}
.spatial-fullscreen-toggle { margin-inline-start: auto; }
.spatial-properties { display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 8px; align-items: end; }
.spatial-properties label { display: grid; gap: 4px; }
.spatial-properties input { width: 100%; border: 1px solid var(--admin-border); padding: 6px; border-radius: 4px; }
.spatial-warning { color: #a75008; margin: 0; }
</style>
