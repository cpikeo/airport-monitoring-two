import { computed } from 'vue'
import type { AuthUser } from './authService'
import { airportAccount, airportState, employeeRecords, newLocalId, readAirport, writeAirport, type AirportState } from './airportStore'
import { releaseEmployeeBadges } from './badgeRegistry'
import { badgePermitEnd } from './badgeAuthorization'
import type { Employee } from './personnel'
import { canAssignDepartment } from './departments'
import { issueInitialPassword, type PasswordVerifier } from './demoCredentials'
import { ADMIN_ROLE_ID, hasPermission, roleGrants, roleLabels, roleRecords } from './systemRoles'

export interface SystemAccount {
  id: string
  account: string
  employeeId?: string
  name: string
  phone: string
  department: string
  note: string
  roleIds: string[]
  enabled: boolean
  protected?: boolean
  deletedAt?: number
  createdAt?: number
  createdBy?: string
  updatedAt?: number
  initialExpiresAt?: number
  mustChangePassword: boolean
  passwordChangedAt?: number
  verifier?: PasswordVerifier
  authPhone: string
  phoneVerifiedAt?: number
  lastLoginAt?: number
}
export type EmployeeDraft = Pick<Employee, 'id' | 'name' | 'phone' | 'department' | 'position' | 'note' | 'status'>
export type AccountDraft = Pick<SystemAccount, 'account' | 'employeeId' | 'name' | 'phone' | 'department' | 'authPhone' | 'note' | 'roleIds' | 'enabled'>
export interface DirectoryLog { id: string; subject: string; action: string; operator: string; at: number; detail: string; ok: boolean }
export interface SignInLog {
  id: string; userId?: string; account: string; name: string; at: number; client: string; ok: boolean; reason?: string; endedAt?: number
}
interface LoginSession { id: string; userId: string; expiresAt: number }
export interface DirectoryState {
  employees: Employee[]
  accounts: SystemAccount[]
  logs: DirectoryLog[]
  signIns: SignInLog[]
  sessions: LoginSession[]
}
const seedAccount: SystemAccount = {
  id: 'builtin-admin', account: airportAccount, name: '系统管理员', phone: '', department: '信息技术部',
  roleIds: ['airport-admin', 'security-operator'], note: '', enabled: true, protected: true,
  authPhone: import.meta.env.VITE_DEMO_LOGIN_PHONE || '13800001234', mustChangePassword: false, phoneVerifiedAt: 0,
}
const directorySeed: DirectoryState = {
  employees: employeeRecords(), accounts: [seedAccount], logs: [], signIns: [], sessions: [],
}
export const currentDirectory = () => airportState.value.directory ?? directorySeed
export const lookupAccount = (account: string) => currentDirectory().accounts.find(item => !item.deletedAt && item.account.toLowerCase() === account.trim().toLowerCase())
export const lookupEmployee = (id?: string) => currentDirectory().employees.find(item => item.id === id)
export const profileFor = (account: SystemAccount) => lookupEmployee(account.employeeId) ?? account
export const maySignIn = (account?: SystemAccount) => Boolean(account && account.enabled && !account.deletedAt &&
  roleGrants(account.roleIds).length &&
  (!account.employeeId || (lookupEmployee(account.employeeId)?.status === '在职' && !lookupEmployee(account.employeeId)?.deletedAt)))
export const sessionDuration = 8 * 3600000
export const managedPhone = (phone: string) => /^1\d{10}$/.test(phone)
const contactPattern = /^\+?[\d*][\d* ()-]{5,30}[\d*]$/
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,63}$/i
const employeePattern = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u

export function directoryPermissions(roles: readonly string[]) {
  return { people: hasPermission(roles, 'person-viewer'), editPeople: hasPermission(roles, 'person-manager'),
    users: hasPermission(roles, 'user-viewer'), editUsers: hasPermission(roles, 'user-maintain') }
}

export function saveDirectory(data: DirectoryState, state = readAirport()) {
  writeAirport({ ...state, directory: data })
}

export function endSessions(data: DirectoryState, userId: string, at: number) {
  const removed = new Set(data.sessions.filter(session => session.userId === userId).map(session => session.id))
  data.sessions = data.sessions.filter(session => !removed.has(session.id))
  data.signIns = data.signIns.map(item => removed.has(item.id) && !item.endedAt ? { ...item, endedAt: at } : item)
}

export function createDirectoryRegistry(actor: AuthUser) {
  const permissions = directoryPermissions(actor.roles)
  const operator = actor.name || actor.account
  const employees = computed(() => currentDirectory().employees.filter(person => !person.deletedAt))
  const accounts = computed(() => currentDirectory().accounts.filter(account => !account.deletedAt))
  const logs = computed(() => currentDirectory().logs)
  const accountFor = (employeeId: string) => accounts.value.find(account => account.employeeId === employeeId)
  const signInsFor = (account: SystemAccount) => currentDirectory().signIns.filter(log =>
    log.userId === account.id || (!log.userId && log.account.toLowerCase() === account.account.toLowerCase())).slice().reverse()

  function log(data: DirectoryState, subject: string, action: string, detail: string, ok = true) {
    data.logs = [...data.logs, { id: newLocalId(), subject, action, detail, ok, operator, at: Date.now() }]
  }

  function mutate<T>(subject: string, action: string, apply: (data: DirectoryState, state: AirportState) => T): T {
    const state = readAirport()
    const next = { ...state }
    const data = { ...currentDirectory() }
    if (actor.sessionId && !data.sessions.some(session =>
      session.id === actor.sessionId && session.userId === actor.accountId && session.expiresAt > Date.now())) {
      throw new Error('当前会话已失效，请重新登录。')
    }
    try {
      const result = apply(data, next)
      saveDirectory(data, next)
      return result
    } catch (error) {
      const failed = { ...currentDirectory() }
      try { log(failed, subject, action, error instanceof Error ? error.message : '操作失败', false); saveDirectory(failed, state) }
      catch { /* 写入失败时无法保存日志。 */ }
      throw error
    }
  }

  function adminOnly() {
    if (!permissions.editUsers) throw new Error('当前账号没有用户管理权限。')
  }
  function personOnly() {
    if (!permissions.editPeople) throw new Error('当前账号没有人员维护权限。')
  }
  function employee(data: DirectoryState, id: string) {
    const person = data.employees.find(item => item.id === id && !item.deletedAt)
    if (!person) throw new Error('人员档案已不存在。')
    return person
  }
  function user(data: DirectoryState, id: string) {
    const account = data.accounts.find(item => item.id === id && !item.deletedAt)
    if (!account) throw new Error('用户已不存在。')
    return account
  }
  function assertAccountCanLoseAccess(data: DirectoryState, account: SystemAccount) {
    if (account.protected || account.id === actor.accountId || account.account.toLowerCase() === actor.account.toLowerCase()) {
      throw new Error('当前登录账号和受保护账号不可执行此操作。')
    }
    if (account.enabled && account.roleIds.includes(ADMIN_ROLE_ID) &&
      !data.accounts.some(item => item.id !== account.id && maySignIn(item) && item.roleIds.includes(ADMIN_ROLE_ID))) {
      throw new Error('须保留至少一个有效的系统管理员。')
    }
  }

  function cleanEmployee(input: EmployeeDraft, retainedDepartment?: string) {
    const fields = { ...input, id: input.id.trim().toUpperCase(), name: input.name.trim(), phone: input.phone.trim(),
      position: input.position.trim(), note: input.note.trim() }
    if (!employeePattern.test(fields.id)) throw new Error('请填写有效工号，最多 64 个字符。')
    if (!fields.name || fields.name.length > 64 || !fields.position || fields.position.length > 100 || fields.note.length > 500) {
      throw new Error('请填写姓名与岗位，并检查字段长度。')
    }
    if (!contactPattern.test(fields.phone)) throw new Error('请填写有效联系电话。')
    if (!canAssignDepartment(fields.department, retainedDepartment)) throw new Error('请选择启用的具体部门。')
    return fields
  }
  function assertRoles(ids: readonly string[], retainedIds: readonly string[] = []) {
    if (!roleGrants(ids).length || !ids.every(id => roleRecords.value.some(role => role.id === id && (role.enabled || retainedIds.includes(id))))) {
      throw new Error('请至少分配一个启用的角色。停用角色只能保留既有分配。')
    }
  }
  function cleanAccount(input: AccountDraft, data: DirectoryState, id?: string) {
    const fields = { ...input, account: input.account.trim(), name: input.name.trim(), phone: input.phone.trim(),
      authPhone: input.authPhone.trim(), note: input.note.trim(), roleIds: [...new Set(input.roleIds)] }
    if (!usernamePattern.test(fields.account)) throw new Error('用户名须为 3–64 位字母、数字、点、下划线或连字符。')
    if (data.accounts.some(item => item.id !== id && item.account.toLowerCase() === fields.account.toLowerCase())) throw new Error('用户名已使用。')
    if (fields.note.length > 500) throw new Error('备注最多 500 字。')
    if (fields.employeeId) {
      fields.name = ''
      fields.phone = ''
      fields.department = ''
    } else if (!fields.name || fields.name.length > 64 || !contactPattern.test(fields.phone) ||
      !canAssignDepartment(fields.department, data.accounts.find(item => item.id === id && !item.employeeId)?.department)) {
      throw new Error('请为独立用户填写姓名、联系电话，并选择启用的具体部门。')
    }
    return fields
  }
  function assertLink(data: DirectoryState, personId: string, exceptId?: string) {
    if (employee(data, personId).status !== '在职') throw new Error('仅在职人员可以开通或关联账号。')
    if (data.accounts.some(item => item.id !== exceptId && !item.deletedAt && item.employeeId === personId)) throw new Error('该人员已开通账号。')
  }
  function addAccount(data: DirectoryState, input: AccountDraft, issued: Awaited<ReturnType<typeof issueInitialPassword>>) {
    adminOnly()
    const fields = cleanAccount(input, data)
    assertRoles(fields.roleIds)
    if (fields.employeeId) assertLink(data, fields.employeeId)
    if (!managedPhone(fields.authPhone)) throw new Error('请输入 11 位演示认证手机号。')
    const item: SystemAccount = { ...fields, id: newLocalId(), createdAt: Date.now(), createdBy: operator,
      mustChangePassword: true, initialExpiresAt: issued.expiresAt, verifier: issued.verifier }
    data.accounts = [...data.accounts, item]
    log(data, item.id, '创建账号', item.account + ' · ' + roleLabels(item.roleIds).join('、'))
    if (item.employeeId) log(data, item.employeeId, '开通账号', item.account)
    return { account: item.account, password: issued.password }
  }

  async function savePerson(input: EmployeeDraft, original?: string, accountInput?: AccountDraft) {
    const personDraft = { ...input }
    const accountDraft = accountInput && { ...accountInput, roleIds: [...accountInput.roleIds] }
    const issued = accountDraft && permissions.editUsers ? await issueInitialPassword() : undefined
    return mutate(original ?? personDraft.id.trim().toUpperCase(), original ? '编辑人员' : '新增人员', data => {
      personOnly()
      const before = original ? employee(data, original) : undefined
      const fields = cleanEmployee(personDraft, before?.department)
      const at = Date.now()
      if (before) {
        const after = { ...before, ...fields, id: before.id, status: before.status, updatedAt: at, updatedBy: operator }
        data.employees = data.employees.map(item => item.id === before.id ? after : item)
        log(data, before.id, '编辑人员', describeEmployee(before) + ' → ' + describeEmployee(after))
        return
      }
      if (data.employees.some(item => item.id === fields.id)) throw new Error('工号已使用。')
      data.employees = [...data.employees, { ...fields, createdAt: at, createdBy: operator, updatedAt: at, updatedBy: operator }]
      log(data, fields.id, '新增人员', describeEmployee(fields))
      if (!accountDraft) return
      if (!issued) throw new Error('当前账号没有创建用户权限。')
      return addAccount(data, { ...accountDraft, employeeId: fields.id }, issued)
    })
  }

  function changePerson(id: string, action: '离职' | '恢复在职' | '删除') {
    mutate(id, action, (data, state) => {
      personOnly()
      const person = employee(data, id)
      const account = data.accounts.find(item => !item.deletedAt && item.employeeId === id)
      const badges = state.badges
      const at = Date.now()
      const next = { ...person, updatedAt: at, updatedBy: operator }
      if (action === '删除') {
        if (badges?.records.some(item => !item.deletedAt && item.personId === id) ||
          badges?.permits.some(item => item.person?.id === id && !item.revoked && (badgePermitEnd(item) ?? Infinity) > at)) {
          throw new Error('请先解除工牌绑定并撤销尚未到期的授权。')
        }
        if (account?.enabled) throw new Error('请先禁用关联账号。')
        next.deletedAt = at
      } else if (action === '离职') {
        if (person.status === '离职') throw new Error('该人员已离职。')
        if (account?.enabled) assertAccountCanLoseAccess(data, account)
        next.status = '离职'
        next.leftAt = at
        if (badges) state.badges = releaseEmployeeBadges(badges, person, operator, at)
        if (account) {
          data.accounts = data.accounts.map(item => item.id === account.id ? { ...item, enabled: false, updatedAt: at } : item)
          endSessions(data, account.id, at)
          log(data, account.id, '离职禁用账号', account.account)
        }
      } else {
        if (person.status === '在职') throw new Error('该人员已在职。')
        next.status = '在职'
        next.leftAt = undefined
      }
      data.employees = data.employees.map(item => item.id === id ? next : item)
      log(data, id, action, action === '离职' ? '已解除工牌关联、撤销受影响的准入授权并禁用关联账号' : describeEmployee(next))
    })
  }

  async function createAccount(input: AccountDraft) {
    const draft = { ...input, roleIds: [...input.roleIds] }
    const issued = permissions.editUsers ? await issueInitialPassword() : undefined
    return mutate(draft.account, '创建账号', data => {
      if (!issued) throw new Error('当前账号没有用户管理权限。')
      return addAccount(data, draft, issued)
    })
  }

  function editAccount(id: string, input: AccountDraft) {
    mutate(id, '编辑账号', data => {
      adminOnly()
      const item = user(data, id)
      if (item.protected) throw new Error('内置账号由环境配置管理。')
      const after = { ...item, ...cleanAccount({ ...input, employeeId: item.employeeId,
        roleIds: item.roleIds, enabled: item.enabled, authPhone: item.authPhone, phone: item.phone }, data, id), updatedAt: Date.now() }
      data.accounts = data.accounts.map(record => record.id === id ? after : record)
      log(data, id, '编辑账号', describeAccount(item) + ' → ' + describeAccount(after))
    })
  }

  function changeAccount(id: string, action: '启用' | '禁用' | '删除' | '撤销会话' | '角色分配' | '关联人员', selection?: string | string[]) {
    mutate(id, action, data => {
      adminOnly()
      const item = user(data, id)
      const at = Date.now()
      const next = { ...item, updatedAt: at }
      if (item.protected) throw new Error('内置账号由环境配置管理。')
      if (action === '启用') {
        if (item.employeeId && employee(data, item.employeeId).status !== '在职') throw new Error('离职人员的账号不可启用。')
        if (!roleGrants(item.roleIds).length) throw new Error('请先为账号分配启用的角色。')
        next.enabled = true
      }
      if (action === '禁用' || action === '删除') {
        assertAccountCanLoseAccess(data, item)
        if (action === '删除' && item.enabled) throw new Error('请先禁用账号。')
        next.enabled = false
        if (action === '删除') next.deletedAt = at
      }
      if (action === '角色分配') {
        if (!Array.isArray(selection)) throw new Error('请选择系统角色。')
        assertRoles(selection, item.roleIds)
        if (item.roleIds.includes(ADMIN_ROLE_ID) && !selection.includes(ADMIN_ROLE_ID)) assertAccountCanLoseAccess(data, item)
        next.roleIds = [...new Set(selection)]
      }
      if (action === '关联人员') {
        if (typeof selection !== 'string' || !selection) throw new Error('请选择关联人员。')
        assertLink(data, selection, id)
        Object.assign(next, { employeeId: selection, name: '', phone: '', department: '' })
      }
      if (action !== '启用') endSessions(data, id, at)
      data.accounts = data.accounts.map(record => record.id === id ? next : record)
      log(data, id, action, action === '角色分配' ? roleLabels(item.roleIds).join('、') + ' → ' + roleLabels(next.roleIds).join('、')
        : action === '关联人员' ? (item.employeeId || '未关联') + ' → ' + next.employeeId : item.account)
    })
  }

  async function resetPassword(id: string) {
    const issued = permissions.editUsers ? await issueInitialPassword() : undefined
    return mutate(id, '重置密码', data => {
      if (!issued) throw new Error('当前账号没有用户管理权限。')
      const item = user(data, id)
      if (item.protected) throw new Error('内置账号由环境配置管理。')
      if (item.id === actor.accountId) throw new Error('请由其他管理员为当前账号重置密码。')
      const at = Date.now()
      const next = { ...item, mustChangePassword: true, verifier: issued.verifier, initialExpiresAt: issued.expiresAt, updatedAt: at }
      endSessions(data, id, at)
      data.accounts = data.accounts.map(record => record.id === id ? next : record)
      log(data, id, '重置密码', item.account)
      return { account: item.account, password: issued.password }
    })
  }

  return { permissions, employees, accounts, logs, accountFor, signInsFor, savePerson, changePerson, createAccount, editAccount, changeAccount, resetPassword }
}

function describeEmployee(person: EmployeeDraft) {
  return [person.id, person.name, person.phone, person.department, person.position, person.status, person.note].filter(Boolean).join(' · ')
}
function describeAccount(account: SystemAccount) {
  return [account.account, account.employeeId || account.name, account.department, account.note].filter(Boolean).join(' · ')
}

export type DirectoryRegistry = ReturnType<typeof createDirectoryRegistry>
