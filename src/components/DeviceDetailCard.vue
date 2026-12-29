<script setup lang="ts">
import { useId } from 'vue'

defineProps<{ title: string; context?: string }>()
const headingId = useId()
</script>

<template>
  <section class="device-detail-card" :aria-labelledby="headingId">
    <header class="device-detail-card-header">
      <h3 :id="headingId">{{ title }}</h3>
      <span v-if="context">{{ context }}</span>
    </header>
    <slot />
  </section>
</template>

<style src="../styles/device-detail.css"></style>
