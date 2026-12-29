<script setup lang="ts">
defineProps<{ options: string[]; title: string; multi?: boolean }>()
const value = defineModel<string | string[]>({ required: true })
</script>
<template>
  <fieldset class="rw-options">
    <legend>{{ title }} <em>*</em></legend>
    <label v-for="item in options" :key="item">
      <input v-if="multi" v-model="value" type="checkbox" :value="item" />
      <input v-else v-model="value" type="radio" :value="item" />{{ item }}
    </label>
  </fieldset>
</template>
