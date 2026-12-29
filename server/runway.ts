import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomUUID, randomInt, pbkdf2Sync, timingSafeEqual } from 'node:crypto'
import type { Connect } from 'vite'
import { createDemoAlarms } from '../src/data/mock.ts'
import { alarmKinds, falseAlarmReasons, triggerTimestamp } from '../src/data/alarmManagement.ts'
import { seedCallSigns } from '../src/services/vehicleSigns.ts'
import { initialRunwayJobs } from './runwaySeed.ts'
import {
  transition,
  supersede,
  busyState,
  latestRunwayReport,
  expire,
  minute,
  locked,
  canRead,
  requireThat,
  permitSnapshot,
  boundDevices,
  type Actor,
  type Catalog,
  type Right,
  type Job,
  type Command,
} from '../src/runway/domain.ts'

import type { AlarmRecord } from '../src/types.ts'

function isNewSignal(record: AlarmRecord) {
  return record && typeof record.id === 'string' &&
    /^(?:[a-f0-9-]{36}|\d{13}-0\.\d+)$/.test(record.id) &&
    record.status === '未处置' && !record.disposition && alarmKinds.includes(record.type) &&
    typeof record.time === 'string' && typeof record.date === 'string' && !!triggerTimestamp(record) &&
    typeof record.summary === 'string' && ['严重', '一般'].includes(record.severity) &&
    Array.isArray(record.coordinates) && record.coordinates.length === 2 && record.coordinates.every(Number.isFinite)
}

interface Account extends Actor {
  verifier?: { salt: string; hash: string }
  initial?: number
  monitor?: boolean
  alarmReview?: boolean
}
interface Directory extends Catalog {
  accounts: Account[]
  vehicleNames?: 'callSign'
}
export function runwayApi(
  env: Record<string, string>,
  folder = '.runway',
  clock = Date.now
): Connect.NextHandleFunction {
  if (folder !== ':memory:') mkdirSync(folder, { recursive: true })
  const db = new DatabaseSync(folder === ':memory:' ? folder : folder + '/operations.sqlite')
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,data TEXT);
    CREATE TABLE IF NOT EXISTS submitted(k TEXT PRIMARY KEY,id TEXT);
    CREATE TABLE IF NOT EXISTS audit(actor TEXT,at TEXT,action TEXT);
    CREATE TABLE IF NOT EXISTS alarmSignals(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS alarmReviews(id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid TEXT,until INTEGER);`)
  function read<T>(k: string, def: T): T {
    const row = db.prepare('SELECT v FROM settings WHERE k=?').get(k)
    return row ? JSON.parse(String(row.v)) : def
  }
  const save = (k: string, v: unknown) =>
    db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(k, JSON.stringify(v))
  const store = (j: Job) => db.prepare('INSERT OR REPLACE INTO jobs VALUES (?,?)').run(j.id, JSON.stringify(j))
  const admin = env.VITE_DEMO_LOGIN_ACCOUNT || 'admin'
  const challenge = new Map<string, { id: string; code: string; until: number; hash?: string }>()
  const failures = new Map<string, number[]>()
  function execute(op: string, body: any, token: string) {
    const time = clock(),
      now = minute(time)
    const dir = read<Directory>('directory', { people: [], vehicles: [], accounts: [] })
    // 旧目录把车牌或机场编号当成名称。新档案同步前只返回呼号。
    if (dir.vehicleNames !== 'callSign') {
      for (const v of dir.vehicles) {
        v.name = seedCallSigns[v.id] || '待补呼号'
        delete v.unit
      }
    }
    const grants: Right[] = ['pre', 'entry', 'exit']
    if (read<Right[]>('grants', []).includes('direct')) grants.push('direct')
    const root: Account = {
      id: 'root',
      person: 'root',
      admin: true,
      account: admin,
      name: '系统管理员',
      rights: ['view', 'inspections', 'all', 'status', 'track', 'apply', 'patrol', ...grants],
    }
    const accounts = [root, ...dir.accounts]
    if (op === 'challenge') {
      const account = String(body.account).trim().toLowerCase()
      const u = accounts.find((a) => a.account.toLowerCase() === account)
      const recent = (failures.get(account) || []).filter((t) => time - t < 900000)
      requireThat(recent.length < 5, '尝试过多，请稍后再试')
      const v = u?.verifier
      const ok = u?.admin
        ? body.password === (env.VITE_DEMO_LOGIN_PASSWORD || 'Airport@2026')
        : v &&
          timingSafeEqual(
            Buffer.from(v.hash, 'hex'),
            pbkdf2Sync(String(body.password), Buffer.from(v.salt, 'hex'), 600000, 32, 'sha256')
          )
      if (!ok || !u) {
        if (u) failures.set(account, [...recent, time])
        throw Error('账号密码无效或尚未同步业务用户')
      }
      requireThat(!u.initial || time < u.initial, '请联系管理员重置初始密码')
      const id = randomUUID(),
        code = u.admin ? env.VITE_DEMO_SMS_CODE || '582941' : String(randomInt(100000, 1000000))
      for (const [k, c] of challenge) if (c.until <= time) challenge.delete(k)
      challenge.set(id, { id: u.id, code, until: time + 300000, hash: v?.hash })
      return { id, code: env.VITE_SHOW_DEMO_SMS_CODE === 'false' ? undefined : code }
    }
    if (op === 'login') {
      const c = challenge.get(body.id)
      challenge.delete(body.id)
      const u = accounts.find((a) => a.id === c?.id)
      requireThat(
        c && u && c.until > time && c.code === body.code && c.hash === u.verifier?.hash,
        '业务验证码无效，请重新获取'
      )
      if (u.initial) {
        const v = body.verifier
        requireThat(
          v && /^[a-f0-9]{64}$/.test(v.hash) && /^[a-f0-9]{32}$/.test(v.salt) && v.hash !== c.hash,
          '请先在平台完成初始密码修改'
        )
        u.verifier = v
        delete u.initial
        save('directory', dir)
      }
      const key = randomUUID()
      db.prepare('DELETE FROM sessions WHERE until<=?').run(time)
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(key, u.id, time + 8 * 3600000)
      return { token: key }
    }
    if (op === 'logout') {
      db.prepare('DELETE FROM sessions WHERE token=?').run(token)
      return {}
    }
    const session = db.prepare('SELECT uid FROM sessions WHERE token=? AND until>?').get(token, time)
    const user = accounts.find((a) => a.id === session?.uid)
    requireThat(user, '跑道业务登录已过期，请重新登录')
    const actor: Actor = {
      account: user.account,
      id: user.id,
      name: user.name,
      person: user.person,
      rights: user.rights,
      admin: user.admin,
      logs: user.admin || !!user.logs,
    }
    if (op === 'alarm-feed' || op === 'alarm-review') {
      requireThat(user.admin || user.monitor, '无告警查看权限')
      const dayKey = 'alarm-start:' + now.slice(0, 10)
      let startedAt = read<number>(dayKey, 0)
      if (!startedAt) {
        startedAt = time
        save(dayKey, startedAt)
      }
      if (op === 'alarm-feed') {
        // 仅同步本地模拟器新触发的事件。重复采样不新增记录，终态不回退。
        if (body.signals?.length) {
          requireThat(user.admin || user.alarmReview, '无告警上报权限')
          requireThat(Array.isArray(body.signals) && body.signals.length <= 20, '告警批次无效')
          for (const { record, state } of body.signals) {
            requireThat(isNewSignal(record) && ['live', 'closed', 'authorized'].includes(state), '告警数据无效')
            if (db.prepare('SELECT 1 FROM alarmReviews WHERE id=?').get(record.id)) continue
            const prior = db.prepare('SELECT data FROM alarmSignals WHERE id=?').get(record.id)
            if (prior && (state === 'live' || JSON.parse(String(prior.data)).state !== 'live')) continue
            db.prepare('INSERT OR REPLACE INTO alarmSignals(id,data) VALUES (?,?)')
              .run(record.id, JSON.stringify({ record, state }))
          }
        }
        const signalCursor = Number.isSafeInteger(body.signalCursor) ? body.signalCursor : 0
        const signals = db.prepare('SELECT seq, data FROM alarmSignals WHERE seq > ? ORDER BY seq').all(signalCursor)
        const cursor = Number.isSafeInteger(body.cursor) && body.cursor >= 0 ? body.cursor : 0
        const rows = db.prepare('SELECT rowid, data FROM alarmReviews WHERE rowid > ? ORDER BY rowid').all(cursor)
        return {
          startedAt, cursor: rows.at(-1)?.rowid ?? cursor,
          signalCursor: signals.at(-1)?.seq ?? signalCursor,
          signals: signals.map(row => JSON.parse(String(row.data))),
          records: rows.map(row => JSON.parse(String(row.data))),
          samples: body.cursor === undefined ? createDemoAlarms(startedAt) : undefined,
        }
      }
      requireThat(user.admin || user.alarmReview, '无告警处置权限')
      const { action, record, reason, note = '' } = body
      requireThat(action === 'resolve' || action === 'false-alarm', '无效处置方式')
      requireThat(action !== 'false-alarm' || falseAlarmReasons.includes(reason), '请选择误报原因')
      requireThat(typeof note === 'string' && note.length <= 500, '处置说明限 500 字')
      requireThat(record && typeof record.id === 'string' && record.id.trim() && record.id.length <= 180 &&
        record.status === '未处置' && alarmKinds.includes(record.type) && typeof record.time === 'string' &&
        Array.isArray(record.coordinates) && record.coordinates.length === 2 && record.coordinates.every(Number.isFinite),
        '告警数据无效')
      const seed = createDemoAlarms(startedAt).initial.find(item => item.id === record.id)
      if (seed) {
        requireThat(seed.status === '未处置' && record.type === seed.type, '告警状态已变化')
        record.date = seed.date
        record.time = seed.time
      }
      const signal = db.prepare('SELECT data FROM alarmSignals WHERE id=?').get(record.id)
      if (signal) {
        const prior = JSON.parse(String(signal.data))
        requireThat(prior.state !== 'authorized' && prior.record.type === record.type, '告警状态已变化')
        record.date = prior.record.date
        record.time = prior.record.time
      }
      const reviewed = {
        ...record, status: action === 'resolve' ? '已处置' : '误报',
        disposition: { action, previousStatus: '未处置', operator: actor.name, at: time,
          reason: action === 'false-alarm' ? reason : undefined, note: note.trim() },
      }
      // 事件编号唯一。并发请求仅首次写入，后续请求取回已生效的结果。
      const result = db.prepare('INSERT OR IGNORE INTO alarmReviews VALUES (?,?)').run(record.id, JSON.stringify(reviewed))
      if (result.changes) {
        db.prepare('DELETE FROM alarmSignals WHERE id=?').run(record.id)
        return { saved: true, record: reviewed }
      }
      const existing = db.prepare('SELECT data FROM alarmReviews WHERE id=?').get(record.id)!
      return { saved: false, record: JSON.parse(String(existing.data)) }
    }
    if (op === 'bootstrap' && (!user.admin || dir.people.length)) return {}
    if (op === 'directory' || op === 'bootstrap') {
      requireThat(user.admin, '无配置权限')
      // Only one platform browser publishes local directory changes. A new
      // browser must not silently replace managed accounts with seed data.
      if (op === 'directory') {
        const writer = read<string>('writer', '')
        requireThat(typeof body.source === 'string' && body.source.length >= 12, '缺少档案同步来源')
        if (writer && writer !== body.source && body.takeover !== true) return { readOnly: true }
        save('writer', body.source)
      }
      const next: Directory = { accounts: body.accounts, people: body.people, vehicles: body.vehicles, vehicleNames: 'callSign' }
      requireThat(
        next.accounts.every((a) => !a.admin && a.id !== 'root' && a.account !== admin),
        '无效的业务账号'
      )
      for (const old of dir.accounts)
        if (!next.accounts.some((a) => a.id === old.id && a.verifier?.hash === old.verifier?.hash))
          db.prepare('DELETE FROM sessions WHERE uid=?').run(old.id)
      save('directory', next)
      return {}
    }
    if (op === 'grants') {
      requireThat(
        user.admin && Array.isArray(body) && body.every((r) => ['direct', 'pre', 'entry', 'exit'].includes(r)),
        '无配置权限'
      )
      save('grants', body)
      db.prepare('INSERT INTO audit VALUES (?,?,?)').run(user.account, now, JSON.stringify(body))
      return {}
    }
    const jobs = db
      .prepare('SELECT data FROM jobs ORDER BY rowid DESC')
      .all()
      .map((row) => JSON.parse(String(row.data)) as Job)
    // The request transaction serializes simultaneous first logins across all three clients.
    if (op === 'state' && user.admin && !jobs.length && dir.people.length &&
        env.VITE_RUNWAY_SEED_DATA === 'true' && !read('runwayInitialized', false)) {
      const initial = initialRunwayJobs(actor, dir, now)
      for (const job of initial) store(job)
      jobs.push(...initial.reverse())
      save('runwayInitialized', true)
    }
    for (const job of jobs) {
      const prior = job.state
      expire(job, now)
      if (prior !== job.state) store(job)
    }
    if (op === 'submit') {
      const cmd = body as Command
      requireThat(typeof cmd.key === 'string' && cmd.key.length >= 12, '缺少提交凭证')
      const key = user.id + ':' + cmd.key
      const sent = db.prepare('SELECT id FROM submitted WHERE k=?').get(key)
      if (sent) return { id: sent.id }
      const j = transition(jobs, actor, dir, cmd, now)
      if (j.id !== cmd.id && cmd.id) {
        const original = jobs.find(job => job.id === cmd.id)!
        store(supersede(original, j, actor, now))
      }
      store(j)
      db.prepare('INSERT INTO submitted VALUES (?,?)').run(key, j.id)
      return { id: j.id }
    }
    requireThat(op === 'state', '无效请求')
    const lock = jobs.find(locked)
    const rights = actor.rights
    const roster = rights.some((r) => ['apply', 'patrol', 'entry', 'exit'].includes(r))
    const permit = user.admin || user.monitor ? permitSnapshot(lock, dir, now) : undefined
    const visibleLock = lock && rights.includes('status') && canRead(lock, user) ? lock : undefined
    const visibleJobs = jobs.filter((j) => canRead(j, user))
    // 只投影展示字段，保留原业务记录及申请时的设备绑定快照。
    const fleet = new Map(dir.vehicles.map(vehicle => [vehicle.id, vehicle]))
    const callSign = (id: string) => fleet.get(id)?.name ?? seedCallSigns[id] ?? '已移除车辆'
    for (const job of visibleJobs) {
      for (const vehicle of job.vehicles) {
        vehicle.name = callSign(vehicle.id)
        vehicle.unit = fleet.get(vehicle.id)?.unit
      }
      for (const event of job.history) {
        if (!actor.logs) event.account = ''
        if (event.vehicles) {
          const ids = event.data.vehicles ?? job.vehicles.map(v => v.id)
          event.vehicles = ids.map(callSign).join('、') || '—'
        }
      }
    }
    return {
      actor,
      now,
      grants: user.admin ? grants : [],
      busy: busyState(lock, now),
      runwayReport: rights.includes('status') ? latestRunwayReport(jobs) : undefined,
      permit,
      lock: visibleLock,
      boundDevices: visibleLock ? boundDevices(visibleLock, dir) : undefined,
      jobs: visibleJobs,
      people: roster ? dir.people : [],
      vehicles: roster ? dir.vehicles : [],
    }
  }
  return async (req, res, next) => {
    if (!req.url?.startsWith('/api/runway/')) return next()
    res.setHeader('Content-Type', 'application/json;charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      requireThat(req.method === 'POST' && req.headers['content-type'] === 'application/json', '无效请求')
      let raw = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        raw += part
        requireThat(raw.length < 2000000, '请求过大')
      }
      const payload = JSON.parse(raw)
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = execute(req.url.slice(12), payload, req.headers.authorization?.slice(7) || '')
        db.exec('COMMIT')
        res.end(JSON.stringify(result))
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    } catch (error) {
      res.statusCode = 400
      res.end(JSON.stringify({ error: error instanceof Error ? error.message : '提交失败' }))
    }
  }
}
