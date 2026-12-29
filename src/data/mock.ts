import type { AlarmRecord, TargetKind } from '@/types'
import { formatAlarmTimestamp } from './alarmManagement.ts'
import { alarmAtPosition } from './alarmLocation.ts'
import { vicinityPoint } from './airportVicinity.ts'

export const AIRPORT_CENTER: [number, number] = [99.16833, 25.05333]

const alarmSamples: Omit<AlarmRecord, 'zone' | 'severity' | 'summary'>[] = [
  { id: 'A2026112301426', time: '14:26:11', type: '无人机', status: '未处置', coordinates: vicinityPoint(1580, -158), speed: 12.6, heading: 237, confidence: 98.7, source: '5G-A通感基站 BS-09', advice: '通知机场值班人员核实空域目标。' },
  { id: 'A2026112301420', time: '14:20:37', type: '人员', status: '未处置', badgeNumber: 'BS-EMP-027', coordinates: [99.1682, 25.0560], speed: 1.4, heading: 18, confidence: 96.2, detection: 'device', source: '定位工牌 BS-EMP-027', advice: '立即通知机场值班和空管部门，调度巡逻人员核查。' },
  { id: 'A2026112301415', time: '14:15:03', type: '车辆', status: '未处置', terminalNumber: 'VEH-012', callSign: '灯光01', coordinates: [99.1651, 25.0450], speed: 23.8, heading: 12, confidence: 99.1, detection: 'device', source: '车载定位终端 VEH-012', advice: '联系值班人员核实车辆通行权限。' },
  { id: 'A2026112301408', time: '14:08:49', type: '鸟群', status: '未处置', coordinates: vicinityPoint(385, 15), speed: 9.7, heading: 155, confidence: 92.6, source: '低空监视雷达 RAD-06', advice: '通知机场值班和空管部门核实跑道附近鸟情。' },
  { id: 'A2026112301343', time: '13:43:16', type: '无人机', status: '已处置', coordinates: [99.1680, 25.0550], speed: 8.2, heading: 271, confidence: 91.4, source: '5G-A通感基站 BS-11', advice: '归档本次告警与处置记录。' },
]

const extraTargets: [TargetKind, number, number, string, number, number][] = [
  // 沿跑道方向与横向的米制坐标，基站目标不关联定位设备。
  ['人员', -1260, -115, 'BS-02', 1.2, 74],
  ['人员', 405, -275, 'BS-07', 1.6, 206],
  ['车辆', -435, 12, 'BS-04', 6.4, 16],
  ['车辆', 1130, 52, 'BS-09', 4.7, 192],
  ['无人机', -1820, -98, 'BS-01', 9.5, 38],
  ['鸟群', -955, 232, 'BS-03', 8.3, 116],
]
for (const [type, x, y, station, speed, heading] of extraTargets) {
  alarmSamples.push({
    id: 'sensing-' + station, time: '', type, status: '未处置', detection: 'station',
    coordinates: vicinityPoint(x, y), speed, heading, confidence: 95.6,
    source: '5G-A通感基站 ' + station, advice: '请核实目标位置与活动方向。',
  })
}

const archiveSamples: { time: string; type: TargetKind }[] = [
  { time: '13:36:05', type: '车辆' },
  { time: '13:22:47', type: '鸟群' },
  { time: '13:09:52', type: '人员' },
  { time: '12:56:32', type: '无人机' },
  { time: '12:41:18', type: '车辆' },
  { time: '12:24:03', type: '人员' },
  { time: '12:15:26', type: '鸟群' },
]

export function createDemoAlarms(startedAt: number) {
  function relativeTime(secondsAgo: number) {
    const dateTime = formatAlarmTimestamp(startedAt - secondsAgo * 1000)
    return { date: dateTime.slice(0, 10), time: dateTime.slice(11, 19) }
  }

  const day = formatAlarmTimestamp(startedAt).slice(0, 10)
  const midnight = Date.parse(day + 'T00:00:00+08:00')
  const initial = alarmSamples
    .map((sample, index) => alarmAtPosition({ ...sample, id: sample.id + '-' + day,
      ...relativeTime(Math.min(15 + index * 25, (startedAt - midnight) / 1000)) }))
    .filter(alarm => alarm !== undefined)
  const archived = archiveSamples.flatMap(({ time, type }, index): AlarmRecord[] => {
    const sample = initial.find(alarm => alarm.type === type)
    if (!sample) return []
    return [{ ...sample, id: `A20261123-${time.replace(/:/g, '')}`, ...relativeTime(150 + index * 60), status: '已处置' }]
  })
  // 固定时刻和编号，跨页面读取同一批已发生事件，排除尚未到达的时段。
  for (let i = 0; i < 48; i++) {
    const at = midnight + ((i - 24) * 60 + (i * 17 + 8) % 53) * 60_000
    if (at + 300_000 > startedAt || (i % 24 < 5 && i % 2 === 0)) continue
    const type = i % 3 === 1 ? '无人机' : '鸟群'
    const record = alarmAtPosition({
      id: 'low-air-' + at, type, ...relativeTime((startedAt - at) / 1000),
      coordinates: vicinityPoint(i % 4 === 0 ? 720 : (i * 457) % 3700 - 1850, i % 4 === 0 ? 14 : i % 2 ? -170 : 225),
      speed: type === '鸟群' ? 7.6 : 11.2, heading: (i * 71) % 360, confidence: 93 + i % 7,
      source: '5G-A通感基站 BS-' + String(i % 10 + 1).padStart(2, '0'),
      status: i % 9 === 0 ? '误报' : '已处置', advice: '已完成现场核查。',
    })
    if (record) archived.push(record)
  }
  return { initial, archived }
}
