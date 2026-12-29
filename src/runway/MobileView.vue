<script setup lang="ts">
import { computed, ref, nextTick, watch, onBeforeUnmount } from 'vue'
import {
  CalendarClock,
  LogIn,
  LogOut,
  ClipboardCheck,
  Plus,
  Play,
  History, CalendarDays, UserRound, Binoculars, Building2, Bird, ShieldCheck, TowerControl, Zap, Lightbulb,
} from 'lucide-vue-next'
import {
  NavBar as VanNavBar,
  ConfigProvider as VanConfigProvider,
  CellGroup as VanCellGroup,
  Cell as VanCell,
  Grid as VanGrid,
  GridItem as VanGridItem,
  Tabbar as VanTabbar,
  TabbarItem as VanTabbarItem,
  Icon as VanIcon,
  Field as VanField,
  Form as VanForm,
  Button as VanButton,
  Tag as VanTag,
  Tab as VanTab,
  Tabs as VanTabs,
  Empty as VanEmpty,
  Dialog as VanDialog,
  NoticeBar as VanNoticeBar,
  showToast,
  closeToast,
} from 'vant'
import vantStyle from 'vant/lib/index.css?inline'
import {
  board,
  has,
  submit,
  sending,
  problem,
  message,
  challenge,
  mobileLogin,
  disconnect,
  commandKey,
} from './client'
import {
  actions,
  stateLabel,
  display,
  names,
  next,
  done,
  emptyForm,
  last,
  review,
  retryable,
  refused,
  steps,
  overdue,
  type Job,
  type Action,
} from './domain'
import { birdRows } from './timeline'
import { awaitingExit } from './jobLists'
import JobSummary from './mobile/JobSummary.vue'
import FlowSteps from './mobile/FlowSteps.vue'
import PatrolArt from './mobile/PatrolArt.vue'
import JobFlow from './mobile/JobFlow.vue'
import JobForm from './mobile/JobForm.vue'
import './mobile.css'
// Vant's base stylesheet resets body, list and link styles. Keep it on this route only.
const style = document.createElement('style')
style.textContent = vantStyle
document.head.prepend(style)
onBeforeUnmount(() => {
  closeToast()
  style.remove()
})
defineProps<{ platform: boolean }>()
defineEmits<{ logout: [] }>()
const pages = {
  home: '保山机场5G-A防侵入监测平台',
  entry: '进入跑道申请',
  leave: '退出跑道申请',
  mine: '我的业务',
  patrol: '场务巡检',
  active: '继续办理',
  history: '历史记录',
  detail: '业务详情',
  me: '我的',
  ...actions,
}
type Page = keyof typeof pages
const page = ref<Page>('home'),
  id = ref(''),
  tab = ref('全部'),
  error = ref(''),
  version = ref(0),
  key = ref(''),
  pane = ref<HTMLElement>()
const previewStage = ref<number>()
const showFlow = computed(() => !!j.value && (page.value === 'detail' || (formPage.value && j.value.patrol)))
watch(previewStage, () => nextTick(() => pane.value?.scrollTo(0, 0)))
const stack: { page: Page; id: string }[] = []
const f = ref(emptyForm()),
  confirm = ref(false)
const j = computed(() => board.value?.jobs.find((r) => r.id === id.value))
const mine = computed(() =>
  (board.value?.jobs || [])
    .filter((r) => r.owner === board.value?.actor.id && has(r.patrol ? 'patrol' : 'apply'))
    .sort((a, b) => b.updated.localeCompare(a.updated))
)
const listPage = computed(() => ['mine', 'entry', 'leave', 'active', 'history'].includes(page.value))
const formPage = computed(() => !listPage.value && !['home', 'me', 'patrol', 'detail'].includes(page.value))
const navigation = [
  { name: 'home', label: '首页', icon: 'wap-home' },
  { name: 'mine', label: '业务', icon: 'orders-o' },
  { name: 'me', label: '我的', icon: 'manager' },
] as const
const branches = [
  { to: 'create', title: '新建巡检', description: '发起新的场务巡检任务', icon: Plus },
  { to: 'active', title: '继续办理', description: '接续未完成的巡检任务', icon: Play },
  { to: 'history', title: '历史记录', description: '查看已完成的巡检记录', icon: History },
] as const
function statusType(job: Job) {
  if (job.state.endsWith('不同意')) return 'danger'
  if (done(job)) return job.state === '已完成' ? 'success' : 'default'
  return review(job) ? 'warning' : 'primary'
}
function canManage(job: Job) {
  return job.owner === board.value?.actor.id && has(job.patrol ? 'patrol' : 'apply')
}
function canProceed(job: Job) {
  const action = next(job)
  return (
    action &&
    canManage(job) &&
    (action !== 'direct' || has('direct')) &&
    !(busy.value && ['direct', 'pre', 'linked'].includes(action))
  )
}
const todos = computed(() => mine.value.filter((r) => next(r) && (!done(r) || !!r.entered)))
const busy = computed(() => board.value?.busy !== '空闲')
watch(
  () => board.value?.actor.id,
  (user, previous) => {
    if (user !== previous && user) go('home')
  }
)
watch([() => has('direct'), () => has('patrol'), () => has('apply')], () => {
  if (!board.value) return
  if (
    (page.value === 'direct' && !has('direct')) ||
    ((j.value?.patrol || ['patrol', 'prep', 'active', 'history'].includes(page.value)) && !has('patrol')) ||
    (id.value && !j.value) ||
    (!j.value?.patrol && ['entry', 'pre', 'linked'].includes(page.value) && !has('apply'))
  )
    go('home')
})
const items = computed(() => ([
  { name: '跑道预申请', to: 'pre', icon: CalendarClock, show: has('apply'), block: true },
  { name: pages.entry, to: 'entry', icon: LogIn, show: has('apply'), block: true },
  { name: pages.leave, to: 'leave', icon: LogOut, show: has('apply') || has('patrol') },
  { name: '场务巡检', to: 'patrol', icon: ClipboardCheck, show: has('patrol') },
] as const).filter(item => item.show))
function actionLabel(job: Job) {
  if (job.state === '退出申请已结束') return '重新申请退出跑道'
  return retryable(job) ? '修改重提' : pages[next(job)!]
}
function listAction(job: Job) {
  if (page.value === 'leave' && next(job) !== 'exit') return false
  return canProceed(job)
}
const categories = ['全部', '待审批', '待办理', '不同意', '已完成']
function matchesTab(r: Job, name: string) {
  switch (name) {
    case '待审批': return !!review(r)
    case '待办理': return !done(r) && !refused(r) && !!next(r)
    case '不同意': return refused(r)
    case '已完成': return done(r)
    default: return true
  }
}
const counts = computed(() => categories.map(name => mine.value.filter(r => matchesTab(r, name)).length))
function jobIcon(r: Job) {
  if (r.state === '待保护区移交') return ShieldCheck
  if (r.state === '准备中') return ClipboardCheck
  if (r.reason === '驱鸟') return Bird
  if (r.patrol) return Binoculars
  if (r.reason.includes('灯光')) return Lightbulb
  if (r.unit === '变电站') return Zap
  return r.unit === '场务' ? TowerControl : Building2
}
const list = computed(() => {
  const records = mine.value.filter((r) => {
    if (page.value === 'entry') return next(r) === 'linked'
    if (page.value === 'leave') return awaitingExit(r, board.value!.actor.id)
    if (page.value === 'active' || page.value === 'history')
      return r.patrol && done(r) === (page.value === 'history')
    return matchesTab(r, tab.value)
  })
  if (page.value === 'leave')
    records.sort((a, b) => Number(!!listAction(b)) - Number(!!listAction(a)))
  return records
})
function go(p: Page, r?: Job, replace = false) {
  if (!replace && !['home', 'mine', 'me'].includes(p))
    stack.push({ page: page.value, id: id.value })
  if (['home', 'mine', 'me'].includes(p)) stack.length = 0
  previewStage.value = p === 'detail' && r?.patrol && r.state === '已完成' ? 1 : undefined
  page.value = p
  id.value = r?.id || ''
  error.value = ''
  confirm.value = false
  version.value = r?.history.length || 0
  key.value = commandKey()
  if (p === 'mine' && !replace) tab.value = '全部'
  const now = board.value!.now
  f.value = {
    ...emptyForm(),
    unit: r?.patrol ? '场务' : '',
    people: [board.value!.actor.person],
    time: p === 'linked' && r && now < r.start ? r.start : now,
  }
  if (r && (retryable(r) || r.state === '退出申请已结束') && ['pre', 'direct', 'linked', 'exit'].includes(p)) {
    Object.assign(f.value, structuredClone(last(r, p as Action)?.data || {}))
    if (p === 'linked' && f.value.time < now) f.value.time = now
  }
  if (p === 'drive' && r) {
    const previous = last(r, 'birds')?.data
    f.value.seen = structuredClone(birdRows(previous?.seen))
    f.value.killed = structuredClone(birdRows(previous?.killed))
  }
  nextTick(() => pane.value?.scrollTo(0, 0))
}
function back() {
  if (formPage.value && previewStage.value !== undefined) {
    previewStage.value = undefined
    return
  }
  const prev = stack.pop()
  const r = board.value?.jobs.find((r) => r.id === prev?.id)
  go(prev?.page || (page.value === 'detail' ? 'mine' : 'home'), r, true)
}
function resume(r: Job) {
  go(next(r) || 'detail', r)
}
function backToPlatform() {
  window.location.hash = '/home'
}
async function save(a: Action = page.value as Action, confirmed = false) {
  error.value = ''
  if (a === 'exit' && !confirmed) {
    confirm.value = true
    return
  }
  confirm.value = false
  try {
    if (id.value && !j.value) throw Error('业务状态已变化')
    const saved = await submit(a, f.value, j.value, version.value, key.value)
    const r = board.value?.jobs.find((x) => x.id === saved)
    if (!r) {
      go('mine')
      return
    }
    if (
      a === 'create' ||
      a === 'prep' ||
      a === 'first' ||
      a === 'second' ||
      a === 'birds' ||
      a === 'drive' ||
      ((a === 'instruction' || a === 'actual') && r.entered && r.patrol)
    )
      go(next(r)!, r, a !== 'create')
    else {
      stack.length = 0
      go('detail', r, true)
    }
  } catch (e) {
    error.value = (e as Error).message
  }
}
const account = ref(''),
  password = ref(''),
  sms = ref(''),
  ticket = ref(''),
  hint = ref(''),
  working = ref(false)
async function login(send: boolean) {
  working.value = true
  error.value = ''
  try {
    if (send) {
      const c = await challenge(account.value, password.value)
      ticket.value = c.id
      hint.value = c.code ? '验证码 ' + c.code : '请输入收到的验证码'
    } else {
      await mobileLogin(ticket.value, sms.value)
      password.value = ''
      sms.value = ''
      ticket.value = ''
      hint.value = ''
    }
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    working.value = false
  }
}
watch([account, password], () => {
  ticket.value = ''
  hint.value = ''
  sms.value = ''
})
watch(message, (text) => {
  if (text && board.value) showToast({ message: text, type: 'success', duration: 1150, position: 'top' })
})
watch(error, (text) => {
  if (text && board.value) showToast({ message: text, duration: 2500 })
})
watch(page, () => {
  error.value = ''
})
const buttons: Partial<Record<Page, string>> = {
  pre: '提交预申请',
  direct: '提交审批',
  linked: '提交审批',
  instruction: '保存',
  actual: '保存',
  exit: '提交退出跑道申请',
  handover: '提交完成',
  first: '保存首次报告',
  second: '保存二次报告',
}
function logoutMobile() {
  go('home')
  disconnect()
}
// 让 Vant 自己处理选择和年月日联动。滚轮只移动指针所在的列。
function wheelPicker(event: WheelEvent) {
  if (!(event.target instanceof Element) || !event.deltaY || event.ctrlKey) return
  const column = event.target.closest('.van-picker-column')
  if (!column) return
  event.preventDefault()
  const options = [...column.querySelectorAll<HTMLElement>('.van-picker-column__item:not(.van-picker-column__item--disabled)')]
  const index = options.findIndex(item => item.classList.contains('van-picker-column__item--selected'))
  if (index >= 0) options[index + Math.sign(event.deltaY)]?.click()
}

const decision = ref<{ action: 'withdraw' | 'acknowledge'; job: Job }>()
async function finishDecision() {
  const target = decision.value
  decision.value = undefined
  if (!target) return
  try {
    const saved = await submit(target.action, emptyForm(), target.job)
    const record = board.value?.jobs.find(item => item.id === saved)
    if (record) go('detail', record, page.value === 'detail')
  } catch (cause) {
    error.value = (cause as Error).message
  }
}
</script>

<template>
  <main class="rw-mobile" @wheel="wheelPicker">
    <VanConfigProvider
      class="rw-phone"
      :class="'page-' + page"
    >
      <VanNavBar
        class="mobile-top"
        :border="false"
        :title="board ? pages[page] : pages.home"
        :left-arrow="!!board && page !== 'home'"
        :clickable="!sending"
        safe-area-inset-top
        @click-left="back"
      />
      <div v-if="!board" class="mobile-content login-content">
        <div class="mobile-hero"></div>
        <VanForm v-if="!platform" class="mobile-login" @submit="login(false)">
          <VanCellGroup inset>
            <h2>跑道业务登录</h2>
            <VanField
              v-model="account"
              left-icon="contact-o"
              placeholder="账号"
              clearable
              autocomplete="username"
              :disabled="working"
              :rules="[{ required: true, message: '请输入账号' }]"
            />
            <VanField
              v-model="password"
              left-icon="lock"
              type="password"
              placeholder="密码"
              clearable
              autocomplete="current-password"
              :disabled="working"
              :rules="[{ required: true, message: '请输入密码' }]"
            />
            <VanField
              v-model="sms"
              left-icon="shield-o"
              type="digit"
              placeholder="短信验证码"
              autocomplete="one-time-code"
              maxlength="6"
              center
              :rules="[{ required: true, message: '请输入验证码' }]"
            >
              <template #button>
                <VanButton
                  size="small"
                  type="primary"
                  plain
                  :disabled="working || !account || !password"
                  @click="login(true)"
                >
                  获取验证码
                </VanButton>
              </template>
            </VanField>
            <p v-if="hint" class="mobile-hint">{{ hint }}</p>
            <p v-if="error" class="mobile-error" role="alert">{{ error }}</p>
            <div class="login-submit">
              <VanButton block type="primary" native-type="submit" :loading="working" :disabled="!ticket">
                登录
              </VanButton>
            </div>
          </VanCellGroup>
        </VanForm>
        <VanCellGroup v-else inset>
          <VanCell :title="problem || '正在连接跑道业务服务…'" />
          <VanCell v-if="problem" title="返回平台登录" is-link @click="$emit('logout')" />
        </VanCellGroup>
      </div>
      <template v-else>
        <div ref="pane" class="mobile-content">
          <VanNoticeBar v-if="problem" wrapable :scrollable="false" left-icon="warning-o" :text="problem" />
          <template v-if="page === 'home'">
            <div class="mobile-hero"></div>
            <VanCellGroup inset class="mobile-status" :class="{ busy }">
              <VanCell
                center
                title="跑道占用状态"
                :clickable="!!board.lock"
                :is-link="!!board.lock"
                @click="board.lock && go('detail', board.lock)"
              >
                <template #label>
                  <span v-if="board.lock && overdue(board.lock, board.now)" class="mobile-error">
                    占用超时 {{ overdue(board.lock, board.now) }} 分钟<br>
                  </span>
                  跑道锁定期间暂停新的预申请和进入申请
                </template>
                <template #value>
                  <VanTag :type="busy ? 'warning' : 'success'" size="large">{{ stateLabel(board.busy) }}</VanTag>
                </template>
              </VanCell>
            </VanCellGroup>
            <VanCellGroup v-if="items.length" inset class="mobile-menu">
              <VanGrid :column-num="items.length" :border="false" clickable>
                <VanGridItem
                  v-for="item in items" :key="item.to"
                  :text="item.name"
                  :class="[item.to, { recommended: item.to === 'leave' && todos.some(r => next(r) === 'exit'), blocked: 'block' in item && busy }]"
                  :aria-disabled="'block' in item && busy"
                  @click="'block' in item && busy ? showToast('跑道已锁定，暂不能提交新申请') : go(item.to)"
                >
                  <template #icon>
                    <span class="mobile-symbol"><component :is="item.icon" /></span>
                  </template>
                </VanGridItem>
              </VanGrid>
            </VanCellGroup>
            <VanCellGroup inset class="todo-card">
              <VanCell
                class="mobile-heading"
                :title="'本人待办（' + todos.length + '）'"
                value="全部"
                is-link
                @click="go('mine')"
              />
              <VanCell
                v-for="r in todos"
                :key="r.id"
                is-link
                center
                @click="canProceed(r) && !refused(r) ? resume(r) : go('detail', r)"
              >
                <template #icon><VanTag :type="statusType(r)">{{ stateLabel(r.state) }}</VanTag></template>
                <template #title>{{ r.patrol ? '场务巡检' : r.unit }} · {{ pages[next(r)!] }}</template>
                <template #label>{{ r.reason || '场务' }}　|　{{ display(r.updated) }}</template>
              </VanCell>
              <div v-if="!todos.length" class="mobile-no-todo">
                <VanIcon name="passed" />
                暂无待办业务
              </div>
            </VanCellGroup>
          </template>
          <template v-else-if="page === 'me'">
            <VanCellGroup inset class="mobile-account">
              <VanCell :title="board.actor.name" center>
                <template #icon><VanIcon name="user-circle-o" size="46" color="#0766eb" /></template>
              </VanCell>
              <VanCell title="我的业务" icon="orders-o" is-link @click="go('mine')" />
              <VanCell v-if="platform" title="返回系统首页" icon="wap-home-o" is-link @click="backToPlatform" />
            </VanCellGroup>
            <VanCellGroup inset class="mobile-signout">
              <VanCell
                title="退出登录"
                icon="revoke"
                is-link
                @click="platform ? $emit('logout') : logoutMobile()"
              />
            </VanCellGroup>
          </template>
          <template v-else>
            <template v-if="page === 'patrol'">
              <FlowSteps :labels="steps" :selected="0" :completed="0" />
              <VanCellGroup v-for="b in branches" :key="b.to" inset class="mobile-branch">
                <PatrolArt :branch="b.to" />
                <VanCell
                  :title="b.title"
                  :label="b.description"
                  center
                  is-link
                  :clickable="!sending"
                  @click="!sending && (b.to === 'create' ? save('create') : go(b.to))"
                >
                  <template #icon>
                    <span class="mobile-symbol" :class="b.to"><component :is="b.icon" /></span>
                  </template>
                </VanCell>
              </VanCellGroup>
            </template>
            <template v-else-if="listPage">
              <VanTabs
                v-if="page === 'mine'"
                v-model:active="tab"
                class="mobile-tabs"
                :ellipsis="false"
                :shrink="false"
                :swipe-threshold="5"
              >
                <VanTab
                  v-for="(name, i) in categories"
                  :key="name"
                  :name="name"
                  :title="name + '(' + counts[i] + ')'"
                />
              </VanTabs>
              <VanNoticeBar
                v-if="['entry', 'leave'].includes(page)"
                class="mobile-note"
                left-icon="info-o"
                wrapable
                :scrollable="false"
                :text="
                  page === 'entry'
                    ? '请选择已批准且在有效期内的预申请。'
                    : '仅显示本人已进入且尚未退出的作业。'
                "
              />
              <VanCellGroup v-for="r in list" :key="r.id" inset class="job-card">
                <VanCell
                  class="mobile-job"
                  :title="(r.patrol ? '场务巡检' : r.unit) + ' · ' + (r.reason || '巡检准备')"
                  is-link
                  @click="go('detail', r)"
                >
                  <template #icon>
                    <span class="job-icon" :class="{ green: r.patrol && r.state !== '待保护区移交' && r.reason !== '驱鸟', amber: !r.patrol && r.unit === '场务', violet: r.reason.includes('灯光') }">
                      <component :is="jobIcon(r)" />
                    </span>
                  </template>
                  <template #value><VanTag :type="done(r) ? 'default' : statusType(r)">{{ stateLabel(r.state) }}</VanTag></template>
                  <template #label>
                    <div><UserRound />{{ r.people.length ? names(r.people) : r.applicant }}<template v-if="r.vehicles.length">　{{ names(r.vehicles) }}</template></div>
                    <div>
                      <CalendarDays />
                      <template v-if="page === 'leave'">实际进入　{{ display(r.entered) }}</template>
                      <template v-else-if="r.start">{{ display(r.start) }} 至 {{ r.start.slice(0, 10) === r.end.slice(0, 10) ? r.end.slice(11) : display(r.end) }}</template>
                      <template v-else>{{ display(r.created) }} 创建</template>
                    </div>
                    <div v-if="r.state.endsWith('不同意')" class="mobile-error">
                      不同意原因　{{ last(r, 'review')?.data.note }}
                    </div>
                    <div v-if="overdue(r, board.now)" class="mobile-error">
                      占用超时 {{ overdue(r, board.now) }} 分钟
                    </div>
                  </template>
                </VanCell>
                <div class="mobile-list-actions">
                  <VanButton v-if="review(r)" class="withdraw" size="small" icon="revoke" title="撤回申请" aria-label="撤回申请"
                    :disabled="sending" @click="decision = { action: 'withdraw', job: r }" />
                  <VanButton v-if="refused(r)" class="acknowledge" size="small" icon="passed" title="确认结束" aria-label="确认结束"
                    :disabled="sending" @click="decision = { action: 'acknowledge', job: r }" />
                  <VanButton class="view" size="small" icon="eye-o" title="查看详情" aria-label="查看详情" @click="go('detail', r)" />
                  <VanButton v-if="listAction(r)" size="small" :class="retryable(r) ? 'revise' : 'continue'" @click="resume(r)"
                    :icon="retryable(r) ? 'edit' : 'play-circle-o'"
                    :title="actionLabel(r)" :aria-label="actionLabel(r)" />
                </div>
              </VanCellGroup>
              <VanEmpty v-if="!list.length" :image-size="92" description="暂无符合条件的业务" />
            </template>
            <component v-else :is="showFlow ? JobFlow : 'div'" :key="id"
              v-bind="showFlow && j ? { job: j, editing: formPage, modelValue: previewStage } : {}"
              @update:model-value="previewStage = $event">
              <JobSummary v-if="formPage && j?.way" :job="j" :action="page as Action" />
              <JobForm
                v-if="formPage"
                :key="page"
                v-model="f"
                :action="page as Action"
                :job="j"
                @method="page = $event"
                @save="save()"
              />
            </component>
          </template>
        </div>
        <div v-if="formPage && previewStage !== undefined" class="mobile-actions">
          <VanButton block type="primary" @click="previewStage = undefined">返回当前办理</VanButton>
        </div>
        <div v-else-if="formPage" class="mobile-actions">
          <VanButton
            block
            type="primary"
            native-type="submit"
            form="runway-form"
            :loading="sending"
            :disabled="!!problem"
          >
            {{ buttons[page] || '保存并下一步' }}
          </VanButton>
        </div>
        <div v-else-if="page === 'detail' && j && canManage(j) && (review(j) || refused(j) || canProceed(j))" class="mobile-actions">
          <VanButton v-if="review(j)" block type="danger" plain :disabled="sending"
            @click="decision = { action: 'withdraw', job: j }">撤回申请</VanButton>
          <VanButton v-else-if="refused(j)" block :disabled="sending"
            @click="decision = { action: 'acknowledge', job: j }">确认结束</VanButton>
          <VanButton v-if="canProceed(j)" block type="primary" @click="resume(j)">
            {{ retryable(j) || j.state === '退出申请已结束' ? actionLabel(j) : '继续办理' }}
          </VanButton>
        </div>
        <div v-else-if="page === 'entry' && has('direct')" class="mobile-actions">
          <VanButton block type="primary" :disabled="busy" @click="go('direct')">直接申请</VanButton>
        </div>
        <VanTabbar
          v-if="['home', 'mine', 'me'].includes(page)"
          :model-value="page"
          :fixed="false"
          safe-area-inset-bottom
        >
          <VanTabbarItem
            v-for="item in navigation"
            :key="item.name"
            :name="item.name"
            :icon="item.icon"
            @click="go(item.name)"
          >
            {{ item.label }}
          </VanTabbarItem>
        </VanTabbar>
        <VanDialog
          :show="!!decision" :title="decision?.action === 'withdraw' ? '撤回申请？' : '确认结束本次申请？'"
          :message="decision?.job.entered ? '本次退出申请将结束。跑道仍保持占用，需重新申请退出并由塔台确认。'
            : decision?.action === 'withdraw' ? '撤回后本次申请结束，仍可修改重提。' : '确认后本次任务结束，审批意见将保留在历史记录中。'"
          show-cancel-button @cancel="decision = undefined" @confirm="finishDecision"
        />
        <VanDialog
          v-model:show="confirm"
          title="确认退出跑道？"
          message="提交后仍需塔台确认退出，期间跑道保持锁定。"
          show-cancel-button
          cancel-button-text="返回修改"
          confirm-button-text="确认提交"
          @confirm="save('exit', true)"
        />
      </template>
    </VanConfigProvider>
  </main>
</template>
