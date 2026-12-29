<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'
import AdminSelect from './AdminSelect.vue'
import DepartmentSelect from './DepartmentSelect.vue'
import { departmentPath, type DepartmentDraft, type DepartmentNode, type DepartmentRecord } from '@/services/departments'
import type { DepartmentRegistry } from '@/services/departmentRegistry'

const props = defineProps<{ registry: DepartmentRegistry; record?: DepartmentRecord; parent?: DepartmentRecord; action?: '启用' | '停用' | '删除' }>()
const emit = defineEmits<{ dismiss: []; saved: [message: string] }>()
const modal = ref<HTMLDialogElement>()
const error = ref('')
const title = props.action ? props.action + '部门' : props.record ? '编辑部门' : '新增部门'
const parentId = props.parent?.id ?? ''
const siblings = props.registry.records.value.filter(item => item.parentId === parentId)
const fields = reactive<DepartmentDraft>(props.record ? {
  name: props.record.name, code: props.record.code, parentId: props.record.parentId, kind: props.record.kind,
  leaderId: props.record.leaderId, phone: props.record.phone, order: props.record.order, note: props.record.note,
} : {
  name: '', code: '', parentId, kind: '部门', leaderId: '', phone: '', order: Math.min(9999, Math.max(0, ...siblings.map(item => item.order)) + 10), note: '',
})

const existingParentPath = new Set(departmentPath(props.record?.parentId ?? '').map(item => item.id))
function selectableParents(nodes: readonly DepartmentNode[]): DepartmentNode[] {
  return nodes.flatMap(node => node.id === props.record?.id || (!node.effectiveEnabled && !existingParentPath.has(node.id)) ? [] : [
    { ...node, children: selectableParents(node.children) },
  ])
}
const parents = computed(() => selectableParents(props.registry.tree.value))
const leaderOptions = computed(() => {
  const people = props.registry.leaders.value
  const options = [{ value: '', label: '未指定' }, ...people.map(person => ({ value: person.id, label: person.name + '（' + person.id + '）' }))]
  const previous = props.record?.leaderId
  if (previous && !people.some(person => person.id === previous)) {
    const profile = props.registry.leader(previous)
    options.push({ value: previous, label: (profile?.name ?? previous) + '（待更新）' })
  }
  return options
})
const confirmation = {
  启用: '启用后，该节点可用于相应的部门选择。单独停用的子部门维持停用。',
  停用: '停用后，本节点及下级节点将暂停用于新增归属。现有人员、账号与车辆的归属仍可查询及调整。',
  删除: '确认删除该节点？存在子部门或关联人员、账号、车辆时，系统会拦截删除。',
}
function submit() {
  error.value = ''
  try {
    if (props.action && props.record) props.registry.change(props.record.id, props.action)
    else props.registry.save(fields, props.record)
    emit('saved', title + '已完成')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存失败，请重试。'
  }
}
onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="alarm-review-dialog badge-dialog" aria-labelledby="department-action-heading" @close="emit('dismiss')">
    <form @submit.prevent="submit">
      <header class="alarm-review-header">
        <h3 id="department-action-heading">{{ title }}</h3>
        <button type="button" class="alarm-icon-button" aria-label="关闭窗口" @click="modal?.close()"><X :size="18" /></button>
      </header>
      <div class="alarm-review-body badge-dialog-body">
        <template v-if="action && record">
          <p class="badge-dialog-context">{{ record.name }} · {{ record.code }}</p>
          <p class="alarm-confirm-prompt">{{ confirmation[action] }}</p>
        </template>
        <template v-else>
          <div class="badge-form-grid">
            <label><span>部门名称 <b>*</b></span><input v-model="fields.name" required maxlength="64" /></label>
            <label><span>部门编码 <b>*</b></span><input v-model="fields.code" required maxlength="32" placeholder="如 OPS-01" /></label>
            <DepartmentSelect v-model="fields.parentId" :nodes="parents" label="上级部门" empty-label="顶级组织" use-ids />
            <AdminSelect v-model="fields.kind" label="节点类型" :options="['部门', '组织分组']" />
            <AdminSelect v-model="fields.leaderId" label="负责人" :options="leaderOptions" clearable />
            <label><span>联系电话</span><input v-model="fields.phone" type="tel" maxlength="29" /></label>
            <label><span>显示顺序 <b>*</b></span><input v-model.number="fields.order" type="number" min="0" max="9999" step="1" required /></label>
            <label class="badge-form-wide"><span>备注</span><textarea v-model="fields.note" rows="2" maxlength="500" /></label>
          </div>
        </template>
        <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
      </div>
      <footer class="alarm-review-footer">
        <button type="button" class="review-secondary" @click="modal?.close()">取消</button>
        <button type="submit" class="review-primary" :class="{ 'department-action-danger': action === '删除' }">{{ action ? '确认' + action : '保存' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.department-action-danger { background: #be303d; }
.department-action-danger:hover { background: #a02733; }
</style>
