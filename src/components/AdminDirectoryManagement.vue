<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, CircleCheck, Ellipsis, Eye, Pencil, Plus, RefreshCw, Search, X } from 'lucide-vue-next'
import DepartmentSelect from './DepartmentSelect.vue'
import DirectoryActionDialog from './DirectoryActionDialog.vue'
import DirectoryRecordDetail from './DirectoryRecordDetail.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import type { BadgeRegistry } from '@/services/badgeRegistry'
import { profileFor, type DirectoryRegistry, type SystemAccount } from '@/services/directoryRegistry'
import { roleLabels, roleRecords } from '@/services/systemRoles'
import { matchesDepartment } from '@/services/departments'
import type { Employee } from '@/services/personnel'

const props = defineProps<{ mode: 'personnel' | 'users'; id?: string; roleFilter?: string; registry: DirectoryRegistry; badges: BadgeRegistry }>()
const isPeople = props.mode === 'personnel'
const title = isPeople ? '人员管理' : '用户管理'
const listTitle = isPeople ? '人员列表' : '用户列表'
const canView = isPeople ? props.registry.permissions.people : props.registry.permissions.users
const canEdit = isPeople ? props.registry.permissions.editPeople : props.registry.permissions.editUsers
const route = '#/admin/' + props.mode
const recordUrl = (id: string) => route + '?id=' + encodeURIComponent(id)
const defaults = { name: '', code: '', phone: '', department: '', position: '', status: '', badge: '', linked: '', username: '', type: '', role: '' }
const filters = reactive({ ...defaults })
const applied = shallowRef({ ...defaults })
const table = ref<HTMLDivElement>()
const page = ref(1)
const now = ref(Date.now())
const pageSize = 10
let clock: number
onMounted(() => { clock = window.setInterval(() => { now.value = Date.now() }, 1000) })
onUnmounted(() => window.clearInterval(clock))

interface DirectoryRow {
  id: string
  person?: Employee
  account?: SystemAccount
  badge?: string
  name: string
  phone: string
  department: string
  status: string
}
const allRows = computed<DirectoryRow[]>(() => isPeople ? props.registry.employees.value.map(person => ({
  id: person.id, person, account: props.registry.accountFor(person.id),
  badge: props.badges.devices.value.find(device => device.personId === person.id)?.number,
  name: person.name, phone: person.phone, department: person.department, status: person.status,
})) : props.registry.accounts.value.map(account => {
  const profile = profileFor(account)
  return { id: account.id, account, name: profile.name, phone: profile.phone, department: profile.department, status: account.enabled ? '启用' : '禁用' }
}))
const includes = (value: string | undefined, text: string) => !text.trim() || Boolean(value?.toLowerCase().includes(text.trim().toLowerCase()))
const rows = computed(() => {
  const f = applied.value
  return allRows.value.filter(row => includes(row.name, f.name) && includes(row.phone, f.phone) &&
    includes(row.person?.id ?? row.account?.employeeId, f.code) && matchesDepartment(row.department, f.department) &&
    (!f.status || row.status === f.status) && (isPeople
      ? includes(row.person?.position, f.position) && (!f.linked || Boolean(row.account) === (f.linked === 'yes')) && (!f.badge || Boolean(row.badge) === (f.badge === 'yes'))
      : includes(row.account?.account, f.username) && (!f.type || Boolean(row.account?.employeeId) === (f.type === 'linked')) && (!f.role || row.account?.roleIds.includes(f.role))
    )).sort((a, b) => (isPeople ? a.id : a.account?.account || '').localeCompare(isPeople ? b.id : b.account?.account || '', 'zh-CN', { numeric: true }))
})
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
const current = computed(() => Math.min(page.value, pageCount.value))
const visibleRows = computed(() => rows.value.slice((current.value - 1) * pageSize, current.value * pageSize))
const pages = computed(() => {
  const first = Math.max(1, Math.min(current.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(5, pageCount.value) }, (_, index) => first + index)
})
function setPage(index: number) {
  page.value = index
  if (table.value) table.value.scrollTop = 0
}
function search() { applied.value = { ...filters }; setPage(1) }
function reset() { Object.assign(filters, defaults); search() }
watch(() => props.roleFilter, role => {
  if (isPeople) return
  Object.assign(filters, defaults, { role: roleRecords.value.some(item => item.id === role) ? role : '' })
  search()
}, { immediate: true })

const detail = computed(() => allRows.value.find(row => row.id === props.id))
watch(() => props.id, async id => {
  await nextTick()
  document.getElementById(id ? 'directory-detail-title' : 'directory-list-title')?.focus()
}, { immediate: true })

type DialogOptions = Omit<InstanceType<typeof DirectoryActionDialog>['$props'], 'registry' | 'onClose' | 'onSaved'>
const dialog = shallowRef<DialogOptions>()
const notice = ref('')
let noticeTimer: number
onUnmounted(() => window.clearTimeout(noticeTimer))
function saved(message: string) {
  dialog.value = undefined
  notice.value = message
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.value = '' }, 4500)
}
function show(options: DialogOptions, menuId?: string) {
  if (menuId) document.getElementById('directory-more-' + menuId)?.hidePopover()
  dialog.value = options
}
function placeMenu(event: MouseEvent, id: string) {
  const anchor = (event.currentTarget as HTMLButtonElement).getBoundingClientRect()
  const menu = document.getElementById('directory-more-' + id)
  if (!menu) return
  const height = menu.childElementCount * 31 + 12
  menu.style.left = Math.max(8, anchor.right - 150) + 'px'
  menu.style.top = Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - height - 8)) + 'px'
}

function actions(row: DirectoryRow): { label: string; options: DialogOptions }[] {
  const { person, account } = row
  if (isPeople && person) {
    const items: { label: string; options: DialogOptions }[] = []
    if (!account && person.status === '在职' && props.registry.permissions.editUsers) items.push({ label: '创建账号', options: { mode: 'account-form', person } })
    if (canEdit) {
      items.push({
        label: person.status === '在职' ? '办理离职' : '恢复在职',
        options: { mode: 'person-action', person, personAction: person.status === '在职' ? '离职' : '恢复在职' },
      }, { label: '删除人员', options: { mode: 'person-action', person, personAction: '删除' } })
    }
    return items
  }
  if (!canEdit || !account || account.protected) return []
  const items: { label: string; options: DialogOptions }[] = [
    { label: '角色分配', options: { mode: 'role-form', account } }, { label: '关联人员', options: { mode: 'link-form', account } },
    { label: '重置密码', options: { mode: 'account-action', account, accountAction: '重置密码' } },
    { label: '撤销会话', options: { mode: 'account-action', account, accountAction: '撤销会话' } },
    { label: account.enabled ? '禁用账号' : '启用账号', options: { mode: 'account-action', account, accountAction: account.enabled ? '禁用' : '启用' } },
  ]
  if (!account.enabled) items.push({ label: '删除账号', options: { mode: 'account-action', account, accountAction: '删除' } })
  return items
}
const actionRows = computed(() => visibleRows.value.map(row => ({ ...row, actions: actions(row) })))
const headers = isPeople
  ? ['姓名', '工号', '联系电话', '所属部门', '岗位', '人员状态', '工牌编号', '系统用户名', '账号开通', '创建时间']
  : ['系统用户名', '用户姓名', '用户类型', '工号', '联系电话', '所属部门', '系统角色', '账号状态', '最后登录时间', '创建时间']
</script>

<template>
  <div class="alarm-management">
    <section v-if="!canView" class="alarm-workspace-card alarm-denied">当前账号没有此功能的查看权限。</section>
    <DirectoryRecordDetail v-else-if="detail" :key="detail.id" :registry="registry" :badges="badges"
      :person="isPeople ? detail.person : undefined" :account="isPeople ? undefined : detail.account" :now="now" />
    <section v-else class="alarm-workspace-card" aria-labelledby="directory-list-title">
      <header class="alarm-list-title"><h2 id="directory-list-title" tabindex="-1">{{ title }}</h2></header>
      <form class="alarm-filter-form badge-filter-form" :aria-label="title + '查询'" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label v-if="!isPeople"><span>系统用户名</span><input v-model="filters.username" type="search" placeholder="输入用户名" /></label>
          <label><span>{{ isPeople ? '人员姓名' : '用户姓名' }}</span><input v-model="filters.name" type="search" placeholder="输入姓名" /></label>
          <label><span>工号</span><input v-model="filters.code" type="search" placeholder="输入工号" /></label>
          <label><span>联系电话</span><input v-model="filters.phone" type="search" placeholder="输入联系电话" /></label>
          <DepartmentSelect v-model="filters.department" />
          <template v-if="isPeople">
            <label><span>岗位</span><input v-model="filters.position" type="search" placeholder="输入岗位" /></label>
            <AdminSelect v-model="filters.status" label="人员状态" clearable
              :options="[{ value: '', label: '全部' }, '在职', '离职']" />
            <AdminSelect v-model="filters.badge" label="工牌绑定状态" clearable
              :options="[{ value: '', label: '全部' }, { value: 'yes', label: '已绑定' }, { value: 'no', label: '未绑定' }]" />
            <AdminSelect v-model="filters.linked" label="账号开通状态" clearable
              :options="[{ value: '', label: '全部' }, { value: 'yes', label: '已开通' }, { value: 'no', label: '未开通' }]" />
          </template>
          <template v-else>
            <AdminSelect v-model="filters.type" label="用户类型" clearable
              :options="[{ value: '', label: '全部' }, { value: 'linked', label: '人员关联用户' }, { value: 'independent', label: '独立系统用户' }]" />
            <AdminSelect v-model="filters.role" label="系统角色" clearable
              :options="[{ value: '', label: '全部' }, ...roleRecords.map(role => ({ value: role.id, label: role.label + (role.enabled ? '' : '（停用）') }))]" />
            <AdminSelect v-model="filters.status" label="账号状态" clearable
              :options="[{ value: '', label: '全部' }, '启用', '禁用']" />
          </template>
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="reset"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar">
        <h3>{{ listTitle }}</h3>
        <button v-if="canEdit" type="button" class="review-primary" @click="show({ mode: isPeople ? 'person-form' : 'account-form' })">
          <Plus :size="16" />{{ isPeople ? '新增人员' : '新增用户' }}
        </button>
      </div>
      <div ref="table" class="alarm-table-wrap" role="region" :aria-label="listTitle" tabindex="0">
        <table class="admin-alarm-table badge-list-table">
          <thead><tr><th v-for="header in headers" :key="header" scope="col">{{ header }}</th><th scope="col">操作</th></tr></thead>
          <tbody>
            <tr v-for="row in actionRows" :key="row.id">
              <template v-if="isPeople">
                <td><a class="badge-link" :href="recordUrl(row.id)">{{ row.name }}</a></td>
                <td>{{ row.id }}</td><td>{{ row.phone }}</td><td>{{ row.department }}</td><td>{{ row.person?.position }}</td>
                <td><span class="badge-state" :data-tone="row.status === '在职' ? 'green' : 'neutral'">{{ row.status }}</span></td>
                <td>{{ row.badge || '—' }}</td>
                <td><a v-if="row.account && registry.permissions.users" class="badge-link" :href="'#/admin/users?id=' + encodeURIComponent(row.account.id)" title="查看账号">{{ row.account.account }}</a><span v-else>{{ row.account?.account || '—' }}</span></td>
                <td><span class="badge-state" :data-tone="row.account ? 'blue' : 'neutral'">{{ row.account ? '已开通' : '未开通' }}</span></td>
                <td><time>{{ formatAlarmTimestamp(row.person?.createdAt) || '—' }}</time></td>
              </template>
              <template v-else>
                <td><a class="badge-link" :href="recordUrl(row.id)">{{ row.account?.account }}</a></td>
                <td>{{ row.name }}</td><td>{{ row.account?.employeeId ? '人员关联用户' : '独立系统用户' }}</td>
                <td>{{ row.account?.employeeId || '—' }}</td><td>{{ row.phone || '—' }}</td><td>{{ row.department }}</td>
                <td>{{ roleLabels(row.account?.roleIds ?? []).join('、') }}</td>
                <td><span class="badge-state" :data-tone="row.status === '启用' ? 'green' : 'neutral'">{{ row.status }}</span></td>
                <td><time>{{ formatAlarmTimestamp(row.account?.lastLoginAt) || '—' }}</time></td>
                <td><time>{{ formatAlarmTimestamp(row.account?.createdAt) || '—' }}</time></td>
              </template>
              <td>
                <div class="alarm-row-actions directory-row-actions">
                  <a :href="recordUrl(row.id)" aria-label="查看详情" title="查看详情"><Eye :size="16" /></a>
                  <button v-if="canEdit && (isPeople || !row.account?.protected)" type="button" aria-label="编辑" title="编辑"
                    @click="show(isPeople ? { mode: 'person-form', person: row.person } : { mode: 'account-form', account: row.account })"><Pencil :size="15" /></button>
                  <button v-if="row.actions.length" type="button" aria-label="更多操作" title="更多操作" :popovertarget="'directory-more-' + row.id" @click="placeMenu($event, row.id)"><Ellipsis :size="17" /></button>
                </div>
                <div v-if="row.actions.length" :id="'directory-more-' + row.id" popover class="badge-more">
                  <button v-for="action in row.actions" :key="action.label" type="button" @click="show(action.options, row.id)">{{ action.label }}</button>
                </div>
              </td>
            </tr>
            <tr v-if="!visibleRows.length"><td :colspan="headers.length + 1" class="alarm-empty">暂无符合条件的记录</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span aria-live="polite">共 {{ rows.length }} 条</span>
        <nav :aria-label="listTitle + '分页'">
          <button type="button" aria-label="上一页" :disabled="current <= 1" @click="setPage(current - 1)"><ChevronLeft :size="16" /></button>
          <button v-for="index in pages" :key="index" type="button" :aria-label="'第 ' + index + ' 页'" :aria-current="index === current ? 'page' : undefined" @click="setPage(index)">{{ index }}</button>
          <button type="button" aria-label="下一页" :disabled="current >= pageCount" @click="setPage(current + 1)"><ChevronRight :size="16" /></button>
        </nav>
      </div>
    </section>
    <DirectoryActionDialog v-if="dialog" v-bind="dialog" :registry="registry" @close="dialog = undefined" @saved="saved" />
    <div v-if="notice" class="alarm-notice" data-tone="success" role="status">
      <CircleCheck :size="20" /><strong>{{ notice }}</strong>
      <button type="button" class="alarm-icon-button" aria-label="关闭通知" @click="notice = ''"><X :size="17" /></button>
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.directory-row-actions a { display: grid; flex: none; place-items: center; width: 28px; height: 28px; border-radius: 4px; color: var(--admin-blue); background: #f1f5ff; }
.directory-row-actions a:hover { background: #e3ebff; }
</style>
