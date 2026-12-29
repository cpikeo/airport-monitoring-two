import test from 'node:test'
import assert from 'node:assert/strict'
import { groundOverview, stationDetected, outsideDetections } from '../src/data/groundMonitoring.ts'
import { controlledPerimeter, classifyAlarmZone } from '../src/data/airportZones.ts'
import { createDemoAlarms } from '../src/data/mock.ts'
import { dashboardAlarms } from '../src/data/alarmLocation.ts'
import { summarizeAlarms } from '../src/data/alarmStatistics.ts'
import { temporaryMinutes, durationLabel } from '../src/services/deviceRegistry.ts'
import { badgePermitEnd, badgePermitStatus, badgeRuleError } from '../src/services/badgeAuthorization.ts'
import { latestRunwayReport } from '../src/runway/domain.ts'
import { airportPlaces, runwayCodePoints } from '../src/data/airportPlaces.ts'

test('大屏按北、中、南显示三处跑道代码，机位与滑行道按方格网图配准', () => {
  assert.equal(runwayCodePoints.length, 3)
  assert.ok(runwayCodePoints.every(point => classifyAlarmZone(point) === '跑道禁区'))
  const lat = name => airportPlaces.find(p => p.name === name).coordinates[1]
  const northToSouth = [lat('跑道北端'), ...runwayCodePoints.map(p => p[1]), lat('跑道南端')]
  assert.ok(northToSouth.every((n,i) => !i || n < northToSouth[i-1]))
  assert.ok(lat('F') > lat('E') && lat('E') > lat('D') && lat('D') > lat('C'))
  const stands = airportPlaces.filter(p => p.kind === 'stand')
  assert.ok(stands.every(p => classifyAlarmZone(p.coordinates) === '围界区'))
  for (const [first, last] of [[101,105], [201,204], [301,308], [309,316]]) {
    for (let i=first; i<last; i++) assert.ok(lat(String(i)) > lat(String(i+1)))
  }
})

test('临时授权仅接受 5 分钟整档，精确到期，旧授权按原期限保留', () => {
  assert.deepEqual(temporaryMinutes, [5,10,15,20,25,30,35,40,45,50,55,60])
  const grantedAt = Date.parse('2026-12-17T23:59:00+08:00')
  for (const minutes of temporaryMinutes) {
    const permit = { grantedAt, rule: { scheme:'temporary', hours:minutes / 60 } }
    const end = grantedAt + minutes * 60000
    assert.equal(badgeRuleError(permit.rule), '')
    assert.equal(durationLabel(permit.rule.hours), minutes + ' 分钟')
    assert.equal(badgePermitEnd(permit), end)
    assert.equal(badgePermitStatus(permit, end - 1), '有效期内')
    assert.equal(badgePermitStatus(permit, end), '已到期')
  }
  for (const minutes of [-5,0,3,6,59,61,65,480])
    assert.ok(badgeRuleError({ scheme:'temporary', hours: minutes / 60 }))
  assert.equal(badgePermitEnd({ grantedAt, rule: { scheme:'temporary', hours:8 } }), grantedAt + 28800000)
})

test('地面概览在四种侧栏组合下完整容纳围界', () => {
  const mercator = ([lng, lat]) => [lng/360,-Math.asinh(Math.tan(lat*Math.PI/180))/(2*Math.PI)]
  for (const left of [0,428]) for (const right of [0,470]) {
    const view = groundOverview(1918, 978, left, right)
    const [x,y] = mercator(view.center)
    const angle = view.bearing * Math.PI / 180
    for (const point of controlledPerimeter) {
      const [mx,my] = mercator(point)
      const scale = 512 * 2 ** view.zoom
      const px = 959 + view.offset[0] + scale*((mx-x)*Math.cos(angle)+(my-y)*Math.sin(angle))
      const py = 489 + view.offset[1] + scale*((my-y)*Math.cos(angle)-(mx-x)*Math.sin(angle))
      assert.ok(px > left+50 && px < 1918-right-60)
      assert.ok(py > 100 && py < 978-200)
    }
  }
})

test('围界外基站目标不产生告警，围界内两类地面目标均包含基站与定位设备', () => {
  for (let i=0; i<100; i++) {
    const outer = outsideDetections(i*4000)
    assert.equal(outer.length, 14)
    assert.ok(outer.every(t=>!classifyAlarmZone(t.coordinates)))
  }
  const { initial } = createDemoAlarms(Date.now())
  for (const kind of ['人员','车辆']) {
    const inside = initial.filter(a=>a.type===kind)
    assert.equal(inside.filter(stationDetected).length, 2)
    assert.ok(inside.some(a=>!stationDetected(a)))
    assert.ok(inside.every(a=>classifyAlarmZone(a.coordinates)===a.zone))
  }
})

test('低空统计按同一份今日记录汇总，每个状态和类别与列表相等', () => {
  const now = Date.parse('2026-12-17T16:35:00+08:00')
  const { initial, archived } = createDemoAlarms(now)
  const stats = summarizeAlarms(dashboardAlarms([...initial,...archived],true),now)
  assert.ok(stats.total.total > 12 && stats.total.pending === 4)
  assert.equal(stats.total.total,stats.todayAlarms.length)
  for (const type of ['无人机','鸟群']) {
    const rows = stats.todayAlarms.filter(a=>a.type===type)
    assert.equal(stats.byType[type].total,rows.length)
    assert.equal(stats.byType[type].pending,rows.filter(a=>a.status==='未处置').length)
  }
  assert.ok(stats.recent.every(segment=>segment.count > 0))
})

test('跑道状况采用最近有效巡检报送，普通作业或被撤回和驳回的记录不可覆盖', () => {
  const job = (at,code) => ({patrol:true, left:at,state:'待退出确认',history:[{action:'exit',at,data:{code}}]})
  const old = { ...job('10:00','6/6/6'), state:'已完成', released:'10:05' }
  const recent = job('11:00','5/5/5')
  assert.equal(latestRunwayReport([]), undefined)
  assert.deepEqual(latestRunwayReport([recent, old]),{code:'5/5/5',at:'11:00'})
  for (const invalid of [{patrol:false},{state:'退出申请已撤回'},{state:'退出申请不同意'},{replacedBy:'other'}])
    assert.equal(latestRunwayReport([old,{...recent,...invalid}]).code,'6/6/6')
})
