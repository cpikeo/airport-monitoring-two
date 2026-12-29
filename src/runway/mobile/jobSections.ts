import { last, stage, steps, type Job, type Step } from '../domain.ts'

export const applicationSteps = ['预申请', '进入跑道', '退出跑道']

// 以办理时的动作和来源状态分组，避免把旧的审批、撤回记录归到当前节点。
export function jobSections(job: Job) {
  const labels = job.patrol ? steps : applicationSteps
  const groups = labels.map(title => ({ title, events: [] as Step[] }))
  let index = 0
  for (const event of job.history) {
    switch (event.action) {
      case 'create': case 'prep': case 'pre':
        index = 0
        break
      case 'linked': case 'direct':
        if (!job.patrol && event.to !== '已失效') index = 1
        break
      case 'review': case 'withdraw':
        index = event.from === '待退出确认' ? 2 : event.from === '待进入审批' && !job.patrol ? 1 : 0
        break
      case 'terminate': case 'direction': case 'instruction': case 'actual':
      case 'first': case 'second': case 'birds': case 'drive':
        index = 1
        break
      case 'exit':
        index = 2
        break
      case 'handover':
        index = 3
        break
      // 确认结束和修改重提跟随原申请。
    }
    groups[index].events.push(event)
  }
  return groups
}

export function activeSection(job: Job) {
  if (job.patrol) return stage(job)
  if (last(job, 'exit')) return 2
  if (job.way === '直接申请' || job.history.some(event => event.action === 'linked' && event.to !== '已失效')) return 1
  return 0
}
