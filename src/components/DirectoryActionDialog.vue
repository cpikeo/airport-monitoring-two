<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import DepartmentSelect from './DepartmentSelect.vue'
import DirectoryPersonPicker from './DirectoryPersonPicker.vue'
import type { Employee } from '@/services/personnel'
import { managedPhone, profileFor, type AccountDraft, type DirectoryRegistry, type EmployeeDraft, type SystemAccount } from '@/services/directoryRegistry'
import { roleGrants, roleRecords } from '@/services/systemRoles'

const props = defineProps<{
  registry: DirectoryRegistry
  mode: 'person-form' | 'account-form' | 'role-form' | 'link-form' | 'person-action' | 'account-action'
  person?: Employee
  account?: SystemAccount
  personAction?: '离职' | '恢复在职' | '删除'
  accountAction?: '启用' | '禁用' | '删除' | '重置密码' | '撤销会话'
}>()
const emit = defineEmits<{ close: []; saved: [string] }>()
const dialog = ref<HTMLDialogElement>()
const busy = ref(false)
const error = ref('')
const credentials = ref<{ account: string; password: string }>()
const creatingPerson = props.mode === 'person-form' && !props.person
const creatingAccount = props.mode === 'account-form' && !props.account
const newTogether = ref(false)
const linked = ref(Boolean(props.person || !props.account || props.account.employeeId))
const person = reactive<EmployeeDraft>({
  id: props.person?.id ?? '', name: props.person?.name ?? '', phone: props.person?.phone ?? '',
  department: props.person?.department ?? '', position: props.person?.position ?? '',
  note: props.person?.note ?? '', status: props.person?.status ?? '在职',
})
const employeeId = ref(props.person?.id || props.account?.employeeId || '')
const account = reactive<AccountDraft>({
  account: props.account?.account ?? props.person?.id.toLowerCase() ?? '', name: props.account?.name ?? '',
  department: props.account?.department ?? '', phone: props.account?.phone ?? '',
  authPhone: props.account?.authPhone ?? '', note: props.account?.note ?? '',
  roleIds: [...(props.account?.roleIds ?? [])], enabled: props.account?.enabled ?? true,
})
let suggestedUsername = account.account
function suggestUsername(id: string) {
  if (account.account === suggestedUsername) account.account = id.toLowerCase()
  suggestedUsername = id.toLowerCase()
}
watch(() => person.id, value => { if (creatingPerson) suggestUsername(value.trim()) })
watch(employeeId, value => { if (creatingAccount && linked.value) suggestUsername(value) })
watch(() => person.status, value => { if (value === '离职') newTogether.value = false })
const accountProfile = computed(() => props.account?.employeeId ? profileFor(props.account) : undefined)
const title = computed(() => {
  if (credentials.value) return '初始登录信息'
  switch (props.mode) {
    case 'person-form': return props.person ? '编辑人员' : '新增人员'
    case 'account-form': return props.account ? '编辑用户' : props.person ? '创建系统账号' : '新增用户'
    case 'role-form': return '角色分配'
    case 'link-form': return '关联人员'
    case 'person-action': return props.personAction === '删除' ? '删除人员' : props.personAction === '离职' ? '办理离职' : '恢复在职'
    case 'account-action': return props.accountAction === '重置密码' || props.accountAction === '撤销会话' ? props.accountAction : props.accountAction + '账号'
  }
})
const accountFields = computed(() => props.mode === 'account-form' || newTogether.value)
const roleFields = computed(() => creatingAccount || newTogether.value || props.mode === 'role-form')
const availableRoles = computed(() => roleRecords.value.filter(role => role.enabled || props.account?.roleIds.includes(role.id)))
const showPicker = computed(() => props.mode === 'link-form' || (creatingAccount && linked.value && !props.person))
const confirmText = computed(() => {
  if (props.mode === 'person-action') {
    if (props.personAction === '离职') return '确认后将解除工牌关联，撤销受影响的准入授权，并禁用关联账号及结束会话。'
    if (props.personAction === '恢复在职') return '确认恢复在职？工牌绑定、准入授权和账号启用需重新办理。'
    return '确认将该人员移出在用档案？历史记录会保留。'
  }
  switch (props.accountAction) {
    case '禁用': return '确认禁用账号并结束已有会话？'
    case '删除': return '确认删除此禁用账号？关联人员档案及工牌准入仍可正常管理。'
    case '启用': return '确认恢复此账号的登录资格？'
    case '重置密码': return '确认生成新的初始密码？原密码和已有会话将失效。'
    case '撤销会话': return '确认结束此账号当前的登录会话？'
    default: return ''
  }
})

async function submit() {
  if (busy.value) return
  error.value = ''
  busy.value = true
  const actionTitle = title.value
  try {
    const registry = props.registry
    const personId = props.person?.id
    const accountId = props.account?.id
    if (showPicker.value && !employeeId.value) throw new Error('请选择关联人员。')
    if (roleFields.value && !roleGrants(account.roleIds).length) throw new Error('请至少选择一个启用的系统角色。')
    if ((creatingAccount || newTogether.value) && !managedPhone(account.authPhone.trim())) throw new Error('请输入 11 位演示认证手机号。')
    switch (props.mode) {
      case 'person-form': {
        const issued = await registry.savePerson(person, personId, newTogether.value ? account : undefined)
        if (issued) credentials.value = issued
        break
      }
      case 'account-form':
        if (accountId) registry.editAccount(accountId, account)
        else credentials.value = await registry.createAccount({ ...account, employeeId: linked.value ? employeeId.value : undefined })
        break
      case 'role-form': registry.changeAccount(accountId!, '角色分配', account.roleIds); break
      case 'link-form': registry.changeAccount(accountId!, '关联人员', employeeId.value); break
      case 'person-action': registry.changePerson(personId!, props.personAction!); break
      case 'account-action':
        if (props.accountAction === '重置密码') credentials.value = await registry.resetPassword(accountId!)
        else registry.changeAccount(accountId!, props.accountAction!)
    }
    if (!credentials.value) emit('saved', actionTitle + '已完成')
    else dialog.value?.scrollTo({ top: 0 })
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '操作失败，请重试。'
  } finally { busy.value = false }
}

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="alarm-review-dialog badge-dialog" :class="{ 'badge-dialog-wide': showPicker && !credentials }"
    aria-labelledby="directory-dialog-title" @cancel="busy && $event.preventDefault()" @close="$emit('close')">
    <form @submit.prevent="submit">
      <header class="alarm-review-header">
        <h3 id="directory-dialog-title">{{ title }}</h3>
        <button type="button" class="alarm-icon-button" aria-label="关闭窗口" :disabled="busy" @click="dialog?.close()"><X :size="18" /></button>
      </header>
      <div class="alarm-review-body badge-dialog-body">
        <template v-if="credentials">
          <dl class="alarm-review-fields directory-credentials">
            <div><dt>系统用户名</dt><dd>{{ credentials.account }}</dd></div>
            <div><dt>一次性初始密码</dt><dd><code>{{ credentials.password }}</code></dd></div>
          </dl>
          <p class="badge-dialog-context">初始密码仅在此处显示，24 小时内有效。首次登录时需修改。</p>
        </template>
        <template v-else>
          <p v-if="mode === 'person-action' || mode === 'account-action'" class="alarm-confirm-prompt">{{ confirmText }}</p>
          <dl v-if="personAction || accountAction || (creatingAccount && props.person)" class="alarm-review-fields">
            <div><dt>{{ props.person ? '姓名' : '系统用户名' }}</dt><dd>{{ props.person?.name || props.account?.account }}</dd></div>
            <div v-if="props.person"><dt>工号</dt><dd>{{ props.person.id }}</dd></div>
            <div v-if="creatingAccount && props.person"><dt>所属部门</dt><dd>{{ props.person.department }}</dd></div>
            <div v-if="creatingAccount && props.person"><dt>联系电话</dt><dd>{{ props.person.phone }}</dd></div>
          </dl>
          <template v-if="mode === 'person-form'">
            <div class="badge-form-grid">
              <label><span>姓名</span><input v-model="person.name" required maxlength="64" /></label>
              <label><span>工号</span><input v-model="person.id" required maxlength="64" :readonly="!creatingPerson" /></label>
              <label><span>联系电话</span><input v-model="person.phone" type="tel" required maxlength="32" /></label>
              <DepartmentSelect v-model="person.department" leaves-only />
              <label><span>岗位</span><input v-model="person.position" required maxlength="100" /></label>
              <AdminSelect v-if="creatingPerson" v-model="person.status" label="人员状态"
                :options="['在职', '离职']" />
              <label class="badge-form-wide"><span>人员备注</span><textarea v-model="person.note" maxlength="500" rows="2" /></label>
            </div>
            <p v-if="props.person && (person.department !== props.person.department || person.position !== props.person.position)" class="badge-dialog-context badge-warning">部门或岗位有变更，请复核该人员的角色与准入授权。</p>
            <label v-if="creatingPerson && registry.permissions.editUsers && person.status === '在职'" class="directory-check">
              <input v-model="newTogether" type="checkbox" />同时创建系统账号
            </label>
          </template>
          <AdminSelect v-if="creatingAccount && !props.person" v-model="linked" label="用户类型"
            :options="[{ value: true, label: '人员关联用户' }, { value: false, label: '独立系统用户' }]" />
          <DirectoryPersonPicker v-if="showPicker" v-model="employeeId" :registry="registry" :except-id="props.account?.id" />
          <p v-if="mode === 'link-form'" class="badge-dialog-context">保存关联后，现有会话会结束。账号的认证手机号继续按原设置验证。</p>
          <div v-if="accountFields" class="badge-form-grid">
            <label><span>系统用户名</span><input v-model="account.account" required minlength="3" maxlength="64" autocomplete="off" /></label>
            <template v-if="mode === 'account-form' && !linked">
              <label><span>用户姓名</span><input v-model="account.name" required maxlength="64" /></label>
              <label><span>联系电话</span><input v-model="account.phone" type="tel" required maxlength="32" :readonly="!creatingAccount" /></label>
              <DepartmentSelect v-model="account.department" leaves-only />
            </template>
            <template v-if="accountProfile">
              <div><span class="badge-dialog-context">用户姓名</span><p>{{ accountProfile.name }}</p></div>
              <div><span class="badge-dialog-context">联系电话</span><p>{{ accountProfile.phone }}</p></div>
              <a :href="'#/admin/personnel?id=' + encodeURIComponent(props.account?.employeeId || '')" class="badge-link">到人员管理维护档案</a>
            </template>
            <template v-if="creatingAccount || newTogether">
              <label><span>演示认证手机号</span><input v-model="account.authPhone" type="tel" required maxlength="11" inputmode="numeric" /></label>
              <AdminSelect v-model="account.enabled" label="账号状态"
                :options="[{ value: true, label: '启用' }, { value: false, label: '禁用' }]" />
              <p class="badge-dialog-context badge-form-wide">系统随机生成初始密码，首次登录时需修改。</p>
            </template>
            <label class="badge-form-wide"><span>账号备注</span><textarea v-model="account.note" maxlength="500" rows="2" /></label>
          </div>
          <fieldset v-if="roleFields" class="directory-role-fields">
            <legend>系统角色</legend>
            <label v-for="role in availableRoles" :key="role.id" class="directory-check">
              <input v-model="account.roleIds" type="checkbox" :value="role.id" />{{ role.label }}{{ role.enabled ? '' : '（停用）' }}
            </label>
          </fieldset>
          <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
        </template>
      </div>
      <footer class="alarm-review-footer">
        <button v-if="credentials" type="button" class="review-primary" @click="$emit('saved', '账号设置已保存')">完成</button>
        <template v-else>
          <button type="button" class="review-secondary" :disabled="busy" @click="dialog?.close()">取消</button>
          <button type="submit" class="review-primary" :disabled="busy">{{ busy ? '保存中' : (personAction || accountAction) ? '确认' : '保存' }}</button>
        </template>
      </footer>
    </form>
  </dialog>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.directory-role-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 10px; border: 1px solid var(--admin-border); border-radius: 6px; }
.directory-role-fields legend { color: var(--admin-muted); font-size: 13px; }
.directory-check { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.directory-check input { accent-color: var(--admin-blue); }
.directory-credentials { grid-template-columns: 1fr; user-select: text; }
.directory-credentials code { color: var(--admin-blue); }
</style>
