<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, Pencil, Plus, Power, PowerOff, RefreshCw, Search, Trash2, X } from 'lucide-vue-next'
import AdminDateRangePicker from './AdminDateRangePicker.vue'
import AdminSelect from './AdminSelect.vue'
import AdmissionSpatialFields from './AdmissionSpatialFields.vue'
import AdmissionSpatialMap from './AdmissionSpatialMap.vue'
import BadgeRuleTimeline from './BadgeRuleTimeline.vue'
import DeviceDetailCard from './DeviceDetailCard.vue'
import { spatialLabels } from '@/data/admissionSpatial'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { clonePlanData, currentPlanVersion, planCategories, planError, versionLabel, type AdmissionPlan, type PlanDraft } from '@/services/admissionPlans'
import { badgeLocalDay, badgeSchemeLabels, describeBadgeRule } from '@/services/badgeAuthorization'
import type { PlanRegistry } from '@/services/planRegistry'

const props = defineProps<{ registry: PlanRegistry; now: number }>()
const defaultFilters = { keyword: '', category: '', time: '', space: '', status: '', start: '', end: '' }
const filters = ref({ ...defaultFilters })
const appliedFilters = ref({ ...defaultFilters })
const view = ref<'list' | 'editor' | 'details'>('list')
const activeId = ref<string>()
const active = computed(() => props.registry.plans.value.find(plan => plan.id === activeId.value))
const detail = computed(() => active.value?.draft ?? (active.value && currentPlanVersion(active.value)))
const draft = ref<PlanDraft>()
const editor = ref<InstanceType<typeof AdmissionSpatialFields>>()
const preview = ref(false)
const message = ref('')
const error = ref('')
type PlanOperation = { action: '发布' } | { action: '启用' | '停用' | '删除'; plan: AdmissionPlan }
const pending = ref<PlanOperation>()
const confirmation = ref<HTMLDialogElement>()
const revokeExisting = ref(false)
const operationNote = ref('')
const page = ref(1)
const pageSize = 10
const table = ref<HTMLElement>()
const canCreate = computed(() => props.registry.permissions.edit && props.registry.permissions.publish)
const timeOptions = [{ label: '指定日期时段', value: 'dated' }, { label: '长期时段', value: 'recurring' }] as const
const all = (items: readonly string[]) => [{ value: '', label: '全部' }, ...items]
const planRows = computed(() => props.registry.plans.value.flatMap(plan => {
  const data = currentPlanVersion(plan) ?? plan.draft
  if (!data) return []
  const filter = appliedFilters.value
  const date = badgeLocalDay(plan.createdAt)
  const matches = (!filter.keyword || [data.name, plan.code].some(text => text.toLowerCase().includes(filter.keyword))) &&
    (!filter.category || data.category === filter.category) && (!filter.time || data.time.scheme === filter.time) &&
    (!filter.space || data.rules.some(rule => rule.kind === filter.space)) && (!filter.status || plan.status === filter.status) &&
    (!filter.start || date >= filter.start) && (!filter.end || date <= filter.end)
  return matches ? [{ plan, data }] : []
}))
const pageCount = computed(() => Math.max(1, Math.ceil(planRows.value.length / pageSize)))
const currentPage = computed(() => Math.min(page.value, pageCount.value))
const pageRows = computed(() => planRows.value.slice((currentPage.value - 1) * pageSize, currentPage.value * pageSize))
const pages = computed(() => {
  const start = Math.max(1, Math.min(currentPage.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(pageCount.value, 5) }, (_, index) => start + index)
})
const confirmationPlanName = computed(() => {
  const operation = pending.value
  if (!operation) return ''
  if (operation.action === '发布') return draft.value?.name.trim()
  return (currentPlanVersion(operation.plan) ?? operation.plan.draft)?.name
})

function goToPage(number: number) {
  page.value = number
  if (table.value) table.value.scrollTop = 0
}

function search() {
  appliedFilters.value = { ...filters.value, keyword: filters.value.keyword.trim().toLowerCase() }
  goToPage(1)
}
function resetFilters() {
  filters.value = { ...defaultFilters }
  search()
}
function open(next: typeof view.value, plan?: AdmissionPlan) {
  view.value = next
  activeId.value = plan?.id
  error.value = message.value = ''
  preview.value = false
  if (next !== 'editor') return
  const existing = plan?.draft ?? (plan && currentPlanVersion(plan))
  draft.value = existing ? clonePlanData({ name: existing.name, category: existing.category, purpose: existing.purpose,
    note: existing.note, time: existing.time, rules: existing.rules }) : {
    name: '', category: '通用', purpose: '', note: '', time: { scheme: 'recurring', dailyStart: '08:00', dailyEnd: '18:00' }, rules: [],
  }
}
function chooseTime(scheme: PlanDraft['time']['scheme']) {
  if (!draft.value || draft.value.time.scheme === scheme) return
  const { dailyStart, dailyEnd } = draft.value.time
  const day = badgeLocalDay(props.now)
  draft.value.time = scheme === 'dated' ? { scheme, dailyStart, dailyEnd, startDate: day, endDate: day } : { scheme, dailyStart, dailyEnd }
}
function toggleAllDay() {
  if (!draft.value) return
  Object.assign(draft.value.time, { dailyStart: '00:00', dailyEnd: '24:00' })
}
function checkEditor() {
  if (!draft.value) return false
  error.value = editor.value?.isDrawing() ? '请先完成或取消正在绘制的规则。' : planError(draft.value)
  return !error.value
}
function saveDraft() {
  if (!activeId.value || !draft.value) return
  if (editor.value?.isDrawing()) { error.value = '请先完成或取消正在绘制的规则。'; return }
  result(props.registry.save(draft.value, activeId.value), '已保存方案草稿', true)
}
function result(response: ReturnType<PlanRegistry['change']>, success: string, toList = false) {
  if (!response.ok) { error.value = response.reason; message.value = ''; return }
  confirmation.value?.close()
  if (toList) open('list')
  error.value = ''
  message.value = success
  pending.value = undefined
  goToPage(currentPage.value)
}
async function confirm(operation: PlanOperation) {
  if (operation.action === '发布' && !checkEditor()) return
  pending.value = operation
  revokeExisting.value = false
  operationNote.value = error.value = ''
  await nextTick()
  confirmation.value?.showModal()
}
function closeConfirmation() {
  if (!pending.value) return
  pending.value = undefined
  error.value = ''
}
function execute() {
  const item = pending.value
  if (!item) return
  if (item.action === '发布') {
    if (draft.value) result(props.registry.save(draft.value, activeId.value, true), '已发布方案', true)
    return
  }
  result(props.registry.change(item.plan.id, item.action, revokeExisting.value, operationNote.value),
    item.action === '启用' ? '' : '方案已' + item.action)
}
</script>

<template>
  <section :class="view === 'list' ? 'alarm-workspace-card' : 'badge-detail plan-workspace'"
    aria-labelledby="plan-page-title">
    <header v-if="view === 'list'" class="alarm-list-title"><h2 id="plan-page-title">授权方案管理</h2></header>
    <header v-else class="badge-detail-header">
      <button class="admin-back-icon" type="button" aria-label="返回列表" title="返回列表" @click="open('list')">
        <ArrowLeft :size="18" aria-hidden="true" />
      </button>
      <h2 id="plan-page-title">{{ view === 'details' ? '授权方案详情' : activeId ? '编辑授权方案' : '新增授权方案' }}</h2>
      <span v-if="view === 'details' && active && detail">{{ active.code }} · {{ detail.name }}</span>
    </header>
    <p v-if="message" class="plan-success" role="status">{{ message }}</p>
    <p v-if="error && !pending" class="alarm-form-error" role="alert">{{ error }}</p>

    <template v-if="view === 'list'">
      <form class="alarm-filter-form plan-list-filter" aria-label="授权方案查询" @submit.prevent="search">
        <div class="alarm-filter-grid">
          <label><span>方案名称或编号</span><input v-model="filters.keyword" type="search" placeholder="输入方案名称或编号" /></label>
          <AdminSelect v-model="filters.category" label="方案分类" :options="all(planCategories)" clearable />
          <AdminSelect v-model="filters.time" label="时间规则" :options="[{ label: '全部', value: '' }, ...timeOptions]" clearable />
          <AdminSelect v-model="filters.space" label="空间规则" :options="[{ label: '全部', value: '' }, ...Object.entries(spatialLabels).map(([value, label]) => ({ value, label }))]" clearable />
          <AdminSelect v-model="filters.status" label="方案状态" :options="all(['草稿', '已发布', '停用'])" clearable />
          <AdminDateRangePicker v-model:start="filters.start" v-model:end="filters.end" label="创建日期" />
        </div>
        <div class="alarm-filter-actions">
          <button type="submit" class="review-primary"><Search :size="15" />查询</button>
          <button type="button" class="review-secondary" @click="resetFilters"><RefreshCw :size="14" />重置</button>
        </div>
      </form>
      <div class="alarm-list-toolbar">
        <h3 id="plan-list-title">方案列表</h3>
        <button v-if="canCreate" class="review-primary" type="button" @click="open('editor')"><Plus :size="16" />新增方案</button>
      </div>
      <div ref="table" class="alarm-table-wrap" role="region" aria-labelledby="plan-list-title" tabindex="0">
        <table class="admin-alarm-table">
          <thead><tr>
            <th scope="col">方案名称</th><th scope="col">方案编号</th><th scope="col">分类</th><th scope="col">期限 / 每日时段</th>
            <th scope="col">空间规则</th><th scope="col">版本</th><th scope="col">状态</th><th scope="col">更新时间</th><th scope="col">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="{ plan, data } in pageRows" :key="plan.id">
              <td><button type="button" class="badge-link" @click="open('details', plan)">{{ data.name }}</button></td>
              <td>{{ plan.code }}</td>
              <td>{{ data.category }}</td>
              <td>{{ describeBadgeRule(data.time) }}</td>
              <td>{{ Object.entries(spatialLabels).map(([kind, label]) => label + ' ' + data.rules.filter(rule => rule.kind === kind).length).join(' · ') }}</td>
              <td>{{ plan.versions.length ? versionLabel(plan.versions.length) : '—' }}</td>
              <td><span class="badge-state" :data-tone="plan.status === '已发布' ? 'green' : 'neutral'">{{ plan.status }}</span></td>
              <td><time>{{ formatAlarmTimestamp(plan.updatedAt) }}</time></td>
              <td><div class="alarm-row-actions">
                <button type="button" class="alarm-icon-button" title="查看详情" aria-label="查看详情" @click="open('details', plan)"><Eye :size="16" /></button>
                <button v-if="registry.permissions.edit" type="button" class="alarm-icon-button" title="编辑" aria-label="编辑" @click="open('editor', plan)"><Pencil :size="16" /></button>
                <button v-if="plan.status !== '草稿' && registry.permissions.publish" type="button"
                  :aria-label="plan.status === '停用' ? '启用' : '停用'" :title="plan.status === '停用' ? '启用' : '停用'"
                  @click="confirm({ action: plan.status === '停用' ? '启用' : '停用', plan })">
                  <component :is="plan.status === '停用' ? Power : PowerOff" :size="16" aria-hidden="true" />
                </button>
                <button v-if="registry.permissions.maintain" type="button" title="删除" aria-label="删除" @click="confirm({ action: '删除', plan })"><Trash2 :size="16" /></button>
              </div></td>
            </tr>
            <tr v-if="!pageRows.length"><td class="alarm-empty" colspan="9">暂无符合条件的方案</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alarm-pagination">
        <span aria-live="polite">共 {{ planRows.length }} 条</span>
        <nav aria-label="方案列表分页">
          <button type="button" aria-label="上一页" :disabled="currentPage <= 1" @click="goToPage(currentPage - 1)"><ChevronLeft :size="16" /></button>
          <button v-for="number in pages" :key="number" type="button" :aria-current="number === currentPage ? 'page' : undefined" @click="goToPage(number)">{{ number }}</button>
          <button type="button" aria-label="下一页" :disabled="currentPage >= pageCount" @click="goToPage(currentPage + 1)"><ChevronRight :size="16" /></button>
        </nav>
      </div>
    </template>

    <template v-else-if="view === 'editor' && draft">
      <div class="plan-editor-layout plan-editor-workspace">
        <DeviceDetailCard class="plan-editor-fields" title="方案配置">
          <div class="device-detail-record badge-dialog-body badge-form-grid">
            <label class="badge-form-wide"><span>方案名称 <b>*</b></span><input v-model="draft.name" maxlength="128" required /></label>
            <AdminSelect v-model="draft.category" label="方案分类" :options="planCategories" />
            <AdminSelect :model-value="draft.time.scheme" label="时间规则" :options="timeOptions" @update:model-value="chooseTime" />
            <AdminDateRangePicker v-if="draft.time.scheme === 'dated'" v-model:start="draft.time.startDate" v-model:end="draft.time.endDate" label="授权日期" class="badge-form-wide" :clearable="false" />
            <label>每日开始时间<input v-model="draft.time.dailyStart" type="time" /></label>
            <label>每日结束时间<input v-if="draft.time.dailyEnd === '24:00'" value="24:00" readonly /><input v-else v-model="draft.time.dailyEnd" type="time" /></label>
            <div class="plan-time-actions badge-form-wide">
              <button type="button" class="review-secondary" @click="toggleAllDay">全天 00:00–24:00</button>
              <button v-if="draft.time.dailyEnd === '24:00'" type="button" class="review-secondary" @click="draft.time.dailyEnd = '18:00'">自定义时段</button>
            </div>
            <label class="badge-form-wide">用途<input v-model="draft.purpose" maxlength="80" /></label>
            <label class="badge-form-wide">备注<textarea v-model="draft.note" rows="3" maxlength="500" /></label>
            <div v-if="preview" class="badge-form-wide badge-rule-preview">
              <span>{{ describeBadgeRule(draft.time) }}</span>
              <BadgeRuleTimeline :rule="draft.time" :preview-at="now" />
            </div>
          </div>
        </DeviceDetailCard>
        <DeviceDetailCard class="plan-editor-map-card" title="空间规则">
          <AdmissionSpatialFields ref="editor" v-model="draft.rules" fit-height dashboard-overview />
        </DeviceDetailCard>
      </div>
      <footer class="alarm-review-footer plan-editor-footer">
        <button type="button" class="review-secondary" @click="open('list')">取消</button>
        <button v-if="activeId" type="button" class="review-secondary" @click="saveDraft">保存草稿</button>
        <button type="button" class="review-secondary" @click="preview = preview ? false : checkEditor()">{{ preview ? '收起预览' : '预览' }}</button>
        <button v-if="registry.permissions.publish" type="button" class="review-primary" @click="confirm({ action: '发布' })">发布</button>
      </footer>
    </template>

    <template v-else-if="view === 'details' && active && detail">
      <div class="plan-detail-workspace">
        <div class="plan-detail-information">
          <DeviceDetailCard title="基础信息">
            <div class="device-detail-record">
              <dl class="device-detail-fields">
                <div><dt>方案分类</dt><dd>{{ detail.category }}</dd></div>
                <div><dt>方案状态</dt><dd>{{ active.status }}</dd></div>
                <div><dt>用途</dt><dd>{{ detail.purpose || '—' }}</dd></div>
                <div><dt>备注</dt><dd>{{ detail.note || '—' }}</dd></div>
              </dl>
            </div>
          </DeviceDetailCard>
          <DeviceDetailCard title="时间规则">
            <div class="device-detail-record plan-detail-rule">
              <dl class="device-detail-fields">
                <div><dt>时间规则类型</dt><dd>{{ badgeSchemeLabels[detail.time.scheme] }}</dd></div>
                <div><dt>准入时间</dt><dd>{{ describeBadgeRule(detail.time) }}</dd></div>
              </dl>
              <BadgeRuleTimeline :rule="detail.time" :preview-at="now" />
            </div>
          </DeviceDetailCard>
          <DeviceDetailCard title="空间规则">
            <p v-if="!detail.rules.length" class="device-detail-empty">暂无空间规则</p>
            <div v-for="rule in detail.rules" :key="rule.id" class="device-detail-record plan-detail-rule">
              <h4>{{ rule.name }}</h4>
              <dl class="device-detail-fields">
                <div><dt>规则类型</dt><dd>{{ spatialLabels[rule.kind] }}</dd></div>
                <div><dt>风险等级</dt><dd>{{ rule.severity }}</dd></div>
              </dl>
            </div>
          </DeviceDetailCard>
        </div>
        <DeviceDetailCard class="plan-detail-map-card" title="空间规则地图">
          <AdmissionSpatialMap class="plan-detail-map" :rules="detail.rules" dashboard-overview />
        </DeviceDetailCard>
      </div>
    </template>

    <dialog v-if="pending" ref="confirmation" class="alarm-review-dialog" aria-labelledby="plan-confirm-title" @close="closeConfirmation">
      <form @submit.prevent="execute">
        <header class="alarm-review-header">
          <h3 id="plan-confirm-title">确认{{ pending.action }}方案</h3>
          <button type="button" class="alarm-icon-button" aria-label="关闭窗口" @click="confirmation?.close()"><X :size="18" /></button>
        </header>
        <div class="alarm-review-body badge-dialog-body">
          <p class="badge-dialog-context">{{ confirmationPlanName }}</p>
          <p v-if="pending.action === '发布'" class="alarm-confirm-prompt">
            {{ activeId ? '发布后新增授权使用新版本，已有授权继续引用生效时的版本。' : '发布后，可在新增准入授权时选择该方案。' }}
          </p>
          <p v-else-if="pending.action === '启用'" class="alarm-confirm-prompt">启用后，可在新增准入授权时选择该方案。</p>
          <p v-else-if="pending.action === '删除'" class="alarm-confirm-prompt">删除后，方案将从列表移除。仍有未结束授权的方案无法删除。</p>
          <template v-if="pending.action === '停用'">
            <p class="alarm-confirm-prompt">停用后暂停新增引用，目前有 {{ registry.activeAuthorizationCount(pending.plan.id, now) }} 条尚未结束的授权。</p>
            <div class="badge-form-grid">
              <label v-if="registry.permissions.maintain" class="badge-check badge-form-wide"><input v-model="revokeExisting" type="checkbox" />同时撤销尚未结束的授权</label>
              <label class="badge-form-wide">停用原因<input v-model="operationNote" maxlength="160" /></label>
            </div>
          </template>
          <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
        </div>
        <footer class="alarm-review-footer">
          <button type="button" class="review-secondary" @click="confirmation?.close()">取消</button>
          <button type="submit" class="review-primary">确认{{ pending.action }}</button>
        </footer>
      </form>
    </dialog>
  </section>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.plan-workspace {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-height: 0;
}
.plan-workspace > :is(.badge-detail-header, .plan-editor-footer, p) { flex: none; }
.plan-list-filter input:focus-visible { outline: 2px solid var(--admin-blue); outline-offset: 2px; }
.plan-editor-layout { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(0, 1.8fr); gap: 12px; }
.plan-editor-workspace {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  align-items: stretch;
  scrollbar-color: #cbd0da transparent;
}
.plan-editor-fields { align-self: start; }
.plan-editor-map-card { display: grid; grid-template-rows: auto minmax(min-content, 1fr); padding-block-end: 14px; }
.plan-time-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.plan-editor-footer {
  flex-wrap: wrap;
  border: 1px solid var(--admin-border);
  border-radius: var(--admin-radius);
  background: var(--admin-surface);
}
.plan-detail-workspace {
  display: grid;
  flex: 1 1 0;
  grid-template: minmax(0, 1fr) / minmax(300px, 1fr) minmax(0, 1.8fr);
  gap: 12px;
  min-height: 320px;
}
.plan-detail-information {
  display: grid;
  align-content: start;
  gap: 12px;
  min-height: 0;
  overflow: auto;
  scrollbar-color: #cbd0da transparent;
}
.plan-detail-rule { display: grid; gap: 12px; }
.plan-detail-map-card { display: flex; flex-direction: column; min-height: 0; padding-block-end: 14px; }
.plan-detail-map { --plan-map-min-height: 0px; flex: 1; height: auto; }
.plan-success { margin: 0; color: #168249; }
@media (max-width: 1000px) {
  .plan-workspace, .plan-editor-workspace, .plan-detail-workspace { flex: none; }
  .plan-editor-layout { grid-template-columns: minmax(0, 1fr); }
  .plan-detail-workspace { grid-template: auto auto / minmax(0, 1fr); min-height: 0; }
  .plan-detail-information { overflow: visible; }
  .plan-detail-map { --plan-map-min-height: max(240px, 55dvh); }
}
@media (max-width: 450px) { .plan-list-filter { --alarm-filter-rows: 6; } }
</style>
