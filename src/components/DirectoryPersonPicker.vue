<script setup lang="ts">
import { computed, ref } from 'vue'
import DepartmentSelect from './DepartmentSelect.vue'
import { matchesDepartment } from '@/services/departments'
import type { DirectoryRegistry } from '@/services/directoryRegistry'

const props = defineProps<{ registry: DirectoryRegistry; exceptId?: string }>()
const value = defineModel<string>({ required: true })
const keyword = ref('')
const department = ref('')
const rows = computed(() => props.registry.employees.value.filter(person =>
  matchesDepartment(person.department, department.value) &&
  [person.name, person.id, person.phone, person.position].some(item => item.toLowerCase().includes(keyword.value.trim().toLowerCase()))
).map(person => ({ person, occupied: Boolean(props.registry.accountFor(person.id) && props.registry.accountFor(person.id)?.id !== props.exceptId) })))
const selected = computed(() => props.registry.employees.value.find(person => person.id === value.value))
</script>

<template>
  <fieldset class="directory-person-picker">
    <legend>选择关联人员</legend>
    <div class="badge-form-grid">
      <label><span>人员查询</span><input v-model="keyword" type="search" placeholder="姓名、工号、电话或岗位" @keydown.enter.prevent /></label>
      <DepartmentSelect v-model="department" />
    </div>
    <div class="badge-data-scroll directory-person-scroll" role="region" aria-label="人员选择列表" tabindex="0">
      <table class="badge-detail-table">
        <thead><tr><th>选择</th><th>姓名</th><th>工号</th><th>联系电话</th><th>部门 / 岗位</th><th>账号开通</th></tr></thead>
        <tbody>
          <tr v-for="{ person, occupied } in rows" :key="person.id">
            <td><input v-model="value" type="radio" :value="person.id" :aria-label="'选择' + person.name" :disabled="occupied || person.status === '离职'" /></td>
            <td>{{ person.name }}</td><td>{{ person.id }}</td><td>{{ person.phone }}</td><td>{{ person.department }} / {{ person.position }}</td>
            <td>{{ person.status === '离职' ? '已离职' : occupied ? '已开通' : '可选择' }}</td>
          </tr>
          <tr v-if="!rows.length"><td colspan="6">暂无符合条件的人员</td></tr>
        </tbody>
      </table>
    </div>
    <p class="badge-dialog-context">已选人员　{{ selected ? selected.name + ' · ' + selected.id : '未选择' }}</p>
  </fieldset>
</template>

<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.directory-person-picker { display: grid; gap: 8px; min-width: 0; margin: 0; padding: 10px 0 0; border: 0; }
.directory-person-picker legend { padding: 0; font-size: 13px; font-weight: 650; }
.directory-person-scroll { max-height: 185px; }
.directory-person-picker input[type='search'] {
  width: 100%; min-width: 0; height: 34px; padding: 6px 8px; border: 1px solid transparent;
  border-radius: 4px; background: #f1f3f6; color: var(--admin-ink); font: inherit;
}
</style>
