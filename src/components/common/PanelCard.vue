<script setup lang="ts">
defineProps<{ title: string; subtitle?: string; compact?: boolean }>()
</script>

<template>
  <section class="panel-card" :class="{ compact }">
    <header class="panel-header">
      <div class="panel-title"><span class="title-chevrons">»</span>{{ title }}</div>
      <div v-if="subtitle" class="panel-subtitle">{{ subtitle }}</div>
      <slot name="header" />
    </header>
    <div class="panel-content"><slot /></div>
  </section>
</template>
