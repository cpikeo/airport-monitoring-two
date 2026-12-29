<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { computed, nextTick, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, CircleCheck, Ellipsis, Eye, Plus, RefreshCw, Search, ShieldPlus, X } from 'lucide-vue-next'
import TerminalActionDialog from './TerminalActionDialog.vue'
import DepartmentSelect from './DepartmentSelect.vue'
import TerminalDetails from './TerminalDetails.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { displayedPermit, policyLabel, versionLabel } from '@/services/admissionPlans'
import { badgePermitStatus } from '@/services/badgeAuthorization'
import { matchesTerminalDepartment, vehicleTypes, type TerminalDevice, type TerminalRegistry } from '@/services/terminalRegistry'

const props = defineProps<{ registry: TerminalRegistry; now: number; spatialStatus: (kind: '人员' | '车辆', number: string) => string; id?: string; openAuthorization?: boolean; reviewId?: string }>()
const defaults = { number: '', callSign: '', vehicleType: '', department: '', online: '', enabled: '', bound: '', admitted: '' }
const filters = reactive({ ...defaults })
const applied = shallowRef({ ...defaults })
const page = ref(1)
const pageSize = 8
const table = ref<HTMLDivElement>()
const heading = ref<HTMLHeadingElement>()
const notice = ref('')
let noticeTimer: number | undefined

onUnmounted(() => window.clearTimeout(noticeTimer))

const matches = (value: string | undefined, query: string) => !query || Boolean(value?.toLowerCase().includes(query))
const matchesState = (actual: unknown, selected: string) => !selected || Boolean(actual) === (selected === 'yes')
const rows = computed(() => {
  const { department, online, enabled, bound, admitted, vehicleType } = applied.value
  const number = applied.value.number.trim().toLowerCase()
  const callSign = applied.value.callSign.trim().toLowerCase()
  return props.registry.devices.value.flatMap(device => {
    const vehicle = props.registry.targetFor(device)
    const runtime = props.registry.runtimeFor(device, props.now)
    if (!matches(device.number, number) || !matches(vehicle?.callSign, callSign) ||
      (vehicleType && vehicle?.vehicleType !== vehicleType) || !matchesTerminalDepartment(vehicle, department) ||
      !matchesState(runtime.online, online) || !matchesState(device.enabled, enabled) || !matchesState(vehicle, bound)) return []
    const access = props.registry.admissionStatus(device.number, props.now)
    const permit = props.registry.admission(device.number, props.now)
    const record = displayedPermit(props.registry.permitsFor(device.number), props.now)
    return (!admitted || access === admitted) ? [{ device, vehicle, permit, access, runtime, record }] : []
  }).sort((a, b) => a.device.number.localeCompare(b.device.number, 'zh-CN', { numeric: true }))
})
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
const currentPage = computed(() => Math.min(page.value, pageCount.value))
const pageRows = computed(() => rows.value.slice((currentPage.value - 1) * pageSize, currentPage.value * pageSize))
const pages = computed(() => {
  const start = Math.max(1, Math.min(currentPage.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(pageCount.value, 5) }, (_, index) => start + index)
})

function goToPage(number: number) {
  page.value = number
  if (table.value) table.value.scrollTop = 0
}
function search() {
  applied.value = { ...filters }
  goToPage(1)
}
function reset() {
  Object.assign(filters, defaults)
  search()
}

const selected = shallowRef<{ number: string; history: boolean }>()
const detail = computed(() => props.registry.get(selected.value?.number))
async function showDetails(device: TerminalDevice, history = false) {
  document.getElementById('terminal-more-' + device.number)?.hidePopover()
  selected.value = { number: device.number, history }
  await nextTick()
  document.getElementById('terminal-detail-title')?.focus()
}
async function back() {
  if (props.id) window.location.hash = '/admin/terminals'
  selected.value = undefined
  await nextTick()
  heading.value?.focus()
}

type Mode = InstanceType<typeof TerminalActionDialog>['$props']['mode']
const dialog = shallowRef<{ mode: Mode; number?: string; permitId?: string; reviewId?: string }>()
function showDialog(mode: Mode, device?: TerminalDevice, permitId?: string, reviewId?: string) {
  if (device) document.getElementById('terminal-more-' + device.number)?.hidePopover()
  dialog.value = { mode, number: device?.number, permitId, reviewId }
}
watch([() => props.id, () => props.openAuthorization, () => props.reviewId], ([id, authorize, reviewId]) => {
  const device = props.registry.get(id)
  if (!device) { selected.value = undefined; return }
  void showDetails(device)
  if (authorize && props.registry.canGrant(device.number)) showDialog('准入授权', device, undefined, reviewId)
}, { immediate: true })
function saved(message: string) {
  dialog.value = undefined
  notice.value = message
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.value = '' }, 4500)
}

function placeMenu(event: MouseEvent, number: string) {
  const anchor = (event.currentTarget as HTMLButtonElement).getBoundingClientRect()
  const menu = document.getElementById('terminal-more-' + number)
  if (!menu) return
  menu.style.insetInlineStart = Math.max(8, anchor.right - 150) + 'px'
  menu.style.top = Math.min(anchor.bottom + 4, Math.max(8, window.innerHeight - 184)) + 'px'
}
</script>

<template>
  <div class="alarm-management badge-management">
    <section v-if="!registry.permissions.view" class="alarm-workspace-card alarm-denied">当前账号没有车载终端查看权限。</section>
    <TerminalDetails v-else-if="detail" :registry="registry" :device="detail" :now="now" :open-history="selected?.history"
      @back="back" @authorize="showDialog('准入授权', detail)" @revoke="showDialog('撤销授权', detail, $event)" />
    <section v-else class="alarm-workspace-card" aria-labelledby="terminal-list-heading">
      <header class="alarm-list-title"><h2 id="terminal-list-heading" ref="heading" tabindex="-1">车载终端管理</h2></header>
      <form class="alarm-filter-form terminal-filter-form" aria-label="终端查询" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label><span>终端编号</span><input v-model="filters.number" type="search" placeholder="输入终端编号" /></label>
          <label><span>车辆呼号</span><input v-model="filters.callSign" type="search" placeholder="输入车辆呼号" /></label>
          <AdminSelect v-model="filters.vehicleType" label="车辆类型" clearable
            :options="[{ value: '', label: '全部' }, ...vehicleTypes]" />
          <DepartmentSelect v-model="filters.department" />
          <AdminSelect v-model="filters.online" label="在线状态" clearable
            :options="[{ value: '', label: '全部' }, { value: 'yes', label: '在线' }, { value: 'no', label: '离线' }]" />
          <AdminSelect v-model="filters.enabled" label="终端状态" clearable
            :options="[{ value: '', label: '全部' }, { value: 'yes', label: '启用' }, { value: 'no', label: '禁用' }]" />
          <AdminSelect v-model="filters.bound" label="绑定状态" clearable
            :options="[{ value: '', label: '全部' }, { value: 'yes', label: '已绑定' }, { value: 'no', label: '未绑定' }]" />
          <AdminSelect v-model="filters.admitted" label="准入状态" clearable
            :options="[{ value: '', label: '全部' }, '已准入', '未准入', '无法判定']" />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="reset"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar">
        <h3>终端列表</h3>
        <button v-if="registry.permissions.maintain" type="button" class="review-primary" @click="showDialog('新增')"><Plus :size="16" />新增终端</button>
      </div>
      <div ref="table" class="alarm-table-wrap" role="region" aria-label="终端列表" tabindex="0">
        <table class="admin-alarm-table badge-list-table">
          <thead><tr>
            <th scope="col">终端编号</th><th scope="col">终端名称</th><th scope="col">车辆呼号</th><th scope="col">车辆类型</th>
            <th scope="col">所属部门</th><th scope="col">在线状态</th>
            <th scope="col">终端状态</th><th scope="col">授权方式 / 方案版本</th><th scope="col">授权状态</th><th scope="col">空间规则状态</th>
            <th scope="col">同步状态</th><th scope="col">准入状态</th><th scope="col">准入截止时间</th><th scope="col">最后在线时间</th><th scope="col">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="{ device, vehicle, permit, access, runtime, record } in pageRows" :key="device.number">
              <td><button type="button" class="badge-link" @click="showDetails(device)">{{ device.number }}</button></td>
              <td>{{ device.label }}</td><td class="terminal-callSign">{{ vehicle?.callSign }}</td><td>{{ vehicle?.vehicleType }}</td>
              <td>{{ vehicle?.department }}</td>
              <td><span class="badge-state" :data-tone="runtime.online ? 'green' : 'orange'" :title="runtime.online ? undefined : '终端离线，暂无法获取实时定位'">{{ runtime.online ? '在线' : '离线' }}</span></td>
              <td><span class="badge-state" :data-tone="device.enabled ? 'blue' : 'neutral'">{{ device.enabled ? '启用' : '禁用' }}</span></td>
              <td>{{ record ? policyLabel(record) : '未授权' }}<template v-if="record?.policy?.plan"> · {{ record.policy.plan.name }} {{ versionLabel(record.policy.plan.version) }}</template></td>
              <td>{{ record ? badgePermitStatus(record, now) : '—' }}</td>
              <td>{{ record?.policy?.rules.length && badgePermitStatus(record, now) === '有效期内' ? spatialStatus('车辆', device.number) : '—' }}</td>
              <td :title="record?.policy?.revokeSyncError || record?.policy?.syncError">{{ record?.policy?.revokeSyncError ? '撤销同步异常' : record?.policy?.sync ?? '—' }}</td>
              <td><span class="badge-state" :data-tone="access === '已准入' ? 'green' : access === '无法判定' ? 'orange' : 'neutral'">{{ access }}</span></td>
              <td><time>{{ formatAlarmTimestamp(permit?.endsAt) || '—' }}</time></td>
              <td><time>{{ formatAlarmTimestamp(runtime.lastOnlineAt) || '—' }}</time></td>
              <td>
                <div class="alarm-row-actions">
                  <button type="button" aria-label="查看详情" title="查看详情" @click="showDetails(device)"><Eye :size="16" aria-hidden="true" /></button>
                  <button v-if="registry.canGrant(device.number)" type="button" aria-label="准入授权" title="准入授权" @click="showDialog('准入授权', device)"><ShieldPlus :size="16" aria-hidden="true" /></button>
                  <button type="button" aria-label="更多操作" title="更多操作" :popovertarget="'terminal-more-' + device.number" @click="placeMenu($event, device.number)"><Ellipsis :size="17" aria-hidden="true" /></button>
                </div>
                <div :id="'terminal-more-' + device.number" popover class="badge-more">
                  <button type="button" @click="showDetails(device, true)">授权记录</button>
                  <template v-if="registry.permissions.maintain">
                    <button type="button" @click="showDialog('编辑', device)">编辑终端</button>
                    <button type="button" @click="showDialog(vehicle ? '解绑' : '绑定', device)">{{ vehicle ? '解绑车辆' : '绑定车辆' }}</button>
                    <button type="button" @click="showDialog(device.enabled ? '禁用' : '启用', device)">{{ device.enabled ? '禁用终端' : '启用终端' }}</button>
                    <button type="button" :disabled="!registry.canDelete(device, now)" title="解绑车辆并撤销未到期授权后可删除" @click="showDialog('删除', device)">删除终端</button>
                  </template>
                </div>
              </td>
            </tr>
            <tr v-if="!pageRows.length"><td colspan="15" class="alarm-empty">暂无符合条件的终端</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span aria-live="polite">共 {{ rows.length }} 条</span>
        <nav aria-label="终端列表分页">
          <button type="button" aria-label="上一页" :disabled="currentPage <= 1" @click="goToPage(currentPage - 1)"><ChevronLeft :size="16" /></button>
          <button v-for="number in pages" :key="number" type="button" :aria-label="'第 ' + number + ' 页'" :aria-current="number === currentPage ? 'page' : undefined" @click="goToPage(number)">{{ number }}</button>
          <button type="button" aria-label="下一页" :disabled="currentPage >= pageCount" @click="goToPage(currentPage + 1)"><ChevronRight :size="16" /></button>
        </nav>
      </div>
    </section>
    <TerminalActionDialog v-if="dialog" v-bind="dialog" :registry="registry" @saved="saved" @dismiss="dialog = undefined" />
    <div v-if="notice" class="alarm-notice" data-tone="success" role="status">
      <CircleCheck :size="20" /><strong>{{ notice }}</strong>
      <button type="button" class="alarm-icon-button" aria-label="关闭通知" @click="notice = ''"><X :size="17" /></button>
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.terminal-callSign { white-space: nowrap; }
.terminal-filter-form .alarm-filter-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
@media (max-width: 1100px) {
  .terminal-filter-form { --alarm-filter-rows: 3; }
  .terminal-filter-form .alarm-filter-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 720px) {
  .terminal-filter-form { --alarm-filter-rows: 4; }
  .terminal-filter-form .alarm-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 380px) {
  .terminal-filter-form { --alarm-filter-rows: 8; }
  .terminal-filter-form .alarm-filter-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
