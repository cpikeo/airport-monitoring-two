<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown, ArrowUp, Car, PersonStanding, Siren } from 'lucide-vue-next'
import BirdIcon from './common/BirdIcon.vue'
import type { EChartsOption } from 'echarts'
import type { AlarmStatistics } from '@/data/alarmStatistics'
import type { TargetKind } from '@/types'
import DroneIcon from './common/DroneIcon.vue'
import EChart from './common/EChart.vue'
import PanelCard from './common/PanelCard.vue'

const props = defineProps<{ air: boolean; statistics: AlarmStatistics }>()

const targetKinds = computed(() => props.air ? ['鸟群', '无人机'] as const : ['人员', '车辆'] as const)
const targetInfo = {
  鸟群: { label: '鸟类', icon: BirdIcon, colorClass: 'type-bird' },
  无人机: { label: '无人机', icon: DroneIcon, colorClass: 'type-drone' },
  人员: { label: '人员', icon: PersonStanding, colorClass: 'type-person' },
  车辆: { label: '车辆', icon: Car, colorClass: 'type-car' },
}

const activeTotal = computed(() => props.statistics.total.pending)
const intrusion = computed(() => {
  const [first, second] = targetKinds.value
  const firstCount = props.statistics.byType[first].total
  const total = firstCount + props.statistics.byType[second].total
  return { total, share: total ? `${firstCount / total * 100}%` : '0%' }
})

const changeFromYesterday = computed(() => {
  const yesterday = props.statistics.yesterdayTotal
  return yesterday ? Math.round((props.statistics.total.total - yesterday) / yesterday * 100) : undefined
})
const axisText = '#a8cee7'

const trendOption = computed<EChartsOption>(() => ({
  animationDuration: 500,
  grid: { top: 23, left: 36, right: 9, bottom: 28 },
  tooltip: {
    trigger: 'axis',
    backgroundColor: '#072744',
    borderColor: '#0a7faf',
    textStyle: { color: '#e9f5ff', fontSize: 14 },
    valueFormatter: value => `${value} 起`,
  },
  xAxis: {
    type: 'category',
    data: props.statistics.recent.map(point => point.label),
    axisTick: { show: false },
    axisLine: { lineStyle: { color: '#275a80' } },
    axisLabel: {
      color: axisText,
      fontSize: 14,
      interval: 0,
      formatter: value => value === '当前' ? '{current|当前}' : value,
      rich: { current: { color: '#ff8181', fontSize: 14, fontWeight: 'bold' } },
    },
  },
  yAxis: {
    type: 'value',
    min: 0,
    max: value => Math.max(4, Math.ceil(value.max * 1.25)),
    minInterval: 1,
    axisLine: { show: true, lineStyle: { color: '#275a80' } },
    axisLabel: { color: axisText, fontSize: 14 },
    splitLine: { lineStyle: { color: 'rgba(37,113,159,.3)' } },
  },
  series: [{
    name: '告警数',
    type: 'bar',
    barWidth: 16,
    itemStyle: {
      color: {
        type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
        colorStops: [{ offset: 0, color: '#4aeaff' }, { offset: 1, color: '#0860a0' }],
      },
    },
    data: props.statistics.recent.map((point, index, series) => index === series.length - 1
      ? {
        value: point.count,
        itemStyle: {
          color: {
            type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [{ offset: 0, color: '#ff7576' }, { offset: 1, color: '#952e40' }],
          },
          shadowBlur: 9,
          shadowColor: 'rgba(255,93,102,.4)',
        },
        label: {
          show: true,
          position: 'top',
          distance: 8,
          color: '#fff5f5',
          fontSize: 17,
          fontWeight: 'bold',
          backgroundColor: '#be3739',
          borderColor: '#ec6464',
          borderWidth: 1,
          borderRadius: 5,
          padding: [4, 8],
        },
      }
      : point.count),
  }],
}))
</script>

<template>
  <aside class="left-sidebar" aria-label="监测图表">
    <PanelCard title="今日告警总数">
      <div class="daily-summary">
        <Siren class="daily-icon" aria-hidden="true" />
        <p class="alert-value"><strong>{{ statistics.total.total }}</strong><span>起</span></p>
        <div class="daily-change">
          <span>较昨日</span>
          <strong v-if="changeFromYesterday === undefined" title="昨日无告警，无法计算变化率">—</strong>
          <strong v-else :class="{ decrease: changeFromYesterday < 0 }">
            <ArrowUp v-if="changeFromYesterday > 0" aria-hidden="true" />
            <ArrowDown v-else-if="changeFromYesterday < 0" aria-hidden="true" />
            {{ changeFromYesterday > 0 ? '+' : '' }}{{ changeFromYesterday }}%
          </strong>
        </div>
      </div>
    </PanelCard>

    <PanelCard title="待处置告警">
      <div class="live-content">
        <div class="live-summary">
          <p class="alert-value"><strong>{{ activeTotal }}</strong><span>起</span></p>
          <span class="status status-未处置 active-tag">今日未处置</span>
        </div>
        <div class="target-grid">
          <div v-for="kind in targetKinds" :key="kind" class="target-tile">
            <component :is="targetInfo[kind].icon" :class="targetInfo[kind].colorClass" aria-hidden="true" />
            <span>{{ targetInfo[kind].label }}</span>
            <strong>{{ statistics.byType[kind].pending }}</strong>
          </div>
        </div>
      </div>
    </PanelCard>

    <PanelCard :title="air ? '今日空中入侵' : '今日地面入侵'" :subtitle="air ? '（航空安全高风险）' : ''">
      <div class="intrusion-body">
        <p class="intrusion-ring" :class="{ 'is-empty': !intrusion.total }" :style="{ '--first-share': intrusion.share }">
          <span class="ring-value"><strong>{{ intrusion.total }}</strong><span>起</span></span>
        </p>
        <ul class="intrusion-list">
          <li v-for="kind in targetKinds" :key="kind">
            <component :is="targetInfo[kind].icon" :class="targetInfo[kind].colorClass" aria-hidden="true" />
            <span>{{ targetInfo[kind].label }}入侵</span>
            <b>{{ statistics.byType[kind].total }} <small>起</small></b>
          </li>
        </ul>
      </div>
    </PanelCard>

    <PanelCard title="告警趋势" subtitle="（近24小时，每4小时）">
      <div class="trend-content"><EChart :option="trendOption" /></div>
    </PanelCard>
  </aside>
</template>

<style scoped>
.left-sidebar {
  --alert-color: #ff7373;
  --detail-text: #bad7e8;
  --row-border: rgba(37, 113, 159, .3);
  --row-background: rgba(3, 58, 101, .32);
  grid-template-rows: 15fr 23fr 23fr 31fr;
}


.daily-summary {
  display: grid;
  grid-template-columns: 55px minmax(0, 1fr) 110px;
  align-items: center;
  gap: 12px;
  height: 100%;
  padding: 8px 14px;
}

.daily-icon {
  width: 40px;
  height: 40px;
  justify-self: center;
  color: var(--alert-color);
  filter: drop-shadow(0 0 6px #ff5154);
}

.alert-value {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin: 0;
  color: var(--detail-text);
  font-size: 14px;
  line-height: 1;
}

.alert-value strong, .target-tile strong, .ring-value strong, .intrusion-list b, .daily-change strong {
  font-family: 'Barlow Condensed', sans-serif;
  font-variant-numeric: tabular-nums;
}

.alert-value strong {
  color: var(--alert-color);
  font-size: 48px;
}

.daily-change {
  display: grid;
  justify-items: center;
  gap: 3px;
  padding: 6px;
  border: 1px solid var(--row-border);
  border-radius: 5px;
  background: var(--row-background);
  color: var(--detail-text);
  font-size: 13px;
}

.daily-change strong {
  display: flex;
  align-items: center;
  gap: 3px;
  color: var(--alert-color);
  font-size: 22px;
}

.daily-change svg { width: 14px; height: 14px; }
.daily-change strong.decrease { color: #77ebad; }

.live-content {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 9px;
  height: 100%;
  padding: 10px 12px 12px;
}

.live-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-inline: 4px;
}

.live-summary .alert-value strong { font-size: 38px; }
.active-tag { padding: 3px 7px; font-size: 13px; }

.target-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.target-tile {
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 4px;
  min-height: 0;
  border: 1px solid var(--row-border);
  border-radius: 5px;
  background: var(--row-background);
  color: var(--detail-text);
  font-size: 14px;
  line-height: 1.15;
}

.target-tile svg,
.intrusion-list svg {
  filter: drop-shadow(0 0 4px currentColor);
}

.target-tile svg { width: 26px; height: 24px; }
.target-tile strong { color: #efffff; font-size: 26px; }

.intrusion-body {
  display: grid;
  grid-template-columns: 94px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  height: 100%;
  padding: 8px 12px;
}

.intrusion-ring {
  position: relative;
  display: grid;
  place-items: center;
  justify-self: center;
  width: 80px;
  height: 80px;
  margin: 0;
  border-radius: 50%;
  background: conic-gradient(var(--alert-color) var(--first-share), #4edcf8 0);
  filter: drop-shadow(0 0 5px rgba(45, 191, 255, .25));
}

.intrusion-ring.is-empty { background: #13334a; }
.intrusion-ring::before {
  position: absolute;
  inset: 8px;
  border-radius: inherit;
  background: #062342;
  content: '';
}

.ring-value {
  position: relative;
  display: flex;
  align-items: baseline;
  gap: 3px;
  color: var(--detail-text);
  font-size: 12px;
}

.ring-value strong { color: #efffff; font-size: 34px; line-height: 1; }

.intrusion-list {
  display: grid;
  gap: 5px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.intrusion-list li {
  display: grid;
  grid-template-columns: 21px minmax(0, 1fr) auto;
  align-items: center;
  gap: 7px;
  padding: 5px 9px;
  border: 1px solid var(--row-border);
  border-radius: 4px;
  background: var(--row-background);
  color: #d5e7f4;
  font-size: 14px;
}

.intrusion-list svg { width: 19px; height: 19px; }
.intrusion-list b { color: var(--alert-color); font-size: 20px; }
.intrusion-list small { font-family: inherit; font-size: 12px; }
.trend-content { height: 100%; padding: 4px 12px; }
</style>
