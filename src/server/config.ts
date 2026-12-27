import { OpenAICompatibleModel } from '../models/openai-compatible.ts'
import { ScriptedModel } from '../models/scripted.ts'
import type { Model } from '../core/types.ts'

type Env = Record<string, string | undefined>

export type Config = { port: number; ownerKey: string; dataDir: string; dailyCap: number; price: { inputPerMillion: number; outputPerMillion: number }; model: Model; trustProxy: boolean }

/** Reads the settings once at start. Anything wrong stops the server with a clear message. */
export function readConfig(env: Env): Config {
  const problems: string[] = []
  const number = (name: string, fallback: number) => {
    const value = env[name] === undefined || env[name] === '' ? fallback : Number(env[name])
    if (!Number.isFinite(value) || value < 0) problems.push(`${name} must be zero or a positive number`)
    return value
  }
  const ownerKey = env.OWNER_KEY ?? ''
  if (ownerKey.length < 24) problems.push('OWNER_KEY must have at least 24 characters. Create one with: openssl rand -base64 32')

  const { MODEL_BASE_URL: baseUrl, MODEL_API_KEY: apiKey, MODEL_NAME: name } = env
  const given = [baseUrl, apiKey, name].filter(Boolean).length
  if (given !== 0 && given !== 3) problems.push('Set all of MODEL_BASE_URL, MODEL_API_KEY and MODEL_NAME, or none of them for the scripted demo')
  const price = { inputPerMillion: number('PRICE_INPUT_PER_MILLION', 0.25), outputPerMillion: number('PRICE_OUTPUT_PER_MILLION', 1) }
  if (given === 3 && (!env.PRICE_INPUT_PER_MILLION || !env.PRICE_OUTPUT_PER_MILLION)) problems.push('Set PRICE_INPUT_PER_MILLION and PRICE_OUTPUT_PER_MILLION from your model price list. The spending cap depends on them')

  const config: Config = {
    port: number('PORT', 8080),
    ownerKey,
    dataDir: env.DATA_DIR ?? 'data',
    dailyCap: Math.round(number('DAILY_CAP_USD', 1) * 1_000_000),
    price,
    model: given === 3 ? new OpenAICompatibleModel({ baseUrl: baseUrl!, apiKey: apiKey!, model: name! }) : new ScriptedModel(),
    trustProxy: env.TRUST_PROXY === '1',
  }
  if (problems.length) throw new Error(`Cannot start:\n- ${problems.join('\n- ')}`)
  return config
}
