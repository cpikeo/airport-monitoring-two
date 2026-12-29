<script setup lang="ts">
import { flyingBirdPath } from '@/data/alarmMapIcons'
</script>

<template>
  <svg viewBox="0 0 48 48" aria-hidden="true" class="flying-bird">
    <path :d="flyingBirdPath" fill-rule="evenodd" fill="currentColor" stroke="none" />
  </svg>
</template>
