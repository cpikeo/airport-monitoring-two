<script setup lang="ts">
import { computed, ref } from 'vue'
import { Car, CircleDot, MapPin, PersonStanding } from 'lucide-vue-next'
import BirdIcon from './common/BirdIcon.vue'
import type { AlarmRecord, AlarmStatus, TargetKind } from '@/types'
import AlarmThumbnail from './common/AlarmThumbnail.vue'
import DroneIcon from './common/DroneIcon.vue'
import PanelCard from './common/PanelCard.vue'
import { triggerLabels } from '@/data/admissionSpatial'

const props = defineProps<{ alarms: readonly AlarmRecord[]; expanded: boolean; selectedId?: string }>()
defineEmits<{ select: [alarm: AlarmRecord] }>()

const statusOptions: ('全部' | AlarmStatus)[] = ['全部', '未处置', '已处置', '误报']
const status = ref<(typeof statusOptions)[number]>('全部')
const visibleAlarms = computed(() => status.value === '全部' ? props.alarms : props.alarms.filter(alarm => alarm.status === status.value))

const targetIcons = { 鸟群: BirdIcon, 无人机: DroneIcon, 人员: PersonStanding, 车辆: Car } satisfies Record<TargetKind, unknown>
</script>

<template>
  <aside class="right-sidebar" aria-label="今日告警" :inert="!expanded">
    <PanelCard title="今日告警">
      <template #header>
        <div class="alarm-header-tools">
          <span>共 <b>{{ visibleAlarms.length }}</b> 起</span>
          <select v-model="status" aria-label="告警状态筛选">
            <option v-for="option in statusOptions" :key="option" :value="option">{{ option }}</option>
          </select>
        </div>
      </template>

      <slot/>
      <ol v-if="visibleAlarms.length" class="alarm-list" aria-label="未处置优先，同组按时间倒序">
        <li v-for="alarm in visibleAlarms" :key="alarm.id">
          <button
            type="button"
            class="alarm-card"
            :data-status="alarm.status"
            :data-severity="alarm.severity"
            :aria-current="alarm.id === selectedId ? 'true' : undefined"
            @click="$emit('select', alarm)"
          >
            <AlarmThumbnail :type="alarm.type" :snapshot-url="alarm.snapshotUrl" />
            <span class="alarm-card-copy">
              <span class="alarm-line alarm-heading">
                <strong>{{ alarm.type }}{{ alarm.ruleContext?.trigger && alarm.ruleContext.trigger !== 'unauthorized' ? triggerLabels[alarm.ruleContext.trigger] : '入侵告警' }}</strong>
                <span class="alarm-risk" :aria-label="`风险等级：${alarm.severity}`">{{ alarm.severity }}</span>
              </span>
              <span class="alarm-line alarm-meta">
                <component :is="targetIcons[alarm.type]" :class="{ 'person-alarm-icon': alarm.type === '人员' }" aria-hidden="true" />
                <span class="alarm-text">{{ alarm.type }}</span>
                <time :datetime="alarm.time">{{ alarm.time }}</time>
              </span>
              <span class="alarm-line alarm-meta">
                <MapPin aria-hidden="true" />
                <span class="alarm-text" :title="alarm.summary">{{ alarm.summary }}</span>
              </span>
              <span class="alarm-line alarm-meta">
                <CircleDot aria-hidden="true" />
                <b class="alarm-state">{{ alarm.status }}</b>
              </span>
            </span>
          </button>
        </li>
      </ol>
      <p v-else class="empty-list">暂无符合条件的告警</p>
    </PanelCard>
  </aside>
</template>

<style scoped>
.alarm-header-tools {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
  font-size: 12px;
}

.alarm-header-tools b { color: #fff; font-size: 15px; }

.alarm-header-tools select {
  width: 76px;
  height: 24px;
  padding: 0 5px;
  border: 1px solid #0a7faf;
  border-radius: 4px;
  background: #072744;
  color: #bceaff;
  font-size: 12px;
}

.alarm-list {
  --card-gap: 9px;
  --visible-rows: 7;
  display: grid;
  grid-auto-rows: calc((100% - (var(--visible-rows) - 1) * var(--card-gap)) / var(--visible-rows));
  align-content: start;
  gap: var(--card-gap);
  height: 100%;
  margin: 0;
  padding: 10px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-color: #276e98 #061a30;
  scrollbar-width: thin;
  list-style: none;
}

.alarm-card {
  --card-rgb: 79 152 199;
  --card-ink: #d9ebf8;
  display: grid;
  grid-template-columns: 94px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 100%;
  padding: 8px 10px;
  color: #ecf5ff;
  text-align: left;
  border: 1px solid rgb(var(--card-rgb) / .58);
  border-radius: 9px;
  background: linear-gradient(135deg, rgb(var(--card-rgb) / .16), transparent 46%, rgb(var(--card-rgb) / .16)), #071a30;
  box-shadow: inset 0 0 12px rgb(var(--card-rgb) / .12);
  cursor: pointer;
}

.alarm-card[data-status="未处置"] {
  --card-rgb: var(--alarm-rgb);
  --card-ink: #ffd2cc;
  background: linear-gradient(135deg, rgb(var(--card-rgb) / .33), transparent 51%, rgb(var(--card-rgb) / .26)), #161925;
  box-shadow: inset 0 0 13px rgb(var(--card-rgb) / .25), 0 0 8px rgb(var(--card-rgb) / .18);
}

.alarm-card[data-severity="严重"] { --risk-ink: #ff9c9b; }
.alarm-card[data-severity="一般"] { --risk-ink: #ffc183; }
.alarm-card[data-status="未处置"][data-severity="一般"] { --card-ink: #ffdaab; }

.alarm-card:hover,
.alarm-card[aria-current="true"] { border-color: rgb(var(--card-rgb)); }

.alarm-card:focus-visible { outline-offset: -3px; }

.alarm-card-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.alarm-line {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
  line-height: 1.2;
}

.alarm-heading { justify-content: space-between; gap: 8px; }
.alarm-heading strong { font-size: 18px; letter-spacing: .02em; }

.alarm-risk {
  flex: none;
  min-width: 48px;
  padding: 3px 6px;
  border: 1px solid rgb(var(--alarm-rgb) / .65);
  border-radius: 5px;
  background: rgb(var(--alarm-rgb) / .18);
  color: var(--risk-ink);
  font-size: 13px;
  font-weight: 700;
  text-align: center;
}

.alarm-meta { color: #c9d9e8; font-size: 14px; }
.alarm-meta svg { flex: none; width: 15px; height: 15px; color: var(--card-ink); }
.alarm-meta .person-alarm-icon { color: var(--person-alarm-color); }

.alarm-text { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.alarm-meta time { flex: none; margin-left: auto; color: #e3edf7; font-variant-numeric: tabular-nums; }
.alarm-card[data-status="已处置"] .alarm-state { color: #77ebad; }
.alarm-card[data-status="误报"] .alarm-state { color: #c3b6e8; }
.alarm-card[data-status="未处置"] .alarm-state { color: #ffe28a; }

.empty-list { margin: 0; padding: 24px 14px; color: #9cc5dd; text-align: center; }
</style>
