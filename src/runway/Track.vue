<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AdminAlarmMap from '../components/AdminAlarmMap.vue'
import { minute, display, type Job } from './domain'
import { board } from './client'
import type { RealtimeState } from '../composables/useRealtime'
const props = defineProps<{ job: Job; realtime: RealtimeState; device?: string }>()
const from = ref(props.job.entered || ''),
  end = ref(props.job.left || board.value!.now)
watch(
  () => props.job.left || board.value?.now,
  (now, previous) => {
    if (now && end.value === previous) end.value = now
  }
)
watch(
  () => props.job.entered,
  (time) => {
    if (time && !from.value) from.value = time
  }
)
const objects = computed(() => [...props.job.people, ...props.job.vehicles])
const selected = ref(
  Math.max(
    0,
    objects.value.findIndex((o) => o.device === props.device)
  )
)
const type = computed(() => (selected.value < props.job.people.length ? '人员' : '车辆'))
const cursor = ref(0)
watch([selected, from, end], () => (cursor.value = 0))
const points = computed(() => {
  const device = objects.value[selected.value]?.device
  if (!device || !from.value || !end.value || !props.job.entered) return []
  const stored = props.realtime.managementFeed.value
    .filter((a) => a.type === type.value && (type.value === '人员' ? a.badgeNumber : a.terminalNumber) === device)
    .flatMap((a) => a.trackSamples || [])
  const observed = props.realtime.observations.value[type.value + ':' + device] || []
  return [...stored, ...observed]
    .filter(
      (p) =>
        p.at &&
        minute(p.at) >= from.value &&
        minute(p.at) <= end.value &&
        minute(p.at) >= props.job.entered! &&
        minute(p.at) <= (props.job.left || board.value!.now)
    )
    .sort((a, b) => a.at! - b.at!)
})
</script>
<template>
  <section class="rw-track">
    <h3>人员车辆轨迹</h3>
    <div class="rw-objects">
      <button v-for="(o, i) in objects" :key="o.id" :class="{ primary: selected === i }" @click="selected = i">
        {{ o.name }} · {{ o.device || '未绑定' }}
      </button>
    </div>
    <label>开始时间<input v-model="from" type="datetime-local" /></label>
    <label>结束时间<input v-model="end" type="datetime-local" /></label>
    <p v-if="!job.entered">尚未记录实际进入时间</p>
    <p v-else-if="!from || !end || from > end" class="danger">请选择有效时间范围</p>
    <p v-else-if="!points.length" class="muted">当前对象在该时段暂无轨迹数据</p>
    <template v-else
      ><p>平台模拟定位采样 · {{ points.length }} 个点</p>
      <AdminAlarmMap
        :key="selected"
        :alarm="{ type, coordinates: points[0].coordinates }"
        :samples="points"
        :index="cursor"
        @point="cursor = $event"
      />
      <input v-model.number="cursor" aria-label="轨迹时间" type="range" min="0" :max="points.length - 1" />
      <p v-if="points[cursor]">
        {{ display(minute(points[cursor].at)) }}　{{
          points[cursor].coordinates.map((n) => n.toFixed(6)).join('，')
        }}
      </p></template
    >
  </section>
</template>
<style scoped>
.rw-track .alarm-detail-map {
  height: 340px;
  color: #263855;
}
</style>
