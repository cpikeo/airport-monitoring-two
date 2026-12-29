<script setup lang="ts">
import { computed, ref } from 'vue'
import { X, ChevronLeft } from 'lucide-vue-next'
import { board, has } from './client'
import { overdue, display } from './domain'
import JobInfo from './JobInfo.vue'
import './common.css'
import './console.css'

const props = defineProps<{ screen?: boolean }>()
const shown = ref(false)
const selected = ref('')
const warnings = computed(() => {
  const data = board.value
  if (!data || !has('view')) return []
  return data.jobs.filter((job) => overdue(job, data.now) > 0).sort((a, b) => b.end.localeCompare(a.end))
})
const detail = computed(() => warnings.value.find((job) => job.id === selected.value))
const count = computed(() => warnings.value.filter((job) => !props.screen || job.released).length)
function showList() {
  selected.value = ''
  shown.value = true
}
</script>

<template>
  <button
    v-if="count || (!screen && has('view'))"
    class="rw-warnings"
    :class="{ dark: screen }"
    @click="showList"
  >
    {{ screen ? '跑道超时历史' : '跑道占用超时' }}（{{ count }}）
  </button>
  <Teleport to="body">
    <div v-if="shown && board && has('view')" class="rw warning-host" :class="{ 'rw-screen': screen }">
      <div class="rw-mask" @click.self="shown = false" @keydown.esc="shown = false">
        <section class="rw-dialog" role="dialog" aria-modal="true" aria-label="跑道占用超时">
          <header>
            <button v-if="detail" aria-label="返回列表" @click="selected = ''"><ChevronLeft /></button>
            跑道占用超时
            <button aria-label="关闭" @click="shown = false"><X /></button>
          </header>
          <div class="rw-scroll">
            <JobInfo v-if="detail" :job="detail" :screen="screen" />
            <template v-else>
              <p v-if="!count" class="muted">暂无超时记录</p>
              <button
                v-for="job in warnings.filter((j) => !screen || j.released)"
                :key="job.id"
                class="warning-row"
                @click="selected = job.id"
              >
                <strong>{{ job.unit }} · {{ job.reason }}</strong>
                <b :class="job.released ? 'muted' : 'danger'"
                  >{{ job.released ? '已结束' : '持续中' }} · {{ overdue(job, board.now) }} 分钟</b
                >
                <span>{{ display(job.end) }} 至 {{ job.released ? display(job.released) : '现在' }}</span>
              </button>
            </template>
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.rw-warnings {
  background: none;
  color: #165dff;
  border: none;
  cursor: pointer;
  font-size: 14px;
  margin-left: auto;
}
.rw-warnings.dark {
  color: #79dfff;
  text-align: right;
  margin: 4px 8px;
}
.warning-host.rw {
  position: fixed;
  inset: 0;
  z-index: 1250;
}
.rw .warning-row {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  white-space: normal;
  text-align: left;
  width: 100%;
  padding: 14px;
  background: var(--soft);
  margin-bottom: 10px;
}
.warning-row span {
  width: 100%;
  color: var(--muted);
}
</style>
