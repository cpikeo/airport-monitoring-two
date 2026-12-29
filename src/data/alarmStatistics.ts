import { alarmKinds, formatAlarmTimestamp, triggerTimestamp } from './alarmManagement.ts'
import type { AlarmRecord, TargetKind } from '@/types'

const hourMs = 3_600_000
const dayMs = 24 * hourMs
const monthDays = 30
const hoursPerBucket = 4
const bucketCount = 24 / hoursPerBucket

function emptyCounts() {
  return { total: 0, pending: 0, resolved: 0, falseAlarms: 0 }
}

function countByType<T>(create: () => T) {
  return Object.fromEntries(alarmKinds.map(kind => [kind, create()])) as Record<TargetKind, T>
}

export function summarizeAlarms(records: readonly AlarmRecord[], now: number) {
  const date = formatAlarmTimestamp(now).slice(0, 10)
  const todayStart = Date.parse(date + 'T00:00:00+08:00')
  const total = emptyCounts()
  const byType = countByType(emptyCounts)
  const todayAlarms: AlarmRecord[] = []
  const historyByDate = new Map<string, { total: number; types: Record<TargetKind, number> }>()
  const recentStart = now - dayMs
  const recent = Array.from({ length: bucketCount }, (_, index) => ({
    label: index === bucketCount - 1 ? '当前' : formatAlarmTimestamp(recentStart + (index + 1) * hoursPerBucket * hourMs).slice(11, 16),
    count: 0,
  }))

  for (const alarm of new Map(records.map(record => [record.id, record])).values()) {
    const at = triggerTimestamp(alarm)
    if (at === undefined || at > now) continue
    if (at >= recentStart) {
      const index = Math.min(bucketCount - 1, Math.floor((at - recentStart) / (hoursPerBucket * hourMs)))
      recent[index].count++
    }
    if (!alarm.date || at < todayStart - (monthDays - 1) * dayMs) continue
    const daily = historyByDate.get(alarm.date) ?? { total: 0, types: countByType(() => 0) }
    daily.total++
    daily.types[alarm.type]++
    historyByDate.set(alarm.date, daily)
    if (alarm.date !== date) continue
    todayAlarms.push(alarm)
    const state = alarm.status === '已处置' ? 'resolved' : alarm.status === '误报' ? 'falseAlarms' : 'pending'
    total.total++
    total[state]++
    byType[alarm.type].total++
    byType[alarm.type][state]++
  }

  const days = Array.from({ length: monthDays }, (_, index) => formatAlarmTimestamp(todayStart - (monthDays - 1 - index) * dayMs).slice(0, 10))
  const monthly = {
    days,
    totals: days.map(day => historyByDate.get(day)?.total ?? 0),
    byType: countByType(() => Array<number>(monthDays).fill(0)),
  }
  for (const kind of alarmKinds) {
    monthly.byType[kind] = days.map(day => historyByDate.get(day)?.types[kind] ?? 0)
  }
  return { todayAlarms, total, byType, monthly, recent, yesterdayTotal: historyByDate.get(days[monthDays - 2])?.total ?? 0 }
}

export type AlarmStatistics = ReturnType<typeof summarizeAlarms>
