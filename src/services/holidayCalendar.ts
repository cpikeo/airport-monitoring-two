import { validBadgeDate, type HolidayCalendar } from './badgeAuthorization'

export const holidayLabels = {
  weekday: '普通工作日', weekend: '普通周末', national: '国家节假日',
  makeup: '调休补班日', custom: '机场自定义节假日',
} as const
export const holidayTypes = ['national', 'makeup', 'custom'] as const
export type SpecialDayType = typeof holidayTypes[number]
export type DayType = keyof typeof holidayLabels
export const holidaySources = ['正式放假通知', '机场内部安排', '历史迁移'] as const
export type HolidaySource = typeof holidaySources[number]

export interface HolidayInput {
  name: string
  type: SpecialDayType
  start: string
  end: string
  source: HolidaySource
  reference: string
  note: string
}
export interface HolidayEntry extends HolidayInput {
  id: string
  createdBy: string
  createdAt: number
  updatedBy: string
  updatedAt: number
}
export interface CalendarContent {
  entries: HolidayEntry[]
  makeupOverrides: string[]
}
export interface HolidayDraft extends CalendarContent {
  revision: string
  updatedAt: number
  restoredFrom?: string
}
export interface HolidayVersion extends CalendarContent {
  number: number
  publishedAt: number
  effectiveAt: number
  operator: string
  remark: string
  restoredFrom?: string
}
export interface CalendarYear {
  draft?: HolidayDraft
  versions: HolidayVersion[]
}
export interface HolidayLog {
  id: string
  action: string
  target: string
  at: number
  operator: string
  detail: string
  result: '成功' | '失败'
}
export interface HolidayState {
  years: Record<number, CalendarYear>
  logs: HolidayLog[]
}

export const emptyContent: CalendarContent = { entries: [], makeupOverrides: [] }
export const dayMs = 86_400_000
export const validCalendarYear = (year: number) => Number.isInteger(year) && year >= 2000 && year <= 2099
export const yearOf = (day: string) => Number(day.slice(0, 4))
export const monthOfDay = (day: string) => Number(day.slice(5, 7))
export const yearStart = (year: number) => `${year}-01-01`
export const yearEnd = (year: number) => `${year}-12-31`
export const dateKey = (time: number) => new Date(time).toISOString().slice(0, 10)
export const dateTime = (day: string) => Date.parse(day + 'T00:00:00Z')
export const versionName = (version: HolidayVersion) => version.number === 0 ? '历史配置' : 'V' + version.number + '.0'

export function datesBetween(start: string, end: string) {
  const dates: string[] = []
  const last = dateTime(end)
  for (let day = dateTime(start); day <= last; day += dayMs) dates.push(dateKey(day))
  return dates
}

export function consecutiveRanges(days: readonly string[]) {
  const ranges: { start: string; end: string }[] = []
  for (const day of [...new Set(days)].sort()) {
    const last = ranges.at(-1)
    if (last && dateTime(day) - dateTime(last.end) === dayMs) last.end = day
    else ranges.push({ start: day, end: day })
  }
  return ranges
}

export function monthGrid(year: number, month: number) {
  const first = Date.UTC(year, month - 1, 1)
  const offset = (new Date(first).getUTCDay() + 6) % 7
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return Array.from({ length: 42 }, (_, index) => {
    const day = index + 1 - offset
    return day > 0 && day <= length ? dateKey(first + (day - 1) * dayMs) : ''
  })
}

export function indexHolidayEntries(entries: readonly HolidayEntry[]) {
  const indexed = new Map<string, HolidayEntry[]>()
  for (const entry of entries) {
    for (const day of datesBetween(entry.start, entry.end)) {
      const list = indexed.get(day) ?? []
      list.push(entry)
      indexed.set(day, list)
    }
  }
  return indexed
}

export function resolveDayType(day: string, entries: readonly HolidayEntry[] = []): DayType {
  if (entries.some(entry => entry.type === 'makeup')) return 'makeup'
  if (entries.some(entry => entry.type === 'custom')) return 'custom'
  if (entries.some(entry => entry.type === 'national')) return 'national'
  const weekday = new Date(dateTime(day)).getUTCDay()
  return weekday === 0 || weekday === 6 ? 'weekend' : 'weekday'
}

export const isHolidayType = (type: DayType) => type === 'national' || type === 'custom'

export function checkHolidayEntry(entry: HolidayInput) {
  if (!entry.name.trim() || entry.name.trim().length > 100) return '配置名称必填，最长 100 字。'
  if (!holidayTypes.includes(entry.type) || !holidaySources.includes(entry.source)) return '请选择有效的日期类型和数据来源。'
  if (!validBadgeDate(entry.start) || !validBadgeDate(entry.end) || entry.start > entry.end) return '请选择有效的起止日期。'
  if (entry.reference.length > 500 || entry.note.length > 500) return '配置依据和备注最多各 500 字。'
  return ''
}

export function validateContent(content: CalendarContent) {
  const invalid = content.entries.find(entry => checkHolidayEntry(entry))
  const duplicate: string[] = []
  const conflict: string[] = []
  const overrides = new Set(content.makeupOverrides)
  for (const [day, entries] of indexHolidayEntries(content.entries)) {
    const types = new Set(entries.map(entry => entry.type))
    if (types.size < entries.length) duplicate.push(day)
    if (types.has('makeup') && (types.has('national') || types.has('custom')) && !overrides.has(day)) conflict.push(day)
  }
  return { invalid: invalid ? checkHolidayEntry(invalid) : '', duplicate: duplicate.sort(), conflict: conflict.sort() }
}

export function overlappingMakeup(content: CalendarContent) {
  return [...indexHolidayEntries(content.entries)].filter(([, entries]) => entries.some(entry => entry.type === 'makeup') &&
    entries.some(entry => isHolidayType(entry.type))).map(([day]) => day).sort()
}

export function effectiveVersion(year: CalendarYear | undefined, now: number) {
  return year?.versions.filter(version => version.effectiveAt <= now).at(-1)
}

export function calendarYears(stored: HolidayState | undefined, legacy: HolidayCalendar | undefined) {
  if (stored) return stored.years
  const years: Record<number, CalendarYear> = {}
  if (!legacy) return years
  for (const year of legacy.years) {
    if (validCalendarYear(year)) years[year] = { versions: [{ ...emptyContent, entries: [], number: 0,
      publishedAt: 0, effectiveAt: 0, operator: '系统', remark: '从原已确认的年度配置迁移' }] }
  }
  for (const [day, kind] of Object.entries(legacy.dates)) {
    if (!validBadgeDate(day)) continue
    const year = years[yearOf(day)] ??= { versions: [] }
    const draft = year.versions[0] ?? (year.draft ??= { ...emptyContent, entries: [], revision: 'legacy', updatedAt: 0 })
    draft.entries.push({ id: 'legacy-' + day, name: kind === '补班' ? '原补班' : '原节假日', type: kind === '补班' ? 'makeup' : 'custom',
      start: day, end: day, source: '历史迁移', reference: '', note: '', createdBy: '系统', updatedBy: '系统', createdAt: 0, updatedAt: 0 })
  }
  return years
}

export function projectHolidayCalendar(years: Record<number, CalendarYear>, now: number): HolidayCalendar {
  const calendar: HolidayCalendar = { years: [], dates: {}, versions: {} }
  for (const [key, year] of Object.entries(years)) {
    const version = effectiveVersion(year, now)
    if (!version) continue
    calendar.years.push(Number(key))
    calendar.versions![Number(key)] = versionName(version)
    for (const [day, entries] of indexHolidayEntries(version.entries)) {
      calendar.dates[day] = isHolidayType(resolveDayType(day, entries)) ? '节假日' : '补班'
    }
  }
  return calendar
}

export function diffHolidayDays(before: CalendarContent | undefined, after: CalendarContent) {
  const old = indexHolidayEntries(before?.entries ?? [])
  const next = indexHolidayEntries(after.entries)
  const describe = (entries?: readonly HolidayEntry[]) => entries?.map(entry =>
    [entry.type, entry.name, entry.source, entry.reference, entry.note].join('\u001f')).sort().join('\u001e') ?? ''
  return [...new Set([...old.keys(), ...next.keys()])].sort().flatMap(day => {
    const previous = old.get(day)
    const current = next.get(day)
    if (describe(previous) === describe(current)) return []
    return [{ day, before: previous, after: current, kind: previous ? current ? '修改' : '移除' : '新增' }]
  })
}
