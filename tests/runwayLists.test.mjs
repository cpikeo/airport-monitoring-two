import { test } from 'node:test'
import assert from 'node:assert/strict'
import { awaitingExit, compareJobs } from '../src/runway/jobLists.ts'

test('退出申请仅包含本人已进入、未退出且仍持有占用的任务', () => {
  const current = { owner: 'me', entered: '2026-12-17T14:05', state: '占用中' }
  assert.equal(awaitingExit(current, 'me'), true)
  assert.equal(awaitingExit({ ...current, state: '退出申请不同意' }, 'me'), true)
  assert.equal(awaitingExit({ ...current, state: '退出申请已撤回' }, 'me'), true)
  for (const change of [
    { owner: 'other' }, { entered: undefined, state: '待进入' },
    { left: '2026-12-17T14:15', state: '待退出确认' },
    { released: '2026-12-17T14:18', state: '已完成' },
    { replacedBy: 'retry' },
  ]) {
    assert.equal(awaitingExit({ ...current, ...change }, 'me'), false)
  }
})

test('跑道进出管理中三类审批均在最前，巡检管理中未完结任务在最前', () => {
  const jobs = ['已完成', '准备中', '待退出确认', '待保护区移交', '待进入审批', '已失效', '待预申请审批', '预申请已撤回']
    .map((state, i) => ({ state, updated: '2026-12-17T14:0' + i }))
  for (const ascending of [true, false]) {
    for (const patrol of [true, false]) {
      const result = [...jobs].sort((a, b) => compareJobs(a, b, patrol, ascending))
      const first = patrol ? [1, 2, 3, 4, 6] : [2, 4, 6]
      const rest = patrol ? [0, 5, 7] : [0, 1, 3, 5, 7]
      if (!ascending) {
        first.reverse()
        rest.reverse()
      }
      assert.deepEqual(result, [...first, ...rest].map(index => jobs[index]))
    }
  }
})
