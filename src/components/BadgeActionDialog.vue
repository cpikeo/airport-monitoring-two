<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { availablePlans } from '@/services/planRegistry'
import { versionLabel } from '@/services/admissionPlans'
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { Plus, RefreshCw, Search, X } from 'lucide-vue-next'
import DepartmentSelect from './DepartmentSelect.vue'
import AdmissionRuleFields from './AdmissionRuleFields.vue'
import { admissionDraftPolicy, admissionDraftRule, createAdmissionDraft, defaultAdmissionZones } from '@/services/admissionDraft'
import {
  badgePermitEnd, badgePermitZoneLabel, badgeZoneLabel, describeBadgeRule, badgeSchemeLabels, type BadgeContact,
} from '@/services/badgeAuthorization'
import { matchesBadgeDepartment, type BadgeInput, type BadgeRegistry } from '@/services/badgeRegistry'

const props = defineProps<{
  registry: BadgeRegistry
  mode: '新增' | '编辑' | '绑定' | '解绑' | '启用' | '禁用' | '删除' | '准入授权' | '撤销授权'
  number?: string
  permitId?: string
}>()
const emit = defineEmits<{ dismiss: []; saved: [message: string] }>()
const modal = ref<HTMLDialogElement>()
const device = computed(() => props.registry.get(props.number))
const person = computed(() => props.registry.targetFor(device.value))
const permit = computed(() => props.number ? props.registry.permitsFor(props.number).find(item => item.id === props.permitId) : undefined)
const editing = computed(() => props.mode === '新增' || props.mode === '编辑')
const title = computed(() => props.mode === '准入授权' || props.mode === '撤销授权' ? props.mode : props.mode === '绑定' ? '绑定人员' : props.mode + (props.mode === '解绑' ? '人员' : '工牌'))
const confirmation: Record<string, string> = {
  解绑: '解除绑定后，工牌的有效及待生效授权都会撤销。',
  启用: '确认启用此工牌？此前撤销的授权需要重新配置。',
  禁用: '禁用将撤销工牌所有有效及待生效授权，人员绑定和定位监测继续保留。',
  删除: '确认从工牌列表移除此工牌？历史绑定和授权记录会保留。',
  撤销授权: '确认撤销这条准入授权？该工牌的其他授权继续按各自规则生效。',
}
const fields = reactive<BadgeInput>({
  number: device.value?.number ?? '', label: device.value?.label ?? '', model: device.value?.model ?? '',
  imei: device.value?.imei ?? '', sim: device.value?.sim ?? '', manufacturer: device.value?.manufacturer ?? '',
  enabled: device.value?.enabled ?? true, note: device.value?.note ?? '',
})
const error = ref('')
const selected = ref('')
const offerBinding = props.mode === '绑定' ||
  (props.mode === '准入授权' && !device.value?.personId && props.registry.permissions.maintain)
const bindingMethod = ref<'none' | 'existing' | 'temporary'>(props.mode === '绑定' ? 'existing' : 'none')
const contact = reactive<BadgeContact>({ name: '', phone: '' })
const bindingSelection = computed(() => {
  if (bindingMethod.value === 'existing') return selected.value
  if (bindingMethod.value === 'temporary') return contact
})
const personSearch = reactive({ keyword: '', department: '' })
const appliedPersonSearch = ref({ ...personSearch })
const boundPeople = computed(() => new Set(props.registry.devices.value.map(item => item.personId)))
const people = computed(() => {
  const { keyword, department } = appliedPersonSearch.value
  const query = keyword.trim().toLowerCase()
  return props.registry.personnel.value.filter(item => matchesBadgeDepartment(item, department) &&
    [item.name, item.id, item.phone, item.position].some(value => value.toLowerCase().includes(query)))
})
const selectedPerson = computed(() => props.registry.personnel.value.find(item => item.id === selected.value))
function searchPeople() {
  appliedPersonSearch.value = { ...personSearch }
  if (!people.value.some(item => item.id === selected.value)) selected.value = ''
}
function resetPeople() {
  Object.assign(personSearch, { keyword: '', department: '' })
  searchPeople()
}

const openedAt = Date.now()
const hasUnboundPermits = computed(() => Boolean(props.number && props.registry.permitsFor(props.number).some(
  item => !item.person && !item.revoked && (badgePermitEnd(item) ?? Infinity) > openedAt,
)))
const authorize = ref(createAdmissionDraft(props.registry.permissions.scheme))
const confirming = ref(false)
const confirmHeading = ref<HTMLElement>()
const chosen = computed(() => authorize.value.mode === 'scheme'
  ? availablePlans('人员').find(({ plan, version }) => plan.id + ':' + version.id === authorize.value.planId)
  : undefined)
const confirmPerson = computed(() => bindingMethod.value === 'temporary' ? contact :
  bindingMethod.value === 'existing' ? selectedPerson.value : person.value)
const mapPreviewOpen = ref(false)
const ruleFields = ref<InstanceType<typeof AdmissionRuleFields>>()
const revokeReason = ref('')

function update() {
  const registry = props.registry
  const number = props.number ?? ''
  switch (props.mode) {
    case '新增': return registry.save(fields)
    case '编辑': return registry.save(fields, number)
    case '绑定': return registry.bind(number, bindingMethod.value === 'temporary' ? contact : selected.value)
    case '准入授权':
      return registry.authorize(number, defaultAdmissionZones, admissionDraftRule(authorize.value), authorize.value.note, bindingSelection.value, admissionDraftPolicy(authorize.value))
    case '撤销授权': return registry.revoke(number, props.permitId ?? '', revokeReason.value)
    default: return registry.change(number, props.mode)
  }
}

function cancel() {
  if (!confirming.value) return modal.value?.close()
  confirming.value = false
  error.value = ''
}

async function submit() {
  if (props.mode === '准入授权' && !confirming.value) {
    if (!ruleFields.value?.validate()) return
    error.value = ''
    mapPreviewOpen.value = false
    confirming.value = true
    await nextTick()
    confirmHeading.value?.focus()
    return
  }
  const result = update()
  if (!result.ok) { error.value = result.reason; return }
  emit('saved', props.mode === '准入授权' && bindingSelection.value ? '人员绑定和准入授权已完成' : title.value + '已完成')
}

onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="alarm-review-dialog badge-dialog"
    :class="{
      'badge-dialog-wide': mode === '绑定' || mode === '准入授权' || bindingMethod === 'existing',
      'badge-admission-dialog': mode === '准入授权',
      'is-map-expanded': mapPreviewOpen,
    }"
    aria-labelledby="badge-dialog-title" @close="$emit('dismiss')">
    <form @submit.prevent="submit">
      <header class="alarm-review-header">
        <h3 id="badge-dialog-title">{{ title }}</h3>
        <button class="alarm-icon-button" type="button" aria-label="关闭窗口" @click="modal?.close()"><X :size="18" /></button>
      </header>
      <div class="alarm-review-body badge-dialog-body">
        <section v-if="confirming" class="badge-confirm" aria-labelledby="badge-confirm-title">
          <h4 id="badge-confirm-title" ref="confirmHeading" tabindex="-1">请确认准入授权</h4>
          <dl class="alarm-review-fields">
            <div><dt>工牌编号</dt><dd>{{ number }}</dd></div>
            <div><dt>{{ bindingMethod === 'none' ? '绑定人员' : '本次绑定' }}</dt>
              <dd>{{ confirmPerson?.name || '未绑定' }} {{ confirmPerson?.phone }}</dd></div>
            <div><dt>准入区域</dt><dd>{{ defaultAdmissionZones.map(badgeZoneLabel).join('、') }}</dd></div>
            <div><dt>授权方式</dt><dd>{{ authorize.mode === 'scheme' ? '方案授权' : '临时授权' }}</dd></div>
            <div v-if="chosen"><dt>授权方案</dt><dd>{{ chosen.version.name }} · {{ versionLabel(chosen.version.version) }}</dd></div>
            <div><dt>授权时段</dt><dd>{{ describeBadgeRule(chosen?.version.time ?? admissionDraftRule(authorize)) }}</dd></div>
            <div v-if="authorize.note"><dt>授权说明</dt><dd>{{ authorize.note }}</dd></div>
          </dl>
        </section>
        <template v-else>
        <div v-if="editing" class="badge-form-grid">
          <label><span>工牌编号 <b>*</b></span><input v-model="fields.number" maxlength="32" required :readonly="mode === '编辑'" /></label>
          <label><span>工牌名称 <b>*</b></span><input v-model="fields.label" maxlength="40" required /></label>
          <label><span>设备型号</span><input v-model="fields.model" maxlength="40" /></label>
          <label><span>设备 IMEI</span><input v-model="fields.imei" maxlength="40" /></label>
          <label><span>物联网卡号</span><input v-model="fields.sim" maxlength="40" /></label>
          <label><span>生产厂商</span><input v-model="fields.manufacturer" maxlength="40" /></label>
          <AdminSelect v-if="mode === '新增'" v-model="fields.enabled" label="工牌状态"
            :options="[{ value: true, label: '启用' }, { value: false, label: '禁用' }]" />
          <label class="badge-form-wide"><span>备注</span><textarea v-model="fields.note" rows="2" maxlength="160" /></label>
        </div>

        <template v-else-if="mode === '绑定'">
          <p class="badge-dialog-context">{{ number }} · {{ device?.label }}</p>

        </template>

        <template v-else-if="mode === '准入授权'">
          <dl class="alarm-review-fields">
            <div><dt>工牌编号</dt><dd>{{ number }}</dd></div><div><dt>绑定人员</dt><dd>{{ person?.name || '未绑定' }}</dd></div>
            <div v-if="person?.temporary"><dt>联系电话</dt><dd>{{ person.phone }}</dd></div>
            <template v-else-if="person">
              <div><dt>所属部门</dt><dd>{{ person.department }}</dd></div><div><dt>岗位</dt><dd>{{ person.position }}</dd></div>
            </template>
          </dl>
        </template>

        <template v-else>
          <p class="alarm-confirm-prompt">{{ confirmation[mode] }}</p>
          <dl class="alarm-review-fields">
            <div><dt>工牌编号</dt><dd>{{ number }}</dd></div>
            <div><dt>关联人员</dt><dd>{{ permit ? (permit.person?.name || permit.temporaryPerson?.name || '未登记') : (person?.name || '未绑定') }}</dd></div>
            <div v-if="permit"><dt>授权方案</dt><dd>{{ badgeSchemeLabels[permit.rule.scheme] }}</dd></div>
            <div v-if="permit"><dt>授权区域</dt><dd>{{ badgePermitZoneLabel(permit) }}</dd></div>
          </dl>
          <label v-if="mode === '撤销授权'" class="badge-revoke-note"><span>撤销原因（选填）</span><textarea v-model="revokeReason" rows="2" maxlength="160" /></label>
        </template>
        <fieldset v-if="offerBinding" class="badge-binding-method" @change="error = ''">
          <legend>{{ mode === '准入授权' ? '人员绑定（可选）' : '人员来源' }}</legend>
          <label v-if="mode === '准入授权'"><input v-model="bindingMethod" type="radio" name="badge-binding-method" value="none" />直接授权</label>
          <label><input v-model="bindingMethod" type="radio" name="badge-binding-method" value="existing" />选择现有人员</label>
          <label><input v-model="bindingMethod" type="radio" name="badge-binding-method" value="temporary" />录入临时人员</label>
        </fieldset>
        <p v-if="hasUnboundPermits && bindingMethod !== 'none'" class="badge-dialog-context badge-warning">绑定后，此工牌未绑定时办理的授权将撤销。</p>
        <template v-if="bindingMethod === 'existing'">
          <div class="badge-person-search">
            <label><span>人员查询</span><input v-model="personSearch.keyword" type="search" placeholder="姓名、工号、电话或岗位" @keydown.enter.prevent="searchPeople" /></label>
            <DepartmentSelect v-model="personSearch.department" />
            <button type="button" class="review-primary" @click="searchPeople"><Search :size="15" />查询</button>
            <button type="button" class="review-secondary" @click="resetPeople"><RefreshCw :size="14" />重置</button>
          </div>
          <div class="badge-data-scroll" role="region" aria-label="可查询人员" tabindex="0">
            <table class="badge-detail-table">
              <thead><tr><th>选择</th><th>姓名</th><th>工号</th><th>联系电话</th><th>所属部门</th><th>岗位</th></tr></thead>
              <tbody>
                <tr v-for="item in people" :key="item.id">
                  <td><span v-if="boundPeople.has(item.id)">已绑定</span><input v-else v-model="selected" :value="item.id" type="radio" name="badge-person" :aria-label="'选择' + item.name" /></td>
                  <td>{{ item.name }}</td><td>{{ item.id }}</td><td>{{ item.phone }}</td><td>{{ item.department }}</td><td>{{ item.position }}</td>
                </tr>
                <tr v-if="!people.length"><td colspan="6">暂无符合条件的人员</td></tr>
              </tbody>
            </table>
          </div>
          <p class="badge-dialog-context">已选人员　{{ selectedPerson?.name ?? '未选择' }}</p>
        </template>
        <fieldset v-if="bindingMethod === 'temporary'" class="badge-contact badge-form-grid">
          <legend>临时人员信息</legend>
          <label><span>姓名 <b>*</b></span><input v-model="contact.name" maxlength="40" required /></label>
          <label><span>联系电话 <b>*</b></span><input v-model="contact.phone" type="tel" maxlength="32" required /></label>
        </fieldset>
        <AdmissionRuleFields v-if="mode === '准入授权'" ref="ruleFields" v-model="authorize" kind="人员"
          v-model:map-preview-open="mapPreviewOpen" :permissions="registry.permissions" :opened-at="openedAt" />
        </template>
        <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
      </div>
      <footer class="alarm-review-footer">
        <button type="button" class="review-secondary" @click="cancel">{{ confirming ? '返回修改' : '取消' }}</button>
        <button type="submit" class="review-primary" :disabled="bindingMethod === 'existing' && (!selected || boundPeople.has(selected))">
          <Plus v-if="mode === '新增'" :size="15" />{{ mode === '新增' || mode === '编辑' ? '保存' : mode === '准入授权' ? (confirming ? '确认生效' : '确认授权') : '确认' + mode }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.badge-confirm h4 { margin: 0 0 12px; }
.badge-binding-method, .badge-contact { min-width: 0; margin: 0; padding: 0; border: 0; }
.badge-binding-method { display: flex; flex-wrap: wrap; gap: 6px 16px; }
.badge-binding-method legend, .badge-contact legend { margin-bottom: 6px; padding: 0; color: var(--admin-muted); font-size: 13px; }
.badge-binding-method label { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; cursor: pointer; }
.badge-binding-method input { margin: 0; accent-color: var(--admin-blue); }
</style>
