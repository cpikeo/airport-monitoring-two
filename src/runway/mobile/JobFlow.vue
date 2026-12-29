<script setup lang="ts">
import { computed, ref } from 'vue'
import FlowSteps from './FlowSteps.vue'
import type { Job } from '../domain'
import { activeSection, jobSections } from './jobSections'
import StageRecords from './StageRecords.vue'

const props = defineProps<{ job: Job; editing: boolean }>()
const preview = defineModel<number>()
const groups = computed(() => jobSections(props.job))
const current = computed(() => activeSection(props.job))
const selected = computed(() => preview.value ?? current.value)
const backwards = ref(false)
const limit = computed(() => props.editing ? current.value : groups.value.length - 1)
function select(index: number) {
  if (index < 0 || index > limit.value || index === selected.value) return
  backwards.value = index < selected.value
  preview.value = index === current.value ? undefined : index
}

// 仅识别明显的水平滑动。纵向滚动、字段输入和弹窗中的手势交给原控件处理。
let origin: { x: number; y: number; pointer: number } | undefined
let ignoreClickUntil = 0
function begin(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return
  if (event.target.closest('input, textarea, select, button, .van-popup, .van-overlay, .van-stepper')) return
  origin = { x: event.clientX, y: event.clientY, pointer: event.pointerId }
}
function end(event: PointerEvent) {
  if (!origin || origin.pointer !== event.pointerId) return
  const dx = event.clientX - origin.x
  const dy = event.clientY - origin.y
  origin = undefined
  if (Math.abs(dx) < 44 || Math.abs(dx) <= Math.abs(dy) * 1.4) return
  ignoreClickUntil = performance.now() + 250
  select(selected.value + (dx < 0 ? 1 : -1))
}
function guardClick(event: MouseEvent) {
  if (event.detail && performance.now() < ignoreClickUntil) {
    event.preventDefault()
    event.stopPropagation()
  }
}
</script>

<template>
  <section class="job-flow" :class="{ backwards }" @pointerdown="begin" @pointerup="end"
    @pointercancel="origin = undefined" @click.capture="guardClick">
    <FlowSteps :labels="groups.map(g => g.title)" :selected="selected" :limit="limit"
      :completed="job.state === '已完成' ? groups.length : current"
      :skipped="!job.patrol && job.way === '直接申请'" @select="select" />
    <div v-if="editing" v-show="preview === undefined" class="flow-page">
      <slot />
    </div>
    <div v-if="!editing || preview !== undefined" :key="selected" class="flow-page" aria-live="polite">
      <StageRecords :job="job" :index="selected" v-bind="groups[selected]" />
    </div>
  </section>
</template>

<style scoped>
.job-flow { min-height: 100%; touch-action: pan-y pinch-zoom; }
.flow-page { user-select: none; }
.flow-page :deep(input), .flow-page :deep(textarea) { user-select: text; }
@media (prefers-reduced-motion: no-preference) {
  .flow-page { animation: reveal-stage .18s ease-out; }
  .backwards { --slide: -26px; }
}
@keyframes reveal-stage { from { transform: translateX(var(--slide, 26px)); opacity: .65; } }
</style>
