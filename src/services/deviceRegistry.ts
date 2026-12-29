export const AUTHORIZATION_HOUR_MS = 3_600_000
export const temporaryMinutes = Array.from({ length: 12 }, (_, i) => (i + 1) * 5)

// 历史授权以小时存储，沿用存储格式，选择和显示统一用分钟。
export const durationLabel = (hours: number) => hours > 1 && Number.isInteger(hours)
  ? hours + ' 小时' : Math.round(hours * 60) + ' 分钟'

export interface DeviceAuthorization {
  startsAt: number
  endsAt: number
  operator: string
}

interface DeviceBasics {
  number: string
  label: string
  model: string
  note: string
}

export interface ManagedDevice extends DeviceBasics {
  enabled: boolean
  personId?: string
  vehicleId?: string
  authorization?: DeviceAuthorization
}

const airportClock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export function formatAuthorizationPeriod(permit: Pick<DeviceAuthorization, 'startsAt' | 'endsAt'>) {
  return `${airportClock.format(permit.startsAt)} – ${airportClock.format(permit.endsAt)}`
}
