import type { Clock } from './types.ts'

export type ApprovalStatus = 'waiting' | 'approved' | 'declined' | 'expired' | 'failed'
export type Approval = {
  id: string
  orderNumber: string
  orderTotal: number
  reason: string
  sessionId: string
  status: ApprovalStatus
  createdAt: number
  decidedAt?: number
}

const LIFETIME_MS = 24 * 3_600_000

/** The assistant can only ask. An order changes when the owner says yes, and only once. */
export class Approvals {
  #clock: Clock
  #run: (approval: Approval) => Promise<boolean>
  #deciding = new Set<string>()
  list: Approval[]

  constructor(options: { run: (approval: Approval) => Promise<boolean>; clock?: Clock; list?: Approval[] }) {
    this.#run = options.run
    this.#clock = options.clock ?? Date.now
    this.list = options.list ?? []
  }

  expireOld() {
    for (const a of this.list) if (a.status === 'waiting' && this.#clock() - a.createdAt > LIFETIME_MS) a.status = 'expired'
  }

  /** Asking twice about the same order gives the same request, not a second one. */
  request(input: Pick<Approval, 'orderNumber' | 'orderTotal' | 'reason' | 'sessionId'>): { approval: Approval; isNew: boolean } {
    this.expireOld()
    const open = this.list.find((a) => a.orderNumber === input.orderNumber && a.status === 'waiting')
    if (open) return { approval: open, isNew: false }
    const approval: Approval = { ...input, id: crypto.randomUUID(), status: 'waiting', createdAt: this.#clock() }
    this.list = [approval, ...this.list].slice(0, 200)
    return { approval, isNew: true }
  }

  async decide(id: string, yes: boolean): Promise<Approval | null> {
    this.expireOld()
    const approval = this.list.find((a) => a.id === id)
    if (!approval) return null
    // A double click, or a decision that was already made, changes nothing.
    if (approval.status !== 'waiting' || this.#deciding.has(id)) return approval
    this.#deciding.add(id)
    try {
      approval.status = !yes ? 'declined' : (await this.#run(approval)) ? 'approved' : 'failed'
      approval.decidedAt = this.#clock()
      return approval
    } finally {
      this.#deciding.delete(id)
    }
  }
}
