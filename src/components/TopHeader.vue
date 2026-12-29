<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { CalendarDays, CloudSun, House, MapPin, Monitor, Smartphone, UserRound } from 'lucide-vue-next'
import type { DashboardMapMode } from '@/data/airportMapView'
import { has } from '@/runway/client'
import PlatformLogo from './common/PlatformLogo.vue'

defineProps<{ operatorName?: string }>()
const mode = defineModel<DashboardMapMode>('mode', { required: true })
defineEmits<{ fullscreen: []; home: [] }>()
const now = ref(new Date())
const timer = window.setInterval(() => { now.value = new Date() }, 1000)
onBeforeUnmount(() => window.clearInterval(timer))

const dateText = computed(() => new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now.value).replace(/\//g, '-'))
const weekday = computed(() => new Intl.DateTimeFormat('zh-CN', { weekday: 'long' }).format(now.value))
const timeText = computed(() => now.value.toLocaleTimeString('zh-CN', { hour12: false }))
</script>

<template>
  <header class="top-header">
    <div class="brand-block">
      <PlatformLogo :size="48" glow />
      <div><div class="brand-name">保山云瑞机场</div><div class="brand-location"><MapPin :size="16" /> 云南 · 保山市</div></div>
      <span class="header-divider" />
      <CloudSun class="weather-icon" :size="39" />
      <div><div class="weather-main">多云&nbsp; 16~24℃</div><div class="weather-sub">东南风 2级&nbsp; |&nbsp; 能见度 12km</div></div>
    </div>

    <div class="title-wrap">
      <span class="title-wing left"><i /><i /><i /></span>
      <h1>保山机场5G-A防侵入监测平台</h1>
      <span class="title-wing right"><i /><i /><i /></span>
      <div class="title-glow" />
    </div>

    <div class="system-block">
      <div class="datetime"><div><CalendarDays :size="20" /> {{ dateText }}　{{ weekday }}</div><strong>{{ timeText }}</strong></div>
      <span class="header-divider" />
      <div class="operator-chip"><UserRound :size="20" /><span :title="operatorName">{{ operatorName || '值班人员' }}</span></div>
      <a v-if="has('apply') || has('patrol')" class="icon-button" href="#/mobile" target="_blank" rel="opener" title="移动端办理" aria-label="移动端办理"><Smartphone :size="21" /></a>
      <button type="button" class="icon-button" title="切换全屏" aria-label="切换全屏" @click="$emit('fullscreen')"><Monitor :size="23" /></button>
      <button type="button" class="icon-button" title="返回首页" aria-label="返回首页" @click="$emit('home')"><House :size="22" /></button>
    </div>

    <nav class="monitor-nav" aria-label="监测模式">
      <svg class="nav-frame" viewBox="0 0 1920 68" aria-hidden="true">
        <defs>
          <linearGradient id="monitor-frame" x1="0" y1="0" x2="0" y2="1">
            <stop stop-color="#091f3b" />
            <stop offset="1" stop-color="#102e51" stop-opacity=".95" />
          </linearGradient>
        </defs>
        <path d="M0 1H603Q617 1 626 10L675 58Q683 66 695 66H1225Q1237 66 1245 58L1294 10Q1303 1 1317 1H1920"
          fill="url(#monitor-frame)" stroke="#2b7cb0" stroke-width="1.5" />
      </svg>
      <button type="button" :aria-pressed="mode === '3d'" title="三维卫星地图" @click="mode = '3d'">
        <span>
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M12 12 7 7m13 5 5-5M12 20l-5 5m13-5 5 5" />
            <rect x="11" y="11" width="10" height="10" rx="3" />
            <path d="M10 6a4 4 0 1 0-4 4M22 6a4 4 0 1 1 4 4M6 22a4 4 0 1 0 4 4m12 0a4 4 0 1 0 4-4" />
          </svg>
          低空监测
        </span>
      </button>
      <button type="button" :aria-pressed="mode === '2d'" title="二维卫星地图" @click="mode = '2d'">
        <span>
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M7 19 3 26q-1 3 2 3h22q3 0 2-3l-4-7M13 23l2-9h2l2 9m-5-4h4M10 9h12l-2 5h-8zM12 6h8m-4 0V2" />
          </svg>
          地面监测
        </span>
      </button>
    </nav>
  </header>
</template>

<style scoped>
.top-header {
  position: relative;
  z-index: 20;
  display: grid;
  grid-template-columns: 1fr 800px 1fr;
  align-items: center;
  padding: 0 22px;
  white-space: nowrap;
  background: radial-gradient(ellipse 480px 145px at 50% 25%, #1d497b, transparent),
    linear-gradient(#041426, #081e39);
}
.brand-block, .system-block, .brand-location, .datetime > div, .operator-chip, .title-wrap {
  display: flex;
  align-items: center;
}
.brand-block { gap: 17px; }
.brand-name { font-size: 24px; font-weight: 700; letter-spacing: 1px; }
.brand-location, .weather-sub { gap: 6px; margin-top: 4px; font-size: 15px; color: #bdd1e6; }
.header-divider { width: 1px; height: 48px; background: linear-gradient(transparent, #45bcee, transparent); }
.brand-block .header-divider { margin: 0 7px; }
.weather-icon { color: #ffda36; filter: drop-shadow(0 0 5px #ffce282e); }
.weather-main { font-size: 19px; font-weight: 600; }
.title-wrap { position: relative; height: 100%; justify-content: center; gap: 26px; }
.title-wrap h1 {
  margin: 0 0 8px;
  font-size: 40px;
  line-height: 1.2;
  letter-spacing: 2px;
  color: #f7fcff;
  text-shadow: 0 0 5px #6caeff, 0 0 18px #398fffba;
}
.title-glow {
  position: absolute;
  width: 515px;
  bottom: 13px;
  height: 2px;
  background: linear-gradient(90deg, #47aeff, #aaf6ff, #47aeff);
  box-shadow: 0 0 6px 1px #27a7ff, 0 0 16px 2px #2075f9;
}
.title-wing { display: flex; gap: 5px; transform: skewX(28deg); }
.title-wing.right { transform: skewX(-28deg); }
.title-wing i { width: 11px; height: 27px; background: linear-gradient(#1d568e, #56c6ff); box-shadow: 0 0 9px #3596df9e; }
.system-block { justify-content: flex-end; gap: 12px; min-width: 0; }
.datetime { text-align: right; font-variant-numeric: tabular-nums; }
.datetime > div { gap: 10px; font-size: 16px; }
.datetime strong { display: block; margin-top: 4px; font: 700 31px/1.1 Arial, sans-serif; letter-spacing: 1.5px; }
.system-block .header-divider { margin-left: 6px; margin-right: -7px; }
.operator-chip, .icon-button {
  border: 1px solid #327db0;
  background: linear-gradient(#14375b, #0d2a49);
  box-shadow: inset 0 0 6px #347db145, 0 4px 10px #0004;
  border-radius: 24px;
}
.operator-chip { height: 42px; padding: 0 13px; gap: 6px; font-size: 16px; min-width: 0; }
.operator-chip span { overflow: hidden; text-overflow: ellipsis; }
.icon-button { display: grid; place-items: center; flex: none; width: 47px; height: 47px; cursor: pointer; color: inherit; }
.icon-button:hover { background: #13558b; box-shadow: 0 0 12px #199bd794; }
.monitor-nav {
  position: absolute;
  top: 100%;
  inset-inline: 0;
  height: var(--monitor-nav-height);
  display: flex;
  justify-content: center;
  gap: 13px;
  padding-top: 3px;
  pointer-events: none;
}
.nav-frame { position: absolute; top: -1px; width: 100%; left: 0; }
.monitor-nav button {
  position: relative;
  pointer-events: auto;
  cursor: pointer;
  width: 260px;
  height: 51px;
  transform: skewX(-29deg);
  border: 1.5px solid #408bd3;
  border-radius: 9px;
  background: linear-gradient(#0b244b, #0a1f41);
  box-shadow: inset 0 0 12px #2575c839, 0 4px 6px #0007;
  transition: box-shadow .18s, border-color .18s;
}
.monitor-nav span {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 13px;
  transform: skewX(29deg);
  font-size: 22px;
  letter-spacing: 1px;
  font-weight: 600;
}
.monitor-nav span svg { width: 29px; height: 29px; fill: none; stroke: currentColor; stroke-width: 2.3; stroke-linejoin: round; stroke-linecap: round; }
.monitor-nav button:hover { border-color: #73edff; box-shadow: inset 0 0 22px #239feea6; }
.monitor-nav button[aria-pressed="true"] {
  color: white;
  border-color: #79f2ff;
  background: linear-gradient(#438ee0, #2268c3 48%, #469fee 82%, #65d9ff);
  box-shadow: inset 0 0 14px #78efff, 0 0 12px #1999ffb8;
  text-shadow: 0 0 6px #97e5ff;
}
.monitor-nav button[aria-pressed="true"]::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -4px;
  width: 98px;
  height: 6px;
  transform: translateX(-50%);
  background: radial-gradient(ellipse, white 5%, #7eeeff 25%, transparent 70%);
  filter: drop-shadow(0 0 4px #71dfff);
}
</style>
