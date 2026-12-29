<script setup lang="ts">
import { Plane } from 'lucide-vue-next'

defineProps<{ size: number; glow?: boolean }>()
</script>

<template><Plane :size="size" :class="{ 'platform-logo-glow': glow }" aria-hidden="true" /></template>

<style scoped>
.platform-logo-glow {
  flex: none;
  color: #a3ebff;
  fill: #52cfff66;
  transform: rotate(-20deg);
  filter: drop-shadow(0 4px 0 #108dcc66);
}
</style>
