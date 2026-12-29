<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { ChevronDown, X } from 'lucide-vue-next'
import { useAnchoredPopover } from '@/composables/useAnchoredPopover'
import { departmentRecords, departmentRows, departmentTree, type DepartmentNode } from '@/services/departments'
import '@/styles/admin-select.css'

const props = defineProps<{
  leavesOnly?: boolean
  nodes?: readonly DepartmentNode[]
  useIds?: boolean
  label?: string
  emptyLabel?: string
}>()
const value = defineModel<string>({ required: true })
const id = useId()
const control = ref<HTMLDivElement>()
const trigger = ref<HTMLButtonElement>()
const popup = ref<HTMLDivElement>()
const open = ref(false)
const placePopup = useAnchoredPopover(control, popup, 224)
const collapsed = ref(new Set<string>())
const activeKey = ref('')
const allNodes = computed(() => props.nodes ?? departmentTree(departmentRecords()))
const visibleRows = computed(() => departmentRows(allNodes.value, collapsed.value))
const fullRows = computed(() => departmentRows(allNodes.value))
const fieldLabel = computed(() => props.label ?? '所属部门')
const emptyText = computed(() => props.emptyLabel ?? (props.leavesOnly ? '请选择部门' : '全部部门'))
const optionValue = (node: DepartmentNode) => props.useIds ? node.id : node.name
const activeNode = computed(() => fullRows.value.find(({ node }) => optionValue(node) === value.value)?.node)
const triggerText = computed(() => {
  const selected = activeNode.value
  if (!selected) return value.value || emptyText.value
  if (props.leavesOnly && !selected.effectiveEnabled) return selected.name + '（已停用）'
  return !props.useIds && selected.kind === '组织分组' ? selected.name + '（全部部门）' : selected.name
})

function canSelect(node: DepartmentNode) {
  return !props.leavesOnly || (node.kind === '部门' && node.effectiveEnabled)
}
const items = () => Array.from(popup.value?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])
function focus(key: string) { items().find(item => item.dataset.key === key)?.focus() }
function beforeToggle(event: ToggleEvent) {
  open.value = event.newState === 'open'
  if (!open.value) return
  let parent = activeNode.value?.parentId
  while (parent) {
    collapsed.value.delete(parent)
    parent = fullRows.value.find(({ node }) => node.id === parent)?.node.parentId
  }
  activeKey.value = activeNode.value?.id ?? (props.leavesOnly ? visibleRows.value[0]?.node.id ?? '' : '')
  placePopup()
}
function focusSelected(event: ToggleEvent) {
  if (event.newState === 'open') focus(activeKey.value)
}
function toggleBranch(key: string) {
  focus(key)
  if (collapsed.value.has(key)) collapsed.value.delete(key)
  else collapsed.value.add(key)
}
function choose(next: string) {
  value.value = next
  popup.value?.hidePopover()
  trigger.value?.focus()
}
function activate(node: DepartmentNode) {
  if (canSelect(node)) choose(optionValue(node))
  else if (node.children.length) toggleBranch(node.id)
}
function leavePicker(event: FocusEvent) {
  if (open.value && event.relatedTarget instanceof Node && !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) {
    popup.value?.hidePopover()
  }
}
function navigate(event: KeyboardEvent) {
  const item = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')
  if (!item) return
  const nodes = items()
  const index = nodes.indexOf(item)
  const node = visibleRows.value.find(row => row.node.id === item.dataset.key)?.node

  switch (event.key) {
    case 'ArrowDown': nodes[index + 1]?.focus(); break
    case 'ArrowUp': nodes[index - 1]?.focus(); break
    case 'Home': nodes[0]?.focus(); break
    case 'End': nodes.at(-1)?.focus(); break
    case 'ArrowRight':
      if (node?.children.length) {
        if (collapsed.value.has(node.id)) toggleBranch(node.id)
        else focus(node.children[0].id)
      }
      break
    case 'ArrowLeft':
      if (node?.children.length && !collapsed.value.has(node.id)) toggleBranch(node.id)
      else if (node?.parentId) focus(node.parentId)
      break
    case ' ': case 'Enter':
      if (node) activate(node)
      else choose('')
      break
    case 'Escape':
      event.stopPropagation()
      popup.value?.hidePopover()
      trigger.value?.focus()
      break
    default: return
  }
  event.preventDefault()
}
</script>

<template>
  <div class="admin-select-field" @focusout="leavePicker">
    <label :id="id + '-label'" :for="id + '-trigger'" class="admin-select-label">{{ fieldLabel }}</label>
    <div ref="control" class="admin-select-control" :data-open="open">
      <button :id="id + '-trigger'" ref="trigger" type="button" class="admin-select-trigger"
        :data-placeholder="leavesOnly && !value || undefined" :popovertarget="id + '-tree'"
        aria-haspopup="tree" :aria-expanded="open" :aria-controls="id + '-tree'"
        :aria-labelledby="id + '-label ' + id + '-value'" @keydown.down.prevent="popup?.showPopover()">
        <span :id="id + '-value'">{{ triggerText }}</span>
        <ChevronDown :size="14" aria-hidden="true" />
      </button>
      <button v-if="value && !leavesOnly" type="button" class="admin-select-clear" :aria-label="'清除' + fieldLabel" @click="choose('')">
        <X :size="14" aria-hidden="true" />
      </button>
    </div>
    <div :id="id + '-tree'" ref="popup" popover="auto" class="admin-select-popup department-tree" role="tree" :aria-labelledby="id + '-label'"
      @beforetoggle="beforeToggle" @toggle="focusSelected" @keydown="navigate">
      <div v-if="!leavesOnly" role="treeitem" aria-level="1" :aria-selected="!value" :tabindex="activeKey === '' ? 0 : -1"
        data-key="" @focus="activeKey = ''" @click="choose('')">
        <div class="department-node"><span class="department-node-indent" aria-hidden="true" />{{ emptyText }}</div>
      </div>
      <div v-for="{ node, level } in visibleRows" :key="node.id" role="treeitem" :aria-level="level"
        :aria-label="node.name + (!node.effectiveEnabled ? '（已停用）' : !useIds && node.kind === '组织分组' && !leavesOnly ? '（全部部门）' : '')"
        :aria-expanded="node.children.length ? !collapsed.has(node.id) : undefined"
        :aria-disabled="!canSelect(node) && !node.children.length || undefined"
        :aria-selected="canSelect(node) || optionValue(node) === value ? optionValue(node) === value : undefined"
        :tabindex="activeKey === node.id ? 0 : -1" :data-key="node.id" @focus="activeKey = node.id">
        <div class="department-node" :style="{ paddingInlineStart: (12 + (level - 1) * 24) + 'px' }" @click="activate(node)">
          <span v-if="node.children.length" class="department-branch-toggle" aria-hidden="true" @click.stop="toggleBranch(node.id)">
            <span class="department-triangle" />
          </span>
          <span v-else class="department-node-indent" aria-hidden="true" />
          <span>{{ node.name }}</span>
          <small v-if="!node.effectiveEnabled">停用</small>
        </div>
      </div>
      <p v-if="leavesOnly && !visibleRows.length" class="department-tree-empty">暂无可选部门</p>
    </div>
  </div>
</template>

<style scoped>
.department-node { display: flex; align-items: center; min-height: 38px; padding: 3px 12px; cursor: pointer; }
.department-node small { margin-inline-start: 8px; color: var(--admin-muted); }
.department-node-indent, .department-branch-toggle { display: grid; flex: 0 0 26px; place-items: center; }
.department-branch-toggle { min-height: 30px; }
.department-triangle {
  width: 0; height: 0; border-block-start: 6px solid var(--admin-muted); border-inline: 4px solid transparent; transform: rotate(-90deg);
}
[aria-expanded='true'] > .department-node .department-triangle { transform: none; }
.department-tree [role='treeitem']:focus { outline: none; }
.department-node:hover { background: #f6f7f8; }
.department-tree [aria-selected='true'] > .department-node { background: #f0f1f3; }
.department-tree [aria-disabled='true'] > .department-node { color: var(--admin-muted); cursor: default; }
.department-tree [role='treeitem']:focus-visible > .department-node { outline: 1px solid var(--admin-blue); outline-offset: -1px; }
.department-tree-empty { margin: 12px; color: var(--admin-muted); }
</style>
