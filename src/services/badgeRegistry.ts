import { computed, shallowRef } from 'vue'
import type { AlarmZone } from '@/types'
import type { AuthUser } from './authService'
import { airportAccount, airportState, airportStorageKey, employeeRecords, readAirport, writeAirport } from './airportStore'
import { initialEmployees } from './personnel'
import { matchesDepartment } from './departments'
import { hasPermission } from './systemRoles'

import { AUTHORIZATION_HOUR_MS, type ManagedDevice } from './deviceRegistry'
import {
  badgePermitEnd, badgePermitWindow, badgeRuleError, permitCoversZone, selectedAdmissionZones,
  type BadgeContact, type BadgePermit, type HolidayCalendar, type NewBadgePermitRule,
} from './badgeAuthorization'
import { type AdmissionPolicyInput, permitConflict } from './admissionPlans'
import { prepareAdmission, synchronizeAdmission } from './planRegistry'

export interface BadgePerson {
  id: string
  name: string
  phone: string
  department: string
  position: string
  temporary?: boolean
  status?: '在职' | '离职'
}
export const matchesBadgeDepartment = (person: BadgePerson | undefined, key: string) => matchesDepartment(person?.department, key)

export interface BadgeDevice extends ManagedDevice {
  temporaryPerson?: BadgeContact
  imei?: string
  sim?: string
  manufacturer?: string
  boundAt?: number
  createdAt?: number
  createdBy?: string
  updatedAt?: number
  deletedAt?: number
  lastOnlineAt?: number
  battery?: number
  online?: boolean
}

export type BadgeInput = Pick<BadgeDevice, 'number' | 'label' | 'model' | 'note' | 'enabled'> &
  Required<Pick<BadgeDevice, 'imei' | 'sim' | 'manufacturer'>>

type BadgeAction = '新增' | '编辑' | '删除' | '绑定' | '解绑' | '启用' | '禁用' | '准入授权' | '撤销授权' | '授权到期'
interface BadgeLog {
  id: string
  badgeNumber: string
  action: BadgeAction
  person?: BadgePermit['person']
  operator: string
  at: number
  before?: Partial<BadgeDevice> | BadgePermit
  after?: Partial<BadgeDevice> | BadgePermit
  result: '成功'
}

export interface BadgeState {
  records: BadgeDevice[]
  permits: BadgePermit[]
  logs: BadgeLog[]
  calendar: HolidayCalendar
  holidayLogs?: { id: string; action: string; target: string; operator: string; at: number; detail: string }[]
}

type Result = { ok: true } | { ok: false; reason: string }
const fail = (reason: string) => ({ ok: false as const, reason })
const id = () => typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
const numberPattern = /^[A-Z0-9][A-Z0-9_-]{0,31}$/
const success = { ok: true } as const
const normalizeContact = ({ name, phone }: BadgeContact): BadgeContact => ({ name: name.trim(), phone: phone.trim() })
const validContactLength = (contact: BadgeContact) => contact.name.length <= 40 && contact.phone.length <= 32

export function badgePermissions(roles: readonly string[]) {
  return { view: hasPermission(roles, 'badge-viewer'), maintain: hasPermission(roles, 'badge-manager'),
    authorize: hasPermission(roles, 'badge-authorizer'), scheme: hasPermission(roles, 'badge-plan-authorizer'),
    temporary: hasPermission(roles, 'badge-temporary-authorizer') }
}

function seedBadges(): BadgeDevice[] {
  const now = Date.now()
  const model = '5G-A 定位工牌'
  return [
    { number: 'BS-EMP-001', label: '场务巡检工牌', model, note: '', enabled: true, personId: 'EMP-001', online: true, battery: 86, lastOnlineAt: now, authorization: { startsAt: now, endsAt: now + AUTHORIZATION_HOUR_MS, operator: '初始配置' } },
    { number: 'BS-EMP-027', label: '安保巡查工牌', model, note: '', enabled: true, personId: 'EMP-027', online: true, battery: 72, lastOnlineAt: now },
    { number: 'BS-EMP-036', label: '灯光维护工牌', model, note: '', enabled: true, online: false, lastOnlineAt: now - 2 * AUTHORIZATION_HOUR_MS },
    { number: 'BS-EMP-041', label: '应急备用工牌', model, note: '备用设备', enabled: false, online: false },
  ]
}

function migrate(records: BadgeDevice[]): BadgeState {
  const permits: BadgePermit[] = []
  const devices = records.map(({ authorization, ...device }) => {
    const person = initialEmployees.find(item => item.id === device.personId)
    if (person && authorization && Number.isFinite(authorization.startsAt) && authorization.endsAt > authorization.startsAt) {
      permits.push({
        id: id(), badgeNumber: device.number, person, zone: '全部管制区', grantedAt: authorization.startsAt,
        rule: { scheme: 'temporary', hours: (authorization.endsAt - authorization.startsAt) / AUTHORIZATION_HOUR_MS },
        operator: authorization.operator, note: '原有临时授权',
        ...(!device.enabled ? { revoked: { at: Date.now(), operator: '系统', reason: '工牌已禁用' } } : {}),
      })
    }
    return device
  })
  return { records: devices, permits, logs: [], calendar: { years: [], dates: {} } }
}

export function createBadgeRegistry(user: AuthUser) {
  const permissions = badgePermissions(user.roles)
  const operator = user.name || user.account
  const heartbeats = shallowRef(new Map<string, number>())
  const personnel = computed(() => employeeRecords().filter(item => item.status === '在职' && !item.deletedAt))
  let initial = migrate(seedBadges())

  function refresh() {
    try { readAirport() } catch { /* 本地读取失败时保留当前视图。 */ }
  }

  function commit(data: BadgeState): Result {
    try { writeAirport({ ...readAirport(), badges: data }) }
    catch { return fail('工牌数据无法保存，请检查本地存储。') }
    return success
  }

  refresh()
  if (!airportState.value.badges) {
    try {
      const suffix = encodeURIComponent(airportAccount)
      const current = JSON.parse(localStorage.getItem('baoshan-airport-badges-v2:' + suffix) ?? 'null') as BadgeState | null
      if (current && Array.isArray(current.records) && Array.isArray(current.permits) &&
        Array.isArray(current.logs) && Array.isArray(current.calendar?.years) && current.calendar.dates) {
        initial = current
      } else {
        const old = JSON.parse(localStorage.getItem('baoshan-airport-badges-v1:' + suffix) ?? 'null')
        if (Array.isArray(old) && old.every(record => record && typeof record.number === 'string' && typeof record.label === 'string')) initial = migrate(old)
      }
    } catch { /* 无法读取旧格式时使用初始数据。 */ }
    commit(initial)
  }
  const state = computed(() => airportState.value.badges ?? initial)
  const devices = computed(() => state.value.records.filter(device => device.deletedAt === undefined))


  function syncStorage(event: StorageEvent) {
    if (event.key === airportStorageKey || event.key === null) refresh()
  }

  function get(number?: string) {
    return devices.value.find(device => device.number === number)
  }

  function targetFor(device?: Pick<BadgeDevice, 'personId' | 'temporaryPerson'>): BadgePerson | undefined {
    if (!device?.personId) return
    if (device.temporaryPerson) return {
      id: device.personId, ...device.temporaryPerson, department: '', position: '', temporary: true,
    }
    return employeeRecords().find(item => item.id === device.personId)
  }

  function reportHeartbeat(number?: string, at = Date.now()) {
    if (!number || !get(number)) return
    heartbeats.value = new Map(heartbeats.value).set(number, at)
  }

  function runtimeFor(device: BadgeDevice, now: number) {
    const received = heartbeats.value.get(device.number)
    const lastOnlineAt = received ?? device.lastOnlineAt
    const online = (received !== undefined || device.online === true) && lastOnlineAt !== undefined && now - lastOnlineAt < 30_000
    return { online, lastOnlineAt, battery: device.battery }
  }

  function permitsFor(number: string) {
    return state.value.permits.filter(permit => permit.badgeNumber === number).reverse()
  }

  function logsFor(number: string) {
    return state.value.logs.filter(log => log.badgeNumber === number).reverse()
  }
  function logsForPerson(personId: string) {
    return state.value.logs.filter(log => log.person?.id === personId).reverse()
  }

  function applicablePermits(number?: string, zone?: AlarmZone) {
    const device = get(number)
    const person = targetFor(device)
    if (!device?.enabled || (device.personId && !person) || person?.status === '离职') return []
    return permitsFor(device.number).filter(permit => permit.person?.id === person?.id && (!zone || permitCoversZone(permit, zone)))
  }

  function activePermits(number: string | undefined, now = Date.now(), zone?: AlarmZone) {
    return applicablePermits(number, zone).flatMap(permit => {
      const window = badgePermitWindow(permit, now)
      return window ? [{ permit, ...window }] : []
    })
  }

  function admission(number: string | undefined, now = Date.now(), zone?: AlarmZone) {
    const matches = activePermits(number, now, zone)
    if (!matches.length) return
    return { startsAt: Math.min(...matches.map(item => item.startsAt)), endsAt: Math.max(...matches.map(item => item.endsAt)) }
  }

  function canGrant(number?: string) {
    const device = get(number)
    return (permissions.scheme || permissions.temporary) && Boolean(device?.enabled)
  }

  function appendLog(data: BadgeState, badgeNumber: string, action: BadgeAction, person?: BadgeLog['person'], before?: BadgeLog['before'], after?: BadgeLog['after'], at = Date.now(), actor = operator) {
    data.logs = [...data.logs, { id: id(), badgeNumber, action, person, operator: actor, at, before, after, result: '成功' }]
  }

  function replaceDevice(data: BadgeState, device: BadgeDevice, next: BadgeDevice, action: BadgeAction) {
    data.records = data.records.map(record => record.number === device.number ? next : record)
    appendLog(data, device.number, action, targetFor(next) ?? targetFor(device), device, next)
  }

  function save(input: BadgeInput, original?: string): Result {
    if (!permissions.maintain) return fail('当前账号没有工牌维护权限。')
    refresh()
    const number = original ?? input.number.trim().toUpperCase()
    const fields = {
      label: input.label.trim(), model: input.model.trim(), note: input.note.trim(),
      imei: input.imei.trim(), sim: input.sim.trim(), manufacturer: input.manufacturer.trim(),
    }
    if (!numberPattern.test(number)) return fail('工牌编号须为 1–32 个字母、数字、连字符或下划线，并以字母或数字开头。')
    if (!fields.label || fields.label.length > 40 || fields.note.length > 160 ||
      [fields.model, fields.imei, fields.sim, fields.manufacturer].some(value => value.length > 40)) return fail('请填写工牌名称并检查字段长度。')
    const at = Date.now()
    const data = { ...state.value }
    if (original) {
      const current = get(original)
      if (!current) return fail('该工牌已不存在。')
      replaceDevice(data, current, { ...current, ...fields, updatedAt: at }, '编辑')
    } else {
      if (state.value.records.some(device => device.number === number)) return fail('该工牌编号已使用。')
      const device = { ...fields, number, enabled: input.enabled, createdAt: at, createdBy: operator, updatedAt: at }
      data.records = [...data.records, device]
      appendLog(data, number, '新增', undefined, undefined, device, at)
    }
    return commit(data)
  }

  function isAvailable(permit: BadgePermit, now: number) {
    return !permit.revoked && (badgePermitEnd(permit) ?? Infinity) > now
  }

  function revokeMatching(data: BadgeState, number: string, now: number, reason: string, permitId?: string) {
    data.permits = data.permits.map(permit => {
      if (permit.badgeNumber !== number || !isAvailable(permit, now) || (permitId && permit.id !== permitId)) return permit
      const next = { ...permit, revoked: { at: now, operator, reason } }
      appendLog(data, number, '撤销授权', permit.person, permit, next, now)
      return next
    })
  }

  function prepareBinding(device: BadgeDevice, selection: string | BadgeContact, at: number) {
    if (!permissions.maintain) return fail('当前账号没有人员绑定权限。')
    if (device.personId) return fail('工牌已有绑定，请先解除原绑定。')
    let personId: string
    let temporaryPerson: BadgeContact | undefined
    if (typeof selection === 'string') {
      if (!personnel.value.some(item => item.id === selection)) return fail('请选择在职人员。')
      if (devices.value.some(item => item.personId === selection)) return fail('该人员已绑定其他工牌。')
      personId = selection
    } else {
      temporaryPerson = normalizeContact(selection)
      if (!temporaryPerson.name || !temporaryPerson.phone || !validContactLength(temporaryPerson)) {
        return fail('请填写临时人员的姓名和联系电话，并检查字段长度。')
      }
      personId = 'TEMP-' + id()
    }
    return { ok: true as const, device: { ...device, personId, temporaryPerson, boundAt: at, updatedAt: at } }
  }

  function applyBinding(data: BadgeState, before: BadgeDevice, after: BadgeDevice, at: number) {
    revokeMatching(data, before.number, at, '工牌绑定人员')
    replaceDevice(data, before, after, '绑定')
  }

  function bind(number: string, selection: string | BadgeContact): Result {
    refresh()
    const device = get(number)
    if (!device) return fail('该工牌已不存在。')
    const at = Date.now()
    const binding = prepareBinding(device, selection, at)
    if (!binding.ok) return binding
    const data = { ...state.value }
    applyBinding(data, device, binding.device, at)
    return commit(data)
  }

  function canDelete(device: BadgeDevice, now = Date.now()) {
    return !device.personId && !permitsFor(device.number).some(permit => isAvailable(permit, now))
  }

  function change(number: string, action: '解绑' | '启用' | '禁用' | '删除'): Result {
    if (!permissions.maintain) return fail('当前账号没有工牌维护权限。')
    refresh()
    const device = get(number)
    if (!device) return fail('该工牌已不存在。')
    if (action === '解绑' && !device.personId) return fail('工牌当前未绑定人员。')
    if ((action === '启用' && device.enabled) || (action === '禁用' && !device.enabled)) return fail('工牌状态已变化，请刷新后重试。')
    const at = Date.now()
    if (action === '删除' && !canDelete(device, at)) return fail('请先解绑人员，并撤销未到期的授权。')
    const data = { ...state.value }
    const next = { ...device, updatedAt: at }
    if (action === '删除') next.deletedAt = at
    if (action === '启用' || action === '禁用') next.enabled = action === '启用'
    if (action === '解绑') { next.personId = undefined; next.temporaryPerson = undefined; next.boundAt = undefined }
    if (action === '解绑' || action === '禁用') revokeMatching(data, number, at, action === '解绑' ? '解除人员绑定' : '工牌禁用')
    replaceDevice(data, device, next, action)
    return commit(data)
  }

  function authorize(number: string, selection: AlarmZone | readonly AlarmZone[], requestedRule: NewBadgePermitRule, note: string,
    bindPerson?: string | BadgeContact, request?: AdmissionPolicyInput): Result {
    refresh()
    const device = get(number)
    const allowed = request?.mode === 'scheme' ? permissions.scheme : permissions.temporary
    if (!allowed || !device?.enabled) return fail('请检查授权权限和工牌状态。')
    const zones = selectedAdmissionZones(selection)
    if (!zones) return fail('请至少选择一个有效的授权区域。')
    const now = Date.now()
    const admission = prepareAdmission(request, '人员', requestedRule, now)
    if (!admission.rule) return fail(admission.error)
    const { rule, policy } = admission
    const error = badgeRuleError(rule)
    if (error) return fail(error)
    const binding = bindPerson === undefined ? undefined : prepareBinding(device, bindPerson, now)
    if (binding && !binding.ok) return binding
    const authorizedDevice = binding?.device ?? device
    const person = targetFor(authorizedDevice)
    if (authorizedDevice.personId && (!person || person.status === '离职')) return fail('当前工牌的绑定人员不可授权。')
    const permit: BadgePermit = {
      id: id(), badgeNumber: number, person,
      zones, rule: { ...rule }, policy, grantedAt: now, operator, note: note.trim().slice(0, 160),
    }
    if ((badgePermitEnd(permit) ?? Infinity) <= now) return fail('该授权时段已结束，请选择有效日期。')
    const conflict = !binding && permitConflict(permit, applicablePermits(number), now)
    if (conflict) return fail(conflict)
    const data = { ...state.value }
    if (binding) applyBinding(data, device, binding.device, now)
    data.permits = [...data.permits, permit]
    appendLog(data, number, '准入授权', person, undefined, permit, now)
    const result = commit(data)
    if (result.ok && policy) void synchronizeAdmission(permit.id, user).catch(console.error)
    return result
  }

  function revoke(number: string, permitId: string, reason: string): Result {
    if (!permissions.authorize) return fail('当前账号没有撤销授权权限。')
    refresh()
    const now = Date.now()
    if (!permitsFor(number).some(permit => permit.id === permitId && isAvailable(permit, now))) return fail('该授权已结束或已撤销。')
    const data = { ...state.value }
    revokeMatching(data, number, now, reason.trim().slice(0, 160) || '人工撤销', permitId)
    return commit(data)
  }

  function recordExpirations(now: number) {
    refresh()
    const expired = state.value.permits.filter(permit => !permit.revoked && !permit.expiredLogged && (badgePermitEnd(permit) ?? Infinity) <= now)
    if (!expired.length) return
    const ids = new Set(expired.map(item => item.id))
    const data = { ...state.value, permits: state.value.permits.map(item => ids.has(item.id) ? { ...item, expiredLogged: true } : item) }
    expired.forEach(permit => appendLog(data, permit.badgeNumber, '授权到期', permit.person, permit, { ...permit, expiredLogged: true }, badgePermitEnd(permit), '系统'))
    commit(data)
  }

  return {
    devices, permissions, personnel, get, targetFor, reportHeartbeat, runtimeFor, permitsFor, logsFor, logsForPerson, activePermits, admission,
    canGrant, canDelete, save, bind, change, authorize, revoke, recordExpirations, syncStorage,
    retrySync: (permitId: string) => synchronizeAdmission(permitId, user, true).catch(console.error),
  }
}

export function releaseEmployeeBadges(state: BadgeState, person: BadgePerson, operator: string, at: number): BadgeState {
  const logs: BadgeLog[] = [...state.logs]
  const permits = state.permits.map(permit => {
    if (permit.person?.id !== person.id || permit.revoked || (badgePermitEnd(permit) ?? Infinity) <= at) return permit
    const next = { ...permit, revoked: { at, operator, reason: '人员离职' } }
    logs.push({ id: id(), badgeNumber: permit.badgeNumber, action: '撤销授权', person, operator, at, before: permit, after: next, result: '成功' })
    return next
  })
  const records = state.records.map(record => {
    if (record.personId !== person.id || record.deletedAt) return record
    const next = { ...record, personId: undefined, temporaryPerson: undefined, boundAt: undefined, updatedAt: at }
    logs.push({ id: id(), badgeNumber: record.number, action: '解绑', person, operator, at, before: record, after: next, result: '成功' })
    return next
  })
  return { ...state, records, permits, logs }
}

export type BadgeRegistry = ReturnType<typeof createBadgeRegistry>
