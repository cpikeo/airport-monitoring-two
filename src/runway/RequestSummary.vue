<script setup lang="ts">
import { computed } from 'vue'
import { display, last, names, questions, type Job } from './domain'

const props = defineProps<{ job: Job; exit: boolean; screen?: boolean }>()
const application = computed(() => last(props.job, props.job.way === '预申请' ? 'pre' : 'direct')?.data)
const linked = computed(() => last(props.job, 'linked')?.data)
const prep = computed(() => last(props.job, 'prep')?.data.answers)
const result = computed(() => last(props.job, 'exit')?.data)
</script>

<template>
  <section class="rw-request" :class="{ 'rw-exit-request': exit }">
    <h3>申请信息</h3>
    <dl>
      <div><dt>业务类型</dt><dd>{{ job.patrol ? '场务巡检' : '普通作业' }}</dd></div>
      <div><dt>申请方式</dt><dd>{{ job.way }}</dd></div>
      <div><dt>申请单位</dt><dd>{{ job.unit }}</dd></div>
      <div><dt>申请人员</dt><dd>{{ job.applicant }}</dd></div>
      <div class="wide"><dt>申请原因</dt><dd>{{ job.reason }}</dd></div>
      <div><dt>进入人员</dt><dd>{{ names(job.people) }}</dd></div>
      <div><dt>进入车辆</dt><dd>{{ names(job.vehicles) }}</dd></div>
      <div><dt>计划开始</dt><dd>{{ display(job.start) }}</dd></div>
      <div><dt>计划结束</dt><dd>{{ display(job.end) }}</dd></div>
      <div><dt>申请进入时间</dt><dd>{{ display(linked?.time || (job.way === '直接申请' ? job.start : undefined)) }}</dd></div>
      <div v-if="exit"><dt>实际进入时间</dt><dd>{{ display(job.entered) }}</dd></div>
      <div><dt>申请备注</dt><dd>{{ application?.note || '—' }}</dd></div>
      <div v-if="linked"><dt>进入备注</dt><dd>{{ linked.note || '—' }}</dd></div>
    </dl>
    <details v-if="job.patrol && !exit">
      <summary>巡检准备</summary>
      <p v-for="(q,i) in questions" :key="q">{{ q }}　<strong>{{ prep?.[i] || '—' }}</strong></p>
    </details>
    <details v-if="exit && result" open>
      <summary>{{ job.patrol ? '退出适航报告' : '退出信息' }}</summary>
      <dl>
        <template v-if="job.patrol">
          <div><dt>检查结果</dt><dd>{{ result.items?.join('、') }}</dd></div>
          <div><dt>其他检查情况</dt><dd>{{ result.detail || '—' }}</dd></div>
          <div><dt>适航情况</dt><dd :class="{ danger: result.result === '否' }">{{ result.result === '是' ? '适航' : '不适航' }}</dd></div>
          <div><dt>跑道状况代码</dt><dd>{{ result.code }}</dd></div>
          <div v-if="result.unsafe" class="wide"><dt>不适航原因</dt><dd>{{ result.unsafe }}</dd></div>
        </template>
        <div><dt>实际退出时间</dt><dd>{{ display(job.left) }}</dd></div>
        <div><dt>关闭标识灯</dt><dd>待人工确认</dd></div>
        <div class="wide"><dt>退出备注</dt><dd>{{ result.note || '—' }}</dd></div>
      </dl>
    </details>
  </section>
</template>

<style scoped>
.rw-request h3 { margin: 0 0 10px; font-size: 1.05em; border-left: 3px solid var(--blue); padding-left: 10px; }
dl { margin: 0 0 12px; display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 10px 18px; padding: 14px; border-radius: 8px; background: var(--soft); }
dl div { display: flex; flex-wrap: wrap; gap: 3px 10px; }
dt { color: var(--muted); min-width: 6em; }
dd { margin: 0; overflow-wrap: anywhere; }
.wide { grid-column: 1/-1; }
details { margin: 0 0 14px; }
.rw-admin .rw-exit-request dl { gap: 5px 14px; padding: 10px 14px; margin-bottom: 8px; }
.rw-admin .rw-exit-request h3 { margin-bottom: 6px; }
.rw-admin .rw-exit-request details { margin-bottom: 8px; }
</style>
