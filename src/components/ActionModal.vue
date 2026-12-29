<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CheckCircle2, CircleDot, Radar as Drone, Pause, Play, RadioTower, ShieldAlert, X } from 'lucide-vue-next'
import type { AlarmRecord } from '@/types'

const props = defineProps<{ open: boolean; kind: 'video' | 'detail' | 'record'; alarm: AlarmRecord }>()
defineEmits<{ close: []; confirm: [] }>()

const title = computed(() => props.kind === 'video' ? '视频联动' : props.kind === 'detail' ? '告警处置详情' : '事件处置记录')
const playing = ref(true)
watch(() => props.open, (open) => { if (open) playing.value = true })
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-fade">
      <div v-if="open" class="modal-mask" @click.self="$emit('close')">
        <section class="action-modal" role="dialog" aria-modal="true" :aria-label="title">
          <header><div><CircleDot :size="18" />{{ title }}</div><button aria-label="关闭" @click="$emit('close')"><X :size="20" /></button></header>
          <div v-if="kind === 'video'" class="video-simulation" :class="{ paused: !playing }">
            <div class="video-noise" /><div class="video-reticle"><i /><i /><Drone :size="42" /></div>
            <div class="video-osd"><span><CircleDot :size="12" /> LIVE · CAM-27</span><span>{{ alarm.coordinates[1].toFixed(5) }}, {{ alarm.coordinates[0].toFixed(5) }}</span></div>
            <button class="video-play" :title="playing ? '暂停实时视频' : '继续实时视频'" @click="playing = !playing"><Pause v-if="playing" fill="currentColor" /><Play v-else fill="currentColor" /></button>
          </div>
          <div v-else-if="kind === 'detail'" class="modal-detail">
            <div class="modal-alert-icon" :data-severity="alarm.severity"><ShieldAlert :size="42" /></div>
            <h3>{{ alarm.type }}入侵 <span class="severity" :data-severity="alarm.severity">{{ alarm.severity }}</span></h3>
            <p>{{ alarm.summary }}，识别置信度 {{ alarm.confidence }}%。感知来源：{{ alarm.source }}。</p>
            <div class="advice-box"><RadioTower :size="20" /><span><b>智能处置建议</b>{{ alarm.advice }}</span></div>
          </div>
          <div v-else class="record-timeline">
            <div><CheckCircle2 /><span><b>{{ alarm.time }}</b> 多源感知发现目标，自动生成告警</span></div>
            <div><CheckCircle2 /><span><b>+ 00:03</b> 视频AI复核完成，置信度 {{ alarm.confidence }}%</span></div>
            <div v-if="alarm.status === '已处置'"><CheckCircle2 /><span><b>已处置</b> 处置已完成</span></div>
            <div v-else class="active"><CircleDot /><span><b>未处置</b> 等待值班人员处置</span></div>
          </div>
          <footer><span>告警时间 {{ alarm.time }}</span><button @click="$emit('confirm')">确认并关闭</button></footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
