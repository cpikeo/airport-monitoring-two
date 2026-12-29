<script setup lang="ts" generic="T extends string | boolean | number">
import { computed, nextTick, ref, useId } from 'vue'
import { ChevronDown, X } from 'lucide-vue-next'
import { useAnchoredPopover } from '@/composables/useAnchoredPopover'
import '@/styles/admin-select.css'

const props = defineProps<{
  label: string
  options: readonly (T | { value: T; label: string })[]
  clearable?: boolean
  hideLabel?: boolean
  placeholder?: string
  required?: boolean
}>()
const value = defineModel<T>({ required: true })
const id = useId()
const control = ref<HTMLDivElement>()
const trigger = ref<HTMLButtonElement>()
const popup = ref<HTMLDivElement>()
const open = ref(false)
const active = ref(-1)
const options = computed(() => props.options.map(option =>
  typeof option === 'object' ? option : { value: option, label: String(option) }))
const selected = computed(() => options.value.findIndex(option => option.value === value.value))
const clearOption = computed(() => props.clearable ? options.value.find(option => option.value === '') : undefined)
const showClear = computed(() => clearOption.value && value.value !== clearOption.value.value)
const place = useAnchoredPopover(control, popup, 120)
let search = ''
let searchedAt = 0

const optionId = (index: number) => id + '-option-' + index
function highlight(index: number) {
  active.value = index
  nextTick(() => {
    if (open.value && active.value === index) document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' })
  })
}
function beforeToggle(event: ToggleEvent) {
  open.value = event.newState === 'open'
  if (!open.value) return
  search = ''
  place()
  highlight(Math.max(0, selected.value))
}
function choose(next: T) {
  value.value = next
  popup.value?.hidePopover()
  trigger.value?.focus()
}
function clearSelection() {
  if (clearOption.value) choose(clearOption.value.value)
}
function dismissOnBlur(event: FocusEvent) {
  if (open.value && !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) popup.value?.hidePopover()
}
function navigate(event: KeyboardEvent) {
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp':
    case 'Home':
    case 'End':
      if (!open.value) popup.value?.showPopover()
      else if (event.key === 'Home') highlight(0)
      else if (event.key === 'End') highlight(options.value.length - 1)
      else highlight(Math.max(0, Math.min(options.value.length - 1, active.value + (event.key === 'ArrowDown' ? 1 : -1))))
      break
    case 'Enter':
    case ' ':
      if (!open.value) return
      if (options.value[active.value]) choose(options.value[active.value].value)
      break
    case 'Escape':
      if (!open.value) return
      event.stopPropagation()
      popup.value?.hidePopover()
      break
    default: {
      if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      if (!open.value) popup.value?.showPopover()
      const at = Date.now()
      search = (at - searchedAt < 650 ? search : '') + event.key.toLowerCase()
      searchedAt = at
      const match = options.value.findIndex(option => option.label.toLowerCase().startsWith(search))
      if (match >= 0) highlight(match)
    }
  }
  event.preventDefault()
}
</script>

<template>
  <div class="admin-select-field" :data-hide-label="hideLabel || undefined" @focusout="dismissOnBlur">
    <label :id="id + '-label'" :for="id + '-trigger'" class="admin-select-label">{{ label }}<span v-if="required" aria-hidden="true"> *</span></label>
    <div ref="control" class="admin-select-control" :data-open="open">
      <button :id="id + '-trigger'" ref="trigger" class="admin-select-trigger" type="button" role="combobox"
        :data-placeholder="selected < 0 || undefined" :aria-labelledby="id + '-label'" :aria-required="required || undefined"
        :aria-expanded="open" :aria-controls="id + '-list'" :aria-activedescendant="open && active >= 0 ? optionId(active) : undefined"
        :popovertarget="id + '-list'" @keydown="navigate">
        <span>{{ options[selected]?.label ?? placeholder ?? '请选择' }}</span>
        <ChevronDown :size="14" aria-hidden="true" />
      </button>
      <button v-if="showClear" class="admin-select-clear" type="button" :aria-label="'清除' + label" @click="clearSelection"><X :size="14" aria-hidden="true" /></button>
    </div>
    <div :id="id + '-list'" ref="popup" class="admin-select-popup" popover="auto" role="listbox" :aria-labelledby="id + '-label'" @beforetoggle="beforeToggle">
      <div v-for="(option, index) in options" :id="optionId(index)" :key="String(option.value)" class="admin-select-option"
        role="option" :aria-selected="index === selected" :data-active="index === active"
        @mousedown.prevent @click="choose(option.value)">
        {{ option.label }}
      </div>
    </div>
  </div>
</template>
