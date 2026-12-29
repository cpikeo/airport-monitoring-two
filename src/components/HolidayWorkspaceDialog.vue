<script lang="ts">
import type { HolidayEntry, HolidayVersion } from '@/services/holidayCalendar'

export type HolidayDialogRequest =
  | { kind: 'edit'; revision: string; entry?: HolidayEntry; days?: string[] }
  | { kind: 'delete'; revision: string; entry: HolidayEntry }
  | { kind: 'details'; entry: HolidayEntry; status: string }
  | { kind: 'import'; revision?: string }
  | { kind: 'publish'; revision: string }
  | { kind: 'restore'; revision?: string; version: HolidayVersion }
</script>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { Download, TriangleAlert, X } from 'lucide-vue-next'
import AdminDateRangePicker from './AdminDateRangePicker.vue'
import AdminSelect from './AdminSelect.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import {
  consecutiveRanges, datesBetween, holidayLabels, holidaySources, holidayTypes, indexHolidayEntries, versionName, yearStart,
  type HolidayDraft, type HolidayInput, type SpecialDayType,
} from '@/services/holidayCalendar'
import type { HolidayChange, HolidayPublication, HolidayRegistry } from '@/services/holidayCalendarRegistry'
import { downloadHolidayWorkbook, readHolidayWorkbook, type ImportRow } from '@/services/holidayWorkbook'

const props = defineProps<{ request: HolidayDialogRequest; year: number; registry: HolidayRegistry; draft?: HolidayDraft }>()
const emit = defineEmits<{ close: []; saved: [message: string] }>()
const modal = ref<HTMLDialogElement>()
const titleId = useId()
const detail = 'entry' in props.request ? props.request.entry : undefined
const selected = props.request.kind === 'edit' ? props.request.days : undefined
const sourceOptions = detail?.source === '历史迁移' ? holidaySources : holidaySources.slice(0, 2)
const typeOptions = holidayTypes.map(value => ({ value, label: holidayLabels[value] }))
const setting = ref<HolidayInput>(detail ? {
  name: detail.name, type: detail.type, start: detail.start, end: detail.end,
  source: detail.source, reference: detail.reference, note: detail.note,
} : { name: '', type: 'national', start: '', end: '', source: '正式放假通知', reference: '', note: '' })
const title = computed(() => {
  switch (props.request.kind) {
    case 'edit': return detail ? '编辑日期配置' : selected?.length ? '批量设置日期' : '新增节假日'
    case 'delete': return '删除日期配置'
    case 'details': return '节假日配置详情'
    case 'import': return 'Excel 批量导入'
    case 'publish': return props.registry.permissions.publish ? '年度节假日发布确认' : '授权影响分析'
    case 'restore': return '恢复历史版本'
  }
})
const error = ref('')
const reason = ref('')
const conflicts = ref<string[]>([])
const confirmedMakeup = ref(false)
const resetDateType = ref(false)
const nameOfFile = ref('')
const importRows = ref<ImportRow[]>([])
const busy = ref(false)
const confirmStep = ref(false)
const revision = ref('revision' in props.request ? props.request.revision : undefined)
const schedule = ref(false)
const scheduledTime = ref('')
const checkedOnSite = ref(false)
type Preview = Extract<ReturnType<HolidayRegistry['preview']>, { impact: unknown }>
const preview = shallowRef<Preview>()

const checkedRows = computed(() => {
  const existing = indexHolidayEntries(props.draft?.entries ?? [])
  const seen = new Map<string, Set<SpecialDayType>>()
  const overlapping = new Set<string>()
  const rows = importRows.value.map(row => {
    if (row.error) return row
    const { entry } = row
    const dates = datesBetween(entry.start, entry.end)
    const duplicate = dates.find(day => seen.get(day)?.has(entry.type) || existing.get(day)?.some(value => value.type === entry.type))
    if (duplicate) return { ...row, error: duplicate + ' 已有相同类型的配置。' }
    for (const day of dates) {
      const types = seen.get(day) ?? new Set(existing.get(day)?.map(item => item.type))
      types.add(entry.type)
      seen.set(day, types)
      if (types.has('makeup') && (types.has('national') || types.has('custom')) && !props.draft?.makeupOverrides.includes(day)) overlapping.add(day)
    }
    return row
  })
  return { rows, overlapping: [...overlapping].sort(), errors: rows.filter(row => row.error).length }
})

function handleOutcome(result: ReturnType<HolidayRegistry['change']>) {
  if (result.ok) emit('saved', result.message)
  else {
    error.value = result.reason
    conflicts.value = result.conflicts ?? []
    confirmedMakeup.value = false
  }
}
function edit() {
  if (props.request.kind !== 'edit') return
  if (resetDateType.value && !confirmStep.value) {
    confirmStep.value = true
    return
  }
  const entries = resetDateType.value ? [] : selected
    ? consecutiveRanges(selected).map(range => ({ ...setting.value, ...range })) : [setting.value]
  handleOutcome(props.registry.change({ year: props.year, revision: props.request.revision, entries,
    removeIds: detail ? [detail.id] : undefined, resetDays: resetDateType.value ? selected : undefined,
    reason: reason.value, confirmMakeup: confirmedMakeup.value,
    action: selected ? '批量设置' : detail ? '编辑节假日' : '新增节假日' }))
}
function deleteEntry() {
  if (props.request.kind !== 'delete') return
  handleOutcome(props.registry.change({ year: props.year, revision: props.request.revision,
    entries: [], removeIds: [props.request.entry.id], action: '删除节假日', reason: reason.value }))
}
function restore() {
  if (props.request.kind !== 'restore') return
  handleOutcome(props.registry.restore(props.year, props.request.version.number, props.request.revision))
}

async function templateFile() {
  busy.value = true
  try { await downloadHolidayWorkbook(props.year) }
  catch { error.value = '无法下载 Excel 模板，请重试。' }
  finally { busy.value = false }
}
let fileRequest = 0
async function selectFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const request = ++fileRequest
  nameOfFile.value = file.name
  error.value = ''
  conflicts.value = []
  confirmedMakeup.value = false
  importRows.value = []
  busy.value = true
  try {
    const rows = await readHolidayWorkbook(file, props.year)
    if (request !== fileRequest || !modal.value?.open) return
    importRows.value = rows
    if (checkedRows.value.errors) props.registry.logTransfer(props.year, '批量导入',
      `${file.name}，${rows.length} 行，其中 ${checkedRows.value.errors} 行未通过校验`, '失败')
  } catch (cause) {
    if (request !== fileRequest || !modal.value?.open) return
    error.value = cause instanceof Error ? cause.message : 'Excel 读取失败。'
    props.registry.logTransfer(props.year, '批量导入', file.name + ' · ' + error.value, '失败')
  } finally {
    if (request === fileRequest) busy.value = false
    input.value = ''
  }
}
function initializeForImport() {
  const result = props.registry.begin(props.year)
  if (!result.ok) {
    error.value = result.reason
    return
  }
  revision.value = props.registry.years.value[props.year]?.draft?.revision
}
function importSheet() {
  if (!revision.value || !checkedRows.value.rows.length || checkedRows.value.errors) return
  handleOutcome(props.registry.change({
    year: props.year, revision: revision.value, entries: checkedRows.value.rows.map(row => row.entry),
    action: '批量导入', reason: nameOfFile.value + ' · ' + checkedRows.value.rows.length + ' 行校验通过',
    confirmMakeup: confirmedMakeup.value,
  }))
}

function publishRequest(): HolidayPublication {
  return { year: props.year, revision: revision.value ?? '', remark: reason.value,
    effectiveAt: schedule.value ? Date.parse(scheduledTime.value + ':00+08:00') : undefined }
}
function analyzeImpact() {
  preview.value = undefined
  checkedOnSite.value = false
  const result = props.registry.preview(publishRequest())
  if (!result.impact) { error.value = result.error || '无法完成影响分析。'; return }
  error.value = ''
  preview.value = result
  props.registry.logTransfer(props.year, '授权影响分析',
    [result.impact.permits + ' 条授权', result.impact.from && result.impact.from + ' 至 ' + result.impact.to].filter(Boolean).join(' · '))
}
function publish() {
  if (!preview.value || !props.registry.permissions.publish) return
  if (preview.value.impact.affectsToday && !checkedOnSite.value) {
    error.value = '请先确认已核对现场作业情况。'
    return
  }
  handleOutcome(props.registry.publish(publishRequest(), preview.value.impact))
}
function submit() {
  switch (props.request.kind) {
    case 'edit': return edit()
    case 'delete': return deleteEntry()
    case 'restore': return restore()
    case 'import': return importSheet()
    case 'publish': return preview.value ? publish() : analyzeImpact()
  }
}
watch([schedule, scheduledTime], () => { preview.value = undefined; error.value = '' })
watch(setting, () => { conflicts.value = []; confirmedMakeup.value = false; error.value = '' }, { deep: true })
watch(resetDateType, () => { confirmStep.value = false; error.value = '' })
onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="holiday-dialog" :aria-labelledby="titleId" @close="$emit('close')">
    <form @submit.prevent="submit">
      <header class="holiday-dialog-heading">
        <h3 :id="titleId">{{ title }}</h3>
        <button type="button" class="holiday-icon" aria-label="关闭窗口" @click="modal?.close()"><X :size="19" /></button>
      </header>
      <div class="holiday-dialog-body">
        <div class="holiday-context">{{ year }} 年度</div>
        <template v-if="request.kind === 'edit'">
          <p v-if="selected" class="holiday-context">已选 {{ selected.length }} 天 · {{ selected.join('、') }}</p>
          <label v-if="selected" class="holiday-check"><input v-model="resetDateType" type="checkbox" />恢复所选日期的默认属性</label>
          <div v-if="!resetDateType" class="holiday-form-grid">
            <label class="holiday-field holiday-wide"><span>配置名称 <b>*</b></span><input v-model="setting.name" maxlength="100" required /></label>
            <AdminSelect v-model="setting.type" label="日期类型" :options="typeOptions" required />
            <AdminSelect v-model="setting.source" label="数据来源" :options="sourceOptions" required />
            <AdminDateRangePicker v-if="!selected" v-model:start="setting.start" v-model:end="setting.end" :reference-date="yearStart(year)" class="holiday-wide" label="日期范围" />
            <label class="holiday-field holiday-wide"><span>配置依据</span><input v-model="setting.reference" maxlength="500" placeholder="通知名称或文号" /></label>
            <label class="holiday-field holiday-wide"><span>备注</span><textarea v-model="setting.note" maxlength="500" rows="2" /></label>
          </div>
          <template v-else>
            <label class="holiday-field"><span>删除原因 <b>*</b></span><textarea v-model="reason" maxlength="500" required rows="2" /></label>
            <p v-if="confirmStep" class="holiday-alert">确认从草稿中移除所选日期的全部特殊配置？</p>
          </template>
        </template>
        <template v-else-if="request.kind === 'delete'">
          <p>确认从草稿中删除<strong>「{{ request.entry.name }}」</strong>（{{ request.entry.start }} 至 {{ request.entry.end }}）？</p>
          <label class="holiday-field"><span>删除原因 <b>*</b></span><textarea v-model="reason" maxlength="500" required rows="2" /></label>
        </template>
        <dl v-else-if="request.kind === 'details'" class="holiday-details">
          <div><dt>配置名称</dt><dd>{{ request.entry.name }}</dd></div><div><dt>日期类型</dt><dd>{{ holidayLabels[request.entry.type] }}</dd></div>
          <div><dt>日期范围</dt><dd>{{ request.entry.start }} 至 {{ request.entry.end }}</dd></div><div><dt>配置状态</dt><dd>{{ request.status }}</dd></div>
          <div><dt>数据来源</dt><dd>{{ request.entry.source }}</dd></div><div><dt>配置依据</dt><dd>{{ request.entry.reference || '—' }}</dd></div>
          <div><dt>创建人员</dt><dd>{{ request.entry.createdBy }}</dd></div><div><dt>创建时间</dt><dd>{{ request.entry.createdAt ? formatAlarmTimestamp(request.entry.createdAt) : '—' }}</dd></div>
          <div><dt>更新人员</dt><dd>{{ request.entry.updatedBy }}</dd></div><div><dt>更新时间</dt><dd>{{ request.entry.updatedAt ? formatAlarmTimestamp(request.entry.updatedAt) : '—' }}</dd></div>
          <div class="holiday-wide"><dt>备注</dt><dd>{{ request.entry.note || '—' }}</dd></div>
        </dl>
        <template v-else-if="request.kind === 'restore'">
          <p>将 {{ versionName(request.version) }} 的日期配置复制为年度草稿，核对后可重新发布。</p>
          <p v-if="request.revision" class="holiday-alert">此操作将替换本年度现有草稿。</p>
        </template>
        <template v-else-if="request.kind === 'import'">
          <div class="holiday-actions">
            <button type="button" class="holiday-button" :disabled="busy" @click="templateFile"><Download :size="16" />下载 Excel 模板</button>
            <button v-if="!revision" type="button" class="holiday-button" @click="initializeForImport">{{ registry.years.value[year] ? '创建新草稿' : '初始化年度' }}</button>
          </div>
          <label class="holiday-field"><span>上传 Excel（.xlsx）</span><input type="file" accept=".xlsx" :disabled="busy" @change="selectFile" /></label>
          <p v-if="!revision" class="holiday-context">导入前请创建年度草稿。</p>
          <p v-if="busy" role="status">正在处理 Excel 文件…</p>
          <template v-if="checkedRows.rows.length">
            <p class="holiday-context">{{ nameOfFile }} · 共 {{ checkedRows.rows.length }} 行 · {{ checkedRows.errors }} 行校验失败</p>
            <div class="holiday-table-wrap holiday-diff-scroll">
              <table class="holiday-table">
                <thead><tr><th>行号</th><th>配置名称</th><th>日期范围</th><th>日期类型</th><th>校验结果</th></tr></thead>
                <tbody><tr v-for="row in checkedRows.rows" :key="row.line">
                  <td>{{ row.line }}</td><td>{{ row.entry.name || '—' }}</td><td>{{ row.entry.start }} 至 {{ row.entry.end }}</td>
                  <td>{{ holidayLabels[row.entry.type] }}</td><td :class="{ 'holiday-error': row.error }">{{ row.error || '通过' }}</td>
                </tr></tbody>
              </table>
            </div>
            <p v-if="checkedRows.overlapping.length && !conflicts.length" class="holiday-alert">有 {{ checkedRows.overlapping.length }} 天与已有节假日或补班重叠，导入前需确认最终属性。</p>
          </template>
        </template>
        <template v-else-if="request.kind === 'publish'">
          <div class="holiday-form-grid">
            <label class="holiday-check"><input v-model="schedule" type="checkbox" />指定生效时间</label>
            <label v-if="schedule" class="holiday-field"><span>生效时间（北京时间） <b>*</b></span><input v-model="scheduledTime" type="datetime-local" required /></label>
          </div>
          <div v-if="preview" class="holiday-impact">
            <dl class="holiday-details">
              <div><dt>发布版本</dt><dd>V{{ preview.number }}.0</dd></div>
              <div><dt>日期校验</dt><dd>通过，{{ preview.changes.length }} 天配置变更</dd></div>
              <div><dt>受影响授权</dt><dd>工牌 {{ preview.impact.rows.filter(row => row.kind === '工牌').length }} 项 · 车载终端 {{ preview.impact.rows.filter(row => row.kind === '车载终端').length }} 项</dd></div>
              <div><dt>影响日期</dt><dd>{{ preview.impact.from ? preview.impact.from + ' 至 ' + preview.impact.to : '无受影响的授权时段' }}</dd></div>
            </dl>
            <div v-if="preview.impact.rows.length" class="holiday-table-wrap holiday-diff-scroll">
              <table class="holiday-table">
                <thead><tr><th>业务</th><th>人员或车辆</th><th>影响日期</th><th>天数</th></tr></thead>
                <tbody><tr v-for="row in preview.impact.rows" :key="row.kind + row.target">
                  <td>{{ row.kind }}</td><td>{{ row.target }}</td><td>{{ row.start }} 至 {{ row.end }}</td><td>{{ row.days }}</td>
                </tr></tbody>
              </table>
            </div>
            <div v-if="registry.permissions.publish" class="holiday-impact">
              <p v-if="preview.impact.affectsToday" class="holiday-alert" data-urgent="true"><TriangleAlert :size="17" />变更涉及当天授权，请核对正在管制区作业的目标。</p>
              <label v-if="preview.impact.affectsToday" class="holiday-check"><input v-model="checkedOnSite" type="checkbox" required />已核对现场作业与变更安排</label>
              <label class="holiday-field"><span>发布说明 <b>*</b></span><textarea v-model="reason" maxlength="500" required rows="2" /></label>
            </div>
          </div>
          <p v-else class="holiday-context">先校验草稿并预览对工牌和车载终端准入授权的影响。</p>
        </template>
        <div v-if="conflicts.length" class="holiday-alert holiday-conflicts">
          <span>重叠日期 {{ conflicts.join('、') }}</span>
          <label class="holiday-check"><input v-model="confirmedMakeup" type="checkbox" />确认以补班为最终属性并保留两种来源</label>
        </div>
        <p v-if="error" class="holiday-error" role="alert">{{ error }}</p>
      </div>
      <footer class="holiday-dialog-footer">
        <button type="button" class="holiday-button" @click="modal?.close()">{{ request.kind === 'details' ? '关闭' : '取消' }}</button>
        <button v-if="request.kind === 'edit'" type="submit" class="holiday-button holiday-primary" :disabled="conflicts.length > 0 && !confirmedMakeup">
          {{ resetDateType && confirmStep ? '确认恢复' : '保存草稿' }}
        </button>
        <button v-else-if="request.kind === 'delete'" type="submit" class="holiday-button holiday-delete">确认删除</button>
        <button v-else-if="request.kind === 'restore'" type="submit" class="holiday-button holiday-primary">确认恢复为草稿</button>
        <button v-else-if="request.kind === 'import'" type="submit" class="holiday-button holiday-primary"
          :disabled="busy || !revision || !checkedRows.rows.length || !!checkedRows.errors || (conflicts.length > 0 && !confirmedMakeup)">确认导入草稿</button>
        <template v-else-if="request.kind === 'publish'">
          <button v-if="!preview" type="submit" class="holiday-button holiday-primary">预览授权影响</button>
          <button v-else type="button" class="holiday-button" @click="analyzeImpact">重新分析</button>
          <button v-if="preview && registry.permissions.publish" type="submit" class="holiday-button holiday-primary">确认发布</button>
        </template>
      </footer>
    </form>
  </dialog>
</template>
