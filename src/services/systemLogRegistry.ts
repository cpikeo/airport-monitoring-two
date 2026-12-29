import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { createAlarmArchive } from './alarmArchive'
import { airportAccount, readAirport, type AirportState } from './airportStore'
import { badgePermitZoneLabel, describeBadgeRule } from './badgeAuthorization'
import { hasPermission } from './systemRoles'
import type { DirectoryLog } from './directoryRegistry'
import {board} from '../runway/client'
import { stateLabel } from '../runway/domain'
import { timelineTitle } from '../runway/timeline'

export const logModules = ['跑道进出管理','场务巡检管理','人员管理', '用户管理', '部门管理', '角色管理', '权限管理', '工牌管理', '车载终端管理', '车辆管理', '授权方案管理', '节假日管理', '告警管理'] as const
type OperationModule = typeof logModules[number]
export type LogKind = 'operation' | 'login'
export interface SystemLog {
  id: string
  kind: LogKind
  module: OperationModule | '登录认证'
  at: number
  operator: string
  action: string
  target: string
  result: '成功' | '失败'
  detail: string
  client?: string
  endedAt?: number
}

export interface LogFilters { keyword: string; module: string; result: string; start: string; end: string }
type Operation = Omit<SystemLog, 'kind' | 'id'>
const maskText = (value: string) => value.replace(/(?<!\d)(1\d{2})\d{4}(\d{4})(?!\d)/g, '$1****$2')
const archive = createAlarmArchive(airportAccount)
export const systemLogArchiveKey = archive.key
export const canViewSystemLogs = (roles: readonly string[]) => hasPermission(roles, 'system-log-viewer')

function operation(source: string, id: string, { module, action, at, result, operator, target, detail }: Operation): SystemLog {
  return { id: source + ':' + id, kind: 'operation', module, action, at, result,
    operator: maskText(operator), target: maskText(target), detail: maskText(detail) }
}

type DeviceSnapshot = NonNullable<NonNullable<AirportState['terminals']>['logs'][number]['before']> |
  NonNullable<NonNullable<AirportState['badges']>['logs'][number]['before']>
function describeSnapshot(snapshot?: DeviceSnapshot) {
  if (!snapshot) return ''
  if ('rule' in snapshot) {
    const plan = snapshot.policy?.plan
    return [plan && plan.name + ' V' + plan.version + '.0', badgePermitZoneLabel(snapshot), describeBadgeRule(snapshot.rule), snapshot.revoked?.reason,
      snapshot.policy?.rules.map(rule => rule.name).join('、'),
      snapshot.expiredLogged ? '授权到期' : '', snapshot.note].filter(Boolean).join(' · ')
  }
  return [snapshot.label, snapshot.model, snapshot.enabled === undefined ? '' : snapshot.enabled ? '启用' : '禁用',
    'personId' in snapshot && snapshot.personId ? '人员 ' + snapshot.personId : '',
    snapshot.vehicleId ? '车辆 ' + snapshot.vehicleId : '', snapshot.deletedAt ? '已删除' : '', snapshot.note].filter(Boolean).join(' · ')
}

function describeDeviceChange(before?: DeviceSnapshot, after?: DeviceSnapshot) {
  const from = describeSnapshot(before)
  const to = describeSnapshot(after)
  return from && to && from !== to ? from + ' → ' + to : to || from
}

function directoryModule(log: DirectoryLog, people: ReadonlyMap<string, string>): OperationModule {
  if (['关联人员', '离职禁用账号'].includes(log.action)) return '用户管理'
  return people.has(log.subject) || /^(新增人员|编辑人员|开通账号|离职|恢复在职)$/.test(log.action) ? '人员管理' : '用户管理'
}

export function readSystemLogs(grants: readonly string[]): SystemLog[] {
  if (!canViewSystemLogs(grants)) throw new Error('当前账号没有系统日志查询权限。')
  const state = readAirport()
  const directory = state.directory
  const people = new Map(directory?.employees.map(person => [person.id, person.name]))
  const accounts = new Map(directory?.accounts.map(account => [account.id, account.account]))
  const departments = new Map(state.departments?.records.map(item => [item.id, item.name]))
  const roles = new Map(state.roles?.records.map(item => [item.id, item.label]))
  const vehicles = new Map(state.vehicles?.records.map(item => [item.id, item.callSign]))
  return [
    ...(board.value?.jobs??[]).flatMap(j=>j.history.map((e,index)=>operation('runway',j.id+'-'+index,{
      module:j.patrol?'场务巡检管理':'跑道进出管理',at:Date.parse(e.at+':00+08:00'),operator:e.by,
      action:timelineTitle(e),result:'成功',target:[e.data.otherUnit||e.data.unit||j.unit,j.applicant].filter(Boolean).join(' · '),
      detail:[stateLabel(e.from)||'新建','→',stateLabel(e.to),e.data.result].filter(Boolean).join(' ')
    }))),
    ...(directory?.logs ?? []).map(log => {
      const module = directoryModule(log, people)
      const label = module === '人员管理' ? people.get(log.subject) : accounts.get(log.subject)
      return operation('directory', log.id, { ...log, module, target: label && label !== log.subject ? label + ' · ' + log.subject : log.subject,
        result: log.ok ? '成功' : '失败' })
    }),
    ...(directory?.signIns ?? []).map((log): SystemLog => ({
      id: 'login:' + log.id, kind: 'login', module: '登录认证', at: log.at,
      operator: maskText(log.account), action: '登录', target: maskText(log.name), result: log.ok ? '成功' : '失败',
      detail: maskText(log.reason ?? ''), client: log.client, endedAt: log.endedAt,
    })),
    ...(state.departments?.logs ?? []).map(log => operation('department', log.id,
      { ...log, module: '部门管理', target: departments.get(log.departmentId) ?? log.departmentId, result: '成功' })),
    ...(state.roles?.logs ?? []).map(log => operation('role', log.id, { ...log,
      module: log.action === '分配权限' || log.action === '撤销权限' ? '权限管理' : '角色管理',
      target: roles.get(log.roleId) ?? log.roleId, result: '成功' })),
    ...(state.vehicles?.logs ?? []).map(log => operation('vehicle', log.id,
      { ...log, module: '车辆管理', target: vehicles.get(log.vehicleId) ?? log.vehicleId, result: '成功' })),
    ...(state.plans?.logs ?? []).map(log => operation('plan', log.id,
      { ...log, module: '授权方案管理', target: log.subject, result: log.detail === '监测服务未确认规则同步。' ? '失败' : '成功' })),
    ...(state.badges?.logs ?? []).map(log => operation('badge', log.id, { ...log,
      module: '工牌管理', target: log.badgeNumber,
      detail: [log.person?.name, describeDeviceChange(log.before, log.after)].filter(Boolean).join(' · ') })),
    ...(state.terminals?.logs ?? []).map(log => operation('terminal', log.id, { ...log, module: '车载终端管理',
      target: log.number, detail: [log.vehicle?.callSign, log.reason || describeDeviceChange(log.before, log.after)].filter(Boolean).join(' · ') })),
    ...(state.badges?.holidayLogs ?? []).map(log => operation('holiday', log.id,
      { ...log, module: '节假日管理', result: '成功' })),
    ...(state.holidays?.logs ?? []).map(log => operation('calendar', log.id, { ...log, module: '节假日管理' })),
    ...archive.read().flatMap(alarm => {
      const disposition = alarm.disposition
      if (!disposition) return []
      return [operation('alarm', alarm.id, { module: '告警管理', at: disposition.at, operator: disposition.operator,
        action: alarm.status === '误报' ? '标记误报' : '完成处置', target: alarm.type+' · '+alarm.time, result: '成功',
        detail: [alarm.summary, disposition.reason, disposition.note].filter(Boolean).join(' · ') })]
    }),
  ].filter(item => Boolean(formatAlarmTimestamp(item.at))).sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))
}

export function filterSystemLogs(logs: readonly SystemLog[], kind: LogKind, filters: LogFilters) {
  const term = filters.keyword.trim().toLowerCase()
  return logs.filter(log => {
    if (log.kind !== kind || (kind === 'operation' && filters.module && filters.module !== log.module) ||
      (filters.result && filters.result !== log.result)) return false
    const date = formatAlarmTimestamp(log.at).slice(0, 10)
    return (!filters.start || date >= filters.start) && (!filters.end || date <= filters.end) &&
      (!term || [log.operator, log.target, log.action, log.detail].some(value => value.toLowerCase().includes(term)))
  })
}

export function systemLogCsv(logs: readonly SystemLog[], kind: LogKind) {
  const columns = kind === 'login'
    ? ['登录时间', '账号', '姓名', '结果', '结束时间', '客户端', '说明']
    : ['操作时间', '模块', '操作', '操作人', '业务对象', '结果', '说明']
  const rows = logs.map(log => kind === 'login'
    ? [formatAlarmTimestamp(log.at), log.operator, log.target, log.result, formatAlarmTimestamp(log.endedAt), log.client ?? '', log.detail]
    : [formatAlarmTimestamp(log.at), log.module, log.action, log.operator, log.target, log.result, log.detail])
  return '\uFEFF' + [columns, ...rows].map(row => row.map(value => {
    const guarded = /^[\s\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(value) ? "'" + value : value
    return '"' + guarded.replace(/"/g, '""') + '"'
  }).join(',')).join('\r\n')
}
