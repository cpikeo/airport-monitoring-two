import test from 'node:test'
import assert from 'node:assert/strict'
import { vicinityPoint, vicinityModel, referenceHeight, airportElevation } from '../src/data/airportVicinity.ts'
import { flights, flightSample } from '../src/data/airTraffic.ts'
import { targetZone, alarmAtPosition, dashboardAlarms, airBuffer } from '../src/data/alarmLocation.ts'
import { runwayRestrictedArea, isInsideZone } from '../src/data/airportZones.ts'

test('低空缓冲区扣除跑道，地面继续按围界判定', () => {
  for (const p of runwayRestrictedArea) {
    assert.ok(isInsideZone(p, airBuffer))
    assert.equal(targetZone('鸟群', p), '跑道禁区')
  }
  for (const sign of [-1, 1]) {
    const buffer = vicinityPoint(sign * 2600, 110)
    assert.equal(targetZone('人员', buffer), undefined)
    assert.equal(targetZone('无人机', buffer), '缓冲区')
    assert.equal(targetZone('鸟群', vicinityPoint(sign * 3061, 0)), undefined)
    assert.equal(targetZone('无人机', vicinityPoint(0, sign * 377)), '缓冲区')
    assert.equal(targetZone('无人机', vicinityPoint(0, sign * 378)), undefined)
  }
  const records = ['鸟群', '人员', '车辆', '无人机'].map((type, index) =>
    alarmAtPosition({ type, coordinates: vicinityPoint(index === 3 ? 1900 : 0, 0) }))
  assert.deepEqual(dashboardAlarms(records, true).map(a => [a.type, a.zone, a.severity]),
    [['鸟群', '跑道禁区', '严重'], ['无人机', '缓冲区', '一般']])
  assert.deepEqual(dashboardAlarms(records, false), [records[1], records[2]])
})

test('六条模拟航迹全程处于指定分区且不触发告警', () => {
  for (const zone of vicinityModel) {
    const targets = flights.filter(f => f.zone === zone.id)
    assert.deepEqual(targets.map(f => f.type).sort(), ['无人机', '鸟群'])
    for (const f of targets) {
      for (let t = 0; t <= Math.abs(f.period); t++) {
        const { x, y } = flightSample(f, t)
        const i = zone.sections.findIndex(row => row[0] > x)
        assert.ok(i > 0)
        const a = zone.sections[i - 1], b = zone.sections[i]
        const distance = j => a[j] + (b[j] - a[j]) * (x - a[0]) / (b[0] - a[0])
        assert.ok(Math.abs(y) > distance(1) && Math.abs(y) < distance(2))
        assert.equal(alarmAtPosition({ type: f.type, coordinates: vicinityPoint(x, y) }), undefined)
      }
    }
  }
})

test('高地按地形估算，缺少高程时按分区基准高度', () => {
  assert.deepEqual(vicinityModel.map(z => referenceHeight(z, airportElevation + 160)), [75, 175, 190])
  assert.deepEqual(vicinityModel.map(z => referenceHeight(z, null)), [75, 120, 150])
})
