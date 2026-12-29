import type { SpatialRule } from '@/data/admissionSpatial'
import { spatialRuleError } from '@/data/admissionSpatial'
import { badgeLocalDay, badgePermitEnd, badgePermitStatus, badgeRuleError, type AdmissionPermit, type NewBadgePermitRule } from './badgeAuthorization'
import { AUTHORIZATION_HOUR_MS } from './deviceRegistry'

export const planCategories = ['人员', '车辆', '通用'] as const
export type PlanCategory = typeof planCategories[number]
export type SubjectKind = Exclude<PlanCategory, '通用'>
export type PlanTime = Exclude<NewBadgePermitRule, { scheme: 'temporary' }>

export interface PlanDraft {
  name: string
  category: PlanCategory
  purpose: string
  note: string
  time: PlanTime
  rules: SpatialRule[]
}

export interface PlanVersion extends PlanDraft {
  id: string
  version: number
  publishedAt: number
  publisher: string
}

export interface AdmissionPlan {
  id: string
  code: string
  status: '草稿' | '已发布' | '停用'
  createdAt: number
  createdBy: string
  updatedAt: number
  updatedBy: string
  draft?: PlanDraft
  versions: PlanVersion[]
  deletedAt?: number
}

export interface PlanLog {
  id: string
  action: string
  subject: string
  operator: string
  at: number
  detail: string
}

export interface PlanState { plans: AdmissionPlan[]; logs: PlanLog[]; examplesAdded?: boolean }
export interface PlanReference { id: string; versionId: string; version: number; name: string; code: string }
export interface AdmissionPolicy {
  mode: 'scheme' | 'temporary'
  plan?: PlanReference
  rules: SpatialRule[]
  sync: '待同步' | '成功' | '异常'
  syncedAt?: number
  syncError?: string
  revokedSyncedAt?: number
  revokeSyncError?: string
}

export type AdmissionPolicyInput =
  | { mode: 'scheme'; planId: string; versionId: string }
  | { mode: 'temporary'; planId?: string; versionId?: string; rules?: SpatialRule[] }

export const currentPlanVersion = (plan: AdmissionPlan) => plan.versions.at(-1)
export const versionLabel = (version: number) => 'V' + version + '.0'
export const categoryApplies = (category: PlanCategory, kind: SubjectKind) => category === '通用' || category === kind
export const clonePlanData = <T>(data: T): T => JSON.parse(JSON.stringify(data)) as T

export function planError(draft: PlanDraft) {
  if (!draft.name.trim() || draft.name.trim().length > 128) return '请输入 1 至 128 个字符的方案名称。'
  if (!planCategories.includes(draft.category)) return '请选择方案分类。'
  const timeError = badgeRuleError(draft.time)
  if (timeError) return timeError
  if (!draft.rules.length) return '请至少配置一项空间规则。'
  return draft.rules.map(spatialRuleError).find(Boolean) ?? ''
}

export const policyLabel = (permit: AdmissionPermit) => permit.policy?.mode === 'scheme' ? '方案授权'
  : permit.rule.scheme === 'temporary' ? '临时授权' : '时段授权'

export function displayedPermit<T extends AdmissionPermit>(permits: readonly T[], now: number) {
  return permits.find(permit => badgePermitStatus(permit, now) === '有效期内') ??
    permits.find(permit => !permit.revoked && (badgePermitEnd(permit) ?? Infinity) > now) ?? permits[0]
}

function dayStart(time: number) { return Date.parse(badgeLocalDay(time) + 'T00:00:00+08:00') }
function clockOffset(clock: string) {
  const [hours, minutes] = clock.split(':').map(Number)
  return (hours + minutes / 60) * AUTHORIZATION_HOUR_MS
}

// 固定北京时间下，两套每日时段的相交情况每天一致。只需检查共同期限的首日及次日。
export function permitsOverlap(a: AdmissionPermit, b: AdmissionPermit, earliest = 0) {
  const startOf = (permit: AdmissionPermit) => Math.max(permit.grantedAt, permit.policy?.syncedAt ?? 0,
    permit.rule.scheme === 'dated' ? Date.parse(permit.rule.startDate + 'T00:00:00+08:00') : 0)
  const start = Math.max(startOf(a), startOf(b), earliest)
  const end = Math.min(badgePermitEnd(a) ?? Infinity, badgePermitEnd(b) ?? Infinity)
  if (start >= end) return false
  const midnight = dayStart(start)
  return [midnight, midnight + 24 * AUTHORIZATION_HOUR_MS].some(day => {
    const starts = [a, b].map(permit => permit.rule.scheme === 'temporary' ? start : day + clockOffset(permit.rule.dailyStart))
    const ends = [a, b].map(permit => permit.rule.scheme === 'temporary' ? end : day + clockOffset(permit.rule.dailyEnd))
    return Math.max(start, ...starts) < Math.min(end, ...ends)
  })
}

export function permitConflict(candidate: AdmissionPermit, permits: readonly AdmissionPermit[], now: number) {
  for (const permit of permits) {
    if (permit.revoked || (badgePermitEnd(permit) ?? Infinity) <= now) continue
    const left = candidate.policy?.plan
    const right = permit.policy?.plan
    if (candidate.policy?.mode === 'scheme' && permit.policy?.mode === 'scheme' && left?.versionId === right?.versionId) {
      return '该设备已有相同版本的方案授权。'
    }
    if (permitsOverlap(candidate, permit, now)) {
      return '所选时段与现有授权重叠，请复核并撤销冲突授权后再提交。'
    }
  }
  return ''
}
