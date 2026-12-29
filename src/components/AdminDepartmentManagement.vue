<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { ArrowLeft, CircleCheck, Eye, Pencil, Plus, Power, RefreshCw, Search, Trash2, X } from 'lucide-vue-next'
import AdminSelect from './AdminSelect.vue'
import DepartmentActionDialog from './DepartmentActionDialog.vue'
import DeviceDetailCard from './DeviceDetailCard.vue'
import DeviceLogHistory from './DeviceLogHistory.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { departmentPath, departmentRows, departmentUrl, type DepartmentNode, type DepartmentRecord } from '@/services/departments'
import type { DepartmentRegistry } from '@/services/departmentRegistry'

const props = defineProps<{ registry: DepartmentRegistry; id?: string; peopleLinks: boolean; accountLinks: boolean; vehicleLinks: boolean }>()
const defaults = { keyword: '', status: '' }
const filters = reactive({ ...defaults })
const applied = shallowRef({ ...defaults })
const collapsed = ref(new Set<string>())
const searchActive = computed(() => Boolean(applied.value.keyword || applied.value.status))
const filtersMatch = (node: DepartmentNode) => {
  const query = applied.value
  return (!query.status || query.status === status(node)) && [node.name, node.code].some(value => value.toLowerCase().includes(query.keyword))
}
function searchTree(nodes: readonly DepartmentNode[]): DepartmentNode[] {
  return nodes.flatMap(node => {
    const children = searchTree(node.children)
    return filtersMatch(node) || children.length ? [{ ...node, children }] : []
  })
}
const results = computed(() => searchActive.value ? searchTree(props.registry.tree.value) : props.registry.tree.value)
const visibleRows = computed(() => departmentRows(results.value, collapsed.value))
const detail = computed(() => departmentRows(props.registry.tree.value).find(item => item.node.id === props.id)?.node)
const path = computed(() => departmentPath(detail.value?.id ?? ''))
const related = computed(() => props.registry.references(detail.value?.name ?? ''))
const logs = computed(() => detail.value ? props.registry.logsFor(detail.value.id).map(log => ({ ...log, result: '成功' })) : [])
const fields = computed(() => {
  const node = detail.value
  if (!node) return []
  return [
    ['部门名称', node.name], ['部门编码', node.code], ['节点类型', node.kind], ['状态', status(node)],
    ['上级部门', path.value.slice(0, -1).map(item => item.name).join(' / ') || '顶级组织'],
    ['负责人', leaderName(node)], ['联系电话', node.phone], ['显示顺序', String(node.order)],
    ['创建时间', formatAlarmTimestamp(node.createdAt)], ['更新时间', formatAlarmTimestamp(node.updatedAt)], ['备注', node.note],
  ]
})
const tabs = ['关联档案', '操作记录'] as const
const tab = ref<typeof tabs[number]>('关联档案')
watch(() => props.id, async id => {
  tab.value = '关联档案'
  await nextTick()
  document.getElementById(id && detail.value ? 'department-detail-title' : 'department-list-title')?.focus()
}, { immediate: true })

function status(node: DepartmentNode) {
  if (!node.enabled) return '停用'
  return node.effectiveEnabled ? '启用' : '随上级停用'
}
function leaderName(node: DepartmentRecord) {
  if (!node.leaderId) return '—'
  const person = props.registry.leader(node.leaderId)
  return person?.status === '在职' && !person.deletedAt ? person.name : (person?.name || node.leaderId) + '（待更新）'
}
function toggle(id: string) {
  if (collapsed.value.has(id)) collapsed.value.delete(id)
  else collapsed.value.add(id)
}
function search() {
  applied.value = { keyword: filters.keyword.trim().toLowerCase(), status: filters.status }
  collapsed.value.clear()
}
function reset() {
  Object.assign(filters, defaults)
  search()
}
function foldAll() {
  collapsed.value = new Set(departmentRows(results.value).filter(item => item.node.children.length).map(item => item.node.id))
}
type Dialog = Pick<InstanceType<typeof DepartmentActionDialog>['$props'], 'record' | 'parent' | 'action'>
const dialog = shallowRef<Dialog>()
const notice = ref('')
let noticeTimer: number
function saved(message: string) {
  const wasDeleted = dialog.value?.action === '删除' && props.id === dialog.value?.record?.id
  dialog.value = undefined
  if (wasDeleted) window.location.hash = '/admin/departments'
  notice.value = message
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.value = '' }, 4000)
}
onBeforeUnmount(() => window.clearTimeout(noticeTimer))
</script>

<template>
  <div v-if="registry.permissions.view" class="alarm-management">
    <article v-if="detail" class="badge-detail" aria-labelledby="department-detail-title">
      <header class="badge-detail-header">
        <a class="admin-back-icon" href="#/admin/departments" aria-label="返回列表" title="返回列表">
          <ArrowLeft :size="18" aria-hidden="true" />
        </a>
        <h2 id="department-detail-title" tabindex="-1">部门详情</h2>
        <span>{{ detail.name }} · {{ detail.code }}</span>
        <button v-if="registry.permissions.maintain" type="button" class="review-secondary" @click="dialog = { record: detail }"><Pencil :size="15" />编辑部门</button>
        <button v-if="registry.permissions.maintain && detail.effectiveEnabled" type="button" class="review-primary" @click="dialog = { parent: detail }"><Plus :size="16" />新增子部门</button>
      </header>
      <div class="badge-detail-grid">
        <DeviceDetailCard title="部门基础信息">
          <div class="device-detail-record">
            <dl class="device-detail-fields">
              <div v-for="[label, value] in fields" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
            </dl>
          </div>
        </DeviceDetailCard>
        <DeviceDetailCard title="直属子部门" :context="detail.children.length + ' 个'">
          <p v-if="!detail.children.length" class="device-detail-empty">暂无直属子部门</p>
          <div v-for="child in detail.children" :key="child.id" class="device-detail-record department-related">
            <a class="badge-link" :href="departmentUrl(child.id)">{{ child.name }}</a><span>{{ child.code }} · {{ status(child) }}</span>
          </div>
        </DeviceDetailCard>
      </div>
      <section aria-label="部门关联与记录">
        <nav class="admin-tabs" aria-label="记录类型">
          <button v-for="name in tabs" :key="name" type="button" :aria-pressed="tab === name" @click="tab = name">{{ name }}</button>
        </nav>
        <div v-if="tab === '关联档案'" class="department-related-grid">
          <DeviceDetailCard title="直属人员" :context="related.people.length + ' 人'">
            <p v-if="!related.people.length" class="device-detail-empty">暂无直属人员</p>
            <div v-for="person in related.people" :key="person.id" class="device-detail-record department-related">
              <a v-if="peopleLinks" class="badge-link" :href="'#/admin/personnel?id=' + encodeURIComponent(person.id)">{{ person.name }}</a>
              <strong v-else>{{ person.name }}</strong><span>{{ person.id }} · {{ person.status }}</span>
            </div>
          </DeviceDetailCard>
          <DeviceDetailCard title="关联账号" :context="related.accounts.length + ' 个'">
            <p v-if="!related.accounts.length" class="device-detail-empty">暂无关联账号</p>
            <div v-for="account in related.accounts" :key="account.id" class="device-detail-record department-related">
              <a v-if="accountLinks" class="badge-link" :href="'#/admin/users?id=' + encodeURIComponent(account.id)">{{ account.account }}</a>
              <strong v-else>{{ account.account }}</strong><span>{{ account.enabled ? '启用' : '禁用' }}</span>
            </div>
          </DeviceDetailCard>
          <DeviceDetailCard title="直属车辆" :context="related.vehicles.length + ' 辆'">
            <p v-if="!related.vehicles.length" class="device-detail-empty">暂无直属车辆</p>
            <div v-for="vehicle in related.vehicles" :key="vehicle.id" class="device-detail-record department-related">
              <a v-if="vehicleLinks" class="badge-link" :href="'#/admin/vehicles?id=' + encodeURIComponent(vehicle.id)">{{ vehicle.callSign }}</a>
              <strong v-else>{{ vehicle.callSign }}</strong><span>{{ vehicle.vehicleType }}</span>
            </div>
          </DeviceDetailCard>
        </div>
        <DeviceLogHistory v-else title="操作记录" :context="detail.name" :records="logs" related-label="部门编码"
          :related-value="() => detail?.code" :changes="log => [['操作内容', log.detail]]" />
      </section>
    </article>
    <section v-else class="alarm-workspace-card" aria-labelledby="department-list-title">
      <header class="alarm-list-title">
        <h2 id="department-list-title" tabindex="-1">部门管理</h2>
        <p v-if="id" class="alarm-form-error">该部门已删除或不存在。</p>
      </header>
      <form class="alarm-filter-form department-filter" aria-label="部门查询" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label><span>部门关键词</span><input v-model="filters.keyword" type="search" placeholder="部门名称或编码" /></label>
          <AdminSelect v-model="filters.status" label="状态" clearable
            :options="[{ value: '', label: '全部' }, '启用', '停用', '随上级停用']" />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="reset"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar department-toolbar">
        <h3 id="department-tree-title">部门列表</h3>
        <div class="department-list-actions">
          <button type="button" class="review-secondary" @click="collapsed.clear()">全部展开</button>
          <button type="button" class="review-secondary" @click="foldAll">全部折叠</button>
          <button v-if="registry.permissions.maintain" type="button" class="review-primary" @click="dialog = {}"><Plus :size="16" />新增部门</button>
        </div>
      </div>
      <div class="alarm-table-wrap" role="region" aria-labelledby="department-tree-title" tabindex="0">
        <table class="admin-alarm-table department-table">
          <thead><tr>
            <th scope="col">部门名称</th><th scope="col">部门编码</th><th scope="col">节点类型</th><th scope="col">负责人</th>
            <th scope="col">联系电话</th><th scope="col">显示顺序</th><th scope="col">直属人员</th><th scope="col">状态</th><th scope="col">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="{ node, level } in visibleRows" :key="node.id">
              <td><div class="department-table-name" :style="{ paddingInlineStart: (level - 1) * 24 + 'px' }">
                <button v-if="node.children.length" type="button" class="department-tree-toggle" :aria-expanded="!collapsed.has(node.id)"
                  :aria-label="(collapsed.has(node.id) ? '展开' : '折叠') + node.name" @click="toggle(node.id)"><span /></button>
                <span v-else class="department-tree-indent" />
                <a class="badge-link" :href="departmentUrl(node.id)">{{ node.name }}</a>
              </div></td>
              <td>{{ node.code }}</td><td>{{ node.kind }}</td><td>{{ leaderName(node) }}</td><td>{{ node.phone || '—' }}</td>
              <td>{{ node.order }}</td><td>{{ registry.referenceCounts.value.get(node.id)?.people ?? 0 }}</td>
              <td><span class="badge-state" :data-tone="node.effectiveEnabled ? 'green' : 'neutral'">{{ status(node) }}</span></td>
              <td><div class="alarm-row-actions">
                <a :href="departmentUrl(node.id)" aria-label="查看详情" title="查看详情"><Eye :size="16" /></a>
                <template v-if="registry.permissions.maintain">
                  <button v-if="node.effectiveEnabled" type="button" aria-label="新增子部门" title="新增子部门" @click="dialog = { parent: node }"><Plus :size="16" /></button>
                  <button type="button" aria-label="编辑部门" title="编辑部门" @click="dialog = { record: node }"><Pencil :size="16" /></button>
                  <button type="button" :aria-label="node.enabled ? '停用部门' : '启用部门'" :title="node.enabled ? '停用部门' : '启用部门'"
                    @click="dialog = { record: node, action: node.enabled ? '停用' : '启用' }"><Power :size="16" /></button>
                  <button type="button" aria-label="删除部门" title="删除部门" @click="dialog = { record: node, action: '删除' }"><Trash2 :size="16" /></button>
                </template>
              </div></td>
            </tr>
            <tr v-if="!visibleRows.length"><td colspan="9" class="alarm-empty">暂无符合条件的部门</td></tr>
          </tbody>
        </table>
      </div>
    </section>
    <DepartmentActionDialog v-if="dialog" :registry="registry" v-bind="dialog" @dismiss="dialog = undefined" @saved="saved" />
    <div v-if="notice" class="alarm-notice" role="status" data-tone="success">
      <CircleCheck :size="18" /><strong>{{ notice }}</strong>
      <button type="button" class="alarm-icon-button" aria-label="关闭提示" @click="notice = ''"><X :size="15" /></button>
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.department-filter { display: flex; align-items: end; gap: 14px; }
.department-filter .alarm-filter-grid { flex: 1 1 auto; grid-template: auto / repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
.department-filter .alarm-filter-actions { display: flex; gap: 8px; }
.department-toolbar { flex-wrap: wrap; }
.department-list-actions { display: flex; flex-wrap: wrap; gap: 7px; }
.department-table { min-width: 950px; }
.department-table td { white-space: nowrap; }
.department-table-name { display: flex; align-items: center; }
.department-tree-toggle, .department-tree-indent { display: grid; flex: 0 0 22px; place-items: center; }
.department-tree-toggle { min-height: 24px; padding: 0; border: 0; background: transparent; cursor: pointer; }
.department-tree-toggle span { border-block-start: 6px solid var(--admin-muted); border-inline: 4px solid transparent; transform: rotate(-90deg); }
.department-tree-toggle[aria-expanded='true'] span { transform: none; }
.department-tree-toggle:hover span { border-block-start-color: var(--admin-blue); }
.department-table .alarm-row-actions a {
  display: grid; place-items: center; width: 28px; height: 28px; border-radius: 4px; background: #f1f5ff; color: var(--admin-blue);
}
.department-table .alarm-row-actions a:hover { background: #e3ebff; }
.department-related-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.department-related { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 10px; }
.department-related span { color: var(--admin-muted); font-size: 13px; }
@media (max-width: 770px) { .department-related-grid { grid-template-columns: 1fr; } }
@media (max-width: 560px) {
  .department-filter { flex-direction: column; align-items: stretch; }
  .department-filter .alarm-filter-actions { justify-content: end; padding: 0; border: 0; }
}
</style>
