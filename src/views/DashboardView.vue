<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { CheckCircle2, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-vue-next'
import RunwayConsole from '@/runway/RunwayConsole.vue'
import TimeoutWarnings from '@/runway/TimeoutWarnings.vue'
import {board,has} from '@/runway/client'
import {overdue} from '@/runway/domain'
const runway=ref<InstanceType<typeof RunwayConsole>>()
import TopHeader from '@/components/TopHeader.vue'
import LeftSidebar from '@/components/LeftSidebar.vue'
import MapDashboard from '@/components/MapDashboard.vue'
import RightSidebar from '@/components/RightSidebar.vue'
import type { RealtimeState } from '@/composables/useRealtime'
import type { AlarmAction, AlarmRecord } from '@/types'
import type { AuthUser } from '@/services/authService'
import type { DashboardMapMode } from '@/data/airportMapView'
import { dashboardAlarms, isAerial } from '@/data/alarmLocation'
import { summarizeAlarms } from '@/data/alarmStatistics'

const props = defineProps<{ user: AuthUser; realtime: RealtimeState; initialAlarm?: AlarmRecord }>()
const emit = defineEmits<{ home: [] }>()

const DESIGN_WIDTH = 1920
const DESIGN_HEIGHT = 1080
const scale = ref(1)
const mapPixelRatio = ref(1)
const toast = ref('')
const leftOpen = ref(false)
const rightOpen = ref(false)
const mapMode = ref<DashboardMapMode>(props.initialAlarm && !isAerial(props.initialAlarm.type) ? '2d' : '3d')
const air = computed(() => mapMode.value === '3d')
const mapRef = ref<{ resizeMap: () => void }>()
const { now, managementFeed, authorizedTargets, alarmAuthorizationOptions, canReviewAlarms, canRevokeAuthorization,
  applyAlarmAction, revokeAuthorization } = props.realtime
const alarms = computed(() => dashboardAlarms(props.realtime.alarms.value, air.value))
const feed = computed(() => dashboardAlarms(managementFeed.value, air.value))
const statistics = computed(() => summarizeAlarms(feed.value, now.value))
const focusedAlarm = shallowRef(feed.value.find(alarm => alarm.id === props.initialAlarm?.id))
const focusedDetails = computed(() => focusedAlarm.value && props.realtime.alarmIdentity(focusedAlarm.value))
const authorizationOptions = computed(() => focusedAlarm.value && alarmAuthorizationOptions(focusedAlarm.value))
watch(feed, (records) => {
  if (focusedAlarm.value) focusedAlarm.value = records.find(alarm => alarm.id === focusedAlarm.value?.id)
})

const canvasStyle = computed(() => ({ transform: `scale(${scale.value})`, '--dashboard-scale': scale.value }))

function resize() {
  scale.value = Math.min(window.innerWidth / DESIGN_WIDTH, window.innerHeight / DESIGN_HEIGHT)
  // CSS transform 不改变地图容器的布局宽高，按最终显示像素分配画布，最高支持 4K。
  mapPixelRatio.value = Math.min(2, Math.max(1, scale.value * window.devicePixelRatio))
}

function selectAlarm(alarm: AlarmRecord) {
  focusedAlarm.value = alarm
}

function closeAlarmFocus() {
  focusedAlarm.value = undefined
}

async function handleAlarmAction(action: AlarmAction) {
  const alarm = focusedAlarm.value
  if (!alarm) return
  if (!await applyAlarmAction(alarm, action)) {
    notify(action.type === 'authorize-plan' ? '方案授权未完成，请核对方案状态及已有授权' : '操作未生效，请核对告警状态和网络连接')
    return
  }
  if (focusedAlarm.value?.id === alarm.id) closeAlarmFocus()
  if (action.type === 'authorize') notify(`已授权 ${action.minutes} 分钟`)
  else if (action.type === 'authorize-plan') notify('已保存方案授权')
  else notify(action.type === 'false-alarm' ? '已标记为误报' : '已标记为已处置')
}

function handleRevokeAuthorization(id: string, permitId: string) {
  if (revokeAuthorization(id, permitId)) notify('已取消授权')
  else notify('授权状态已变化，请重新选择目标')
}

function toggleSide(side: 'left' | 'right') {
  if (side === 'left') leftOpen.value = !leftOpen.value
  else rightOpen.value = !rightOpen.value
  void nextTick(() => mapRef.value?.resizeMap())
}

let toastTimer: number | undefined
function notify(message: string) {
  toast.value = message
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { toast.value = '' }, 2600)
}

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
    else await document.exitFullscreen()
  } catch { notify('浏览器未允许全屏，请使用 F11') }
}

async function goHome() {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined)
  emit('home')
}

onMounted(() => { resize(); window.addEventListener('resize', resize) })
onBeforeUnmount(() => { window.removeEventListener('resize', resize); window.clearTimeout(toastTimer) })
</script>

<template>
  <div class="viewport-shell">
    <div class="dashboard-canvas" :style="canvasStyle">
      <TopHeader v-model:mode="mapMode" :operator-name="props.user.name" @fullscreen="toggleFullscreen" @home="goHome" />
      <RunwayConsole ref="runway" screen :realtime="realtime"/>
      <main class="dashboard-main" :class="{ 'left-charts-open': leftOpen, 'right-charts-open': rightOpen }">
        <LeftSidebar :air="air" :statistics="statistics" :class="{ 'is-open': leftOpen }" />
        <button class="side-toggle side-toggle-left" :class="{ 'is-open': leftOpen }" :aria-expanded="leftOpen" title="显示或折叠监测图表" @click="toggleSide('left')">
          <PanelLeftClose v-if="leftOpen" :size="21" /><PanelLeftOpen v-else :size="21" /><span>监测图表</span>
        </button>
        <section class="center-column">
          <MapDashboard ref="mapRef" :mode="mapMode" :pixel-ratio="mapPixelRatio" @runway="runway?.openCurrent($event)"
            :alarms="alarms" :outside-targets="air ? [] : realtime.outsideTargets.value" :authorized-targets="air ? [] : authorizedTargets" :selected="focusedDetails"
            :authorization-options="authorizationOptions" :can-review-alarms="canReviewAlarms" :can-revoke-authorization="canRevokeAuthorization"
            @select="selectAlarm" @close-focus="closeAlarmFocus" @alarm-action="handleAlarmAction" @revoke-authorization="handleRevokeAuthorization" @map-ready="notify('真实在线地图与业务图层已加载')" />
        </section>
        <RightSidebar :key="mapMode" :alarms="statistics.todayAlarms" :expanded="rightOpen" :selected-id="focusedAlarm?.id" :class="{ 'is-open': rightOpen }" @select="selectAlarm">
          <button v-if="board?.lock&&has('status')&&overdue(board.lock,board.now)" class="rw-timeout" @click="runway?.openCurrent()">跑道占用超时 · {{overdue(board.lock,board.now)}} 分钟　查看作业 ›</button>
          <TimeoutWarnings screen/>
        </RightSidebar>
        <button class="side-toggle side-toggle-right" :class="{ 'is-open': rightOpen }" :aria-expanded="rightOpen" title="显示或折叠告警列表" @click="toggleSide('right')">
          <PanelRightClose v-if="rightOpen" :size="21" /><PanelRightOpen v-else :size="21" /><span>告警列表</span>
        </button>
      </main>
    </div>
    <Transition name="toast"><div v-if="toast" class="global-toast"><CheckCircle2 :size="18" />{{ toast }}</div></Transition>
  </div>
</template>
