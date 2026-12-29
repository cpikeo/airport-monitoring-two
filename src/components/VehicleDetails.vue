<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeft, Pencil } from 'lucide-vue-next'
import AdmissionPermitHistory from './AdmissionPermitHistory.vue'
import DeviceDetailCard from './DeviceDetailCard.vue'
import DeviceLogHistory from './DeviceLogHistory.vue'
import { formatAlarmTimestamp, statusLabel, triggerTimestamp } from '@/data/alarmManagement'
import { badgePermitZoneLabel, badgeSchemeLabels } from '@/services/badgeAuthorization'
import { type TerminalPermit, type TerminalRegistry } from '@/services/terminalRegistry'
import { terminalUrl, type VehicleRecord, type VehicleRegistry, type VehicleReview } from '@/services/vehicleRegistry'
import type { AlarmRecord } from '@/types'

const props = defineProps<{ vehicle: VehicleRecord; registry: VehicleRegistry; terminals: TerminalRegistry; now: number; alarms: readonly AlarmRecord[]; canViewAlarms: boolean }>()
defineEmits<{ edit: []; review: [record: VehicleReview] }>()
const tabs = ['权限复核', '授权记录', '绑定记录', '历史告警', '操作日志'] as const
const history = ref<typeof tabs[number]>('权限复核')
const terminal = computed(() => props.terminals.devices.value.find(device => device.vehicleId === props.vehicle.id))
const runtime = computed(() => terminal.value && props.terminals.runtimeFor(terminal.value, props.now))
const current = computed(() => props.terminals.activePermits(terminal.value?.number, props.now))
const permits = computed(() => props.terminals.permits.value.filter(permit => permit.vehicle.id === props.vehicle.id).slice().reverse())
const bindings = computed(() => props.terminals.bindingLogsForVehicle(props.vehicle.id))
const reviews = computed(() => props.registry.reviewsFor(props.vehicle.id))
const logs = computed(() => props.registry.logsFor(props.vehicle.id).map(log => ({ ...log, result: '成功' })))
const alerts = computed(() => props.alarms.filter(item => item.type === '车辆' && item.vehicleContext?.vehicleId === props.vehicle.id)
  .slice().sort((a, b) => (triggerTimestamp(b) ?? 0) - (triggerTimestamp(a) ?? 0)))
const permitSubject = (permit: TerminalPermit) => [
  ['车辆呼号', permit.vehicle.callSign], ['终端编号', permit.terminalNumber],
]
const activeStartsAt = (permit: TerminalPermit) => current.value.find(item => item.permit.id === permit.id)?.startsAt
const fields = computed(() => [
  { title: '车辆基础信息', items: [
    ['车辆呼号', props.vehicle.callSign], ['车辆类型', props.vehicle.vehicleType], ['所属部门', props.vehicle.department],
    ['品牌', props.vehicle.brand], ['型号', props.vehicle.model], ['颜色', props.vehicle.color],
  ] },
  { title: '关联车载终端', items: [
    ['终端编号', terminal.value?.number || '未绑定'], ['在线状态', runtime.value && (runtime.value.online ? '在线' : '离线')],
    ['启用状态', terminal.value && (terminal.value.enabled ? '启用' : '禁用')], ['定位状态', runtime.value?.positioning],
    ['绑定时间', formatAlarmTimestamp(terminal.value?.boundAt)],
  ], href: terminal.value && props.terminals.permissions.view ? terminalUrl(terminal.value.number) : undefined },
])
</script>

<template>
  <article class="badge-detail" aria-labelledby="vehicle-detail-title">
    <header class="badge-detail-header">
      <a class="admin-back-icon" href="#/admin/vehicles" aria-label="返回列表" title="返回列表">
        <ArrowLeft :size="18" aria-hidden="true" />
      </a>
      <h2 id="vehicle-detail-title" tabindex="-1">车辆详情</h2>
      <span>{{ vehicle.callSign }}</span>
      <button v-if="registry.permissions.maintain" type="button" class="review-secondary" @click="$emit('edit')"><Pencil :size="15" />编辑车辆</button>
    </header>
    <div class="badge-detail-grid">
      <DeviceDetailCard v-for="section in fields" :key="section.title" :title="section.title">
        <div class="device-detail-record">
          <dl class="device-detail-fields">
            <div v-for="[label, value] in section.items" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
          </dl>
          <div v-if="section.href" class="device-detail-record-actions"><a class="badge-link" :href="section.href">查看终端</a></div>
        </div>
      </DeviceDetailCard>
      <DeviceDetailCard title="当前准入权限">
        <div class="device-detail-record">
          <dl class="device-detail-fields">
            <div><dt>准入状态</dt><dd>{{ terminals.admissionStatus(terminal?.number, now) }}</dd></div>
            <div><dt>权限复核状态</dt><dd>{{ registry.latestReviewStatus(vehicle.id) }}</dd></div>
          </dl>
        </div>
        <div v-for="{ permit, endsAt } in current" :key="permit.id" class="device-detail-record">
          <dl class="device-detail-fields">
            <div><dt>授权区域</dt><dd>{{ badgePermitZoneLabel(permit) }}</dd></div>
            <div><dt>时间方案</dt><dd>{{ badgeSchemeLabels[permit.rule.scheme] }}</dd></div>
            <div><dt>时段截止</dt><dd>{{ formatAlarmTimestamp(endsAt) }}</dd></div>
          </dl>
        </div>
      </DeviceDetailCard>
    </div>
    <section aria-label="车辆历史记录">
      <nav class="admin-tabs" aria-label="记录类型">
        <template v-for="tab in tabs" :key="tab">
          <button v-if="tab !== '历史告警' || canViewAlarms" type="button" :aria-pressed="history === tab" @click="history = tab">{{ tab }}</button>
        </template>
      </nav>
      <DeviceDetailCard v-if="history === '权限复核'" title="权限复核" :context="vehicle.callSign">
        <p v-if="!reviews.length" class="device-detail-empty">暂无复核记录</p>
        <article v-for="review in reviews" :key="review.id" class="device-detail-record">
          <h4>{{ review.cause }}</h4>
          <dl class="device-detail-fields vehicle-review-fields">
            <div><dt>复核状态</dt><dd :data-detail-tone="review.result ? 'positive' : 'warning'">{{ review.result ? '已完成' : '待复核' }}</dd></div>
            <div><dt>触发时间</dt><dd>{{ formatAlarmTimestamp(review.createdAt) }}</dd></div>
            <div><dt>变更前</dt><dd>{{ review.before }}</dd></div><div><dt>变更后</dt><dd>{{ review.after }}</dd></div>
            <div><dt>车载定位终端</dt><dd>{{ review.terminalNumber || '未绑定' }}</dd></div>
            <div><dt>受影响授权</dt><dd>{{ review.permitIds.length }} 条，自动撤销 {{ review.revokedIds.length }} 条</dd></div>
            <template v-if="review.result">
              <div><dt>复核结果</dt><dd>{{ review.result.action }}</dd></div><div><dt>复核人员</dt><dd>{{ review.result.operator }}</dd></div>
              <div><dt>复核时间</dt><dd>{{ formatAlarmTimestamp(review.result.at) }}</dd></div><div><dt>复核说明</dt><dd>{{ review.result.note }}</dd></div>
            </template>
            <div v-else-if="review.reauthorization"><dt>重新授权</dt><dd>等待确认新授权</dd></div>
          </dl>
          <div v-if="!review.result && registry.permissions.review" class="device-detail-record-actions">
            <button type="button" class="device-detail-record-action" @click="$emit('review', review)">处理复核</button>
          </div>
        </article>
      </DeviceDetailCard>
      <AdmissionPermitHistory v-else-if="history === '授权记录'" :context="vehicle.callSign" :permits="permits"
        :now="now" :can-authorize="false" :subject-fields="permitSubject" :active-starts-at="activeStartsAt" />
      <DeviceLogHistory v-else-if="history === '绑定记录'" title="绑定记录" :context="vehicle.callSign" :records="bindings"
        related-label="定位终端" :related-value="log => log.number" :changes="log => [['车辆呼号', log.vehicle?.callSign || '—']]" />
      <DeviceDetailCard v-else-if="history === '历史告警'" title="历史告警" :context="vehicle.callSign">
        <p v-if="!alerts.length" class="device-detail-empty">暂无可关联的车辆告警</p>
        <div v-else class="device-detail-record badge-data-scroll" role="region" aria-label="车辆告警记录" tabindex="0">
          <table class="badge-detail-table">
            <thead><tr><th>告警时间</th><th>终端编号</th><th>告警概述</th><th>风险等级</th><th>处理状态</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="alarm in alerts" :key="alarm.id">
                <td>{{ formatAlarmTimestamp(triggerTimestamp(alarm)) || alarm.time }}</td><td>{{ alarm.terminalNumber || '—' }}</td>
                <td>{{ alarm.summary }}</td><td>{{ alarm.severity }}</td><td>{{ statusLabel(alarm.status) }}</td>
                <td><a class="badge-link" :href="'#/admin/alarms?id=' + encodeURIComponent(alarm.id)">查看告警</a></td>
              </tr>
            </tbody>
          </table>
        </div>
      </DeviceDetailCard>
      <DeviceLogHistory v-else :context="vehicle.callSign" title="操作日志" :records="logs"
        related-label="车辆呼号" :related-value="() => vehicle.callSign" :changes="log => [['记录', log.detail]]" />
    </section>
  </article>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>.vehicle-review-fields { margin-top: 8px; }</style>
