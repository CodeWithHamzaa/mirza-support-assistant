import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Order, OrderStatus, OrderStore } from '../core/types.ts'

export function readJson<T>(file: string): T | undefined {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  return JSON.parse(text) as T
}

/** Writes a new file and swaps it in, so a crash can never leave half a file behind. */
export function writeJson(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.new`, JSON.stringify(value), { mode: 0o600 })
  renameSync(`${file}.new`, file)
}

/** Sample adapter. A real shop replaces it with calls to its own database or API. */
export class FileOrders implements OrderStore {
  #file: string
  constructor(file: string) {
    this.#file = file
  }
  async find(orderNumber: string, phone: string): Promise<Order | null> {
    return (readJson<Order[]>(this.#file) ?? []).find((o) => o.orderNumber === orderNumber && o.delivery.phone === phone) ?? null
  }
  async setStatus(orderNumber: string, from: readonly OrderStatus[], to: OrderStatus): Promise<boolean> {
    const orders = readJson<Order[]>(this.#file) ?? []
    const order = orders.find((o) => o.orderNumber === orderNumber)
    if (!order || !from.includes(order.status)) return false
    order.status = to
    writeJson(this.#file, orders)
    return true
  }
}
