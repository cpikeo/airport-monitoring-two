<script setup lang="ts">
import { computed } from 'vue'
import { CellGroup as VanCellGroup, Tag as VanTag } from 'vant'
import { ArrowRight, Binoculars, Building2, CalendarDays, CarFront, Check, ClipboardList, FileText,
  HardHat, Hourglass, LayoutGrid, Link, LogIn, LogOut, MapPin, MessageSquareText, Plane,
  ShieldCheck, SquareArrowRight, UserRound } from 'lucide-vue-next'
import { board } from '../client'
import { display, stateLabel, duration, last, names, overdue, retryable, validPermit, type Job, type Action } from '../domain'

const props = defineProps<{ job: Job; action?: Action; admission?: boolean }>()
const now = computed(() => board.value!.now)
const late = computed(() => overdue(props.job, now.value))
type Row = [string, string, typeof UserRound]
const rows = computed(() => {
  const j = props.job
  const end = j.released && j.released < j.end ? j.released : j.end
  const items: Row[] = []
  if (props.admission) {
    items.push(['实际占用', j.entered ? duration(j.entered, j.left || now.value) + ' 分钟' : '尚未进入', ArrowRight])
    if (!j.released) items.push(['剩余时间', duration(now.value, j.end) + ' 分钟', Hourglass])
    items.push(
      ['业务锁定', display(j.approved) + (j.released ? ' 至 ' + display(j.released) : ''), FileText],
      ['授权区域', '跑道禁区', MapPin],
      ['授权状态', j.released || now.value >= j.end ? '已结束' : validPermit(j, now.value) ? '有效' : '未生效', ShieldCheck],
      ['授权时段', j.authorized ? display(j.authorized > j.start ? j.authorized : j.start) + ' 至 ' + display(end)
        : (j.released || now.value >= j.end ? '未授权' : '待登记进入'), CalendarDays],
      ['关联设备', [...j.people, ...j.vehicles].map(m => m.name + ' · ' + (m.device || '无绑定')).join('，'), Link]
    )
    return items
  }
  items.push(['申请人员', j.applicant, UserRound])
  if (!props.action) items.push(['申请单位', j.unit || '场务', Building2])
  if (!j.way) return items
  const sameDay = j.start.slice(0,10) === j.end.slice(0,10)
  items.push(['申请方式', j.way, LayoutGrid], ['申请原因', j.reason, FileText],
    ['计划时段', display(j.start) + ' 至 ' + (!props.action && sameDay ? j.end.slice(11) : display(j.end)), CalendarDays],
    ['作业人员', names(j.people), HardHat], ['作业车辆', names(j.vehicles), CarFront])
  if (props.action) {
    const linked = last(j, 'linked')
    if (linked) items.push(['申请进入', display(linked.data.time), LogIn])
    items.push(['实际进入', display(j.entered), SquareArrowRight])
    if (j.left) items.push(['实际退出', display(j.left), LogOut])
    const note = last(j, j.way === '直接申请' ? 'direct' : 'pre')?.data.note
    items.push(['申请备注', note || '—', MessageSquareText])
  }
  return items
})
</script>

<template>
  <VanCellGroup inset class="flow-card flow-summary" :class="{ handling: action }">
    <header class="section-heading">
      <component :is="admission ? ShieldCheck : action ? ClipboardList : job.patrol ? Binoculars : Plane" aria-hidden="true" />
      <h3>{{ admission ? '占用与授权' : action ? (job.patrol ? '场务巡检' : '普通作业') + ' · ' + job.unit : job.patrol ? '场务巡检' : '跑道进出' }}</h3>
      <VanTag v-if="!admission" :type="job.state === '已完成' ? 'success' : job.state.endsWith('不同意') ? 'danger' : 'primary'" class="job-state">
        <Check v-if="job.state === '已完成'" :stroke-width="3.5" aria-hidden="true" />{{ stateLabel(job.state) }}
      </VanTag>
    </header>
    <dl class="info-table">
      <div v-for="[label, value, icon] in rows" :key="label">
        <dt><component :is="icon" aria-hidden="true" />{{ label }}</dt>
        <dd>{{ value }}</dd>
      </div>
    </dl>
    <template v-if="!admission">
      <p v-if="late" class="mobile-error">跑道占用超时 {{ late }} 分钟 · {{ job.released ? '已结束' : '持续中' }}</p>
      <p v-if="job.entered && !job.released && !job.replacedBy && (retryable(job) || job.state === '退出申请已结束')" class="mobile-error">
        跑道仍占用，请重新提交退出申请。
      </p>
      <p v-if="action && retryable(job)" class="mobile-hint">已带入原申请信息，提交后将生成新申请。</p>
      <p v-if="action && job.state.endsWith('不同意')" class="mobile-error">不同意原因　{{ last(job, 'review')?.data.note }}</p>
    </template>
  </VanCellGroup>
</template>

<style scoped>
.info-table { margin: 1.1cqw 0 0; font-size: max(12px, 2.85cqw); line-height: 1.45; }
.info-table > div { display: grid; grid-template-columns: max(6.6em, 26cqw) 1fr; align-items: center; }
dt { color: #374f75; display: flex; align-items: center; gap: 2cqw; }
dt svg { width: 6cqw; height: 4.8cqw; padding: .8cqw; background: #f4f8fe; border-radius: 50%; }
dd { margin: 0; padding: max(3px, .75cqw) 0; font-weight: 500; }
.info-table > div + div dd, .handling .info-table > div + div { border-top: 1px solid #e5edf8; }
.handling .info-table dd { border: 0; }
.handling dt svg { background: transparent; width: 5cqw; height: 5cqw; }
.handling dd { padding-block: max(4px, 1.1cqw); }
.handling .job-state.van-tag--primary { background: #e6f1ff; color: #0862f2; font-weight: bold; border-radius: 1.4cqw; }
.job-state { font-size: max(11px, 2.75cqw); padding: .28em .68em; line-height: 1.25; border-radius: .35em; white-space: nowrap; }
.job-state svg { width: 1.2em; height: 1.2em; margin-right: .4em; }
.job-state.van-tag--success { background: linear-gradient(110deg, #36c24a, #16bb41); }
p { margin: 6px 0 0; font-size: max(12px, 2.5cqw); }
</style>
