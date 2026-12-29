<script setup lang="ts" generic="Log extends { id: string; action: string; operator: string; at: number; result: string }">
import { ref, useId } from 'vue'
import { ClipboardList, Link2, Unlink2 } from 'lucide-vue-next'
import DeviceDetailCard from './DeviceDetailCard.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'

defineProps<{
  title: string
  context: string
  records: readonly Log[]
  relatedLabel: string
  relatedValue: (log: Log) => string | undefined
  changes: (log: Log) => [string, string][]
}>()
const detailsId = useId()
const expandedId = ref<string>()
</script>

<template>
  <DeviceDetailCard :title="title" :context="context">
    <p v-if="!records.length" class="device-detail-empty">暂无记录</p>
    <article v-for="log in records" :key="log.id" class="device-detail-record">
      <header class="device-detail-record-header">
        <component :is="log.action === '绑定' ? Link2 : log.action === '解绑' ? Unlink2 : ClipboardList"
          class="device-detail-record-icon" :data-active="log.result === '成功'" :size="22" aria-hidden="true" />
        <h4>{{ log.action }}</h4>
        <span class="device-detail-record-status" :data-detail-tone="log.result === '成功' ? 'positive' : 'negative'">{{ log.result }}</span>
      </header>
      <dl class="device-detail-fields">
        <div><dt>操作时间</dt><dd>{{ formatAlarmTimestamp(log.at) || '—' }}</dd></div>
        <div><dt>操作人员</dt><dd>{{ log.operator || '—' }}</dd></div>
        <div><dt>{{ relatedLabel }}</dt><dd>{{ relatedValue(log) || '—' }}</dd></div>
      </dl>
      <div class="device-detail-record-actions">
        <button type="button" class="device-detail-record-action" :aria-expanded="expandedId === log.id"
          :aria-controls="detailsId + '-' + log.id" @click="expandedId = expandedId === log.id ? undefined : log.id">
          {{ expandedId === log.id ? '收起变更' : '查看变更' }}
        </button>
      </div>
      <div v-show="expandedId === log.id" :id="detailsId + '-' + log.id" class="device-detail-record-expanded">
        <dl v-if="expandedId === log.id" class="device-detail-fields">
          <div v-for="[label, value] in changes(log)" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
        </dl>
      </div>
    </article>
  </DeviceDetailCard>
</template>
