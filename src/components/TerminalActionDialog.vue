<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { RefreshCw, Search, X } from 'lucide-vue-next'
import AdmissionRuleFields from './AdmissionRuleFields.vue'
import DepartmentSelect from './DepartmentSelect.vue'
import { admissionDraftPolicy, admissionDraftRule, createAdmissionDraft, defaultAdmissionZones } from '@/services/admissionDraft'
import { availablePlans } from '@/services/planRegistry'
import { versionLabel } from '@/services/admissionPlans'
import { badgePermitZoneLabel, badgeSchemeLabels, badgeZoneLabel, describeBadgeRule } from '@/services/badgeAuthorization'
import { matchesTerminalDepartment, vehicleTypes, type TerminalChange, type TerminalInput, type TerminalRegistry } from '@/services/terminalRegistry'

const props = defineProps<{
  registry: TerminalRegistry
  mode: '新增' | '编辑' | '绑定' | TerminalChange | '准入授权' | '撤销授权'
  number?: string
  permitId?: string
  reviewId?: string
}>()
const emit = defineEmits<{ dismiss: []; saved: [message: string] }>()
const modal = ref<HTMLDialogElement>()
const device = computed(() => props.registry.get(props.number))
const permit = computed(() => props.number ? props.registry.permitsFor(props.number).find(item => item.id === props.permitId) : undefined)
const vehicle = computed(() => permit.value?.vehicle ?? props.registry.targetFor(device.value))
const editing = computed(() => props.mode === '新增' || props.mode === '编辑')
const title = computed(() => {
  if (props.mode === '准入授权' || props.mode === '撤销授权') return props.mode
  if (props.mode === '绑定' || props.mode === '解绑') return props.mode + '车辆'
  return props.mode + '终端'
})
const confirmation: Record<string, string> = {
  解绑: '解除绑定后，将撤销该终端的有效及待生效授权，历史记录会保留。',
  启用: '确认启用此终端？此前撤销的授权需要重新配置。',
  禁用: '禁用后将撤销有效及待生效授权，车辆绑定和定位监测继续保留。',
  删除: '确认将此终端移出列表？历史绑定和授权记录会保留。',
  撤销授权: '确认撤销这条准入授权？该终端的其他授权继续按各自规则生效。',
}
const fields = reactive<TerminalInput>({
  number: device.value?.number ?? '', label: device.value?.label ?? '', model: device.value?.model ?? '',
  imei: device.value?.imei ?? '', sim: device.value?.sim ?? '', manufacturer: device.value?.manufacturer ?? '',
  enabled: device.value?.enabled ?? true, note: device.value?.note ?? '',
})
const error = ref('')
const selected = ref('')
const queryDefaults = { keyword: '', vehicleType: '', department: '' }
const query = reactive({ ...queryDefaults })
const applied = ref({ ...queryDefaults })
const bound = computed(() => new Set(props.registry.devices.value.map(item => item.vehicleId)))
const choices = computed(() => {
  const { keyword, vehicleType, department } = applied.value
  const text = keyword.trim().toLowerCase()
  return props.registry.vehicles.value.filter(item => (!vehicleType || item.vehicleType === vehicleType)
    && matchesTerminalDepartment(item, department)
    && item.callSign.toLowerCase().includes(text))
})
const selectedCallSign = computed(() => props.registry.vehicles.value.find(item => item.id === selected.value)?.callSign)
function search() {
  applied.value = { ...query }
  if (!choices.value.some(item => item.id === selected.value)) selected.value = ''
}
function resetSearch() {
  Object.assign(query, queryDefaults)
  search()
}

const openedAt = ref(Date.now())
const draft = ref(createAdmissionDraft(props.registry.permissions.scheme))
const mapPreviewOpen = ref(false)
const editor = ref<InstanceType<typeof AdmissionRuleFields>>()
const policy = computed(() => admissionDraftPolicy(draft.value))
const chosen = computed(() => availablePlans('车辆').find(({ plan, version }) => plan.id + ':' + version.id === draft.value.planId))
const rule = computed(() => draft.value.mode === 'scheme' ? chosen.value?.version.time ?? admissionDraftRule(draft.value) : admissionDraftRule(draft.value))
const zoneLabels = defaultAdmissionZones.map(badgeZoneLabel).join('、')
const temporaryWarning = computed(() => vehicle.value?.vehicleType === '临时' && rule.value.scheme === 'recurring'
  ? '当前为临时车辆，请核实是否需要长期授权。' : '')
const confirming = ref(false)
const confirmHeading = ref<HTMLHeadingElement>()
const revokeReason = ref('')
const saveLabel = computed(() => ({
  新增: '确认新增', 编辑: '保存', 绑定: '确认绑定', 解绑: '确认解绑', 启用: '确认启用', 禁用: '确认禁用',
  删除: '确认删除', 准入授权: confirming.value ? '确认生效' : '确认授权', 撤销授权: '确认撤销',
})[props.mode])

function resetAuthorization() {
  openedAt.value = Date.now()
  draft.value = createAdmissionDraft(props.registry.permissions.scheme)
  mapPreviewOpen.value = false
  error.value = ''
}
function cancel() {
  if (confirming.value) {
    confirming.value = false
    error.value = ''
  } else modal.value?.close()
}
function update() {
  const registry = props.registry
  const number = props.number ?? ''
  switch (props.mode) {
    case '新增': return registry.save(fields)
    case '编辑': return registry.save(fields, number)
    case '绑定': return registry.bind(number, selected.value)
    case '准入授权': return registry.authorize(number, defaultAdmissionZones, rule.value, draft.value.note,
      props.reviewId, policy.value)
    case '撤销授权': return registry.revoke(number, props.permitId ?? '', revokeReason.value)
    default: return registry.change(number, props.mode)
  }
}
async function submit() {
  if (props.mode === '准入授权' && !confirming.value) {
    if (!editor.value?.validate()) return
    error.value = ''
    mapPreviewOpen.value = false
    confirming.value = true
    await nextTick()
    confirmHeading.value?.focus()
    return
  }
  const result = update()
  if (!result.ok) { error.value = result.reason; return }
  emit('saved', title.value + '已完成')
}
onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="alarm-review-dialog badge-dialog"
    :class="{
      'badge-dialog-wide': mode === '绑定' || mode === '准入授权',
      'badge-admission-dialog': mode === '准入授权',
      'is-map-expanded': mapPreviewOpen,
    }"
    aria-labelledby="terminal-dialog-title" @close="$emit('dismiss')">
    <form @submit.prevent="mode === '绑定' ? search() : submit()">
      <header class="alarm-review-header">
        <h3 id="terminal-dialog-title">{{ title }}</h3>
        <button type="button" class="alarm-icon-button" aria-label="关闭窗口" @click="modal?.close()"><X :size="18" /></button>
      </header>
      <div class="alarm-review-body badge-dialog-body">
        <div v-if="editing" class="badge-form-grid">
          <label><span>终端编号 <b>*</b></span><input v-model="fields.number" maxlength="32" required :readonly="mode === '编辑'" /></label>
          <label><span>终端名称 <b>*</b></span><input v-model="fields.label" maxlength="40" required /></label>
          <label><span>设备型号</span><input v-model="fields.model" maxlength="40" /></label>
          <label><span>设备 IMEI</span><input v-model="fields.imei" maxlength="40" /></label>
          <label><span>物联网卡号</span><input v-model="fields.sim" maxlength="40" /></label>
          <label><span>生产厂商</span><input v-model="fields.manufacturer" maxlength="40" /></label>
          <AdminSelect v-if="mode === '新增'" v-model="fields.enabled" label="终端状态"
            :options="[{ value: true, label: '启用' }, { value: false, label: '禁用' }]" />
          <label class="badge-form-wide"><span>备注</span><textarea v-model="fields.note" rows="2" maxlength="160" /></label>
        </div>
        <template v-else-if="mode === '绑定'">
          <p class="badge-dialog-context">{{ number }} · {{ device?.label }}</p>
          <div class="badge-person-search terminal-vehicle-search">
            <label><span>车辆查询</span><input v-model="query.keyword" type="search" placeholder="输入车辆呼号" /></label>
            <AdminSelect v-model="query.vehicleType" label="车辆类型" clearable
              :options="[{ value: '', label: '全部类型' }, ...vehicleTypes]" />
            <DepartmentSelect v-model="query.department" />
            <button type="submit" class="review-primary"><Search :size="15" />查询</button>
            <button type="button" class="review-secondary" @click="resetSearch"><RefreshCw :size="14" />重置</button>
          </div>
          <div class="badge-data-scroll" role="region" aria-label="可查询车辆" tabindex="0">
            <table class="badge-detail-table">
              <thead><tr><th>选择</th><th>车辆呼号</th><th>车辆类型</th><th>所属部门</th><th>绑定状态</th></tr></thead>
              <tbody>
                <tr v-for="item in choices" :key="item.id">
                  <td><input v-model="selected" :value="item.id" type="radio" name="terminal-vehicle" :disabled="bound.has(item.id)" :aria-label="'选择' + item.callSign" /></td>
                  <td>{{ item.callSign }}</td><td>{{ item.vehicleType }}</td><td>{{ item.department }}</td>
                  <td>{{ bound.has(item.id) ? '已绑定' : '未绑定' }}</td>
                </tr>
                <tr v-if="!choices.length"><td colspan="5">暂无符合条件的车辆</td></tr>
              </tbody>
            </table>
          </div>
          <p class="badge-dialog-context">已选车辆　{{ selectedCallSign || '未选择' }}</p>
        </template>
        <template v-else>
          <p v-if="mode !== '准入授权'" class="alarm-confirm-prompt">{{ confirmation[mode] }}</p>
          <dl class="alarm-review-fields">
            <div><dt>终端编号</dt><dd>{{ number }}</dd></div><div><dt>车辆呼号</dt><dd>{{ vehicle?.callSign || '未绑定' }}</dd></div>
            <template v-if="vehicle">
              <div><dt>车辆类型</dt><dd>{{ vehicle.vehicleType }}</dd></div><div><dt>所属部门</dt><dd>{{ vehicle.department }}</dd></div>
            </template>
            <template v-if="permit">
              <div><dt>授权区域</dt><dd>{{ badgePermitZoneLabel(permit) }}</dd></div>
              <div><dt>授权方案</dt><dd>{{ badgeSchemeLabels[permit.rule.scheme] }}</dd></div>
            </template>
          </dl>
          <template v-if="mode === '准入授权'">
            <section v-if="confirming" class="terminal-confirm" aria-labelledby="terminal-confirm-title">
              <h4 id="terminal-confirm-title" ref="confirmHeading" tabindex="-1">请确认准入授权</h4>
              <p>{{ zoneLabels }} · {{ draft.mode === 'scheme' ? '方案授权' : '临时授权' }}</p>
              <p v-if="chosen && policy.planId">{{ chosen.version.name }} · {{ versionLabel(chosen.version.version) }}</p>
              <p>{{ describeBadgeRule(rule) }}</p>
              <p v-if="draft.note">{{ draft.note }}</p>
              <small v-if="temporaryWarning" class="badge-warning">{{ temporaryWarning }}</small>
            </section>
            <template v-else>
              <AdmissionRuleFields ref="editor" v-model="draft" v-model:map-preview-open="mapPreviewOpen"
                kind="车辆" :permissions="registry.permissions" :opened-at="openedAt" :warning="temporaryWarning" />
            </template>
          </template>
          <label v-if="mode === '撤销授权'" class="badge-revoke-note"><span>撤销原因（选填）</span><textarea v-model="revokeReason" rows="2" maxlength="160" /></label>
        </template>
        <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
      </div>
      <footer class="alarm-review-footer">
        <button v-if="mode === '准入授权' && !confirming" type="button" class="review-secondary" @click="resetAuthorization">重置</button>
        <button type="button" class="review-secondary" @click="cancel">{{ confirming ? '返回修改' : '取消' }}</button>
        <button v-if="mode === '绑定'" type="button" class="review-primary" :disabled="!selected || bound.has(selected)" @click="submit">{{ saveLabel }}</button>
        <button v-else type="submit" class="review-primary">{{ saveLabel }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.terminal-vehicle-search { grid-template-columns: minmax(0, 1.3fr) repeat(2, minmax(0, 1fr)) auto auto; }
.terminal-confirm { padding: 12px; border: 1px solid var(--admin-border); border-radius: 6px; background: #f6f7fa; font-size: 14px; overflow-wrap: anywhere; }
.terminal-confirm h4, .terminal-confirm p { margin: 0 0 6px; }
@media (max-width: 650px) {
  .terminal-vehicle-search { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
