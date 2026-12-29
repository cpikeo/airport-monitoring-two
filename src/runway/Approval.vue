<script setup lang="ts">
import { ref, computed } from 'vue'
import { emptyForm, entryChecks, exitChecks, review, type Job } from './domain'
import { board, commandKey, sending, submit, problem } from './client'
import Options from './Options.vue'
import Roster from './Roster.vue'
import RequestSummary from './RequestSummary.vue'
const props = defineProps<{ job: Job; submitLabel: string; screen?: boolean }>()
const emit = defineEmits<{ saved: []; close: [] }>()
const kind = computed(() => review(props.job)!)
const version = props.job.history.length,
  key = commandKey()
const f = ref({
  ...emptyForm(),
  people: board.value!.people.some(m => m.id === board.value!.actor.person) ? [board.value!.actor.person] : [],
  result: kind.value === 'exit' ? '确认退出' : '',
})
const error = ref('')
async function save() {
  try {
    await submit('review', { ...f.value, note: f.value.result === '不同意' ? f.value.note : '' }, props.job, version, key)
    emit('saved')
  } catch (e) {
    error.value = (e as Error).message
  }
}
</script>
<template>
  <form class="rw-review" @submit.prevent="save">
    <RequestSummary :job="job" :exit="kind === 'exit'" :screen="screen" />
    <Options v-model="f.result" :title="kind === 'exit' ? '确认结果' : '审批结果'"
      :options="kind === 'exit' ? ['确认退出', '不同意'] : ['同意', '不同意']" />
    <template v-if="kind !== 'pre' && f.result && f.result !== '不同意'">
      <Options v-model="f.items" multi title="塔台确认事项" :options="kind === 'exit' ? exitChecks : entryChecks" />
      <p v-if="!screen" class="muted">标识灯只记录人工操作，不控制设备。</p>
      <Roster v-model="f.people" :members="board!.people" title="确认人员"
        :compact="screen" :expanded="screen" :reveal-on-mount="kind === 'entry'" />
    </template>
    <label v-if="f.result === '不同意'">不同意原因 <em>*</em>
      <textarea v-model="f.note" maxlength="200" required placeholder="请填写不同意的原因，限200字" />
      <span v-if="screen" class="rw-note-count" aria-hidden="true">{{ f.note.length }}/200</span>
    </label>
    <p v-if="error || problem" class="danger" role="alert">{{ error || problem }}</p>
    <footer class="rw-submit">
      <button type="button" @click="emit('close')">返回</button>
      <button class="primary" :disabled="sending || !!problem || !f.result">
        {{ sending ? '提交中…' : !screen && kind === 'exit' && f.result === '确认退出' ? '确认退出' : submitLabel }}
      </button>
    </footer>
  </form>
</template>
