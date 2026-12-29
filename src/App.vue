<script setup lang="ts">
import { computed, defineAsyncComponent, effectScope, onBeforeUnmount, onMounted, ref, shallowRef, watch, type EffectScope } from 'vue'
import LoginView from '@/views/LoginView.vue'
import HomeView from '@/views/HomeView.vue'
import DashboardView from '@/views/DashboardView.vue'
import { closeSession, resolveSession, type AuthUser } from '@/services/authService'
import { airportAccount, airportState, airportStorageKey, readAirport } from '@/services/airportStore'
import { directoryPermissions, sessionDuration } from '@/services/directoryRegistry'
import { useRealtime, type AlarmFeed, type RealtimeState } from '@/composables/useRealtime'
import { badgePermissions, createBadgeRegistry } from '@/services/badgeRegistry'
import { createTerminalRegistry } from '@/services/terminalRegistry'
import { createVehicleRegistry, vehiclePermissions } from '@/services/vehicleRegistry'
import { departmentPermissions } from '@/services/departmentRegistry'
import { hasPermission, rolePermissions } from '@/services/systemRoles'
import { canViewSystemLogs } from '@/services/systemLogRegistry'
import { addAdmissionExamples } from '@/services/planRegistry'
import { api, connect, disconnect } from './runway/client'
const MobileView=defineAsyncComponent(()=>import('./runway/MobileView.vue'))

const AdminView = defineAsyncComponent(() => import('@/views/AdminView.vue'))

const platformRoutes = ['/mobile','/admin/runway','/admin/inspections','/home', '/dashboard', '/admin', '/admin/alarms', '/admin/badges', '/admin/terminals', '/admin/vehicles', '/admin/plans', '/admin/personnel', '/admin/users', '/admin/departments', '/admin/roles', '/admin/permissions', '/admin/logs'] as const
type PlatformRoute = typeof platformRoutes[number]

interface AuthSession {
  user: AuthUser
  expiresAt: number
}

const SESSION_KEY = 'baoshan-airport-auth-session'

function readSession(): AuthSession | undefined {
  try {
    readAirport()
    const parsed = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null') as AuthSession | null
    const user = parsed?.user && resolveSession(parsed.user)
    if (!parsed || !user || parsed.expiresAt <= Date.now()) {
      sessionStorage.removeItem(SESSION_KEY)
      return undefined
    }
    return { ...parsed, user }
  } catch {
    sessionStorage.removeItem(SESSION_KEY)
    return undefined
  }
}

const session = ref<AuthSession | undefined>(readSession())
const route = ref(window.location.hash.slice(1))
// 同源新标签继承当前会话后立即断开对原窗口的引用。
if (route.value === '/mobile' && window.opener) window.opener = null
const routePath = computed(() => route.value.split('?')[0])
const routeQuery = computed(() => new URLSearchParams(route.value.split('?')[1]))
const recordId = computed(() => routeQuery.value.get('id') ?? undefined)
const showHome = computed(() => Boolean(session.value) && routePath.value === '/home')
const showDashboard = computed(() => Boolean(session.value) && routePath.value === '/dashboard')
const adminPage = computed(() => {
  if (routePath.value === '/admin/runway') return 'runway'
  if (routePath.value === '/admin/inspections') return 'inspections'
  if (routePath.value === '/admin/plans') return 'plans'
  if (routePath.value === '/admin/terminals') return 'terminals'
  if (routePath.value === '/admin/vehicles') return 'vehicles'
  if (routePath.value === '/admin/badges') return 'badges'
  if (routePath.value === '/admin/alarms') return 'alarms'
  if (routePath.value === '/admin/personnel') return 'personnel'
  if (routePath.value === '/admin/users') return 'users'
  if (routePath.value === '/admin/departments') return 'departments'
  if (routePath.value === '/admin/roles') return 'roles'
  if (routePath.value === '/admin/permissions') return 'permissions'
  if (routePath.value === '/admin/logs') return 'logs'
  if (routePath.value === '/admin') return 'overview'
})
const registries = computed(() => {
  const user = session.value?.user
  if (!user) return
  const badge = createBadgeRegistry(user)
  return { badge, terminal: createTerminalRegistry(user), vehicle: createVehicleRegistry(user) }
})
const realtime = shallowRef<RealtimeState>()
let realtimeScope: EffectScope | undefined

watch(session, async auth => {
  realtimeScope?.stop()
  realtimeScope = undefined
  realtime.value = undefined
  const data = registries.value
  if (auth && data) {
    connect(auth.user.account === airportAccount)
    try { addAdmissionExamples() } catch (error) { console.warn('授权方案示例初始化失败', error) }
    const scope = realtimeScope = effectScope(true)
    let feed: AlarmFeed | undefined
    if (canOpen('/dashboard', auth.user) || canOpen('/admin/alarms', auth.user)) {
      try { feed = await api<AlarmFeed>('alarm-feed') }
      catch (error) { console.warn('告警同步暂不可用，将自动重试', error) }
    }
    if (scope.active) realtime.value = scope.run(() => useRealtime(data.badge, data.terminal, auth.user, feed))
  }
}, { immediate: true, flush: 'sync' })

function replaceRoute(path: '/login' | PlatformRoute) {
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${path}`)
  route.value = path
}

function navigateRoute(path: PlatformRoute) {
  window.location.hash = path
}

function canOpen(path: string, user: AuthUser) {
  if(path==='/admin/runway')return hasPermission(user.roles,'runway-view')
  if(path==='/admin/inspections')return hasPermission(user.roles,'runway-inspections')
  const permissions = directoryPermissions(user.roles)
  if (path === '/admin/personnel') return permissions.people
  if (path === '/admin/users') return permissions.users
  if (path === '/admin/departments') return departmentPermissions(user.roles).view
  if (path === '/admin/roles') return rolePermissions(user.roles).view
  if (path === '/admin/permissions') return hasPermission(user.roles, 'permission-viewer')
  if (path === '/admin/logs') return canViewSystemLogs(user.roles)
  if (path === '/admin/badges') return badgePermissions(user.roles).view
  if (path === '/admin/plans') return hasPermission(user.roles, 'plan-viewer')
  if (path === '/admin/terminals') return hasPermission(user.roles, 'terminal-viewer')
  if (path === '/admin/vehicles') return vehiclePermissions(user.roles).view
  if (path === '/admin/alarms') return hasPermission(user.roles, 'alarm-viewer')
  if (path === '/dashboard') return hasPermission(user.roles, 'monitor-viewer')
  return true
}

function syncRoute() {
  const requested = window.location.hash.slice(1)
  if (!session.value) {
    if(requested==='/mobile'){route.value=requested;connect(false);return}
    if (requested !== '/login') replaceRoute('/login')
    else route.value = requested
    return
  }
  const path = requested.split('?')[0]
  if (platformRoutes.some(item => item === path) && canOpen(path, session.value.user)) route.value = requested
  else replaceRoute('/home')
}

function handleAuthenticated(user: AuthUser) {
  const nextSession = { user, expiresAt: Date.now() + sessionDuration }
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(nextSession))
  session.value = nextSession
  replaceRoute(window.innerWidth<=640?'/mobile':'/home')
}

function clearSession() {
  disconnect()
  sessionStorage.removeItem(SESSION_KEY)
  session.value = undefined
  replaceRoute('/login')
}

function handleLogout() {
  const user = session.value?.user
  clearSession()
  if (user) try { closeSession(user) } catch { /* 本机登录状态已结束。 */ }
}

function syncSession() {
  const current = session.value
  if (!current) return
  const user = current.expiresAt > Date.now() && resolveSession(current.user)
  if (!user) clearSession()
  else if (JSON.stringify(user) !== JSON.stringify(current.user)) {
    session.value = { ...current, user }
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session.value))
    syncRoute()
  }
}
watch(airportState, syncSession)

syncRoute()

function confirmPageLeave(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = true // 兼容仍依赖 returnValue 的浏览器
}

watch(
  () => showDashboard.value || Boolean(session.value && adminPage.value),
  (enabled, _, onCleanup) => {
    if (!enabled) return
    window.addEventListener('beforeunload', confirmPageLeave)
    onCleanup(() => window.removeEventListener('beforeunload', confirmPageLeave))
  },
  { immediate: true },
)

function syncDeviceStorage(event: StorageEvent) {
  if (event.key === airportStorageKey || event.key === null) {
    try { readAirport() } catch { clearSession() }
  }
  registries.value?.badge.syncStorage(event)
  registries.value?.terminal.syncStorage(event)
}

let sessionTimer: number
onMounted(() => {
  window.addEventListener('hashchange', syncRoute)
  window.addEventListener('storage', syncDeviceStorage)
  sessionTimer = window.setInterval(() => {
    syncSession()
  }, 1000)
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', syncRoute)
  window.removeEventListener('storage', syncDeviceStorage)
  realtimeScope?.stop()
  window.clearInterval(sessionTimer)
})
</script>

<template>
  <Transition name="route-fade" mode="out-in">
    <MobileView v-if="routePath==='/mobile'" :platform="!!session" @logout="handleLogout" />
    <HomeView v-else-if="showHome && session && realtime" key="home" :user="session.user" :statistics="realtime.statistics.value" :can-open-dashboard="canOpen('/dashboard', session.user)" @open-dashboard="navigateRoute('/dashboard')" @open-admin="navigateRoute('/admin')" @logout="handleLogout" />
    <DashboardView v-else-if="showDashboard && session && realtime" key="dashboard" :user="session.user" :realtime="realtime" @home="navigateRoute('/home')" />
    <AdminView v-else-if="adminPage && session && registries && realtime" key="admin" :user="session.user" :realtime="realtime" :page="adminPage"
      :record-id="recordId" :terminal-authorize="routeQuery.get('action') === 'authorize'" :review-id="routeQuery.get('review') ?? undefined"
      :role-filter="routeQuery.get('role') ?? undefined"
      :badge-registry="registries.badge" :terminal-registry="registries.terminal" :vehicle-registry="registries.vehicle"
      @home="navigateRoute('/home')" @logout="handleLogout" />
    <div v-else-if="session && !realtime" role="status">正在同步平台数据…</div>
    <LoginView v-else key="login" @authenticated="handleAuthenticated" />
  </Transition>
</template>

<style>
.route-fade-enter-active, .route-fade-leave-active { transition: opacity .24s ease; }
.route-fade-enter-from, .route-fade-leave-to { opacity: 0; }
</style>
