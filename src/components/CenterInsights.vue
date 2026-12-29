<script setup lang="ts">
import { computed } from 'vue'
import type { EChartsOption } from 'echarts'
import { triggerTimestamp } from '@/data/alarmManagement'
import type { AlarmRecord } from '@/types'
import PanelCard from './common/PanelCard.vue'
import EChart from './common/EChart.vue'

const props = defineProps<{ alarms: readonly AlarmRecord[] }>()
const timeline = computed(() => [...props.alarms]
  .sort((first, second) => (triggerTimestamp(second) ?? 0) - (triggerTimestamp(first) ?? 0))
  .slice(0, 10))

const heatOption = computed<EChartsOption>(() => ({
  animationDuration: 900,
  grid: { left: 10, right: 10, top: 8, bottom: 8 },
  xAxis: { type: 'value', min: 0, max: 100, show: false },
  yAxis: { type: 'value', min: 0, max: 40, show: false },
  series: [
    { type: 'line', data: [[4, 17], [96, 23]], showSymbol: false, lineStyle: { color: '#26dfff', width: 2, opacity: .8 } },
    { type: 'line', data: [[5, 13], [95, 19]], showSymbol: false, lineStyle: { color: '#26dfff', width: 1, type: 'dashed', opacity: .6 } },
    { type: 'scatter', data: [[19, 16, 48], [31, 15, 60], [47, 18, 42], [62, 20, 64], [79, 20, 50], [91, 22, 38]], symbolSize: (v: number[]) => v[2], itemStyle: { color: { type: 'radial', x: .5, y: .5, r: .5, colorStops: [{ offset: 0, color: 'rgba(255,70,26,.95)' }, { offset: .28, color: 'rgba(255,233,33,.8)' }, { offset: .62, color: 'rgba(53,244,94,.42)' }, { offset: 1, color: 'rgba(0,218,255,0)' }] } }, emphasis: { disabled: true } },
  ],
}))

</script>

<template>
  <div class="center-insights">
    <PanelCard title="区域告警热力分布" subtitle="（近24小时）" class="heat-panel">
      <EChart :option="heatOption" />
    </PanelCard>
    <PanelCard title="事件时间轴" subtitle="（最新10条）" class="timeline-panel">
      <div class="event-timeline">
        <div v-for="(item, index) in timeline" :key="item.id" class="timeline-item">
          <div class="timeline-dot" :class="{ active: index === 0 }" />
          <b>{{ item.time.slice(0, 5) }}</b>
          <span>{{ item.type }}入侵</span>
          <em class="severity" :data-severity="item.severity">{{ item.severity }}</em>
        </div>
      </div>
    </PanelCard>
  </div>
</template>
