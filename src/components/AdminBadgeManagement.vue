<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { computed, nextTick, onUnmounted, reactive, ref, shallowRef } from 'vue'
import { ChevronLeft, ChevronRight, CircleCheck, Ellipsis, Eye, Plus, RefreshCw, Search, ShieldPlus, X } from 'lucide-vue-next'
import BadgeActionDialog from './BadgeActionDialog.vue'
import DepartmentSelect from './DepartmentSelect.vue'
import BadgeDetails from './BadgeDetails.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { displayedPermit, policyLabel, versionLabel } from '@/services/admissionPlans'
import { badgePermitStatus } from '@/services/badgeAuthorization'
import { matchesBadgeDepartment, type BadgeDevice, type BadgeRegistry } from '@/services/badgeRegistry'

const props = defineProps<{ registry: BadgeRegistry; now: number; spatialStatus: (kind: '人员' | '车辆', number: string) => string }>()
const defaults = { number: '', person: '', department: '', online: '', enabled: '', bound: '', admitted: '' }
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
  const { department, online, enabled, bound, admitted } = applied.value
  const number = applied.value.number.trim().toLowerCase()
  const name = applied.value.person.trim().toLowerCase()
  return props.registry.devices.value.flatMap(device => {
    const person = props.registry.targetFor(device)
    const runtime = props.registry.runtimeFor(device, props.now)
    if (!matches(device.number, number) || !matches(person?.name, name) || !matchesBadgeDepartment(person, department) ||
      !matchesState(runtime.online, online) || !matchesState(device.enabled, enabled) || !matchesState(person, bound)) return []
    const permit = props.registry.admission(device.number, props.now)
    const record = displayedPermit(props.registry.permitsFor(device.number), props.now)
    return matchesState(permit, admitted) ? [{ device, person, permit, runtime, record }] : []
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
async function showDetails(device: BadgeDevice, history = false) {
  selected.value = { number: device.number, history }
  await nextTick()
  document.getElementById('badge-detail-title')?.focus()
}
async function back() {
  selected.value = undefined
  await nextTick()
  heading.value?.focus()
}

type Mode = InstanceType<typeof BadgeActionDialog>['$props']['mode']
const dialog = shallowRef<{ mode: Mode; number?: string; permitId?: string }>()
function showDialog(mode: Mode, device?: BadgeDevice, permitId?: string) {
  if (device) document.getElementById('badge-more-' + device.number)?.hidePopover()
  dialog.value = { mode, number: device?.number, permitId }
}
function saved(message: string) {
  dialog.value = undefined
  notice.value = message
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.value = '' }, 4500)
}

function placeMenu(event: MouseEvent, number: string) {
  const anchor = (event.currentTarget as HTMLButtonElement).getBoundingClientRect()
  const menu = document.getElementById('badge-more-' + number)
  if (!menu) return
  menu.style.insetInlineStart = Math.max(8, anchor.right - 150) + 'px'
  menu.style.top = Math.min(anchor.bottom + 4, Math.max(8, window.innerHeight - 184)) + 'px'
}
</script>

<template>
  <div class="alarm-management badge-management">
    <section v-if="!registry.permissions.view" class="alarm-workspace-card alarm-denied">当前账号没有工牌查看权限。</section>
    <BadgeDetails v-else-if="detail" :registry="registry" :device="detail" :now="now" :open-history="selected?.history"
      @back="back" @authorize="showDialog('准入授权', detail)" @revoke="showDialog('撤销授权', detail, $event)" />
    <section v-else class="alarm-workspace-card" aria-labelledby="badge-list-heading">
      <header class="alarm-list-title"><h2 id="badge-list-heading" ref="heading" tabindex="-1">工牌管理</h2></header>
      <form class="alarm-filter-form badge-filter-form" aria-label="工牌查询" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label><span>工牌编号</span><input v-model="filters.number" type="search" placeholder="输入工牌编号" /></label>
          <label><span>人员姓名</span><input v-model="filters.person" type="search" placeholder="输入人员姓名" /></label>
          <DepartmentSelect v-model="filters.department" />
          <AdminSelect v-model="filters.online" label="在线状态" clearable
            :options="[{ value: '', label: '全部' }, { value: 'yes', label: '在线' }, { value: 'no', label: '离线' }]" />
          <AdminSelect v-model="filters.enabled" label="工牌状态" clearable
            :options="[{ value: '', label: '全部' }, { value: 'yes', label: '启用' }, { value: 'no', label: '禁用' }]" />
          <AdminSelect v-model="filters.bound" label="绑定状态" clearable
            :options="[{ value: '', label: '全部' }, { value: 'yes', label: '已绑定' }, { value: 'no', label: '未绑定' }]" />
          <AdminSelect v-model="filters.admitted" label="准入状态" clearable
            :options="[{ value: '', label: '全部' }, { value: 'yes', label: '已准入' }, { value: 'no', label: '未准入' }]" />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="reset"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar">
        <h3>工牌列表</h3>
        <button v-if="registry.permissions.maintain" type="button" class="review-primary" @click="showDialog('新增')"><Plus :size="16" />新增工牌</button>
      </div>
      <div ref="table" class="alarm-table-wrap" role="region" aria-label="工牌列表" tabindex="0">
        <table class="admin-alarm-table badge-list-table">
          <thead><tr>
            <th scope="col">工牌编号</th><th scope="col">工牌名称</th><th scope="col">人员姓名</th><th scope="col">工号</th>
            <th scope="col">联系电话</th><th scope="col">所属部门</th><th scope="col">岗位</th><th scope="col">在线状态</th>
            <th scope="col">工牌状态</th><th scope="col">授权方式 / 方案版本</th><th scope="col">授权状态</th><th scope="col">空间规则状态</th>
            <th scope="col">同步状态</th><th scope="col">准入状态</th><th scope="col">准入截止时间</th><th scope="col">最后在线时间</th><th scope="col">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="{ device, person, permit, runtime, record } in pageRows" :key="device.number">
              <td><button type="button" class="badge-link" @click="showDetails(device)">{{ device.number }}</button></td>
              <td>{{ device.label }}</td><td>{{ person?.name ?? '未绑定' }}</td><td>{{ person?.temporary ? '—' : (person?.id ?? '—') }}</td><td>{{ person?.phone || '—' }}</td>
              <td>{{ person?.department || '—' }}</td><td>{{ person?.position || '—' }}</td>
              <td><span class="badge-state" :data-tone="runtime.online ? 'green' : 'orange'" :title="runtime.online ? undefined : '工牌离线，暂无法获取实时定位'">{{ runtime.online ? '在线' : '离线' }}</span></td>
              <td><span class="badge-state" :data-tone="device.enabled ? 'blue' : 'neutral'">{{ device.enabled ? '启用' : '禁用' }}</span></td>
              <td>{{ record ? policyLabel(record) : '未授权' }}<template v-if="record?.policy?.plan"> · {{ record.policy.plan.name }} {{ versionLabel(record.policy.plan.version) }}</template></td>
              <td>{{ record ? badgePermitStatus(record, now) : '—' }}</td>
              <td>{{ record?.policy?.rules.length && badgePermitStatus(record, now) === '有效期内' ? spatialStatus('人员', device.number) : '—' }}</td>
              <td :title="record?.policy?.revokeSyncError || record?.policy?.syncError">{{ record?.policy?.revokeSyncError ? '撤销同步异常' : record?.policy?.sync ?? '—' }}</td>
              <td><span class="badge-state" :data-tone="permit ? 'green' : 'neutral'">{{ permit ? '已准入' : '未准入' }}</span></td>
              <td><time>{{ formatAlarmTimestamp(permit?.endsAt) || '—' }}</time></td>
              <td><time>{{ formatAlarmTimestamp(runtime.lastOnlineAt) || '—' }}</time></td>
              <td>
                <div class="alarm-row-actions">
                  <button type="button" aria-label="查看详情" title="查看详情" @click="showDetails(device)"><Eye :size="16" aria-hidden="true" /></button>
                  <button v-if="registry.canGrant(device.number)" type="button" aria-label="准入授权" title="准入授权" @click="showDialog('准入授权', device)"><ShieldPlus :size="16" aria-hidden="true" /></button>
                  <button type="button" aria-label="更多操作" title="更多操作" :popovertarget="'badge-more-' + device.number" @click="placeMenu($event, device.number)"><Ellipsis :size="17" aria-hidden="true" /></button>
                </div>
                <div :id="'badge-more-' + device.number" popover class="badge-more">
                  <button type="button" @click="showDetails(device, true)">授权记录</button>
                  <template v-if="registry.permissions.maintain">
                    <button type="button" @click="showDialog('编辑', device)">编辑工牌</button>
                    <button type="button" @click="showDialog(person ? '解绑' : '绑定', device)">{{ person ? '解绑人员' : '绑定人员' }}</button>
                    <button type="button" @click="showDialog(device.enabled ? '禁用' : '启用', device)">{{ device.enabled ? '禁用工牌' : '启用工牌' }}</button>
                    <button type="button" :disabled="!registry.canDelete(device, now)" title="解绑人员并撤销未到期授权后可删除" @click="showDialog('删除', device)">删除工牌</button>
                  </template>
                </div>
              </td>
            </tr>
            <tr v-if="!pageRows.length"><td colspan="17" class="alarm-empty">暂无符合条件的工牌</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span aria-live="polite">共 {{ rows.length }} 条</span>
        <nav aria-label="工牌列表分页">
          <button type="button" aria-label="上一页" :disabled="currentPage <= 1" @click="goToPage(currentPage - 1)"><ChevronLeft :size="16" /></button>
          <button v-for="number in pages" :key="number" type="button" :aria-label="'第 ' + number + ' 页'" :aria-current="number === currentPage ? 'page' : undefined" @click="goToPage(number)">{{ number }}</button>
          <button type="button" aria-label="下一页" :disabled="currentPage >= pageCount" @click="goToPage(currentPage + 1)"><ChevronRight :size="16" /></button>
        </nav>
      </div>
    </section>
    <BadgeActionDialog v-if="dialog" v-bind="dialog" :registry="registry" @saved="saved" @dismiss="dialog = undefined" />
    <div v-if="notice" class="alarm-notice" data-tone="success" role="status">
      <CircleCheck :size="20" /><strong>{{ notice }}</strong>
      <button type="button" class="alarm-icon-button" aria-label="关闭通知" @click="notice = ''"><X :size="17" /></button>
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
