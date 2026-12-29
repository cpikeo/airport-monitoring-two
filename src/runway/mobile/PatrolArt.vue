<script setup lang="ts">
defineProps<{ branch: 'create' | 'active' | 'history' }>()
</script>

<template>
  <svg class="branch-art" viewBox="0 0 180 100" aria-hidden="true">
    <defs>
      <linearGradient :id="branch + '-ink'" x2=".8" y2="1">
        <stop stop-color="#9fe5ff" /><stop offset="1" stop-color="currentColor" />
      </linearGradient>
    </defs>
    <g v-if="branch === 'active'" opacity=".85">
      <path fill="#abcee6" d="M60 72V53l43-14 32 11 36 4v18z" />
      <path fill="#709fc7" d="M53 57q39-25 70-12l51 9-1 4-53-8q-24-10-67 7M68 60h100v10H68z"/>
      <path d="M76 56v15m12-17v17m12-19v19m12-18v18m12-16v16m12-14v14m12-14v14m12-14v14" stroke="white" stroke-width="2"/>
      <path d="M117 68V27h9v41zM115 37h13l3-14h-19z" fill="#87acda"/>
      <path d="M114 26h15l-1 6h-13z" fill="#31689a"/><path d="M122 23V11" stroke="#83b8dc"/>
      <path d="m39 12 22 7 16-4q8 0 4 3l-32 8-14-2-5-7 5-1 7 4 7-1z" fill="#99bcdb"/>
      <ellipse cx="54" cy="85" rx="43" ry="3" fill="#5c8faa" opacity=".3"/>
      <path d="M7 80V69l33-5 10-14h24l4 31z" fill="white" stroke="#91abc8"/>
      <path d="m44 64 8-12h8v12zm19 0V52h9l2 12z" fill="#385e84"/>
      <path d="M9 70h66" stroke="#78a9ce" stroke-width="3"/>
      <g v-for="x in [24,65]" :key="x"><circle :cx="x" cy="79" r="8" fill="#14365a"/><circle :cx="x" cy="79" r="4" fill="#8aaac3"/></g>
    </g>
    <g v-else transform="translate(53 10) rotate(6 36 41)">
      <rect v-if="branch === 'history'" x="10" y="-4" width="66" height="79" rx="5" fill="#b7bdff"/>
      <rect width="68" height="81" rx="5" :fill="branch === 'create' ? 'url(#create-ink)' : '#fff'"/>
      <rect x="5" y="5" width="58" height="71" rx="4" fill="#fafdff"/>
      <path v-if="branch === 'create'" d="M20 11V-1h9a5 5 0 1 1 10 0h9v12z" fill="#2ac6ff"/>
      <g v-for="n in 3" :key="n" :transform="'translate(14 '+ (n * 18 + 4) + ')'">
        <circle r="5" fill="#daf5ff"/><path d="m-2 0 2 2 4-5" fill="none" stroke="#62cfd5" stroke-width="2"/>
        <path d="M10 -2h29M10 3h19" stroke="#adc9f6" stroke-width="3"/>
      </g>
      <g v-if="branch === 'create'" transform="translate(87 25) rotate(28)">
        <rect width="12" height="56" rx="5" fill="url(#create-ink)"/>
        <path d="M0 52h12L6 66z" fill="#247dff"/><path d="M1 9h10" stroke="white" stroke-width="2"/>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.branch-art { position: absolute; width: 33%; top: 50%; right: 6%; transform: translateY(-50%); color: #1585ff; pointer-events: none; }
</style>
