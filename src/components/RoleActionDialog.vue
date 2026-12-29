<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'
import type { RoleRegistry } from '@/services/roleRegistry'
import { isAssignableGrant, permissionGroups, permissionLabel, type RoleDraft, type SystemRole } from '@/services/systemRoles'

const props = defineProps<{ registry: RoleRegistry; role?: SystemRole; action?: '启用' | '停用' | '删除' }>()
const emit = defineEmits<{ dismiss: []; saved: [message: string] }>()
const title = props.action ? props.action + '角色' : props.role ? '编辑角色' : '新增角色'
const modal = ref<HTMLDialogElement>()
const confirmation = ref<HTMLElement>()
const confirmed = ref(false)
const error = ref('')
const fields = reactive<RoleDraft>(props.role ? {
  label: props.role.label, code: props.role.code, description: props.role.description, order: props.role.order, grants: [...props.role.grants],
} : { label: '', code: '', description: '', order: 100, grants: [] })
const assignedCount = computed(() => props.role ? props.registry.counts.value.get(props.role.id) ?? 0 : 0)
const assignableGroups = permissionGroups.map(group => ({ ...group, permissions: group.permissions.filter(item => isAssignableGrant(item.id)) }))
const added = computed(() => fields.grants.filter(id => !props.role?.grants.includes(id)))
const removed = computed(() => props.role?.grants.filter(id => !fields.grants.includes(id)) ?? [])
const prompts = {
  启用: '角色启用后，已有分配重新生效，并可分配给其他账号。',
  停用: '角色停用后停止授予权限，已有分配仍会保留。仅有此启用角色的账号需重新分配角色后才能登录。',
  删除: '确认删除该自定义角色？仍分配给账号的角色会被拦截删除。',
}
async function submit() {
  error.value = ''
  if (!props.action && !fields.grants.length) {
    error.value = '请至少选择一项权限。'
    return
  }
  if (!props.action && props.role?.enabled && assignedCount.value && !confirmed.value && (added.value.length || removed.value.length)) {
    confirmed.value = true
    await nextTick()
    confirmation.value?.focus()
    return
  }
  try {
    if (props.role && props.action) props.registry.change(props.role.id, props.action)
    else props.registry.save(fields, props.role)
    emit('saved', title + '已完成')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存失败，请重试。'
    confirmed.value = false
  }
}
function cancel() {
  if (confirmed.value) confirmed.value = false
  else modal.value?.close()
}
onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="alarm-review-dialog badge-dialog" :class="{ 'badge-dialog-wide': !action }"
    aria-labelledby="role-action-title" @close="emit('dismiss')">
    <form @submit.prevent="submit">
      <header class="alarm-review-header">
        <h3 id="role-action-title">{{ title }}</h3>
        <button type="button" class="alarm-icon-button" aria-label="关闭窗口" @click="modal?.close()"><X :size="18" /></button>
      </header>
      <div class="alarm-review-body badge-dialog-body">
        <template v-if="action && role">
          <p class="badge-dialog-context">{{ role.label }} · {{ role.code }} · 关联 {{ assignedCount }} 个账号</p>
          <p class="alarm-confirm-prompt">{{ prompts[action] }}</p>
          <p v-if="action !== '删除' && assignedCount" class="badge-dialog-context">实际权限发生变化的账号需要重新登录。</p>
        </template>
        <section v-else-if="confirmed" class="role-confirmation" aria-labelledby="role-grant-confirm">
          <h4 id="role-grant-confirm" ref="confirmation" tabindex="-1">确认更新角色权限</h4>
          <p>{{ role?.label }}已分配给 {{ assignedCount }} 个账号，实际权限发生变化的账号需要重新登录。</p>
          <p v-if="added.length"><strong>新增权限</strong> {{ added.map(permissionLabel).join('、') }}</p>
          <p v-if="removed.length"><strong>移除权限</strong> {{ removed.map(permissionLabel).join('、') }}</p>
        </section>
        <template v-else>
          <div class="badge-form-grid">
            <label><span>角色名称 <b>*</b></span><input v-model="fields.label" required maxlength="64" /></label>
            <label><span>角色编码 <b>*</b></span><input v-model="fields.code" placeholder="如 vehicle-auditor" :readonly="Boolean(role)" required maxlength="32" /></label>
            <label><span>显示顺序 <b>*</b></span><input v-model.number="fields.order" type="number" min="0" max="9999" step="1" required /></label>
            <label class="badge-form-wide"><span>角色说明</span><textarea v-model="fields.description" rows="2" maxlength="500" /></label>
          </div>
          <section class="role-permission-form" aria-labelledby="role-permission-heading">
            <h4 id="role-permission-heading">功能权限 <span>已选 {{ fields.grants.length }} 项</span></h4>
            <div class="role-grant-groups">
              <fieldset v-for="group in assignableGroups" :key="group.name">
                <legend>{{ group.name }}</legend>
                <label v-for="permission in group.permissions" :key="permission.id">
                  <input v-model="fields.grants" type="checkbox" :value="permission.id" :aria-label="permission.label" />
                  <span>{{ permission.label }}<small>{{ permission.detail }}</small></span>
                </label>
              </fieldset>
            </div>
          </section>
        </template>
        <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
      </div>
      <footer class="alarm-review-footer">
        <button type="button" class="review-secondary" @click="cancel">{{ confirmed ? '返回修改' : '取消' }}</button>
        <button type="submit" class="review-primary" :class="{ 'role-action-danger': action === '删除' || action === '停用' }">
          {{ action ? '确认' + action : confirmed ? '确认保存' : '保存' }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.role-permission-form h4, .role-confirmation h4 { margin: 0; font-size: 15px; }
.role-permission-form h4 span { margin-inline-start: 8px; color: var(--admin-muted); font-size: 13px; font-weight: 400; }
.role-grant-groups { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 10px; margin-top: 10px; }
.role-grant-groups fieldset { min-width: 0; margin: 0; border: 1px solid var(--admin-border); border-radius: 6px; }
.role-grant-groups legend { font-size: 13px; font-weight: 650; }
.role-grant-groups label { display: flex; align-items: start; gap: 8px; padding: 5px 0; font-size: 13px; cursor: pointer; }
.role-grant-groups input { margin-top: 3px; accent-color: var(--admin-blue); }
.role-grant-groups small { display: block; color: var(--admin-muted); font-size: 12px; }
.role-confirmation { padding: 13px; border: 1px solid var(--admin-border); border-radius: 5px; background: #f6f8fb; font-size: 14px; }
.role-confirmation p { margin: 7px 0 0; }
.role-action-danger { background: #be303d; }
.role-action-danger:hover { background: #a02733; }
@media (max-width: 560px) { .role-grant-groups { grid-template-columns: 1fr; } }
</style>
