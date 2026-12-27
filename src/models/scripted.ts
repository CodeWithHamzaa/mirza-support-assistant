import { guessTokens } from '../core/budget.ts'
import { ORDER_NUMBER, PHONE, plainPhone } from '../core/privacy.ts'
import type { Model, ModelMessage, ModelReply, ToolCall } from '../core/types.ts'

type Result = Record<string, any>

const CANCEL = /\bcancel/i
const STATUS = /\b(where|track|status|when will)\b.*\b(order|parcel|package|it)\b|\bmy (order|parcel|package)\b|\btrack\b/i
const PERSON = /\b(person|human|agent|someone|complain|complaint|manager)\b|^\s*(yes|yes please|ok|sure)\W*$/i
const GREETING = /^\s*(hi|hello|hey|salam|assalam\w*( o)? ?\w*|good (morning|evening|afternoon))\W*$/i
const THANKS = /^\s*(thanks?|thank you|great|perfect)\b/i
const POLICY = /\b(can i|how|if|after|until|late|policy|who)\b/i

/**
 * Stands in for an AI model in the public demo and in tests. It follows fixed rules, costs nothing and
 * needs no key. Everything around it (tools, cap, approvals, sources) is the same code a real model uses.
 */
export class ScriptedModel implements Model {
  readonly name = 'scripted demo (no AI model)'

  async complete({ messages }: { messages: ModelMessage[] }): Promise<ModelReply> {
    const decision = decide(messages)
    const text = typeof decision === 'string' ? decision : ''
    const toolCalls: ToolCall[] = typeof decision === 'string' ? [] : [{ id: `call_${messages.length}`, ...decision }]
    return { text, toolCalls, usage: { inputTokens: guessTokens(JSON.stringify(messages)), outputTokens: guessTokens(text || JSON.stringify(decision)) } }
  }
}

function decide(messages: ModelMessage[]): string | { name: string; args: Record<string, unknown> } {
  const last = messages.at(-1)!
  const said = messages.filter((m) => m.role === 'user').map((m) => m.content)
  const text = said.at(-1) ?? ''
  if (last.role === 'tool') return afterTool(last.name, JSON.parse(last.content) as Result, said)

  const intent = intentOf(said)
  if (intent === 'cancel' || intent === 'status') {
    const everything = said.join(' \n ')
    const order_number = everything.match(new RegExp(ORDER_NUMBER, 'gi'))?.at(-1)?.toUpperCase()
    const phone = everything.match(new RegExp(PHONE, 'g'))?.at(-1)
    if (!order_number || !phone) {
      const missing = [!order_number && 'your order number (it starts with MC)', !phone && 'the phone number you ordered with'].filter(Boolean).join(' and ')
      return `Sure. Please send me ${missing}.`
    }
    return { name: 'get_order', args: { order_number, phone: plainPhone(phone) } }
  }
  if (GREETING.test(text)) return 'Hello! Ask me about delivery, payment, returns or your order.'
  if (THANKS.test(text)) return 'You are welcome.'
  if (PERSON.test(text)) return { name: 'ask_a_person', args: { summary: said.slice(-2).join(' / ') } }
  return { name: 'search_help', args: { question: text } }
}

/** A message with only a number or phone continues the request before it. */
function intentOf(said: string[]): 'cancel' | 'status' | null {
  for (const text of [...said].reverse()) {
    const hasDetails = ORDER_NUMBER.test(text) || PHONE.test(text)
    if (CANCEL.test(text) && (hasDetails || !POLICY.test(text))) return 'cancel'
    if (STATUS.test(text) && !/\b(change|edit|number|address)\b/i.test(text)) return 'status'
    if (!hasDetails) return null
    if (text.replace(new RegExp(ORDER_NUMBER, 'gi'), '').replace(new RegExp(PHONE, 'g'), '').trim().length > 40) return 'status'
  }
  return 'status'
}

const STATUS_TEXT: Record<string, string> = {
  PLACED: 'has been placed and is waiting to be confirmed',
  CONFIRMED: 'is confirmed',
  PROCESSING: 'is being packed',
  SHIPPED: 'is on its way',
  DELIVERED: 'was delivered',
  CANCELLED: 'is cancelled',
  RETURNED: 'was returned',
}

function afterTool(name: string, r: Result, said: string[]): string | { name: string; args: Record<string, unknown> } {
  if (name === 'search_help') return r.results[0]?.text ?? 'I do not know.'
  if (name === 'ask_a_person') return 'Done. I passed this chat to our team, and a person will reply to you.'
  if (name === 'request_cancellation') {
    return r.ok ? 'I sent your cancellation request to the shop owner. The order is cancelled only after the owner approves it.' : `This order cannot be cancelled here. ${r.why}`
  }
  if (!r.found) return 'I could not find an order with that number and phone. Please check both and send them again.'
  const summary = `Order ${r.order_number} ${STATUS_TEXT[r.status] ?? r.status}. It contains ${r.items.join(', ')}, and the total is Rs. ${r.total_pkr.toLocaleString('en-US')}.`
  if (intentOf(said) !== 'cancel') return summary
  if (!r.can_be_cancelled) return `${summary} It is too late to cancel it here.`
  return { name: 'request_cancellation', args: { order_number: r.order_number, reason: said.findLast((t) => CANCEL.test(t)) ?? '' } }
}
