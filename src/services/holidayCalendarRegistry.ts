import { computed, shallowRef } from 'vue'
import type { AuthUser } from './authService'
import { airportState, newLocalId, readAirport, writeAirport, type AirportState } from './airportStore'
import { badgeLocalDay, badgePermitEnd, type AdmissionPermit } from './badgeAuthorization'
import { hasPermission } from './systemRoles'
import {
  calendarYears, checkHolidayEntry, consecutiveRanges, datesBetween, diffHolidayDays, effectiveVersion, emptyContent, holidayLabels,
  indexHolidayEntries, isHolidayType, overlappingMakeup, projectHolidayCalendar, resolveDayType, validCalendarYear,
  validateContent, versionName, yearEnd, yearOf, yearStart,
  type CalendarContent, type CalendarYear, type HolidayDraft, type HolidayEntry, type HolidayInput, type HolidayLog,
} from './holidayCalendar'

const holidayYears = computed(() => calendarYears(airportState.value.holidays, airportState.value.badges?.calendar))
const activationTime = shallowRef(Date.now())
export const activeAirportCalendar = computed(() => projectHolidayCalendar(holidayYears.value, activationTime.value))
const nextActivation = computed(() => Math.min(Infinity, ...Object.values(holidayYears.value).flatMap(year =>
  year.versions.filter(version => version.effectiveAt > activationTime.value).map(version => version.effectiveAt))))

export function refreshHolidayActivation(now = Date.now()) {
  if (now >= nextActivation.value) activationTime.value = now
}

export const holidayPermissions = (roles: readonly string[]) => ({
  view: hasPermission(roles, 'holiday-view'),
  edit: hasPermission(roles, 'holiday-editor'),
  import: hasPermission(roles, 'holiday-import'),
  export: hasPermission(roles, 'holiday-export'),
  impact: hasPermission(roles, 'holiday-impact'),
  history: hasPermission(roles, 'holiday-history'),
  publish: hasPermission(roles, 'holiday-publish'),
  editPast: hasPermission(roles, 'holiday-maintain'),
})

export interface HolidayImpactRow {
  kind: '工牌' | '车载终端'
  target: string
  start: string
  end: string
  days: number
}
interface HolidayImpact {
  rows: HolidayImpactRow[]
  permits: number
  from: string
  to: string
  affectsToday: boolean
}
type Outcome = { ok: true; message: string } | { ok: false; reason: string; conflicts?: string[] }
export interface HolidayChange {
  year: number
  revision: string
  entries: HolidayInput[]
  removeIds?: string[]
  resetDays?: string[]
  action: '新增节假日' | '编辑节假日' | '删除节假日' | '批量设置' | '批量导入'
  reason?: string
  confirmMakeup?: boolean
}
export interface HolidayPublication {
  year: number
  revision: string
  remark: string
  effectiveAt?: number
}
const fail = (reason: string, conflicts?: string[]): Outcome => ({ ok: false, reason, conflicts })

function newDraft(content: CalendarContent, now: number, restoredFrom?: string): HolidayDraft {
  return { entries: content.entries, makeupOverrides: content.makeupOverrides, revision: newLocalId(), updatedAt: now, restoredFrom }
}

function entryLabel(entry: HolidayInput) {
  return [entry.start === entry.end ? entry.start : entry.start + ' 至 ' + entry.end,
    entry.name, holidayLabels[entry.type], entry.source, entry.reference, entry.note].filter(Boolean).join(' · ')
}

function affectedAuthorizations(
  state: AirportState, year: number, before: CalendarContent | undefined, draft: CalendarContent, effectiveAt: number,
): HolidayImpact {
  const today = badgeLocalDay(effectiveAt)
  const start = today > yearStart(year) ? today : yearStart(year)
  const previous = indexHolidayEntries(before?.entries ?? [])
  const next = indexHolidayEntries(draft.entries)
  const changed = datesBetween(start, yearEnd(year)).filter(day =>
    (before && isHolidayType(resolveDayType(day, previous.get(day)))) !== isHolidayType(resolveDayType(day, next.get(day))))
  const targets = new Map<string, { row: Pick<HolidayImpactRow, 'kind' | 'target'>; dates: Set<string> }>()
  let permits = 0
  function add(permit: AdmissionPermit, kind: HolidayImpactRow['kind'], id: string, name: string) {
    const { rule } = permit
    if (permit.revoked || rule.scheme === 'temporary' || !rule.skipHolidays || (badgePermitEnd(permit) ?? Infinity) <= effectiveAt) return
    const days = changed.filter(day =>
      (rule.scheme !== 'dated' || (day >= rule.startDate && day <= rule.endDate)) &&
      Date.parse(`${day}T${rule.dailyEnd}:00+08:00`) > Math.max(permit.grantedAt, effectiveAt))
    if (!days.length) return
    permits++
    const key = kind + id
    const target = targets.get(key) ?? { row: { kind, target: name }, dates: new Set<string>() }
    days.forEach(day => target.dates.add(day))
    targets.set(key, target)
  }
  const badges = new Map(state.badges?.records.filter(item => item.enabled && !item.deletedAt).map(item => [item.number, item]))
  const terminals = new Map(state.terminals?.records.filter(item => item.enabled && !item.deletedAt).map(item => [item.number, item]))
  for (const permit of state.badges?.permits ?? []) {
    const badge = badges.get(permit.badgeNumber)
    if (badge && permit.person?.id === badge.personId) add(permit, '工牌', permit.person?.id || badge.number,
      [permit.person?.name || permit.temporaryPerson?.name, badge.number].filter(Boolean).join(' · '))
  }
  for (const permit of state.terminals?.permits ?? []) {
    const terminal = terminals.get(permit.terminalNumber)
    if (terminal?.vehicleId === permit.vehicle.id) add(permit, '车载终端', permit.vehicle.id,
      [permit.vehicle.callSign, terminal.number].filter(Boolean).join(' · '))
  }
  const rows = [...targets.values()].map(({ row, dates }) => {
    const ordered = [...dates].sort()
    return { ...row, start: ordered[0]!, end: ordered.at(-1)!, days: ordered.length }
  })
  const affectedDates = rows.flatMap(row => [row.start, row.end]).sort()
  return { rows, permits, from: affectedDates[0] ?? '', to: affectedDates.at(-1) ?? '',
    affectsToday: [...targets.values()].some(target => target.dates.has(badgeLocalDay(Date.now()))) }
}

export function createHolidayRegistry(user: AuthUser) {
  const permissions = holidayPermissions(user.roles)
  const operator = user.name || user.account

  function save(state: AirportState, years: Record<number, CalendarYear>, action: string, year: number, detail: string,
    message = '已保存。', result: HolidayLog['result'] = '成功'): Outcome {
    const log = { id: newLocalId(), action, target: String(year) + ' 年度', operator, at: Date.now(), detail, result }
    try {
      writeAirport({ ...state, holidays: { years, logs: [...(state.holidays?.logs ?? []), log] } })
      refreshHolidayActivation()
      return { ok: true, message }
    } catch {
      return fail('节假日配置无法保存，请检查浏览器存储。')
    }
  }

  function latest() {
    const state = readAirport()
    return { state, years: calendarYears(state.holidays, state.badges?.calendar) }
  }

  function begin(year: number) {
    if (!permissions.edit || !validCalendarYear(year)) return fail('当前账号无维护权限，或年度无效。')
    const { state, years } = latest()
    const record = years[year]
    if (record?.draft) return fail('该年度已存在草稿。')
    const now = Date.now()
    const draft = newDraft(record?.versions.at(-1) ?? emptyContent, now)
    return save(state, { ...years, [year]: { versions: record?.versions ?? [], draft } },
      record ? '创建新草稿' : '年度初始化', year, '已生成自然日历草稿。', '年度草稿已就绪。')
  }

  function change(request: HolidayChange): Outcome {
    const { year, revision, entries, removeIds = [], resetDays = [], action, reason = '', confirmMakeup } = request
    if (!permissions.edit || (action === '批量导入' && !permissions.import)) return fail('当前账号没有此操作权限。')
    if (!entries.length && !removeIds.length && !resetDays.length) return fail('请选择要变更的日期。')
    const { state, years } = latest()
    const draft = years[year]?.draft
    if (!draft || draft.revision !== revision) return fail('年度草稿已经更新，请重新打开操作窗口。')
    const removed = draft.entries.filter(entry => removeIds.includes(entry.id))
    if (removed.length !== new Set(removeIds).size) return fail('所选配置已被修改，请刷新后重试。')
    if ((action === '删除节假日' || resetDays.length) && (!reason.trim() || reason.trim().length > 500)) return fail('请填写 1 至 500 字的删除原因。')
    const today = badgeLocalDay(Date.now())
    if (!permissions.editPast && ([...entries, ...removed].some(entry => entry.start < today) || resetDays.some(day => day < today))) {
      return fail('已过去的日期需由有历史日期维护权限的人员处理。')
    }
    const reset = new Set(resetDays.filter(day => yearOf(day) === year))
    const hasReset = reset.size > 0
    if (hasReset && ![...indexHolidayEntries(draft.entries).keys()].some(day => reset.has(day))) return fail('所选日期已是默认属性。')
    const additions = new Map<number, HolidayEntry[]>([[year, []]])
    const now = Date.now()
    for (const input of entries) {
      const error = checkHolidayEntry(input)
      if (error) return fail(error)
      const firstYear = yearOf(input.start)
      const lastYear = yearOf(input.end)
      if (firstYear !== year || (action === '批量导入' && lastYear !== year)) return fail('起始日期须属于所选年度，导入记录也须在同一年度内。')
      for (let target = firstYear; target <= lastYear; target++) {
        const fragment = additions.get(target) ?? []
        const previous = action === '编辑节假日' ? removed[0] : undefined
        fragment.push({ ...input, name: input.name.trim(), reference: input.reference.trim(), note: input.note.trim(),
          start: target === firstYear ? input.start : yearStart(target), end: target === lastYear ? input.end : yearEnd(target),
          id: target === firstYear && previous ? previous.id : newLocalId(),
          createdBy: previous?.createdBy ?? operator, createdAt: previous?.createdAt ?? now, updatedBy: operator, updatedAt: now })
        additions.set(target, fragment)
      }
    }
    const next = { ...years }
    const conflicts: string[] = []
    for (const [target, appended] of additions) {
      const record = years[target] ?? { versions: [] }
      const base = record.draft ?? record.versions.at(-1) ?? emptyContent
      const removedIds = target === year ? removeIds : []
      const retained = base.entries.filter(entry => !removedIds.includes(entry.id)).flatMap(entry => {
        if (target !== year || !hasReset) return [entry]
        const dates = datesBetween(entry.start, entry.end)
        const keep = dates.filter(day => !reset.has(day))
        if (keep.length === dates.length) return [entry]
        return consecutiveRanges(keep).map((range, index) => ({ ...entry, ...range, id: index ? newLocalId() : entry.id,
          updatedBy: operator, updatedAt: now }))
      })
      const content = { entries: [...retained, ...appended], makeupOverrides: base.makeupOverrides }
      const assessment = validateContent(content)
      if (assessment.invalid) return fail(assessment.invalid)
      if (assessment.duplicate.length) return fail('以下日期已存在相同类型的配置：' + assessment.duplicate.slice(0, 8).join('、'))
      conflicts.push(...assessment.conflict)
      next[target] = { ...record, draft: newDraft({ ...content, makeupOverrides: overlappingMakeup(content).filter(day =>
        confirmMakeup || base.makeupOverrides.includes(day)) }, now, record.draft?.restoredFrom) }
    }
    if (conflicts.length && !confirmMakeup) return fail('节假日与补班重叠。接受后将以补班为最终属性，并保留两种来源。', conflicts.sort())
    const added = [...additions.values()].flat()
    const detail = [
      reason.trim(), hasReset ? '恢复日期默认属性 ' + [...reset].sort().join('、') : '',
      ...removed.map(entry => '原配置 ' + entryLabel(entry)), ...added.map(entry => '新配置 ' + entryLabel(entry)),
      ...(conflicts.length ? ['确认补班优先 ' + conflicts.join('、')] : []),
    ].filter(Boolean).join('\n')
    const message = additions.size > 1 ? '已按自然年度拆分并保存草稿，请分别核对及发布。' : '变更已保存到年度草稿。'
    return save(state, next, action, year, detail, message)
  }

  function publicationError(record: CalendarYear | undefined, request: HolidayPublication, now: number) {
    if (!record?.draft || record.draft.revision !== request.revision) return '年度草稿已经更新，请重新预览。'
    if (record.versions.some(version => version.effectiveAt > now)) return '该年度已有待生效版本，生效后可继续发布。'
    const issue = validateContent(record.draft)
    if (issue.invalid || issue.duplicate.length || issue.conflict.length) return issue.invalid || '草稿存在重复日期或未解决的冲突。'
    if (request.effectiveAt !== undefined && (!Number.isFinite(request.effectiveAt) || request.effectiveAt <= now ||
      badgeLocalDay(request.effectiveAt) > yearEnd(request.year))) return '指定生效时间须在未来，且不得晚于所属年度的最后一天。'
    return ''
  }

  function preview(request: HolidayPublication) {
    if (!permissions.impact) return { error: '当前账号没有查看授权影响的权限。' } as const
    const { state, years } = latest()
    const now = Date.now()
    const record = years[request.year]
    const error = publicationError(record, request, now)
    if (error || !record?.draft) return { error } as const
    const before = effectiveVersion(record, now)
    const impact = affectedAuthorizations(state, request.year, before, record.draft, request.effectiveAt ?? now)
    const changes = diffHolidayDays(before, record.draft)
    return { impact, changes, number: (record.versions.at(-1)?.number ?? 0) + 1 } as const
  }

  function publish(request: HolidayPublication, expectedImpact: HolidayImpact) {
    if (!permissions.publish) return fail('当前账号没有年度配置发布权限。')
    const { state, years } = latest()
    const now = Date.now()
    const record = years[request.year]
    const error = publicationError(record, request, now)
    if (error || !record?.draft) return fail(error)
    if (!request.remark.trim() || request.remark.trim().length > 500) return fail('请填写 1 至 500 字的发布说明。')
    const before = effectiveVersion(record, now)
    const effectiveAt = request.effectiveAt ?? now
    const impact = affectedAuthorizations(state, request.year, before, record.draft, effectiveAt)
    if (JSON.stringify(impact) !== JSON.stringify(expectedImpact)) return fail('授权影响范围已变化，请重新预览后发布。')
    const version = { number: (record.versions.at(-1)?.number ?? 0) + 1, publishedAt: now, effectiveAt,
      operator, remark: request.remark.trim(), entries: record.draft.entries, makeupOverrides: record.draft.makeupOverrides,
      restoredFrom: record.draft.restoredFrom }
    const changes = diffHolidayDays(before, record.draft)
    return save(state, { ...years, [request.year]: { versions: [...record.versions, version] } }, '年度配置发布', request.year,
      [versionName(version), version.remark, `变更 ${changes.length} 天，涉及 ${impact.permits} 条授权`,
        impact.from ? impact.from + ' 至 ' + impact.to : ''].filter(Boolean).join(' · '),
      effectiveAt > now ? '已发布，配置将在指定时间生效。' : '已发布，工牌和车载终端已使用新日历。')
  }

  function restore(year: number, number: number, expectedRevision?: string) {
    if (!permissions.publish) return fail('当前账号没有版本恢复权限。')
    const { state, years } = latest()
    const record = years[year]
    const version = record?.versions.find(item => item.number === number)
    if (!version || record?.draft?.revision !== expectedRevision) return fail('版本或草稿已经变化，请重新选择。')
    const draft = newDraft(version, Date.now(), versionName(version))
    return save(state, { ...years, [year]: { ...record, versions: record.versions, draft } },
      '配置版本恢复', year, '由 ' + versionName(version) + ' 生成新草稿。', '历史版本已复制为草稿。')
  }

  function logTransfer(year: number, action: '批量导入' | '导出配置' | '授权影响分析', detail: string, result: HolidayLog['result'] = '成功') {
    if (action === '批量导入' ? !permissions.import : action === '导出配置' ? !permissions.export : !permissions.impact) return
    const { state, years } = latest()
    return save(state, years, action, year, detail, '已记录。', result)
  }

  return { permissions, years: holidayYears, begin, change, preview, publish, restore, logTransfer }
}

export type HolidayRegistry = ReturnType<typeof createHolidayRegistry>
