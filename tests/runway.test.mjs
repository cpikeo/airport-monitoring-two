import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, pbkdf2Sync } from 'node:crypto'
import { createServer } from 'node:http'
import { runwayApi } from '../server/runway.ts'
import {
  transition,
  supersede,
  minute,
  next,
  usage,
  overdue,
  locked,
  expire,
  emptyForm,
  entryChecks,
  exitChecks,
  last,
  total,
  permitSnapshot,
  matchesPermit,
  canRead,
} from '../src/runway/domain.ts'

const dir = {
  people: [
    { id: 'p', name: '周宁', device: 'P1' },
    { id: 'tower', name: '值班员' },
  ],
  vehicles: [{ id: 'car', name: '巡检车', device: 'V1' }],
}
const staff = { id: 'worker', name: '周宁', account: 'worker', rights: ['patrol', 'apply'] }
const tower = { id: 'tower', name: '值班员', account: 'tower', rights: ['all', 'view', 'pre', 'entry', 'exit'] }
const day = '2026-12-16T'
const t = (mm) => day + '08:' + String(mm).padStart(2, '0')
const form = {
  people: ['p'],
  vehicles: ['car'],
  unit: '场务',
  reason: '例行检查',
  start: t(10),
  end: t(45),
  causes: ['巡视', '驱鸟'],
}
const allow = { result: '同意', people: ['tower'], items: entryChecks }
const leave = { time: t(36), items: ['助航灯光正常'], result: '是', code: '6/6/6' }
const release = { result: '确认退出', people: ['tower'], items: exitChecks }
function workflow() {
  const jobs = []
  let j
  function act(action, data = {}, time = 0, actor = action === 'review' ? tower : staff) {
    const updated = transition(
      jobs,
      actor,
      dir,
      { id: j?.id, version: j?.history.length, action, form: { ...emptyForm(), ...data } },
      t(time)
    )
    jobs[0] = j = updated
    return j
  }
  return {
    act,
    get job() {
      return j
    },
  }
}
function entry(w) {
  w.act('pre', form)
  w.act('review', { result: '同意' })
  w.act('linked', { time: t(10) })
  w.act('review', allow, 3)
}
test('逾期待进入仅允许进入确认人员核实后终止，保留原因，已进入或过期版本不可解除', () => {
  const w = workflow()
  entry(w)
  const proof = { result: '已核实未进入', note: '已与现场核实，作业取消' }
  const version = w.job.history.length
  assert.throws(() => w.act('terminate', proof, 44, tower))
  assert.throws(() => w.act('terminate', proof, 46, staff))
  assert.throws(() => w.act('terminate', { ...proof, result: '' }, 46, tower))
  assert.throws(() => w.act('terminate', { ...proof, note: ' ' }, 46, tower))
  assert.equal(locked(w.job), true)
  const j = w.act('terminate', proof, 46, tower)
  assert.equal(locked(j), false)
  assert.equal(j.released, t(46))
  assert.equal(j.entered, undefined)
  assert.equal(next(j), undefined)
  assert.equal(j.history.at(-1).data.note, proof.note)
  assert.equal(j.history.at(-1).by, tower.name)
  assert.throws(() => transition([j], tower, dir, { id: j.id, version, action: 'terminate', form: proof }, t(47)), /已更新/)
  const occupied = workflow()
  entry(occupied)
  occupied.act('instruction', { time: t(12) }, 12)
  assert.throws(() => occupied.act('terminate', proof, 46, tower))
  assert.equal(locked(occupied.job), true)
})

test('申请可从当前分钟开始，结束严格晚于开始，关联进入时间也不能回填', () => {
  for (const action of ['pre', 'direct']) {
    const user = { ...staff, rights: [...staff.rights, 'direct'] }
    const apply = (start, end) => workflow().act(action, { ...form, start, end }, 10, user)
    assert.throws(() => apply(t(9), t(11)), /早于当前时间/)
    assert.throws(() => apply(t(10), t(10)), /结束时间/)
    assert.throws(() => apply(t(12), t(11)), /结束时间/)
    assert.equal(apply(t(10), t(11)).start, t(10))
    assert.equal(apply(day + '23:59', '2026-12-17T00:00').end, '2026-12-17T00:00')
  }
  const w = workflow()
  w.act('pre', form, 10)
  w.act('review', { result: '同意' }, 11)
  assert.throws(() => w.act('linked', { time: t(11) }, 12), /当前时间/)
  assert.equal(w.act('linked', { time: t(12) }, 12).state, '待进入审批')
})
test('普通进出、拒绝重提、指令只读、跨时段限制、完整退出及历史超时', () => {
  const w = workflow(),
    a = w.act
  assert.throws(() => a('direct', form))
  assert.throws(() => a('pre', { ...form, unit: '其他' }))
  assert.throws(() => a('pre', { ...form, start: t(0) }, 1), /早于当前时间/)
  const first = a('pre', form)
  assert.equal(canRead(first, { ...staff, id: 'unrelated' }), false)
  assert.throws(() => a('review', { result: '同意' }, 0, staff))
  assert.throws(() => a('review', { result: '不同意' }))
  a('review', { result: '不同意', note: '调整时间' })
  a('pre', { ...form, start: t(11) })
  a('review', { result: '同意' })
  assert.throws(() => a('linked', { time: t(10) }))
  a('linked', { time: t(11) })
  a('review', { result: '不同意', note: '请修改' })
  assert.equal(usage(w.job), '未使用')
  a('linked', { time: t(12) })
  assert.throws(() => a('review', { ...allow, items: entryChecks.slice(1) }))
  a('review', allow, 4)
  assert.equal(usage(w.job), '使用中')
  assert.throws(() => a('linked', { time: t(12) }))
  assert.throws(() => a('instruction', { result: '不同意', time: t(11) }, 11), /审批确认/)
  assert.throws(() => a('actual', { time: t(11) }, 11))
  assert.throws(() => a('instruction', { result: '同意' }, 12))
  assert.throws(() => a('instruction', { time: t(19) }, 12))
  a('instruction', { time: t(12) }, 12)
  assert.equal(last(w.job, 'instruction').data.result, '同意')
  assert.equal(last(w.job, 'direction'), undefined)
  for (const invalid of [
    { time: t(11) },
    { time: t(42) },
  ])
    assert.throws(() => a('exit', { ...leave, ...invalid }, 36))
  a('exit', leave, 36)
  assert.deepEqual(last(w.job, 'exit').data, { time: t(36), note: '' })
  assert.ok(locked(w.job))
  assert.equal(overdue(w.job, t(48)), 3)
  assert.throws(() => a('review', { ...release, items: [] }, 50))
  const done = a('review', release, 50)
  assert.notEqual(done.id, first.id)
  assert.ok(done.retryOf)
  assert.equal(done.history.filter((e) => e.action === 'instruction').length, 1)
  assert.equal(done.history[0].data.start, t(11))
  assert.equal(done.state, '已完成')
  assert.equal(usage(done), '已使用')
  assert.equal(overdue(done, t(58)), 5)
  assert.throws(() => a('review', release, 55))
})
test('完整场务巡检、独立中心圆报告、无记录、非适航和单方移交', () => {
  const w = workflow(),
    a = w.act
  a('create')
  assert.throws(() => a('pre', form))
  a('prep', { answers: ['否', '是', '否'] })
  entry(w)
  assert.equal(next(w.job), 'instruction')
  assert.throws(() => a('instruction', { time: t(12) }, 12), /运行方向/)
  assert.throws(() => a('instruction', { time: t(12), direction: '19' }, 12), /等待位置/)
  assert.equal(last(w.job, 'direction'), undefined)
  a('instruction', { direction: '19', position: 'C', time: t(13) }, 13)
  assert.deepEqual(last(w.job, 'direction').data, { direction: '19', position: 'C' })
  assert.deepEqual(w.job.history.slice(-3).map(e => e.action), ['direction', 'instruction', 'actual'])
  assert.throws(() => a('exit', leave, 36))
  assert.throws(() => a('second', { result: '是' }, 15))
  a('first', { result: '否' }, 15)
  a('second', { result: '是' }, 18)
  const killed = [{ name: '其他', count: 0, note: '' }]
  for (const count of [-1, '', 0, 0.5])
    assert.throws(() => a('birds', { seen: [{ name: '麻雀', count, note: '' }], killed, result: '是' }, 19))
  a(
    'birds',
    {
      seen: [
        { name: '麻雀', count: 2, note: '' },
        { name: '鸽子', count: 1, note: '' },
      ],
      killed,
      result: '是',
    },
    19
  )
  assert.equal(next(w.job), 'exit')
  for (const invalid of [{ result: '否' }, { items: ['其他'] }, { code: '7/7/7' }, { items: [] }])
    assert.throws(() => a('exit', { ...leave, ...invalid }, 36))
  a('exit', { ...leave, result: '否', unsafe: '待复核' }, 36)
  assert.throws(() => a('handover', { result: '移交', time: t(37) }, 37))
  a('review', release, 38)
  assert.equal(locked(w.job), false)
  assert.equal(next(w.job), 'handover')
  assert.throws(() => a('handover', { result: '接收', time: t(36) }, 39))
  const j = a('handover', { result: '移交', time: t(40) }, 40)
  assert.equal(j.state, '已完成')
  assert.equal(last(j, 'first').data.result, '否')
  assert.equal(last(j, 'second').data.result, '是')
  assert.equal(total(last(j, 'birds').data.seen), 3)
  assert.equal(total(last(j, 'birds').data.killed), 0)
  assert.throws(() => a('handover', { result: '接收', time: t(41) }, 41))
})
test('人员车辆限匹配设备和区域，未同意、换绑、到期或已确认退出均不豁免', () => {
  const w = workflow()
  entry(w)
  assert.equal(permitSnapshot(w.job, dir, t(11)), undefined)
  w.act('instruction', { time: t(11) }, 11)
  const p = permitSnapshot(w.job, dir, t(12))
  for (const device of ['人员:P1', '车辆:V1']) assert.ok(matchesPermit(p, device, '跑道禁区', t(14)))
  assert.ok(!matchesPermit(p, '车辆:V1', '围界区', t(12)))
  assert.ok(!matchesPermit(p, '人员:P2', '跑道禁区', t(12)))
  assert.ok(!matchesPermit(p, '人员:P1', '跑道禁区', t(45)))
  assert.ok(!matchesPermit(p, '人员:P1', '跑道禁区', t(10)))
  assert.deepEqual(permitSnapshot(w.job, { people: [], vehicles: [] }, t(12)).bindings, [])
  w.act('exit', leave, 36)
  w.act('review', release, 37)
  assert.equal(permitSnapshot(w.job, dir, t(38)), undefined)
})
test('逾期未使用预申请失效，禁止再次申请', () => {
  const w = workflow()
  w.act('pre', form)
  w.act('review', { result: '同意' })
  expire(w.job, t(46))
  assert.equal(usage(w.job), '已失效')
  assert.throws(() => w.act('linked', { time: t(11) }, 46))
})
test('服务端授权、审批并发排他、单次提交与版本校验', async (t) => {
  const password = randomUUID()
  const api = runwayApi({ VITE_DEMO_LOGIN_PASSWORD: password }, ':memory:')
  const server = createServer((req, res) => api(req, res, () => res.end()))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  let token = ''
  async function send(path, body = {}, key = token) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/runway/' + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) throw Error(data.error)
    return data
  }
  async function login(account) {
    const ticket = await send('challenge', { account, password })
    return (await send('login', ticket)).token
  }
  await assert.rejects(send('state'))
  token = await login('admin')
  const salt = 'a1'.repeat(16)
  const verifier = {
    salt,
    hash: pbkdf2Sync(password, Buffer.from(salt, 'hex'), 600000, 32, 'sha256').toString('hex'),
  }
  const source = randomUUID()
  await send('directory', { ...dir, source, accounts: [{ ...staff, person: 'p', verifier }] })
  const other = await send('directory', { ...dir, source: randomUUID(), accounts: [] })
  assert.equal(other.readOnly, true)
  const worker = await login('worker')
  await assert.rejects(send('grants', ['direct'], worker))
  const request = () => ({
    key: randomUUID(),
    action: 'direct',
    form: { ...emptyForm(), ...form, start: minute(Date.now() + 600000), end: minute(Date.now() + 3600000) },
  })
  await assert.rejects(send('submit', request()))
  await send('grants', ['direct'])
  const one = request()
  const { id } = await send('submit', one)
  assert.equal((await send('submit', one)).id, id)
  const two = await send('submit', request())
  const accept = (id) => ({
    key: randomUUID(),
    action: 'review',
    version: 1,
    id,
    form: { ...emptyForm(), ...allow },
  })
  const adminState = await send('state')
  assert.deepEqual(adminState.grants, ['pre', 'entry', 'exit', 'direct'])
  assert.equal((await send('state', {}, worker)).jobs.length, 0)
  await assert.rejects(send('submit', accept(id), worker))
  const result = await Promise.allSettled([send('submit', accept(id)), send('submit', accept(two.id))])
  assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1)
  const state = await send('state')
  assert.equal(state.jobs.filter(locked).length, 1)
  assert.equal(state.jobs.length, 2)
  await assert.rejects(send('submit', accept(state.lock.id)))
  await assert.rejects(send('submit', request()))
  await send('directory', { ...dir, source, accounts: [] })
  await assert.rejects(send('state', {}, worker))
})

test('三个阶段均能撤回和重新申请，退出拒绝、撤回或确认结束不释放跑道', () => {
  const w = workflow(), a = w.act
  const first = a('pre', form)
  const withdrawn = a('withdraw')
  assert.equal(withdrawn.state, '预申请已撤回')
  assert.throws(() => a('review', allow))
  const second = a('pre', form)
  assert.equal(second.retryOf, first.id)
  a('review', { result: '同意' })
  a('linked', { time: t(10) })
  a('withdraw')
  const entry = a('linked', { time: t(11) })
  assert.equal(entry.retryOf, second.id)
  a('review', allow, 6)
  assert.throws(() => a('withdraw'))
  a('instruction', { time: t(12) }, 12)
  a('exit', leave, 36)
  const old = a('withdraw', {}, 37)
  assert.ok(locked(old))
  assert.equal(old.left, undefined)
  const retry = a('exit', leave, 38)
  const superseded = supersede(old, retry, staff, t(38))
  assert.ok(!locked(superseded))
  assert.ok(locked(retry))
  assert.equal(retry.entered, t(12))
  assert.throws(() => a('review', { result: '不同意' }, 39))
  a('review', { result: '不同意', note: '请核实检查结果' }, 39)
  const ended = a('acknowledge', {}, 40)
  assert.ok(locked(ended))
  assert.equal(ended.state, '退出申请已结束')
  assert.throws(() => a('acknowledge', {}, 40))
  a('exit', leave, 42)
  const finished = a('review', release, 46)
  assert.equal(finished.state, '已完成')
  assert.equal(finished.released, t(46))
  assert.equal(locked(finished), false)
})

test('确认拒绝后结束预申请或进入申请，不能再重复办理', () => {
  for (const phase of ['pre', 'entry']) {
    const a = workflow().act
    a('pre', form)
    if (phase === 'entry') {
      a('review', { result: '同意' })
      a('linked', { time: t(12) })
    }
    a('review', { result: '不同意', note: '冲突' })
    const finished = a('acknowledge')
    assert.equal(next(finished), undefined)
    assert.throws(() => a('pre', form))
    assert.throws(() => a('withdraw'))
  }
})

test('进入跑道一次提交，拒绝和无效时间均不产生授权或占用，普通作业只填退出时间', () => {
  const w = workflow()
  entry(w)
  // 旧客户端记录过塔台指令，实际进入不能回填到该指令之前。
  w.job.history.push({ action: 'instruction', data: { result: '不同意' }, at: t(11) })
  const length = w.job.history.length
  for (const time of [t(10), t(13), t(9)]) {
    assert.throws(() => w.act('instruction', { result: '同意', time }, 12))
    assert.equal(w.job.authorized, undefined)
    assert.equal(w.job.entered, undefined)
    assert.equal(w.job.history.length, length)
  }
  const job = w.act('instruction', { result: '同意', time: t(12), note: '现场记录' }, 13)
  assert.equal(job.state, '占用中')
  assert.equal(job.entered, t(12))
  assert.deepEqual(job.history.slice(-2).map(e => e.action), ['instruction', 'actual'])
  assert.equal(last(job, 'actual').data.note, '现场记录')
  assert.equal(w.act('exit', { time: t(15) }, 16).state, '待退出确认')
})

test('驱鸟检查可全部留空，仍必须完成巡检退出三项', () => {
  const w = workflow()
  const a = w.act
  a('create')
  a('prep', { answers: ['是', '否', '是'] })
  entry(w)
  w.job.history.push({ action: 'direction', data: { direction: '01', position: 'B' }, at: t(11) })
  assert.throws(() => a('instruction', { result: '同意', time: t(10) }, 11))
  a('instruction', { result: '同意', time: t(11) }, 11)
  assert.equal(w.job.history.filter(e => e.action === 'direction').length, 1)
  a('first', { result: '是' }, 12)
  a('second', { result: '是' }, 13)
  assert.throws(() => a('birds', { result: '不确定' }, 14))
  const j = a('birds', {}, 15)
  assert.equal(last(j, 'birds').data.result, '')
  assert.deepEqual(last(j, 'birds').data.seen, [])
  assert.deepEqual(last(j, 'birds').data.killed, [])
  assert.equal(next(j), 'exit')
  assert.throws(() => a('exit', { time: t(36) }, 36))
  assert.equal(a('exit', leave, 36).state, '待退出确认')
})

test('旧巡检可从已保存的鸟类观察明细继续完成驱鸟检查', () => {
  const seen = [{ name: '麻雀', count: 2, note: '' }]
  const old = { id: 'legacy', owner: staff.id, patrol: true, state: '占用中', entered: t(10),
    history: [{ action: 'first' }, { action: 'second' }, { action: 'birds', data: { seen } }] }
  assert.equal(next(old), 'drive')
  const j = transition([old], staff, dir, { id: old.id, version: old.history.length,
    action: 'drive', form: { ...emptyForm(), result: '是', seen } }, t(25))
  assert.equal(next(j), 'exit')
  assert.equal(last(j, 'drive').data.seen[0].count, 2)
})
