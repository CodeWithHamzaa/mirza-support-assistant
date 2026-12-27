import type { Model, ModelMessage, ModelReply, ToolSpec } from '../core/types.ts'

/** Works with any server that offers the OpenAI chat-completions format: LiteLLM, OpenAI, vLLM, Ollama and others. */
export class OpenAICompatibleModel implements Model {
  readonly name: string
  #url: string
  #key: string
  #timeoutMs: number

  constructor(options: { baseUrl: string; apiKey: string; model: string; timeoutMs?: number }) {
    this.name = options.model
    this.#url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`
    this.#key = options.apiKey
    this.#timeoutMs = options.timeoutMs ?? 30_000
  }

  async complete(request: { messages: ModelMessage[]; tools: ToolSpec[]; maxOutputTokens: number }): Promise<ModelReply> {
    const response = await fetch(this.#url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.#key}` },
      signal: AbortSignal.timeout(this.#timeoutMs),
      body: JSON.stringify({
        model: this.name,
        max_tokens: request.maxOutputTokens,
        messages: request.messages.map(toWire),
        tools: request.tools.map((t) => ({ type: 'function', function: t })),
      }),
    })
    // The body can repeat the customer's message, so only the status goes into the log.
    if (!response.ok) throw new Error(`The model server answered ${response.status}`)
    const data: any = await response.json()
    const message = data?.choices?.[0]?.message
    const { prompt_tokens: inputTokens, completion_tokens: outputTokens } = data?.usage ?? {}
    // Without usage numbers the spending cap would be blind, so this is an error, not a zero.
    if (!message || !Number.isFinite(inputTokens) || !Number.isFinite(outputTokens)) throw new Error('The model server sent an incomplete answer')
    return {
      text: typeof message.content === 'string' ? message.content : '',
      toolCalls: (message.tool_calls ?? []).map((c: any) => ({ id: String(c.id), name: String(c.function?.name), args: parseArgs(c.function?.arguments) })),
      usage: { inputTokens, outputTokens },
    }
  }
}

function toWire(m: ModelMessage) {
  if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content }
  if (m.role === 'assistant' && m.toolCalls?.length) {
    return { role: 'assistant', content: m.content || null, tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
  }
  return { role: m.role, content: m.content }
}

/** Models sometimes write broken JSON. An empty object makes the tool answer "nothing found" instead of crashing. */
function parseArgs(raw: unknown): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(String(raw))
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
