import { computed, shallowRef } from 'vue'
import { migrateVehicles } from './vehicleMigration'
import type { AlarmZone, VehicleType } from '@/types'
import type { AuthUser } from './authService'
import { airportAccount, airportState, airportStorageKey, readAirport, writeAirport, type AirportState } from './airportStore'
import { completeVehicleReauthorization, findVehicle, vehicleRecords, vehicleTypes, type VehicleRecord } from './vehicleRegistry'
import { matchesDepartment } from './departments'
import { hasPermission } from './systemRoles'
import { AUTHORIZATION_HOUR_MS, type ManagedDevice } from './deviceRegistry'
import {
  badgePermitEnd, badgePermitWindow, badgeRuleError, permitCoversZone, selectedAdmissionZones,
  type AdmissionPermit, type NewBadgePermitRule,
} from './badgeAuthorization'
import { type AdmissionPolicyInput, permitConflict } from './admissionPlans'
import { prepareAdmission, synchronizeAdmission } from './planRegistry'

export { vehicleTypes }

export type TerminalVehicle = Pick<VehicleRecord, 'id' | 'callSign' | 'vehicleType' | 'department'>
function projectVehicle({ id, callSign, vehicleType, department }: VehicleRecord): TerminalVehicle {
  return { id, callSign, vehicleType, department }
}
export const matchesTerminalDepartment = (vehicle: TerminalVehicle | undefined, key: string) =>
  matchesDepartment(vehicle?.department, key)

export interface TerminalDevice extends Omit<ManagedDevice, 'personId' | 'authorization'> {
  imei?: string
  sim?: string
  manufacturer?: string
  boundAt?: number
  createdAt?: number
  createdBy?: string
  updatedAt?: number
  deletedAt?: number
  lastOnlineAt?: number
}

export type TerminalInput = Pick<TerminalDevice, 'number' | 'label' | 'model' | 'note' | 'enabled'> &
  Required<Pick<TerminalDevice, 'imei' | 'sim' | 'manufacturer'>>
export type TerminalPermit = AdmissionPermit & {
  terminalNumber: string
  vehicle: TerminalVehicle
}
export type TerminalChange = '解绑' | '启用' | '禁用' | '删除'
type TerminalAction = TerminalChange | '新增' | '编辑' | '绑定' | '准入授权' | '撤销授权' | '授权到期'
type Snapshot = TerminalDevice | TerminalPermit
export interface TerminalLog {
  id: string
  number: string
  action: TerminalAction
  vehicle?: TerminalVehicle
  operator: string
  at: number
  before?: Snapshot
  after?: Snapshot
  result: '成功' | '失败'
  reason?: string
}
export interface TerminalState { records: TerminalDevice[]; permits: TerminalPermit[]; logs: TerminalLog[] }
type Result = { ok: true } | { ok: false; reason: string }
const fail = (reason: string): Result => ({ ok: false, reason })
const success = { ok: true } as const
const numberPattern = /^[A-Z0-9][A-Z0-9_-]{0,31}$/
const id = () => typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Date.now() + '-' + Math.random()

function seedTerminals(): ManagedDevice[] {
  const now = Date.now()
  const model = '5G-A 车载定位终端'
  return [
    { number: 'VEH-001', label: '场务巡检终端', model, note: '', enabled: true, vehicleId: 'CAR-001', authorization: { startsAt: now, endsAt: now + AUTHORIZATION_HOUR_MS, operator: '初始配置' } },
    { number: 'VEH-012', label: '灯光维护终端', model, note: '', enabled: true, vehicleId: 'CAR-012' },
    { number: 'VEH-018', label: '消防保障终端', model, note: '', enabled: true },
    { number: 'VEH-023', label: '备用车载终端', model, note: '备用设备', enabled: false },
  ]
}

function migrate(records: ManagedDevice[]): TerminalState {
  const permits: TerminalPermit[] = []
  const devices = records.map(({ authorization, personId: _personId, ...device }) => {
    const vehicle = findVehicle(device.vehicleId)
    if (vehicle && authorization && Number.isFinite(authorization.startsAt) && authorization.endsAt > authorization.startsAt) {
      permits.push({
        id: id(), terminalNumber: device.number, vehicle: projectVehicle(vehicle), zone: '全部管制区',
        grantedAt: authorization.startsAt, rule: { scheme: 'temporary', hours: (authorization.endsAt - authorization.startsAt) / AUTHORIZATION_HOUR_MS },
        operator: authorization.operator, note: '原有临时授权',
        ...(!device.enabled ? { revoked: { at: Date.now(), operator: '系统', reason: '终端已禁用' } } : {}),
      })
    }
    return device
  })
  return { records: devices, permits, logs: [] }
}

export function createTerminalRegistry(user: AuthUser) {
  const account = encodeURIComponent(airportAccount)
  const key = 'baoshan-airport-terminals-v2:' + account
  const legacyKey = 'baoshan-airport-terminals-v1:' + account
  const operator = user.name || user.account
  const permissions = { view: hasPermission(user.roles, 'terminal-viewer'), maintain: hasPermission(user.roles, 'terminal-manager'),
    authorize: hasPermission(user.roles, 'terminal-authorizer'), scheme: hasPermission(user.roles, 'terminal-plan-authorizer'),
    temporary: hasPermission(user.roles, 'terminal-temporary-authorizer') }
  const defaultState = migrate(seedTerminals())
  const state = computed(() => airportState.value.terminals ?? defaultState)
  const heartbeat = shallowRef(new Map<string, { at: number; positioned: boolean }>())
  const devices = computed(() => state.value.records.filter(device => device.deletedAt === undefined))
  const permits = computed(() => state.value.permits)
  const vehicles = computed(() => vehicleRecords().map(projectVehicle))

  function refresh() {
    try { readAirport() } catch { /* 无法读取存储时保留当前记录。 */ }
  }

  function commit(data: TerminalState, update?: (state: AirportState) => void): Result {
    try {
      const next = { ...readAirport(), terminals: data }
      update?.(next)
      writeAirport(next)
    } catch (error) { return fail(error instanceof Error ? error.message : '车载终端数据无法保存，请检查浏览器存储。') }
    return success
  }

  refresh()
  if (!airportState.value.terminals) {
    let migrated = defaultState
    try {
      const current = JSON.parse(localStorage.getItem(key) ?? 'null') as TerminalState | null
      if (current && Array.isArray(current.records) && Array.isArray(current.permits) && Array.isArray(current.logs)) {
        migrated = current
      } else {
        const old = JSON.parse(localStorage.getItem(legacyKey) ?? 'null')
        if (Array.isArray(old) && old.every(record => record && typeof record.number === 'string' && typeof record.label === 'string')) migrated = migrate(old)
      }
    } catch { /* 无法读取旧格式时使用初始记录。 */ }
    commit(migrated, migrateVehicles)
  }

  function syncStorage(event: StorageEvent) {
    if (event.key === airportStorageKey || event.key === null) refresh()
  }
  function get(number?: string) {
    return devices.value.find(device => device.number === number)
  }
  function targetFor(device?: Pick<TerminalDevice, 'vehicleId'>) {
    const vehicle = findVehicle(device?.vehicleId)
    return vehicle ? projectVehicle(vehicle) : undefined
  }
  function reportHeartbeat(number?: string, at = Date.now(), positioned = true) {
    if (!number || !get(number)) return
    const last = heartbeat.value.get(number)
    if (last && at < last.at) return
    heartbeat.value = new Map(heartbeat.value).set(number, { at, positioned })
  }
  function runtimeFor(device: TerminalDevice, now: number) {
    const received = heartbeat.value.get(device.number)
    const lastOnlineAt = received?.at ?? device.lastOnlineAt
    const online = lastOnlineAt !== undefined && now - lastOnlineAt < 30_000
    const positioning = !online || !received ? '暂无定位' : received.positioned ? '定位正常' : '定位异常'
    return { online, lastOnlineAt, positioning }
  }
  function permitsFor(number: string) {
    return permits.value.filter(permit => permit.terminalNumber === number).reverse()
  }
  function logsFor(number: string) {
    return state.value.logs.filter(log => log.number === number).reverse()
  }
  function bindingLogsForVehicle(vehicleId: string) {
    return state.value.logs.filter(log => log.result === '成功' && log.vehicle?.id === vehicleId &&
      (log.action === '绑定' || log.action === '解绑')).reverse()
  }
  function applicablePermits(number?: string, zone?: AlarmZone) {
    const device = get(number)
    const vehicle = targetFor(device)
    if (!device?.enabled || !vehicle) return []
    return permitsFor(device.number).filter(permit => permit.vehicle.id === vehicle.id && (!zone || permitCoversZone(permit, zone)))
  }
  function activePermits(number: string | undefined, now = Date.now(), zone?: AlarmZone) {
    return applicablePermits(number, zone).flatMap(permit => {
      const window = badgePermitWindow(permit, now)
      return window ? [{ permit, ...window }] : []
    })
  }
  function admission(number: string | undefined, now = Date.now(), zone?: AlarmZone) {
    const matches = activePermits(number, now, zone)
    if (matches.length) return {
      startsAt: Math.min(...matches.map(item => item.startsAt)), endsAt: Math.max(...matches.map(item => item.endsAt)),
    }
  }
  function admissionStatus(number: string | undefined, now = Date.now(), zone?: AlarmZone) {
    const matches = activePermits(number, now, zone)
    if (matches.length) return '已准入'
    return applicablePermits(number, zone).some(permit => !permit.revoked && permit.policy?.sync === '异常' &&
      (badgePermitEnd(permit) ?? Infinity) > now) ? '无法判定' : '未准入'
  }
  function canGrant(number?: string) {
    const device = get(number)
    return (permissions.scheme || permissions.temporary) && Boolean(device?.enabled && targetFor(device))
  }
  function log(data: TerminalState, number: string, action: TerminalAction, entry: Partial<Pick<TerminalLog, 'vehicle' | 'before' | 'after' | 'reason' | 'at' | 'operator'>> = {}) {
    data.logs = [...data.logs, { id: id(), number, action, operator, at: Date.now(), result: entry.reason ? '失败' : '成功', ...entry }]
  }
  function reject(number: string, action: TerminalAction, reason: string) {
    const data = { ...state.value }
    log(data, number, action, { vehicle: targetFor(get(number)), reason })
    commit(data)
    return fail(reason)
  }
  function replace(data: TerminalState, before: TerminalDevice, after: TerminalDevice, action: TerminalChange | '编辑' | '绑定') {
    data.records = data.records.map(device => device.number === after.number ? after : device)
    log(data, after.number, action, { before, after, vehicle: targetFor(after) ?? targetFor(before) })
    return commit(data)
  }
  function save(input: TerminalInput, original?: string): Result {
    refresh()
    const number = original ?? input.number.trim().toUpperCase()
    const action = original ? '编辑' : '新增'
    if (!permissions.maintain) return reject(number, action, '当前账号没有终端维护权限。')
    if (!numberPattern.test(number)) return reject(number, action, '终端编号须为 1–32 个字母、数字、连字符或下划线，并以字母或数字开头。')
    const fields = { label: input.label.trim(), model: input.model.trim(), imei: input.imei.trim(),
      sim: input.sim.trim(), manufacturer: input.manufacturer.trim(), note: input.note.trim() }
    if (!fields.label || fields.note.length > 160 || [fields.label, fields.model, fields.imei, fields.sim, fields.manufacturer].some(value => value.length > 40)) {
      return reject(number, action, '请填写终端名称并检查字段长度。')
    }
    const now = Date.now()
    const data = { ...state.value }
    if (original) {
      const device = get(original)
      return device ? replace(data, device, { ...device, ...fields, updatedAt: now }, '编辑') : reject(number, action, '该车载终端已不存在。')
    }
    if (data.records.some(device => device.number === number)) return reject(number, action, '该终端编号已使用。')
    const device = { ...fields, number, enabled: input.enabled, createdBy: operator, createdAt: now, updatedAt: now }
    data.records = [...data.records, device]
    log(data, number, '新增', { after: device, at: now })
    return commit(data)
  }
  function bind(number: string, vehicleId: string): Result {
    refresh()
    if (!permissions.maintain) return reject(number, '绑定', '当前账号没有车辆绑定权限。')
    const device = get(number)
    if (!device || !findVehicle(vehicleId)) return reject(number, '绑定', '终端或车辆不存在。')
    if (device.vehicleId || devices.value.some(item => item.vehicleId === vehicleId)) return reject(number, '绑定', '终端或车辆已有绑定，请先解除原绑定。')
    const at = Date.now()
    return replace({ ...state.value }, device, { ...device, vehicleId, boundAt: at, updatedAt: at }, '绑定')
  }
  const isAvailable = (permit: TerminalPermit, now: number) => !permit.revoked && (badgePermitEnd(permit) ?? Infinity) > now
  function canDelete(device: TerminalDevice, now = Date.now()) {
    return !device.vehicleId && !permitsFor(device.number).some(permit => isAvailable(permit, now))
  }
  function revokeMatching(data: TerminalState, number: string, now: number, reason: string, permitId?: string) {
    data.permits = data.permits.map(permit => {
      if (permit.terminalNumber !== number || !isAvailable(permit, now) || (permitId && permit.id !== permitId)) return permit
      const revoked = { ...permit, revoked: { at: now, operator, reason } }
      log(data, number, '撤销授权', { vehicle: permit.vehicle, before: permit, after: revoked, at: now })
      return revoked
    })
  }
  function change(number: string, action: TerminalChange): Result {
    refresh()
    if (!permissions.maintain) return reject(number, action, '当前账号没有终端维护权限。')
    const device = get(number)
    if (!device) return reject(number, action, '该车载终端已不存在。')
    const at = Date.now()
    if (action === '删除' && !canDelete(device, at)) return reject(number, action, '请先解绑车辆，并撤销未到期的授权。')
    if (action === '解绑' && !device.vehicleId) return reject(number, action, '终端当前未绑定车辆。')
    if ((action === '启用' && device.enabled) || (action === '禁用' && !device.enabled)) return reject(number, action, '终端状态已变化，请刷新后重试。')
    const next = { ...device, updatedAt: at }
    if (action === '删除') next.deletedAt = at
    if (action === '解绑') { next.vehicleId = undefined; next.boundAt = undefined }
    if (action === '启用' || action === '禁用') next.enabled = action === '启用'
    const data = { ...state.value }
    if (action === '解绑' || action === '禁用') revokeMatching(data, number, at, action === '解绑' ? '解除车辆绑定' : '终端禁用')
    return replace(data, device, next, action)
  }
  function authorize(number: string, selection: AlarmZone | readonly AlarmZone[], requestedRule: NewBadgePermitRule, note: string,
    reviewId?: string, request?: AdmissionPolicyInput): Result {
    refresh()
    const vehicle = targetFor(get(number))
    const allowed = request?.mode === 'scheme' ? permissions.scheme : permissions.temporary
    if (!allowed || !canGrant(number) || !vehicle) return reject(number, '准入授权', '请检查授权权限、终端状态和车辆绑定。')
    const zones = selectedAdmissionZones(selection)
    if (!zones) return reject(number, '准入授权', '请至少选择一个有效的授权区域。')
    const now = Date.now()
    const admission = prepareAdmission(request, '车辆', requestedRule, now)
    if (!admission.rule) return reject(number, '准入授权', admission.error)
    const { rule, policy } = admission
    const error = badgeRuleError(rule)
    if (error) return reject(number, '准入授权', error)
    const permit: TerminalPermit = { id: id(), terminalNumber: number, vehicle, zones, rule: { ...rule }, grantedAt: now, operator,
      note: note.trim().slice(0, 160), policy }
    if ((badgePermitEnd(permit) ?? Infinity) <= now) return reject(number, '准入授权', '该授权时段已结束，请选择有效日期。')
    const replaced = reviewId && readAirport().vehicles?.reviews.find(review => review.id === reviewId)?.permitIds
    const conflict = permitConflict(permit, applicablePermits(number).filter(item => !replaced || !replaced.includes(item.id)), now)
    if (conflict) return reject(number, '准入授权', conflict)
    const data = { ...state.value, permits: [...state.value.permits, permit] }
    log(data, number, '准入授权', { vehicle, after: permit, at: now })
    const result = commit(data, reviewId ? next => completeVehicleReauthorization(next, reviewId, permit, operator, now) : undefined)
    if (result.ok && policy) void synchronizeAdmission(permit.id, user).catch(console.error)
    return result
  }
  function revoke(number: string, permitId: string, reason: string): Result {
    refresh()
    if (!permissions.authorize) return reject(number, '撤销授权', '当前账号没有撤销授权权限。')
    const now = Date.now()
    if (!permitsFor(number).some(permit => permit.id === permitId && isAvailable(permit, now))) return reject(number, '撤销授权', '该授权已结束或已撤销。')
    const data = { ...state.value }
    revokeMatching(data, number, now, reason.trim().slice(0, 160) || '人工撤销', permitId)
    return commit(data)
  }
  function recordExpirations(now: number) {
    refresh()
    const expired = permits.value.filter(permit => !permit.revoked && !permit.expiredLogged && (badgePermitEnd(permit) ?? Infinity) <= now)
    if (!expired.length) return
    const ids = new Set(expired.map(permit => permit.id))
    const data = { ...state.value, permits: permits.value.map(permit => ids.has(permit.id) ? { ...permit, expiredLogged: true } : permit) }
    expired.forEach(permit => log(data, permit.terminalNumber, '授权到期', {
      vehicle: permit.vehicle, before: permit, after: { ...permit, expiredLogged: true }, at: badgePermitEnd(permit), operator: '系统',
    }))
    commit(data)
  }
  return { devices, permits, vehicles, permissions, get, targetFor, reportHeartbeat, runtimeFor, permitsFor, logsFor, bindingLogsForVehicle,
    activePermits, admission, admissionStatus, canGrant, canDelete, save, bind, change, authorize, revoke, recordExpirations, syncStorage,
    retrySync: (permitId: string) => synchronizeAdmission(permitId, user, true).catch(console.error) }
}

export type TerminalRegistry = ReturnType<typeof createTerminalRegistry>
