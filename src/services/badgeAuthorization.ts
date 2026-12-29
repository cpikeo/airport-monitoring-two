import type { AlarmZone } from '@/types'
import { AUTHORIZATION_HOUR_MS, temporaryMinutes, durationLabel } from './deviceRegistry.ts'
import type { AdmissionPolicy } from './admissionPlans'

export const badgeZones: AlarmZone[] = ['围界区', '跑道禁区']
export const badgeZoneLabel = (zone: AlarmZone | '全部管制区') => zone === '跑道禁区' ? '跑道管制区' : zone
export const badgePermitZoneLabel = (permit: AdmissionPermit) =>
  permit.zones ? permit.zones.map(badgeZoneLabel).join('、') : badgeZoneLabel(permit.zone)
export const permitCoversZone = (permit: AdmissionPermit, zone: AlarmZone) =>
  permit.zones ? permit.zones.includes(zone) : permit.zone === zone || permit.zone === '全部管制区'

export function selectedAdmissionZones(selection: AlarmZone | readonly AlarmZone[]) {
  const selected = typeof selection === 'string' ? [selection] : selection
  if (selected.length && selected.every(zone => badgeZones.includes(zone))) return badgeZones.filter(zone => selected.includes(zone))
}

export type HolidayKind = '节假日' | '补班'
export interface HolidayCalendar {
  years: number[]
  dates: Record<string, HolidayKind>
  versions?: Record<number, string>
}

type ScheduledWindow = { dailyStart: string; dailyEnd: string; skipHolidays?: boolean }
export type BadgePermitRule =
  | { scheme: 'temporary'; hours: number }
  | ({ scheme: 'dated'; startDate: string; endDate: string } & ScheduledWindow)
  | ({ scheme: 'recurring' } & ScheduledWindow)
export type NewBadgePermitRule = BadgePermitRule & { skipHolidays?: never }

export type AdmissionPermit = {
  id: string
  rule: BadgePermitRule
  grantedAt: number
  operator: string
  note: string
  policy?: AdmissionPolicy
  revoked?: { at: number; operator: string; reason: string }
  expiredLogged?: boolean
} & (
  | { zones: readonly AlarmZone[]; zone?: never }
  | { zone: AlarmZone | '全部管制区'; zones?: never }
)

export interface BadgeContact {
  name: string
  phone: string
}

export type BadgePermit = AdmissionPermit & {
  badgeNumber: string
  person?: { id: string; name: string; department: string; phone?: string; temporary?: boolean }
  temporaryPerson?: BadgeContact
}

export const badgeSchemeLabels = {
  dated: '指定日期时段授权', recurring: '长期时段授权', temporary: '临时授权',
}
const airportDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })
export const badgeLocalDay = (now: number) => airportDay.format(now)

function localTime(date: string, time: string) {
  return Date.parse(`${date}T${time}:00+08:00`)
}

export function validBadgeDate(value: string) {
  if (!/^20\d\d-\d{2}-\d{2}$/.test(value)) return false
  const time = localTime(value, '00:00')
  return Number.isFinite(time) && badgeLocalDay(time) === value
}

export function badgeRuleError(rule: NewBadgePermitRule) {
  if (rule.scheme === 'temporary') {
    return temporaryMinutes.some(minutes => rule.hours === minutes / 60)
      ? '' : '请选择 5 至 60 分钟，间隔 5 分钟。'
  }
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/
  const allDay = rule.dailyStart === '00:00' && rule.dailyEnd === '24:00'
  if (!allDay && (!clock.test(rule.dailyStart) || !clock.test(rule.dailyEnd) || rule.dailyStart >= rule.dailyEnd)) {
    return '每日结束时间须晚于当天的开始时间。'
  }
  if (rule.scheme === 'dated' && (!validBadgeDate(rule.startDate) || !validBadgeDate(rule.endDate) || rule.startDate > rule.endDate)) {
    return '请选择有效的起止日期，结束日期须等于或晚于开始日期。'
  }
  return ''
}

export function badgePermitEnd(permit: AdmissionPermit) {
  const rule = permit.rule
  if (rule.scheme === 'temporary') {
    const start = permit.policy ? permit.policy.syncedAt : permit.grantedAt
    return start === undefined ? undefined : start + rule.hours * AUTHORIZATION_HOUR_MS
  }
  if (rule.scheme === 'dated') return localTime(rule.endDate, rule.dailyEnd)
}

export function badgePermitStatus(permit: AdmissionPermit, now: number) {
  if (permit.revoked) return '已撤销'
  const end = badgePermitEnd(permit)
  if (end !== undefined && now >= end) return '已到期'
  if (permit.policy?.sync === '异常') return '配置异常'
  if (permit.policy?.sync === '待同步') return '待生效'
  const effectiveAt = permit.policy?.syncedAt ?? permit.grantedAt
  const rule = permit.rule
  if (rule.scheme === 'temporary') return now >= effectiveAt ? '有效期内' : '待生效'
  const day = badgeLocalDay(now)
  if (rule.scheme === 'dated' && day < rule.startDate) return '待生效'
  const start = Math.max(effectiveAt, localTime(day, rule.dailyStart))
  return now >= start && now < localTime(day, rule.dailyEnd) ? '有效期内' : '待生效'
}

export function badgePermitWindow(permit: AdmissionPermit, now: number) {
  if (badgePermitStatus(permit, now) !== '有效期内') return
  const rule = permit.rule
  const effectiveAt = permit.policy?.syncedAt ?? permit.grantedAt
  if (rule.scheme === 'temporary') return { startsAt: effectiveAt, endsAt: effectiveAt + rule.hours * AUTHORIZATION_HOUR_MS }
  const day = badgeLocalDay(now)
  return { startsAt: Math.max(effectiveAt, localTime(day, rule.dailyStart)), endsAt: localTime(day, rule.dailyEnd) }
}

export function describeBadgeRule(rule: BadgePermitRule) {
  if (rule.scheme === 'temporary') return `自确认生效起连续 ${durationLabel(rule.hours)}`
  const daily = `每日 ${rule.dailyStart}–${rule.dailyEnd}`
  return rule.scheme === 'dated' ? `${rule.startDate} 至 ${rule.endDate}，${daily}` : daily
}
