<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, Download, Eye, RefreshCw, Search, X } from 'lucide-vue-next'
import AdminSelect from './AdminSelect.vue'
import AdminDateRangePicker from './AdminDateRangePicker.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { airportState } from '@/services/airportStore'
import { board } from '@/runway/client'
import { filterSystemLogs, logModules, readSystemLogs, systemLogCsv, systemLogArchiveKey,
  type LogFilters, type LogKind, type SystemLog } from '@/services/systemLogRegistry'

const props = defineProps<{ grants: readonly string[] }>()
const kinds = [{ key: 'operation', label: '操作日志' }, { key: 'login', label: '登录日志' }] as const
const kind = ref<LogKind>('operation')
const defaults: LogFilters = { keyword: '', module: '', result: '', start: '', end: '' }
const filters = reactive({ ...defaults })
const applied = shallowRef({ ...defaults })
const logs = shallowRef<SystemLog[]>([])
const error = ref('')
const page = ref(1)
const pageSize = 10
const table = ref<HTMLDivElement>()
const modal = ref<HTMLDialogElement>()
const selected = shallowRef<SystemLog>()
const rows = computed(() => filterSystemLogs(logs.value, kind.value, applied.value))
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
const currentPage = computed(() => Math.min(page.value, pageCount.value))
const pageRows = computed(() => rows.value.slice((currentPage.value - 1) * pageSize, currentPage.value * pageSize))
const pages = computed(() => {
  const start = Math.max(1, Math.min(currentPage.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(5, pageCount.value) }, (_, index) => start + index)
})
const heading = computed(() => kind.value === 'operation' ? '操作日志' : '登录日志')
function setPage(next: number) {
  page.value = next
  if (table.value) table.value.scrollTop = 0
}
function refresh() {
  try {
    logs.value = readSystemLogs(props.grants)
    error.value = ''
  } catch (cause) {
    logs.value = []
    error.value = cause instanceof Error ? cause.message : '读取日志失败，请刷新重试。'
  }
}
function search() {
  applied.value = { ...filters }
  setPage(1)
}
function reset() {
  Object.assign(filters, defaults)
  search()
}
function switchKind(next: LogKind) {
  if (kind.value === next) return
  kind.value = next
  reset()
}
function syncStorage(event: StorageEvent) {
  if (event.key === null || event.key === systemLogArchiveKey) refresh()
}
function showDetails(log: SystemLog) {
  selected.value = log
  modal.value?.showModal()
}
function exportCsv() {
  if (!rows.value.length) return
  const url = URL.createObjectURL(new Blob([systemLogCsv(rows.value, kind.value)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = heading.value + '-' + formatAlarmTimestamp(Date.now()).slice(0, 10) + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
onMounted(() => {
  refresh()
  window.addEventListener('storage', syncStorage)
})
watch([airportState, () => props.grants], refresh)
watch(()=>board.value?.jobs.map(j=>j.id+':'+j.history.length).join(),refresh)
onUnmounted(() => window.removeEventListener('storage', syncStorage))
</script>

<template>
  <div class="alarm-management">
    <section class="alarm-workspace-card" aria-labelledby="audit-page-title">
      <header class="alarm-list-title"><h2 id="audit-page-title">系统日志</h2></header>
      <nav class="admin-tabs" aria-label="日志类型">
        <button v-for="item in kinds" :key="item.key" type="button" :aria-pressed="kind === item.key" @click="switchKind(item.key)">{{ item.label }}</button>
      </nav>
      <form class="alarm-filter-form audit-filter" aria-label="日志查询" @submit.prevent="search">
        <div class="alarm-filter-grid" :data-kind="kind">
          <label><span>关键词</span><input v-model="filters.keyword" type="search" :placeholder="kind === 'login' ? '账号、姓名或失败原因' : '操作人、动作、业务对象或说明'" /></label>
          <AdminSelect v-if="kind === 'operation'" v-model="filters.module" label="业务模块" :options="[{ value: '', label: '全部' }, ...logModules]" clearable />
          <AdminSelect v-model="filters.result" label="结果" :options="[{ value: '', label: '全部' }, '成功', '失败']" clearable />
          <AdminDateRangePicker v-model:start="filters.start" v-model:end="filters.end" :label="kind === 'login' ? '登录日期' : '操作日期'" />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="reset">重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar audit-toolbar">
        <h3 id="audit-table-title">{{ heading }}</h3>
        <div>
          <button type="button" class="review-secondary" @click="refresh"><RefreshCw :size="15" />刷新</button>
          <button type="button" class="review-primary" :disabled="!rows.length" @click="exportCsv"><Download :size="15" />导出筛选结果</button>
        </div>
      </div>
      <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
      <div ref="table" class="alarm-table-wrap" role="region" aria-labelledby="audit-table-title" tabindex="0">
        <table class="admin-alarm-table audit-table">
          <thead><tr>
            <th scope="col">{{ kind === 'operation' ? '操作时间' : '登录时间' }}</th>
            <template v-if="kind === 'operation'"><th scope="col">业务模块</th><th scope="col">操作</th></template>
            <th scope="col">{{ kind === 'operation' ? '操作人' : '账号' }}</th><th scope="col">{{ kind === 'operation' ? '业务对象' : '姓名' }}</th>
            <th scope="col">结果</th><th v-if="kind === 'login'" scope="col">结束时间</th><th scope="col">说明</th><th scope="col">详情</th>
          </tr></thead>
          <tbody>
            <tr v-for="log in pageRows" :key="log.id">
              <td><time>{{ formatAlarmTimestamp(log.at) }}</time></td>
              <template v-if="kind === 'operation'"><td>{{ log.module }}</td><td>{{ log.action }}</td></template>
              <td>{{ log.operator || '—' }}</td><td>{{ log.target || '—' }}</td>
              <td><span class="badge-state" :data-tone="log.result === '成功' ? 'green' : 'red'">{{ log.result }}</span></td>
              <td v-if="kind === 'login'"><time>{{ formatAlarmTimestamp(log.endedAt) || '—' }}</time></td>
              <td><span class="audit-summary">{{ log.detail || '—' }}</span></td>
              <td><div class="alarm-row-actions"><button type="button" aria-label="查看日志详情" title="查看日志详情" @click="showDetails(log)"><Eye :size="16" /></button></div></td>
            </tr>
            <tr v-if="!pageRows.length"><td :colspan="kind === 'operation' ? 8 : 7" class="alarm-empty">暂无符合条件的日志</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span>共 {{ rows.length }} 条</span>
        <nav aria-label="日志分页">
          <button type="button" :disabled="currentPage === 1" aria-label="上一页" @click="setPage(currentPage - 1)"><ChevronLeft :size="18" /></button>
          <button v-for="item in pages" :key="item" type="button" :aria-current="item === currentPage ? 'page' : undefined" @click="setPage(item)">{{ item }}</button>
          <button type="button" :disabled="currentPage === pageCount" aria-label="下一页" @click="setPage(currentPage + 1)"><ChevronRight :size="18" /></button>
        </nav>
      </div>
    </section>
    <dialog ref="modal" class="alarm-review-dialog badge-dialog" aria-labelledby="audit-detail-title" @close="selected = undefined">
      <header class="alarm-review-header">
        <h3 id="audit-detail-title">{{ selected?.kind === 'login' ? '登录日志详情' : '操作日志详情' }}</h3>
        <button type="button" class="alarm-icon-button" aria-label="关闭日志详情" @click="modal?.close()"><X :size="18" /></button>
      </header>
      <div v-if="selected" class="alarm-review-body">
        <dl class="alarm-review-fields">
          <div><dt>时间</dt><dd>{{ formatAlarmTimestamp(selected.at) }}</dd></div>
          <div><dt>模块</dt><dd>{{ selected.module }}</dd></div>
          <div><dt>操作</dt><dd>{{ selected.action }}</dd></div>
          <div><dt>{{ selected.kind === 'login' ? '账号' : '操作人' }}</dt><dd>{{ selected.operator || '—' }}</dd></div>
          <div><dt>{{ selected.kind === 'login' ? '姓名' : '业务对象' }}</dt><dd>{{ selected.target || '—' }}</dd></div>
          <div><dt>结果</dt><dd>{{ selected.result }}</dd></div>
          <template v-if="selected.kind === 'login'">
            <div><dt>会话结束时间</dt><dd>{{ formatAlarmTimestamp(selected.endedAt) || '—' }}</dd></div>
            <div class="badge-form-wide"><dt>客户端</dt><dd>{{ selected.client || '—' }}</dd></div>
          </template>
          <div class="badge-form-wide"><dt>说明</dt><dd class="audit-detail-text">{{ selected.detail || '—' }}</dd></div>
        </dl>
      </div>
    </dialog>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.audit-filter { display: flex; align-items: end; gap: 14px; margin-top: 8px; }
.audit-filter .alarm-filter-grid { flex: 1; grid-template: auto / minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.4fr); gap: 10px 14px; }
.audit-filter .alarm-filter-grid[data-kind='login'] { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 1.4fr); }
.audit-filter .alarm-filter-actions { display: flex; gap: 8px; }
.audit-toolbar { flex-wrap: wrap; }
.audit-toolbar > div { display: flex; gap: 7px; }
.audit-toolbar button:disabled { opacity: .5; cursor: default; }
.audit-table { min-width: 800px; }
.audit-table :is(th, td) { white-space: nowrap; }
.audit-summary { display: block; max-width: clamp(170px, 21vw, 410px); overflow: hidden; text-overflow: ellipsis; }
.audit-detail-text { white-space: pre-wrap; }
@media (max-width: 1040px) {
  .audit-filter { flex-direction: column; align-items: stretch; }
  .audit-filter .alarm-filter-actions { justify-content: end; padding: 0; border: 0; }
}
@media (max-width: 640px) {
  .audit-filter .alarm-filter-grid, .audit-filter .alarm-filter-grid[data-kind='login'] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
