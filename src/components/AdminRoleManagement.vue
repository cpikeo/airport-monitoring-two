<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { ArrowLeft, ChevronLeft, ChevronRight, CircleCheck, Eye, Pencil, Plus, Power, RefreshCw, Search, Trash2, UsersRound, X } from 'lucide-vue-next'
import AdminSelect from './AdminSelect.vue'
import DeviceDetailCard from './DeviceDetailCard.vue'
import DeviceLogHistory from './DeviceLogHistory.vue'
import RoleActionDialog from './RoleActionDialog.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { maySignIn, profileFor } from '@/services/directoryRegistry'
import type { RoleRegistry } from '@/services/roleRegistry'
import { ADMIN_ROLE_ID, permissionGroups, permissionUrl, roleUrl } from '@/services/systemRoles'

const props = defineProps<{ registry: RoleRegistry; id?: string; userLinks: boolean; permissionLinks: boolean }>()
const defaults = { keyword: '', kind: '', state: '' }
const filters = reactive({ ...defaults })
const applied = shallowRef({ ...defaults })
const table = ref<HTMLDivElement>()
const page = ref(1)
const pageSize = 10
const rows = computed(() => props.registry.roles.value.filter(role => {
  const { keyword, kind, state } = applied.value
  return (!kind || (kind === 'builtin') === role.builtIn) && (!state || (state === 'enabled') === role.enabled) &&
    [role.label, role.code].some(value => value.toLowerCase().includes(keyword))
}))
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
const current = computed(() => Math.min(page.value, pageCount.value))
const pageRows = computed(() => rows.value.slice((current.value - 1) * pageSize, current.value * pageSize))
const pages = computed(() => {
  const start = Math.max(1, Math.min(current.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(pageCount.value, 5) }, (_, index) => start + index)
})
function setPage(index: number) {
  page.value = index
  if (table.value) table.value.scrollTop = 0
}
function search() {
  applied.value = { ...filters, keyword: filters.keyword.trim().toLowerCase() }
  setPage(1)
}
function reset() { Object.assign(filters, defaults); search() }

const detail = computed(() => props.registry.roles.value.find(role => role.id === props.id))
const fields = computed(() => {
  const role = detail.value
  if (!role) return []
  return [['角色名称', role.label], ['角色编码', role.code], ['类型', role.builtIn ? '预置角色' : '自定义角色'],
    ['状态', role.enabled ? '启用' : '停用'], ['显示顺序', String(role.order)], ['说明', role.description],
    ['创建时间', formatAlarmTimestamp(role.createdAt)], ['更新时间', formatAlarmTimestamp(role.updatedAt)]]
})
const currentGrants = computed(() => permissionGroups.map(group => ({
  ...group, permissions: group.permissions.filter(permission => detail.value?.grants.includes(permission.id)),
})).filter(group => group.permissions.length))
const members = computed(() => props.registry.membersFor(detail.value?.id ?? ''))
const logs = computed(() => detail.value ? props.registry.logsFor(detail.value.id).map(log => ({ ...log, result: '成功' })) : [])
const tabs = ['关联账号', '操作记录'] as const
const tab = ref<typeof tabs[number]>('关联账号')
watch(() => props.id, async id => {
  tab.value = '关联账号'
  await nextTick()
  document.getElementById(id && detail.value ? 'role-detail-title' : 'role-list-title')?.focus()
}, { immediate: true })

type Dialog = Pick<InstanceType<typeof RoleActionDialog>['$props'], 'role' | 'action'>
const dialog = shallowRef<Dialog>()
const notice = ref('')
let noticeTimer: number
function saved(message: string) {
  dialog.value = undefined
  notice.value = message
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.value = '' }, 4000)
}
onBeforeUnmount(() => window.clearTimeout(noticeTimer))
</script>

<template>
  <div v-if="registry.permissions.view" class="alarm-management">
    <article v-if="detail" class="badge-detail" aria-labelledby="role-detail-title">
      <header class="badge-detail-header">
        <a class="admin-back-icon" href="#/admin/roles" aria-label="返回列表" title="返回列表">
          <ArrowLeft :size="18" aria-hidden="true" />
        </a>
        <h2 id="role-detail-title" tabindex="-1">角色详情</h2>
        <span>{{ detail.label }} · {{ detail.code }}</span>
        <button v-if="registry.permissions.maintain && detail.id !== ADMIN_ROLE_ID" type="button" class="review-primary"
          @click="dialog = { role: detail }"><Pencil :size="15" />编辑角色</button>
      </header>
      <div class="badge-detail-grid">
        <DeviceDetailCard title="角色基础信息">
          <div class="device-detail-record">
            <dl class="device-detail-fields">
              <div v-for="[label, value] in fields" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
            </dl>
          </div>
        </DeviceDetailCard>
        <DeviceDetailCard title="功能权限">
          <p v-if="detail.id === ADMIN_ROLE_ID" class="device-detail-empty">全部平台权限 · 受保护角色</p>
          <template v-else>
            <p v-if="!detail.enabled" class="device-detail-empty">角色已停用，以下权限当前不生效。</p>
            <div v-for="group in currentGrants" :key="group.name" class="device-detail-record">
              <h4>{{ group.name }}</h4>
              <ul class="role-grant-list">
                <li v-for="permission in group.permissions" :key="permission.id">
                  <a v-if="permissionLinks" :href="permissionUrl(permission.id)" class="badge-link">{{ permission.label }}</a>
                  <strong v-else>{{ permission.label }}</strong><span>{{ permission.detail }}</span>
                </li>
              </ul>
            </div>
          </template>
        </DeviceDetailCard>
      </div>
      <section aria-label="角色关联与记录">
        <nav class="admin-tabs" aria-label="记录类型">
          <button v-for="name in tabs" :key="name" type="button" :aria-pressed="tab === name" @click="tab = name">{{ name }}</button>
        </nav>
        <DeviceDetailCard v-if="tab === '关联账号'" title="关联账号" :context="members.length + ' 个'">
          <p v-if="!members.length" class="device-detail-empty">当前角色暂无关联账号</p>
          <div v-else class="device-detail-record badge-data-scroll" role="region" aria-label="账号列表" tabindex="0">
            <table class="badge-detail-table">
              <thead><tr><th scope="col">账号</th><th scope="col">姓名</th><th scope="col">部门</th><th scope="col">账号状态</th><th scope="col">登录资格</th></tr></thead>
              <tbody>
                <tr v-for="account in members" :key="account.id">
                  <td><a v-if="userLinks" class="badge-link" :href="'#/admin/users?id=' + encodeURIComponent(account.id)">{{ account.account }}</a>
                    <template v-else>{{ account.account }}</template></td>
                  <td>{{ profileFor(account).name || '—' }}</td><td>{{ profileFor(account).department || '—' }}</td>
                  <td>{{ account.enabled ? '启用' : '禁用' }}</td><td>{{ maySignIn(account) ? '有效' : '不可用' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="userLinks" class="device-detail-record role-user-link">
            <a class="badge-link" :href="members.length ? '#/admin/users?role=' + encodeURIComponent(detail.id) : '#/admin/users'">
              <UsersRound :size="16" />{{ registry.permissions.maintain ? '前往用户管理分配角色' : '查看用户管理' }}
            </a>
          </div>
        </DeviceDetailCard>
        <DeviceLogHistory v-else title="操作记录" :context="detail.label" :records="logs"
          related-label="角色编码" :related-value="() => detail?.code" :changes="log => [['操作内容', log.detail]]" />
      </section>
    </article>

    <section v-else class="alarm-workspace-card" aria-labelledby="role-list-title">
      <header class="alarm-list-title">
        <h2 id="role-list-title" tabindex="-1">角色管理</h2>
        <p v-if="id" class="alarm-form-error">该角色已删除或不存在。</p>
      </header>
      <form class="alarm-filter-form role-filter" aria-label="角色查询" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label><span>角色关键词</span><input v-model="filters.keyword" type="search" placeholder="角色名称或编码" /></label>
          <AdminSelect v-model="filters.kind" label="角色类型" clearable
            :options="[{ value: '', label: '全部' }, { value: 'builtin', label: '预置角色' }, { value: 'custom', label: '自定义角色' }]" />
          <AdminSelect v-model="filters.state" label="角色状态" clearable
            :options="[{ value: '', label: '全部' }, { value: 'enabled', label: '启用' }, { value: 'disabled', label: '停用' }]" />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="reset"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar">
        <h3 id="role-table-title">角色列表</h3>
        <button v-if="registry.permissions.maintain" type="button" class="review-primary" @click="dialog = {}"><Plus :size="16" />新增角色</button>
      </div>
      <div ref="table" class="alarm-table-wrap" role="region" aria-labelledby="role-table-title" tabindex="0">
        <table class="admin-alarm-table role-table">
          <thead><tr>
            <th scope="col">角色名称</th><th scope="col">角色编码</th><th scope="col">类型</th><th scope="col">权限数</th>
            <th scope="col">关联账号</th><th scope="col">状态</th><th scope="col">显示顺序</th><th scope="col">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="role in pageRows" :key="role.id">
              <td><a class="badge-link" :href="roleUrl(role.id)">{{ role.label }}</a></td>
              <td>{{ role.code }}</td><td>{{ role.builtIn ? '预置角色' : '自定义角色' }}</td>
              <td>{{ role.id === ADMIN_ROLE_ID ? '全部' : role.grants.length }}</td>
              <td>{{ registry.counts.value.get(role.id) ?? 0 }}</td>
              <td><span class="badge-state" :data-tone="role.enabled ? 'green' : 'neutral'">{{ role.enabled ? '启用' : '停用' }}</span></td>
              <td>{{ role.order }}</td>
              <td><div class="alarm-row-actions">
                <a :href="roleUrl(role.id)" aria-label="查看详情" title="查看详情"><Eye :size="16" /></a>
                <template v-if="registry.permissions.maintain && role.id !== ADMIN_ROLE_ID">
                  <button type="button" aria-label="编辑角色" title="编辑角色" @click="dialog = { role }"><Pencil :size="16" /></button>
                  <button type="button" :aria-label="role.enabled ? '停用角色' : '启用角色'" :title="role.enabled ? '停用角色' : '启用角色'"
                    @click="dialog = { role, action: role.enabled ? '停用' : '启用' }"><Power :size="16" /></button>
                  <button v-if="!role.builtIn" type="button" aria-label="删除角色" title="删除角色" @click="dialog = { role, action: '删除' }"><Trash2 :size="16" /></button>
                </template>
              </div></td>
            </tr>
            <tr v-if="!pageRows.length"><td colspan="8" class="alarm-empty">暂无符合条件的角色</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span>共 {{ rows.length }} 条</span>
        <nav aria-label="角色列表分页">
          <button type="button" :disabled="current === 1" aria-label="上一页" @click="setPage(current - 1)"><ChevronLeft :size="18" /></button>
          <button v-for="item in pages" :key="item" type="button" :aria-current="item === current ? 'page' : undefined" @click="setPage(item)">{{ item }}</button>
          <button type="button" :disabled="current === pageCount" aria-label="下一页" @click="setPage(current + 1)"><ChevronRight :size="18" /></button>
        </nav>
      </div>
    </section>

    <RoleActionDialog v-if="dialog" :registry="registry" v-bind="dialog" @dismiss="dialog = undefined" @saved="saved" />
    <div v-if="notice" class="alarm-notice" role="status" data-tone="success">
      <CircleCheck :size="18" /><strong>{{ notice }}</strong>
      <button type="button" class="alarm-icon-button" aria-label="关闭提示" @click="notice = ''"><X :size="15" /></button>
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.role-filter { display: flex; align-items: end; gap: 14px; }
.role-filter .alarm-filter-grid { flex: 1 1 auto; grid-template: auto / repeat(3, minmax(0, 1fr)); gap: 10px 14px; }
.role-filter .alarm-filter-actions { display: flex; gap: 8px; }
.role-table { min-width: 780px; }
.role-table td { white-space: nowrap; }
.role-table .alarm-row-actions a {
  display: grid; place-items: center; width: 28px; height: 28px; border-radius: 4px; background: #f1f5ff; color: var(--admin-blue);
}
.role-table .alarm-row-actions a:hover { background: #e3ebff; }
.role-grant-list { display: grid; gap: 6px; margin: 7px 0 0; padding: 0; list-style: none; }
.role-grant-list li { display: grid; gap: 2px; font-size: 13px; }
.role-grant-list li span { color: var(--admin-muted); }
.role-user-link { display: flex; justify-content: end; }
@media (max-width: 630px) {
  .role-filter { flex-direction: column; align-items: stretch; }
  .role-filter .alarm-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .role-filter .alarm-filter-grid > label { grid-column: 1 / -1; }
  .role-filter .alarm-filter-actions { justify-content: end; padding: 0; border: 0; }
}
</style>
