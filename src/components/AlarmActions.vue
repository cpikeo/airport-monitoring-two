<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Video } from 'lucide-vue-next'
import { temporaryMinutes } from '@/services/deviceRegistry'
import type { AlarmAction, AlarmAuthorizationOptions, AlarmRecord, AuthorizedTarget } from '@/types'
import { falseAlarmReasons } from '@/data/alarmManagement'

const props = withDefaults(defineProps<{
  target: AlarmRecord | AuthorizedTarget; tracking: boolean; light?: boolean; authorizationOptions?: AlarmAuthorizationOptions; allowDisposition?: boolean; revocationPermitId?: string
}>(), { allowDisposition: true })
const emit = defineEmits<{ track: []; action: [action: AlarmAction]; revoke: [id: string, permitId: string] }>()

const authorizing = ref(false)
const pending = ref<AlarmAction | { type: 'revoke'; permitId: string }>()
const reason = ref('')
const note = ref('')
const alarm = computed(() => 'status' in props.target ? props.target : undefined)
const canAuthorize = computed(() => Boolean(props.authorizationOptions?.temporary || props.authorizationOptions?.plans?.length))
const pendingPlan = computed(() => {
  const action = pending.value
  if (action?.type !== 'authorize-plan') return
  return props.authorizationOptions?.plans?.find(plan => plan.id === action.planId && plan.versionId === action.versionId)
})
const confirmation = computed(() => {
  const action = pending.value
  if (!action) return ''
  if (action.type === 'authorize') return `确认授权该${props.target.type} ${action.minutes} 分钟？`
  if (action.type === 'authorize-plan') return `确认使用「${pendingPlan.value?.name ?? ''}」授权？授权按方案的时段和空间规则生效。`
  if (action.type === 'revoke') return `确认取消该${props.target.type}的选定准入授权？失去当前区域的准入权限后将触发告警。`
  return action.type === 'false-alarm' ? '确认将这条告警标记为误报？' : '确认这条告警已处置？'
})

watch(() => props.revocationPermitId, () => {
  if (pending.value?.type === 'revoke') pending.value = undefined
})
watch(canAuthorize, (allowed) => {
  if (!allowed && authorizing.value) {
    authorizing.value = false
    pending.value = undefined
  }
})
watch(pendingPlan, (plan) => {
  if (!plan && pending.value?.type === 'authorize-plan') pending.value = undefined
})
watch(() => props.authorizationOptions?.temporary, (allowed) => {
  if (!allowed && pending.value?.type === 'authorize') pending.value = undefined
})

function toggleAuthorization() {
  pending.value = undefined
  authorizing.value = !authorizing.value
}

function requestDisposition(type: 'false-alarm' | 'resolve' | 'revoke') {
  authorizing.value = false
  if (type === 'revoke') {
    if (props.revocationPermitId) pending.value = { type, permitId: props.revocationPermitId }
  } else {
    reason.value = ''
    note.value = ''
    pending.value = { type }
  }
}

function confirm() {
  if (!pending.value) return
  const action = pending.value
  if (action.type === 'false-alarm' && !falseAlarmReasons.includes(reason.value)) return
  if (action.type === 'false-alarm' || action.type === 'resolve') {
    if (!props.allowDisposition || alarm.value?.status !== '未处置') return
    action.note = note.value.trim()
    if (action.type === 'false-alarm') action.reason = reason.value
  }
  pending.value = undefined
  if (action.type === 'revoke') emit('revoke', props.target.id, action.permitId)
  else emit('action', action)
}
</script>

<template>
  <div class="alarm-actions" :class="{ 'is-light': light }">
    <div class="action-buttons">
      <button type="button" :aria-pressed="tracking" @click="emit('track')">
        <Video :size="15" aria-hidden="true" />{{ tracking ? '结束跟踪' : '跟踪' }}
      </button>
      <template v-if="alarm?.status === '未处置'">
        <button v-if="canAuthorize" type="button" :aria-expanded="authorizing" @click="toggleAuthorization">授权</button>
        <template v-if="allowDisposition">
          <button type="button" @click="requestDisposition('false-alarm')">误报</button>
          <button type="button" @click="requestDisposition('resolve')">已处置</button>
        </template>
      </template>
      <button v-else-if="!alarm && revocationPermitId" type="button" @click="requestDisposition('revoke')">取消授权</button>
    </div>

    <Transition name="alarm-fold">
      <div v-if="authorizing" class="action-fold">
        <section class="action-fold-content" aria-label="授权表单">
          <div v-if="authorizationOptions?.temporary" class="authorization-options">
            <span>临时授权</span>
            <div class="duration-grid">
              <button
                v-for="minutes in temporaryMinutes" :key="minutes" type="button"
                :aria-pressed="pending?.type === 'authorize' && pending.minutes === minutes"
                @click="pending = { type: 'authorize', minutes }"
              >{{ minutes }} 分钟</button>
            </div>
          </div>
          <div v-if="authorizationOptions?.plans" class="authorization-options">
            <span>方案授权</span>
            <div v-if="authorizationOptions.plans.length" class="duration-grid plan-grid">
              <button
                v-for="plan in authorizationOptions.plans" :key="plan.versionId" type="button"
                :aria-pressed="pendingPlan?.id === plan.id && pendingPlan.versionId === plan.versionId"
                @click="pending = { type: 'authorize-plan', planId: plan.id, versionId: plan.versionId }"
              >{{ plan.name }}</button>
            </div>
            <p v-else class="plan-empty">暂无可用的已发布方案</p>
          </div>
        </section>
      </div>
    </Transition>

    <div v-if="pending" class="action-confirm" role="group" aria-label="二次确认">
      <p>{{ confirmation }}</p>
      <template v-if="pending.type === 'false-alarm' || pending.type === 'resolve'">
        <label v-if="pending.type === 'false-alarm'">误报原因 <em>*</em>
          <select v-model="reason" required>
            <option disabled value="">请选择误报原因</option>
            <option v-for="item in falseAlarmReasons" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <label>{{ pending.type === 'false-alarm' ? '补充说明' : '处置说明（选填）' }}
          <textarea v-model="note" rows="3" maxlength="500"
            :placeholder="pending.type === 'false-alarm' ? '请输入补充说明' : '请输入告警处置情况'" />
          <small>{{ note.length }}/500</small>
        </label>
      </template>
      <div class="confirmation-buttons">
        <button type="button" @click="pending = undefined">取消</button>
        <button type="button" class="confirm-button" :disabled="pending.type === 'false-alarm' && !reason" @click="confirm">
          {{ pending.type === 'revoke' ? '确认取消授权' : pending.type === 'authorize' || pending.type === 'authorize-plan' ? '确认授权' : pending.type === 'false-alarm' ? '确认误报' : '确认已处置' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.alarm-actions { display: grid; gap: 8px; margin-top: 10px; padding-top: 9px; border-top: 1px solid #246283; }
.action-buttons { display: flex; flex-wrap: wrap; gap: 6px; }
.alarm-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 28px;
  padding: 3px 7px;
  border: 1px solid #387da4;
  border-radius: 5px;
  background: #0d304c;
  color: #e6f5ff;
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}
.alarm-actions button:hover, .alarm-actions button[aria-expanded="true"], .alarm-actions button[aria-pressed="true"] { background: #155781; border-color: #67cfea; }
.action-fold { display: grid; grid-template-rows: 1fr; }
.action-fold-content { min-height: 0; overflow: hidden; }
.alarm-fold-enter-active, .alarm-fold-leave-active { transition: grid-template-rows .22s ease, opacity .18s ease; }
.alarm-fold-enter-from, .alarm-fold-leave-to { grid-template-rows: 0fr; opacity: 0; }
.action-confirm label { display: block; margin: 8px 0; font-size: 13px; }
.action-confirm em { color: #ff7474; font-style: normal; }
.action-confirm select, .action-confirm textarea {
  display: block;
  width: 100%;
  margin-top: 5px;
  border: 1px solid #387da4;
  border-radius: 5px;
  background: #051e36;
  color: #e6f5ff;
  color-scheme: dark;
  font: inherit;
  padding: 7px;
  resize: none;
}
.action-confirm textarea::placeholder, .action-confirm small { color: #94b8cf; }
.action-confirm small { display: block; text-align: right; margin-top: 2px; }
.action-confirm button:disabled { cursor: not-allowed; opacity: .5; }
.authorization-options, .action-confirm { padding: 8px; border: 1px solid #2e6483; border-radius: 6px; background: #0b2941; }
.authorization-options + .authorization-options { margin-top: 8px; }
.authorization-options > span { color: #c2dfec; font-size: 13px; }
.duration-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; margin-top: 6px; }
.duration-grid button { padding-inline: 1px; font-size: 11px; }
.plan-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.plan-grid button { padding: 4px 6px; white-space: normal; overflow-wrap: anywhere; }
.authorization-options .plan-empty { margin: 6px 0 0; font-size: 12px; }
.action-confirm p { margin: 0 0 6px; font-size: 13px; }
.confirmation-buttons { display: flex; justify-content: flex-end; gap: 6px; }
.alarm-actions .confirm-button { background: #126081; border-color: #50c2e0; }
.alarm-actions.is-light { border-color: #dce6f3; }
.alarm-actions.is-light button { min-height: 34px; padding-inline: 10px; border-color: #cbdcf3; background: #f4f8ff; color: #1c4d97; }
.alarm-actions.is-light button:hover,
.alarm-actions.is-light button[aria-expanded="true"],
.alarm-actions.is-light button[aria-pressed="true"] { border-color: #87b3fa; background: #e7f0ff; }
.alarm-actions.is-light .authorization-options, .alarm-actions.is-light .action-confirm { border-color: #d4e1f4; background: #f4f8ff; }
.alarm-actions.is-light .authorization-options > span { color: #526784; }
.alarm-actions.is-light .confirm-button { border-color: #256df2; background: #256df2; color: #fff; }
.alarm-actions.is-light .confirm-button:hover { border-color: #1557d5; background: #1557d5; }
@media (prefers-reduced-motion: reduce) {
  .alarm-fold-enter-active, .alarm-fold-leave-active { transition: none; }
}
</style>
