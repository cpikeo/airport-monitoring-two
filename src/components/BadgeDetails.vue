<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeft, ShieldPlus } from 'lucide-vue-next'
import AdmissionPermitHistory from './AdmissionPermitHistory.vue'
import DeviceDetailCard from './DeviceDetailCard.vue'
import DeviceLogHistory from './DeviceLogHistory.vue'
import type { BadgeDevice, BadgeRegistry } from '@/services/badgeRegistry'
import { badgePermitStatus, badgePermitZoneLabel, badgeSchemeLabels, describeBadgeRule, type BadgePermit } from '@/services/badgeAuthorization'
import { formatAlarmTimestamp } from '@/data/alarmManagement'

const props = defineProps<{ registry: BadgeRegistry; device: BadgeDevice; now: number; openHistory?: boolean }>()
defineEmits<{ back: []; authorize: []; revoke: [permitId: string] }>()
const person = computed(() => props.registry.targetFor(props.device))
const runtime = computed(() => props.registry.runtimeFor(props.device, props.now))
const current = computed(() => props.registry.activePermits(props.device.number, props.now))
const permits = computed(() => props.registry.permitsFor(props.device.number))
const logs = computed(() => props.registry.logsFor(props.device.number))
const context = computed(() => props.device.number + ' · ' + (person.value?.name || '未绑定'))
const history = ref<'授权记录' | '绑定记录' | '操作日志'>('授权记录')
const sections = computed(() => [
  { title: '工牌基础信息', items: [
    ['工牌编号', props.device.number], ['工牌名称', props.device.label], ['设备型号', props.device.model],
    ['设备 IMEI', props.device.imei], ['物联网卡号', props.device.sim], ['生产厂商', props.device.manufacturer],
    ['创建人员', props.device.createdBy], ['创建时间', formatAlarmTimestamp(props.device.createdAt)],
    ['更新时间', formatAlarmTimestamp(props.device.updatedAt)], ['备注', props.device.note],
  ] },
  { title: '设备运行信息', items: [
    ['在线状态', runtime.value.online ? '在线' : '离线'], ['工牌状态', props.device.enabled ? '启用' : '禁用'],
    ['设备电量', runtime.value.battery === undefined ? '暂无读数' : runtime.value.battery + '%'],
    ['最后在线时间', formatAlarmTimestamp(runtime.value.lastOnlineAt)],
  ], note: !runtime.value.online ? '工牌离线，暂无法获取实时定位。' : '' },
  { title: '绑定人员信息', items: [
    ['人员姓名', person.value?.name], ['工号', person.value?.temporary ? undefined : person.value?.id], ['联系电话', person.value?.phone],
    ['所属部门', person.value?.department], ['岗位', person.value?.position], ['绑定时间', formatAlarmTimestamp(props.device.boundAt)],
  ] },
])
const permitStatus = (permit: BadgePermit) => badgePermitStatus(permit, props.now)
const logged = computed(() => history.value === '绑定记录' ? logs.value.filter(log => log.action === '绑定' || log.action === '解绑') : logs.value)
const permitSubject = (permit: BadgePermit) => [
  ['工牌编号', permit.badgeNumber],
  ['人员姓名', permit.person?.name || permit.temporaryPerson?.name || '未登记'],
  ['所属部门', permit.person?.department || '—'],
  ['联系电话', permit.person?.phone || permit.temporaryPerson?.phone || '—'],
]
const activeStartsAt = (permit: BadgePermit) => current.value.find(item => item.permit.id === permit.id)?.startsAt

function snapshotSummary(snapshot?: Partial<BadgeDevice> | BadgePermit) {
  if (!snapshot) return '—'
  if ('rule' in snapshot) return [
    badgePermitZoneLabel(snapshot), describeBadgeRule(snapshot.rule), snapshot.note,
    snapshot.temporaryPerson?.name, snapshot.temporaryPerson?.phone,
    snapshot.revoked ? '撤销 · ' + snapshot.revoked.reason : snapshot.expiredLogged ? '授权到期' : '',
  ].filter(Boolean).join('；')
  return [
    snapshot.label, snapshot.enabled ? '启用' : '禁用',
    snapshot.temporaryPerson?.name || snapshot.personId || '未绑定', snapshot.temporaryPerson?.phone,
    snapshot.model, snapshot.imei, snapshot.sim, snapshot.manufacturer, snapshot.note, snapshot.deletedAt ? '已移出列表' : '',
  ].filter(Boolean).join('；')
}

type BadgeLog = ReturnType<BadgeRegistry['logsFor']>[number]
const logPerson = (log: BadgeLog) => log.person?.name ||
  (log.after && 'rule' in log.after ? log.after.temporaryPerson?.name : undefined)
const logChanges = (log: BadgeLog): [string, string][] => [
  ['操作前', snapshotSummary(log.before)], ['操作后', snapshotSummary(log.after)],
]
</script>

<template>
  <article class="badge-detail" aria-labelledby="badge-detail-title">
    <header class="badge-detail-header">
      <button class="admin-back-icon" type="button" aria-label="返回列表" title="返回列表" @click="$emit('back')">
        <ArrowLeft :size="18" aria-hidden="true" />
      </button>
      <h2 id="badge-detail-title" tabindex="-1">工牌详情</h2>
      <span>{{ device.number }}</span>
      <button v-if="registry.canGrant(device.number)" type="button" class="review-primary" @click="$emit('authorize')"><ShieldPlus :size="16" />准入授权</button>
    </header>
    <div v-if="!openHistory" class="badge-detail-grid">
      <DeviceDetailCard v-for="section in sections" :key="section.title" :title="section.title">
        <div class="device-detail-record">
          <dl class="device-detail-fields">
            <div v-for="[label, value] in section.items" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
          </dl>
          <p v-if="section.note" class="device-detail-note">{{ section.note }}</p>
        </div>
      </DeviceDetailCard>
      <DeviceDetailCard title="当前准入权限">
        <p v-if="!current.length" class="device-detail-empty">未准入</p>
        <div v-for="item in current" :key="item.permit.id" class="device-detail-record">
          <dl class="device-detail-fields">
            <div><dt>授权区域</dt><dd>{{ badgePermitZoneLabel(item.permit) }}</dd></div>
            <div><dt>授权方案</dt><dd>{{ badgeSchemeLabels[item.permit.rule.scheme] }}</dd></div>
            <div><dt>准入状态</dt><dd data-detail-tone="positive">已准入</dd></div>
            <div><dt>本时段截止</dt><dd>{{ formatAlarmTimestamp(item.endsAt) }}</dd></div>
            <template v-if="item.permit.temporaryPerson">
              <div><dt>临时人员姓名</dt><dd>{{ item.permit.temporaryPerson.name || '—' }}</dd></div>
              <div><dt>临时人员联系电话</dt><dd>{{ item.permit.temporaryPerson.phone || '—' }}</dd></div>
            </template>
          </dl>
        </div>
        <p v-if="permits.some(item => permitStatus(item) === '配置异常')" class="device-detail-note">监测规则同步异常，请从授权记录重试。</p>
      </DeviceDetailCard>
    </div>
    <section aria-label="工牌历史记录">
      <nav class="admin-tabs" aria-label="记录类型">
        <button v-for="item in (['授权记录', '绑定记录', '操作日志'] as const)" :key="item" type="button" :aria-pressed="history === item" @click="history = item">{{ item }}</button>
      </nav>
      <AdmissionPermitHistory v-if="history === '授权记录'" :context="context"
        :permits="permits" :now="now" :can-authorize="registry.permissions.authorize"
        :subject-fields="permitSubject" :active-starts-at="activeStartsAt" @retry="registry.retrySync" @revoke="$emit('revoke', $event)" />
      <DeviceLogHistory v-else :key="history" :title="history" :context="context" :records="logged"
        related-label="关联人员" :related-value="logPerson" :changes="logChanges" />
    </section>
  </article>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
