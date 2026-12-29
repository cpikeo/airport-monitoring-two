import test from 'node:test'
import assert from 'node:assert/strict'
import { migrateVehicles } from '../src/services/vehicleMigration.ts'

test('车辆升级保留原绑定，按类型分配唯一呼号，历史快照不再含个人信息', () => {
  const old = { id: 'CAR-001', vehicleType: '场务', department: '场务部', identifierType: '民用车牌',
    identifier: '云M·CS001', owner: { name: '某甲' }, drivers: [{ name: '某乙' }], name: '旧名称' }
  const device = { number: 'T001', vehicleId: old.id }
  const snapshot = { ...old, plateNumber: old.identifier, driver: '某乙' }
  const data = {
    vehicles: {
      records: [old, { ...old, id: 'other', identifierType: '机场车辆编号', identifier: 'BS-JC-001' }],
      logs: [{ vehicleId: old.id, action: '编辑车辆', detail: old.identifier + ' · 某甲' }],
      reviews: [{ cause: '车辆产权或所属部门变更', before: '甲部 · 某甲', after: '乙部 · 某乙', identifier: old.identifier }]
    },
    terminals: { records: [device], permits: [], logs: [{ vehicle: snapshot, before: { vehicle: snapshot } }] }
  }
  assert.equal(migrateVehicles(data), true)
  assert.equal(migrateVehicles(data), false)
  const [first, second] = data.vehicles.records
  assert.equal(first.id, device.vehicleId)
  assert.equal(first.callSign, '场务01')
  assert.equal(first.plateNumber, old.identifier)
  assert.notEqual(second.callSign, first.callSign)
  assert.equal(second.plateNumber, '')
  assert.equal(data.vehicles.reviews[0].result, undefined)
  assert.equal(data.terminals.logs[0].before.vehicle.callSign, first.callSign)
  assert.doesNotMatch(JSON.stringify(data), /某甲|某乙|旧名称|BS-JC-|drivers|owner/)
  assert.doesNotMatch(JSON.stringify(data.terminals), /云M/)
})

test('旧版人员限定授权不扩展为整车准入，已过期和原车辆授权状态保持不变', () => {
  const vehicle = { id: 'CAR-012', vehicleType: '灯光', department: '灯光保障部' }
  const permit = { vehicle, scope: 'drivers', drivers: [{ name: '某乙' }], rule: { scheme: 'temporary', hours: 1 }, grantedAt: 3600000 }
  const permits = [{ ...permit }, { ...permit, grantedAt: 0 }, { ...permit, scope: 'vehicle' }]
  const data = { terminals: { records: [], permits, logs: [] } }
  assert.equal(migrateVehicles(data, 4000000), true)
  assert.equal(permits[0].revoked.at, 4000000)
  assert.equal(permits[1].revoked, undefined)
  assert.equal(permits[2].revoked, undefined)
  assert.equal(permits[0].vehicle.callSign, '灯光01')
  assert.doesNotMatch(JSON.stringify(data), /drivers|某乙|scope/)
  assert.equal(migrateVehicles(data, 4000001), false)
})
