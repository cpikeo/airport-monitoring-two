import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { runwayApi } from '../server/runway.ts'
import { emptyForm, locked } from '../src/runway/domain.ts'

const roster = (ids) => ids.map((id, i) => ({ id, name: '档案' + id, device: '终端' + i }))
const directory = {
  accounts: [],
  source: randomUUID(),
  people: roster(['EMP-001', 'EMP-027', 'EMP-036', 'EMP-041', 'EMP-056']),
  vehicles: roster(['CAR-001', 'CAR-012', 'CAR-023']),
}
async function setup(t, seed = true) {
  const password = randomUUID()
  const api = runwayApi({ VITE_DEMO_LOGIN_PASSWORD: password, VITE_RUNWAY_SEED_DATA: String(seed) }, ':memory:')
  const server = createServer((req, res) => api(req, res, () => res.end()))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return async () => {
    let token = ''
    async function send(path, body = {}) {
      const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/runway/' + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw Error(data.error)
      return data
    }
    const ticket = await send('challenge', { account: 'admin', password })
    token = (await send('login', ticket)).token
    return send
  }
}

test('独立会话共享告警和处置结果，误报原因必填，并发处置只生效一次', async t => {
  const login = await setup(t)
  const a = await login(), b = await login()
  const first = await a('alarm-feed')
  assert.deepEqual(await b('alarm-feed'), first)
  const record = first.samples.initial.find(item => item.badgeNumber === 'BS-EMP-027')
  const review = { record, action: 'false-alarm', note: '已核实', operator: '其他人员' }
  await assert.rejects(a('alarm-review', review), /原因/)
  review.reason = '定位数据异常'
  const results = await Promise.all([a('alarm-review', review), b('alarm-review', review)])
  assert.equal(results.filter(x => x.saved).length, 1)
  assert.deepEqual(results[0].record, results[1].record)
  const feed = await b('alarm-feed', { cursor: first.cursor })
  assert.equal(feed.records.length, 1)
  assert.equal(feed.records[0].status, '误报')
  assert.equal(feed.records[0].disposition.note, review.note)
  assert.notEqual(feed.records[0].disposition.operator, review.operator)
  assert.equal((await a('alarm-review', { record, action: 'resolve' })).saved, false)
  assert.equal((await a('alarm-feed', { cursor: feed.cursor })).records.length, 0)
})

test('模拟目标再次进入后产生的新告警可跨会话查询，处置后重复上报不会复活', async t => {
  const login = await setup(t), a = await login(), b = await login()
  const first = await b('alarm-feed')
  const record = { ...first.samples.initial.find(item => item.status === '未处置'), id: randomUUID() }
  const signals = [{ record, state: 'live' }]
  await a('alarm-feed', { signals })
  const delta = await b('alarm-feed', { cursor: first.cursor, signalCursor: first.signalCursor })
  assert.deepEqual(delta.signals, signals)
  await b('alarm-review', { record, action: 'resolve', note: '现场核查完成' })
  const final = await a('alarm-feed', { signals })
  assert.equal(final.signals.length, 0)
  assert.equal(final.records[0].disposition.note, '现场核查完成')
})

test('修改呼号后跑道业务及历史显示新呼号，同时保留原终端快照', async (t) => {
  const login = await setup(t)
  const client = await login()
  await client('directory', directory)
  const original = (await client('state')).jobs.find(j => j.vehicles.some(v => v.id === 'CAR-001'))
  const vehicles = directory.vehicles.map(v => v.id === 'CAR-001' ? { ...v, name: '场务98', device: '新终端' } : v)
  await client('directory', { ...directory, vehicles })
  const updated = (await client('state')).jobs.find(j => j.id === original.id)
  assert.equal(updated.vehicles[0].name, '场务98')
  assert.equal(updated.vehicles[0].device, original.vehicles[0].device)
  assert.ok(updated.history.some(event => event.vehicles === '场务98'))
  assert.doesNotMatch(JSON.stringify(updated), /档案CAR-001/)
})

test('首次登录共用一批业务，档案匹配，历史时段互斥，不生成当前占用，管理员具有三类审批权限', async (t) => {
  const login = await setup(t)
  const mobile = await login(),
    admin = await login(),
    screen = await login()
  assert.equal((await admin('state')).jobs.length, 0)
  await mobile('bootstrap', directory)
  const [a, b, c] = await Promise.all([mobile('state'), admin('state'), screen('state')])
  assert.equal(new Set(a.jobs.map((j) => j.id)).size, 19)
  assert.deepEqual(a.jobs, b.jobs)
  assert.deepEqual(a.jobs, c.jobs)
  assert.equal(a.busy, '空闲')
  assert.deepEqual(a.grants, ['pre', 'entry', 'exit'])
  assert.ok(!a.jobs.some(locked))
  assert.doesNotMatch(JSON.stringify(a.jobs), /示例|试办|试填|example:/)
  for (const j of a.jobs) {
    for (const key of ['people', 'vehicles'])
      for (const member of j[key])
        assert.deepEqual(
          member,
          directory[key].find((x) => x.id === member.id)
        )
    const times = j.history.map((e) => e.at)
    assert.deepEqual(times, [...times].sort())
    assert.ok(j.updated <= a.now)
  }
  const past = a.jobs.filter((j) => j.entered).sort((x, y) => x.entered.localeCompare(y.entered))
  assert.ok(past.length > 1)
  for (let i = 1; i < past.length; i++) assert.ok(past[i - 1].released < past[i].approved)
  const j = a.jobs.find((j) => j.state === '待进入申请')
  await mobile('submit', {
    key: randomUUID(),
    action: 'linked',
    id: j.id,
    version: j.history.length,
    form: { ...emptyForm(), time: j.start },
  })
  await admin('directory', directory)
  const read = async (client) => (await client('state')).jobs.find((x) => x.id === j.id)
  const submitted = await read(admin)
  assert.equal(submitted.state, '待进入审批')
  assert.deepEqual(submitted, await read(screen))
  const review = {
    key: randomUUID(),
    action: 'review',
    id: j.id,
    version: submitted.history.length,
    form: { ...emptyForm(), result: '不同意', note: '请调整作业时间' },
  }
  await screen('submit', review)
  assert.equal((await read(mobile)).state, '进入申请不同意')
  assert.deepEqual((await mobile('state')).jobs, (await admin('state')).jobs)
  assert.equal((await screen('state')).jobs.length, 19)
})

test('关闭初始化、已有业务或档案不匹配时均不补写数据', async (t) => {
  for (const mode of ['off', 'existing', 'custom']) {
    const login = await setup(t, mode !== 'off')
    const client = await login()
    if (mode === 'existing') await client('submit', { action: 'create', key: randomUUID(), form: emptyForm() })
    await client('directory', mode === 'custom' ? { ...directory, vehicles: [] } : directory)
    const first = await client('state')
    assert.equal(first.jobs.length, mode === 'existing' ? 1 : 0)
    await client('directory', directory)
    assert.deepEqual((await client('state')).jobs, first.jobs)
  }
})

test('撤回与审批互斥，重提原子生成新任务，旧申请可查且不可再次提交', async (t) => {
  const login = await setup(t), mobile = await login(), screen = await login()
  await mobile('bootstrap', directory)
  const original = (await screen('state')).jobs.find(j => j.state === '待预申请审批')
  const cmd = { id: original.id, version: original.history.length, form: emptyForm() }
  await mobile('submit', { ...cmd, action: 'withdraw', key: randomUUID() })
  await assert.rejects(screen('submit', { ...cmd, action: 'review', form: { ...emptyForm(), result: '同意' }, key: randomUUID() }))
  const request = { ...cmd, action: 'pre', version: cmd.version + 1, key: randomUUID(),
    form: { ...emptyForm(), ...original.history.at(-1).data } }
  const retry = await mobile('submit', request)
  assert.notEqual(retry.id, original.id)
  assert.deepEqual(await mobile('submit', request), retry)
  await assert.rejects(mobile('submit', { ...request, key: randomUUID() }))
  const { jobs } = await screen('state')
  assert.equal(jobs.find(j => j.id === original.id).state, '已重提')
  const fresh = jobs.find(j => j.id === retry.id)
  assert.equal(fresh.state, '待预申请审批')
  assert.deepEqual(fresh.vehicles, original.vehicles)
  assert.equal(fresh.retryOf, original.id)
})
