<script setup lang="ts">
import TimeoutWarnings from '../runway/TimeoutWarnings.vue'
import AdminSelect from './AdminSelect.vue'
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { Bird, CarFront, ChevronLeft, ChevronRight, CircleCheck, Eye, Flag, Info, PersonStanding, RefreshCw, Search, TriangleAlert, X } from 'lucide-vue-next'
import AdminAlarmDetail from './AdminAlarmDetail.vue'
import AdminDateRangePicker from './AdminDateRangePicker.vue'
import DroneIcon from './common/DroneIcon.vue'
import {
  alarmKinds, alarmStatuses, compareManagedAlarms, falseAlarmReasons, formatAlarmTimestamp,
  sourceLabel, statusLabel, targetName, targetNumber, triggerTimestamp, zoneLabel,
} from '@/data/alarmManagement'
import type { RealtimeState } from '@/composables/useRealtime'
import type { AlarmRecord, AlarmReviewAction, AlarmStatus, Severity, TargetKind } from '@/types'
import { triggerLabels } from '@/data/admissionSpatial'

const props = defineProps<{ realtime: RealtimeState; operator: string; canView: boolean; recordId?: string }>()
const { managementFeed: records, alarms: liveAlarms, canReviewAlarms, applyAlarmAction, refreshAlarmRecords } = props.realtime
const targetIcons = { 人员: PersonStanding, 车辆: CarFront, 鸟群: Bird, 无人机: DroneIcon }

interface Filters {
  number: string
  type: TargetKind | ''
  severity: Severity | ''
  status: AlarmStatus | ''
  trigger: keyof typeof triggerLabels | ''
  start: string
  end: string
}
const defaults: Filters = { number: '', type: '', severity: '', status: '', trigger: '', start: '', end: '' }
const filters = reactive({ ...defaults })
const applied = shallowRef({ ...defaults })
const listTitle = ref<HTMLHeadingElement>()
const page = ref(1)
const pageSize = 8
const tableRegion = ref<HTMLDivElement>()

function alarmTime(record: AlarmRecord) {
  return formatAlarmTimestamp(triggerTimestamp(record)) || record.time
}
const filtered = computed(() => {
  const { number, type, severity, status, trigger, start, end } = applied.value
  const keyword = number.trim().toLowerCase()
  return records.value.filter(record => {
    if (type && record.type !== type) return false
    if (severity && record.severity !== severity) return false
    if (status && record.status !== status) return false
    const recordTrigger = record.ruleContext?.trigger ?? (record.type === '人员' || record.type === '车辆' ? 'unauthorized' : undefined)
    if (trigger && recordTrigger !== trigger) return false
    if (keyword && !targetNumber(record).toLowerCase().includes(keyword)) return false
    if (start && (!record.date || record.date < start)) return false
    if (end && (!record.date || record.date > end)) return false
    return true
  }).sort(compareManagedAlarms)
})
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))
const currentPage = computed(() => Math.min(page.value, pageCount.value))
const pageRows = computed(() => filtered.value.slice((currentPage.value - 1) * pageSize, currentPage.value * pageSize))
const pages = computed(() => {
  const first = Math.max(1, Math.min(currentPage.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(pageCount.value, 5) }, (_, index) => first + index)
})

function goToPage(number: number) {
  page.value = number
  if (tableRegion.value) tableRegion.value.scrollTop = 0
}

function search() {
  applied.value = { ...filters }
  goToPage(1)
}

function resetFilters() {
  Object.assign(filters, defaults)
  search()
}

const selected = shallowRef<AlarmRecord>()
const detail = computed(() => selected.value ? records.value.find(record => record.id === selected.value?.id) ?? selected.value : undefined)
const isLive = computed(() => liveAlarms.value.some(record => record.id === selected.value?.id))

async function openDetails(record: AlarmRecord) {
  selected.value = record
  await nextTick()
  document.getElementById('alarm-detail-title')?.focus()
}

async function returnToList() {
  if (props.recordId) window.location.hash = '/admin/alarms'
  selected.value = undefined
  await nextTick()
  listTitle.value?.focus()
}
watch(() => props.recordId, id => {
  const record = id && records.value.find(item => item.id === id)
  if (record && props.canView) void openDetails(record)
  else selected.value = undefined
}, { immediate: true })

const notice = ref<{ title: string; text: string; tone: 'success' | 'info' }>()
let noticeTimer: number | undefined

function notify(title: string, text: string, tone: 'success' | 'info' = 'success') {
  window.clearTimeout(noticeTimer)
  notice.value = { title, text, tone }
  noticeTimer = window.setTimeout(() => { notice.value = undefined }, 4500)
}

async function refresh() {
  if (!await refreshAlarmRecords()) return notify('刷新失败', '请检查网络或重新登录后重试。', 'info')
  notify('列表已刷新', '已更新告警状态和处置记录。', 'info')
}

onBeforeUnmount(() => window.clearTimeout(noticeTimer))

const dialog = ref<HTMLDialogElement>()
const pending = shallowRef<{ record: AlarmRecord; type: AlarmReviewAction['type'] }>()
const confirming = computed(() => pending.value && (records.value.find(record => record.id === pending.value?.record.id) ?? pending.value.record))
const falseAlarm = computed(() => pending.value?.type === 'false-alarm')
const note = ref('')
const reason = ref('')
const reviewError = ref('')

async function openReview(record: AlarmRecord, type: AlarmReviewAction['type']) {
  if (!canReviewAlarms || record.status !== '未处置') return
  pending.value = { record, type }
  note.value = ''
  reason.value = ''
  reviewError.value = ''
  await nextTick()
  dialog.value?.showModal()
}

async function confirmReview() {
  const record = confirming.value
  const action = pending.value
  if (!record || !action || !canReviewAlarms) return
  if (falseAlarm.value && !falseAlarmReasons.includes(reason.value)) {
    reviewError.value = '请选择误报原因。'
    return
  }
  if (!await applyAlarmAction(record, {
    type: action.type, note: note.value,
    ...(falseAlarm.value ? { reason: reason.value } : {}),
  })) {
    reviewError.value = '处置未保存。请刷新核对告警状态和网络连接。'
    return
  }
  if (pending.value !== action) return
  dialog.value?.close()
  notify('处理结果已保存', falseAlarm.value ? '该告警已标记为误报。' : '该告警已标记为已处置。')
}
</script>

<template>
  <div class="alarm-management">
    <section v-if="!canView" class="alarm-workspace-card alarm-denied" aria-label="访问权限">当前账号没有告警查看权限。</section>

    <AdminAlarmDetail v-else-if="detail" :key="detail.id" :alarm="detail" :live="isLive" :can-review="canReviewAlarms"
      @back="returnToList" @review="openReview(detail, $event)" />

    <section v-else class="alarm-workspace-card" aria-labelledby="alarm-list-heading">
      <header class="alarm-list-title" style="display:flex;align-items:center"><h2 id="alarm-list-heading" ref="listTitle" tabindex="-1">告警管理</h2><TimeoutWarnings/></header>
      <form class="alarm-filter-form" aria-label="告警查询" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label><span>目标编号</span><input v-model="filters.number" type="search" placeholder="工牌或车载定位终端编号" /></label>
          <AdminSelect v-model="filters.type" label="告警类型" clearable
            :options="[{ value: '', label: '全部' }, ...alarmKinds.map(kind => ({ value: kind, label: kind + '侵入' }))]" />
          <AdminSelect v-model="filters.severity" label="风险等级" clearable
            :options="[{ value: '', label: '全部' }, '一般', '严重']" />
          <AdminSelect v-model="filters.status" label="处理状态" clearable
            :options="[{ value: '', label: '全部' }, ...alarmStatuses.map(status => ({ value: status, label: statusLabel(status) }))]" />
          <AdminSelect v-model="filters.trigger" label="触发规则" clearable
            :options="[{ value: '', label: '全部' }, ...Object.entries(triggerLabels).map(([value, label]) => ({ value: value as keyof typeof triggerLabels, label }))]" />
          <AdminDateRangePicker v-model:start="filters.start" v-model:end="filters.end" label="告警时间" />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="resetFilters"><RefreshCw :size="14" />重置</button>
        </div>
      </form>

      <div class="alarm-list-toolbar">
        <h3>告警列表</h3>
        <button type="button" class="review-secondary" @click="refresh"><RefreshCw :size="15" />刷新</button>
      </div>

      <div ref="tableRegion" class="alarm-table-wrap" role="region" aria-label="告警列表" tabindex="0">
        <table class="admin-alarm-table">
          <thead>
            <tr>
              <th scope="col">告警类型</th><th scope="col">目标编号</th><th scope="col">风险等级</th>
              <th scope="col">触发规则</th><th scope="col">侵入区域</th><th scope="col">告警时间</th>
              <th scope="col">告警来源</th><th scope="col">处理状态</th><th scope="col">处理人员</th>
              <th scope="col">处理时间</th><th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="record in pageRows" :key="record.id">
              <td><span class="alarm-table-type" :data-kind="record.type"><component :is="targetIcons[record.type]" :size="16" />{{ record.type }}侵入</span></td>
              <td>{{ targetNumber(record) }}</td>
              <td><span class="alarm-risk" :data-risk="record.severity">{{ record.severity }}</span></td>
              <td>{{ record.ruleContext ? triggerLabels[record.ruleContext.trigger] : record.type === '人员' || record.type === '车辆' ? triggerLabels.unauthorized : record.type + '侵入' }}</td>
              <td>{{ zoneLabel(record.zone) }}</td>
              <td><time>{{ alarmTime(record) }}</time></td>
              <td>{{ sourceLabel(record) }}</td>
              <td><span class="alarm-table-state" :data-status="record.status">{{ statusLabel(record.status) }}</span></td>
              <td>{{ record.disposition?.operator || '—' }}</td>
              <td><time>{{ formatAlarmTimestamp(record.disposition?.at) || '—' }}</time></td>
              <td>
                <div class="alarm-row-actions">
                  <button type="button" aria-label="查看详情" title="查看详情" @click="openDetails(record)"><Eye :size="16" aria-hidden="true" /></button>
                  <template v-if="canReviewAlarms && record.status === '未处置'">
                    <button type="button" aria-label="标记已处置" title="标记已处置" @click="openReview(record, 'resolve')"><CircleCheck :size="16" aria-hidden="true" /></button>
                    <button type="button" aria-label="标记误报" title="标记误报" @click="openReview(record, 'false-alarm')"><Flag :size="16" aria-hidden="true" /></button>
                  </template>
                </div>
              </td>
            </tr>
            <tr v-if="!pageRows.length"><td colspan="11" class="alarm-empty">暂无符合条件的告警</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span aria-live="polite">共 {{ filtered.length }} 条</span>
        <nav aria-label="告警列表分页">
          <button type="button" aria-label="上一页" :disabled="currentPage <= 1" @click="goToPage(currentPage - 1)"><ChevronLeft :size="16" /></button>
          <button v-for="number in pages" :key="number" type="button" :aria-label="'第 ' + number + ' 页'" :aria-current="currentPage === number ? 'page' : undefined" @click="goToPage(number)">{{ number }}</button>
          <button type="button" aria-label="下一页" :disabled="currentPage >= pageCount" @click="goToPage(currentPage + 1)"><ChevronRight :size="16" /></button>
        </nav>
      </div>
    </section>

    <dialog ref="dialog" class="alarm-review-dialog" aria-labelledby="alarm-review-title" @close="pending = undefined">
      <form v-if="confirming" @submit.prevent="confirmReview">
        <header class="alarm-review-header">
          <h3 id="alarm-review-title">{{ falseAlarm ? '误报标记确认' : '告警处置确认' }}</h3>
          <button type="button" class="alarm-icon-button" aria-label="关闭确认窗口" @click="dialog?.close()"><X :size="18" /></button>
        </header>
        <div class="alarm-review-body">
          <p class="alarm-confirm-prompt"><TriangleAlert :size="19" aria-hidden="true" />{{ falseAlarm ? '请确认该告警确属误报。确认后将更新处理状态。' : '确认该告警已完成核实及处置吗？' }}</p>
          <dl class="alarm-review-fields">
            <div><dt>告警类型</dt><dd>{{ confirming.type }}侵入</dd></div>
            <div><dt>目标编号</dt><dd>{{ targetNumber(confirming) }}</dd></div>
            <div><dt>风险等级</dt><dd><span class="alarm-risk" :data-risk="confirming.severity">{{ confirming.severity }}</span></dd></div>
            <div><dt>告警时间</dt><dd>{{ alarmTime(confirming) }}</dd></div>
          </dl>
          <AdminSelect v-if="falseAlarm" v-model="reason" label="误报原因" required
            placeholder="请选择误报原因" :options="falseAlarmReasons" />
          <label class="alarm-review-input"><span>{{ falseAlarm ? '补充说明' : '处置说明（选填）' }}</span>
            <textarea v-model="note" :placeholder="falseAlarm ? '请输入补充说明' : '请输入告警处置情况'" rows="3" maxlength="500" />
          </label>
          <p v-if="reviewError" class="alarm-form-error" role="alert">{{ reviewError }}</p>
        </div>
        <footer class="alarm-review-footer">
          <button type="button" class="review-secondary" autofocus @click="dialog?.close()">取消</button>
          <button type="submit" class="review-primary">{{ falseAlarm ? '确认误报' : '确认处置' }}</button>
        </footer>
      </form>
    </dialog>

    <div v-if="notice" class="alarm-notice" :data-tone="notice.tone" role="status">
      <CircleCheck v-if="notice.tone === 'success'" :size="21" /><Info v-else :size="21" />
      <div><strong>{{ notice.title }}</strong><p>{{ notice.text }}</p></div>
      <button type="button" class="alarm-icon-button" aria-label="关闭通知" @click="notice = undefined"><X :size="17" /></button>
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
