import { computed } from 'vue'
import { currentDirectory, maySignIn } from './directoryRegistry'
import { ADMIN_ROLE_ID, effectivePermissionIds, hasPermission, permissionCatalog, permissionSources, roleRecords, roleState } from './systemRoles'
import type { AuthUser } from './authService'

export type PermissionEntry = typeof permissionCatalog[number]

export function createPermissionRegistry(actor: AuthUser) {
  const view = hasPermission(actor.roles, 'permission-viewer')
  const maintain = hasPermission(actor.roles, 'permission-maintain')
  const permissions = { view, maintain }
  const roleEntries = computed(() => roleRecords.value.map(role => ({
    role, effective: new Set(effectivePermissionIds(role.id === ADMIN_ROLE_ID ? [ADMIN_ROLE_ID] : role.grants)),
  })))
  function rolesFor(id: string) {
    return roleEntries.value.filter(entry => entry.effective.has(id)).map(({ role }) => ({
      role,
      source: role.id === ADMIN_ROLE_ID ? '管理员' : role.grants.includes(id) ? '直接分配' : '随其他权限获得',
      grants: permissionSources(role.grants, id).filter(grant => grant !== id),
    }))
  }
  const accounts = computed(() => currentDirectory().accounts.filter(account => !account.deletedAt).map(account => ({
    account, canSignIn: maySignIn(account),
  })))
  function accountsFor(id: string) {
    const sources = new Map(rolesFor(id).map(item => [item.role.id, item]))
    return accounts.value.flatMap(({ account, canSignIn }) => {
      const assigned = account.roleIds.flatMap(roleId => {
        const role = sources.get(roleId)
        return role ? [role] : []
      })
      if (!assigned.length) return []
      return [{ account, assigned, effective: canSignIn && assigned.some(item => item.role.enabled) }]
    }).sort((a, b) => Number(b.effective) - Number(a.effective) || a.account.account.localeCompare(b.account.account, 'zh-CN'))
  }
  const stats = computed(() => new Map(permissionCatalog.map(item => [item.id, {
    roles: rolesFor(item.id).filter(entry => entry.role.enabled).length,
    accounts: accountsFor(item.id).filter(entry => entry.effective).length,
  }])))
  const logsFor = (id: string) => roleState().logs.filter(log => log.permissions?.added.includes(id) || log.permissions?.removed.includes(id)).slice().reverse()

  return { permissions, catalog: permissionCatalog, rolesFor, accountsFor, stats, logsFor }
}

export type PermissionRegistry = ReturnType<typeof createPermissionRegistry>
