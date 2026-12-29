import type { AirportState } from './airportStore'
import type { TerminalPermit, TerminalVehicle } from './terminalRegistry'
import { seedCallSigns } from './vehicleSigns.ts'
import { badgePermitEnd } from './badgeAuthorization.ts'

// 仅在反序列化旧档案时执行，保留车辆 ID、终端绑定、操作人与时间。
export function migrateVehicles(state: AirportState, now = Date.now()) {
  let changed = false
  const records = state.vehicles?.records ?? []
  const signs = new Map(records.filter(v => v.callSign).map(v => [v.id, v.callSign]))
  const used = new Set(signs.values())
  function assign({ id, vehicleType }: TerminalVehicle) {
    const current = signs.get(id)
    if (current) return current
    let sign = seedCallSigns[id]
    let n = 1
    while (!sign || used.has(sign)) sign = vehicleType + String(n++).padStart(2, '0')
    used.add(sign)
    signs.set(id, sign)
    return sign
  }

  if (state.vehicles && records.some(v => !v.callSign || 'identifier' in v)) {
    changed = true
    state.vehicles.records = records.map(v => {
      const { id, department, vehicleType, createdBy, createdAt, updatedBy, updatedAt, deletedAt } = v
      const legacy = v as typeof v & { identifierType?: string; identifier?: string }
      return { id, department, vehicleType, createdBy, createdAt, updatedBy, updatedAt, deletedAt,
        callSign: assign(v), brand: v.brand ?? '', model: v.model ?? '', color: v.color ?? '',
        plateNumber: v.plateNumber ?? (legacy.identifierType === '民用车牌' ? legacy.identifier ?? '' : '') }
    })
    for (const log of state.vehicles.logs) {
      if (/驾驶员|所有权|人员离职|车辆标识/.test(log.action)) log.action = '历史档案变更'
      if (['新增车辆', '编辑车辆', '删除车辆', '触发准入复核', '历史档案变更'].includes(log.action))
        log.detail = signs.get(log.vehicleId) ?? '历史车辆'
    }
    for (const review of state.vehicles.reviews) {
      if ('identifier' in review) Reflect.deleteProperty(review, 'identifier')
      const departmentChange = review.cause.includes('所属部门')
      review.cause = departmentChange ? '所属部门变更' : '历史档案变更'
      review.before = departmentChange ? review.before.split(' · ')[0] : '—'
      review.after = departmentChange ? review.after.split(' · ')[0] : '—'
      if (!review.result && (!departmentChange || review.before === review.after)) {
        review.result = { action: '无需调整', operator: '系统', at: now, note: '旧版关联已取消' }
        delete review.reauthorization
      }
    }
  }

  function snapshot(v: TerminalVehicle): TerminalVehicle {
    if (v.callSign && !('plateNumber' in v)) return v
    changed = true
    return { id: v.id, callSign: assign(v), vehicleType: v.vehicleType, department: v.department }
  }
  function clean(permit: TerminalPermit, active: boolean) {
    permit.vehicle = snapshot(permit.vehicle)
    if ('scope' in permit || 'drivers' in permit) {
      // 不得将原先限制具体人员的准入自动扩大到整车。
      if (active && 'scope' in permit && permit.scope === 'drivers' && !permit.revoked &&
          (badgePermitEnd(permit) ?? Infinity) > now) {
        permit.revoked = { operator: '系统', at: now, reason: '旧版限定授权已停用，请重新授权' }
      }
      Reflect.deleteProperty(permit, 'scope')
      Reflect.deleteProperty(permit, 'drivers')
      changed = true
    }
  }
  for (const permit of state.terminals?.permits ?? []) clean(permit, true)
  for (const log of state.terminals?.logs ?? []) {
    if (log.vehicle) log.vehicle = snapshot(log.vehicle)
    for (const item of [log.before, log.after]) if (item && 'vehicle' in item) clean(item, false)
  }
  for (const role of state.roles?.records ?? []) {
    if (!role.grants.includes('airport-number-maintain')) continue
    role.grants = role.grants.filter(key => key !== 'airport-number-maintain')
    changed = true
  }
  return changed
}
