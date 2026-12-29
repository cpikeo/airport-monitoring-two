<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronDown, Search } from 'lucide-vue-next'
import type { Member } from './domain'
const props = defineProps<{
  members: Member[]
  title: string
  optional?: boolean
  compact?: boolean
  expanded?: boolean
  revealOnMount?: boolean
}>()
const ids = defineModel<string[]>({ required: true })
const query = ref('')
const list = computed(() =>
  props.compact ? props.members : props.members.filter((m) => (m.name + (m.unit || '') + (m.device || '')).includes(query.value.trim()))
)
// Opening a dialog with an expanded roster should not scroll past the application.
let skipInitialReveal = props.expanded && !props.revealOnMount
function revealRoster(event: Event) {
  const roster = event.currentTarget as HTMLDetailsElement
  if (props.compact && roster.open && !skipInitialReveal) roster.scrollIntoView({ block: 'nearest' })
  skipInitialReveal = false
}
</script>
<template>
  <details class="rw-roster" :open="expanded" @toggle="revealRoster">
    <summary>
      {{ title }}<em v-if="!optional">*</em
      ><span
        >{{ ids.length ? members.filter(m => ids.includes(m.id)).map(m => m.name).join('、') : optional ? '可选' : '请选择' }} <ChevronDown :size="16"
      /></span>
    </summary>
    <div :class="{ 'rw-roster-grid': compact }">
      <label v-if="!compact"
        ><Search :size="16" /><input v-model="query" type="search" placeholder="搜索名称、单位或设备"
      /></label>
      <label v-for="m in list" :key="m.id"
        ><input v-model="ids" type="checkbox" :value="m.id" />{{ m.name }}
        <small v-if="!compact">{{ m.unit }} {{ m.device }}</small></label
      >
      <p v-if="!list.length">暂无匹配档案</p>
    </div>
  </details>
</template>

<style scoped>
.rw-roster-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8em, 1fr));
  gap: 4px;
  border-radius: 6px;
}
.rw-roster-grid label {
  padding: 6px 8px;
  border-radius: 4px;
  overflow-wrap: anywhere;
}
.rw-roster-grid label:is(:hover, :focus-within) {
  background: #1c5076;
}
.rw-roster-grid label:has(:checked) {
  color: var(--blue);
  background: #0a4762;
}
.rw-roster-grid p {
  grid-column: 1 / -1;
}
</style>
