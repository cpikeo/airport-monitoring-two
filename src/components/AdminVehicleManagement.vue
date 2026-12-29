<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, CircleCheck, Eye, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-vue-next'
import AdminSelect from './AdminSelect.vue'
import DepartmentSelect from './DepartmentSelect.vue'
import VehicleActionDialog from './VehicleActionDialog.vue'
import VehicleDetails from './VehicleDetails.vue'
import { matchesDepartment } from '@/services/departments'
import type { TerminalRegistry } from '@/services/terminalRegistry'
import { terminalUrl, vehicleTypes, vehicleUrl, type VehicleRegistry } from '@/services/vehicleRegistry'
import type { AlarmRecord } from '@/types'

const props = defineProps<{ id?: string; registry: VehicleRegistry; terminals: TerminalRegistry; alarms: readonly AlarmRecord[]; canViewAlarms: boolean }>()
const defaults = { callSign: '', type: '', department: '', binding: '', access: '', review: '' }
const filters = reactive({ ...defaults })
const applied = shallowRef({ ...defaults })
const all = { value: '', label: '全部' }
const page = ref(1)
const pageSize = 10
const table = ref<HTMLDivElement>()
const now = ref(Date.now())
let clock: number
onMounted(() => { clock = window.setInterval(() => { now.value = Date.now() }, 1000) })
onUnmounted(() => window.clearInterval(clock))
const terminalsByVehicle = computed(() => new Map(props.terminals.devices.value.filter(item => item.vehicleId).map(item => [item.vehicleId, item])))
const rows = computed(() => {
  const query = applied.value
  return props.registry.records.value.flatMap(vehicle => {
    const terminal = terminalsByVehicle.value.get(vehicle.id)
    const binding = terminal ? '已绑定' : '未绑定'
    const access = props.terminals.admissionStatus(terminal?.number, now.value)
    const review = props.registry.latestReviewStatus(vehicle.id)
    if (!matches(vehicle.callSign, query.callSign) ||
      !matchesDepartment(vehicle.department, query.department) || (query.type && query.type !== vehicle.vehicleType) ||
      (query.binding && query.binding !== binding) || (query.access && query.access !== access) || (query.review && query.review !== review)) return []
    return [{ vehicle, terminal, binding, access, review }]
  }).sort((a, b) => a.vehicle.callSign.localeCompare(b.vehicle.callSign, 'zh-CN', { numeric: true }))
})
function matches(value: string, filter: string) {
  return value.toLowerCase().includes(filter.trim().toLowerCase())
}
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
const current = computed(() => Math.min(page.value, pageCount.value))
const results = computed(() => rows.value.slice((current.value - 1) * pageSize, current.value * pageSize))
const pages = computed(() => {
  const first = Math.max(1, Math.min(current.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(pageCount.value, 5) }, (_, index) => first + index)
})
function setPage(next: number) {
  page.value = next
  if (table.value) table.value.scrollTop = 0
}
function search() { applied.value = { ...filters }; setPage(1) }
function reset() { Object.assign(filters, defaults); search() }

const detail = computed(() => props.registry.records.value.find(item => item.id === props.id))
watch(() => props.id, async id => {
  await nextTick()
  document.getElementById(id && detail.value ? 'vehicle-detail-title' : 'vehicle-list-title')?.focus()
})
type Dialog = Pick<InstanceType<typeof VehicleActionDialog>['$props'], 'mode' | 'vehicle' | 'review'>
const dialog = shallowRef<Dialog>()
const notice = ref('')
let noticeTimer: number
onUnmounted(() => window.clearTimeout(noticeTimer))
function saved(message: string) {
  dialog.value = undefined
  notice.value = message
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.value = '' }, 4000)
}
</script>

<template>
  <div v-if="registry.permissions.view" class="alarm-management">
    <VehicleDetails v-if="detail" :key="detail.id" :vehicle="detail" :registry="registry" :terminals="terminals" :now="now"
      :alarms="alarms" :can-view-alarms="canViewAlarms" @edit="dialog = { mode: 'edit', vehicle: detail }"
      @review="dialog = { mode: 'review', vehicle: detail, review: $event }" />
    <section v-else class="alarm-workspace-card" aria-labelledby="vehicle-list-title">
      <header class="alarm-list-title">
        <h2 id="vehicle-list-title" tabindex="-1">车辆管理</h2>
        <p v-if="id" class="alarm-form-error">该车辆档案已移出列表或不存在。</p>
      </header>
      <form class="alarm-filter-form vehicle-filter-form" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label><span>车辆呼号</span><input v-model="filters.callSign" type="search" placeholder="输入车辆呼号" /></label>
          <AdminSelect v-model="filters.type" label="车辆类型" :options="[all, ...vehicleTypes]" clearable />
          <DepartmentSelect v-model="filters.department" />
          <AdminSelect v-model="filters.binding" label="终端绑定状态" :options="[all, '已绑定', '未绑定']" clearable />
          <AdminSelect v-model="filters.access" label="准入状态" :options="[all, '已准入', '未准入', '无法判定']" clearable />
          <AdminSelect v-model="filters.review" label="权限复核状态" :options="[all, '无待办', '待复核']" clearable />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="reset"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar">
        <h3 id="vehicle-table-title">车辆列表</h3>
        <button v-if="registry.permissions.maintain" type="button" class="review-primary" @click="dialog = { mode: 'create' }"><Plus :size="16" />新增车辆</button>
      </div>
      <div ref="table" class="alarm-table-wrap" role="region" aria-labelledby="vehicle-table-title" tabindex="0">
        <table class="admin-alarm-table vehicle-table">
          <thead><tr>
            <th>车辆呼号</th><th>车辆类型</th><th>所属部门</th><th>品牌</th><th>型号</th><th>颜色</th>
            <th>车载定位终端</th><th>终端绑定状态</th><th>准入状态</th><th>权限复核状态</th><th>操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="row in results" :key="row.vehicle.id">
              <td><a class="badge-link" :href="vehicleUrl(row.vehicle.id)">{{ row.vehicle.callSign }}</a></td>
              <td>{{ row.vehicle.vehicleType }}</td><td>{{ row.vehicle.department }}</td>
              <td>{{ row.vehicle.brand || '—' }}</td><td>{{ row.vehicle.model || '—' }}</td><td>{{ row.vehicle.color || '—' }}</td>
              <td>
                <a v-if="row.terminal && terminals.permissions.view" class="badge-link" :href="terminalUrl(row.terminal.number)">{{ row.terminal.number }}</a>
                <template v-else>{{ row.terminal?.number || '—' }}</template>
              </td>
              <td>{{ row.binding }}</td>
              <td><span class="vehicle-chip" :data-status="row.access">{{ row.access }}</span></td>
              <td>
                <a v-if="row.review === '待复核'" class="vehicle-chip" :data-status="row.review" :href="vehicleUrl(row.vehicle.id)">{{ row.review }}</a>
                <span v-else class="vehicle-chip">{{ row.review }}</span>
              </td>
              <td><div class="alarm-row-actions">
                <a :href="vehicleUrl(row.vehicle.id)" aria-label="查看详情" title="查看详情"><Eye :size="16" /></a>
                <template v-if="registry.permissions.maintain">
                  <button type="button" aria-label="编辑车辆" title="编辑车辆" @click="dialog = { mode: 'edit', vehicle: row.vehicle }"><Pencil :size="16" /></button>
                  <button type="button" aria-label="删除车辆" title="删除车辆" @click="dialog = { mode: 'delete', vehicle: row.vehicle }"><Trash2 :size="16" /></button>
                </template>
              </div></td>
            </tr>
            <tr v-if="!results.length"><td colspan="11" class="alarm-empty">暂无符合条件的车辆</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span>共 {{ rows.length }} 条</span>
        <nav aria-label="车辆列表分页">
          <button type="button" :disabled="current === 1" aria-label="上一页" @click="setPage(current - 1)"><ChevronLeft :size="18" /></button>
          <button v-for="item in pages" :key="item" type="button" :aria-current="item === current ? 'page' : undefined" @click="setPage(item)">{{ item }}</button>
          <button type="button" :disabled="current === pageCount" aria-label="下一页" @click="setPage(current + 1)"><ChevronRight :size="18" /></button>
        </nav>
      </div>
    </section>
    <div v-if="notice" class="alarm-notice" role="status" data-tone="success">
      <CircleCheck :size="18" /><strong>{{ notice }}</strong>
      <button type="button" class="alarm-icon-button" aria-label="关闭提示" @click="notice = ''"><X :size="15" /></button>
    </div>
    <VehicleActionDialog v-if="dialog" v-bind="dialog" :registry="registry"
      :can-reauthorize="Boolean(dialog.review?.terminalNumber && terminals.canGrant(dialog.review.terminalNumber) &&
        terminals.get(dialog.review.terminalNumber)?.vehicleId === dialog.review.vehicleId)"
      @close="dialog = undefined" @saved="saved" />
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.vehicle-table { min-width: 1010px; }
.vehicle-table td { white-space: nowrap; }
.vehicle-table .alarm-row-actions a {
  display: grid; place-items: center; min-width: 28px; height: 28px; border-radius: 4px; background: #f1f5ff; color: var(--admin-blue);
}
.vehicle-table .alarm-row-actions a:hover { background: #e3ebff; }
.vehicle-chip { display: inline-block; padding: 3px 6px; border-radius: 3px; background: #f1f3f6; color: var(--admin-muted); }
.vehicle-chip[data-status='已准入'] { background: #e9f7f3; color: #08775a; }
.vehicle-chip[data-status='无法判定'], .vehicle-chip[data-status='待复核'] { color: #96560b; }
.vehicle-chip[data-status='无法判定'], .vehicle-chip[data-status='待复核'] { background: #fff2e0; }
</style>
