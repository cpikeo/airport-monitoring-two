<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { computed, nextTick, ref, useId, watch } from 'vue'
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import BadgeRuleTimeline from './BadgeRuleTimeline.vue'
import AdmissionSpatialMap from './AdmissionSpatialMap.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { spatialLabels } from '@/data/admissionSpatial'
import { admissionDraftRule, defaultAdmissionZones, type AdmissionDraft } from '@/services/admissionDraft'
import { badgeRuleError, badgeZoneLabel, describeBadgeRule } from '@/services/badgeAuthorization'
import { temporaryMinutes } from '@/services/deviceRegistry'
import { versionLabel, type SubjectKind } from '@/services/admissionPlans'
import { availablePlans } from '@/services/planRegistry'

const props = defineProps<{ openedAt: number; kind: SubjectKind; warning?: string; permissions: { scheme: boolean; temporary: boolean } }>()
const draft = defineModel<AdmissionDraft>({ required: true })
const showSpatialPreview = defineModel<boolean>('mapPreviewOpen', { required: true })
const zoneLabels = defaultAdmissionZones.map(badgeZoneLabel).join('、')
const choices = computed(() => availablePlans(props.kind))
const planOptions = computed(() => choices.value.map(({ plan, version }) => ({
  value: plan.id + ':' + version.id, label: version.name + ' · ' + versionLabel(version.version),
})))
const pickedPlan = computed(() => draft.value.mode === 'scheme'
  ? choices.value.find(({ plan, version }) => draft.value.planId === plan.id + ':' + version.id)
  : undefined)
const rule = computed(() => draft.value.mode === 'scheme' ? pickedPlan.value?.version.time : admissionDraftRule(draft.value))
const previewId = useId()
const previewToggle = ref<HTMLButtonElement>()
const previewClose = ref<HTMLButtonElement>()
const hasSpatialRules = computed(() => Boolean(pickedPlan.value?.version.rules.length))
const spatialPreviewVisible = computed(() => showSpatialPreview.value && hasSpatialRules.value)
const validationError = ref('')
const modeOptions = computed(() => ([
  { value: 'scheme', label: '方案授权' }, { value: 'temporary', label: '临时授权' },
] as const).filter(item => props.permissions[item.value]))
watch(() => [draft.value.mode, draft.value.planId, draft.value.minutes], () => { validationError.value = '' })
// 临时授权隐藏地图，保留弹窗当前的展开宽度。
watch([hasSpatialRules, () => draft.value.mode], ([available, mode]) => {
  if (!available && mode === 'scheme') showSpatialPreview.value = false
})

async function toggleSpatialPreview() {
  showSpatialPreview.value = !showSpatialPreview.value
  await nextTick()
  if (showSpatialPreview.value) previewClose.value?.focus({ preventScroll: true })
  else previewToggle.value?.focus({ preventScroll: true })
}

function validate() {
  validationError.value = rule.value ? badgeRuleError(rule.value) : '请选择当前已发布的适用方案。'
  return !validationError.value
}
defineExpose({ validate })
</script>

<template>
  <div class="admission-rule-layout" :class="{ 'is-preview-open': spatialPreviewVisible }">
    <div class="admission-rule-controls">
      <div class="badge-form-grid">
        <AdminSelect v-model="draft.mode" class="badge-form-wide" label="授权方式" :options="modeOptions" />
        <AdminSelect v-if="draft.mode === 'scheme'" v-model="draft.planId" class="badge-form-wide" label="选择已发布方案"
          :options="planOptions" :placeholder="planOptions.length ? '请选择方案' : '暂无适用的已发布方案'" />
        <fieldset v-if="draft.mode === 'temporary'" class="badge-hour-picker badge-form-wide">
          <legend>授权时长</legend>
          <button v-for="minutes in temporaryMinutes" :key="minutes" type="button" class="review-secondary" :aria-pressed="draft.minutes === minutes" @click="draft.minutes = minutes">{{ minutes }} 分钟</button>
        </fieldset>
        <label class="badge-form-wide"><span>授权说明（选填）</span><textarea v-model="draft.note" rows="2" maxlength="160" /></label>
      </div>
      <p v-if="validationError" class="alarm-form-error" role="alert">{{ validationError }}</p>
      <div v-if="rule" class="badge-rule-preview">
        <strong>规则预览</strong>
        <div class="spatial-preview-actions">
          <span>{{ zoneLabels }} · {{ badgeRuleError(rule) || describeBadgeRule(rule) }}</span>
          <button v-if="hasSpatialRules" ref="previewToggle" type="button" class="review-secondary spatial-preview-toggle"
            :aria-expanded="showSpatialPreview" :aria-controls="previewId" @click="toggleSpatialPreview">
            {{ showSpatialPreview ? '收起空间规则' : '预览空间规则' }}
            <ChevronLeft v-if="showSpatialPreview" :size="15" aria-hidden="true" />
            <ChevronRight v-else :size="15" aria-hidden="true" />
          </button>
        </div>
        <BadgeRuleTimeline :rule="rule" :preview-at="openedAt" />
        <small v-if="draft.mode === 'temporary'">授权自实际生效时间连续计时，按当前时间预计截止 {{ formatAlarmTimestamp(openedAt + draft.minutes * 60_000) }}。</small>
        <small v-if="pickedPlan && !hasSpatialRules">该方案暂无空间规则。</small>
        <small v-if="warning" class="badge-warning">{{ warning }}</small>
        <small>现场进场须取得塔台许可。</small>
      </div>
    </div>
    <div :id="previewId" class="spatial-preview-track" :inert="!spatialPreviewVisible">
      <Transition name="spatial-preview">
        <section v-if="spatialPreviewVisible && pickedPlan" class="spatial-preview-panel" aria-label="空间规则地图">
          <header class="spatial-preview-header">
            <strong>空间规则地图</strong>
            <button ref="previewClose" type="button" class="alarm-icon-button" aria-label="关闭空间规则地图" @click="toggleSpatialPreview"><X :size="16" aria-hidden="true" /></button>
          </header>
          <AdmissionSpatialMap :rules="pickedPlan.version.rules" dashboard-overview fit-rules />
          <ul>
            <li v-for="item in pickedPlan.version.rules" :key="item.id">{{ spatialLabels[item.kind] }} · {{ item.name }}</li>
          </ul>
        </section>
      </Transition>
    </div>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.badge-form-grid :is(input:not([type='checkbox']), select, textarea) {
  width: 100%; min-width: 0; min-height: 34px; padding: 6px 8px; border: 1px solid transparent; border-radius: 4px;
  background: #f1f3f6; color: var(--admin-ink); font: inherit; font-size: 13px; color-scheme: light;
}
.badge-form-grid textarea { resize: vertical; }
.admission-rule-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 0px;
  column-gap: 0;
  align-items: start;
  min-width: 0;
  transition: grid-template-columns .24s ease, column-gap .24s ease;
}
.admission-rule-layout.is-preview-open {
  grid-template-columns: minmax(0, 1fr) var(--admission-map-width);
  column-gap: var(--admin-review-inset);
}
.admission-rule-controls { display: grid; gap: 13px; min-width: 0; }
.spatial-preview-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.spatial-preview-actions > span { min-width: 0; overflow-wrap: anywhere; }
.spatial-preview-toggle { flex: none; }
.spatial-preview-track { min-width: 0; overflow: hidden; }
.spatial-preview-panel {
  --plan-map-min-height: clamp(200px, 42dvh, 390px);
  width: var(--admission-map-width);
  padding-inline: var(--admin-review-inset) 3px;
  border-inline-start: 1px solid var(--admin-border);
  font-size: 13px;
}
.spatial-preview-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.spatial-preview-header .alarm-icon-button { flex: none; }
.spatial-preview-panel ul { margin: 8px 0 2px; padding-inline-start: 20px; color: var(--admin-muted); }
.spatial-preview-enter-active, .spatial-preview-leave-active { transition: opacity .24s ease; }
.spatial-preview-enter-from, .spatial-preview-leave-to { opacity: 0; }

@media (max-width: 680px) {
  .admission-rule-layout, .admission-rule-layout.is-preview-open { grid-template-columns: minmax(0, 1fr); column-gap: 0; }
  .admission-rule-controls, .spatial-preview-track { grid-area: 1 / 1; }
  .admission-rule-layout.is-preview-open .admission-rule-controls { visibility: hidden; }
  .spatial-preview-panel { width: 100%; padding-inline: 3px; border-inline-start: 0; }
  .spatial-preview-enter-active, .spatial-preview-leave-active { transition: transform .24s ease, opacity .24s ease; }
  .spatial-preview-enter-from, .spatial-preview-leave-to { transform: translateX(100%); }
}

@media (prefers-reduced-motion: reduce) {
  .admission-rule-layout, .spatial-preview-enter-active, .spatial-preview-leave-active { transition: none; }
}
</style>
