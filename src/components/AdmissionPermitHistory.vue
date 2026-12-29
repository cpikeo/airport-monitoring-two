<script setup lang="ts" generic="Permit extends AdmissionPermit">
import { computed, ref } from 'vue'
import { durationLabel } from '@/services/deviceRegistry'
import { CalendarClock, CalendarDays, Timer } from 'lucide-vue-next'
import DeviceDetailCard from './DeviceDetailCard.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { policyLabel, versionLabel } from '@/services/admissionPlans'
import {
  badgePermitEnd, badgePermitStatus, badgePermitZoneLabel, badgeSchemeLabels,
  type AdmissionPermit,
} from '@/services/badgeAuthorization'

const props = defineProps<{
  context: string
  permits: readonly Permit[]

  now: number
  canAuthorize: boolean
  subjectFields: (permit: Permit) => string[][]
  activeStartsAt: (permit: Permit) => number | undefined
}>()
defineEmits<{ revoke: [permitId: string]; retry: [permitId: string] }>()

const icons = { dated: CalendarDays, recurring: CalendarClock, temporary: Timer }
const expandedId = ref<string>()
const records = computed(() => props.permits.map(permit => {
  const end = badgePermitEnd(permit)
  return {
    permit,
    status: badgePermitStatus(permit, props.now),
    canRevoke: props.canAuthorize && !permit.revoked && (end ?? Infinity) > props.now,
    fields: summaryFields(permit, end),
  }
}))

function shortDate(date: string, includeYear: boolean) {
  const [year, month, day] = date.split('-').map(Number)
  return (includeYear ? year + '年' : '') + month + '月' + day + '日'
}

function minuteTimestamp(at?: number) {
  return formatAlarmTimestamp(at).slice(0, 16)
}

function summaryFields(permit: AdmissionPermit, end?: number) {
  const { rule, operator } = permit
  if (rule.scheme === 'temporary') {
    return [
      ['授权时长', durationLabel(rule.hours)], ['授权人员', operator],
      ['生效时间', minuteTimestamp(permit.policy ? permit.policy.syncedAt : permit.grantedAt)], ['失效时间', permit.policy && !permit.policy.syncedAt ? '待同步' : minuteTimestamp(end)],
    ]
  }
  const dailyWindow = rule.dailyStart + '—' + rule.dailyEnd
  if (rule.scheme === 'recurring') {
    const fields = [
      ['每日准入时段', dailyWindow], ['授权期限', '长期有效'],
      ['授权人员', operator],
    ]

    return fields
  }
  const differentYears = rule.startDate.slice(0, 4) !== rule.endDate.slice(0, 4)
  return [
    ['授权日期', shortDate(rule.startDate, differentYears) + '—' + shortDate(rule.endDate, differentYears)],
    ['每日准入时段', dailyWindow],
  ]
}

function detailFields(permit: Permit) {
  const { rule, revoked } = permit
  const fields = [
    ...props.subjectFields(permit), ['授权区域', badgePermitZoneLabel(permit)],
    ['授权方式', policyLabel(permit)], ['时间规则', badgeSchemeLabels[rule.scheme]], ['授权人员', permit.operator],
    ['授权时间', formatAlarmTimestamp(permit.grantedAt)], ['授权说明', permit.note],
  ]
  if (rule.scheme === 'dated') fields.push(['开始日期', rule.startDate], ['结束日期', rule.endDate])
  if (rule.scheme === 'temporary') {
    fields.push(['授权时长', durationLabel(rule.hours)], ['生效时间', formatAlarmTimestamp(permit.policy ? permit.policy.syncedAt : permit.grantedAt)])
  } else {
    fields.push(['每日准入时段', rule.dailyStart + '—' + rule.dailyEnd])

    const startsAt = props.activeStartsAt(permit)
    if (startsAt !== undefined) fields.push(['本时段生效时间', formatAlarmTimestamp(startsAt)])
  }
  const end = badgePermitEnd(permit)
  if (permit.policy) {
    const plan = permit.policy.plan
    fields.push(['授权方案', plan?.name ?? '—'], ['方案版本', plan ? versionLabel(plan.version) : '—'],
      ['空间限制', permit.policy.rules.map(item => item.name).join('、') || '—'], ['同步状态', permit.policy.sync])
    if (permit.policy.syncError) fields.push(['同步异常', permit.policy.syncError])
    if (permit.policy.revokeSyncError) fields.push(['撤销同步异常', permit.policy.revokeSyncError])
  }
  if (end !== undefined && (!permit.policy || permit.policy.syncedAt || rule.scheme !== 'temporary')) fields.push(['失效时间', formatAlarmTimestamp(end)])
  if (revoked) fields.push(['撤销人员', revoked.operator], ['撤销时间', formatAlarmTimestamp(revoked.at)], ['撤销原因', revoked.reason])
  return fields
}

function toggleDetails(id: string) {
  expandedId.value = expandedId.value === id ? undefined : id
}
</script>

<template>
  <DeviceDetailCard title="授权记录" :context="context">
    <p v-if="!records.length" class="device-detail-empty">暂无授权记录</p>
    <article v-for="{ permit, status, canRevoke, fields } in records" :key="permit.id" class="device-detail-record">
      <header class="device-detail-record-header">
        <component :is="icons[permit.rule.scheme]" class="device-detail-record-icon" :data-active="status === '有效期内'" :size="22" aria-hidden="true" />
        <div>
          <h4>{{ policyLabel(permit) }}<template v-if="permit.policy?.plan"> · {{ permit.policy.plan.name }} {{ versionLabel(permit.policy.plan.version) }}</template></h4>
          <p class="device-detail-record-subtitle">{{ badgePermitZoneLabel(permit) }}<template v-if="permit.policy"> · 同步{{ permit.policy.sync }}</template></p>
        </div>
        <span class="device-detail-record-status"
          :data-detail-tone="status === '有效期内' ? 'positive' : (status === '待生效' || status === '配置异常') ? 'warning' : undefined">{{ status }}</span>
      </header>
      <dl class="device-detail-fields">
        <div v-for="[label, value] of fields" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
      </dl>
      <div class="device-detail-record-actions">
        <button type="button" class="device-detail-record-action" :aria-expanded="expandedId === permit.id"
          :aria-controls="'badge-permit-details-' + permit.id" @click="toggleDetails(permit.id)">
          {{ expandedId === permit.id ? '收起详情' : '查看详情' }}
        </button>
        <button v-if="canRevoke" type="button" class="device-detail-record-action" data-detail-tone="negative" @click="$emit('revoke', permit.id)">撤销授权</button>
        <button v-if="canRevoke && permit.policy && permit.policy.sync !== '成功' || canAuthorize && permit.policy?.revokeSyncError"
          type="button" class="device-detail-record-action" @click="$emit('retry', permit.id)">重试同步</button>
      </div>
      <div v-show="expandedId === permit.id" :id="'badge-permit-details-' + permit.id" class="device-detail-record-expanded">
        <dl v-if="expandedId === permit.id" class="device-detail-fields">
          <div v-for="[label, value] of detailFields(permit)" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
        </dl>
      </div>
    </article>
  </DeviceDetailCard>
</template>
