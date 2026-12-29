<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowLeft, ClipboardCheck, ClipboardList } from 'lucide-vue-next'
import DeviceDetailCard from '../components/DeviceDetailCard.vue'
import type { RealtimeState } from '../composables/useRealtime'
import { has } from './client'
import { display, duration, last, names, overdue, questions, review, reviews, stateLabel, total, validPermit, type Job } from './domain'
import { activeSection, jobSections } from './mobile/jobSections'
import { birdDetails, eventFields, timelineRecords } from './timeline'
import TerminateEntry from './TerminateEntry.vue'
import Track from './Track.vue'

const props = defineProps<{ job: Job; now: string; patrol?: boolean; realtime: RealtimeState; showTrack: boolean }>()
defineEmits<{ back: []; approve: [] }>()
const title = ref<HTMLElement>()
const historyPanel = ref<HTMLElement>()
const canTrack = computed(() => has('track') && !!props.job.way)
const approval = computed(() => {
  const step = review(props.job)
  return !props.patrol && step && has(step) ? reviews[step] : ''
})
const stages = computed(() => jobSections(props.job))
const tabs = computed(() => [
  ...stages.value.map(group => group.title), '业务时间轴', ...(canTrack.value ? ['人员车辆轨迹'] : []),
])
const tab = ref(props.showTrack && canTrack.value ? '人员车辆轨迹' : stages.value[activeSection(props.job)].title)
const records = computed(() => {
  const group = stages.value.find(group => group.title === tab.value)
  return timelineRecords(group ? group.events : props.job.history, props.job.patrol)
})
const late = computed(() => overdue(props.job, props.now))
const cards = computed(() => {
  const { job: j, now } = props
  const plan = j.start ? display(j.start) + ' 至 ' + display(j.end) : ''
  const current = !!j.approved && !j.replacedBy
  const end = j.released && j.released < j.end ? j.released : j.end
  const authorized = j.authorized && current ? display(j.authorized > j.start ? j.authorized : j.start) + ' 至 ' + display(end) : ''
  const permit = !current ? '未授权' : j.released || now >= j.end ? '已结束' : validPermit(j, now) ? '有效' : '未生效'
  const exit = last(j, 'exit')?.data
  const birds = birdDetails(j)
  return [
    { title: '基本信息', items: [
      ['申请人员', j.applicant], ['申请单位', j.unit || (j.patrol ? '场务' : '')],
      ['申请方式', j.way], ['申请原因', j.reason],
      ['创建时间', display(j.created)], ['更新时间', display(j.updated)],
    ] },
    { title: '作业信息', items: [
      ['作业人员', names(j.people)], ['作业车辆', names(j.vehicles)],
      ['计划时段', plan], ['申请进入', display(last(j, 'linked')?.data.time)],
      ['申请备注', last(j, j.way === '直接申请' ? 'direct' : 'pre')?.data.note],
      ['业务类型', j.patrol ? '场务巡检' : '普通作业'],
    ] },
    { title: j.patrol ? '巡检与进出信息' : '跑道进出信息', items: [
      ['实际进入', display(j.entered)], ['实际退出', display(j.left)],
      ['实际占用', j.entered ? duration(j.entered, j.left || now) + ' 分钟' : '尚未进入'],
      [j.released && !j.entered ? '终止时间' : '退出确认时间', display(j.released)],
      ...(j.patrol ? [
        ['适航情况', exit?.result ? (exit.result === '是' ? '适航' : '不适航') : ''], ['跑道状况代码', exit?.code],
        ['发现 / 击杀', birds ? total(birds.seen) + ' / ' + total(birds.killed) + ' 只' : ''],
        ['地面保护区移交', last(j, 'handover')?.data.result]] : []),
    ] },
    { title: '占用与授权', items: [
      ['业务锁定', current ? display(j.approved) + (j.released ? ' 至 ' + display(j.released) : '') : ''],
      ['剩余时间', current && !j.released ? duration(now, j.end) + ' 分钟' : ''],
      ['授权来源', current ? reviews.entry + ' · 跑道禁区' : ''], ['授权状态', permit],
      ['授权时段', authorized],
      ['关联设备', [...j.people, ...j.vehicles].map(m => m.name + ' · ' + (m.device || '无绑定')).join('、')],
    ] },
  ]
})
onMounted(() => {
  title.value?.focus({ preventScroll: true })
  if (props.showTrack) historyPanel.value?.scrollIntoView({ block: 'start' })
})
</script>

<template>
  <article class="badge-detail runway-detail" aria-labelledby="runway-detail-title">
    <header class="badge-detail-header">
      <button type="button" class="admin-back-icon" aria-label="返回列表" title="返回列表" @click="$emit('back')">
        <ArrowLeft :size="18" aria-hidden="true" />
      </button>
      <h2 id="runway-detail-title" ref="title" tabindex="-1">{{ patrol ? '场务巡检详情' : '跑道进出详情' }}</h2>
      <span>{{ job.unit || '场务' }} · {{ job.reason || '巡检准备' }}</span>
      <span class="badge-state" :data-tone="job.state === '已完成' ? 'green' : 'blue'">{{ stateLabel(job.state) }}</span>
      <TerminateEntry v-if="!patrol" :key="job.id" :job="job" />
      <button v-if="approval" type="button" class="review-primary" @click="$emit('approve')">
        <ClipboardCheck :size="16" />{{ approval }}
      </button>
    </header>
    <div class="badge-detail-grid">
      <DeviceDetailCard v-for="section in cards" :key="section.title" :title="section.title">
        <div class="device-detail-record">
          <dl class="device-detail-fields">
            <div v-for="[label, value] in section.items" :key="label">
              <dt>{{ label }}</dt><dd>{{ value || '—' }}</dd>
            </div>
          </dl>
          <p v-if="section.title === '占用与授权' && late" class="device-detail-note">
            跑道占用超时 {{ late }} 分钟 · {{ job.released ? '已结束' : '持续中' }}
          </p>
        </div>
      </DeviceDetailCard>
    </div>
    <section ref="historyPanel" aria-label="办理记录">
      <nav class="admin-tabs" aria-label="记录类型">
        <button v-for="item in tabs" :key="item" type="button" :aria-pressed="item === tab" @click="tab = item">{{ item }}</button>
      </nav>
      <div v-if="tab === '人员车辆轨迹' && canTrack" class="badge-section rw">
        <Track :job="job" :realtime="realtime" />
      </div>
      <DeviceDetailCard v-else :title="tab">
        <p v-if="!records.length" class="device-detail-empty">
          {{ tab === '预申请' && job.way === '直接申请' ? '直接申请，已跳过预申请' : '此节点暂无办理记录' }}
        </p>
        <div v-for="(event, index) in records" :key="index" class="device-detail-record">
          <div class="device-detail-record-header">
            <ClipboardList :size="19" class="device-detail-record-icon" data-active="true" />
            <div>
              <h4>{{ event.label }}</h4>
              <p class="device-detail-record-subtitle">{{ event.by }}　{{ display(event.at) }}</p>
            </div>
            <span v-if="event.data.result && !event.question && !event.data.code" class="device-detail-record-status"
              :data-detail-tone="event.data.result === '不同意' ? 'negative' : 'positive'">{{ event.data.result }}</span>
          </div>
          <dl class="device-detail-fields">
            <div v-for="[label, value] in eventFields(event)" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div>
            <div v-for="(answer, n) in event.data.answers" :key="n"><dt>{{ questions[n] }}</dt><dd>{{ answer }}</dd></div>
            <div v-if="event.question"><dt>{{ event.question }}</dt><dd>{{ event.data.result }}</dd></div>
            <template v-if="event.action === 'birds'">
              <div v-for="(rows, n) in [event.data.seen, event.data.killed]" :key="n">
                <dt>{{ n ? '击杀' : '发现' }}合计 {{ total(rows) }} 只</dt>
                <dd v-for="(bird, k) in rows" :key="k">{{ bird.name }} {{ bird.count }} 只　{{ bird.note }}</dd>
              </div>
            </template>
            <div v-if="event.data.note"><dt>{{ event.action === 'terminate' ? '终止原因' : event.data.result === '不同意' ? '不同意原因' : '备注' }}</dt><dd>{{ event.data.note }}</dd></div>
            <div v-if="event.from !== event.to"><dt>状态变化</dt><dd>{{ stateLabel(event.from) || '新建' }} → {{ stateLabel(event.to) }}</dd></div>
          </dl>
        </div>
      </DeviceDetailCard>
    </section>
  </article>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.runway-detail { grid-template-columns: minmax(0, 1fr); }
.runway-detail .device-detail-fields:empty { display: none; }
.runway-detail h2:focus { outline: none; }
</style>
