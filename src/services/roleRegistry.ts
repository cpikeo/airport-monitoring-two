import { computed } from 'vue'
import { newLocalId, readAirport, writeAirport, type AirportState } from './airportStore'
import { currentDirectory, endSessions, maySignIn, type DirectoryState } from './directoryRegistry'
import { ADMIN_ROLE_ID, effectivePermissionIds, isAssignableGrant, permissionLabel, roleGrants, rolePermissions, roleRecords,
  roleState, type RoleDraft, type RoleState, type SystemRole } from './systemRoles'
import type { AuthUser } from './authService'

const codePattern = /^[a-z][a-z0-9_-]{1,31}$/
const normalize = (value: string) => value.normalize('NFKC').trim()

function permissionDiff(before: readonly string[], after: readonly string[]) {
  return { added: after.filter(id => !before.includes(id)), removed: before.filter(id => !after.includes(id)) }
}

function accountImpact(directory: DirectoryState, before: readonly SystemRole[], after: readonly SystemRole[], changedRoles: ReadonlySet<string>) {
  return directory.accounts.flatMap(account => {
    if (account.deletedAt || !account.roleIds.some(id => changedRoles.has(id))) return []
    const previous = effectivePermissionIds(roleGrants(account.roleIds, before))
    const next = effectivePermissionIds(roleGrants(account.roleIds, after))
    const changes = permissionDiff(previous, next)
    return changes.added.length || changes.removed.length
      ? [{ id: account.id, account: account.account, enabled: account.enabled, ...changes }] : []
  })
}

type AccountImpact = ReturnType<typeof accountImpact>

function assignmentPlan(id: string, selected: readonly string[], initial: readonly string[], directory: DirectoryState, records: SystemRole[]) {
  if (!isAssignableGrant(id)) throw new Error('此权限仅由系统管理员角色持有。')
  const wanted = new Set(selected)
  const direct = records.filter(role => !role.deletedAt && role.id !== ADMIN_ROLE_ID && role.grants.includes(id))
  if (JSON.stringify(direct.map(role => role.id).sort()) !== JSON.stringify([...initial].sort())) {
    throw new Error('授权配置已变化，请关闭窗口后重新打开。')
  }
  for (const roleId of wanted) {
    if (!records.some(role => role.id === roleId && !role.deletedAt && role.id !== ADMIN_ROLE_ID)) {
      throw new Error('选中的角色已不存在或受保护，请重新选择。')
    }
  }
  const changes = records.flatMap(role => {
    if (role.deletedAt || role.id === ADMIN_ROLE_ID || wanted.has(role.id) === role.grants.includes(id)) return []
    const added = wanted.has(role.id)
    const grants = added ? [...role.grants, id].sort() : role.grants.filter(grant => grant !== id)
    if (!grants.length) throw new Error('「' + role.label + '」需要保留至少一项权限，请先到角色管理调整。')
    return [{ role, added, grants }]
  })
  const byId = new Map(changes.map(change => [change.role.id, change]))
  const next = records.map(role => {
    const change = byId.get(role.id)
    return change ? { ...role, grants: change.grants } : role
  })
  const affected = accountImpact(directory, records, next, new Set(byId.keys()))
  const fingerprint = JSON.stringify([
    changes.map(({ role, grants }) => [role.id, role.label, role.enabled, role.updatedAt, grants]),
    affected.map(account => [account.id, account.account, account.enabled, account.added, account.removed]),
  ])
  return { changes, next, affected, fingerprint }
}

export type PermissionAssignmentPreview = Omit<ReturnType<typeof assignmentPlan>, 'next'>

function describe(role: RoleDraft) {
  return [role.label, role.code, '排序 ' + role.order, role.grants.map(permissionLabel).join('、'), role.description].filter(Boolean).join(' · ')
}

export function createRoleRegistry(actor: AuthUser) {
  const permissions = rolePermissions(actor.roles)
  const operator = actor.name || actor.account
  const membersFor = (id: string) => currentDirectory().accounts.filter(account => !account.deletedAt && account.roleIds.includes(id))
    .sort((a, b) => a.account.localeCompare(b.account, 'zh-CN'))
  const counts = computed(() => {
    const result = new Map<string, number>()
    for (const account of currentDirectory().accounts) {
      if (account.deletedAt) continue
      for (const id of new Set(account.roleIds)) result.set(id, (result.get(id) ?? 0) + 1)
    }
    return result
  })
  const logsFor = (id: string) => roleState().logs.filter(log => log.roleId === id).slice().reverse()

  function mutate(apply: (data: RoleState, directory: DirectoryState, at: number) => void) {
    if (!permissions.maintain) throw new Error('当前账号没有角色维护权限。')
    const state = readAirport()
    const directory = { ...currentDirectory() }
    if (actor.sessionId) {
      const account = directory.accounts.find(item => item.id === actor.accountId)
      const session = directory.sessions.find(item => item.id === actor.sessionId && item.userId === actor.accountId && item.expiresAt > Date.now())
      if (!session || !account || !maySignIn(account) || !roleGrants(account.roleIds).includes(ADMIN_ROLE_ID)) {
        throw new Error('当前会话已失效或角色维护权限已变更。')
      }
    }
    const data = roleState(state)
    apply(data, directory, Date.now())
    const updated: AirportState = { ...state, directory, roles: data }
    writeAirport(updated)
  }

  function find(records: readonly SystemRole[], id: string) {
    const role = records.find(item => item.id === id && item.deletedAt === undefined)
    if (!role) throw new Error('该角色已删除或不存在。')
    if (role.id === ADMIN_ROLE_ID) throw new Error('系统管理员角色受保护。')
    return role
  }

  function audit(data: RoleState, id: string, action: string, detail: string, at: number, permissions = permissionDiff([], [])) {
    data.logs = [...data.logs, { id: newLocalId(), roleId: id, action, operator, at, detail,
      ...(permissions.added.length || permissions.removed.length ? { permissions } : {}) }]
  }

  function applyImpact(directory: DirectoryState, affected: AccountImpact, topic: string, at: number) {
    if (affected.length) {
      for (const account of affected) endSessions(directory, account.id, at)
      directory.logs = [...directory.logs, ...affected.map(account => ({
        id: newLocalId(), subject: account.id, action: '角色权限变更', operator, at, ok: true,
        detail: topic + ' · 权限已更新，已有会话已结束',
      }))]
    }
  }

  function applyChange(data: RoleState, directory: DirectoryState, before: SystemRole, after: SystemRole, at: number) {
    const next = data.records.map(item => item.id === before.id ? after : item)
    const affected = accountImpact(directory, data.records, next, new Set([before.id]))
    applyImpact(directory, affected, before.label, at)
    data.records = next
    return affected.length
  }

  function save(input: RoleDraft, editing?: SystemRole) {
    mutate((data, directory, at) => {
      const before = editing ? find(data.records, editing.id) : undefined
      if (before && before.updatedAt !== editing?.updatedAt) throw new Error('角色已更新，请重新打开表单。')
      const fields: RoleDraft = { ...input, label: normalize(input.label), code: normalize(input.code).toLowerCase(),
        description: input.description.trim(), grants: [...new Set(input.grants)].sort() }
      if (!fields.label || fields.label.length > 64 || !codePattern.test(fields.code)) {
        throw new Error('请填写角色名称，以及 2–32 位以字母开头的角色编码。')
      }
      if (before && fields.code !== before.code) throw new Error('角色编码创建后不可修改。')
      if (data.records.some(item => item.id !== before?.id && item.code === fields.code)) throw new Error('角色编码已使用。')
      if (data.records.some(item => item.id !== before?.id && !item.deletedAt && item.label.toLowerCase() === fields.label.toLowerCase())) {
        throw new Error('角色名称已使用。')
      }
      if (!Number.isInteger(fields.order) || fields.order < 0 || fields.order > 9999 || fields.description.length > 500) throw new Error('请检查显示顺序和角色说明的长度。')
      if (!fields.grants.length || !fields.grants.every(isAssignableGrant)) throw new Error('请选择至少一项可分配的权限。')
      const next: SystemRole = { ...fields, id: before?.id ?? fields.code, builtIn: before?.builtIn ?? false,
        enabled: before?.enabled ?? true, createdAt: before ? before.createdAt : at, updatedAt: at }
      const affected = before ? applyChange(data, directory, before, next, at) : 0
      if (!before) data.records = [...data.records, next]
      audit(data, next.id, before ? '编辑角色' : '新增角色',
        before ? describe(before) + ' → ' + describe(next) + (affected ? ' · 更新 ' + affected + ' 个账号的权限' : '') : describe(next), at,
        permissionDiff(before?.grants ?? [], next.grants))
    })
  }

  function change(id: string, action: '启用' | '停用' | '删除') {
    mutate((data, directory, at) => {
      const before = find(data.records, id)
      if (action === '删除') {
        if (before.builtIn) throw new Error('预置角色支持停用。')
        if (directory.accounts.some(account => !account.deletedAt && account.roleIds.includes(id))) throw new Error('角色仍有关联账号，请先在用户管理中移除角色分配。')
        data.records = data.records.map(item => item.id === id ? { ...item, deletedAt: at, updatedAt: at } : item)
        audit(data, id, '删除角色', before.label, at, permissionDiff(before.grants, []))
        return
      }
      const enabled = action === '启用'
      if (before.enabled === enabled) throw new Error('角色状态已更新，请重新确认。')
      const affected = applyChange(data, directory, before, { ...before, enabled, updatedAt: at }, at)
      audit(data, id, action + '角色', before.label + (affected ? ' · 更新 ' + affected + ' 个账号的权限' : ''), at,
        enabled ? permissionDiff([], before.grants) : permissionDiff(before.grants, []))
    })
  }

  function previewPermission(id: string, selected: readonly string[], initial: readonly string[]): PermissionAssignmentPreview {
    if (!permissions.maintain) throw new Error('当前账号没有权限分配权限。')
    const state = readAirport()
    const { changes, affected, fingerprint } = assignmentPlan(id, selected, initial, currentDirectory(), roleState(state).records)
    return { changes, affected, fingerprint }
  }

  function assignPermission(id: string, selected: readonly string[], initial: readonly string[], fingerprint: string) {
    mutate((data, directory, at) => {
      const plan = assignmentPlan(id, selected, initial, directory, data.records)
      if (plan.fingerprint !== fingerprint) throw new Error('角色或受影响账号已变化，请重新预览。')
      if (!plan.changes.length) throw new Error('请选择需要调整的角色。')
      const changedIds = new Set(plan.changes.map(change => change.role.id))
      data.records = plan.next.map(role => changedIds.has(role.id) ? { ...role, updatedAt: at } : role)
      applyImpact(directory, plan.affected, permissionLabel(id), at)
      for (const { role, added, grants } of plan.changes) {
        audit(data, role.id, added ? '分配权限' : '撤销权限', role.label + ' · ' + permissionLabel(id), at, permissionDiff(role.grants, grants))
      }
    })
  }

  return { permissions, roles: roleRecords, counts, membersFor, logsFor, save, change, previewPermission, assignPermission }
}
export type RoleRegistry = ReturnType<typeof createRoleRegistry>
