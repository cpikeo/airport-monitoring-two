import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { api, board, problem as runwayError } from '@/runway/client'
import { display, matchesPermit, minute } from '@/runway/domain'
import { authorizedEntryPoint, classifyAlarmZone, perimeterEntryPoint } from '@/data/airportZones'
import { airBuffer, alarmAtPosition, isAerial, targetZone } from '@/data/alarmLocation'
import { evaluateSpatial, triggerLabels, validLocation, type SpatialViolation } from '@/data/admissionSpatial'
import { outsideDetections, stationDetected, type OutsideDetection } from '@/data/groundMonitoring'
import { createDemoAlarms } from '@/data/mock'
import { falseAlarmReasons, triggerTimestamp } from '@/data/alarmManagement'
import { summarizeAlarms } from '@/data/alarmStatistics'
import { createAlarmArchive, type PendingAlarmEntry } from '@/services/alarmArchive'
import { defaultAdmissionZones } from '@/services/admissionDraft'
import type { AdmissionPolicyInput } from '@/services/admissionPlans'
import { airportAccount } from '@/services/airportStore'
import type { AuthUser } from '@/services/authService'
import { badgePermitZoneLabel, badgeSchemeLabels, describeBadgeRule, type AdmissionPermit } from '@/services/badgeAuthorization'
import type { BadgeRegistry } from '@/services/badgeRegistry'
import { AUTHORIZATION_HOUR_MS, formatAuthorizationPeriod, temporaryMinutes } from '@/services/deviceRegistry'
import type { TerminalRegistry } from '@/services/terminalRegistry'
import { hasPermission } from '@/services/systemRoles'
import { availablePlans, syncPendingAdmissions } from '@/services/planRegistry'
import type { ActiveAdmission, AlarmAction, AlarmAuthorizationAction, AlarmAuthorizationOptions, AlarmRecord, AlarmTrackSample, AuthorizedTarget, TargetKind } from '@/types'

const MAX_TRAJECTORY_POINTS = 40
const MOVE_DELAYS = Array.from({ length: 17 }, (_, index) => 6000 + index * 500)
const MIN_MOVE_SEPARATION = 300
const METERS_PER_DEGREE = 111_320
const demoTravelMeters: Record<TargetKind, number> = { 无人机: 105, 鸟群: 88, 车辆: 72, 人员: 16 }
const demoAngles = Array.from({ length: 12 }, (_, index) => index * Math.PI / 6)

function demoWaypoints(target: Pick<AlarmRecord, 'type' | 'coordinates'>) {
  const [longitude, latitude] = target.coordinates
  const latitudeStep = demoTravelMeters[target.type] / METERS_PER_DEGREE
  const longitudeStep = latitudeStep / Math.cos(latitude * Math.PI / 180)

  const nearby = [.6, 1.15].flatMap(radius => demoAngles.map((angle): AlarmRecord['coordinates'] => [
    longitude + Math.cos(angle) * longitudeStep * radius,
    latitude + Math.sin(angle) * latitudeStep * radius,
  ]))
  return [target.coordinates, ...nearby]
}

function randomChoice<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

function airportDateTime(timestamp: number) {
  const iso = new Date(timestamp + 8 * AUTHORIZATION_HOUR_MS).toISOString()
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) }
}

function newAlarmId() {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
}

function appendTrajectory(route: NonNullable<AlarmRecord['trajectory']>, coordinates: AlarmRecord['coordinates']) {
  const [start, ...points] = route
  return [start, ...points.slice(-(MAX_TRAJECTORY_POINTS - 2)), coordinates]
}

// 演示启动前的采样点，实时移动发生后追加实际模拟到达的位置。
function seedDemoTrajectory(alarm: AlarmRecord): AlarmRecord {
  const waypoints = demoWaypoints(alarm)
  const samples = [waypoints[5], waypoints[3], waypoints[1], alarm.coordinates].filter(point => targetZone(alarm.type, point))
  const trajectory = alarm.trajectory?.length ? alarm.trajectory : [perimeterEntryPoint(samples[0], undefined, isAerial(alarm.type) ? airBuffer : undefined), ...samples]
  const firstAt = triggerTimestamp(alarm)
  const trackSamples = trajectory.map((coordinates, index) => ({
    coordinates,
    at: firstAt === undefined ? undefined : firstAt + (index - 1) * 3000,
    ...(index === trajectory.length - 1 ? { speed: alarm.speed, heading: alarm.heading } : {}),
  }))
  const riskHistory: NonNullable<AlarmRecord['riskHistory']> = []
  trackSamples.slice(1).forEach(({ coordinates, at }) => {
    const zone = targetZone(alarm.type, coordinates)
    if (zone && zone !== riskHistory[riskHistory.length - 1]?.zone) {
      riskHistory.push({ coordinates, zone, severity: zone === '跑道禁区' ? '严重' : '一般', at })
    }
  })
  return {
    ...alarm,
    trajectory,
    trackSamples,
    riskHistory,
    highestSeverity: riskHistory.some(change => change.severity === '严重') ? '严重' : alarm.severity,
  }
}

interface DemoTarget {
  source: string
  seed: AlarmRecord
  coordinates: AlarmRecord['coordinates']
  waypoints: AlarmRecord['coordinates'][]
  activeAlarm: AlarmRecord | undefined
  lastDelay?: number
}

function moveDemoTarget(target: DemoTarget) {
  const previous = target.activeAlarm
  const previousPosition = target.coordinates
  const [longitude, latitude] = target.coordinates
  const coordinates = randomChoice(target.waypoints.filter(point => point !== target.coordinates))
  const [lng, lat] = coordinates
  const east = (lng - longitude) * Math.cos(latitude * Math.PI / 180)
  const bearing = Math.atan2(east, lat - latitude) * 180 / Math.PI
  target.coordinates = coordinates
  const at = Date.now()
  const heading = (Math.round(bearing) + 360) % 360
  const alarm = alarmAtPosition({
    ...target.seed,
    ...(previous ?? { ...airportDateTime(at), id: newAlarmId(), status: '未处置', disposition: undefined }),
    coordinates, heading,
  })
  if (alarm) {
    const start = perimeterEntryPoint(coordinates, previousPosition, isAerial(alarm.type) ? airBuffer : undefined)
    alarm.trajectory = appendTrajectory(previous?.trajectory ?? [start], coordinates)
    const earlier = previous?.trackSamples ?? [{ coordinates: start }]
    const previousAt = earlier[earlier.length - 1]?.at
    const breakBefore = previousAt !== undefined && at - previousAt > 2 * MOVE_DELAYS[MOVE_DELAYS.length - 1]
    const route = [...earlier, { coordinates, at, speed: alarm.speed, heading, breakBefore }]
    if (route.length > MAX_TRAJECTORY_POINTS) {
      const kept = route.slice(-(MAX_TRAJECTORY_POINTS - 1))
      alarm.trackSamples = [route[0], { ...kept[0], breakBefore: true }, ...kept.slice(1)]
    } else alarm.trackSamples = route
    alarm.riskHistory = [
      ...(previous?.riskHistory ?? []),
      ...(alarm.severity !== previous?.severity ? [{ at, coordinates, severity: alarm.severity, zone: alarm.zone }] : []),
    ]
    alarm.highestSeverity = previous?.highestSeverity === '严重' ? '严重' : alarm.severity
  }
  target.activeAlarm = alarm
  if (!alarm && previous?.status === '未处置') return previous
}

function compareAlarms(a: AlarmRecord, b: AlarmRecord) {
  return Number(b.status === '未处置') - Number(a.status === '未处置') ||
    (b.date ?? '').localeCompare(a.date ?? '') || b.time.localeCompare(a.time)
}

export interface AlarmFeed {
  startedAt: number
  samples?: ReturnType<typeof createDemoAlarms>
  cursor: number
  records: AlarmRecord[]
  signalCursor: number
  signals: Pick<PendingAlarmEntry, 'state' | 'record'>[]
}

export function useRealtime(badgeRegistry: BadgeRegistry, terminalRegistry: TerminalRegistry, user: AuthUser, feed?: AlarmFeed) {
  const now = ref(Date.now())
  const archiveStore = createAlarmArchive(airportAccount)
  const startedAt = feed?.startedAt ?? archiveStore.demoStartedAt(now.value)
  const { initial, archived } = feed?.samples ?? createDemoAlarms(startedAt)
  const savedDispositions = shallowRef(archiveStore.merge(feed?.records ?? []))
  const received = shallowRef(new Map(feed?.signals.map(item => [item.record.id, item])))
  const outgoing = new Map<string, PendingAlarmEntry>()
  let signalCursor = feed?.signalCursor ?? 0
  let cursor = feed?.cursor ?? 0
  let disposed = false
  let syncing: Promise<boolean> | undefined
  const archivedIds = computed(() => new Set(savedDispositions.value.map(record => record.id)))
  const pending = shallowRef(new Map(archiveStore.readPending().map(entry => [entry.record.id, entry])))
  const badgeVisit = alarmAtPosition({
    id: 'alarm-authorized-person', ...airportDateTime(startedAt), type: '人员', status: '未处置',
    badgeNumber: 'BS-EMP-001', coordinates: [99.16780, 25.0540], speed: 0, heading: 0, confidence: 0,
    source: '定位工牌 BS-EMP-001', advice: '请核实人员身份与通行权限。',
  })
  const terminalVisit = alarmAtPosition({
    id: 'alarm-authorized-vehicle', ...airportDateTime(startedAt), type: '车辆', status: '未处置',
    terminalNumber: 'VEH-001', coordinates: [99.16715, 25.0508], speed: 0, heading: 0, confidence: 0,
    source: '车载定位终端 VEH-001', advice: '请核实车辆的通行权限。',
  })
  const initialVisits = [badgeVisit, terminalVisit].filter(visit => visit !== undefined)
  const alarms = shallowRef<AlarmRecord[]>([])
  const departed = shallowRef<OutsideDetection[]>([])
  const outsideTargets = computed(() => [...outsideDetections(now.value), ...departed.value])
  const authorizedTargets = shallowRef<AuthorizedTarget[]>([])
  const observations = shallowRef<Record<string,AlarmTrackSample[]>>({})
  function observe(target:AuthorizedTarget){
    const device=target.type==='人员'?target.badgeNumber:target.terminalNumber
    if (!device) return
    const key=target.type+':'+device
    const samples=observations.value[key]||[]
    observations.value={...observations.value,[key]:[...samples.slice(-999),{at:Date.now(),coordinates:target.coordinates}]}
  }
  const pathObservations = new Map<string, { permitId: string; since: number; confirmed: boolean }>()
  const mapAuthorizedTargets = computed(() => authorizedTargets.value.map(target => {
    const managed = registeredDevice(target)
    if (!managed) return target
    const permits = activeAdmissions(target, now.value)
    const admissions: ActiveAdmission[] = permits.map(({ permit, startsAt, endsAt }) => ({
      id: permit.id, areas: badgePermitZoneLabel(permit), scheme: badgeSchemeLabels[permit.rule.scheme],
      rule: describeBadgeRule(permit.rule), period: formatAuthorizationPeriod({ startsAt, endsAt }), operator: permit.operator,
      plan: permit.policy?.plan, rules: permit.policy?.rules,
    }))
    const runway = runwayPermission(target)
    if (runway) admissions.unshift({ id: 'runway', areas:'跑道禁区', scheme:'跑道作业授权',
      period:display(runway.start)+' 至 '+display(runway.end),rule:'同意指令后生效，退出确认或到期结束',operator:'塔台审批' })
    if (managed.kind === 'badge') {
      const person = badgeRegistry.targetFor(managed.device)
      const temporaryPerson = !person ? badgeRegistry.activePermits(managed.device.number, now.value, classifyAlarmZone(target.coordinates))
        .find(item => item.permit.temporaryPerson)?.permit.temporaryPerson : undefined
      return {
        ...target, name: person?.name || temporaryPerson?.name, employeeId: person?.temporary ? undefined : person?.id,
        department: person?.department, position: person?.position, phone: person?.phone || temporaryPerson?.phone, admissions,
      }
    }
    const vehicle = terminalRegistry.targetFor(managed.device)
    return {
      ...target,
      callSign: vehicle?.callSign, vehicleType: vehicle?.vehicleType,
      department: vehicle?.department, admissions,
    }
  }))
  const historicalSamples = [...initial.filter(alarm => alarm.status !== '未处置'), ...archived].map(seedDemoTrajectory).map(withDeviceIdentity)
  const managementFeed = computed(() => {
    const entries = new Map([...received.value, ...pending.value])
    const unresolved = [...entries.values()].filter(entry => entry.state !== 'authorized' &&
      received.value.get(entry.record.id)?.state !== 'authorized').map(entry => entry.record)
    const displayed = [...historicalSamples, ...unresolved, ...alarms.value, ...savedDispositions.value]
    return [...new Map(displayed.map(record => [record.id, record])).values()].sort(compareAlarms)
  })
  const statistics = computed(() => summarizeAlarms(managementFeed.value, now.value))
  const recentBySource = new Map<string, PendingAlarmEntry>()
  for (const entry of pending.value.values()) {
    const previous = recentBySource.get(entry.source)
    if (!previous || (triggerTimestamp(entry.record) ?? 0) >= (triggerTimestamp(previous.record) ?? 0)) recentBySource.set(entry.source, entry)
  }
  const demoTargets = [...initial, ...initialVisits].filter(alarm => alarm.status === '未处置').map((record): DemoTarget => {
    const seed = seedDemoTrajectory(captureAlarmContext(record))
    const previous = recentBySource.get(seed.id)
    const activeAlarm = previous
      ? previous.state === 'live' || (previous.state === 'authorized' && permitFor(previous.record)) ? previous.record : undefined
      : seed
    return { source: seed.id, seed, coordinates: activeAlarm?.coordinates ?? seed.coordinates, waypoints: demoWaypoints(seed), activeAlarm }
  })
  demoTargets.forEach(target => reportHeartbeat(target.seed))
  const scheduledMoves = new Map<DemoTarget, { timerId: number; dueAt: number }>()
  const authorizedMoves = new Map<string, number>()
  const authorizationExpirations = new Map<string, number>()
  const authorizationOrigins = new Map<string, { alarm: AlarmRecord; source: string }>()
  const canReviewAlarms = hasPermission(user.roles, 'security-operator')

  function isArchived(id: string) {
    return archivedIds.value.has(id)
  }

  function refreshAlarmRecords() {
    if (!syncing) {
      const signals = [...outgoing.values()].slice(0, 20)
      syncing = api<AlarmFeed>('alarm-feed', { cursor, signalCursor, signals }).then(delta => {
        if (disposed) return false
        for (const item of signals) {
          if (outgoing.get(item.record.id) === item) outgoing.delete(item.record.id)
        }
        if (delta.signals.length || delta.records.length) {
          const next = new Map(received.value)
          for (const item of delta.signals) next.set(item.record.id, item)
          for (const record of delta.records) next.delete(record.id)
          received.value = next
          loadRecords(delta.records)
        }
        signalCursor = delta.signalCursor
        cursor = delta.cursor
        return true
      }).catch(() => false).finally(() => { syncing = undefined })
    }
    return syncing
  }

  function loadRecords(records: AlarmRecord[] = []) {
    now.value = Date.now()
    savedDispositions.value = archiveStore.merge(records)
    pending.value = new Map([...pending.value, ...archiveStore.readPending().map(entry => [entry.record.id, entry] as const)])
    publishActiveAlarms()
  }

  function syncAlarmStorage(event: StorageEvent) {
    if (event.key === archiveStore.key || event.key === null) loadRecords()
    else if (event.key.startsWith(archiveStore.pendingPrefix)) {
      const entry = archiveStore.readPendingEntry(event.key)
      if (!entry) return
      pending.value = new Map(pending.value).set(entry.record.id, entry)
      now.value = Date.now()
      publishActiveAlarms()
    }
  }

  function trackAlarm(record: AlarmRecord, source: string, state: PendingAlarmEntry['state']) {
    if (isArchived(record.id)) return
    const entry = archiveStore.savePending({ record: withDeviceIdentity(record), source, state })
    pending.value = new Map(pending.value).set(record.id, entry)
    if (canReviewAlarms && !initial.some(seed => seed.id === record.id) && !initialVisits.some(seed => seed.id === record.id)) {
      outgoing.set(record.id, entry)
    }
    now.value = Date.now()
  }

  function registeredDevice(target: Pick<AlarmRecord, 'type' | 'badgeNumber' | 'terminalNumber'>) {
    if (target.type === '人员') {
      const device = badgeRegistry.get(target.badgeNumber)
      if (device) return { device, kind: 'badge' as const }
    } else if (target.type === '车辆') {
      const device = terminalRegistry.get(target.terminalNumber)
      if (device) return { device, kind: 'terminal' as const }
    }
  }

  type LocatedDevice = Pick<AlarmRecord, 'type' | 'badgeNumber' | 'terminalNumber' | 'coordinates'>

  function assessAdmission(target: LocatedDevice, at = Date.now(), sample = false) {
    const device = target.type === '人员' ? target.badgeNumber : target.type === '车辆' ? target.terminalNumber : undefined
    if (!device) return {}
    const key = target.type + ':' + device
    if (!validLocation(target.coordinates)) {
      if (sample) pathObservations.delete(key)
      return { violation: { kind: 'quality', severity: '一般' } as SpatialViolation }
    }
    const zone = classifyAlarmZone(target.coordinates)
    const matches = !zone ? [] : target.type === '人员' ? badgeRegistry.activePermits(target.badgeNumber, at, zone)
      : terminalRegistry.activePermits(target.terminalNumber, at, zone)
    const active = matches[0]
    const violation = active && evaluateSpatial(active.permit.policy?.rules ?? [], target.coordinates, 'valid')
    if (violation?.kind !== 'route' || violation.rule?.kind !== 'route' || violation.rule.confirmSeconds === 0) {
      if (sample) pathObservations.delete(key)
      return { active, violation }
    }
    const previous = pathObservations.get(key)
    const since = previous?.permitId === active.permit.id ? previous.since : at
    const confirmed = previous?.permitId === active.permit.id && previous.confirmed ||
      (sample && at - since >= violation.rule.confirmSeconds * 1000)
    if (sample) pathObservations.set(key, { permitId: active.permit.id, since, confirmed })
    return { active, violation: confirmed ? violation : undefined }
  }

  function runwayPermission(target:LocatedDevice) {
    const device=registeredDevice(target)?.device
    if (!device?.enabled || runwayError.value || !validLocation(target.coordinates)) return
    const permit=board.value?.permit
    if (matchesPermit(permit,target.type+':'+device.number,classifyAlarmZone(target.coordinates),minute())) return permit
  }

  function permitFor(target: LocatedDevice, sample = false) {
    const { active, violation } = assessAdmission(target, Date.now(), sample)
    if(violation || active) return violation ? undefined : active
    const runway=runwayPermission(target)
    if(runway) return {endsAt:Date.parse(runway.end+':00+08:00')}
  }

  function activeAdmissions(target: AuthorizedTarget, at: number): { permit: AdmissionPermit; startsAt: number; endsAt: number }[] {
    const zone = classifyAlarmZone(target.coordinates)
    if (!zone) return []
    return target.type === '人员' ? badgeRegistry.activePermits(target.badgeNumber, at, zone)
      : terminalRegistry.activePermits(target.terminalNumber, at, zone)
  }

  function reportHeartbeat(target: Pick<AlarmRecord, 'type' | 'badgeNumber' | 'terminalNumber'>) {
    if (target.type === '人员') badgeRegistry.reportHeartbeat(target.badgeNumber)
    if (target.type === '车辆') terminalRegistry.reportHeartbeat(target.terminalNumber)
  }

  function captureAlarmContext(alarm: AlarmRecord): AlarmRecord {
    const now = Date.now()
    if (alarm.type === '人员' || alarm.type === '车辆') {
      const { active, violation } = assessAdmission(alarm, now)
      const ruleContext = alarm.ruleContext ?? { trigger: violation?.kind ?? 'unauthorized', authorizationId: active?.permit.id,
        plan: active?.permit.policy?.plan, rules: active?.permit.policy?.rules ?? [], rule: violation?.rule, distance: violation?.distance,
        position: alarm.coordinates, quality: violation?.kind === 'quality' ? 'invalid' as const : 'valid' as const }
      alarm = { ...alarm, calendarContext: undefined, ruleContext }
      if (ruleContext.trigger !== 'unauthorized') {
        const severity = Math.max(Number(alarm.severity === '严重'), Number(violation?.severity === '严重')) ? '严重' : '一般'
        alarm = { ...alarm, severity, highestSeverity: alarm.highestSeverity === '严重' ? '严重' : severity,
          summary: alarm.type + triggerLabels[ruleContext.trigger] + (ruleContext.rule ? ' · ' + ruleContext.rule.name : '') }
      }
    }
    if (alarm.type !== '车辆' || !alarm.terminalNumber || alarm.zone === '缓冲区') return alarm
    const vehicle = terminalRegistry.targetFor(terminalRegistry.get(alarm.terminalNumber))
    return {
      ...alarm, callSign: vehicle?.callSign ?? null,
      vehicleType: vehicle?.vehicleType, vehicleContext: {
        bound: Boolean(vehicle), vehicleId: vehicle?.id, department: vehicle?.department,
        admission: terminalRegistry.admissionStatus(alarm.terminalNumber, now, alarm.zone) === '无法判定' ? '无法判定' : '未准入',
      },
    }
  }

  function withDeviceIdentity(alarm: AlarmRecord) {
    if (alarm.type === '车辆') {
      const vehicle = terminalRegistry.targetFor(terminalRegistry.get(alarm.terminalNumber))
      if (vehicle && (!alarm.vehicleContext?.vehicleId || alarm.vehicleContext.vehicleId === vehicle.id))
        return { ...alarm, callSign: vehicle.callSign, vehicleType: vehicle.vehicleType, department: vehicle.department }
    }
    if (alarm.type !== '人员') return alarm
    const badge = badgeRegistry.get(alarm.badgeNumber)
    if (!badge) return alarm
    const person = badgeRegistry.targetFor(badge)
    return { ...alarm, name: person?.name ?? null, phone: person?.phone, department: person?.department }
  }

  // 旧记录可能尚未保存联系方式或部门，仅在打开信息窗时补齐。
  function alarmIdentity(record: AlarmRecord) {
    if (record.department || record.phone || stationDetected(record)) return record
    return withDeviceIdentity(record)
  }

  function publishActiveAlarms() {
    departed.value = demoTargets.flatMap(({ seed, coordinates, source }): OutsideDetection[] => {
      if (isAerial(seed.type) || !stationDetected(seed) || classifyAlarmZone(coordinates)) return []
      return [{ id: source, type: seed.type === '人员' ? '人员' : '车辆', coordinates }]
    })
    alarms.value = demoTargets.flatMap(({ activeAlarm }) => {
      if (!activeAlarm || isArchived(activeAlarm.id)) return []
      const state = pending.value.get(activeAlarm.id)?.state
      if (received.value.get(activeAlarm.id)?.state === 'authorized') return []
      return !state || state === 'live' ? [withDeviceIdentity(activeAlarm)] : []
    })
  }

  function scheduleMove(target: DemoTarget) {
    const now = performance.now()
    const pending = [...scheduledMoves.values()]
    const available = MOVE_DELAYS.filter(delay => delay !== target.lastDelay
      && pending.every(move => Math.abs(move.dueAt - (now + delay)) >= MIN_MOVE_SEPARATION))
    const delay = randomChoice(available.length ? available : MOVE_DELAYS)
    target.lastDelay = delay

    const timerId = window.setTimeout(() => {
      scheduledMoves.delete(target)
      const previous = target.activeAlarm
      const closed = moveDemoTarget(target)
      const alarm = target.activeAlarm
      if (!alarm) assessAdmission({ ...target.seed, coordinates: target.coordinates }, Date.now(), true)
      if (alarm && (alarm.type === '人员' || alarm.type === '车辆')) {
        const { active, violation } = assessAdmission(alarm, Date.now(), true)
        const oldTrigger = previous?.ruleContext?.trigger ?? 'unauthorized'
        const newTrigger = violation?.kind ?? 'unauthorized'
        const changed = previous && (oldTrigger !== newTrigger || previous.ruleContext?.rule?.id !== violation?.rule?.id ||
          (newTrigger !== 'unauthorized' && previous.ruleContext?.plan?.versionId !== active?.permit.policy?.plan?.versionId))
        if (changed) {
          recordRecovery(previous, target.source)
          target.activeAlarm = captureAlarmContext({ ...alarm, ...airportDateTime(Date.now()), id: newAlarmId(), ruleContext: undefined })
        } else target.activeAlarm = captureAlarmContext(alarm)
      } else if (alarm && alarm.id !== previous?.id) {
        target.activeAlarm = captureAlarmContext(alarm)
      }
      reportHeartbeat(target.seed)
      if (closed) recordRecovery(closed, target.source)
      if (promoteTrackedDevice(target)) return
      if (target.activeAlarm && target.activeAlarm.id !== previous?.id) trackAlarm(target.activeAlarm, target.source, 'live')
      // 离开对应告警范围后继续模拟移动，重新进入时再生成告警。
      publishActiveAlarms()
      scheduleMove(target)
    }, delay)
    scheduledMoves.set(target, { timerId, dueAt: now + delay })
  }

  function startAuthorizedMovement(initialTarget: AuthorizedTarget) {
    const zone = classifyAlarmZone(initialTarget.coordinates)
    const waypoints = demoWaypoints(initialTarget).filter(point => classifyAlarmZone(point) === zone)
    const previousPoints = waypoints.filter(point => point !== initialTarget.coordinates).slice(0, 2).reverse()
    let target: AuthorizedTarget = {
      ...initialTarget,
      trajectory: initialTarget.trajectory ?? [authorizedEntryPoint, ...previousPoints, initialTarget.coordinates],
    }
    authorizedTargets.value = [...authorizedTargets.value.filter(item => item.id !== target.id), target]
    observe(target)

    function scheduleNextMove() {
      const timerId = window.setTimeout(() => {
        const coordinates = randomChoice(waypoints.filter(point => point !== target.coordinates))
        target = { ...target, trajectory: appendTrajectory(target.trajectory ?? [target.coordinates], coordinates), coordinates }
        reportHeartbeat(target)
        observe(target)
        authorizedTargets.value = authorizedTargets.value.map(item => item.id === target.id ? target : item)
        const permit = permitFor(target, true)
        if (!permit) {
          endTrackedAuthorization(target.id)
          return
        }
        scheduleAuthorizationEnd(target.id, permit.endsAt)
        scheduleNextMove()
      }, randomChoice(MOVE_DELAYS))
      authorizedMoves.set(target.id, timerId)
    }
    if (previousPoints.length) scheduleNextMove()
  }

  function endTrackedAuthorization(id: string) {
    const authorized = authorizedTargets.value.find(item => item.id === id)
    if (!authorized) return false

    const origin = authorizationOrigins.get(id)
    const original = origin?.alarm
    const identity = authorized.type === '人员'
      ? { badgeNumber: authorized.badgeNumber, name: authorized.name }
      : { terminalNumber: authorized.terminalNumber, callSign: authorized.callSign }
    const detected = alarmAtPosition({
      ...original,
      ...identity,
      ...airportDateTime(Date.now()),
      id: newAlarmId(),
      type: authorized.type,
      status: '未处置',
      coordinates: authorized.coordinates,
      trajectory: authorized.trajectory,
      trackSamples: undefined,
      riskHistory: undefined,
      highestSeverity: undefined,
      disposition: undefined,
      snapshotUrl: authorized.snapshotUrl,
      cameraStreamUrl: authorized.cameraStreamUrl,
      speed: original?.speed ?? 0,
      heading: original?.heading ?? 0,
      confidence: original?.confidence ?? 0,
      ruleContext: undefined,
      source: original?.source ?? '授权管理',
      advice: original?.advice ?? '请核实目标是否已离开管制区域。',
    })

    window.clearTimeout(authorizationExpirations.get(id))
    window.clearTimeout(authorizedMoves.get(id))
    authorizationExpirations.delete(id)
    authorizedMoves.delete(id)
    authorizationOrigins.delete(id)
    authorizedTargets.value = authorizedTargets.value.filter(item => item.id !== id)

    if (detected) {
      const seed = seedDemoTrajectory(captureAlarmContext(detected))
      const source = origin?.source ?? seed.id
      const target: DemoTarget = { source, seed, coordinates: seed.coordinates, waypoints: demoWaypoints(seed), activeAlarm: seed }
      demoTargets.push(target)
      trackAlarm(seed, source, 'live')
      publishActiveAlarms()
      scheduleMove(target)
    }
    return true
  }

  function canRevokeAuthorization(target: AuthorizedTarget) {
    return target.type === '人员' ? badgeRegistry.permissions.authorize : terminalRegistry.permissions.authorize
  }

  function revokeAuthorization(id: string, permitId: string) {
    const target = authorizedTargets.value.find(item => item.id === id)
    if (!target || !canRevokeAuthorization(target)) return false
    if (!activeAdmissions(target, Date.now()).some(({ permit }) => permit.id === permitId)) return false
    const reason = '监测大屏取消授权'
    return target.type === '人员'
      ? Boolean(target.badgeNumber && badgeRegistry.revoke(target.badgeNumber, permitId, reason).ok)
      : Boolean(target.terminalNumber && terminalRegistry.revoke(target.terminalNumber, permitId, reason).ok)
  }

  function scheduleAuthorizationEnd(id: string, endsAt: number) {
    window.clearTimeout(authorizationExpirations.get(id))
    authorizationExpirations.set(id, window.setTimeout(() => {
      const target = authorizedTargets.value.find(item => item.id === id)
      const permit = target && permitFor(target)
      if (permit) return scheduleAuthorizationEnd(id, permit.endsAt)
      endTrackedAuthorization(id)
    }, Math.max(0, endsAt - Date.now())))
  }

  function startTrackedAuthorization(alarm: AlarmRecord, source: string, endsAt: number) {
    if (alarm.type !== '人员' && alarm.type !== '车辆') return
    const id = 'authorized-' + alarm.id
    const authorization = {
      id, coordinates: alarm.coordinates,
      trajectory: [authorizedEntryPoint, ...(alarm.trajectory?.slice(1) ?? [alarm.coordinates])],
      snapshotUrl: alarm.snapshotUrl,
      cameraStreamUrl: alarm.cameraStreamUrl,
    }
    startAuthorizedMovement(alarm.type === '人员'
      ? { ...authorization, type: alarm.type, badgeNumber: alarm.badgeNumber, name: alarm.name }
      : { ...authorization, type: alarm.type, terminalNumber: alarm.terminalNumber, callSign: alarm.callSign })

    authorizationOrigins.set(id, { alarm, source })
    scheduleAuthorizationEnd(id, endsAt)
  }

  function removePendingTarget(target: DemoTarget) {
    window.clearTimeout(scheduledMoves.get(target)?.timerId)
    scheduledMoves.delete(target)
    demoTargets.splice(demoTargets.indexOf(target), 1)
  }

  function promoteTrackedDevice(target: DemoTarget) {
    const alarm = target.activeAlarm
    if (!alarm || isArchived(alarm.id)) return false
    const permit = permitFor(alarm)
    if (!permit) return false
    removePendingTarget(target)
    if (alarm.ruleContext && alarm.ruleContext.trigger !== 'unauthorized') recordRecovery(alarm, target.source)
    else if (pending.value.get(alarm.id)?.state !== 'authorized') trackAlarm(alarm, target.source, 'authorized')
    startTrackedAuthorization(withDeviceIdentity(alarm), target.source, permit.endsAt)
    publishActiveAlarms()
    return true
  }

  function recordRecovery(alarm: AlarmRecord, source: string) {
    if (isArchived(alarm.id)) {
      archiveStore.recover(alarm.id, Date.now(), alarm)
      savedDispositions.value = archiveStore.read()
      return
    }
    const record = alarm.ruleContext ? { ...alarm, ruleContext: { ...alarm.ruleContext, recoveredAt: Date.now() } } : alarm
    trackAlarm(record, source, 'closed')
  }

  function syncDevicePermissions() {
    for (const target of authorizedTargets.value) {
      const permit = permitFor(target)
      if (permit) scheduleAuthorizationEnd(target.id, permit.endsAt)
      else endTrackedAuthorization(target.id)
    }
    for (const target of [...demoTargets]) promoteTrackedDevice(target)
    publishActiveAlarms()
  }

  syncDevicePermissions()
  watch(()=>runwayError.value||JSON.stringify(board.value?.permit),syncDevicePermissions)
  for (const target of demoTargets) {
    if (target.activeAlarm && !pending.value.has(target.activeAlarm.id)) trackAlarm(target.activeAlarm, target.source, 'live')
  }
  window.addEventListener('storage', syncAlarmStorage)
  demoTargets.forEach(scheduleMove)
  watch([badgeRegistry.devices, terminalRegistry.devices, terminalRegistry.permits], () => {
    now.value = Date.now()
    syncDevicePermissions()
  }, { flush: 'sync' })

  function alarmAuthorizationPermissions(alarm: AlarmRecord) {
    if (alarm.status !== '未处置' || !alarms.value.some(record => record.id === alarm.id)) return
    if (alarm.type === '人员' && badgeRegistry.canGrant(alarm.badgeNumber)) return badgeRegistry.permissions
    if (alarm.type === '车辆' && terminalRegistry.canGrant(alarm.terminalNumber)) return terminalRegistry.permissions
  }

  function alarmAuthorizationOptions(alarm: AlarmRecord): AlarmAuthorizationOptions | undefined {
    if (alarm.type !== '人员' && alarm.type !== '车辆') return
    const permissions = alarmAuthorizationPermissions(alarm)
    if (!permissions) return
    return {
      temporary: permissions.temporary,
      plans: permissions.scheme ? availablePlans(alarm.type).map(({ plan, version }) => ({
        id: plan.id, versionId: version.id, name: version.name,
      })) : undefined,
    }
  }

  function authorizeAlarm(alarm: AlarmRecord, action: AlarmAuthorizationAction) {
    if ((alarm.type !== '人员' && alarm.type !== '车辆') || alarm.zone === '缓冲区') return false
    const permissions = alarmAuthorizationPermissions(alarm)
    const temporary = action.type === 'authorize'
    if (temporary) {
      if (!permissions?.temporary || !temporaryMinutes.includes(action.minutes)) return false
    } else if (!permissions?.scheme) return false

    const rule = temporary ? { scheme: 'temporary' as const, hours: action.minutes / 60 }
      : availablePlans(alarm.type).find(({ plan, version }) => plan.id === action.planId && version.id === action.versionId)?.version.time
    if (!rule) return false
    const policy: AdmissionPolicyInput = temporary ? { mode: 'temporary' } : { mode: 'scheme', planId: action.planId, versionId: action.versionId }
    const zones = temporary ? alarm.zone : defaultAdmissionZones
    const note = temporary ? '监测大屏临时授权' : '监测大屏方案授权'
    return alarm.type === '人员'
      ? Boolean(alarm.badgeNumber && badgeRegistry.authorize(alarm.badgeNumber, zones, rule, note, undefined, policy).ok)
      : Boolean(alarm.terminalNumber && terminalRegistry.authorize(alarm.terminalNumber, zones, rule, note, undefined, policy).ok)
  }

  async function applyAlarmAction(selected: AlarmRecord, action: AlarmAction) {
    const authorizing = action.type === 'authorize' || action.type === 'authorize-plan'
    if (selected.status !== '未处置' || (!authorizing && !canReviewAlarms)) return false
    if (isArchived(selected.id)) return false
    const target = demoTargets.find(item => item.activeAlarm?.id === selected.id)
    const pendingRecord = managementFeed.value.find(item => item.id === selected.id && item.status === '未处置')
    if (!pendingRecord) return false
    const latest = withDeviceIdentity(target?.activeAlarm ?? pendingRecord)
    if (authorizing) return authorizeAlarm(latest, action)

    if (action.type === 'false-alarm' && !falseAlarmReasons.includes(action.reason ?? '')) return false
    if ((action.note?.length ?? 0) > 500) return false
    try {
      const result = await api<{ saved: boolean; record: AlarmRecord }>('alarm-review', {
        record: latest, action: action.type, reason: action.reason, note: action.note,
      })
      if (disposed) return false
      loadRecords([result.record])
      return result.saved
    } catch {
      return false
    }
  }

  const timer = window.setInterval(() => {
    now.value = Date.now()
    badgeRegistry.recordExpirations(now.value)
    terminalRegistry.recordExpirations(now.value)
    syncDevicePermissions()
    syncPendingAdmissions(user)
  }, 4000)

  const poll = hasPermission(user.roles, 'monitor-viewer') || hasPermission(user.roles, 'alarm-viewer')
    ? window.setInterval(refreshAlarmRecords, 3000) : undefined
  onScopeDispose(() => {
    disposed = true
    window.clearInterval(poll)
    window.clearInterval(timer)
    window.removeEventListener('storage', syncAlarmStorage)
    authorizedMoves.forEach(timerId => window.clearTimeout(timerId))
    authorizationExpirations.forEach(timerId => window.clearTimeout(timerId))
    scheduledMoves.forEach(move => window.clearTimeout(move.timerId))
    scheduledMoves.clear()
  })
  function spatialStatus(kind: '人员' | '车辆', device: string) {
    const matches = (item: LocatedDevice) => item.type === kind && (kind === '人员' ? item.badgeNumber : item.terminalNumber) === device
    const violation = alarms.value.find(alarm => matches(alarm) && alarm.ruleContext?.trigger !== 'unauthorized')?.ruleContext
    if (violation) return triggerLabels[violation.trigger]
    return authorizedTargets.value.some(matches) ? '正常' : '无法判定'
  }

  return { now, statistics, alarms, outsideTargets, alarmIdentity, managementFeed, observations, authorizedTargets: mapAuthorizedTargets, spatialStatus, alarmAuthorizationOptions, canReviewAlarms,
    canRevokeAuthorization, applyAlarmAction, refreshAlarmRecords, revokeAuthorization }
}

export type RealtimeState = ReturnType<typeof useRealtime>
