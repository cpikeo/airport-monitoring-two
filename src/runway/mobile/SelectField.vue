<script setup lang="ts">
import { Building2, FileText, Bird } from 'lucide-vue-next'
import { ref, computed } from 'vue'
import { Field as VanField, Picker as VanPicker, Popup as VanPopup } from 'vant'

const props = defineProps<{ title: string; options: string[] }>()
const value = defineModel<string>({ required: true })
const opened = ref(false)
const columns = computed(() => props.options.map((text) => ({ text, value: text })))
function confirm({ selectedValues }: { selectedValues: (string | number)[] }) {
  value.value = String(selectedValues[0])
  opened.value = false
}
</script>

<template>
  <VanField
    :model-value="value"
    :label="title"
    placeholder="请选择"
    required
    readonly
    is-link
    :rules="[{ required: true, message: '请选择' + title }]"
    @click="opened = true"
  >
    <template #left-icon><component :is="title === '申请单位' ? Building2 : title === '鸟类名称' ? Bird : FileText" /></template>
  </VanField>
  <VanPopup v-model:show="opened" round position="bottom" safe-area-inset-bottom destroy-on-close>
    <VanPicker
      :title="title"
      :columns="columns"
      :model-value="[value]"
      @confirm="confirm"
      @cancel="opened = false"
    />
  </VanPopup>
</template>
