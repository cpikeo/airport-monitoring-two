import { computed } from 'vue'
import { airportState, newLocalId, readAirport, writeAirport, type AirportState } from './airportStore'
import { currentDirectory, type DirectoryState } from './directoryRegistry'
import { departmentPath, departmentRecords, departmentState, departmentTree, type DepartmentDraft, type DepartmentRecord, type DepartmentState } from './departments'
import type { AuthUser } from './authService'
import { vehicleState } from './vehicleRegistry'
import { hasPermission } from './systemRoles'

export function departmentPermissions(roles: readonly string[]) {
  return { maintain: hasPermission(roles, 'department-manager'), view: hasPermission(roles, 'department-viewer') }
}

function references(name: string, directory = currentDirectory(), vehicles = vehicleState()) {
  const people = directory.employees.filter(person => !person.deletedAt && person.department === name)
  const personnelIds = new Set(people.map(person => person.id))
  return {
    people,
    accounts: directory.accounts.filter(account => !account.deletedAt && (account.employeeId ? personnelIds.has(account.employeeId) : account.department === name)),
    vehicles: vehicles.records.filter(vehicle => !vehicle.deletedAt && vehicle.department === name),
  }
}

function migrateName(state: AirportState, directory: DirectoryState, before: string, after: string) {
  const vehicles = vehicleState(state)
  state.directory = {
    ...directory,
    employees: directory.employees.map(item => !item.deletedAt && item.department === before ? { ...item, department: after } : item),
    accounts: directory.accounts.map(item => !item.deletedAt && !item.employeeId && item.department === before ? { ...item, department: after } : item),
  }
  state.vehicles = {
    ...vehicles,
    records: vehicles.records.map(item => !item.deletedAt && item.department === before ? { ...item, department: after } : item),
  }
}

export function createDepartmentRegistry(user: AuthUser) {
  const permissions = departmentPermissions(user.roles)
  const operator = user.name || user.account
  const records = computed(() => departmentRecords())
  const tree = computed(() => departmentTree(records.value))
  const leaders = computed(() => currentDirectory().employees.filter(person => !person.deletedAt && person.status === '在职'))
  const leader = (id: string) => currentDirectory().employees.find(person => person.id === id)
  const logsFor = (id: string) => departmentState().logs.filter(log => log.departmentId === id).slice().reverse()
  const referenceCounts = computed(() => {
    const map = new Map<string, { people: number; accounts: number; vehicles: number }>()
    const directory = currentDirectory()
    const vehicles = vehicleState()
    for (const record of records.value) {
      const related = references(record.name, directory, vehicles)
      map.set(record.id, { people: related.people.length, accounts: related.accounts.length, vehicles: related.vehicles.length })
    }
    return map
  })
  function get(id?: string) { return records.value.find(item => item.id === id) }
  function mutate(apply: (state: AirportState, data: DepartmentState, directory: DirectoryState, at: number) => void) {
    if (!permissions.maintain) throw new Error('当前账号没有部门维护权限。')
    const state = { ...readAirport() }
    const directory = currentDirectory()
    if (user.sessionId && !directory.sessions.some(session =>
      session.id === user.sessionId && session.userId === user.accountId && session.expiresAt > Date.now())) {
      throw new Error('当前会话已失效，请重新登录。')
    }
    const data = { ...departmentState(state) }
    apply(state, data, directory, Date.now())
    writeAirport({ ...state, departments: data })
  }
  function find(records: readonly DepartmentRecord[], id: string) {
    const record = records.find(item => item.id === id)
    if (!record) throw new Error('该部门已不存在。')
    return record
  }
  function audit(data: DepartmentState, id: string, action: string, detail: string, at: number) {
    data.logs = [...data.logs, { id: newLocalId(), departmentId: id, action, operator, at, detail }]
  }
  function summary(item: DepartmentRecord, records: DepartmentRecord[]) {
    const parent = departmentPath(item.parentId, records).map(part => part.name).join(' / ')
    return [item.name, item.code, item.kind, parent || '顶级组织', '排序 ' + item.order,
      item.leaderId ? '负责人 ' + (leader(item.leaderId)?.name ?? item.leaderId) : '', item.phone, item.note].filter(Boolean).join(' · ')
  }
  function save(input: DepartmentDraft, editing?: DepartmentRecord) {
    mutate((state, data, directory, at) => {
      const active = departmentRecords(state)
      const before = editing ? find(active, editing.id) : undefined
      if (before && before.updatedAt !== editing?.updatedAt) throw new Error('部门已更新，请重新打开表单。')
      const form = {
        ...input, name: input.name.normalize('NFKC').trim(), code: input.code.normalize('NFKC').trim().toUpperCase(),
        phone: input.phone.trim(), note: input.note.trim(),
      }
      if (!form.name || form.name.length > 64 || !/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(form.code)) {
        throw new Error('请填写 64 字以内的部门名称，以及由字母、数字、下划线或短横线组成的编码。')
      }
      if (!['组织分组', '部门'].includes(form.kind) || !Number.isInteger(form.order) || form.order < 0 || form.order > 9999 ||
        form.note.length > 500 || (form.phone && !/^\+?\d[\d ()-]{3,27}\d$/.test(form.phone))) throw new Error('请检查节点类型、排序、联系电话及备注。')
      if (active.some(item => item.id !== before?.id && item.name.toLowerCase() === form.name.toLowerCase())) throw new Error('部门名称已使用。')
      if (data.records.some(item => item.id !== before?.id && item.code === form.code)) throw new Error('部门编码已使用。')
      if (form.parentId) {
        find(active, form.parentId)
        const path = departmentPath(form.parentId, active)
        if (path.some(item => item.id === before?.id)) throw new Error('上级部门不可设为自身或下级节点。')
        if (form.parentId !== before?.parentId && path.some(item => !item.enabled)) throw new Error('请选择启用的上级部门。')
      }
      if (form.leaderId && form.leaderId !== before?.leaderId &&
        !directory.employees.some(person => person.id === form.leaderId && !person.deletedAt && person.status === '在职')) {
        throw new Error('请选择在职负责人。')
      }
      if (before?.kind === '部门' && form.kind === '组织分组') {
        const related = references(before.name, directory, vehicleState(state))
        if (related.people.length || related.accounts.length || related.vehicles.length) throw new Error('请先调整关联人员、账号和车辆的所属部门。')
      }
      const next: DepartmentRecord = { ...form, id: before?.id ?? newLocalId(), enabled: before?.enabled ?? true,
        createdAt: before ? before.createdAt : at, updatedAt: at }
      data.records = before ? data.records.map(item => item.id === next.id ? next : item) : [...data.records, next]
      if (before && before.name !== next.name) migrateName(state, directory, before.name, next.name)
      audit(data, next.id, before ? '编辑部门' : '新增部门',
        before ? summary(before, active) + ' → ' + summary(next, departmentRecords({ ...state, departments: data })) : summary(next, active), at)
    })
  }
  function change(id: string, action: '启用' | '停用' | '删除') {
    mutate((state, data, directory, at) => {
      const active = departmentRecords(state)
      const before = find(active, id)
      if (action === '删除') {
        if (active.some(item => item.parentId === id)) throw new Error('该节点下还有子部门，请先调整下级节点。')
        const related = references(before.name, directory, vehicleState(state))
        if (related.people.length || related.accounts.length || related.vehicles.length) throw new Error('该部门仍有关联人员、账号或车辆，请先调整归属。')
      } else {
        if (before.enabled === (action === '启用')) throw new Error('部门状态已更新，请重新确认。')
        if (action === '启用' && departmentPath(before.parentId, active).some(node => !node.enabled)) throw new Error('请先启用上级部门。')
      }
      data.records = data.records.map(item => item.id !== id ? item : action === '删除'
        ? { ...item, deletedAt: at, updatedAt: at }
        : { ...item, enabled: action === '启用', updatedAt: at })
      audit(data, id, action + '部门', before.name, at)
    })
  }
  return { permissions, records, tree, leaders, leader, logsFor, referenceCounts, references, get, save, change }
}

export type DepartmentRegistry = ReturnType<typeof createDepartmentRegistry>
