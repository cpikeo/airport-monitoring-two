<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { ArrowLeft, ChevronLeft, ChevronRight, CircleCheck, Eye, KeyRound, RefreshCw, Search, X } from 'lucide-vue-next'
import AdminSelect from './AdminSelect.vue'
import DeviceDetailCard from './DeviceDetailCard.vue'
import PermissionAssignmentDialog from './PermissionAssignmentDialog.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { profileFor } from '@/services/directoryRegistry'
import type { PermissionRegistry } from '@/services/permissionRegistry'
import type { RoleRegistry } from '@/services/roleRegistry'
import { effectivePermissionIds, permissionLabel, permissionUrl, roleUrl } from '@/services/systemRoles'

const props = defineProps<{ registry: PermissionRegistry; roles: RoleRegistry; id?: string; userLinks: boolean }>()
const defaults = { keyword: '', group: '', type: '' }
const filters = reactive({ ...defaults })
const applied = shallowRef({ ...defaults })
const all = { value: '', label: '全部' }
const categories = [...new Set(props.registry.catalog.map(item => item.group))]
const table = ref<HTMLDivElement>()
const page = ref(1)
const pageSize = 10
const rows = computed(() => props.registry.catalog.filter(item => {
  const { keyword, group, type } = applied.value
  return (!group || group === item.group) && (!type || (type === 'restricted') === Boolean(item.restricted)) &&
    [item.label, item.id].some(value => value.toLowerCase().includes(keyword))
}))
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
const current = computed(() => Math.min(page.value, pageCount.value))
const pageRows = computed(() => rows.value.slice((current.value - 1) * pageSize, current.value * pageSize))
function setPage(index: number) {
  page.value = index
  if (table.value) table.value.scrollTop = 0
}
function search() {
  applied.value = { ...filters, keyword: filters.keyword.trim().toLowerCase() }
  setPage(1)
}
function reset() { Object.assign(filters, defaults); search() }

const detail = computed(() => props.registry.catalog.find(item => item.id === props.id))
const relatedRoles = computed(() => detail.value ? props.registry.rolesFor(detail.value.id) : [])
const relatedAccounts = computed(() => detail.value ? props.registry.accountsFor(detail.value.id) : [])
const logs = computed(() => detail.value ? props.registry.logsFor(detail.value.id) : [])
const included = computed(() => detail.value?.restricted ? detail.value.implies ?? [] :
  effectivePermissionIds([detail.value?.id ?? '']).filter(id => id !== detail.value?.id))
const tabs = ['授权角色', '关联账号', '变更记录'] as const
const tab = ref<typeof tabs[number]>('授权角色')
const assigning = ref(false)
watch(() => props.id, async id => {
  tab.value = '授权角色'
  assigning.value = false
  await nextTick()
  document.getElementById(id && detail.value ? 'permission-detail-title' : 'permission-list-title')?.focus()
}, { immediate: true })

const notice = ref('')
let noticeTimer: number
function saved() {
  assigning.value = false
  notice.value = '权限分配已更新'
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.value = '' }, 4000)
}
onBeforeUnmount(() => window.clearTimeout(noticeTimer))
</script>

<template>
  <div v-if="registry.permissions.view" class="alarm-management">
    <article v-if="detail" class="badge-detail" aria-labelledby="permission-detail-title">
      <header class="badge-detail-header">
        <a class="admin-back-icon" href="#/admin/permissions" aria-label="返回列表" title="返回列表">
          <ArrowLeft :size="18" aria-hidden="true" />
        </a>
        <h2 id="permission-detail-title" tabindex="-1">权限详情</h2>
        <span>{{ detail.label }} · {{ detail.id }}</span>
        <button v-if="registry.permissions.maintain && !detail.restricted" type="button" class="review-primary" @click="assigning = true">
          <KeyRound :size="16" />分配权限
        </button>
      </header>
      <DeviceDetailCard title="权限基础信息">
        <div class="device-detail-record">
          <dl class="device-detail-fields">
            <div><dt>权限名称</dt><dd>{{ detail.label }}</dd></div>
            <div><dt>权限编码</dt><dd>{{ detail.id }}</dd></div>
            <div><dt>业务分类</dt><dd>{{ detail.group }}</dd></div>
            <div><dt>分配范围</dt><dd>{{ detail.restricted ? '系统管理员专属' : '可分配给角色' }}</dd></div>
            <div><dt>功能说明</dt><dd>{{ detail.detail }}</dd></div>
            <div><dt>同时获得的权限</dt><dd class="permission-related-links">
              <a v-for="id in included" :key="id" class="badge-link" :href="permissionUrl(id)">{{ permissionLabel(id) }}</a>
              <template v-if="!included.length">—</template>
            </dd></div>
          </dl>
        </div>
      </DeviceDetailCard>
      <section aria-label="权限关系与记录">
        <nav class="admin-tabs" aria-label="记录类型">
          <button v-for="name in tabs" :key="name" type="button" :aria-pressed="tab === name" @click="tab = name">{{ name }}</button>
        </nav>
        <DeviceDetailCard v-if="tab === '授权角色'" title="授权角色" :context="relatedRoles.length + ' 个'">
          <p v-if="!relatedRoles.length" class="device-detail-empty">暂无关联角色</p>
          <div v-else class="device-detail-record badge-data-scroll" role="region" aria-label="授权角色列表" tabindex="0">
            <table class="badge-detail-table">
              <thead><tr><th scope="col">角色名称</th><th scope="col">角色状态</th><th scope="col">授权方式</th><th scope="col">其他授权来源</th><th scope="col">关联账号</th></tr></thead>
              <tbody>
                <tr v-for="item in relatedRoles" :key="item.role.id">
                  <td>
                    <a v-if="roles.permissions.view" class="badge-link" :href="roleUrl(item.role.id)">{{ item.role.label }}</a>
                    <template v-else>{{ item.role.label }}</template>
                  </td>
                  <td>{{ item.role.enabled ? '启用' : '停用' }}</td><td>{{ item.source }}</td>
                  <td>
                    <div class="permission-related-links">
                      <a v-for="grant in item.grants" :key="grant" class="badge-link" :href="permissionUrl(grant)">{{ permissionLabel(grant) }}</a>
                      <template v-if="!item.grants.length">—</template>
                    </div>
                  </td>
                  <td>{{ roles.counts.value.get(item.role.id) ?? 0 }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </DeviceDetailCard>
        <DeviceDetailCard v-else-if="tab === '关联账号'" title="关联账号" :context="relatedAccounts.length + ' 个'">
          <p v-if="!relatedAccounts.length" class="device-detail-empty">暂无关联账号</p>
          <div v-else class="device-detail-record badge-data-scroll" role="region" aria-label="权限关联账号列表" tabindex="0">
            <table class="badge-detail-table">
              <thead><tr><th scope="col">账号</th><th scope="col">姓名</th><th scope="col">部门</th><th scope="col">授权角色</th><th scope="col">权限状态</th></tr></thead>
              <tbody>
                <tr v-for="item in relatedAccounts" :key="item.account.id">
                  <td>
                    <a v-if="userLinks" class="badge-link" :href="'#/admin/users?id=' + encodeURIComponent(item.account.id)">{{ item.account.account }}</a>
                    <template v-else>{{ item.account.account }}</template>
                  </td>
                  <td>{{ profileFor(item.account).name || '—' }}</td><td>{{ profileFor(item.account).department || '—' }}</td>
                  <td>{{ item.assigned.map(entry => entry.role.label + (entry.role.enabled ? '' : '（停用）')).join('、') }}</td>
                  <td><span class="badge-state" :data-tone="item.effective ? 'green' : 'neutral'">{{ item.effective ? '生效' : '未生效' }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </DeviceDetailCard>
        <DeviceDetailCard v-else title="直接授权变更记录" :context="detail.label">
          <p v-if="!logs.length" class="device-detail-empty">暂无权限变更记录</p>
          <div v-else class="device-detail-record badge-data-scroll" role="region" aria-label="权限变更记录" tabindex="0">
            <table class="badge-detail-table">
              <thead><tr><th scope="col">时间</th><th scope="col">动作</th><th scope="col">操作人</th><th scope="col">变更内容</th></tr></thead>
              <tbody>
                <tr v-for="log in logs" :key="log.id">
                  <td>{{ formatAlarmTimestamp(log.at) }}</td><td>{{ log.action }}</td><td>{{ log.operator }}</td><td>{{ log.detail }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </DeviceDetailCard>
      </section>
      <PermissionAssignmentDialog v-if="assigning" :permission="detail" :registry="roles" @dismiss="assigning = false" @saved="saved" />
    </article>
    <section v-else class="alarm-workspace-card" aria-labelledby="permission-list-title">
      <header class="alarm-list-title">
        <h2 id="permission-list-title" tabindex="-1">权限管理</h2>
        <p v-if="id" class="alarm-form-error">该权限不存在。</p>
      </header>
      <form class="alarm-filter-form permission-filter" aria-label="权限查询" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label><span>权限关键词</span><input v-model="filters.keyword" type="search" placeholder="权限名称或编码" /></label>
          <AdminSelect v-model="filters.group" label="业务分类" :options="[all, ...categories]" clearable />
          <AdminSelect v-model="filters.type" label="分配范围"
            :options="[all, { value: 'assignable', label: '可分配给角色' }, { value: 'restricted', label: '系统管理员专属' }]" clearable />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="reset"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar"><h3 id="permission-table-title">权限目录</h3></div>
      <div ref="table" class="alarm-table-wrap" role="region" aria-labelledby="permission-table-title" tabindex="0">
        <table class="admin-alarm-table permission-table">
          <thead><tr><th scope="col">权限名称</th><th scope="col">权限编码</th><th scope="col">业务分类</th><th scope="col">分配范围</th>
            <th scope="col">启用角色</th><th scope="col">生效账号</th><th scope="col">操作</th></tr></thead>
          <tbody>
            <tr v-for="permission in pageRows" :key="permission.id">
              <td><a class="badge-link" :href="permissionUrl(permission.id)">{{ permission.label }}</a></td>
              <td><code>{{ permission.id }}</code></td><td>{{ permission.group }}</td><td>{{ permission.restricted ? '系统管理员专属' : '可分配给角色' }}</td>
              <td>{{ registry.stats.value.get(permission.id)?.roles ?? 0 }}</td>
              <td>{{ registry.stats.value.get(permission.id)?.accounts ?? 0 }}</td>
              <td><div class="alarm-row-actions"><a :href="permissionUrl(permission.id)" aria-label="查看详情" title="查看详情"><Eye :size="16" /></a></div></td>
            </tr>
            <tr v-if="!pageRows.length"><td colspan="7" class="alarm-empty">暂无符合条件的权限</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span>共 {{ rows.length }} 条</span>
        <nav aria-label="权限目录分页">
          <button type="button" :disabled="current === 1" aria-label="上一页" @click="setPage(current - 1)"><ChevronLeft :size="18" /></button>
          <button v-for="item in pageCount" :key="item" type="button" :aria-current="item === current ? 'page' : undefined" @click="setPage(item)">{{ item }}</button>
          <button type="button" :disabled="current === pageCount" aria-label="下一页" @click="setPage(current + 1)"><ChevronRight :size="18" /></button>
        </nav>
      </div>
    </section>
    <div v-if="notice" class="alarm-notice" role="status" data-tone="success">
      <CircleCheck :size="18" /><strong>{{ notice }}</strong>
      <button type="button" class="alarm-icon-button" aria-label="关闭提示" @click="notice = ''"><X :size="15" /></button>
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.permission-filter { display: flex; align-items: end; gap: 14px; }
.permission-filter .alarm-filter-grid { flex: 1; grid-template: auto / repeat(3, minmax(0, 1fr)); gap: 10px 14px; }
.permission-filter .alarm-filter-actions { display: flex; gap: 8px; }
.permission-table { min-width: 750px; }
.permission-table td { white-space: nowrap; }
.permission-table td code { color: var(--admin-muted); }
.permission-table .alarm-row-actions a {
  display: grid; place-items: center; width: 28px; height: 28px; border-radius: 4px; background: #f1f5ff; color: var(--admin-blue);
}
.permission-table .alarm-row-actions a:hover { background: #e3ebff; }
.permission-related-links { display: flex; flex-wrap: wrap; gap: 4px 12px; }
@media (max-width: 630px) {
  .permission-filter { flex-direction: column; align-items: stretch; }
  .permission-filter .alarm-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .permission-filter .alarm-filter-grid > label { grid-column: 1 / -1; }
  .permission-filter .alarm-filter-actions { justify-content: end; padding: 0; border: 0; }
}
</style>
