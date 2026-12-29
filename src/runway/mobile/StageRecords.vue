<script setup lang="ts">
import { computed } from 'vue'
import { Bird, Clock3, Crosshair, FileText, UserRound, ClipboardList, Link, Route } from 'lucide-vue-next'
import JobSummary from './JobSummary.vue'
import { CellGroup as VanCellGroup, Icon as VanIcon } from 'vant'
import { display, stateLabel, questions, total, type Job, type Step } from '../domain'
import { eventFields, timelineRecords } from '../timeline'

const props = defineProps<{ job: Job; index: number; title: string; events: Step[] }>()
const records = computed(() => timelineRecords(props.events, props.job.patrol))
const skipped = computed(() => !props.job.patrol && props.index === 0 && props.job.way === '直接申请')
</script>

<template>
  <JobSummary :job="job" />
  <VanCellGroup inset class="flow-card flow-history" :aria-label="title + '办理记录'">
    <header class="section-heading">
      <component :is="index === 0 ? ClipboardList : Route" aria-hidden="true" />
      <h3>{{ title }}</h3>
    </header>
    <p v-if="!records.length" class="empty">
      <VanIcon name="info-o" />{{ skipped ? '直接申请，已跳过预申请' : '此节点暂无办理记录' }}
    </p>
    <article v-for="(event, i) in records" :key="i" :class="{ rejected: event.data.result === '不同意' }">
      <header class="event-heading">
        <div>
          <h4>{{ event.label }}</h4>
          <p class="meta">
            <span><UserRound />{{ event.by }}</span>
            <time :datetime="event.at"><Clock3 />{{ display(event.at) }}</time>
          </p>
        </div>
        <span v-if="event.data.result && !event.data.code && !event.question" class="outcome">{{ event.data.result }}</span>
      </header>
      <div class="event-data">
        <div v-for="[label, value] in eventFields(event)" :key="label" class="item">
          <span>{{ label }}：</span>{{ value }}
        </div>
        <div v-if="event.to !== event.from" class="item change"><Link />{{ stateLabel(event.from) || '新建' }} → {{ stateLabel(event.to) }}</div>
      </div>
      <p v-for="(answer, n) in event.data.answers" :key="n" class="answer">
        <span>{{ questions[n] }}</span><b>{{ answer }}</b>
      </p>
      <p v-if="event.question && event.data.result" class="answer">
        <span>{{ event.question }}</span><b>{{ event.data.result }}</b>
      </p>
      <template v-if="event.action === 'birds'">
        <div v-for="(rows, n) in [event.data.seen, event.data.killed]" :key="n" class="birds">
          <component :is="n ? Crosshair : Bird" aria-hidden="true" :stroke-width="1.7" />
          <div>
            <b>{{ n ? '击杀' : '发现' }}合计 {{ total(rows) }}只</b>
            <p v-for="(bird, k) in rows" :key="k">{{ bird.name }} {{ bird.count }}只　{{ bird.note }}</p>
          </div>
        </div>
      </template>
      <p v-if="event.data.note" class="event-note">
        <FileText aria-hidden="true" /><span>{{ event.data.result === '不同意' ? '不同意原因' : '备注' }}：</span>{{ event.data.note }}
      </p>
    </article>
  </VanCellGroup>

  <JobSummary v-if="index === 1 && job.approved && !job.replacedBy" :job="job" admission />
</template>

<style scoped>
.flow-history { --text: max(12px, 2.65cqw); --heading: max(14px, 3.1cqw); --meta: max(11px, 2.5cqw); --space: 3cqw; }
article { position: relative; margin-left: 2.35cqw; padding: 0 0 var(--space) 4.8cqw; border-left: 2px solid #cbdefb; font-size: var(--text); line-height: 1.3; }
article:first-of-type { margin-top: max(10px, 1.9cqw); }
.flow-history article:last-child { padding-bottom: 0; border-color: transparent; }
article::before { content: ''; position: absolute; left: -1px; top: calc(var(--heading) * .7); transform: translate(-50%,-50%); width: max(8px, 2.3cqw); aspect-ratio: 1; border-radius: 50%; background: linear-gradient(#1386ff,#0053fe); box-shadow: 0 0 0 max(2px,.36cqw) #dfecff; }
p, h4 { margin: 0; }
.event-heading, .answer { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; }
h4 { font-size: var(--heading); display: flex; align-items: center; gap: 1.8cqw; }
.meta { display: flex; flex-wrap: wrap; column-gap: 2cqw; font-size: var(--meta); color: #4d658c; margin-top: 1cqw; }
.meta > *, .change { display: flex; align-items: center; gap: .3em; }
.meta svg, .change svg, .event-note svg { width: 1.15em; height: 1.15em; flex: none; }
.outcome, .answer b { color: #055dff; font-weight: bold; white-space: nowrap; }
.rejected .outcome { color: #cd2938; background: #ffebee; }
.rejected::before { background: #e45454; box-shadow: 0 0 0 3px #ffeded; }
.event-data, .birds, .event-note, .answer { margin: 1.4cqw 0 0; border-radius: 1.3cqw; background: var(--strip); padding: 1cqw 2.5cqw; }
.flow-history .event-data:empty { display: none; }
.item, .answer, .event-note { line-height: 1.45; padding-block: 1cqw; }
.item + .item { border-top: 1px solid #dfe9f7; }
.item span, .change, .answer span, .event-note span { color: #344f76; }
.event-note, .birds { display: flex; gap: .5em; align-items: center; }
.event-note span { flex: none; }
.event-note svg { color: #385782; }
.birds { min-height: 7.15cqw; gap: 2.3cqw; }
.birds svg { flex: none; width: 3.5em; height: 2em; padding-right: 1em; color: #2164c7; border-right: 1px solid #c0d1e7; }
.birds p { font-size: var(--meta); margin-top: .15em; }
.empty { margin: 1.4em 0; text-align: center; color: #627895; }
.empty i { margin-right: 6px; }
</style>
