<script setup lang="ts">
import { computed } from 'vue'
import { board } from './client'
import { preApplicationMark, timelineRecords } from './timeline'
import {
  display,
  names,
  duration,
  overdue,
  validPermit,
  stateLabel,
  reviews,
  questions,
  guidance,
  total,
  last,
  type Job,
  type Step,
} from './domain'
const props = defineProps<{ job: Job; summary?: boolean; screen?: boolean }>()
const j = computed(() => props.job)
const records = computed(() => timelineRecords(j.value.history, j.value.patrol))
const preMark = computed(() => preApplicationMark(j.value))
const now = computed(() => board.value!.now)
const late = computed(() => overdue(j.value, now.value))
const groups = computed(() => {
  const items: [string, (e: Step) => boolean][] = [
    ['预申请记录', (e) => e.action === 'pre' || e.to === '已失效' || (e.action === 'review' && e.from === '待预申请审批')],
    ['进入跑道申请记录', (e) => (['linked', 'direct'].includes(e.action) && e.to !== '已失效') || (e.action === 'review' && e.from === '待进入审批')],
    ['进入跑道记录', (e) => e.action === 'actual' || e.action === 'terminate'],
  ]
  if (j.value.patrol)
    items.push(
      ['巡检准备', (e) => e.action === 'prep'],
      ['巡检检查', (e) => ['direction', 'first', 'second'].includes(e.action)],
      ['驱鸟检查', (e) => ['birds', 'drive'].includes(e.action)]
    )
  items.push(['退出与确认', (e) => e.action === 'exit' || (e.action === 'review' && e.from === '待退出确认')])
  if (j.value.patrol) items.push(['地面保护区移交', (e) => e.action === 'handover'])
  return items.map(([title, test]) => ({ title, events: records.value.filter(test) }))
})
</script>
<template>
  <div class="rw-info">
    <div class="rw-info-head">
      <strong>{{ j.patrol ? '场务巡检' : '普通作业' }} · {{ j.unit || '场务' }}</strong
      ><b>{{ stateLabel(j.state) }}</b>
    </div>
    <dl>
      <dt v-if="screen">申请单位</dt><dd v-if="screen">{{ j.unit }}</dd>
      <dt>申请人员</dt>
      <dd>{{ j.applicant }}</dd>
      <dt>申请方式</dt>
      <dd>{{ j.way || '—' }}</dd>
      <dt>申请原因</dt>
      <dd>{{ j.reason || '—' }}</dd>
      <dt>计划时段</dt>
      <dd>{{ display(j.start) }} 至 {{ display(j.end) }}</dd>
      <dt>作业人员</dt>
      <dd>{{ names(j.people) }}</dd>
      <dt>作业车辆</dt>
      <dd>{{ names(j.vehicles) }}</dd>
      <template v-if="last(j, 'linked')"
        ><dt>申请进入</dt>
        <dd>{{ display(last(j, 'linked')?.data.time) }}</dd></template
      >
      <dt>实际进入</dt>
      <dd>{{ display(j.entered) }}</dd>
      <dt v-if="j.left || screen">实际退出</dt>
      <dd v-if="j.left || screen">{{ display(j.left) }}</dd>
      <dt>申请备注</dt>
      <dd>{{ last(j, j.way === '直接申请' ? 'direct' : 'pre')?.data.note || '—' }}</dd>
    </dl>
    <div v-if="late" class="rw-alert">
      跑道占用超时 · {{ late }} 分钟 · {{ j.released ? '已结束' : '持续中' }}<br />开始于 {{ display(j.end) }}
      {{ j.released ? '至 ' + display(j.released) : '' }}
    </div>
    <template v-if="!summary">
      <details v-if="j.approved && !j.replacedBy" open>
        <summary>跑道占用信息与授权</summary>
        <dl>
          <dt>实际占用时长</dt>
          <dd>{{ j.entered ? duration(j.entered, j.left || now) + ' 分钟' : '尚未进入' }}</dd>
          <dt v-if="!j.released">剩余时间</dt>
          <dd v-if="!j.released">{{ duration(now, j.end) }} 分钟</dd>
          <dt>{{ j.released && !j.entered ? '终止时间' : '退出确认时间' }}</dt><dd>{{ display(j.released) }}</dd>
          <dt>业务锁定</dt>
          <dd>{{ display(j.approved) }} 至 {{ display(j.released) }}</dd>
          <dt>授权来源</dt>
          <dd>{{ reviews.entry }} · 跑道禁区</dd>
          <dt>授权状态</dt>
          <dd>{{ j.released || now >= j.end ? '已结束' : validPermit(j, now) ? '有效' : '未生效' }}</dd>
          <dt>授权时段</dt>
          <dd v-if="!j.authorized">{{ j.released || now >= j.end ? '未授权' : '待登记进入' }}</dd>
          <dd v-else>
            {{ display(j.authorized > j.start ? j.authorized : j.start) }} 至
            {{ display(j.released && j.released < j.end ? j.released : j.end) }}
          </dd>
          <dt>关联设备</dt>
          <dd>
            {{ [...j.people, ...j.vehicles].map((m) => m.name + ' · ' + (m.device || '无绑定')).join('、') }}
          </dd>
        </dl>
      </details>
      <details
        v-for="g in groups"
        :key="g.title"
      >
        <summary>
          {{ g.title }} <small v-if="g.title === '预申请记录' && preMark">{{ preMark }}</small>
        </summary>
        <p v-if="!g.events.length">
          {{ g.title === '预申请记录' && j.way === '直接申请' ? '不适用' : '尚未办理' }}
        </p>
        <article v-for="(e, i) in g.events" :key="i">
          <strong>{{ e.label }} {{ e.question ? '' : e.data.result }}</strong>
          <p v-if="e.question">{{ e.question }}　{{ e.data.result }}</p>
          <p>{{ e.by }} · {{ display(e.at) }}</p>
          <p v-if="e.data.unit">
            {{ e.data.otherUnit || e.data.unit }} ·
            {{ e.data.causes?.join('、') || e.data.otherReason || e.data.reason }}<br />{{
              display(e.data.start)
            }}
            至 {{ display(e.data.end) }}
          </p>
          <p v-if="e.names">{{ e.action === 'review' ? '确认人员' : '作业人员' }}　{{ e.names }}</p>
          <p v-if="e.vehicles">作业车辆　{{ e.vehicles }}</p>
          <p v-if="e.data.time">{{ e.label }} · {{ display(e.data.time) }}</p>
          <p v-if="e.data.direction">运行方向 {{ e.data.direction }}　等待位置 {{ e.data.position }}</p>
          <p v-for="(ans, k) in e.data.answers" :key="k">{{ questions[k] }}　{{ ans }}</p>
          <p v-if="e.data.answers">{{ guidance }}</p>
          <p v-if="e.data.items">{{ e.data.items.join('、') }} {{ e.data.detail }}</p>
          <p v-if="e.data.code">适航　{{ e.data.result }} {{ e.data.unsafe }}　代码 {{ e.data.code }}</p>
          <template v-if="e.action === 'birds'"
            ><div v-for="(rows, k) in [e.data.seen, e.data.killed]" :key="k">
              <b>{{ k ? '击杀' : '发现' }}合计 {{ total(rows) }} 只</b>
              <p v-for="(bird, n) in rows" :key="n">
                {{ bird.name }}　{{ bird.count }} 只　{{ bird.note }}
              </p>
            </div></template
          >
          <p v-if="e.data.note">{{ e.action === 'terminate' ? '终止原因' : e.data.result === '不同意' ? '不同意原因' : '备注' }}　{{ e.data.note }}</p>
        </article>
      </details>
      <details :open="screen">
        <summary>{{ board?.actor.logs ? '业务时间轴与操作日志' : '业务时间轴' }}</summary>
        <article v-for="(e, i) in records" :key="i">
          <strong>{{ e.label }} {{ e.question ? '' : e.data.result }}</strong>
          <p v-if="e.question">{{ e.question }}　{{ e.data.result }}</p>
          <p>{{ display(e.at) }}　{{ e.by }}</p>
          <p>
            {{ stateLabel(e.from) || '新建' }} → {{ stateLabel(e.to) }}
            <span v-if="e.data.time"> · 业务时间 {{ display(e.data.time) }}</span>
          </p>
        </article>
      </details>
    </template>
  </div>
</template>
