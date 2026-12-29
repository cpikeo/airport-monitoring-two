import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialRunwayJobs } from '../server/runwaySeed.ts'
import { activeSection, jobSections } from '../src/runway/mobile/jobSections.ts'
import { preApplicationMark, timelineRecords } from '../src/runway/timeline.ts'
import { expire } from '../src/runway/domain.ts'

const member = id => ({ id, name: id })
const jobs = initialRunwayJobs(
  { ...member('user'), account: 'user', rights: ['apply', 'patrol'] },
  {
    people: ['EMP-001', 'EMP-027', 'EMP-036', 'EMP-041', 'EMP-056'].map(member),
    vehicles: ['CAR-001', 'CAR-012', 'CAR-023'].map(member),
  },
  '2026-12-17T14:25'
)

test('巡检与普通业务的每条记录均按原顺序归入对应节点', () => {
  assert.equal(jobs.length, 19)
  for (const job of jobs) {
    const rows = jobSections(job)
    assert.equal(rows.length, job.patrol ? 4 : 3)
    assert.deepEqual(rows.flatMap(group => group.events), job.history)
    if (job.state === '已完成') {
      assert.equal(activeSection(job), rows.length - 1)
      assert.deepEqual(rows[2].events.map(e => e.action), ['exit', 'review'])
      if (job.patrol) {
        assert.ok(rows[0].events.some(e => e.action === 'prep'))
        assert.ok(rows[1].events.some(e => e.action === 'birds'))
        assert.equal(rows[3].events[0].action, 'handover')
      } else {
        assert.deepEqual(rows[0].events.map(e => e.action), ['pre', 'review'])
        assert.deepEqual(rows[1].events.map(e => e.action), ['linked', 'review', 'instruction', 'actual'])
      }
    }
  }
})

test('直接进入跳过预申请，退出拒绝、确认结束和重提留在退出节点', () => {
  const job = { way: '直接申请', history: [
    { action: 'direct' }, { action: 'review', from: '待进入审批' }, { action: 'actual' },
    { action: 'exit' }, { action: 'review', from: '待退出确认' }, { action: 'acknowledge' }, { action: 'supersede' }
  ] }
  assert.deepEqual(jobSections(job).map(group => group.events.length), [0, 3, 4])
  assert.equal(activeSection(job), 2)
})

test('未申请进入就过期的预申请不会显示成已完成进入申请', () => {
  const job = structuredClone(jobs.find(item => !item.patrol && item.state === '待进入申请'))
  expire(job, job.end)
  assert.equal(activeSection(job), 0)
  assert.equal(jobSections(job)[0].events.at(-1).to, '已失效')
  assert.equal(jobSections(job)[1].events.length, 0)
})


test('普通业务及巡检按可见节点展示，保留原始办理记录', () => {
  for (const patrol of [true, false]) {
    const job = jobs.find(item => item.patrol === patrol && item.state === '已完成')
    const history = structuredClone(job.history)
    const sections = jobSections(job).map(section => timelineRecords(section.events))
    assert.equal(preApplicationMark(job), '')
    assert.deepEqual(sections[2].map(e => e.label), ['退出适航报告', '退出确认'])
    if (patrol) {
      assert.deepEqual(sections[0].map(e => e.label), ['巡检准备', '跑道预申请', '预申请审批', '进入跑道申请', '进入跑道申请确认'])
      assert.deepEqual(sections[1].map(e => e.label), ['申请进入跑道跑道运行方向', '进入跑道', '首次通过中心圆报告', '二次通过中心圆报告', '驱鸟检查'])
      assert.deepEqual(sections[1].filter(e => e.question).map(e => e.question),
        ['通过中心圆是否报告', '通过中心圆是否报告', '是否将鸟类驱赶出飞行区'])
    } else {
      assert.deepEqual(sections[1].map(e => e.label), ['进入跑道申请', '进入跑道申请确认', '进入跑道'])
    }
    assert.deepEqual(job.history, history)
  }
})

test('多条指令不提前生成进入节点，也不向实际进入记录复制指令内容', () => {
  const instructions = ['不同意', '同意'].map(result => ({ action: 'instruction', data: { result, note: '指令备注' } }))
  assert.deepEqual(timelineRecords(instructions), [])
  const actual = { action: 'actual', label: '实际进入时间', by: '系统管理员', at: '2026-12-17T08:09', data: { time: '2026-12-17T08:08', note: '实际进入备注' } }
  const rows = timelineRecords([...instructions, actual])
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0].data, actual.data)
  assert.equal(rows[0].by, actual.by)
  assert.equal(rows[0].at, actual.at)
})

test('失效、重新申请和否定回答保留原有业务含义', () => {
  const [expired, retry, denied] = timelineRecords([
    { action: 'linked', to: '已失效', label: '预申请失效' },
    { action: 'exit', label: '统一退出（重新申请）' },
    { action: 'drive', label: '其余鸟类驱赶', data: { result: '否' } },
  ])
  assert.equal(expired.label, '预申请失效')
  assert.equal(retry.label, '退出适航报告（重新申请）')
  assert.equal(denied.question, '是否将鸟类驱赶出飞行区')
  assert.equal(denied.data.result, '否')
})

test('历史鸟情、驱赶记录合并展示且两份备注都保留，普通退出不展示旧巡检字段', () => {
  const events = [
    { action: 'birds', label: '鸟类观察明细', data: { seen: [{ name: '麻雀', count: 3 }], killed: [{ name: '其他', count: 0, note: '本次无记录' }], note: '草地' } },
    { action: 'drive', label: '其余鸟类驱赶', data: { result: '是', note: '已驱离' } }
  ]
  const rows = timelineRecords(events)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].label, '驱鸟检查')
  assert.equal(rows[0].data.seen[0].count, 3)
  assert.deepEqual(rows[0].data.killed, [])
  assert.equal(events[0].data.killed.length, 1)
  assert.equal(rows[0].data.note, '草地；已驱离')
  assert.equal(rows[0].data.result, '是')
  const old = { action: 'exit', label: '统一退出', data: { time: '12:00', note: '', code: '6/6/6', result: '是' } }
  assert.deepEqual(timelineRecords([old], false)[0].data, { time: '12:00', note: '' })
})
