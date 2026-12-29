import type { AlarmRecord, AlarmStatus, AlarmTrackSample, TargetKind } from '@/types'

export const alarmKinds: TargetKind[] = ['人员', '车辆', '鸟群', '无人机']
export const alarmStatuses: AlarmStatus[] = ['未处置', '已处置', '误报']
export const falseAlarmReasons = ['目标识别错误', '定位数据异常', '监测设备异常', '区域判定异常', '重复告警', '其他']

export function targetNumber(alarm: AlarmRecord) {
  return (alarm.type === '人员' ? alarm.badgeNumber : alarm.type === '车辆' ? alarm.terminalNumber : '') ?? ''
}

export function targetName(alarm: AlarmRecord) {
  return (alarm.type === '人员' ? alarm.name : alarm.type === '车辆' ? alarm.callSign : alarm.targetName) || '未知目标'
}

export function statusLabel(status: AlarmStatus) {
  return status === '未处置' ? '待处置' : status
}

export function zoneLabel(zone: AlarmRecord['zone']) {
  return zone === '跑道禁区' ? '跑道管制区' : zone
}

export function sourceLabel(alarm: AlarmRecord) {
  return alarm.type === '人员' || alarm.type === '车辆' ? '地面监测系统' : '低空监测系统'
}

const airportTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export function formatAlarmTimestamp(at?: number) {
  return at === undefined || !Number.isFinite(at) ? '' : airportTime.format(at)
}

export function triggerTimestamp(alarm: AlarmRecord) {
  if (!alarm.date) return undefined
  const at = Date.parse(`${alarm.date}T${alarm.time}+08:00`)
  return Number.isFinite(at) ? at : undefined
}

export function compareManagedAlarms(a: AlarmRecord, b: AlarmRecord) {
  return Number(b.status === '未处置') - Number(a.status === '未处置') ||
    Number(b.severity === '严重') - Number(a.severity === '严重') ||
    (triggerTimestamp(b) ?? 0) - (triggerTimestamp(a) ?? 0) || b.time.localeCompare(a.time)
}

export function samplesForAlarm(alarm: AlarmRecord): AlarmTrackSample[] {
  return alarm.trackSamples ?? alarm.trajectory?.map(coordinates => ({ coordinates })) ?? []
}
