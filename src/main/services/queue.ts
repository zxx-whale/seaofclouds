import type { DemandDto } from '../../shared/types'

type Job = Pick<DemandDto, 'id' | 'createdAt' | 'status' | 'stage' | 'projectPath'>

/** 相同毫秒保留数据库 rowid 顺序。等待用户确认的需求不进入队列。 */
export function waiting<T extends Job>(jobs: T[]) {
  return jobs.filter(d => d.status === 'PENDING' && d.stage === 'QUEUED')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export function queueAhead(jobs: Job[]) {
  return new Map(waiting(jobs).map((job, i) => [job.id, i]))
}

/** 先同步取得项目锁，再启动异步任务，避免多个 IPC 同时占用同一槽位。 */
export class DemandQueue {
  private readonly active = new Set<string>()
  constructor(private readonly limit: () => number) {}

  busy(path: string) { return this.active.has(path) }

  acquire(path: string) {
    if (this.busy(path) || this.active.size >= this.limit()) return false
    this.active.add(path)
    return true
  }

  release(path: string) { this.active.delete(path) }

  dispatch<T extends Job>(jobs: T[], launch: (job: T) => void) {
    for (const job of waiting(jobs)) {
      if (this.acquire(job.projectPath)) launch(job)
    }
  }
}
