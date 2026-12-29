<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { badgeLocalDay, badgeRuleError, type NewBadgePermitRule } from '@/services/badgeAuthorization'
import { AUTHORIZATION_HOUR_MS } from '@/services/deviceRegistry'

const props = defineProps<{ rule: NewBadgePermitRule; previewAt: number }>()
const dayMs = 24 * AUTHORIZATION_HOUR_MS
const daysPerPage = 7
const marks = ['00:00', '06:00', '12:00', '18:00', '24:00']
const page = ref(0)

function dayStart(day: string) {
  return Date.parse(day + 'T00:00:00+08:00')
}

function labelFor(day: string) {
  return `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`
}

function clockPercent(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return (hour * 60 + minute) / 1440 * 100
}

const range = computed(() => {
  const rule = props.rule
  if (badgeRuleError(rule)) return
  const today = badgeLocalDay(props.previewAt)
  if (rule.scheme === 'dated') {
    const first = dayStart(rule.startDate)
    const total = (dayStart(rule.endDate) - first) / dayMs + 1
    return { first, total }
  }
  if (rule.scheme === 'recurring') return { first: dayStart(today), total: 1 }

  const first = dayStart(today)
  const finish = props.previewAt + rule.hours * AUTHORIZATION_HOUR_MS
  return { first, total: Math.ceil((finish - first) / dayMs) }
})

watch([() => props.rule.scheme, () => range.value?.first, () => range.value?.total], () => { page.value = 0 })
const pageCount = computed(() => Math.ceil((range.value?.total ?? 0) / daysPerPage))
const rows = computed(() => {
  if (!range.value) return []
  const rule = props.rule
  const { first, total } = range.value
  const offset = page.value * daysPerPage
  return Array.from({ length: Math.max(0, Math.min(daysPerPage, total - offset)) }, (_, index) => {
    const midnight = first + (offset + index) * dayMs
    const day = badgeLocalDay(midnight)
    const label = rule.scheme === 'recurring' ? '每日' : labelFor(day)
    if (rule.scheme === 'temporary') {
      const start = Math.max(props.previewAt, midnight)
      const end = Math.min(props.previewAt + rule.hours * AUTHORIZATION_HOUR_MS, midnight + dayMs)
      const endLabel = end === midnight + dayMs ? '24:00' : formatAlarmTimestamp(end).slice(11, 16)
      return {
        day, label,
        from: (start - midnight) / dayMs * 100, width: (end - start) / dayMs * 100,
        period: formatAlarmTimestamp(start).slice(11, 16) + '–' + endLabel,
      }
    }

    const from = clockPercent(rule.dailyStart)
    return { day, label, from, width: clockPercent(rule.dailyEnd) - from, period: rule.dailyStart + '–' + rule.dailyEnd }
  })
})
</script>

<template>
  <figure v-if="rows.length" class="badge-timeline" aria-label="准入时间轴">
    <div class="badge-timeline-axis" aria-hidden="true">
      <span v-for="(mark, index) in marks" :key="mark" :style="{ left: index * 25 + '%' }">{{ mark }}</span>
    </div>
    <div class="badge-timeline-rows">
      <div class="badge-timeline-guides" aria-hidden="true">
        <i v-for="(mark, index) in marks" :key="mark" :style="{ left: index * 25 + '%' }" />
      </div>
      <div v-for="row in rows" :key="row.day" class="badge-timeline-row">
        <span class="badge-timeline-day" :title="row.label === '每日' ? undefined : row.day">{{ row.label }}</span>
        <div class="badge-timeline-track" role="img" :aria-label="row.label + '，准入时段 ' + row.period">
          <span class="badge-timeline-permit" :style="{ left: row.from + '%', width: row.width + '%' }" :title="row.period">
            <span v-if="row.width >= 18">准入</span>
          </span>
        </div>
      </div>
    </div>
    <div class="badge-timeline-footer">
      <ul class="badge-timeline-legend" aria-label="时间轴图例"><li>准入时段</li><li>非准入时段</li></ul>
      <div v-if="pageCount > 1" class="badge-timeline-pages" role="group" aria-label="预览日期分页">
        <button type="button" aria-label="上一组日期" :disabled="page === 0" @click="page--"><ChevronLeft :size="15" /></button>
        <span aria-live="polite">{{ page + 1 }} / {{ pageCount }}</span>
        <button type="button" aria-label="下一组日期" :disabled="page + 1 >= pageCount" @click="page++"><ChevronRight :size="15" /></button>
      </div>
    </div>
  </figure>
</template>

<style scoped>
.badge-timeline {
  --date-label-width: clamp(54px, 15%, 86px);
  --timeline-gutter: 8px;
  --timeline-blue: #5272dc;
  --timeline-track: #eceef1;
  display: grid;
  gap: 11px;
  margin: 0;
  padding: 13px 23px 13px 12px;
  border: 1px solid var(--admin-border);
  border-radius: 8px;
  background: #fafafa;
  color: var(--admin-ink);
  font-size: 13px;
}
.badge-timeline-axis {
  position: relative;
  height: 18px;
  margin-inline-start: calc(var(--date-label-width) + var(--timeline-gutter));
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.badge-timeline-axis span { position: absolute; transform: translateX(-50%); }
.badge-timeline-rows { position: relative; display: grid; gap: 6px; padding-block: 4px 9px; }
.badge-timeline-guides { position: absolute; z-index: 1; inset: 0 0 0 calc(var(--date-label-width) + var(--timeline-gutter)); pointer-events: none; }
.badge-timeline-guides i { position: absolute; height: 100%; border-inline-start: 1px dashed #cdd4e0; }
.badge-timeline-row { display: grid; grid-template-columns: var(--date-label-width) minmax(0, 1fr); gap: var(--timeline-gutter); align-items: center; }
.badge-timeline-day { padding-inline-start: 3px; white-space: nowrap; }
.badge-timeline-track { position: relative; min-height: 30px; border-radius: 5px; background: var(--timeline-track); }
.badge-timeline-permit {
  position: absolute; z-index: 2; inset-block: 0; display: grid; place-items: center; overflow: hidden;
  border-radius: 5px; background: var(--timeline-blue); color: #fff; font-weight: 600; white-space: nowrap;
}
.badge-timeline-footer, .badge-timeline-legend, .badge-timeline-pages { display: flex; gap: 8px 14px; align-items: center; flex-wrap: wrap; }
.badge-timeline-footer { justify-content: space-between; }
.badge-timeline-legend { margin: 0; padding: 0; list-style: none; }
.badge-timeline-legend li { display: inline-flex; align-items: center; gap: 5px; }
.badge-timeline-legend li::before { width: 13px; height: 11px; border-radius: 3px; background: var(--timeline-blue); content: ''; }
.badge-timeline-legend li:last-child::before { border: 1px solid #d8dce4; background: var(--timeline-track); }
.badge-timeline-pages { flex-wrap: nowrap; gap: 5px; font-variant-numeric: tabular-nums; }
.badge-timeline-pages button {
  display: grid; width: 24px; height: 24px; place-items: center; padding: 0; border: 1px solid var(--admin-border);
  border-radius: 4px; color: var(--admin-blue); background: var(--admin-surface); cursor: pointer;
}
.badge-timeline-pages button:disabled { opacity: .45; cursor: default; }
@media (max-width: 480px) {
  .badge-timeline { font-size: 11px; padding-inline-start: 8px; }
  .badge-timeline-axis { font-size: 10px; }
}
</style>
