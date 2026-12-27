import type { Clock, Usage } from './types.ts'

/** Money is counted in micro-dollars (1,000,000 = $1), so sums are exact whole numbers. */
export type Price = { inputPerMillion: number; outputPerMillion: number }

export const costOf = (usage: Usage, price: Price): number =>
  Math.ceil(usage.inputTokens * price.inputPerMillion + usage.outputTokens * price.outputPerMillion)

/** A rough, deliberately high guess for a request that has not been sent yet. */
export const guessTokens = (text: string): number => Math.ceil(text.length / 3)

export type BudgetState = { day: string; spent: Record<string, number>; caps: Record<string, number> }

/**
 * A daily cap for each channel. The worst-case cost is reserved BEFORE the model is called and
 * corrected afterwards, so parallel messages cannot slip past the cap together.
 */
export class Budget {
  #clock: Clock
  #offsetHours: number
  #held = new Map<string, number>()
  state: BudgetState

  constructor(options: { caps: Record<string, number>; clock?: Clock; utcOffsetHours?: number; state?: BudgetState }) {
    this.#clock = options.clock ?? Date.now
    this.#offsetHours = options.utcOffsetHours ?? 5
    this.state = options.state ?? { day: this.#today(), spent: {}, caps: { ...options.caps } }
  }

  #today(): string {
    return new Date(this.#clock() + this.#offsetHours * 3_600_000).toISOString().slice(0, 10)
  }

  #roll() {
    const day = this.#today()
    if (day !== this.state.day) this.state = { ...this.state, day, spent: {} }
  }

  view(channel: string): { spent: number; cap: number; left: number } {
    this.#roll()
    const spent = this.state.spent[channel] ?? 0
    const cap = this.state.caps[channel] ?? 0
    return { spent, cap, left: Math.max(0, cap - spent - (this.#held.get(channel) ?? 0)) }
  }

  setCap(channel: string, cap: number) {
    if (!Number.isSafeInteger(cap) || cap < 0) throw new RangeError('The cap must be zero or a positive whole number of micro-dollars')
    this.state.caps[channel] = cap
  }

  /** Returns a function that records the real cost, or null when the cap would be passed. */
  reserve(channel: string, amount: number): ((actual: number) => void) | null {
    if (amount > this.view(channel).left) return null
    this.#held.set(channel, (this.#held.get(channel) ?? 0) + amount)
    let settled = false
    return (actual) => {
      if (settled) return
      settled = true
      this.#held.set(channel, (this.#held.get(channel) ?? 0) - amount)
      this.#roll()
      this.state.spent[channel] = (this.state.spent[channel] ?? 0) + actual
    }
  }
}
