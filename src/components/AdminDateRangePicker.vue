<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-vue-next'
import { useAnchoredPopover } from '@/composables/useAnchoredPopover'
import { formatAlarmTimestamp } from '@/data/alarmManagement'

type CalendarView = 'days' | 'months' | 'years'
interface CalendarPane {
  date: Date
  view: CalendarView
  browseYear: number
  decade: number
  focusDay: number
}

const start = defineModel<string>('start', { required: true })
const end = defineModel<string>('end', { required: true })
const props = withDefaults(defineProps<{ label: string; clearable?: boolean; referenceDate?: string }>(), { clearable: true })
const panelId = useId()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLDivElement>()
const open = ref(false)
const firstPick = ref('')
const preview = ref('')
const today = ref(airportToday())
const panes = ref<CalendarPane[]>([])
const place = useAnchoredPopover(trigger, panel, 664, { preferredHeight: 432, maximumHeight: 440 })
const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const monthNames = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']
const dayOffsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }

function airportToday() {
  return formatAlarmTimestamp(Date.now()).slice(0, 10)
}

function parseDay(value: string) {
  return new Date(value + 'T00:00:00Z')
}

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10)
}

function calendarDate(year: number, month: number, day = 1) {
  const date = new Date(0)
  date.setUTCFullYear(year, month, day)
  return date
}

function monthOf(date: Date, offset = 0) {
  return calendarDate(date.getUTCFullYear(), date.getUTCMonth() + offset)
}

function validYear(year: number) {
  return year >= 1 && year <= 9999
}

function createPane(day: Date): CalendarPane {
  const year = day.getUTCFullYear()
  return { date: monthOf(day), view: 'days', browseYear: year, decade: Math.floor(year / 10) * 10, focusDay: day.getUTCDate() }
}

const todayDate = computed(() => parseDay(today.value))
const calendars = computed(() => panes.value.map(pane => {
  const year = pane.date.getUTCFullYear()
  const monthIndex = pane.date.getUTCMonth()
  const mondayOffset = (pane.date.getUTCDay() + 6) % 7
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = calendarDate(year, monthIndex, 1 + index - mondayOffset)
    return { value: isoDay(day), number: day.getUTCDate(), outside: day.getUTCMonth() !== monthIndex }
  })
  const years = Array.from({ length: 12 }, (_, index) => pane.decade - 1 + index)
  return { pane, year, monthIndex, label: `${year}年 ${monthIndex + 1}月`, days, years }
}))
const range = computed(() => firstPick.value
  ? [firstPick.value, preview.value || firstPick.value].sort()
  : [start.value, end.value])

function isInRange(day: string) {
  const [first, last] = range.value
  return !!first && !!last && day >= first && day <= last
}

async function focusControl(index: number, selector: string) {
  await nextTick()
  if (open.value) panel.value?.querySelector<HTMLButtonElement>(`[data-pane="${index}"] ${selector}`)?.focus()
}

function beforeToggle(event: ToggleEvent) {
  open.value = event.newState === 'open'
  firstPick.value = ''
  preview.value = ''
  if (!open.value) return
  today.value = airportToday()
  const first = parseDay(start.value || props.referenceDate || today.value)
  const last = end.value ? parseDay(end.value) : first
  const next = monthOf(first, 1)
  const right = +monthOf(first) !== +monthOf(last) ? last : validYear(next.getUTCFullYear()) ? next : monthOf(first, -1)
  panes.value = [createPane(first), createPane(right)]
  place()
  void focusControl(0, `[data-date="${isoDay(first)}"]`)
}

function close(restoreFocus = false) {
  panel.value?.hidePopover()
  if (restoreFocus) trigger.value?.focus({ preventScroll: true })
}

function setMonth(pane: CalendarPane, date: Date) {
  pane.date = monthOf(date)
  pane.focusDay = date.getUTCDate()
  preview.value = ''
}

function moveMonth(pane: CalendarPane, delta: number) {
  const next = monthOf(pane.date, delta)
  if (validYear(next.getUTCFullYear())) setMonth(pane, next)
}

function showChoices(index: number, view: 'months' | 'years') {
  const pane = panes.value[index]!
  const year = pane.date.getUTCFullYear()
  pane.view = view
  pane.browseYear = year
  pane.decade = Math.floor(year / 10) * 10
  preview.value = ''
  void focusControl(index, '[aria-pressed="true"]')
}

function chooseMonth(index: number, year: number, monthIndex: number) {
  const pane = panes.value[index]!
  const date = calendarDate(year, monthIndex)
  setMonth(pane, date)
  pane.view = 'days'
  void focusControl(index, `[data-date="${isoDay(date)}"]`)
}

function moveDay(event: KeyboardEvent, index: number, day: string) {
  const offset = dayOffsets[event.key]
  if (!offset) return
  event.preventDefault()
  const date = parseDay(day)
  date.setUTCDate(date.getUTCDate() + offset)
  if (!validYear(date.getUTCFullYear())) return
  const pane = panes.value[index]!
  const nextMonth = monthOf(date)
  const otherIndex = 1 - index
  const other = panes.value[otherIndex]!
  const targetIndex = +nextMonth !== +pane.date && other.view === 'days' && +nextMonth === +other.date ? otherIndex : index
  setMonth(panes.value[targetIndex]!, date)
  preview.value = isoDay(date)
  void focusControl(targetIndex, `[data-date="${preview.value}"]`)
}

function pick(day: string) {
  if (!firstPick.value) {
    firstPick.value = day
    preview.value = ''
    return
  }
  const [first, last] = [firstPick.value, day].sort()
  start.value = first
  end.value = last
  close(true)
}

function clear() {
  start.value = ''
  end.value = ''
  close(true)
}

function dismissOnFocusOut(event: FocusEvent) {
  if (open.value && event.relatedTarget instanceof Node && !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) close()
}

function dismissOnEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.preventDefault()
  event.stopPropagation()
  const section = (event.target as HTMLElement).closest<HTMLElement>('[data-pane]')
  const index = Number(section?.dataset.pane)
  const pane = panes.value[index]
  if (pane && pane.view !== 'days') {
    const view = pane.view
    pane.view = 'days'
    void focusControl(index, `[data-view="${view}"]`)
    return
  }
  close(true)
}
</script>

<template>
  <div class="date-range-picker" @keydown.esc="dismissOnEscape" @focusout="dismissOnFocusOut">
    <label :for="panelId + '-trigger'" class="date-range-label">{{ label }}</label>
    <button
      :id="panelId + '-trigger'" ref="trigger" type="button" class="date-range-trigger"
      :aria-label="start && end ? `${label}，${start} 至 ${end}` : label"
      :aria-expanded="open" :aria-controls="panelId" aria-haspopup="dialog" :popovertarget="panelId"
    >
      <span v-if="start && end" class="date-range-value"><time :datetime="start">{{ start }}</time><span aria-hidden="true">至</span><time :datetime="end">{{ end }}</time></span>
      <CalendarDays :size="16" aria-hidden="true" />
    </button>

    <div :id="panelId" ref="panel" class="date-range-panel" popover="auto" role="dialog" :aria-label="label + '范围'" @beforetoggle="beforeToggle">
      <div class="date-range-calendars" @pointerleave="preview = ''">
        <section v-for="({ pane, year, monthIndex, label: monthLabel, days, years }, index) in calendars" :key="index"
          :data-pane="index" :aria-label="(index === 0 ? '左侧日历，' : '右侧日历，') + monthLabel">
          <header v-if="pane.view === 'days'" class="date-range-month">
            <div v-if="index === 0" class="date-range-navigation">
              <button type="button" aria-label="上一年" :disabled="year === 1" @click="moveMonth(pane, -12)"><ChevronsLeft :size="16" aria-hidden="true" /></button>
              <button type="button" aria-label="上个月" :disabled="year === 1 && monthIndex === 0" @click="moveMonth(pane, -1)"><ChevronLeft :size="16" aria-hidden="true" /></button>
            </div>
            <div class="date-range-heading">
              <button type="button" data-view="years" :aria-label="year + '年，选择年份'" @click="showChoices(index, 'years')">{{ year }}年</button>
              <button type="button" data-view="months" :aria-label="(monthIndex + 1) + '月，选择月份'" @click="showChoices(index, 'months')">{{ monthIndex + 1 }}月</button>
            </div>
            <div v-if="index === 1" class="date-range-navigation date-range-next">
              <button type="button" aria-label="下个月" :disabled="year === 9999 && monthIndex === 11" @click="moveMonth(pane, 1)"><ChevronRight :size="16" aria-hidden="true" /></button>
              <button type="button" aria-label="下一年" :disabled="year === 9999" @click="moveMonth(pane, 12)"><ChevronsRight :size="16" aria-hidden="true" /></button>
            </div>
          </header>
          <header v-else-if="pane.view === 'years'" class="date-range-month">
            <div class="date-range-navigation">
              <button type="button" aria-label="前十年" :disabled="pane.decade === 0" @click="pane.decade -= 10"><ChevronsLeft :size="16" aria-hidden="true" /></button>
            </div>
            <span class="date-range-heading" aria-live="polite">{{ pane.decade }} - {{ pane.decade + 10 }}</span>
            <div class="date-range-navigation date-range-next">
              <button type="button" aria-label="后十年" :disabled="pane.decade === 9990" @click="pane.decade += 10"><ChevronsRight :size="16" aria-hidden="true" /></button>
            </div>
          </header>
          <header v-else class="date-range-month">
            <div class="date-range-navigation">
              <button type="button" aria-label="上一年" :disabled="pane.browseYear === 1" @click="pane.browseYear--"><ChevronsLeft :size="16" aria-hidden="true" /></button>
            </div>
            <span class="date-range-heading" aria-live="polite">{{ pane.browseYear }}年</span>
            <div class="date-range-navigation date-range-next">
              <button type="button" aria-label="下一年" :disabled="pane.browseYear === 9999" @click="pane.browseYear++"><ChevronsRight :size="16" aria-hidden="true" /></button>
            </div>
          </header>
          <div v-if="pane.view === 'days'" class="date-range-days">
            <span v-for="weekday in weekdays" :key="weekday" class="date-range-weekday" aria-hidden="true">{{ weekday }}</span>
            <template v-for="day in days" :key="day.number + day.value">
              <span v-if="day.outside" class="date-range-outside" aria-hidden="true" @pointerenter="preview = ''">{{ day.number }}</span>
              <button v-else type="button" :data-date="day.value" :aria-label="day.value"
                :tabindex="day.number === pane.focusDay ? 0 : -1" :aria-current="day.value === today ? 'date' : undefined"
                :aria-pressed="isInRange(day.value)" :class="{ 'range-edge': day.value === range[0] || day.value === range[1] }"
                @focus="pane.focusDay = day.number" @keydown="moveDay($event, index, day.value)" @pointerenter="preview = day.value" @click="pick(day.value)"
              >{{ day.number }}</button>
            </template>
          </div>
          <div v-else-if="pane.view === 'years'" class="date-range-periods" role="group" aria-label="选择年份">
            <button v-for="choice in years" :key="choice" type="button" :disabled="!validYear(choice)"
              :class="{ 'outside-decade': choice < pane.decade || choice >= pane.decade + 10 }"
              :aria-pressed="choice === year" :aria-current="choice === todayDate.getUTCFullYear() ? 'date' : undefined"
              @click="chooseMonth(index, choice, monthIndex)"
            >{{ choice }}</button>
          </div>
          <div v-else class="date-range-periods" role="group" aria-label="选择月份">
            <button v-for="(name, choice) in monthNames" :key="name" type="button"
              :aria-pressed="pane.browseYear === year && choice === monthIndex"
              :aria-current="pane.browseYear === todayDate.getUTCFullYear() && choice === todayDate.getUTCMonth() ? 'date' : undefined"
              @click="chooseMonth(index, pane.browseYear, choice)"
            >{{ name }}</button>
          </div>
        </section>
      </div>
      <span class="date-range-status" role="status">{{ firstPick ? '请选择结束日期' : '请选择开始日期' }}</span>
      <div v-if="clearable && (start || end || firstPick)" class="date-range-footer">
        <button type="button" @click="clear">清空</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.date-range-picker { display: grid; gap: 5px; min-width: 0; container-type: inline-size; }
.date-range-picker > .date-range-label { color: var(--admin-muted); font-size: 13px; }
.date-range-trigger {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  width: 100%; min-width: 0; height: 34px; padding: 6px 8px;
  border: 1px solid transparent; border-radius: 4px; background: #f1f3f6;
  color: var(--admin-ink); font: inherit; font-size: 13px; text-align: start; cursor: pointer;
}
.date-range-trigger[aria-expanded='true'] { border-color: var(--admin-blue); background: var(--admin-surface); }
.date-range-trigger svg { flex: none; margin-inline-start: auto; color: var(--admin-muted); }
.date-range-value { display: flex; align-items: center; gap: 6px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.date-range-value span { color: var(--admin-muted); }
.date-range-panel {
  position: fixed; inset: auto; margin: 0; padding: 0; overflow: auto; overscroll-behavior: contain;
  border: 1px solid var(--admin-border); border-radius: 5px;
  color: var(--admin-ink); background: var(--admin-surface); box-shadow: 0 3px 12px #18284219;
}
.date-range-calendars { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.date-range-month {
  display: grid; grid-template-columns: minmax(60px, 1fr) auto minmax(60px, 1fr); align-items: center;
  height: 51px; padding-inline: 20px; border-bottom: 1px solid var(--admin-border);
  font-size: 18px; white-space: nowrap;
}
.date-range-heading { grid-column: 2; grid-row: 1; display: flex; gap: 2px; align-items: center; }
.date-range-navigation { grid-column: 1; grid-row: 1; display: flex; gap: 4px; }
.date-range-next { grid-column: 3; justify-content: end; }
.date-range-panel button { border: 0; border-radius: 4px; color: inherit; background: transparent; cursor: pointer; }
.date-range-navigation button { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; color: var(--admin-muted); }
.date-range-heading button { padding: 3px 2px; font: inherit; }
.date-range-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); padding: 16px 20px; }
.date-range-periods { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 16px 12px 24px; }
.date-range-days > *, .date-range-periods > button { display: grid; place-items: center; height: 45px; min-width: 0; padding: 0; font: inherit; font-size: 18px; }
.date-range-weekday { color: var(--admin-muted); }
.date-range-outside, .date-range-periods button.outside-decade, .date-range-panel button:disabled { color: #c4c9d2; }
.date-range-panel button:disabled { cursor: default; }
.date-range-days button, .date-range-periods button { position: relative; }
.date-range-panel button[aria-current='date']::after {
  content: ''; position: absolute; inset-block-end: 4px; inset-inline-start: 50%; translate: -50% 0;
  width: 5px; height: 5px; border-radius: 50%; background: var(--admin-blue);
}
.date-range-panel button:hover:enabled, .date-range-days button[aria-pressed='true'] { color: var(--admin-blue); background: #eaf0ff; }
.date-range-days button[aria-pressed='true'] { border-radius: 0; }
.date-range-days button.range-edge, .date-range-days button.range-edge:hover { border-radius: 4px; color: #fff; background: var(--admin-blue); }
.date-range-days button.range-edge::after { background: #fff; }
.date-range-panel button:focus-visible, .date-range-trigger:focus-visible { outline: 2px solid var(--admin-blue); outline-offset: -2px; }
.date-range-days button.range-edge:focus-visible { outline-color: #fff; }
.date-range-status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.date-range-footer { display: flex; justify-content: end; padding: 3px 14px; border-top: 1px solid var(--admin-border); }
.date-range-footer button { padding: 4px 7px; color: var(--admin-blue); font-size: 13px; }

@media (max-width: 700px) {
  .date-range-month { grid-template-columns: minmax(56px, 1fr) auto minmax(56px, 1fr); padding-inline: 10px; font-size: 16px; }
  .date-range-navigation button { width: 26px; }
  .date-range-days { padding: 12px; }
  .date-range-days > *, .date-range-periods > button { height: 38px; font-size: 16px; }
}
@media (max-width: 500px) {
  .date-range-calendars { grid-template-columns: minmax(0, 1fr); }
  .date-range-calendars section + section { border-top: 1px solid var(--admin-border); }
  .date-range-days > *, .date-range-periods > button { height: 32px; font-size: 14px; }
}
@container (max-width: 185px) {
  .date-range-value { display: grid; gap: 0; font-size: 12px; line-height: 1.1; }
  .date-range-value span { display: none; }
}
</style>
