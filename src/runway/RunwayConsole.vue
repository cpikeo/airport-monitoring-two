<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import {
  PlaneTakeoff,
  ClipboardCheck,
  Route,
  Eye,
  Search,
  RefreshCw,
  X,
  ArrowUpDown,
  ShieldCheck,
  CalendarClock,
  LogIn,
  LogOut,
  ChevronLeft,
  ChevronRight,
} from 'lucide-vue-next'
import type { RealtimeState } from '../composables/useRealtime'
import AdminSelect from '../components/AdminSelect.vue'
import AdminDateRangePicker from '../components/AdminDateRangePicker.vue'
import {
  board,
  has,
  api,
  refresh,
  notice,
  message,
  problem,
  directoryReadOnly,
  transferDirectory,
} from './client'
import {
  display,
  names,
  overdue,
  states,
  steps,
  stage,
  last,
  total,
  review,
  reviews,
  screenReviews,
  stateLabel,
  permissions,
  type Review,
  type Job,
  type Right,
} from './domain'
import { birdDetails } from './timeline'
import { compareJobs } from './jobLists'
import RunwayDetails from './RunwayDetails.vue'
import Approval from './Approval.vue'
import TerminateEntry from './TerminateEntry.vue'
import JobInfo from './JobInfo.vue'
import Track from './Track.vue'
import './common.css'
import './console.css'
import './screen-review.css'
const props = defineProps<{ realtime: RealtimeState; patrol?: boolean; screen?: boolean }>()
const queues = { pre: CalendarClock, entry: LogIn, exit: LogOut }
const queueTitle = (r: Review) => props.screen ? screenReviews[r] : reviews[r]
const queueTools = computed(() => (Object.keys(queues) as Review[])
  .filter(r => has(r) || (has('view') && has('all')))
  .map(r => ({ key: r, icon: queues[r], title: queueTitle(r), count: queue(r).length })))
const blank = () => ({
  state: '',
  unit: '',
  type: '',
  person: '',
  start: '',
  end: '',
  reason: '',
  stage: '',
})
const draft = ref(blank()),
  filter = ref(blank()),
  asc = ref(false),
  page = ref(1),
  error = ref('')
const selected = ref(''),
  mode = ref<'' | 'detail' | 'approve' | 'track' | 'permissions' | 'empty'>(''),
  category = ref<Review>('pre')
const choices = ref<Right[]>([])
const device = ref('')
const busyLabel = computed(() => {
  const state = board.value?.busy || '空闲'
  return state.startsWith('待') ? stateLabel(state) : '跑道' + state
})
const title = computed(() => (props.patrol ? '场务巡检管理' : '跑道进出管理'))
const records = computed(() => (board.value?.jobs || []).filter((j) => (props.patrol ? j.patrol : !!j.way)))
const rows = computed(() => {
  const f = filter.value
  return records.value
    .filter(
      (j) =>
        (!f.state || f.state === j.state) &&
        (!f.type || j.patrol === (f.type === '场务巡检')) &&
        (!f.stage || steps[stage(j)] === f.stage) &&
        j.unit.includes(f.unit.trim()) &&
        j.reason.includes(f.reason.trim()) &&
        [j.applicant, ...j.people.map((m) => m.name)].some((n) => n.includes(f.person.trim())) &&
        (!f.start || j.end.slice(0, 10) >= f.start) &&
        (!f.end || (!!j.start && j.start.slice(0, 10) <= f.end))
    )
    .sort((a, b) => compareJobs(a, b, !!props.patrol, asc.value))
})
const pages = computed(() => Math.max(1, Math.ceil(rows.value.length / 10)))
const visiblePages = computed(() => {
  const first = Math.max(1, Math.min(page.value - 2, pages.value - 4))
  return Array.from({ length: Math.min(pages.value, 5) }, (_, i) => first + i)
})
const tableRegion = ref<HTMLElement>()
watch(pages, (n) => (page.value = Math.min(n, page.value)))
watch([page, filter, asc], () => tableRegion.value?.scrollTo(0, 0))
async function refreshList() {
  await refresh()
  if (!problem.value) notice('列表已刷新')
}
function query() {
  filter.value = { ...draft.value }
  page.value = 1
}
function reset() {
  draft.value = blank()
  query()
}
function queue(r: Review) {
  return (board.value?.jobs || []).filter((j) => review(j) === r)
}
const pending = computed(() => queue(category.value))
const screenReview = computed(() => props.screen && mode.value === 'approve')
const current = computed(() => board.value?.jobs.find((j) => j.id === selected.value))
function open(j: Job, m: 'detail' | 'approve' | 'track' = 'detail') {
  selected.value = j.id
  mode.value = m
  error.value = ''
  if (m === 'approve') category.value = review(j)!
}
function openCurrent(target = '') {
  if (board.value?.lock) {
    device.value = target
    open(board.value.lock, target && has('track') ? 'track' : 'detail')
  } else mode.value = 'empty'
}
defineExpose({ openCurrent })
function openQueue(r: Review) {
  const first = queue(r)[0]
  if (!first) {
    notice('当前暂无待办任务')
    return
  }
  open(first, 'approve')
}
function close() {
  mode.value = ''
  selected.value = ''
  error.value = ''
  device.value = ''
}
function approved() {
  if (!props.screen || !pending.value.length) close()
}
watch(pending, (items) => {
  if (mode.value === 'approve' && !items.some((j) => j.id === selected.value)) {
    if (props.screen && items.length) open(items[0], 'approve')
    else close()
  }
})
watch(() => board.value?.lock?.id, (id) => {
  if (!props.screen || !['detail', 'track'].includes(mode.value)) return
  if (id && board.value?.lock?.retryOf === selected.value) selected.value = id
  else if (id !== selected.value) close()
})
watch(() => props.patrol, () => {
  close()
  reset()
  asc.value = false
})
const detailPage = computed(() => !props.screen && (mode.value === 'detail' || mode.value === 'track'))
async function grant() {
  try {
    await api('grants', choices.value)
    await refresh()
    close()
    notice('权限已更新')
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function transfer() {
  if (
    !window.confirm(
      '将用本浏览器的人员、车辆、设备和用户权限替换跑道服务的现有档案，其他浏览器将停止同步。确认接管？'
    )
  )
    return
  try {
    await transferDirectory()
    notice('本浏览器已接管档案同步')
  } catch (e) {
    error.value = (e as Error).message
  }
}
function escapeKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}
onMounted(() => window.addEventListener('keydown', escapeKey))
onBeforeUnmount(() => window.removeEventListener('keydown', escapeKey))
const late = computed(() => (board.value?.lock ? overdue(board.value.lock, board.value.now) : 0))
const stateOptions = [{ label: '全部', value: '' }, ...states.map(value => ({ value, label: stateLabel(value) }))]
const all = (a: string[]) => [{ label: '全部', value: '' }, ...a]
function openPermissions() {
  choices.value = [...(board.value?.grants ?? [])]
  mode.value = 'permissions'
}
function toggleOrder() {
  asc.value = !asc.value
  page.value = 1
}
</script>
<template>
  <div :class="screen ? 'rw rw-screen' : 'rw-admin alarm-management'">
    <div v-if="problem" class="rw-alert">{{ problem }}</div>
    <template v-if="board">
      <Teleport v-if="screen" defer to="#dashboard-map-tools">
        <span v-if="has('status')" class="rw-status" :role="board.lock ? 'button' : 'status'"
          :tabindex="board.lock ? 0 : undefined" :title="board.lock ? '查看跑道占用详情' : undefined"
          :class="{ occupied: board.busy !== '空闲', late }"
          @click="board.lock && openCurrent()" @keydown.enter="board.lock && openCurrent()"
          @keydown.space.prevent="board.lock && openCurrent()">
          {{ late ? '跑道占用超时' : busyLabel }}
          <small v-if="late">超时 {{ late }} 分钟</small>
        </span>
        <button v-for="tool in queueTools" :key="tool.key" type="button" class="rw-queue-tool" :class="{ 'has-pending': tool.count > 0 }"
          :title="tool.title" :aria-label="tool.title + '，' + tool.count + ' 条待办'"
          :aria-haspopup="tool.count ? 'dialog' : undefined" @click="openQueue(tool.key)">
          <component :is="tool.icon" :size="20" aria-hidden="true" />
          <b v-if="tool.count" aria-hidden="true">{{ tool.count > 99 ? '99+' : tool.count }}</b>
        </button>
      </Teleport>
      <RunwayDetails v-if="detailPage && current" :key="current.id" :job="current" :now="board.now"
        :patrol="patrol" :realtime="realtime" :show-track="mode === 'track'"
        @back="close" @approve="open(current, 'approve')" />
      <template v-else-if="!screen">
        <section class="alarm-workspace-card rw-work" :aria-label="title">
          <form class="alarm-filter-form" :aria-label="title + '查询'" @submit.prevent="query()">
            <div class="alarm-filter-grid">
              <AdminSelect
                v-if="!patrol"
                v-model="draft.type" clearable
                label="业务类型"
                :options="all(['普通作业', '场务巡检'])"
              />
              <AdminSelect v-else v-model="draft.stage" clearable label="巡检阶段" :options="all(steps)" />
              <label><span>申请单位</span><input type="search" v-model="draft.unit" placeholder="请输入单位" /></label>
              <AdminSelect v-model="draft.state" clearable label="业务状态" :options="stateOptions" />
              <label><span>申请 / 进入人员</span><input type="search" v-model="draft.person" placeholder="请输入姓名" /></label>
              <AdminDateRangePicker v-model:start="draft.start" v-model:end="draft.end" label="计划时段" />
              <label><span>申请原因</span><input type="search" v-model="draft.reason" placeholder="请输入原因" /></label>
            </div>
            <div class="alarm-filter-actions">
              <button type="submit" class="review-primary"><Search :size="15" />查询</button>
              <button type="button" class="review-secondary" @click="reset"><RefreshCw :size="14" />重置</button>
            </div>
          </form>
          <div class="alarm-list-toolbar">
            <h3>{{ patrol ? '巡检记录' : '进出业务' }}</h3>
            <div class="rw-list-tools">
              <template v-if="!patrol">
                <button v-if="has('status')" type="button" class="review-secondary" @click="openCurrent()">
                  <PlaneTakeoff :size="16" />{{ busyLabel }}<span v-if="late">超时 {{ late }} 分钟</span>
                </button>
                <button v-if="board.actor.admin" type="button" class="review-secondary" @click="openPermissions">
                  <ShieldCheck :size="16" />业务权限{{ directoryReadOnly ? ' · 档案只读' : '' }}
                </button>
                <a href="#/mobile" target="_blank" rel="opener">移动端办理 ↗</a>
              </template>
              <button type="button" class="review-secondary" @click="refreshList"><RefreshCw :size="15" />刷新</button>
            </div>
          </div>
          <div ref="tableRegion" class="alarm-table-wrap" role="region" :aria-label="title + '列表'" tabindex="0">
            <table class="admin-alarm-table rw-table">
              <thead>
                <tr>
                  <th>{{ patrol ? '巡检阶段' : '业务类型' }} / 方式</th>
                  <th>申请单位 / 原因</th>
                  <th>申请人 / 作业人员</th>
                  <th>作业车辆</th>
                  <th>计划时段</th>
                  <th>实际进出</th>
                  <th v-if="patrol">发现 / 击杀</th>
                  <th>适航</th>
                  <th>业务状态</th>
                  <th>占用超时</th>
                  <th :aria-sort="asc ? 'ascending' : 'descending'">
                    <button type="button" class="rw-sort" @click="toggleOrder">
                      更新时间 <ArrowUpDown :size="13" />
                    </button>
                  </th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in rows.slice((page - 1) * 10, page * 10)" :key="r.id">
                  <td>
                    {{
                      patrol
                        ? r.state === '已完成'
                          ? '已完成'
                          : steps[stage(r)]
                        : r.patrol
                          ? '场务巡检'
                          : '普通作业'
                    }}<small>{{ r.way || '—' }}</small>
                  </td>
                  <td>
                    {{ r.unit || '—' }}<small>{{ r.reason || '—' }}</small>
                  </td>
                  <td>
                    {{ r.applicant }}<small>{{ names(r.people) }}</small>
                  </td>
                  <td>{{ names(r.vehicles) }}</td>
                  <td>
                    {{ display(r.start) }}<small>{{ display(r.end) }}</small>
                  </td>
                  <td>
                    {{ display(r.entered) }}<small>{{ display(r.left) }}</small>
                  </td>
                  <td v-if="patrol">
                    {{ total(birdDetails(r)?.seen) ?? '—' }} /
                    {{ total(birdDetails(r)?.killed) ?? '—' }}
                  </td>
                  <td>{{ r.patrol ? last(r, 'exit')?.data.result || '—' : '—' }}</td>
                  <td>
                    <span
                      class="alarm-table-state"
                      :class="{
                        waiting: review(r),
                        declined: r.state.endsWith('不同意'),
                        finished: r.state === '已完成',
                      }"
                      >{{ stateLabel(r.state) }}</span
                    >
                  </td>
                  <td>
                    <button v-if="overdue(r, board.now)" class="rw-overdue" @click="open(r)">
                      {{ overdue(r, board.now) }} 分钟 · {{ r.released ? '已结束' : '持续中' }}</button
                    ><span v-else>—</span>
                  </td>
                  <td>{{ display(r.updated) }}</td>
                  <td>
                    <div class="alarm-row-actions">
                      <button title="查看详情" @click="open(r)"><Eye :size="16" /></button>
                      <button
                        v-if="!patrol && review(r) && has(review(r)!)"
                        :title="reviews[review(r)!]"
                        @click="open(r, 'approve')"
                      >
                        <ClipboardCheck :size="16" />
                      </button>
                      <button v-if="has('track') && r.way" title="人员车辆轨迹" @click="open(r, 'track')">
                        <Route :size="16" />
                      </button>
                    </div>
                  </td>
                </tr>
                <tr v-if="!rows.length">
                  <td :colspan="patrol ? 12 : 11" class="alarm-empty">
                    {{ records.length ? '暂无符合条件的记录' : '暂无业务记录' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="alarm-pagination">
            <span aria-live="polite">共 {{ rows.length }} 条</span>
            <nav :aria-label="title + '分页'">
              <button type="button" aria-label="上一页" :disabled="page <= 1" @click="page--"><ChevronLeft :size="16" /></button>
              <button v-for="n in visiblePages" :key="n" type="button" :aria-label="'第 ' + n + ' 页'"
                :aria-current="page === n ? 'page' : undefined" @click="page = n">{{ n }}</button>
              <button type="button" aria-label="下一页" :disabled="page >= pages" @click="page++"><ChevronRight :size="16" /></button>
            </nav>
          </div>
        </section>
      </template>
      <div v-if="mode && !detailPage" class="rw-mask" :class="{ rw: !screen, 'rw-review-mask': screenReview }" @click.self="close">
        <section
          class="rw-dialog"
          role="dialog"
          aria-modal="true"
          :class="screenReview ? ['rw-screen-review', `rw-${category}-dialog`] : []"
          :aria-label="mode === 'approve' ? queueTitle(category) : undefined"
        >
          <header>
            {{
              mode === 'approve'
                ? queueTitle(category)
                : mode === 'permissions'
                  ? '内置账号业务权限'
                  : mode === 'empty'
                    ? '跑道状态'
                    : screen && mode === 'detail' ? '跑道占用详情' : title + ' · 详情'
            }}<button aria-label="关闭" @click="close"><X :size="screenReview ? 32 : 19" /></button>
          </header>
          <div class="rw-body">
            <nav v-if="screenReview">
              <div class="rw-queue-head">待办列表 <b>{{ pending.length }}</b></div>
              <button
                v-for="r in pending"
                :key="r.id"
                :class="{ active: selected === r.id }"
                :aria-current="selected === r.id ? 'true' : undefined"
                @click="open(r, 'approve')"
              >
                <strong>{{ r.unit }} · {{ r.reason || (r.patrol ? '场务巡检' : '普通作业') }}</strong>
                <span>{{ r.applicant }}</span>
                <small>计划开始　{{ display(r.start) }}</small>
              </button>
            </nav>
            <div :key="selected" class="rw-scroll">
              <template v-if="mode === 'permissions'">
                <div v-if="directoryReadOnly" class="rw-alert">
                  档案由另一浏览器同步，本机的用户和设备修改不会发布到跑道服务。<button @click="transfer">
                    接管同步
                  </button>
                </div>
                <p>系统管理员拥有全部三类塔台审批权限。直接申请权限可单独设置。</p>
                <label v-for="k in ['direct', 'pre', 'entry', 'exit'] as const" :key="k">
                  <input v-model="choices" type="checkbox" :value="k" :disabled="k !== 'direct'" />{{ permissions[k] }}</label
                >
                <p class="danger">{{ error }}</p>
                <button class="primary" @click="grant">保存权限</button>
              </template>
              <p v-else-if="mode === 'empty'">
                {{ board.busy === '空闲' ? '当前跑道未占用' : '当前' + busyLabel + '，无作业详情查看权限' }}
              </p>
              <template v-else-if="current">
                <Approval
                  v-if="!patrol && mode === 'approve' && review(current) && has(review(current)!)"
                  :key="current.id + current.history.length"
                  :job="current"
                  :screen="screen"
                  :submit-label="screen ? '提交' : '提交审批'"
                  @close="close" @saved="approved" />
                <template v-else>
                  <TerminateEntry v-if="screen" :key="current.id" :job="current" screen />
                  <JobInfo :job="current" :screen="screen" />
                  <button v-if="has('track') && current.way" @click="mode = mode === 'track' ? 'detail' : 'track'">
                    <Route :size="16" />人员车辆轨迹
                  </button>
                  <Track
                    v-if="mode === 'track' && has('track')"
                    :key="current.id"
                    :job="current"
                    :device="device"
                    :realtime="realtime"
                  /> </template
              ></template>
              <p v-else class="rw-blank">当前暂无待办</p>
            </div>
          </div>
        </section>
      </div>
      <div v-if="message" class="rw-toast" role="status">{{ message }}</div>
    </template>
  </div>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
