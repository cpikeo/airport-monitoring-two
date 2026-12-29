import { done, locked, review, type Job } from './domain.ts'

export function awaitingExit(job: Job, actorId: string) {
  return job.owner === actorId && !!job.entered && !job.left && locked(job)
}

// 先分组再按时间排序，切换时间顺序时仍将需要处理的记录放在前面。
export function compareJobs(a: Job, b: Job, patrol: boolean, ascending: boolean) {
  const priority = patrol ? Number(done(a)) - Number(done(b)) : Number(!!review(b)) - Number(!!review(a))
  return priority || (ascending ? 1 : -1) * a.updated.localeCompare(b.updated)
}
