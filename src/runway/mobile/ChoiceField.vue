<script setup lang="ts">
import { ClipboardList, Layers, Route, ListChecks } from 'lucide-vue-next'
import {
  Field as VanField,
  RadioGroup as VanRadioGroup,
  Radio as VanRadio,
  CheckboxGroup as VanCheckboxGroup,
  Checkbox as VanCheckbox,
} from 'vant'

defineProps<{ title: string; options: string[]; multi?: boolean; optional?: boolean }>()
const value = defineModel<string | string[]>({ required: true })
</script>

<template>
  <VanField
    class="mobile-choice"
    :label="optional ? title + '（选填）' : title"
    label-align="top"
    :required="!optional"
    :rules="optional ? [] : [{ required: true, message: '请选择' + title }]"
  >
    <template v-if="title !== '移交 / 接收'" #left-icon>
      <component :is="title === '跑道状况代码' ? Route : title === '适航情况' ? Layers : multi ? ClipboardList : ListChecks" />
    </template>
    <template #input>
      <VanCheckboxGroup v-if="multi && Array.isArray(value)" v-model="value" direction="horizontal">
        <VanCheckbox v-for="option in options" :key="option" :name="option" shape="square">
          {{ option }}
        </VanCheckbox>
      </VanCheckboxGroup>
      <VanRadioGroup v-else v-model="value" direction="horizontal">
        <VanRadio v-for="option in options" :key="option" :name="option">{{ option }}</VanRadio>
      </VanRadioGroup>
    </template>
    <template v-if="optional && !multi && value" #button>
      <button type="button" class="clear-choice" @click="value = ''">清空</button>
    </template>
  </VanField>
</template>

<style scoped>
.clear-choice { padding: 4px 8px; color: #1561dc; background: transparent; border: 0; }
</style>
