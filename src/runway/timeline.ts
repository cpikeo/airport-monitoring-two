import { actions, display, last, reviews, usage, type Action, type Bird, type Job, type Step } from './domain.ts'

const questions: Partial<Record<Action, string>> = {
  first: '通过中心圆是否报告',
  second: '通过中心圆是否报告',
  birds: '是否将鸟类驱赶出飞行区',
  drive: '是否将鸟类驱赶出飞行区',
}

export function timelineTitle(event: Step) {
  if (event.action === 'review') return event.from === '待进入审批' ? reviews.entry : event.label
  if (event.action === 'instruction') return '塔台进入指令'
  if (event.to === '已失效') return event.label
  return actions[event.action] + (event.label.endsWith('（重新申请）') ? '（重新申请）' : '')
}

// 旧版用单行“其他 0 只”代表空明细。保留用户另行填写的备注。
export function birdRows(rows?: Bird[]) {
  return (rows || []).filter(bird => bird.name !== '其他' || Number(bird.count) !== 0 ||
    (bird.note && !['本次无记录', '无记录'].includes(bird.note)))
}

// 老版本的观察、驱赶分别保存。续办时以最后提交的明细为准，历史事件不改写。
export function birdDetails(job: Job) {
  const drive = last(job, 'drive')?.data
  return drive?.seen ? drive : last(job, 'birds')?.data
}

export function timelineRecords(history: Step[], patrol = true) {
  const rows: Step[] = []
  for (const event of history) {
    if (event.action === 'create' || event.action === 'instruction') continue
    if (!patrol && event.action === 'exit' && event.data) {
      rows.push({ ...event, data: { time: event.data.time, note: event.data.note } })
      continue
    }
    const prev = rows[rows.length - 1]
    if (event.action === 'drive' && prev?.action === 'birds') {
      const note = [prev.data.note, event.data.note].filter(Boolean).join('；')
      rows[rows.length - 1] = { ...event, action: 'birds', data: { ...prev.data, ...event.data, note } }
    } else rows.push(event)
  }
  return rows.map(event => ({
    ...event,
    label: timelineTitle(event),
    question: event.data?.result ? questions[event.action] : undefined,
    data: event.action === 'birds'
      ? { ...event.data, seen: birdRows(event.data.seen), killed: birdRows(event.data.killed) }
      : event.data,
  }))
}

export function preApplicationMark(job: Job) {
  const status = usage(job)
  return status === '已使用' ? '' : status
}

export function eventFields(event: Step) {
  const d = event.data
  const rows: [string, string][] = []
  if (d.start) rows.push(['申请时段', display(d.start) + ' 至 ' + display(d.end)])
  if (event.names) rows.push([event.action === 'review' ? '确认人员' : '作业人员', event.names])
  if (event.vehicles) rows.push(['作业车辆', event.vehicles])
  if (d.time) rows.push([event.action === 'exit' ? '实际退出' : event.action === 'actual' ? '实际进入'
    : event.action === 'linked' ? '申请进入' : '移交时间', display(d.time)])
  if (d.direction) rows.push(['运行方向', d.direction], ['等待位置', d.position || '—'])
  if (d.items?.length) rows.push([event.action === 'review' ? '确认事项' : '检查结果', d.items.join('、')])
  if (d.detail) rows.push(['其他检查', d.detail])
  if (d.code) rows.push(['适航情况', d.result === '是' ? '适航' : '不适航'], ['跑道状况代码', d.code])
  if (d.unsafe) rows.push(['不适航原因', d.unsafe])
  return rows
}
