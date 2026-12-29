<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import bird from '@/assets/alarm-bird.jpg'
import drone from '@/assets/alarm-drone.jpg'
import person from '@/assets/alarm-person.jpg'
import vehicle from '@/assets/alarm-vehicle.jpg'
import type { TargetKind } from '@/types'

const props = defineProps<{ type: TargetKind; snapshotUrl?: string }>()
const fallbackImages: Record<TargetKind, string> = { 鸟群: bird, 无人机: drone, 人员: person, 车辆: vehicle }
const snapshot = computed(() => props.snapshotUrl?.trim())
const snapshotFailed = ref(false)
const showSnapshot = computed(() => Boolean(snapshot.value) && !snapshotFailed.value)
const imageSource = computed(() => showSnapshot.value ? snapshot.value : fallbackImages[props.type])

watch(snapshot, () => { snapshotFailed.value = false })

function handleImageError() {
  if (showSnapshot.value) snapshotFailed.value = true
}
</script>

<template>
  <span class="alarm-thumbnail">
    <img
      :key="imageSource"
      :src="imageSource"
      :alt="`${type}${showSnapshot ? '告警现场' : '类型示意图'}`"
      width="94"
      height="94"
      loading="lazy"
      decoding="async"
      @error="handleImageError"
    />
  </span>
</template>

<style scoped>
.alarm-thumbnail {
  position: relative;
  display: block;
  width: 94px;
  height: 94px;
  overflow: hidden;
  border: 1px solid #7c9ab3;
  border-radius: 7px;
  background: #0b2943;
}

.alarm-thumbnail img { display: block; width: 100%; height: 100%; object-fit: cover; }

</style>
