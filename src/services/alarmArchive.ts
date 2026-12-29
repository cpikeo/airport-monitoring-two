import type { AlarmRecord } from '@/types'
import { vehicleState } from './vehicleRegistry'
import { alarmKinds } from '@/data/alarmManagement'

export interface PendingAlarmEntry {
  source: string
  record: AlarmRecord
  state: 'live' | 'closed' | 'authorized'
}

function isAlarmRecord(value: unknown): value is AlarmRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<AlarmRecord>
  return typeof record.id === 'string' && typeof record.time === 'string' &&
    (record.date === undefined || typeof record.date === 'string') &&
    Boolean(record.type && alarmKinds.includes(record.type)) &&
    Array.isArray(record.coordinates) && record.coordinates.length === 2 && record.coordinates.every(Number.isFinite)
}

function migrateIdentity(record: AlarmRecord) {
  if (record.type !== '车辆' || !('plateNumber' in record || 'driver' in record)) return record
  const context = record.vehicleContext
  const vehicles = vehicleState().records
  const vehicle = context?.vehicleId ? vehicles.find(v => v.id === context.vehicleId)
    : vehicles.find(v => v.plateNumber && 'plateNumber' in record && v.plateNumber === record.plateNumber)
  record.callSign = vehicle?.callSign ?? null
  Reflect.deleteProperty(record, 'plateNumber')
  Reflect.deleteProperty(record, 'driver')
  if (context) {
    Reflect.deleteProperty(context, 'owner')
    Reflect.deleteProperty(context, 'drivers')
  }
  return record
}

function isArchivedAlarm(record: unknown): record is AlarmRecord {
  return isAlarmRecord(record) && (record.status === '已处置' || record.status === '误报') &&
    typeof record.disposition?.operator === 'string' && Number.isFinite(record.disposition.at)
}

// 本地保留历史归档和轨迹，处置结果以服务端返回值为准。
export function createAlarmArchive(account: string) {
  const key = `baoshan-airport-alarm-history-v1:${encodeURIComponent(account)}`
  const pendingPrefix = key + ':pending:'
  const demoStartKey = key + ':demo-start'

  function read(): AlarmRecord[] {
    try {
      const records: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(records) ? records.filter(isArchivedAlarm).map(migrateIdentity) : []
    } catch {
      return []
    }
  }

  function merge(incoming: AlarmRecord[]) {
    const records = new Map(read().map(item => [item.id, item]))
    for (const item of incoming) {
      const local = records.get(item.id)
      if (local?.ruleContext?.recoveredAt && local.disposition?.at === item.disposition?.at) continue
      records.set(item.id, item)
    }
    const merged = [...records.values()]
    if (incoming.length) {
      try { localStorage.setItem(key, JSON.stringify(merged)) }
      catch { /* 存储空间不足时仍使用本次同步的数据。 */ }
    }
    return merged
  }

  function recover(id: string, at: number, latest: AlarmRecord) {
    const records = read()
    const stored = records.find(record => record.id === id)
    if (!stored?.ruleContext || stored.ruleContext.recoveredAt !== undefined) return
    const recovered = { ...stored, trajectory: latest.trajectory, trackSamples: latest.trackSamples,
      ruleContext: { ...stored.ruleContext, recoveredAt: at } }
    try { localStorage.setItem(key, JSON.stringify(records.map(record => record.id === id ? recovered : record))) }
    catch { /* 无法写入时保留原告警记录。 */ }
  }

  function demoStartedAt(now: number) {
    try {
      const value = Number(localStorage.getItem(demoStartKey))
      if (value > 0 && Number.isFinite(value) && value <= now &&
        Math.floor((value + 28_800_000) / 86_400_000) === Math.floor((now + 28_800_000) / 86_400_000)) return value
      localStorage.setItem(demoStartKey, String(now))
    } catch { /* 存储不可用时使用当前演示会话的起始时间。 */ }
    return now
  }

  function readPending(): PendingAlarmEntry[] {
    const entries: PendingAlarmEntry[] = []
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const item = localStorage.key(index)
        if (!item?.startsWith(pendingPrefix)) continue
        const entry = readPendingEntry(item)
        if (entry) entries.push(entry)
      }
    } catch { /* 保留已成功读取的告警。 */ }
    return entries
  }

  function readPendingEntry(item: string): PendingAlarmEntry | undefined {
    try {
      const value: PendingAlarmEntry | null = JSON.parse(localStorage.getItem(item) ?? 'null')
      if (value && typeof value.source === 'string' && isAlarmRecord(value.record) &&
        value.record.status === '未处置' && ['live', 'closed', 'authorized'].includes(value.state)) return { ...value, record: migrateIdentity(value.record) }
    } catch { /* 损坏的记录不会影响其他告警。 */ }
  }

  function savePending(entry: PendingAlarmEntry) {
    const item = pendingPrefix + entry.record.id
    try {
      const previous = readPendingEntry(item)
      // 同一告警的终止状态优先，避免旧页面重新上报已经处理的记录。
      if (previous?.state === 'authorized' || (previous?.state === 'closed' && entry.state === 'live')) return previous
      localStorage.setItem(item, JSON.stringify(entry))
    } catch { /* 当前会话继续保有本次观测。 */ }
    return entry
  }

  return { key, pendingPrefix, read, merge, recover, demoStartedAt, readPending, readPendingEntry, savePending }
}
