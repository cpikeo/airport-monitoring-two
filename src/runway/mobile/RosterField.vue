<script setup lang="ts">
import { UserRound, CarFront } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import {
  Field as VanField,
  Popup as VanPopup,
  Search as VanSearch,
  Checkbox as VanCheckbox,
  CheckboxGroup as VanCheckboxGroup,
  Cell as VanCell,
  Button as VanButton,
  Empty as VanEmpty,
  NavBar as VanNavBar,
} from 'vant'
import type { Member } from '../domain'

const props = defineProps<{ title: string; members: Member[]; optional?: boolean }>()
const ids = defineModel<string[]>({ required: true })
const opened = ref(false)
const query = ref('')
const checked = ref<string[]>([])
const list = computed(() =>
  props.members.filter((m) =>
    [m.name, m.unit, m.device].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())
  )
)
const summary = computed(() =>
  props.members
    .filter((m) => ids.value.includes(m.id))
    .map((m) => m.name)
    .join('、')
)
function open() {
  checked.value = ids.value.filter((id) => props.members.some((m) => m.id === id))
  query.value = ''
  opened.value = true
}
function confirm() {
  ids.value = [...checked.value]
  opened.value = false
}
</script>

<template>
  <VanField
    :model-value="summary"
    :label="title"
    :required="!optional"
    :placeholder="optional ? '请选择（可选）' : '请选择'"
    readonly
    is-link
    :rules="optional ? [] : [{ required: true, message: '请选择' + title }]"
    @click="open"
  >
    <template #left-icon><component :is="optional ? CarFront : UserRound" /></template>
  </VanField>
  <VanPopup
    v-model:show="opened"
    round
    position="bottom"
    class="mobile-roster"
    safe-area-inset-bottom
    destroy-on-close
  >
    <VanNavBar
      :title="'选择' + title"
      left-text="取消"
      right-text="清空"
      @click-left="opened = false"
      @click-right="checked = []"
    />
    <VanSearch v-model="query" :placeholder="title === '作业车辆' ? '搜索呼号、部门或终端编号' : '搜索名称、单位或设备编号'"
      shape="round" @keydown.enter.prevent />
    <VanCheckboxGroup v-model="checked" class="mobile-members">
      <VanCheckbox v-for="m in list" :key="m.id" :name="m.id" label-position="left">
        <VanCell :title="m.name" :label="[m.unit, m.device].filter(Boolean).join(' · ')" />
      </VanCheckbox>
      <VanEmpty v-if="!list.length" description="暂无匹配档案" :image-size="72" />
    </VanCheckboxGroup>
    <div class="mobile-actions">
      <VanButton type="primary" block :disabled="!optional && !checked.length" @click="confirm">
        确定（已选 {{ checked.length }}）
      </VanButton>
    </div>
  </VanPopup>
</template>
