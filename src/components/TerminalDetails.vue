<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeft, ShieldPlus } from 'lucide-vue-next'
import AdmissionPermitHistory from './AdmissionPermitHistory.vue'
import DeviceDetailCard from './DeviceDetailCard.vue'
import DeviceLogHistory from './DeviceLogHistory.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { badgePermitStatus, badgePermitZoneLabel, badgeSchemeLabels, describeBadgeRule } from '@/services/badgeAuthorization'
import { type TerminalDevice, type TerminalLog, type TerminalPermit, type TerminalRegistry } from '@/services/terminalRegistry'
import { vehicleUrl } from '@/services/vehicleRegistry'

const props = defineProps<{ registry: TerminalRegistry; device: TerminalDevice; now: number; openHistory?: boolean }>()
defineEmits<{ back: []; authorize: []; revoke: [permitId: string] }>()
const vehicle = computed(() => props.registry.targetFor(props.device))
const runtime = computed(() => props.registry.runtimeFor(props.device, props.now))
const current = computed(() => props.registry.activePermits(props.device.number, props.now))
const permits = computed(() => props.registry.permitsFor(props.device.number))
const logs = computed(() => props.registry.logsFor(props.device.number))
const tabs = ['授权记录', '绑定记录', '操作日志'] as const
const history = ref<typeof tabs[number]>('授权记录')
const shownLogs = computed(() => history.value === '绑定记录' ? logs.value.filter(log => log.action === '绑定' || log.action === '解绑') : logs.value)
const permitSubject = (permit: TerminalPermit) => [
  ['终端编号', permit.terminalNumber], ['车辆呼号', permit.vehicle.callSign],
  ['车辆类型', permit.vehicle.vehicleType], ['所属部门', permit.vehicle.department],
]
const activeStartsAt = (permit: TerminalPermit) => current.value.find(item => item.permit.id === permit.id)?.startsAt
const hasSyncError = computed(() => permits.value.some(permit => badgePermitStatus(permit, props.now) === '配置异常'))
const context = computed(() => [props.device.number, vehicle.value?.callSign || '未绑定', vehicle.value?.vehicleType].filter(Boolean).join(' · '))
const sections = computed(() => [
  { title: '终端基础信息', items: [
    ['终端编号', props.device.number], ['终端名称', props.device.label], ['设备型号', props.device.model],
    ['设备 IMEI', props.device.imei], ['物联网卡号', props.device.sim], ['生产厂商', props.device.manufacturer],
    ['创建人员', props.device.createdBy], ['创建时间', formatAlarmTimestamp(props.device.createdAt)],
    ['更新时间', formatAlarmTimestamp(props.device.updatedAt)], ['备注', props.device.note],
  ] },
  { title: '终端运行信息', items: [
    ['在线状态', runtime.value.online ? '在线' : '离线'], ['终端状态', props.device.enabled ? '启用' : '禁用'],
    ['定位状态', runtime.value.positioning], ['最后在线时间', formatAlarmTimestamp(runtime.value.lastOnlineAt)],
  ], note: !runtime.value.online ? '终端离线，暂无法获取实时定位。' : '' },
  { title: '绑定车辆信息', items: [
    ['车辆呼号', vehicle.value?.callSign], ['车辆类型', vehicle.value?.vehicleType],
    ['所属部门', vehicle.value?.department], ['绑定时间', formatAlarmTimestamp(props.device.boundAt)],
    ['绑定状态', vehicle.value ? '已绑定' : '未绑定'],
  ] },
])

function snapshotSummary(snapshot?: TerminalLog['before']) {
  if (!snapshot) return '—'
  if ('rule' in snapshot) return [
    snapshot.vehicle.callSign, badgePermitZoneLabel(snapshot), describeBadgeRule(snapshot.rule), snapshot.note,
    snapshot.revoked ? '撤销 · ' + snapshot.revoked.reason : snapshot.expiredLogged ? '授权到期' : '',
  ].filter(Boolean).join('；')
  return [
    snapshot.label, snapshot.enabled ? '启用' : '禁用', props.registry.targetFor(snapshot)?.callSign || '未绑定',
    snapshot.model, snapshot.imei, snapshot.sim, snapshot.manufacturer, snapshot.note, snapshot.deletedAt ? '已移出列表' : '',
  ].filter(Boolean).join('；')
}

const logVehicle = (log: TerminalLog) => log.vehicle?.callSign
function logChanges(log: TerminalLog): [string, string][] {
  const changes: [string, string][] = [['操作前', snapshotSummary(log.before)], ['操作后', snapshotSummary(log.after)]]
  if (log.reason) changes.push(['原因', log.reason])
  return changes
}
</script>

<template>
  <article class="badge-detail" aria-labelledby="terminal-detail-title">
    <header class="badge-detail-header">
      <button class="admin-back-icon" type="button" aria-label="返回列表" title="返回列表" @click="$emit('back')">
        <ArrowLeft :size="18" aria-hidden="true" />
      </button>
      <h2 id="terminal-detail-title" tabindex="-1">车载终端详情</h2>
      <span>{{ device.number }} · {{ device.label }}</span>
      <button v-if="registry.canGrant(device.number)" type="button" class="review-primary" @click="$emit('authorize')"><ShieldPlus :size="16" />准入授权</button>
    </header>
    <div v-if="!openHistory" class="badge-detail-grid">
      <DeviceDetailCard v-for="section in sections" :key="section.title" :title="section.title">
        <div class="device-detail-record">
          <dl class="device-detail-fields">
            <div v-for="[label, value] in section.items" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
          </dl>
          <p v-if="section.note" class="device-detail-note">{{ section.note }}</p>
          <div v-if="section.title === '绑定车辆信息' && vehicle" class="device-detail-record-actions">
            <a class="badge-link" :href="vehicleUrl(vehicle.id)">车辆详情与权限复核</a>
          </div>
        </div>
      </DeviceDetailCard>
      <DeviceDetailCard title="当前准入权限">
        <p v-if="!current.length" class="device-detail-empty">未准入</p>
        <div v-for="{ permit, endsAt } in current" :key="permit.id" class="device-detail-record">
          <dl class="device-detail-fields">
            <div><dt>授权区域</dt><dd>{{ badgePermitZoneLabel(permit) }}</dd></div>
            <div><dt>授权方案</dt><dd>{{ badgeSchemeLabels[permit.rule.scheme] }}</dd></div>
            <div><dt>当前准入状态</dt><dd data-detail-tone="positive">已准入</dd></div>
            <div><dt>本时段截止</dt><dd>{{ formatAlarmTimestamp(endsAt) }}</dd></div>
            <template v-if="permit.rule.scheme !== 'temporary'">
              <div><dt>每日准入时段</dt><dd>{{ permit.rule.dailyStart }}—{{ permit.rule.dailyEnd }}</dd></div>

              <div><dt>授权期限</dt><dd>{{ permit.rule.scheme === 'recurring' ? '长期有效' : permit.rule.startDate + ' 至 ' + permit.rule.endDate }}</dd></div>
            </template>
          </dl>
        </div>
        <p v-if="hasSyncError" class="device-detail-note">监测规则同步异常，请从授权记录重试。</p>
      </DeviceDetailCard>
    </div>
    <section aria-label="终端历史记录">
      <nav class="admin-tabs" aria-label="记录类型">
        <button v-for="tab in tabs" :key="tab" type="button" :aria-pressed="history === tab" @click="history = tab">{{ tab }}</button>
      </nav>
      <AdmissionPermitHistory v-if="history === '授权记录'" :context="context"
        :permits="permits" :now="now" :can-authorize="registry.permissions.authorize"
        :subject-fields="permitSubject" :active-starts-at="activeStartsAt" @retry="registry.retrySync" @revoke="$emit('revoke', $event)" />
      <DeviceLogHistory v-else :key="history" :title="history" :context="context" :records="shownLogs"
        related-label="车辆呼号" :related-value="logVehicle" :changes="logChanges" />
    </section>
  </article>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
