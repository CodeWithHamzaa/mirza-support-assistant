export type OrderStatus = 'PLACED' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'RETURNED'

/** The same shape Mirza Cart returns from its order lookup. */
export type Order = {
  orderNumber: string
  status: OrderStatus
  createdAt: string
  items: { name: string; quantity: number; unitPrice: number }[]
  orderTotal: number
  delivery: { phone: string; city?: string }
}

/** The only door to the shop's orders. Write one small adapter per shop. */
export interface OrderStore {
  find(orderNumber: string, phone: string): Promise<Order | null>
  /** Changes the status only if it is still one of `from`. Returns false otherwise. */
  setStatus(orderNumber: string, from: readonly OrderStatus[], to: OrderStatus): Promise<boolean>
}

export type Passage = { id: string; article: string; title: string; text: string; askedAs: string }

export type ToolCall = { id: string; name: string; args: Record<string, unknown> }
export type ModelMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; content: string; toolCallId: string; name: string }

export type Usage = { inputTokens: number; outputTokens: number }
export type ModelReply = { text: string; toolCalls: ToolCall[]; usage: Usage }
export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> }

export interface Model {
  readonly name: string
  complete(request: { messages: ModelMessage[]; tools: ToolSpec[]; maxOutputTokens: number }): Promise<ModelReply>
}

export type Clock = () => number
