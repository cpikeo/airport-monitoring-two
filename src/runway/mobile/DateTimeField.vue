<script setup lang="ts">
import { CalendarDays, Clock3 } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import {
  Field as VanField,
  PickerGroup as VanPickerGroup,
  DatePicker as VanDatePicker,
  TimePicker as VanTimePicker,
  Popup as VanPopup,
  showToast,
} from 'vant'
import { display } from '../domain'

const props = defineProps<{ title: string; initial: string; min?: string; max?: string }>()
const value = defineModel<string>({ required: true })
const opened = ref(false)
const date = ref<string[]>([])
const time = ref<string[]>([])
const tab = ref(0)
// The service supplies Beijing wall-clock strings. Vant reads local calendar fields.
const minDate = computed(() => props.min ? new Date(props.min.slice(0, 10) + 'T00:00:00') : undefined)
const maxDate = computed(() => props.max ? new Date(props.max.slice(0, 10) + 'T00:00:00') : undefined)
const dayKey = computed(() => date.value.join('-'))
const minTime = computed(() => props.min?.startsWith(dayKey.value + 'T') ? props.min.slice(11) + ':00' : undefined)
const maxTime = computed(() => props.max?.startsWith(dayKey.value + 'T') ? props.max.slice(11) + ':00' : undefined)
const unavailable = computed(() => props.min && props.max && props.min > props.max)

function clamp(selection: string) {
  if (props.min && selection < props.min) return props.min
  if (props.max && selection > props.max) return props.max
  return selection
}
function select(selection: string) {
  const [day, clock] = selection.split('T')
  date.value = day.split('-')
  time.value = clock.split(':')
}
function alignSelection() {
  if (!opened.value) return
  if (unavailable.value) {
    opened.value = false
    showToast('当前没有可选时段')
    return
  }
  const selection = dayKey.value + 'T' + time.value.join(':')
  const bounded = clamp(selection)
  if (bounded !== selection) select(bounded)
}
watch([dayKey, () => props.min, () => props.max], alignSelection)
function open() {
  if (unavailable.value) return showToast('当前没有可选时段')
  select(clamp(value.value || props.initial))
  tab.value = 0
  opened.value = true
}
function confirm() {
  alignSelection()
  if (!opened.value) return
  value.value = dayKey.value + 'T' + time.value.join(':')
  opened.value = false
}
function validate() {
  if (!value.value) return '请选择' + props.title
  if (props.min && value.value < props.min) return '不能早于 ' + display(props.min)
  if (props.max && value.value > props.max) return '不能晚于 ' + display(props.max)
  return true
}
</script>

<template>
  <VanField
    :model-value="value ? display(value) : ''"
    :label="title"
    placeholder="请选择"
    required
    readonly
    right-icon="calendar-o"
    :rules="[{ validator: validate }]"
    @click="open"
  >
    <template #left-icon><component :is="title === '实际进入时间' ? Clock3 : CalendarDays" /></template>
  </VanField>
  <VanPopup v-model:show="opened" position="bottom" round safe-area-inset-bottom destroy-on-close>
    <VanPickerGroup
      :title="title"
      :tabs="[date.join('-'), time.join(':')]"
      v-model:active-tab="tab"
      next-step-text="下一步"
      @confirm="confirm"
      @cancel="opened = false"
    >
      <VanDatePicker v-model="date" :min-date="minDate" :max-date="maxDate" />
      <VanTimePicker v-model="time" :min-time="minTime" :max-time="maxTime" />
    </VanPickerGroup>
  </VanPopup>
</template>
