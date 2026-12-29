<script setup lang="ts">
import { computed, ref } from 'vue'
import { board, has, sending, submit } from './client'
import { canTerminate, display, emptyForm, names, type Job } from './domain'

const props = defineProps<{ job: Job; screen?: boolean }>()
const eligible = computed(() => board.value && has('entry') && canTerminate(props.job, board.value.now))
const dialog = ref<HTMLDialogElement>()
const checked = ref(false)
const reason = ref('')
const error = ref('')
let version = 0
function open() {
  checked.value = false
  reason.value = error.value = ''
  version = props.job.history.length
  dialog.value?.showModal()
}
async function confirm() {
  if (!eligible.value || !checked.value || !reason.value.trim() || sending.value) return
  try {
    await submit('terminate', { ...emptyForm(), result: '已核实未进入', note: reason.value.trim() }, props.job, version)
    dialog.value?.close()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '提交失败，请刷新后重试'
  }
}
</script>

<template>
  <template v-if="eligible">
    <button class="terminate" type="button" @click="open">未进入终止</button>
    <dialog ref="dialog" class="verify-entry" :class="{ screen }" @cancel="sending && $event.preventDefault()">
      <h3>确认终止未进入作业</h3>
      <p>{{ job.unit }} · {{ job.reason }}<br>{{ display(job.start) }} 至 {{ display(job.end) }}</p>
      <p>人员 {{ names(job.people) }}<br>车辆 {{ names(job.vehicles) || '无' }}</p>
      <p>终止将解除跑道锁定。如有人员或车辆已进入，请勿终止，请联系申请人补登。</p>
      <label><input v-model="checked" type="checkbox"> 已核实所有人员和车辆均未进入跑道</label>
      <textarea v-model="reason" rows="3" maxlength="200" aria-label="终止原因" placeholder="请填写终止原因，限 200 字" />
      <p v-if="error" role="alert">{{ error }}</p>
      <div>
        <button type="button" :disabled="sending" @click="dialog?.close()">取消</button>
        <button class="terminate" type="button" :disabled="sending || !checked || !reason.trim()" @click="confirm">确认终止</button>
      </div>
    </dialog>
  </template>
</template>

<style scoped>
.verify-entry { width:min(440px,90vw); margin:auto; padding:24px; border:1px solid #91bdec; border-radius:12px; color:#152b43; background:white; font-size:16px; line-height:1.55; text-align:left; overflow-wrap:anywhere }
.verify-entry.screen { color:#eaf7ff; background:#082441 }
.verify-entry::backdrop { background:#00173399 }
.verify-entry p { margin:12px 0 }
.verify-entry textarea { display:block; width:100%; margin:14px 0; padding:10px; border:1px solid #8ea5be; border-radius:6px; background:transparent; color:inherit }
.verify-entry div { display:flex; justify-content:flex-end; gap:12px }
.verify-entry button, button.terminate { border-radius:5px; padding:7px 16px; cursor:pointer }
button.terminate { color:white; background:#c63b34; border:1px solid #d54c43 }
.verify-entry button:disabled { opacity:.55; cursor:not-allowed }
.verify-entry [role=alert] { color:#ed6244 }
</style>
