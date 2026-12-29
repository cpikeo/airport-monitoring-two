<script setup lang="ts">
import RunwayConsole from '@/runway/RunwayConsole.vue'
import { PlaneTakeoff, ClipboardCheck, Smartphone } from 'lucide-vue-next'
import AdminSelect from '@/components/AdminSelect.vue'
import { computed, ref, watch } from 'vue'
import {
  Bell, CarFront, ChevronDown, CircleCheck, House, IdCard, Info, Navigation,
  LogOut, PanelsTopLeft, Settings, ShieldCheck, TriangleAlert, UserRound, UsersRound,
} from 'lucide-vue-next'
import type { EChartsOption } from 'echarts'
import EChart from '@/components/common/EChart.vue'
import PlatformLogo from '@/components/common/PlatformLogo.vue'
import AdminAlarmManagement from '@/components/AdminAlarmManagement.vue'
import AdminBadgeManagement from '@/components/AdminBadgeManagement.vue'
import AdminDirectoryManagement from '@/components/AdminDirectoryManagement.vue'
import AdminDepartmentManagement from '@/components/AdminDepartmentManagement.vue'
import AdminRoleManagement from '@/components/AdminRoleManagement.vue'
import AdminPermissionManagement from '@/components/AdminPermissionManagement.vue'
import AdminSystemLogs from '@/components/AdminSystemLogs.vue'
import AdminTerminalManagement from '@/components/AdminTerminalManagement.vue'
import AdminVehicleManagement from '@/components/AdminVehicleManagement.vue'
import AdminPlanManagement from '@/components/AdminPlanManagement.vue'
import type { RealtimeState } from '@/composables/useRealtime'
import { adminAlarmTypes } from '@/data/adminOverview'
import { triggerTimestamp } from '@/data/alarmManagement'
import type { AuthUser } from '@/services/authService'
import { createDirectoryRegistry } from '@/services/directoryRegistry'
import { createDepartmentRegistry } from '@/services/departmentRegistry'
import { createRoleRegistry } from '@/services/roleRegistry'
import { createPermissionRegistry } from '@/services/permissionRegistry'
import { hasPermission } from '@/services/systemRoles'
import { canViewSystemLogs } from '@/services/systemLogRegistry'
import { createPlanRegistry } from '@/services/planRegistry'
import type { BadgeRegistry } from '@/services/badgeRegistry'
import type { TerminalRegistry } from '@/services/terminalRegistry'
import type { VehicleRegistry } from '@/services/vehicleRegistry'

const props = defineProps<{
  user: AuthUser; page: 'runway' | 'inspections' | 'overview' | 'alarms' | 'badges' | 'terminals' | 'plans' | 'personnel' | 'users' | 'vehicles' | 'departments' | 'roles' | 'permissions' | 'logs'
  recordId?: string; terminalAuthorize?: boolean; reviewId?: string; roleFilter?: string; realtime: RealtimeState
  badgeRegistry: BadgeRegistry; terminalRegistry: TerminalRegistry; vehicleRegistry: VehicleRegistry
}>()
defineEmits<{ home: []; logout: [] }>()
const canViewAlarms = computed(() => hasPermission(props.user.roles, 'alarm-viewer'))
const canViewStatistics = computed(() => canViewAlarms.value || hasPermission(props.user.roles, 'monitor-viewer'))

const accountOpen = ref(false)
const accountTrigger = ref<HTMLButtonElement>()
const systemOpen = ref(true)

const directory = computed(() => createDirectoryRegistry(props.user))
const departments = computed(() => createDepartmentRegistry(props.user))
const roles = computed(() => createRoleRegistry(props.user))
const permissions = computed(() => createPermissionRegistry(props.user))
const plans = computed(() => createPlanRegistry(props.user))
const managementLinks = computed(() => [
  { path:'#/admin/runway', page:'runway', text:'跑道进出管理', icon:PlaneTakeoff, available:hasPermission(props.user.roles,'runway-view') },
  { path:'#/admin/inspections', page:'inspections', text:'场务巡检管理', icon:ClipboardCheck, available:hasPermission(props.user.roles,'runway-inspections') },
  { path: '#/admin/alarms', page: 'alarms', text: '告警管理', icon: Bell, available: canViewAlarms.value },
  { path: '#/admin/badges', page: 'badges', text: '工牌管理', icon: IdCard, available: props.badgeRegistry.permissions.view },
  { path: '#/admin/terminals', page: 'terminals', text: '车载终端管理', icon: Navigation, available: props.terminalRegistry.permissions.view },
  { path: '#/admin/vehicles', page: 'vehicles', text: '车辆管理', icon: CarFront, available: props.vehicleRegistry.permissions.view },
  { path: '#/admin/personnel', page: 'personnel', text: '人员管理', icon: UsersRound, available: directory.value.permissions.people },
  { path: '#/admin/plans', page: 'plans', text: '授权方案管理', icon: ShieldCheck, available: plans.value.permissions.view },
].filter(link => link.available))
const canViewLogs = computed(() => canViewSystemLogs(props.user.roles))
const alarmMetrics = [
  { key: 'total', text: '今日告警总数', icon: Bell, tone: 'blue' },
  { key: 'pending', text: '待处置告警', icon: TriangleAlert, tone: 'red' },
  { key: 'resolved', text: '已处置告警', icon: CircleCheck, tone: 'green' },
  { key: 'falseAlarms', text: '误报告警', icon: Info, tone: 'violet' },
] as const
const statistics = computed(() => props.realtime.statistics.value)
const alarmTypeTotal = computed(() => statistics.value.total.total)
const alarmTypeGradient = computed(() => {
  if (!canViewStatistics.value || !alarmTypeTotal.value) return '#edf0f6'
  let ringEnd = 0
  const slices = adminAlarmTypes.map(({ kind, color }) => {
    const ringStart = ringEnd
    ringEnd += statistics.value.byType[kind].total / alarmTypeTotal.value * 100
    return `${color} ${ringStart}% ${ringEnd}%`
  })
  return `conic-gradient(${slices.join(', ')})`
})

const deviceGroups = computed(() => {
  const { badgeRegistry, terminalRegistry } = props
  const now = props.realtime.now.value
  const badges = badgeRegistry.devices.value
  const terminals = terminalRegistry.devices.value
  return [
    {
      id: 'badges', title: '工牌统计', totalLabel: '工牌总数', visible: badgeRegistry.permissions.view,
      total: badges.length, online: badges.filter(device => badgeRegistry.runtimeFor(device, now).online).length,
      admitted: badges.filter(device => badgeRegistry.admission(device.number, now)).length,
    },
    {
      id: 'terminals', title: '车辆定位终端统计', totalLabel: '设备总数', visible: terminalRegistry.permissions.view,
      total: terminals.length, online: terminals.filter(device => terminalRegistry.runtimeFor(device, now).online).length,
      admitted: terminals.filter(device => terminalRegistry.admissionStatus(device.number, now) === '已准入').length,
    },
  ]
})
const recentAlarms = computed(() => (canViewAlarms.value ? [...props.realtime.managementFeed.value] : [])
  .sort((a, b) => (triggerTimestamp(b) ?? 0) - (triggerTimestamp(a) ?? 0))
  .slice(0, 4))
const trendType = ref('')
watch(() => props.page, page => {
  if (page === 'departments' || page === 'roles' || page === 'permissions' || page === 'logs') systemOpen.value = true
})
const trendOption = computed<EChartsOption>(() => {
  const selected = adminAlarmTypes.find(type => type.label === trendType.value)
  const color = selected?.color ?? '#275df5'
  const trend = statistics.value.monthly
  const values = selected ? trend.byType[selected.kind] : trend.totals

  return {
    color: [color],
    animationDuration: 300,
    textStyle: { fontFamily: 'Microsoft YaHei, PingFang SC, sans-serif' },
    tooltip: { trigger: 'axis', confine: true, valueFormatter: value => `${value} 起` },
    grid: { left: 42, top: 12, right: 23, bottom: 30 },
    xAxis: {
      type: 'category', data: trend.days, boundaryGap: false, axisTick: { show: false },
      axisLine: { lineStyle: { color: '#e5e8ef' } },
      axisLabel: {
        color: '#596375',
        hideOverlap: true,
        formatter: day => day.slice(5),
        interval: index => index === trend.days.length - 1 || (index % 7 === 0 && index < trend.days.length - 4),
      },
    },
    yAxis: {
      type: 'value', min: 0, minInterval: 1, splitNumber: 4, axisLabel: { color: '#596375' },
      splitLine: { lineStyle: { color: '#dfe4ee', type: 'dashed' } },
    },
    series: [{
      type: 'line', name: selected?.label ?? '全部告警', data: values,
      smooth: true, showSymbol: false, symbolSize: 7,
      lineStyle: { width: 2.5, color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [
        { offset: 0, color: selected ? color : '#45c9f2' },
        { offset: 1, color: selected ? color : '#5548ec' },
      ] } },
      areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [
        { offset: 0, color: `${color}28` },
        { offset: 1, color: `${color}03` },
      ] } },
    }],
  }
})

function percent(count: number, total: number) {
  return total > 0 ? Math.round(count / total * 100) : 0
}


function closeAccountMenu() {
  if (!accountOpen.value) return
  accountOpen.value = false
  accountTrigger.value?.focus()
}
</script>

<template>
  <div class="admin-shell">
    <header class="admin-header">
      <button class="admin-brand" type="button" title="返回系统首页" @click="$emit('home')">
        <span class="admin-brand-mark"><PlatformLogo :size="34" /></span>
        <span class="admin-brand-name">保山机场5G-A防侵入监测平台</span>
      </button>
      <a v-if="hasPermission(user.roles,'runway-apply') || hasPermission(user.roles,'runway-patrol')"
        href="#/mobile" target="_blank" rel="opener" title="移动端办理" aria-label="移动端办理" class="admin-mobile"><Smartphone :size="20" /></a>
      <div class="admin-account" @keydown.esc.stop="closeAccountMenu">
        <button
          ref="accountTrigger"
          class="admin-account-trigger"
          type="button"
          :aria-expanded="accountOpen"
          aria-controls="admin-account-menu"
          @click="accountOpen = !accountOpen"
        >
          <span class="admin-avatar"><UserRound :size="25" fill="currentColor" aria-hidden="true" /></span>
          <span>{{ user.name || user.account }}</span>
          <ChevronDown :size="19" aria-hidden="true" />
        </button>
        <div v-show="accountOpen" id="admin-account-menu" class="admin-account-menu">
          <button type="button" @click="$emit('home')"><PanelsTopLeft :size="18" aria-hidden="true" />返回系统首页</button>
          <button type="button" @click="$emit('logout')"><LogOut :size="18" aria-hidden="true" />退出登录</button>
        </div>
      </div>
    </header>

    <aside class="admin-sidebar">
      <nav class="admin-navigation" aria-label="管理后台导航">
        <a class="admin-nav-item" href="#/admin" :aria-current="page === 'overview' ? 'page' : undefined">
          <House :size="24" aria-hidden="true" />首页
        </a>
        <a v-for="link in managementLinks" :key="link.path" class="admin-nav-item" :href="link.path" :aria-current="page === link.page ? 'page' : undefined">
          <component :is="link.icon" aria-hidden="true" />{{ link.text }}
        </a>
        <button v-if="directory.permissions.users || departments.permissions.view || roles.permissions.view || permissions.permissions.view || canViewLogs"
          class="admin-nav-item admin-system-toggle" type="button" :aria-expanded="systemOpen" aria-controls="admin-system-links" @click="systemOpen = !systemOpen">
          <Settings :size="24" aria-hidden="true" />系统管理<ChevronDown class="admin-system-chevron" :size="19" aria-hidden="true" />
        </button>
        <ul v-show="systemOpen" id="admin-system-links" class="admin-system-links">
          <li v-if="directory.permissions.users"><a class="admin-nav-item" href="#/admin/users" :aria-current="page === 'users' ? 'page' : undefined">用户管理</a></li>
          <li v-if="departments.permissions.view"><a class="admin-nav-item" href="#/admin/departments" :aria-current="page === 'departments' ? 'page' : undefined">部门管理</a></li>
          <li v-if="roles.permissions.view"><a class="admin-nav-item" href="#/admin/roles" :aria-current="page === 'roles' ? 'page' : undefined">角色管理</a></li>
          <li v-if="permissions.permissions.view"><a class="admin-nav-item" href="#/admin/permissions" :aria-current="page === 'permissions' ? 'page' : undefined">权限管理</a></li>
          <li v-if="canViewLogs"><a class="admin-nav-item" href="#/admin/logs" :aria-current="page === 'logs' ? 'page' : undefined">系统日志</a></li>

        </ul>
      </nav>
    </aside>

    <main v-if="page==='runway'||page==='inspections'" class="admin-main">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span>/</span><h1>{{page==='runway'?'跑道进出管理':'场务巡检管理'}}</h1></div>
      <RunwayConsole :patrol="page==='inspections'" :realtime="realtime"/>
    </main>
    <main v-else-if="page === 'alarms' && realtime" class="admin-main" aria-label="告警管理">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>告警管理</h1></div>
      <AdminAlarmManagement :realtime="realtime" :operator="user.name || user.account" :can-view="canViewAlarms" :record-id="recordId" />
    </main>
    <main v-else-if="page === 'badges'" class="admin-main" aria-label="工牌管理">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>工牌管理</h1></div>
      <AdminBadgeManagement :registry="badgeRegistry" :now="realtime.now.value" :spatial-status="realtime.spatialStatus" />
    </main>
    <main v-else-if="page === 'plans'" class="admin-main" aria-label="授权方案管理">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>授权方案管理</h1></div>
      <AdminPlanManagement :registry="plans" :now="realtime.now.value" />
    </main>
    <main v-else-if="page === 'terminals'" class="admin-main" aria-label="车载终端管理">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>车载终端管理</h1></div>
      <AdminTerminalManagement :registry="terminalRegistry" :now="realtime.now.value" :spatial-status="realtime.spatialStatus"
        :id="recordId" :open-authorization="terminalAuthorize" :review-id="reviewId" />
    </main>
    <main v-else-if="page === 'vehicles'" class="admin-main" aria-label="车辆管理">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>车辆管理</h1></div>
      <AdminVehicleManagement :registry="vehicleRegistry" :terminals="terminalRegistry" :id="recordId"
        :alarms="canViewAlarms ? realtime.managementFeed.value : []" :can-view-alarms="canViewAlarms" />
    </main>
    <main v-else-if="page === 'personnel' || page === 'users'" class="admin-main" :aria-label="page === 'personnel' ? '人员管理' : '用户管理'">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>{{ page === 'personnel' ? '人员管理' : '用户管理' }}</h1></div>
      <AdminDirectoryManagement :key="page" :mode="page" :id="recordId" :role-filter="roleFilter"
        :registry="directory" :badges="badgeRegistry" />
    </main>
    <main v-else-if="page === 'departments'" class="admin-main" aria-label="部门管理">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>部门管理</h1></div>
      <AdminDepartmentManagement :registry="departments" :id="recordId" :people-links="directory.permissions.people"
        :account-links="directory.permissions.users" :vehicle-links="vehicleRegistry.permissions.view" />
    </main>
    <main v-else-if="page === 'roles'" class="admin-main" aria-label="角色管理">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>角色管理</h1></div>
      <AdminRoleManagement :registry="roles" :id="recordId" :user-links="directory.permissions.users" :permission-links="permissions.permissions.view" />
    </main>
    <main v-else-if="page === 'permissions'" class="admin-main" aria-label="权限管理">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>权限管理</h1></div>
      <AdminPermissionManagement :registry="permissions" :roles="roles" :id="recordId" :user-links="directory.permissions.users" />
    </main>
    <main v-else-if="page === 'logs'" class="admin-main" aria-label="系统日志">
      <div class="admin-breadcrumb"><a href="#/admin">首页</a><span aria-hidden="true">/</span><h1>系统日志</h1></div>
      <AdminSystemLogs v-if="canViewLogs" :grants="user.roles" />
    </main>
    <main v-else class="admin-main admin-overview" aria-label="管理后台首页">
      <section class="admin-card admin-alarm-overview" aria-labelledby="admin-welcome">
        <h1 id="admin-welcome">欢迎回来，{{ user.name || user.account }}</h1>
        <dl class="admin-alarm-metrics">
          <div v-for="metric in alarmMetrics" :key="metric.text" class="admin-alarm-metric" :data-tone="metric.tone">
            <span class="admin-metric-icon"><component :is="metric.icon" aria-hidden="true" /></span>
            <div><dt>{{ metric.text }}</dt><dd>{{ canViewStatistics ? statistics.total[metric.key] : '—' }}</dd></div>
          </div>
        </dl>
      </section>

      <div class="admin-overview-cards">
        <section v-for="device in deviceGroups" :key="device.id" class="admin-card admin-device" :aria-labelledby="`admin-device-${device.id}`">
          <div class="admin-card-heading"><h2 :id="`admin-device-${device.id}`">{{ device.title }}</h2></div>
          <div v-if="device.visible" class="admin-device-body">
            <div class="admin-donut device-donut" :style="{ '--online-share': `${percent(device.online, device.total)}%` }">
              <div class="donut-center"><span>{{ device.totalLabel }}</span><strong>{{ device.total }}</strong></div>
            </div>
            <div class="admin-device-metrics">
              <dl class="device-legend">
                <div data-device-state="online"><dt>在线</dt><dd>{{ device.online }}</dd></div>
                <div data-device-state="offline"><dt>离线</dt><dd>{{ device.total - device.online }}</dd></div>
                <div data-device-state="admitted"><dt>准入</dt><dd>{{ device.admitted }}</dd></div>
              </dl>
              <div class="device-admission">
                <span>准入占比</span><span>{{ percent(device.admitted, device.total) }}%</span>
                <progress :value="device.admitted" :max="Math.max(1, device.total)" :aria-label="`${device.title}准入占比`" />
              </div>
            </div>
          </div>
          <p v-else class="admin-overview-empty">当前账号没有设备查询权限</p>
        </section>
        <section class="admin-card admin-types-card" aria-labelledby="admin-types-heading">
          <div class="admin-card-heading"><h2 id="admin-types-heading">告警类型分布</h2></div>
          <div class="admin-types-body">
            <div class="admin-donut alarm-type-donut" :style="{ background: alarmTypeGradient }">
              <div class="donut-center"><span>今日告警</span><strong>{{ canViewStatistics ? alarmTypeTotal : '—' }}</strong></div>
            </div>
            <dl class="admin-type-legend">
              <div v-for="type in adminAlarmTypes" :key="type.label" :style="{ '--type-color': type.color }">
                <dt>{{ type.label }}</dt><dd>{{ canViewStatistics ? statistics.byType[type.kind].total : '—' }}</dd>
              </div>
            </dl>
          </div>
        </section>
        <section class="admin-card admin-recent-card" aria-labelledby="admin-recent-heading">
          <div class="admin-card-heading">
            <h2 id="admin-recent-heading">最近告警</h2>
            <a v-if="canViewAlarms" href="#/admin/alarms">查看全部</a>
          </div>
          <table class="admin-recent-table">
            <thead><tr><th scope="col">时间</th><th scope="col">告警概述</th><th scope="col">处置状态</th></tr></thead>
            <tbody>
              <tr v-for="alarm in recentAlarms" :key="alarm.id">
                <td><time :datetime="alarm.date ? `${alarm.date}T${alarm.time}` : alarm.time">{{ alarm.time }}</time></td>
                <td>{{ alarm.summary }}</td>
                <td><span class="admin-alarm-status" :data-status="alarm.status">{{ alarm.status }}</span></td>
              </tr>
              <tr v-if="!recentAlarms.length"><td colspan="3">{{ canViewAlarms ? '暂无告警' : '当前账号没有告警查询权限' }}</td></tr>
            </tbody>
          </table>
        </section>
      </div>

      <section class="admin-card admin-trend-card" aria-labelledby="admin-trend-heading">
        <div class="admin-card-heading">
          <h2 id="admin-trend-heading">告警趋势（最近 30 天）</h2>
          <AdminSelect v-if="canViewStatistics" v-model="trendType" class="admin-trend-filter" label="告警趋势类型" hide-label clearable
            :options="[{ value: '', label: '全部类型' }, ...adminAlarmTypes.map(type => type.label)]" />
        </div>
        <EChart v-if="canViewStatistics" class="admin-trend-chart" :option="trendOption" role="img" :aria-label="`最近 30 天${trendType || '全部告警'}按日统计折线图`" />
        <p v-else class="admin-overview-empty">当前账号没有告警查询权限</p>
      </section>
    </main>

  </div>
</template>

<style scoped src="../styles/admin.css"></style>
<style scoped>
.admin-mobile { display: grid; place-items: center; margin-left: auto; padding: 8px; color: var(--admin-muted); border-radius: 50%; }
.admin-mobile:hover { color: #165dff; background: #f2f3f5; }
</style>
