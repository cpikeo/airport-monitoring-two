<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Download, Eye, History, Pencil, Plus, RefreshCw, Search, Send, Trash2, TriangleAlert, Upload } from 'lucide-vue-next'
import AdminDateRangePicker from './AdminDateRangePicker.vue'
import AdminSelect from './AdminSelect.vue'
import HolidayWorkspaceDialog, { type HolidayDialogRequest } from './HolidayWorkspaceDialog.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { badgeLocalDay } from '@/services/badgeAuthorization'
import {
  dayMs, dateTime, diffHolidayDays, emptyContent, holidayLabels, holidaySources, holidayTypes,
  indexHolidayEntries, isHolidayType, monthGrid, monthOfDay, resolveDayType, versionName, yearOf, yearStart,
  type HolidayVersion,
} from '@/services/holidayCalendar'
import { activeAirportCalendar, type HolidayRegistry } from '@/services/holidayCalendarRegistry'
import { downloadHolidayWorkbook } from '@/services/holidayWorkbook'

const props = defineProps<{ registry: HolidayRegistry }>()
const today = badgeLocalDay(Date.now())
const currentYear = yearOf(today)
const year = ref(currentYear)
const month = ref(monthOfDay(today))
const tab = ref<'year' | 'month' | 'history'>('year')
const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const months = Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: (index + 1) + '月' }))
const yearOptions = Array.from({ length: 100 }, (_, index) => ({ value: 2000 + index, label: (2000 + index) + '年' }))
const legend = ['national', 'makeup', 'custom', 'weekend', 'weekday'] as const
const kindOptions = holidayTypes.map(value => ({ value, label: holidayLabels[value] }))
const selection = ref<string[]>([])
const dialog = shallowRef<HolidayDialogRequest>()
const message = ref('')
const failed = ref(false)
const exporting = ref(false)
const baseFilters = { keyword: '', type: '', source: '', status: '', start: '', end: '' }
const filters = ref({ ...baseFilters })
const applied = ref({ ...baseFilters })
const page = ref(1)
const pageSize = 10
const diffVersion = shallowRef<HolidayVersion>()

const record = computed(() => props.registry.years.value[year.value])
const draft = computed(() => record.value?.draft)
const active = computed(() => {
  const name = activeAirportCalendar.value.versions?.[year.value]
  return record.value?.versions.find(version => versionName(version) === name)
})
const pending = computed(() => record.value?.versions.find(version => version.effectiveAt > Date.now() && version !== active.value))
const content = computed(() => draft.value ?? active.value ?? pending.value ?? emptyContent)
const indexed = computed(() => indexHolidayEntries(content.value.entries))
const display = computed(() => draft.value ? '草稿' : active.value ? '已发布' : pending.value ? '待生效' : '未初始化')
const stats = computed(() => {
  const total = (Date.UTC(year.value + 1, 0, 1) - Date.UTC(year.value, 0, 1)) / dayMs
  const counts = { national: 0, makeup: 0, custom: 0 }
  let holidays = 0
  for (const [date, entries] of indexed.value) {
    for (const type of new Set(entries.map(entry => entry.type))) counts[type]++
    if (isHolidayType(resolveDayType(date, entries))) holidays++
  }
  return [
    { label: '年度总天数', value: total, tone: 'weekday' },
    { label: '国家节假日', value: counts.national, tone: 'national' },
    { label: '调休补班', value: counts.makeup, tone: 'makeup' },
    { label: '机场自定义节假日', value: counts.custom, tone: 'custom' },
    { label: '节假日合计', value: holidays, tone: 'total' },
  ]
})
const calendars = computed(() => months.map(({ value }) => ({
  month: value,
  days: monthGrid(year.value, value).map(date => date ? {
    date, number: Number(date.slice(8)), type: resolveDayType(date, indexed.value.get(date)),
    names: indexed.value.get(date)?.map(entry => entry.name).join('、') ?? '',
  } : undefined),
})))
const yearStatus = computed(() => !activeAirportCalendar.value.years.includes(currentYear))
const daysToNextYear = (dateTime(yearStart(currentYear + 1)) - dateTime(today)) / dayMs
const remindNext = computed(() => daysToNextYear <= 30 && currentYear < 2099 && !activeAirportCalendar.value.years.includes(currentYear + 1))
const remindDraft = computed(() => !!draft.value?.updatedAt && Date.now() - draft.value.updatedAt >= 30 * dayMs)
const visibleRows = computed(() => {
  const values = applied.value
  const dataset = values.status === '已发布' ? active.value : values.status === '草稿' ? draft.value
    : values.status === '待生效' ? pending.value : content.value
  const status = dataset === draft.value ? '草稿' : dataset === active.value ? '已发布' : '待生效'
  const term = values.keyword.trim().toLocaleLowerCase()
  return [...(dataset?.entries ?? [])].filter(entry =>
    (!term || entry.name.toLocaleLowerCase().includes(term)) && (!values.type || entry.type === values.type) &&
    (!values.source || entry.source === values.source) &&
    (!values.start || entry.end >= values.start) && (!values.end || entry.start <= values.end))
    .sort((first, second) => first.start.localeCompare(second.start) || first.name.localeCompare(second.name, 'zh-CN'))
    .map(entry => ({ entry, status }))
})
const pageCount = computed(() => Math.max(1, Math.ceil(visibleRows.value.length / pageSize)))
const currentPage = computed(() => Math.min(page.value, pageCount.value))
const pageRows = computed(() => visibleRows.value.slice((currentPage.value - 1) * pageSize, currentPage.value * pageSize))
const versions = computed(() => [...(record.value?.versions ?? [])].reverse())
const differences = computed(() => {
  const version = diffVersion.value
  if (!version) return []
  const older = record.value?.versions.filter(item => item.number < version.number).at(-1)
  return diffHolidayDays(older, version)
})

const formatTime = (stamp: number) => stamp ? formatAlarmTimestamp(stamp) : '—'
const rangeDays = (start: string, end: string) => (dateTime(end) - dateTime(start)) / dayMs + 1
const describeEntries = (entries: typeof content.value.entries | undefined) => entries?.map(entry =>
  [entry.name, holidayLabels[entry.type], entry.source, entry.reference, entry.note].filter(Boolean).join(' · ')).join('；') || '—'
function notify(text: string, error = false) {
  message.value = text
  failed.value = error
}
function search() {
  applied.value = { ...filters.value }
  page.value = 1
}
function reset() {
  filters.value = { ...baseFilters }
  search()
}
watch(year, () => {
  month.value = year.value === currentYear ? monthOfDay(today) : 1
  selection.value = []
  diffVersion.value = undefined
  reset()
  notify('')
})
watch(month, () => { selection.value = [] })

function showMonth(value: number) {
  month.value = value
  tab.value = 'month'
}
function toggleDate(date: string) {
  if (!draft.value || !props.registry.permissions.edit) return
  selection.value = selection.value.includes(date) ? selection.value.filter(day => day !== date) : [...selection.value, date].sort()
}
function initDraft() {
  const result = props.registry.begin(year.value)
  notify(result.ok ? result.message : result.reason, !result.ok)
}
function saved(text: string) {
  dialog.value = undefined
  selection.value = []
  notify(text)
}
async function exportRows() {
  if (!props.registry.permissions.export || exporting.value) return
  exporting.value = true
  const exportYear = year.value
  const rows = visibleRows.value
  try {
    await downloadHolidayWorkbook(exportYear, rows)
    props.registry.logTransfer(exportYear, '导出配置', '导出 ' + rows.length + ' 条 Excel 配置。')
    notify('已生成 Excel 配置文件。')
  } catch {
    notify('无法导出 Excel，请重试。', true)
  } finally { exporting.value = false }
}
function dayClass(type: string, date: string) {
  return { 'holiday-selected-day': selection.value.includes(date), 'holiday-today': date === today, ['holiday-' + type]: true }
}
</script>

<template>
  <div v-if="registry.permissions.view" class="holiday-page">
    <section class="holiday-card" aria-labelledby="annual-holiday-title">
      <header class="holiday-top">
        <div>
          <h2 id="annual-holiday-title"><CalendarDays :size="20" aria-hidden="true" />年度节假日管理</h2>
          <p>维护工牌与车载终端准入授权共用的年度日历</p>
        </div>
        <div class="holiday-top-controls">
          <AdminSelect v-model="year" label="所属年度" hide-label :options="yearOptions" />
          <span class="holiday-badge" :data-tone="display === '已发布' ? 'makeup' : 'total'">{{ display }}</span>
          <button v-if="registry.permissions.edit && !draft" type="button" class="holiday-button" @click="initDraft">
            <Plus :size="16" aria-hidden="true" />{{ record ? '创建新草稿' : '初始化年度' }}
          </button>
        </div>
      </header>
      <div v-if="yearStatus || remindNext || remindDraft || (draft && active) || pending" class="holiday-alerts">
        <p v-if="yearStatus" class="holiday-alert"><TriangleAlert :size="16" aria-hidden="true" />{{ currentYear }} 年正式日历缺失，选择「跳过节假日」的对应授权暂无法判定。</p>
        <p v-if="remindNext" class="holiday-alert" :data-urgent="daysToNextYear <= 7"><TriangleAlert :size="16" aria-hidden="true" />
          距 {{ currentYear + 1 }} 年开始还有 {{ daysToNextYear }} 天，下一年度日历尚未生效。
          <button type="button" class="holiday-link" @click="year = currentYear + 1">前往配置</button>
        </p>
        <p v-if="remindDraft" class="holiday-alert">本年度草稿已超过 30 天未发布。</p>
        <p v-if="draft && active" class="holiday-alert holiday-info">当前日历展示草稿，授权仍使用 {{ versionName(active) }}。</p>
        <p v-if="pending" class="holiday-alert holiday-info">{{ versionName(pending) }} 将于 {{ formatTime(pending.effectiveAt) }} 生效。</p>
      </div>
      <p v-if="message" class="holiday-alert" :class="{ 'holiday-success': !failed }" :data-urgent="failed" role="status">{{ message }}</p>
      <div class="holiday-metrics">
        <div v-for="item in stats" :key="item.label" :data-tone="item.tone">
          <span>{{ item.label }}</span><strong>{{ item.value }} <small>天</small></strong>
        </div>
      </div>
      <div class="holiday-workspace-heading">
        <nav class="admin-tabs" aria-label="节假日管理视图">
          <button type="button" :aria-pressed="tab === 'year'" @click="tab = 'year'">年度日历</button>
          <button type="button" :aria-pressed="tab === 'month'" @click="tab = 'month'">月度配置</button>
          <button v-if="registry.permissions.history" type="button" :aria-pressed="tab === 'history'" @click="tab = 'history'">历史版本</button>
        </nav>
        <div class="holiday-actions">
          <button v-if="registry.permissions.edit && draft" type="button" class="holiday-button" @click="dialog = { kind: 'edit', revision: draft.revision }">
            <Plus :size="16" aria-hidden="true" />新增节假日
          </button>
          <button v-if="registry.permissions.import" type="button" class="holiday-button" @click="dialog = { kind: 'import', revision: draft?.revision }">
            <Upload :size="16" aria-hidden="true" />批量导入
          </button>
          <button v-if="registry.permissions.impact && draft" type="button" class="holiday-button holiday-primary" :disabled="!!pending"
            @click="dialog = { kind: 'publish', revision: draft.revision }">
            <Send :size="15" aria-hidden="true" />{{ registry.permissions.publish ? '发布配置' : '授权影响' }}
          </button>
        </div>
      </div>
      <template v-if="tab !== 'history'">
        <div class="holiday-legend" aria-label="日期类型图例">
          <span v-for="type in legend" :key="type" :data-tone="type"><i></i>{{ holidayLabels[type] }}</span>
        </div>
        <div v-if="tab === 'year'" class="holiday-year">
          <section v-for="calendar in calendars" :key="calendar.month" class="holiday-mini" :aria-label="calendar.month + '月'">
            <h3><button type="button" class="holiday-link" :aria-label="'配置' + calendar.month + '月'" @click="showMonth(calendar.month)">{{ calendar.month }} 月<ChevronRight :size="14" aria-hidden="true" /></button></h3>
            <div class="holiday-days">
              <span v-for="day in weekdays" :key="day" class="holiday-week-label">{{ day }}</span>
              <span v-for="(day, index) in calendar.days" :key="index" :class="day && dayClass(day.type, day.date)" :title="day && [day.date, holidayLabels[day.type], day.names].filter(Boolean).join(' · ')">{{ day?.number }}</span>
            </div>
          </section>
        </div>
        <section v-else class="holiday-month" aria-label="月度配置日历">
          <div class="holiday-month-header">
            <div class="holiday-actions">
              <button type="button" class="holiday-icon" aria-label="上个月" :disabled="month === 1" @click="month--"><ChevronLeft :size="17" /></button>
              <AdminSelect v-model="month" label="月份" hide-label :options="months" />
              <button type="button" class="holiday-icon" aria-label="下个月" :disabled="month === 12" @click="month++"><ChevronRight :size="17" /></button>
            </div>
            <div v-if="draft && registry.permissions.edit" class="holiday-actions">
              <span>已选 {{ selection.length }} 天</span>
              <button type="button" class="holiday-button" :disabled="!selection.length" @click="selection = []">取消选择</button>
              <button type="button" class="holiday-button holiday-primary" :disabled="!selection.length"
                @click="dialog = { kind: 'edit', revision: draft.revision, days: [...selection] }">批量设置</button>
            </div>
          </div>
          <div class="holiday-days holiday-month-grid">
            <span v-for="day in weekdays" :key="day" class="holiday-week-label">{{ day }}</span>
            <template v-for="(day, index) in calendars[month - 1]?.days" :key="index">
              <button v-if="day" type="button" :class="dayClass(day.type, day.date)" :disabled="!draft || !registry.permissions.edit"
                :aria-label="day.date + ' ' + holidayLabels[day.type]" :aria-pressed="selection.includes(day.date)" :title="day.names || holidayLabels[day.type]"
                @click="toggleDate(day.date)">
                <strong>{{ day.number }}</strong><small v-if="day.names">{{ day.names }}</small>
              </button>
              <span v-else></span>
            </template>
          </div>
        </section>
      </template>
      <section v-else class="holiday-history" aria-label="年度发布历史">
        <div v-if="versions.length" class="holiday-table-wrap">
          <table class="holiday-table">
            <thead><tr><th>版本</th><th>状态</th><th>发布人员</th><th>发布时间</th><th>生效时间</th><th>发布说明</th><th>同步状态</th><th>操作</th></tr></thead>
            <tbody><tr v-for="version in versions" :key="version.number">
              <td><strong>{{ versionName(version) }}</strong></td>
              <td>{{ version === active ? '当前生效' : version === pending ? '待生效' : '已归档' }}</td><td>{{ version.operator }}</td>
              <td>{{ formatTime(version.publishedAt) }}</td><td>{{ formatTime(version.effectiveAt) }}</td><td>{{ version.remark }}</td>
              <td>{{ version === pending ? '等待生效' : '本地已同步' }}</td>
              <td><div class="holiday-actions">
                <button type="button" class="holiday-link" @click="diffVersion = version">{{ diffVersion === version ? '查看中的差异' : '查看差异' }}</button>
                <button v-if="registry.permissions.publish" type="button" class="holiday-link" @click="dialog = { kind: 'restore', version, revision: draft?.revision }">恢复为草稿</button>
              </div></td>
            </tr></tbody>
          </table>
        </div>
        <p v-else class="holiday-empty"><History :size="18" />该年度暂无发布版本。</p>
        <div v-if="diffVersion" class="holiday-differences">
          <h3>{{ versionName(diffVersion) }} 版本差异 <small>与上一发布版本比较</small></h3>
          <div v-if="differences.length" class="holiday-table-wrap holiday-diff-scroll">
            <table class="holiday-table">
              <thead><tr><th>日期</th><th>变更</th><th>原配置</th><th>新配置</th></tr></thead>
              <tbody><tr v-for="item in differences" :key="item.day">
                <td>{{ item.day }}</td><td>{{ item.kind }}</td>
                <td>{{ describeEntries(item.before) }}</td>
                <td>{{ describeEntries(item.after) }}</td>
              </tr></tbody>
            </table>
          </div>
          <p v-else>与上一版本的特殊日期配置相同。</p>
        </div>
      </section>
    </section>

    <section v-if="tab !== 'history'" class="holiday-card" aria-labelledby="holiday-list-title">
      <header class="holiday-list-heading">
        <h2 id="holiday-list-title"><CalendarRange :size="19" aria-hidden="true" />特殊日期配置明细</h2>
        <button v-if="registry.permissions.export" type="button" class="holiday-button" :disabled="exporting || !visibleRows.length" @click="exportRows">
          <Download :size="16" aria-hidden="true" />导出配置
        </button>
      </header>
      <form class="holiday-filters" aria-label="节假日配置查询" @submit.prevent="search">
        <label class="holiday-field"><span>配置名称</span><input v-model="filters.keyword" type="search" placeholder="请输入名称" /></label>
        <AdminSelect v-model="filters.type" label="日期类型" :options="[{ value: '', label: '全部' }, ...kindOptions]" clearable />
        <AdminSelect v-model="filters.source" label="数据来源" :options="[{ value: '', label: '全部' }, ...holidaySources]" clearable />
        <AdminSelect v-model="filters.status" label="配置状态" :options="[{ value: '', label: '当前视图' }, '草稿', '已发布', '待生效']" clearable />
        <AdminDateRangePicker v-model:start="filters.start" v-model:end="filters.end" :reference-date="year === currentYear ? today : yearStart(year)" label="日期范围" />
        <div class="holiday-actions">
          <button type="submit" class="holiday-button holiday-primary"><Search :size="15" />查询</button>
          <button type="button" class="holiday-button" @click="reset"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="holiday-table-wrap" role="region" aria-label="节假日明细表" tabindex="0">
        <table class="holiday-table">
          <thead><tr><th>配置名称</th><th>年度</th><th>日期类型</th><th>开始日期</th><th>结束日期</th><th>天数</th><th>数据来源</th><th>状态</th><th>更新人员</th><th>更新时间</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="{ entry, status } in pageRows" :key="entry.id">
              <td>{{ entry.name }}</td><td>{{ year }}</td><td><span class="holiday-badge" :data-tone="entry.type">{{ holidayLabels[entry.type] }}</span></td>
              <td>{{ entry.start }}</td><td>{{ entry.end }}</td><td>{{ rangeDays(entry.start, entry.end) }}</td><td>{{ entry.source }}</td>
              <td>{{ status }}</td><td>{{ entry.updatedBy }}</td><td>{{ formatTime(entry.updatedAt) }}</td>
              <td><div class="holiday-actions">
                <button type="button" class="holiday-icon" title="查看详情" :aria-label="'查看 ' + entry.name" @click="dialog = { kind: 'details', entry, status }"><Eye :size="15" /></button>
                <template v-if="status === '草稿' && draft && registry.permissions.edit">
                  <button type="button" class="holiday-icon" title="编辑" :aria-label="'编辑 ' + entry.name" @click="dialog = { kind: 'edit', entry, revision: draft.revision }"><Pencil :size="15" /></button>
                  <button type="button" class="holiday-icon holiday-danger" title="删除" :aria-label="'删除 ' + entry.name" @click="dialog = { kind: 'delete', entry, revision: draft.revision }"><Trash2 :size="15" /></button>
                </template>
              </div></td>
            </tr>
            <tr v-if="!pageRows.length"><td colspan="11" class="holiday-empty">没有符合条件的特殊日期配置。</td></tr>
          </tbody>
        </table>
      </div>
      <footer class="holiday-list-footer">
        <span>共 {{ visibleRows.length }} 条</span>
        <div class="holiday-actions">
          <button type="button" class="holiday-icon" aria-label="上一页" :disabled="currentPage === 1" @click="page = currentPage - 1"><ChevronLeft :size="16" /></button>
          <span>{{ currentPage }} / {{ pageCount }}</span>
          <button type="button" class="holiday-icon" aria-label="下一页" :disabled="currentPage === pageCount" @click="page = currentPage + 1"><ChevronRight :size="16" /></button>
        </div>
      </footer>
    </section>
    <HolidayWorkspaceDialog v-if="dialog" :request="dialog" :year="year" :registry="registry" :draft="draft" @close="dialog = undefined" @saved="saved" />
  </div>
</template>

<style src="../styles/admin-holidays.css"></style>
