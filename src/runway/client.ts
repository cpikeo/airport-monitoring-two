import { shallowRef, ref, watch } from 'vue'
import { airportState, airportStorageKey, employeeRecords, newLocalId } from '../services/airportStore'
import { currentDirectory, maySignIn, profileFor } from '../services/directoryRegistry'
import { roleGrants, effectivePermissionIds } from '../services/systemRoles'
import { vehicleRecords } from '../services/vehicleRegistry'
import { type Board, type Job, type Form, type Action, type Right, type Member, permissions } from './domain'
const key = 'airport-runway-session'
export const board = shallowRef<Board>()
export const directoryReadOnly = ref(false)
export const problem = ref('')
export const sending = ref(false)
export const message = ref('')
let timer = 0
export function notice(s: string) {
  message.value = s
  clearTimeout(timer)
  timer = window.setTimeout(() => (message.value = ''), 3000)
}
export async function api<T>(op: string, body: unknown = {}): Promise<T> {
  const response = await fetch('/api/runway/' + op, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (sessionStorage.getItem(key) || ''),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  })
  if (!response.headers.get('content-type')?.includes('json')) throw Error('跑道业务服务未启动')
  const value = await response.json()
  if (!response.ok) throw Error(value.error || '请求失败')
  return value
}
export const challenge = (account: string, password: string) =>
  api<{ id: string; code?: string }>('challenge', { account, password })
export async function signIn(id: string, code: string, verifier?: unknown) {
  const result = await api<{ token: string }>('login', { id, code: code.trim(), verifier })
  disconnect()
  sessionStorage.setItem(key, result.token)
}
export async function mobileLogin(id: string, code: string) {
  await signIn(id, code)
  await api('bootstrap', directory())
  connect(false)
}
function directory() {
  const state = airportState.value
  const people: Member[] = employeeRecords()
    .filter((e) => !e.deletedAt && e.status === '在职')
    .map((e) => ({
      id: e.id,
      name: e.name,
      unit: e.department,
      device: state.badges?.records.find((d) => d.enabled && d.personId === e.id)?.number,
    }))
  const vehicles = vehicleRecords().map((v) => ({
    id: v.id,
    name: v.callSign,
    unit: v.department,
    device: state.terminals?.records.find((d) => d.enabled && d.vehicleId === v.id)?.number,
  }))
  const accounts = currentDirectory()
    .accounts.filter((a) => maySignIn(a))
    .map((a) => {
      const person = a.protected ? 'root' : a.employeeId || 'account:' + a.id
      const name = profileFor(a).name
      if (!people.some((m) => m.id === person)) people.push({ id: person, name, unit: a.department })
      const grants = effectivePermissionIds(roleGrants(a.roleIds))
      return {
        id: a.id,
        admin: false,
        person,
        name,
        account: a.account,
        verifier: a.verifier,
        initial: a.mustChangePassword ? a.initialExpiresAt : undefined,
        monitor: grants.includes('monitor-viewer') || grants.includes('alarm-viewer'),
        alarmReview: grants.includes('security-operator'),
        logs: grants.includes('system-log-viewer'),
        rights: Object.keys(permissions).filter((k) => grants.includes('runway-' + k)),
        protected: a.protected,
      }
    })
    .filter((a) => !a.protected)
  return { people, vehicles, accounts }
}
let seq = 0,
  interval = 0,
  sync = false,
  previous = ''
async function publish(data: ReturnType<typeof directory>, takeover = false) {
  const sourceKey = airportStorageKey + ':runway-writer'
  const source = localStorage.getItem(sourceKey) || newLocalId()
  localStorage.setItem(sourceKey, source)
  const result = await api<{ readOnly?: boolean }>('directory', { ...data, source, takeover })
  directoryReadOnly.value = !!result.readOnly
}
export async function transferDirectory() {
  await publish(directory(), true)
  await refresh()
}
export const has = (k: Right) => !!board.value?.actor.rights.includes(k)
export async function refresh() {
  const current = ++seq
  try {
    if (!sessionStorage.getItem(key)) throw Error('请重新登录以连接跑道业务服务')
    if (sync) {
      const data = directory(),
        raw = JSON.stringify(data)
      if (previous !== raw) {
        await publish(data)
        if (current === seq) previous = raw
      }
    }
    const b = await api<Board>('state')
    if (current === seq) {
      board.value = b
      problem.value = ''
    }
  } catch (e) {
    if (current === seq) {
      problem.value = (e as Error).message
      if (problem.value.includes('重新登录')) board.value = undefined
    }
  }
}
export function connect(isAdmin: boolean) {
  clearInterval(interval)
  sync = isAdmin
  previous = ''
  void refresh()
  interval = window.setInterval(() => {
    if (!document.hidden && !sending.value) void refresh()
  }, 3000)
}
watch(airportState, () => {
  if (sync) void refresh()
})
export function disconnect() {
  clearInterval(interval)
  sync = false
  seq++
  board.value = undefined
  problem.value = ''
  message.value = ''
  directoryReadOnly.value = false
  if (sessionStorage.getItem(key)) void api('logout').catch(() => {})
  sessionStorage.removeItem(key)
}
export function commandKey(): string {
  return newLocalId()
}
export async function submit(
  action: Action,
  form: Form,
  j?: Job,
  version = j?.history.length,
  requestKey = commandKey()
) {
  if (sending.value) throw Error('正在提交，请稍候')
  sending.value = true
  try {
    const result = await api<{ id: string }>('submit', { id: j?.id, version, key: requestKey, form, action })
    await refresh()
    if (action !== 'create') notice('办理成功')
    return result.id
  } catch (error) {
    await refresh()
    throw error
  } finally {
    sending.value = false
  }
}
