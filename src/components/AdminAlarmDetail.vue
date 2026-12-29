<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import { ArrowLeft, Pause, Play, RotateCcw } from 'lucide-vue-next'
import AdminAlarmMap from './AdminAlarmMap.vue'
import { formatAlarmTimestamp, samplesForAlarm, sourceLabel, statusLabel, targetName, targetNumber, triggerTimestamp, zoneLabel } from '@/data/alarmManagement'
import type { AlarmRecord, AlarmReviewAction } from '@/types'
import { triggerLabels } from '@/data/admissionSpatial'
import { versionLabel } from '@/services/admissionPlans'

const props = defineProps<{ alarm: AlarmRecord; live: boolean; canReview: boolean }>()
defineEmits<{ back: []; review: [type: AlarmReviewAction['type']] }>()

const samples = computed(() => samplesForAlarm(props.alarm))
const lastIndex = computed(() => Math.max(0, samples.value.length - 1))
const cursor = ref<number>()
const index = computed(() => Math.min(cursor.value ?? lastIndex.value, lastIndex.value))
const point = computed(() => samples.value[index.value])
const coordinates = computed(() => point.value?.coordinates ?? props.alarm.coordinates)
const rate = ref(1)
const playing = ref(false)
const trackHasGap = computed(() => samples.value.some(sample => sample.breakBefore))
const triggeredAt = computed(() => triggerTimestamp(props.alarm))
const monitoredAt = computed(() => samples.value[samples.value.length - 1]?.at)
const duration = computed(() => {
  if (triggeredAt.value === undefined || monitoredAt.value === undefined) return '暂无数据'
  const seconds = Math.max(0, Math.round((monitoredAt.value - triggeredAt.value) / 1000))
  if (seconds < 60) return `${seconds} 秒`
  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
})
const baseInfo = computed(() => [
  ['告警类型', `${props.alarm.type}侵入`], ['告警来源', sourceLabel(props.alarm)],
  ['告警时间', formatAlarmTimestamp(triggeredAt.value) || props.alarm.time], ['处理状态', statusLabel(props.alarm.status)],
  ['当前风险等级', props.alarm.severity], ['最高风险等级', props.alarm.highestSeverity ?? props.alarm.severity],
])
const targetInfo = computed(() => {
  const alarm = props.alarm
  const rows = [['目标编号', targetNumber(alarm)], [alarm.type === '车辆' ? '车辆呼号' : '目标名称', targetName(alarm)], ['目标类型', alarm.type]]
  if (alarm.type === '车辆') {
    rows.push(['车辆类型', alarm.vehicleType || '—'])
    if (alarm.vehicleContext) rows.push(
      ['告警时所属部门', alarm.vehicleContext.department || '—'],
      ['告警时绑定状态', alarm.vehicleContext.bound ? '已绑定' : '未绑定'], ['告警时准入状态', alarm.vehicleContext.admission],
    )
  }
  return rows
})
const eventInfo = computed(() => {
  const context = props.alarm.ruleContext
  return [
  ['侵入区域', zoneLabel(props.alarm.zone)], ['首次侵入时间', formatAlarmTimestamp(triggeredAt.value) || props.alarm.time],
  ['最后监测时间', formatAlarmTimestamp(monitoredAt.value) || '暂无数据'], ['持续时长', duration.value],
  ...(props.alarm.calendarContext ? [
    ['告警时日历版本', props.alarm.calendarContext.version ?? '未发布'],
    ['告警时日期判定', props.alarm.calendarContext.date + ' · ' + props.alarm.calendarContext.condition],
  ] : []),
    ...(context ? [
      ['触发规则', triggerLabels[context.trigger]], ['关联授权方案', context.plan?.name ?? '—'],
      ['授权方案版本', context.plan ? versionLabel(context.plan.version) : '—'],
      ['告警位置', context.position.map(value => value.toFixed(6)).join('，')],
      ['定位质量', context.quality === 'valid' ? '有效' : '无法判定'],
      ['事件恢复时间', formatAlarmTimestamp(context.recoveredAt) || '—'],
      ...(context.rule ? [[context.rule.kind === 'route' ? '规定路径' : '触发禁区', context.rule.name]] : []),
      ...(context.rule?.kind === 'route' ? [['允许偏离距离', context.rule.buffer + ' 米'],
        ['实际偏离距离', (context.distance?.toFixed(1) ?? '—') + ' 米']] : []),
    ] : []),
  ]
})
const disposition = computed(() => props.alarm.disposition)
const reviewInfo = computed(() => [
  ['处理结果', statusLabel(props.alarm.status)], ['处理人员', disposition.value?.operator || '—'],
  ['处理时间', formatAlarmTimestamp(disposition.value?.at) || '—'],
  ['处置说明', disposition.value?.note || '—'],
  ...(props.alarm.status === '误报' ? [['误报原因', disposition.value?.reason || '—']] : []),
])

let timer: number | undefined

function pause() {
  window.clearTimeout(timer)
  playing.value = false
}

function seek(value: number) {
  pause()
  cursor.value = value >= 0 && value <= lastIndex.value ? value : undefined
}

function scheduleFrame() {
  if (index.value >= lastIndex.value) {
    pause()
    return
  }
  const next = samples.value[index.value + 1]
  const currentAt = point.value?.at
  const delay = !next.breakBefore && next.at !== undefined && currentAt !== undefined
    ? Math.min(12_000, Math.max(250, next.at - currentAt)) : 850
  timer = window.setTimeout(() => {
    cursor.value = index.value + 1
    scheduleFrame()
  }, delay / rate.value)
}

function play() {
  if (!lastIndex.value) return
  if (index.value >= lastIndex.value) cursor.value = 0
  playing.value = true
  scheduleFrame()
}

function setRate(value: number) {
  rate.value = value
  if (!playing.value) return
  window.clearTimeout(timer)
  scheduleFrame()
}

onBeforeUnmount(pause)
</script>

<template>
  <article class="alarm-detail" aria-labelledby="alarm-detail-title">
    <header class="alarm-detail-top">
      <button class="admin-back-icon" type="button" aria-label="返回列表" title="返回列表" @click="$emit('back')">
        <ArrowLeft :size="18" aria-hidden="true" />
      </button>
      <h2 id="alarm-detail-title" tabindex="-1">告警详情</h2>
      <div class="alarm-detail-tags">
        <span class="alarm-risk" :data-risk="alarm.severity">{{ alarm.severity }}</span>
        <span class="alarm-state" :data-status="alarm.status">{{ statusLabel(alarm.status) }}</span>
      </div>
    </header>
    <div class="alarm-detail-grid">
      <AdminAlarmMap :alarm="alarm" :samples="samples" :index="index" @point="seek" />
      <div class="alarm-meta" role="region" aria-label="告警详细信息" tabindex="0">
        <section>
          <h3>告警基础信息</h3>
          <dl><div v-for="[label, value] in baseInfo" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div></dl>
        </section>
        <section>
          <h3>目标基础信息</h3>
          <dl><div v-for="[label, value] in targetInfo" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div></dl>
        </section>
        <section>
          <h3>侵入事件信息</h3>
          <dl><div v-for="[label, value] in eventInfo" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div></dl>
          <h4>风险变化记录</h4>
          <ul v-if="alarm.riskHistory?.length" class="alarm-risk-history">
            <li v-for="(change, step) in alarm.riskHistory" :key="step">
              <span :data-risk="change.severity">{{ change.severity }} · {{ zoneLabel(change.zone) }}</span>
              <time>{{ formatAlarmTimestamp(change.at) || '时间未记录' }}</time>
            </li>
          </ul>
          <p v-else class="alarm-meta-note">暂无风险变化记录</p>
        </section>
        <section>
          <h3>告警处置信息</h3>
          <dl><div v-for="[label, value] in reviewInfo" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div></dl>
          <p v-if="disposition?.previousStatus" class="alarm-meta-note">
            操作日志 · {{ statusLabel(disposition.previousStatus) }} → {{ statusLabel(alarm.status) }}
          </p>
        </section>
      </div>
    </div>
    <footer class="alarm-playback">
      <div class="alarm-replay-controls" role="group" aria-label="轨迹回放">
        <button type="button" class="alarm-replay-button" :disabled="!lastIndex" :aria-label="playing ? '暂停回放' : '播放轨迹'" @click="playing ? pause() : play()">
          <Pause v-if="playing" :size="17" /><Play v-else :size="17" />
        </button>
        <button type="button" class="alarm-replay-button" :disabled="!lastIndex" aria-label="重新播放" title="重新播放" @click="seek(0); play()"><RotateCcw :size="16" /></button>
        <time v-if="point?.at !== undefined">{{ formatAlarmTimestamp(point.at).slice(-8) }}</time>
        <input type="range" aria-label="轨迹回放进度" min="0" :max="lastIndex || 1" :value="index" :disabled="!lastIndex" @input="seek(Number(($event.target as HTMLInputElement).value))" />
        <AdminSelect :model-value="rate" class="alarm-replay-rate" label="回放速度" hide-label
          :options="[1, 2, 4].map(value => ({ value, label: value + '×' }))" @update:model-value="setRate" />
        <button v-if="live" type="button" class="alarm-replay-button" :aria-pressed="cursor === undefined" @click="seek(-1)">实时</button>
      </div>
      <div v-if="canReview && alarm.status === '未处置'" class="alarm-detail-actions">
        <button type="button" class="alarm-detail-secondary" @click="$emit('review', 'false-alarm')">标记为误报</button>
        <button type="button" class="alarm-detail-primary" @click="$emit('review', 'resolve')">标记为已处置</button>
      </div>
    </footer>
    <section class="alarm-point-panel" aria-label="采集点信息">
      <p v-if="samples.length < 2 || trackHasGap" class="alarm-gap" role="status">
        {{ samples.length < 2 ? '轨迹数据中断，暂无连续采集点。' : '部分轨迹数据中断，地图已断开对应线段。' }}
      </p>
      <dl>
        <div><dt>采集时间</dt><dd>{{ formatAlarmTimestamp(point?.at) || '暂无数据' }}</dd></div>
        <div><dt>经度</dt><dd>{{ coordinates[0].toFixed(6) }}°</dd></div>
        <div><dt>纬度</dt><dd>{{ coordinates[1].toFixed(6) }}°</dd></div>
        <div><dt>速度</dt><dd>{{ point?.speed === undefined ? '暂无数据' : `${point.speed} m/s` }}</dd></div>
        <div><dt>方向</dt><dd>{{ point?.heading === undefined ? '暂无数据' : `${point.heading}°` }}</dd></div>
        <div v-if="alarm.type === '鸟群' || alarm.type === '无人机'"><dt>高度</dt><dd>{{ point?.altitude === undefined ? '暂无数据' : `${point.altitude} m` }}</dd></div>
      </dl>
    </section>
  </article>
</template>

<style scoped>
.alarm-detail {
  display: grid;
  flex: 1 1 0;
  grid-template-rows: auto minmax(240px, 1fr) auto auto;
  min-width: 0;
  min-height: min-content;
  gap: 12px;
}
.alarm-detail-top, .alarm-detail-grid, .alarm-playback, .alarm-point-panel {
  min-width: 0; border: 1px solid var(--admin-border); border-radius: var(--admin-radius); background: var(--admin-surface);
}
.alarm-detail-top { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; padding: 12px 16px; }
.alarm-detail-top h2 { margin: 0; font-size: 18px; font-weight: 650; }
.alarm-detail-tags { display: flex; align-items: center; gap: 8px; margin-inline-start: auto; font-size: 13px; }
.alarm-risk { padding: 3px 7px; border-radius: 4px; background: #fff0e3; color: #984603; }
[data-risk='严重'].alarm-risk { color: #b32636; background: #ffebee; }
.alarm-state { color: var(--admin-muted); }
.alarm-detail-grid { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 7fr) minmax(270px, 3fr); min-height: 0; overflow: hidden; }
.alarm-meta { min-width: 0; min-height: 0; overflow: auto; }
.alarm-meta section { padding: 14px 16px; }
.alarm-meta section + section { border-top: 1px solid var(--admin-border); }
.alarm-meta h3 { margin: 0 0 12px; font-size: 15px; font-weight: 650; }
.alarm-meta h4 { margin: 13px 0 6px; font-size: 13px; font-weight: 600; }
.alarm-meta dl { display: grid; gap: 7px; margin: 0; }
.alarm-meta dl > div { display: grid; grid-template-columns: 94px minmax(0, 1fr); gap: 6px; font-size: 13px; }
.alarm-meta dt, .alarm-point-panel dt, .alarm-meta-note { color: var(--admin-muted); }
.alarm-meta dd, .alarm-point-panel dd { margin: 0; min-height: 1em; overflow-wrap: anywhere; }
.alarm-risk-history { display: grid; gap: 6px; padding: 0; margin: 0; list-style: none; font-size: 12px; }
.alarm-risk-history li { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: 8px; }
.alarm-risk-history time, .alarm-meta-note { font-size: 12px; }
.alarm-risk-history [data-risk='严重'] { color: #af2431; }
.alarm-risk-history [data-risk='一般'] { color: #944900; }
.alarm-playback { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 12px; }
.alarm-replay-controls { display: flex; flex: 1 1 360px; align-items: center; min-width: 0; gap: 7px; }
.alarm-replay-controls time { color: var(--admin-muted); font-size: 13px; white-space: nowrap; }
.alarm-replay-controls input { flex: 1; min-width: 36px; accent-color: var(--admin-blue); }
.alarm-replay-rate { width: 68px; --admin-select-height: 30px; }
.alarm-replay-button { display: grid; flex: none; place-items: center; min-width: 31px; height: 31px; padding: 0 5px; border: 1px solid var(--admin-border); border-radius: 4px; background: var(--admin-page); color: var(--admin-blue); cursor: pointer; }
.alarm-replay-button:disabled { opacity: .45; cursor: default; }
.alarm-replay-button[aria-pressed='true'] { color: #087452; background: #e6f6ee; }
.alarm-detail-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.alarm-detail-actions button { padding: 7px 11px; border: 1px solid transparent; border-radius: 4px; font-size: 13px; cursor: pointer; }
.alarm-detail-primary { background: var(--admin-blue); color: white; }
.alarm-detail-secondary { background: var(--admin-page); color: var(--admin-ink); }
.alarm-point-panel { padding: 12px 16px; }
.alarm-point-panel dl { display: flex; flex-wrap: wrap; gap: 7px 18px; margin: 0; font-size: 13px; }
.alarm-point-panel dl > div { display: flex; gap: 5px; }
.alarm-gap { margin: 0 0 8px; color: #845007; font-size: 13px; }
@media (max-height: 620px) {
  .alarm-detail { flex: none; grid-template-rows: auto minmax(240px, 52dvh) auto auto; }
}
@media (max-width: 920px) {
  .alarm-detail { flex: none; grid-template-rows: auto auto auto auto; }
  .alarm-detail-grid { grid-template: minmax(240px, 55dvh) auto / minmax(0, 1fr); }
  .alarm-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 228px), 1fr)); overflow: visible; }
  .alarm-meta section { border: 1px solid var(--admin-border); }
  .alarm-replay-controls { flex-wrap: wrap; }
}
</style>
