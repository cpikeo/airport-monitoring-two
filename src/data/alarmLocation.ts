import type { AlarmRecord, TargetKind } from '@/types'
import { classifyAlarmZone, isInsideZone, runwayRestrictedArea } from './airportZones.ts'
import { vicinityModel, vicinityPoint } from './airportVicinity.ts'

type Point = AlarmRecord['coordinates']
export const isAerial = (kind: TargetKind) => kind === '无人机' || kind === '鸟群'

// 与 A 区内侧及两端封口共用截面，沿长边加密后再投影。跑道是缓冲区的内洞。
const inner = vicinityModel[0].sections.filter(([, width]) => width > 0)
function bufferSide(sign: number) {
  const points: Point[] = []
  for (let i = 1; i < inner.length; i++) {
    const [x, y] = inner[i - 1], [endX, endY] = inner[i]
    const steps = Math.ceil((endX - x) / 150)
    for (let j = 0; j < steps; j++) {
      points.push(vicinityPoint(x + (endX - x) * j / steps, sign * (y + (endY - y) * j / steps)))
    }
  }
  const [x, y] = inner[inner.length - 1]
  points.push(vicinityPoint(x, sign * y))
  return points
}
export const airBuffer = [...bufferSide(1), ...bufferSide(-1).reverse()]
airBuffer.push(airBuffer[0])

export function targetZone(type: TargetKind, coordinates: Point): AlarmRecord['zone'] | undefined {
  if (!isAerial(type)) return classifyAlarmZone(coordinates)
  if (isInsideZone(coordinates, runwayRestrictedArea)) return '跑道禁区'
  if (isInsideZone(coordinates, airBuffer)) return '缓冲区'
}

export function alarmAtPosition(target: Omit<AlarmRecord, 'zone' | 'severity' | 'summary'>): AlarmRecord | undefined {
  const zone = targetZone(target.type, target.coordinates)
  if (!zone) return
  return {
    ...target,
    zone,
    severity: zone === '跑道禁区' ? '严重' : '一般',
    summary: `${target.type}进入${zone}`,
  }
}

// 先按监测对象分屏，再为低空旧记录重算缓冲区，保留原始归档。
export function dashboardAlarms(records: readonly AlarmRecord[], air: boolean) {
  const result: AlarmRecord[] = []
  for (const record of records) {
    if (isAerial(record.type) !== air) continue
    if (!air) {
      result.push(record)
      continue
    }
    const zone = targetZone(record.type, record.coordinates)
    if (!zone) continue
    result.push(zone === record.zone ? record : {
      ...record, zone, summary: record.type + '进入' + zone, severity: zone === '跑道禁区' ? '严重' : '一般',
    })
  }
  return result
}
