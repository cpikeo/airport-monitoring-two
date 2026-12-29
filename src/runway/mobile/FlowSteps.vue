<script setup lang="ts">
import { Icon as VanIcon } from 'vant'

defineProps<{
  labels: string[]
  selected: number
  completed: number
  limit?: number
  skipped?: boolean
}>()
defineEmits<{ select: [index: number] }>()
</script>

<template>
  <nav class="flow-steps" :class="{ overview: limit === undefined }" aria-label="业务流程"
    @keydown.left.prevent="$emit('select', selected - 1)" @keydown.right.prevent="$emit('select', selected + 1)">
    <button v-for="(label, i) in labels" :key="label" type="button"
      :class="{ complete: i < completed, selected: i === selected }"
      :disabled="limit === undefined || i > limit" :aria-current="i === selected ? 'step' : undefined"
      :aria-label="label" @click="$emit('select',i)">
      <span aria-hidden="true">
        <VanIcon v-if="i === 0 && skipped" name="minus" />
        <VanIcon v-else-if="i < completed" name="success" />
        <template v-else>{{ i + 1 }}</template>
      </span>
      {{ label }}
    </button>
  </nav>
</template>

<style scoped>
nav {
  --dot: max(21px, 5.5cqw); --top: max(7px, 1.75cqw);
  display: flex; position: sticky; top: -12px; z-index: 4; margin: -12px 0 var(--gap); padding: 0 2cqw;
  background: #fff; box-shadow: 0 3px 13px #154b880d;
}
nav.overview { margin: 0 var(--gutter) var(--gap); padding: 0; border-radius: var(--radius); position: static; }
button {
  position: relative; display: flex; flex: 1; flex-direction: column; align-items: center; min-width: 0;
  gap: max(3px, .7cqw); padding: var(--top) 0 max(11px, 2.75cqw); font-size: max(11px, 2.85cqw); font-weight: 550;
  color: #34496b; background: transparent; border: none; cursor: pointer; line-height: 1.25;
}
button:disabled { color: #687d9d; cursor: default; opacity: 1; }
button span {
  display: grid; place-items: center; width: var(--dot); height: var(--dot); border-radius: 50%;
  font-size: 1.03em; background: #e9f0fb; box-shadow: 0 0 0 .65cqw white; z-index: 1;
}
button:not(:last-child)::before {
  content: ''; position: absolute; top: calc(var(--top) + var(--dot)/2); left: 50%; width: 100%; height: max(1px,.23cqw); background: #dfe9fa;
}
button.complete::before { background: #85b6ff; }
button.complete span { background: linear-gradient(115deg,#cde1ff,#f0f6ff,#c7ddff); color: #065fff; font-weight: 800; }
button.selected { color: #065eff; font-weight: 700; }
button.selected::before { background: #5997ff; }
.overview button.selected::before { background: #eaf0fa; height: .55cqw; }
button.selected span { background: linear-gradient(#197dff,#0050fa); color: white; }
button.selected::after { content: ''; position: absolute; bottom: 0; width: 8.4cqw; height: max(3px,.8cqw); border-radius: 5px; background: #095efe; }
.overview button { padding-bottom: max(16px,4cqw); }
.overview button.selected::after { bottom: 1.6cqw; }
@container (max-width: 355px) {
  nav { padding-inline: 0; }
  button { letter-spacing: -.4px; font-size: 10px; }
}
</style>
