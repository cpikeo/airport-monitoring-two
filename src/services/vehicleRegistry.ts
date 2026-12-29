import { computed } from 'vue'
import { seedCallSigns } from './vehicleSigns'
import { airportState, newLocalId, readAirport, writeAirport, type AirportState } from './airportStore'
import { badgePermitEnd } from './badgeAuthorization'
import { canAssignDepartment } from './departments'
import { hasPermission } from './systemRoles'
import type { AuthUser } from './authService'
import type { TerminalLog, TerminalPermit, TerminalState } from './terminalRegistry'
import type { VehicleType } from '@/types'

export const vehicleTypes = ['场务', '灯光', '消防', '临时'] as const satisfies readonly VehicleType[]
export const reviewActions = ['保留有效授权', '撤销有效授权', '重新授权', '无需调整'] as const
export type ReviewAction = typeof reviewActions[number]
export interface VehicleDraft {
  callSign: string
  vehicleType: VehicleType
  department: string
  plateNumber: string
  brand: string
  model: string
  color: string
}
export interface VehicleRecord extends VehicleDraft {
  id: string
  createdAt?: number
  createdBy: string
  updatedAt?: number
  updatedBy: string
  deletedAt?: number
}
interface VehicleLog {
  id: string
  vehicleId: string
  at: number
  operator: string
  action: string
  detail: string
}
export interface VehicleReview {
  id: string
  vehicleId: string
  terminalNumber?: string
  createdAt: number
  cause: string
  before: string
  after: string
  permitIds: string[]
  revokedIds: string[]
  reauthorization?: { note: string; operator: string; at: number }
  result?: { action: ReviewAction; operator: string; at: number; note: string }
}
export interface VehicleState { records: VehicleRecord[]; logs: VehicleLog[]; reviews: VehicleReview[] }

export const liveTerminalPermit = (permit: TerminalPermit, at: number) => !permit.revoked && (badgePermitEnd(permit) ?? Infinity) > at
export const vehicleUrl = (id: string) => '#/admin/vehicles?id=' + encodeURIComponent(id)
export const terminalUrl = (number: string, reviewId?: string) => '#/admin/terminals?id=' + encodeURIComponent(number) +
  (reviewId ? '&action=authorize&review=' + encodeURIComponent(reviewId) : '')

function initialVehicle(id: string, vehicleType: VehicleType, department: string, plateNumber = ''): VehicleRecord {
  return { id, callSign: seedCallSigns[id], vehicleType, department, plateNumber, brand: '', model: '', color: '',
    createdBy: '初始配置', updatedBy: '初始配置' }
}
const initialState: VehicleState = { records: [
  initialVehicle('CAR-001', '场务', '场务部', '云M·CS001'),
  initialVehicle('CAR-012', '灯光', '灯光保障部', '云M·DE001'),
  initialVehicle('CAR-018', '消防', '消防救援部', '云M·XF018'),
  initialVehicle('CAR-023', '场务', '场务部', '云M·CW023'),
  initialVehicle('CAR-031', '灯光', '灯光保障部', '云M·DG031'),
  initialVehicle('CAR-040', '临时', '机场运行保障部', '云M·LS040'),
  initialVehicle('CAR-051', '场务', '场务部'),
], reviews: [], logs: [] }
export const vehicleState = (state: AirportState = airportState.value) => state.vehicles ?? initialState
export const vehicleRecords = () => vehicleState().records.filter(vehicle => !vehicle.deletedAt)
export const findVehicle = (id?: string) => vehicleRecords().find(vehicle => vehicle.id === id)

function appendLog(data: VehicleState, vehicleId: string, action: string, detail: string, operator: string, at: number) {
  data.logs = [...data.logs, { id: newLocalId(), vehicleId, action, detail, operator, at }]
}
function replaceRecord(data: VehicleState, next: VehicleRecord) {
  data.records = data.records.map(item => item.id === next.id ? next : item)
}
function revokePermits(state: AirportState, ids: readonly string[], operator: string, reason: string, at: number) {
  const terminals = state.terminals
  if (!ids.length || !terminals) return
  const logs: TerminalLog[] = []
  const permits = terminals.permits.map(permit => {
    if (!ids.includes(permit.id) || !liveTerminalPermit(permit, at)) return permit
    const after = { ...permit, revoked: { at, operator, reason } }
    logs.push({ id: newLocalId(), number: permit.terminalNumber, action: '撤销授权', vehicle: permit.vehicle, operator, at, before: permit, after, result: '成功' })
    return after
  })
  state.terminals = { ...terminals, permits, logs: [...terminals.logs, ...logs] } satisfies TerminalState
}
function addReview(state: AirportState, data: VehicleState, next: VehicleRecord, input: {
  cause: string; before: string; after: string; operator: string; at: number
}) {
  const { cause, before, after, operator, at } = input
  const terminal = state.terminals?.records.find(device => device.vehicleId === next.id && !device.deletedAt)
  const permits = state.terminals?.permits.filter(permit => permit.vehicle.id === next.id && liveTerminalPermit(permit, at)) ?? []
  data.reviews = [...data.reviews, {
    id: newLocalId(), vehicleId: next.id, terminalNumber: terminal?.number,
    createdAt: at, cause, before, after, permitIds: permits.map(permit => permit.id), revokedIds: [],
  }]
  appendLog(data, next.id, '触发准入复核', cause, operator, at)
}

export function completeVehicleReauthorization(state: AirportState, reviewId: string, permit: TerminalPermit, operator: string, at: number) {
  const data = { ...vehicleState(state) }
  const review = data.reviews.find(item => item.id === reviewId && !item.result && item.reauthorization && item.vehicleId === permit.vehicle.id)
  if (!review?.reauthorization || review.terminalNumber !== permit.terminalNumber) throw new Error('重新授权关联的车辆或终端已变化，请返回复核页面。')
  const note = review.reauthorization.note
  revokePermits(state, review.permitIds, operator, '重新授权：' + note, at)
  data.reviews = data.reviews.map(item => item.id === reviewId ? { ...item, result: { action: '重新授权', operator, at, note } } : item)
  appendLog(data, review.vehicleId, '完成准入复核', '重新授权 · ' + note + ' · 新授权 ' + permit.id, operator, at)
  state.vehicles = data
}

export function vehiclePermissions(roles: readonly string[]) {
  return {
    view: hasPermission(roles, 'vehicle-viewer'), maintain: hasPermission(roles, 'vehicle-manager'),
    review: hasPermission(roles, 'vehicle-reviewer'),
  }
}

const callSignKey = (value: string) => value.normalize('NFKC').replace(/\s/g, '').toUpperCase()

export function createVehicleRegistry(user: AuthUser) {
  const permissions = vehiclePermissions(user.roles)
  const operator = user.name || user.account
  const records = computed(vehicleRecords)
  const logsFor = (id: string) => vehicleState().logs.filter(log => log.vehicleId === id).reverse()
  const reviewsFor = (id: string) => vehicleState().reviews.filter(review => review.vehicleId === id).reverse()
  const latestReviewStatus = (id: string) => reviewsFor(id).some(review => !review.result) ? '待复核' : '无待办'
  function mutate(allowed: boolean, apply: (state: AirportState, data: VehicleState, at: number) => void) {
    if (!allowed) throw new Error('当前账号没有此项车辆操作权限。')
    const state = { ...readAirport() }
    const data = { ...vehicleState(state) }
    apply(state, data, Date.now())
    writeAirport({ ...state, vehicles: data })
  }
  function existing(data: VehicleState, id: string) {
    const item = data.records.find(vehicle => vehicle.id === id && !vehicle.deletedAt)
    if (!item) throw new Error('车辆档案已不存在。')
    return item
  }
  function save(draft: VehicleDraft, id?: string) {
    mutate(permissions.maintain, (state, data, at) => {
      const before = id ? existing(data, id) : undefined
      const callSign = draft.callSign.trim()
      if (!callSign || callSign.length > 32) throw new Error('请填写不超过 32 个字符的车辆呼号。')
      if (data.records.some(item => item.id !== id && !item.deletedAt && callSignKey(item.callSign) === callSignKey(callSign)))
        throw new Error('车辆呼号已使用，请更换。')
      if (!vehicleTypes.includes(draft.vehicleType) || !draft.department || !canAssignDepartment(draft.department, before?.department))
        throw new Error('请选择车辆类型和有效的所属部门。')
      const next: VehicleRecord = {
        id: before?.id ?? newLocalId(), callSign, vehicleType: draft.vehicleType, department: draft.department,
        plateNumber: draft.plateNumber.trim().toUpperCase(), brand: draft.brand.trim(), model: draft.model.trim(), color: draft.color.trim(),
        createdAt: before ? before.createdAt : at, createdBy: before?.createdBy ?? operator, updatedAt: at, updatedBy: operator,
      }
      if (next.plateNumber.length > 32 || next.brand.length > 64 || next.model.length > 64 || next.color.length > 32)
        throw new Error('车辆档案字段超出长度限制。')
      if (before) {
        replaceRecord(data, next)
        if (before.department !== next.department) addReview(state, data, next, {
          cause: '车辆所属部门变更', before: before.department, after: next.department, operator, at,
        })
        if (before.callSign !== next.callSign)
          appendLog(data, next.id, '变更车辆呼号', before.callSign + ' → ' + next.callSign, operator, at)
      } else data.records = [...data.records, next]
      appendLog(data, next.id, before ? '编辑车辆' : '新增车辆', [callSign, next.vehicleType, next.department].join(' · '), operator, at)
    })
  }
  function remove(id: string) {
    mutate(permissions.maintain, (state, data, at) => {
      const vehicle = existing(data, id)
      if (state.terminals?.records.some(device => !device.deletedAt && device.vehicleId === id)) throw new Error('车辆已绑定定位终端，请先在车载终端管理中解绑。')
      if (state.terminals?.permits.some(permit => permit.vehicle.id === id && liveTerminalPermit(permit, at))) throw new Error('车辆存在未到期授权，请先撤销。')
      replaceRecord(data, { ...vehicle, deletedAt: at, updatedAt: at, updatedBy: operator })
      appendLog(data, id, '删除车辆', vehicle.callSign, operator, at)
    })
  }
  function resolve(id: string, action: ReviewAction, detail: string) {
    mutate(permissions.review, (state, data, at) => {
      const note = detail.trim()
      const item = data.reviews.find(review => review.id === id && !review.result)
      if (!item || !reviewActions.includes(action) || !note || note.length > 500) throw new Error('请选择待复核记录并填写复核说明。')
      if (action === '重新授权') {
        const terminal = state.terminals?.records.find(device => !device.deletedAt && device.number === item.terminalNumber && device.vehicleId === item.vehicleId)
        if (!terminal?.enabled || !hasPermission(user.roles, 'terminal-authorizer')) {
          throw new Error('重新授权需要已启用的绑定终端及车载终端授权权限。')
        }
        data.reviews = data.reviews.map(review => review.id === id ? { ...review, reauthorization: { operator, at, note } } : review)
        appendLog(data, item.vehicleId, '发起重新授权', note, operator, at)
        return
      }
      if (action === '撤销有效授权') revokePermits(state, item.permitIds, operator, note, at)
      data.reviews = data.reviews.map(review => review.id === id ? { ...review, result: { action, operator, at, note } } : review)
      appendLog(data, item.vehicleId, '完成准入复核', action + ' · ' + note, operator, at)
    })
  }
  return { permissions, records, reviewsFor, latestReviewStatus, logsFor, save, remove, resolve }
}
export type VehicleRegistry = ReturnType<typeof createVehicleRegistry>
