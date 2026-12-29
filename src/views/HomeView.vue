<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  Bell,
  Bird,
  CarFront,
  Check,
  ChevronDown,
  ChevronRight,
  Layers3,
  LogOut,
  MonitorCog,
  PersonStanding,
  Plane,
  Settings,
  ShieldCheck,
  Siren,
  Target,
  TriangleAlert,
  UserRound,
} from 'lucide-vue-next'
import type { AuthUser } from '@/services/authService'
import type { AlarmStatistics } from '@/data/alarmStatistics'
import { hasPermission } from '@/services/systemRoles'
import DroneIcon from '@/components/common/DroneIcon.vue'
import PlatformLogo from '@/components/common/PlatformLogo.vue'
import airportHero from '@/assets/home-airport-night.jpg'
import personImage from '@/assets/alarm-person.jpg'
import vehicleImage from '@/assets/alarm-vehicle.jpg'
import birdImage from '@/assets/alarm-bird.jpg'
import droneImage from '@/assets/alarm-drone.jpg'

const props = defineProps<{ user: AuthUser; canOpenDashboard: boolean; statistics: AlarmStatistics }>()
const emit = defineEmits<{ openDashboard: []; openAdmin: []; logout: [] }>()

const DESIGN_WIDTH = 1920
const DESIGN_HEIGHT = 1080
const scale = ref(1)
const userMenuOpen = ref(false)
const accountButton = ref<HTMLButtonElement>()
const toast = ref('')
let toastTimer: number | undefined

const categories = [
  { type: '人员', title: '人员侵入预警', icon: PersonStanding, image: personImage },
  { type: '车辆', title: '车辆侵入预警', icon: CarFront, image: vehicleImage },
  { type: '鸟群', title: '鸟群侵入预警', icon: Bird, image: birdImage },
  { type: '无人机', title: '无人机侵入预警', icon: DroneIcon, image: droneImage },
] as const

const metrics = [
  { key: 'total', label: '今日预警总数', icon: Siren },
  { key: 'resolved', label: '今日已处置', icon: Check },
  { key: 'falseAlarms', label: '今日误报', icon: TriangleAlert },
] as const

const canViewStatistics = computed(() => props.canOpenDashboard || hasPermission(props.user.roles, 'alarm-viewer'))

const canvasStyle = computed(() => ({
  '--home-scale': scale.value,
  '--home-hero': `url(${airportHero})`,
}))

function resize() {
  scale.value = Math.min(window.innerWidth / DESIGN_WIDTH, window.innerHeight / DESIGN_HEIGHT)
}

function notify(message: string) {
  toast.value = message
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { toast.value = '' }, 2400)
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && userMenuOpen.value) {
    userMenuOpen.value = false
    accountButton.value?.focus()
  }
}

onMounted(() => {
  resize()
  window.addEventListener('resize', resize)
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', resize)
  window.removeEventListener('keydown', handleKeydown)
  window.clearTimeout(toastTimer)
})
</script>

<template>
  <main class="home-viewport">
    <div class="home-canvas" :style="canvasStyle">
      <div class="airport-backdrop" aria-hidden="true" />

      <header class="home-header">
        <div class="home-brand">
          <PlatformLogo :size="58" glow />
          <div>
            <strong>保山机场 5G-A 防侵入监测平台</strong>
            <span lang="en">BAOSHAN AIRPORT 5G-A INTRUSION MONITORING PLATFORM</span>
          </div>
        </div>
        <div class="home-account">
          <a v-if="hasPermission(user.roles,'runway-apply')||hasPermission(user.roles,'runway-patrol')" href="#/mobile" target="_blank" rel="opener" style="color:#cef5ff;font-size:18px;text-decoration:none;display:flex;align-items:center;gap:7px"><Plane :size="20"/>跑道业务</a>
          <button class="notice-button" type="button" title="系统通知" aria-label="查看系统通知" @click="notify('暂无新的系统通知')">
            <Bell :size="34" aria-hidden="true" />
          </button>
          <div class="account-menu-wrap">
            <button
              ref="accountButton"
              class="account-trigger"
              type="button"
              :aria-expanded="userMenuOpen"
              :aria-controls="userMenuOpen ? 'home-account-menu' : undefined"
              @click="userMenuOpen = !userMenuOpen"
            >
              <span class="account-avatar"><UserRound :size="27" fill="currentColor" aria-hidden="true" /></span>
              <b>{{ props.user.name || props.user.account }}</b>
              <ChevronDown :size="20" aria-hidden="true" />
            </button>
            <Transition name="home-fade">
              <div v-if="userMenuOpen" id="home-account-menu" class="account-menu">
                <div><ShieldCheck :size="19" aria-hidden="true" />{{ props.user.name || props.user.account }}</div>
                <button type="button" @click="emit('logout')"><LogOut :size="18" aria-hidden="true" />退出登录</button>
              </div>
            </Transition>
          </div>
        </div>
      </header>

      <div class="home-content">
        <section class="home-welcome">
          <p>欢迎使用</p>
          <h1>保山机场5G-A 防侵入监测平台</h1>
          <ul aria-label="平台能力">
            <li>全域感知</li>
            <li>智能预警</li>
            <li>快速处置</li>
            <li>保障飞行安全</li>
          </ul>
        </section>

        <nav class="home-modules" aria-label="平台功能入口">
          <button class="module-card warning-module" type="button" :aria-disabled="!canOpenDashboard" @click="canOpenDashboard ? emit('openDashboard') : notify('当前账号没有监测预警中心访问权限')">
            <span class="module-art" aria-hidden="true" />
            <span class="module-inner">
              <Target class="module-icon" :size="96" aria-hidden="true" />
              <span class="module-copy">
                <strong>监测预警中心 <ChevronRight :size="32" aria-hidden="true" /></strong>
                <small>实时监测 · 智能处置 · 事件研判</small>
              </span>
            </span>
          </button>
          <button class="module-card admin-module" type="button" @click="emit('openAdmin')">
            <Settings class="module-art" :size="132" aria-hidden="true" />
            <span class="module-inner">
              <MonitorCog class="module-icon" :size="96" aria-hidden="true" />
              <span class="module-copy">
                <strong>管理后台系统 <ChevronRight :size="32" aria-hidden="true" /></strong>
                <small>设备管理 · 规则配置 · 用户权限</small>
              </span>
            </span>
          </button>
        </nav>

        <dl v-if="canViewStatistics" class="home-summary" aria-label="今日预警总览">
          <div v-for="metric in metrics" :key="metric.key" class="summary-metric" :data-metric="metric.key">
            <span class="summary-icon" aria-hidden="true"><component :is="metric.icon" :size="57" :stroke-width="2.5" /></span>
            <div>
              <dt>{{ metric.label }}</dt>
              <dd><strong>{{ statistics.total[metric.key] }}</strong><span>起</span></dd>
            </div>
          </div>
        </dl>

        <section v-if="canViewStatistics" class="category-section" aria-labelledby="category-heading">
          <h2 id="category-heading"><Layers3 :size="33" aria-hidden="true" />分类型今日预警统计</h2>
          <div class="category-grid">
            <article v-for="category in categories" :key="category.type" class="category-card">
              <div class="category-heading">
                <div class="category-visual" aria-hidden="true">
                  <img :src="category.image" alt="" />
                  <span class="category-reticle" />
                </div>
                <component :is="category.icon" :size="60" class="category-icon" aria-hidden="true" />
                <h3>{{ category.title }}</h3>
              </div>
              <dl class="category-metrics">
                <div v-for="metric in metrics" :key="metric.key" :data-metric="metric.key">
                  <dt>{{ metric.label }}</dt>
                  <dd><strong>{{ statistics.byType[category.type][metric.key] }}</strong><span>起</span></dd>
                </div>
              </dl>
            </article>
          </div>
        </section>
      </div>

      <Transition name="home-fade">
        <div v-if="toast" class="home-toast" role="status"><Bell :size="19" aria-hidden="true" />{{ toast }}</div>
      </Transition>
    </div>
  </main>
</template>

<style scoped src="../styles/home.css"></style>
