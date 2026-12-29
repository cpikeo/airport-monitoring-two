import { computed } from 'vue'
import { spatialConflicts, spatialRuleError } from '@/data/admissionSpatial'
import { exampleAdmissionPlans } from '@/data/exampleAdmissionPlans'
import { airportState, newLocalId, readAirport, writeAirport, type AirportState } from './airportStore'
import type { AuthUser } from './authService'
import { badgePermitEnd, type AdmissionPermit, type NewBadgePermitRule } from './badgeAuthorization'
import {
  categoryApplies, clonePlanData, currentPlanVersion, planError, versionLabel,
  type AdmissionPlan, type AdmissionPolicy, type AdmissionPolicyInput, type PlanDraft, type PlanState, type PlanVersion, type SubjectKind,
} from './admissionPlans'
import { hasPermission } from './systemRoles'

const empty: PlanState = { plans: [], logs: [] }
type Result = { ok: true; id?: string } | { ok: false; reason: string }
const failure = (reason: string): Result => ({ ok: false, reason })
const monitoringUrl = import.meta.env.VITE_ADMISSION_SYNC_URL?.trim()

export function addAdmissionExamples() {
  if (monitoringUrl) return
  const airport = readAirport()
  const state = airport.plans ?? empty
  if (state.examplesAdded) return
  const existingIds = new Set(state.plans.map(plan => plan.id))
  const examples = exampleAdmissionPlans(Date.now()).filter(plan => !existingIds.has(plan.id))
  writeAirport({ ...airport, plans: { ...state, examplesAdded: true, plans: [...state.plans, ...examples] } })
}

export function availablePlans(kind: SubjectKind) {
  return (airportState.value.plans?.plans ?? []).flatMap(plan => {
    const version = currentPlanVersion(plan)
    return !plan.deletedAt && plan.status === '已发布' && version && categoryApplies(version.category, kind) ? [{ plan, version }] : []
  })
}

function reference(plan: AdmissionPlan, version: PlanVersion) {
  return { id: plan.id, code: plan.code, name: version.name, version: version.version, versionId: version.id }
}

function pendingPolicy(policy: Pick<AdmissionPolicy, 'mode' | 'plan' | 'rules'>, at: number): AdmissionPolicy {
  return { ...policy, sync: monitoringUrl ? '待同步' : '成功', syncedAt: monitoringUrl ? undefined : at }
}

export function prepareAdmission(input: AdmissionPolicyInput | undefined, kind: SubjectKind, requestedRule: NewBadgePermitRule, at: number) {
  if (!input) return { rule: requestedRule, policy: undefined }
  const chosen = input.planId ? availablePlans(kind).find(({ plan, version }) => plan.id === input.planId && version.id === input.versionId) : undefined
  if (input.planId && !chosen) return { error: '所选方案版本已更新、停用或不适用，请重新选择。' }
  if (input.mode === 'scheme' && !chosen) return { error: '请选择已发布的适用方案。' }
  if (input.mode === 'temporary' && requestedRule.scheme !== 'temporary') return { error: '请选择临时授权时长。' }
  const rules = clonePlanData(chosen?.version.rules ?? (input.mode === 'temporary' ? input.rules ?? [] : []))
  const error = rules.map(spatialRuleError).find(Boolean)
  if (error) return { error }
  return {
    rule: input.mode === 'scheme' && chosen ? clonePlanData(chosen.version.time) : requestedRule,
    policy: pendingPolicy({ mode: input.mode, rules, plan: chosen && reference(chosen.plan, chosen.version) }, at),
  }
}

function devicePermits(state: AirportState) {
  return [
    ...(state.badges?.permits ?? []).map(permit => ({ permit, kind: '人员' as const, device: permit.badgeNumber })),
    ...(state.terminals?.permits ?? []).map(permit => ({ permit, kind: '车辆' as const, device: permit.terminalNumber })),
  ]
}

function activePlanPermits(state: AirportState, id: string, at: number) {
  return devicePermits(state).filter(({ permit }) => permit.policy?.plan?.id === id &&
    !permit.revoked && (badgePermitEnd(permit) ?? Infinity) > at)
}

type PermitChanges = Partial<Pick<AdmissionPermit, 'policy' | 'revoked'>>

function updatePermits(state: AirportState, apply: (permit: AdmissionPermit) => PermitChanges): AirportState {
  return {
    ...state,
    badges: state.badges && { ...state.badges, permits: state.badges.permits.map(permit => ({ ...permit, ...apply(permit) })) },
    terminals: state.terminals && { ...state.terminals, permits: state.terminals.permits.map(permit => ({ ...permit, ...apply(permit) })) },
  }
}

const inFlight = new Set<string>()
export async function synchronizeAdmission(id: string, actor: AuthUser, retry = false) {
  if (!monitoringUrl || inFlight.has(id)) return
  const row = devicePermits(readAirport()).find(item => item.permit.id === id)
  if (!row?.permit.policy) return
  const revocation = row.permit.revoked
  if (revocation) {
    if (row.permit.policy.revokedSyncedAt || (row.permit.policy.revokeSyncError && !retry)) return
  } else if (row.permit.policy.sync === '成功' || (badgePermitEnd(row.permit) ?? Infinity) <= Date.now() ||
      (row.permit.policy.sync === '异常' && !retry)) return
  const permissionPrefix = row.kind === '人员' ? 'badge' : 'terminal'
  const required = revocation ? permissionPrefix + '-authorizer'
    : permissionPrefix + (row.permit.policy.mode === 'scheme' ? '-plan-authorizer' : '-temporary-authorizer')
  if (!hasPermission(actor.roles, required) &&
      !hasPermission(actor.roles, 'plan-maintainer')) return
  const versionId = row.permit.policy.plan?.versionId
  inFlight.add(id)
  let error = ''
  try {
    const response = await fetch(monitoringUrl, {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: revocation ? 'revoke' : 'upsert', kind: row.kind, device: row.device, authorization: row.permit }),
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok || (await response.json()).success !== true) throw new Error()
  } catch { error = '监测服务未确认规则同步。' }
  try {
    const state = readAirport()
    const current = devicePermits(state).find(item => item.permit.id === id)?.permit
    if (!current?.policy || current.revoked?.at !== revocation?.at || current.policy.plan?.versionId !== versionId) return
    const at = Date.now()
    const policy: AdmissionPolicy = revocation
      ? { ...current.policy, revokeSyncError: error || undefined, revokedSyncedAt: error ? undefined : at }
      : { ...current.policy, sync: error ? '异常' : '成功', syncError: error || undefined, syncedAt: error ? undefined : at }
    const next = updatePermits(state, permit => permit.id === id ? { policy } : {})
    const plans = next.plans ?? empty
    writeAirport({ ...next, plans: { ...plans, logs: [...plans.logs, {
      id: newLocalId(), action: retry ? '重试规则同步' : revocation ? '同步授权撤销' : '同步规则', subject: row.device, operator: actor.name || actor.account,
      at, detail: error || '同步成功',
    }] } })
  } finally { inFlight.delete(id) }
}

export function syncPendingAdmissions(actor: AuthUser) {
  if (!monitoringUrl) return
  for (const { permit } of devicePermits(airportState.value)) {
    if (!permit.policy) continue
    const pending = permit.revoked ? !permit.policy.revokedSyncedAt && !permit.policy.revokeSyncError : permit.policy.sync === '待同步'
    if (pending) void synchronizeAdmission(permit.id, actor).catch(console.error)
  }
}

export function createPlanRegistry(actor: AuthUser) {
  const operator = actor.name || actor.account
  const permissions = {
    view: hasPermission(actor.roles, 'plan-viewer'), edit: hasPermission(actor.roles, 'plan-editor'),
    publish: hasPermission(actor.roles, 'plan-publisher'), maintain: hasPermission(actor.roles, 'plan-maintainer'),
  }
  const plans = computed(() => (airportState.value.plans ?? empty).plans.filter(plan => !plan.deletedAt))
  const activeAuthorizationCount = (id: string, at: number) => activePlanPermits(airportState.value, id, at).length

  function commit(state: AirportState, plan: AdmissionPlan, action: string, detail: string): Result {
    const current = state.plans ?? empty
    const plans = current.plans.some(item => item.id === plan.id)
      ? current.plans.map(item => item.id === plan.id ? plan : item) : [...current.plans, plan]
    const log = { id: newLocalId(), action, subject: plan.code, operator, at: Date.now(), detail }
    try { writeAirport({ ...state, plans: { ...current, plans, logs: [...current.logs, log] } }) }
    catch { return failure('授权方案无法保存，请检查本地存储。') }
    return { ok: true, id: plan.id }
  }

  function save(draft: PlanDraft, id?: string, publish = false): Result {
    if (!permissions.edit || (publish && !permissions.publish)) return failure('当前账号没有对应的方案权限。')
    if (!id && !publish) return failure('新增方案须直接发布。')
    const state = readAirport()
    const old = state.plans?.plans.find(plan => plan.id === id && !plan.deletedAt)
    if (id && !old) return failure('方案已不存在。')
    if (!draft.name.trim()) return failure('请输入方案名称。')
    if (publish) {
      const error = planError(draft)
      if (error) return failure(error)
    }
    const at = Date.now()
    const planId = id ?? newLocalId()
    const plan: AdmissionPlan = old ?? { id: planId, code: 'FA-' + planId.replace(/-/g, '').toUpperCase(), status: '草稿',
      versions: [], createdAt: at, createdBy: operator, updatedAt: at, updatedBy: operator }
    const data = clonePlanData({ ...draft, name: draft.name.trim() })
    if (publish) return publishVersion(state, plan, data, at)
    const next = { ...plan, draft: data, updatedAt: at, updatedBy: operator }
    return commit(state, next, '编辑方案草稿', JSON.stringify({ before: plan.draft ?? currentPlanVersion(plan), after: data }))
  }

  function publishVersion(state: AirportState, plan: AdmissionPlan, data: PlanDraft, at: number): Result {
    const version: PlanVersion = { ...data, version: (currentPlanVersion(plan)?.version ?? 0) + 1,
      id: newLocalId(), publishedAt: at, publisher: operator }
    return commit(state, { ...plan, status: '已发布', versions: [...plan.versions, version], draft: undefined,
      updatedAt: at, updatedBy: operator }, '发布方案', [data.name, versionLabel(version.version), ...spatialConflicts(data.rules)].join(' · '))
  }

  function change(id: string, action: '启用' | '停用' | '删除', revoke = false, reason = ''): Result {
    const state = readAirport()
    const plan = state.plans?.plans.find(item => item.id === id && !item.deletedAt)
    if (!plan) return failure('方案已不存在。')
    const current = currentPlanVersion(plan)
    if (action === '删除' ? !permissions.maintain : !permissions.publish) return failure('当前账号没有对应的方案权限。')
    const at = Date.now()
    const connected = activePlanPermits(state, id, at)
    if (action === '删除') {
      if (connected.length) return failure('该方案存在尚未结束的授权，请先撤销相关授权。')
      return commit(state, { ...plan, deletedAt: at, updatedAt: at, updatedBy: operator }, '删除方案', plan.code)
    }
    if (action === '启用' && (!current || plan.status !== '停用' || planError(current))) return failure('当前方案版本无法启用。')
    if (action === '停用' && plan.status !== '已发布') return failure('当前方案尚未发布。')
    revoke = revoke && action === '停用'
    if (revoke && !permissions.maintain) return failure('当前账号没有批量撤销权限。')
    const ids = new Set(connected.map(({ permit }) => permit.id))
    const next = revoke ? updatePermits(state, permit => ids.has(permit.id) ? { ...permit, revoked: { at, operator, reason: reason.trim() || '方案停用' } } : permit) : state
    return commit(next, { ...plan, status: action === '启用' ? '已发布' : '停用', updatedAt: at, updatedBy: operator },
      action + '方案', [reason.trim(), revoke ? '撤销 ' + ids.size + ' 条授权' : '保留关联授权'].filter(Boolean).join(' · '))
  }

  return { plans, activeAuthorizationCount, permissions, save, change }
}

export type PlanRegistry = ReturnType<typeof createPlanRegistry>
