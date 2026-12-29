import type { AlarmStatistics } from '@/data/alarmStatistics'
import type { AlarmRecord } from '@/types'

export interface MonitoringApi {
  getOverview(): Promise<AlarmStatistics>
  getAlarms(): Promise<AlarmRecord[]>
  acknowledgeAlarm(id: string): Promise<{ success: boolean; id: string }>
}

