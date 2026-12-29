<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
import type { PermissionEntry } from '@/services/permissionRegistry'
import type { PermissionAssignmentPreview, RoleRegistry } from '@/services/roleRegistry'
import { ADMIN_ROLE_ID, permissionLabel, permissionSources } from '@/services/systemRoles'

const props = defineProps<{ permission: PermissionEntry; registry: RoleRegistry }>()
const emit = defineEmits<{ dismiss: []; saved: [] }>()
const modal = ref<HTMLDialogElement>()
const confirmHeading = ref<HTMLHeadingElement>()
const roleOptions = computed(() => props.registry.roles.value.filter(role => role.id !== ADMIN_ROLE_ID))
const initial = roleOptions.value.filter(role => role.grants.includes(props.permission.id)).map(role => role.id)
const selected = ref([...initial])
const preview = ref<PermissionAssignmentPreview>()
const error = ref('')
const hasChanges = computed(() => selected.value.length !== initial.length || selected.value.some(id => !initial.includes(id)))

function cancel() {
  if (preview.value) {
    preview.value = undefined
    error.value = ''
  } else modal.value?.close()
}

async function submit() {
  error.value = ''
  try {
    if (preview.value) {
      props.registry.assignPermission(props.permission.id, selected.value, initial, preview.value.fingerprint)
      emit('saved')
      return
    }
    preview.value = props.registry.previewPermission(props.permission.id, selected.value, initial)
    await nextTick()
    confirmHeading.value?.focus()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存失败，请重试。'
    preview.value = undefined
  }
}
onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="alarm-review-dialog badge-dialog badge-dialog-wide" aria-labelledby="permission-grant-title" @close="emit('dismiss')">
    <form @submit.prevent="submit">
      <header class="alarm-review-header">
        <h3 id="permission-grant-title">分配权限</h3>
        <button type="button" class="alarm-icon-button" aria-label="关闭窗口" @click="modal?.close()"><X :size="18" /></button>
      </header>
      <div class="alarm-review-body badge-dialog-body">
        <strong>{{ permission.label }} · {{ permission.id }}</strong>
        <template v-if="!preview">
          <p class="badge-dialog-context">勾选角色以分配此权限。随其他权限获得的访问权限由其来源权限控制。</p>
          <div class="badge-data-scroll permission-assignment-table" tabindex="0" role="region" aria-label="可分配角色">
            <table class="badge-detail-table">
              <thead><tr><th scope="col">直接分配</th><th scope="col">角色名称</th><th scope="col">角色状态</th><th scope="col">关联账号</th><th scope="col">其他授权来源</th></tr></thead>
              <tbody>
                <tr v-for="role in roleOptions" :key="role.id">
                  <td><input v-model="selected" type="checkbox" :value="role.id" :aria-label="'直接分配给' + role.label" /></td>
                  <td>{{ role.label }}</td><td>{{ role.enabled ? '启用' : '停用' }}</td><td>{{ registry.counts.value.get(role.id) ?? 0 }}</td>
                  <td>{{ permissionSources(role.grants, permission.id).filter(id => id !== permission.id).map(permissionLabel).join('、') || '—' }}</td>
                </tr>
                <tr v-if="!roleOptions.length"><td colspan="5">暂无可分配角色</td></tr>
              </tbody>
            </table>
          </div>
        </template>
        <section v-else class="permission-impact" aria-labelledby="permission-impact-heading">
          <h4 id="permission-impact-heading" ref="confirmHeading" tabindex="-1">确认权限变更</h4>
          <div class="permission-impact-changes">
            <div><strong>分配给</strong><p>{{ preview.changes.filter(item => item.added).map(item => item.role.label).join('、') || '—' }}</p></div>
            <div><strong>取消分配</strong><p>{{ preview.changes.filter(item => !item.added).map(item => item.role.label).join('、') || '—' }}</p></div>
          </div>
          <p>共 {{ preview.affected.length }} 个账号的生效权限将发生变化。<template v-if="preview.affected.length">受影响账号的已有会话会结束。</template></p>
          <div v-if="preview.affected.length" class="badge-data-scroll permission-assignment-table" role="region" aria-label="受影响账号" tabindex="0">
            <table class="badge-detail-table">
              <thead><tr><th scope="col">账号</th><th scope="col">新增权限</th><th scope="col">失去权限</th></tr></thead>
              <tbody>
                <tr v-for="account in preview.affected" :key="account.id">
                  <td>{{ account.account }}{{ account.enabled ? '' : '（禁用）' }}</td>
                  <td>{{ account.added.map(permissionLabel).join('、') || '—' }}</td>
                  <td>{{ account.removed.map(permissionLabel).join('、') || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
      </div>
      <footer class="alarm-review-footer">
        <button type="button" class="review-secondary" @click="cancel">{{ preview ? '返回修改' : '取消' }}</button>
        <button type="submit" class="review-primary" :disabled="!hasChanges">{{ preview ? '确认保存' : '预览影响' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.permission-assignment-table { max-height: min(45dvh, 340px); }
.permission-assignment-table input { accent-color: var(--admin-blue); }
.permission-impact h4, .permission-impact p { margin: 0; }
.permission-impact { display: grid; gap: 10px; font-size: 14px; }
.permission-impact-changes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.permission-impact-changes div { padding: 9px; border-radius: 4px; background: #f1f4f8; overflow-wrap: anywhere; }
.permission-impact-changes p { margin-block-start: 4px; }
.alarm-review-footer button:disabled { opacity: .5; cursor: default; }
</style>
