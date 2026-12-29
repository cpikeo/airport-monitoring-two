import type { SpatialRule, triggerLabels } from '@/data/admissionSpatial'
import type { PlanReference } from '@/services/admissionPlans'

export type Severity = '严重' | '一般'
export type AlarmZone = '围界区' | '跑道禁区'
export type AlarmStatus = '已处置' | '未处置' | '误报'
export type AlarmReviewAction = { type: 'false-alarm' | 'resolve'; reason?: string; note?: string }
export type AlarmAuthorizationAction =
  | { type: 'authorize'; minutes: number }
  | { type: 'authorize-plan'; planId: string; versionId: string }
export type AlarmAction = AlarmAuthorizationAction | AlarmReviewAction
export interface AlarmAuthorizationOptions {
  temporary: boolean
  plans?: readonly Pick<PlanReference, 'id' | 'versionId' | 'name'>[]
}
export type TargetKind = '人员' | '车辆' | '无人机' | '鸟群'
export type VehicleType = '消防' | '场务' | '灯光' | '临时'

export interface AlarmTrackSample {
  coordinates: [number, number]
  at?: number
  speed?: number
  altitude?: number
  heading?: number
  breakBefore?: boolean
}

export interface AlarmRiskChange {
  at?: number
  coordinates: [number, number]
  severity: Severity
  zone: AlarmZone | '缓冲区'
}

export interface AlarmDisposition {
  operator: string
  at: number
  reason?: string
  note?: string
  action?: AlarmReviewAction['type']
  previousStatus?: AlarmStatus
}

interface PersonIdentity {
  badgeNumber?: string
  name?: string | null
}

interface VehicleIdentity {
  terminalNumber?: string
  callSign?: string | null
  vehicleType?: VehicleType
}

export interface ActiveAdmission {
  id: string
  areas: string
  scheme: string
  rule: string
  period: string
  operator: string
  plan?: PlanReference
  rules?: SpatialRule[]
}

export interface AlarmRuleContext {
  trigger: keyof typeof triggerLabels
  authorizationId?: string
  plan?: PlanReference
  rules: SpatialRule[]
  rule?: SpatialRule
  distance?: number
  position: [number, number]
  quality: 'valid' | 'invalid'
  recoveredAt?: number
}

interface AuthorizedTargetBase {
  id: string
  coordinates: [number, number]
  trajectory?: [number, number][]
  admissions?: ActiveAdmission[]
  department?: string
  snapshotUrl?: string
  cameraStreamUrl?: string
}

export type AuthorizedTarget = AuthorizedTargetBase & ((PersonIdentity & {
  type: '人员'
  employeeId?: string
  phone?: string
  position?: string
}) | (VehicleIdentity & {
  type: '车辆'
}))

export interface AlarmRecord extends PersonIdentity, VehicleIdentity {
  phone?: string
  department?: string
  detection?: 'station' | 'device'
  id: string
  date?: string
  time: string
  type: TargetKind
  zone: AlarmZone | '缓冲区'
  summary: string
  severity: Severity
  status: AlarmStatus
  disposition?: AlarmDisposition
  trackSamples?: AlarmTrackSample[]
  riskHistory?: AlarmRiskChange[]
  highestSeverity?: Severity
  targetName?: string
  snapshotUrl?: string
  cameraStreamUrl?: string
  coordinates: [number, number]
  trajectory?: [number, number][]
  speed: number
  heading: number
  confidence: number
  source: string
  advice: string
  ruleContext?: AlarmRuleContext
  calendarContext?: {
    date: string
    version?: string
    condition: '节假日' | '非节假日' | '日历缺失'
  }
  vehicleContext?: {
    bound: boolean; vehicleId?: string; department?: string
    admission: '未准入' | '无法判定'
  }
}

export interface MapTarget {
  id: string
  name: string
  kind: TargetKind
  coordinates: [number, number]
  severity: Severity
  label: string
  status: string
}

export interface LayerState {
  zone: boolean
  buffer: boolean
  runway: boolean
}

