import type { Order } from './core/types.ts'

/** Invented orders, so that the assistant has something to look up. */
export const SAMPLE_ORDERS: Order[] = [
  { orderNumber: 'MC-SAMPLE1-0000A1B2', status: 'PLACED', createdAt: '2026-12-26T09:00:00.000Z', items: [{ name: 'Arc Table Lamp', quantity: 1, unitPrice: 3299 }], orderTotal: 3299, delivery: { phone: '03001234567', city: 'Karachi' } },
  { orderNumber: 'MC-SAMPLE2-0000C3D4', status: 'SHIPPED', createdAt: '2026-12-24T09:00:00.000Z', items: [{ name: 'Metro Canvas Backpack', quantity: 1, unitPrice: 2999 }], orderTotal: 3199, delivery: { phone: '03007654321', city: 'Lahore' } },
]
