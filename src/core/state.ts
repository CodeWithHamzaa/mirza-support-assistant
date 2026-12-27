import type { Assistant } from './assistant.ts'
import type { Approval } from './approvals.ts'
import type { Activity } from './assistant.ts'
import type { BudgetState } from './budget.ts'

/** Everything that must survive a restart. Chats themselves are not kept. */
export type SavedState = { budget: BudgetState; approvals: Approval[]; activity: Activity[] }

export const snapshot = (a: Assistant): SavedState => ({ budget: a.budget.state, approvals: a.approvals.list, activity: a.activity })

export type OwnerView = { model: string; spent: number; cap: number; approvals: Approval[]; activity: Activity[] }

export function ownerView(a: Assistant, channel: string): OwnerView {
  a.approvals.expireOld()
  const { spent, cap } = a.budget.view(channel)
  return { model: a.model.name, spent, cap, approvals: a.approvals.list, activity: a.activity }
}
