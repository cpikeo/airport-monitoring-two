<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, ChevronUp, PersonStanding, Scan, Video, VideoOff } from 'lucide-vue-next'
import type { AlarmRecord, AuthorizedTarget } from '@/types'
import AlarmThumbnail from './common/AlarmThumbnail.vue'

const props = defineProps<{ target?: AlarmRecord | AuthorizedTarget; manual: boolean }>()
const visible = defineModel<boolean>('visible', { required: true })
defineEmits<{ resume: [] }>()
const failed = ref(false)
const playing = ref(false)
const stream = computed(() => props.target?.cameraStreamUrl?.trim() || import.meta.env.VITE_RADAR_CAMERA_STREAM_URL?.trim())
const label = computed(() => {
  const t = props.target
  if (!t) return ''
  if ('status' in t) return `${t.type}告警 · ${t.time}`
  return t.type === '人员' ? t.name || t.badgeNumber || '授权人员' : t.callSign || t.terminalNumber || '授权车辆'
})
watch([visible, stream, () => props.target?.id], () => {
  failed.value = false
  playing.value = false
})
</script>

<template>
  <section class="tracking-camera" aria-label="雷视摄像头跟踪画面" :data-target-id="target?.id">
    <header>
      <Video :size="17" aria-hidden="true" />
      <strong>雷视跟踪</strong>
      <button v-if="manual" class="resume" type="button" @click="$emit('resume')">恢复自动</button>
      <span v-else class="auto">自动跟踪</span>
      <button type="button" class="toggle" :aria-label="visible ? '隐藏跟踪画面' : '显示跟踪画面'"
        :title="visible ? '隐藏跟踪画面' : '显示跟踪画面'" :aria-expanded="visible" @click="visible = !visible">
        <ChevronDown v-if="visible" :size="18" /><ChevronUp v-else :size="18" />
      </button>
    </header>
    <template v-if="visible">
      <div v-if="target" class="camera-view">
        <video v-if="stream && !failed" :key="target.id" :src="stream" autoplay muted playsinline controls
          aria-label="雷视摄像头实时视频" @playing="playing = true" @pause="playing = false"
          @waiting="playing = false" @ended="playing = false" @error="failed = true" />
        <template v-else>
          <AlarmThumbnail :type="target.type" :snapshot-url="target.snapshotUrl" />
          <Scan class="reticle" :size="48" aria-hidden="true" />
        </template>
        <span v-if="!stream || failed || playing" class="camera-state" :class="{ live: playing && !failed }">
          {{ failed ? '视频连接失败' : stream ? '实时' : '未接入视频' }}
        </span>
        <span v-if="target.type === '人员'" class="person"
          :class="'status' in target ? 'person-alarm-icon' : 'authorized-target-icon'" role="img"
          :aria-label="'status' in target ? '人员告警' : '授权人员'">
          <PersonStanding :size="19" aria-hidden="true" />
        </span>
      </div>
      <div v-else class="empty"><VideoOff :size="24" />暂无可跟踪告警</div>
      <footer v-if="target">
        <strong :title="label">{{ label }}</strong>
        <span v-if="!manual">最新告警</span>
        <span v-else>指定目标</span>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.tracking-camera {
  pointer-events: auto;
  overflow: hidden;
  color: #e8f8ff;
  background: #031c34f2;
  border: 1px solid #1988b6;
  border-radius: 8px;
  box-shadow: 0 6px 18px #0007;
  font-size: 13px;
}
header, footer { display: flex; gap: 8px; align-items: center; padding: 0 11px; }
header { height: 38px; background: linear-gradient(95deg,#0a4971,#072541); }
header > svg { color: #59deff; }
button { border: none; background: transparent; color: #80eaff; cursor: pointer; padding: 0; }
button:hover { color: white; }
.resume, .auto { margin-left: auto; color: #76dcff; font-size: 12px; }
.toggle { display: grid; place-items: center; width: 28px; height: 32px; }
.camera-view, .empty { position: relative; aspect-ratio: 16 / 9; background: #031122; }
video, .camera-view :deep(.alarm-thumbnail) { display: block; width: 100%; height: 100%; border: none; border-radius: 0; }
video { position: absolute; inset: 0; object-fit: contain; }
.camera-view :deep(img) { filter: brightness(.79); }
.camera-state, .person { position: absolute; top: 8px; padding: 3px 7px; font-size: 12px; border-radius: 4px; background: #031526df; pointer-events: none; }
.person { right: 8px; display: flex; padding: 4px; }
.camera-state { left: 8px; }
.live { color: #67ffbf; }
.reticle { position: absolute; inset: 0; margin: auto; color: #73ffcd; filter: drop-shadow(0 1px 4px #003); }
.empty { display: flex; align-items: center; justify-content: center; gap: 9px; color: #a4c6db; }
footer { height: 34px; justify-content: space-between; }
footer strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
footer span { flex: none; color: #9bbfd5; font-size: 12px; }
</style>
