import type { Answer } from '../src/core/assistant.ts'
import { Assistant } from '../src/core/assistant.ts'
import { Budget } from '../src/core/budget.ts'
import { KnowledgeBase } from '../src/core/knowledge.ts'
import type { ApprovalStatus } from '../src/core/approvals.ts'
import { ownerView, snapshot } from '../src/core/state.ts'
import type { OwnerView, SavedState } from '../src/core/state.ts'
import type { Order, OrderStatus, OrderStore, Passage } from '../src/core/types.ts'
import { ScriptedModel } from '../src/models/scripted.ts'
import { SAMPLE_ORDERS } from '../src/sample-orders.ts'

export type { Answer, OwnerView }
export interface Client {
  readonly simulated: boolean
  ask(text: string): Promise<Answer>
  approvalStatus(id: string): Promise<ApprovalStatus>
  owner(): Promise<OwnerView>
  setCap(cap: number): Promise<OwnerView>
  decide(id: string, approve: boolean): Promise<OwnerView>
  /** Calls back when another tab or the chat window changed something. */
  watch(changed: () => void): void
  /** Order details that a visitor can use to try the assistant. */
  exampleDetails(): string
}
export class WrongKey extends Error {}

const sessionId = crypto.randomUUID()

/** Runs the same assistant inside the browser, for a host without a server. */
class DemoClient implements Client {
  readonly simulated = true
  #assistant: Assistant
  static readonly KEY = 'mirza:assistant-demo'

  constructor(passages: Passage[]) {
    this.#assistant = new Assistant({
      model: new ScriptedModel(),
      knowledge: new KnowledgeBase(passages),
      orders: new BrowserOrders(),
      price: { inputPerMillion: 0.25, outputPerMillion: 1 },
      budget: new Budget({ caps: { website: 20_000 } }),
    })
    this.#load()
  }
  #load() {
    const saved = read<SavedState>(DemoClient.KEY)
    if (!saved?.budget?.caps || !Array.isArray(saved.approvals) || !Array.isArray(saved.activity)) return
    this.#assistant.budget.state = saved.budget
    this.#assistant.approvals.list = saved.approvals
    this.#assistant.activity = saved.activity
  }
  async #change<T>(work: (a: Assistant) => T | Promise<T>): Promise<T> {
    this.#load()
    const result = await work(this.#assistant)
    write(DemoClient.KEY, snapshot(this.#assistant))
    return result
  }
  ask = (text: string) => this.#change((a) => a.ask({ sessionId, channel: 'website', text }))
  owner = async () => {
    this.#load()
    return ownerView(this.#assistant, 'website')
  }
  setCap = (cap: number) => this.#change((a) => (a.budget.setCap('website', cap), ownerView(a, 'website')))
  decide = (id: string, approve: boolean) => this.#change(async (a) => (await a.approvals.decide(id, approve), ownerView(a, 'website')))
  approvalStatus = async (id: string) => {
    this.#load()
    return this.#assistant.approvals.list.find((a) => a.id === id)?.status ?? 'expired'
  }
  watch(changed: () => void) {
    addEventListener('storage', (e) => e.key === DemoClient.KEY && changed())
  }
  exampleDetails() {
    const order = browserOrders()[0] ?? SAMPLE_ORDERS[0]!
    return `${order.orderNumber} ${order.delivery.phone}`
  }
}

// Mirza Cart's live demo keeps its orders under this key on the same address, so an order placed
// there can be tracked and cancelled here.
const ORDERS_KEY = 'mirza:demo-orders'
const browserOrders = (): Order[] => {
  const list = read<Order[]>(ORDERS_KEY)
  return Array.isArray(list) ? list.filter((o) => o?.orderNumber && o.delivery?.phone && Array.isArray(o.items)) : []
}

class BrowserOrders implements OrderStore {
  #all() {
    const own = browserOrders()
    return [...own, ...SAMPLE_ORDERS.filter((s) => !own.some((o) => o.orderNumber === s.orderNumber))]
  }
  async find(orderNumber: string, phone: string) {
    const plain = (v: string) => v.replace(/[\s-]/g, '').replace(/^\+92/, '0')
    return this.#all().find((o) => o.orderNumber === orderNumber && plain(o.delivery.phone) === phone) ?? null
  }
  async setStatus(orderNumber: string, from: readonly OrderStatus[], to: OrderStatus) {
    const all = this.#all().map((o) => ({ ...o }))
    const order = all.find((o) => o.orderNumber === orderNumber)
    if (!order || !from.includes(order.status)) return false
    order.status = to
    write(ORDERS_KEY, all)
    return true
  }
}

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private browsing: the demo still works until the page is closed.
  }
}

/** Talks to src/server/app.ts. */
class ServerClient implements Client {
  readonly simulated: boolean
  ownerKey = ''
  constructor(simulated: boolean) {
    this.simulated = simulated
  }
  async #call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`api/${path}`, { method, headers: { 'content-type': 'application/json', ...(this.ownerKey && path !== 'chat' ? { authorization: `Bearer ${this.ownerKey}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (res.status === 401) throw new WrongKey()
    const data = (await res.json()) as T & { error?: string }
    if (!res.ok) throw new Error(data.error ?? 'Something went wrong')
    return data
  }
  ask = (text: string) => this.#call<Answer>('POST', 'chat', { text, sessionId })
  approvalStatus = async (id: string) => (await this.#call<{ status: ApprovalStatus }>('GET', `approvals/${id}`)).status
  owner = () => this.#call<OwnerView>('GET', 'owner')
  setCap = (cap: number) => this.#call<OwnerView>('PUT', 'owner/cap', { cap })
  decide = (id: string, approve: boolean) => this.#call<OwnerView>('POST', `approvals/${id}`, { approve })
  watch(changed: () => void) {
    setInterval(() => document.visibilityState === 'visible' && changed(), 4_000)
  }
  exampleDetails = () => `${SAMPLE_ORDERS[0]!.orderNumber} ${SAMPLE_ORDERS[0]!.delivery.phone}`
}

export async function connect(): Promise<Client & { ownerKey?: string }> {
  const config = (await (await fetch('config.json')).json()) as { mode: string; simulated: boolean }
  if (config.mode === 'server') return new ServerClient(config.simulated)
  return new DemoClient((await (await fetch('knowledge.json')).json()) as Passage[])
}
