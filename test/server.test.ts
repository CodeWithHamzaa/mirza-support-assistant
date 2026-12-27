import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { createApp } from '../src/server/app.ts'
import { readConfig } from '../src/server/config.ts'
import { FileOrders, writeJson } from '../src/server/files.ts'
import { SAMPLE_ORDERS } from '../src/sample-orders.ts'

const KEY = 'test-owner-key-0123456789abcdef'
const SESSION = 'session-0123456789'

async function start(t: TestContext, env: Record<string, string> = {}, dataDir = mkdtempSync(join(tmpdir(), 'assistant-'))) {
  const config = readConfig({ OWNER_KEY: KEY, DATA_DIR: dataDir, ...env })
  const orders = join(dataDir, 'orders.json')
  writeJson(orders, SAMPLE_ORDERS)
  const webDir = join(dataDir, 'web')
  writeJson(join(webDir, 'index.html'), 'page')
  const { server } = createApp(config, new FileOrders(orders), { webDir })
  await new Promise<void>((done) => server.listen(0, done))
  t.after(() => server.close())
  const base = `http://localhost:${(server.address() as AddressInfo).port}`
  const call = async (method: string, path: string, body?: unknown, key?: string) => {
    const res = await fetch(base + path, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }), headers: key ? { authorization: `Bearer ${key}` } : {} })
    return { status: res.status, headers: res.headers, body: (await res.json().catch(() => null)) as any }
  }
  return { call, dataDir, base }
}

test('the owner side is closed without the key', async (t) => {
  const { call } = await start(t)
  assert.equal((await call('GET', '/api/owner')).status, 401)
  assert.equal((await call('GET', '/api/owner', undefined, 'wrong')).status, 401)
  assert.equal((await call('PUT', '/api/owner/cap', { cap: 1 }, 'wrong')).status, 401)
  assert.equal((await call('GET', '/api/owner', undefined, KEY)).status, 200)
})

test('guessing the owner key is slowed down', async (t) => {
  const { call } = await start(t)
  let last = 0
  for (let i = 0; i < 32; i++) last = (await call('GET', '/api/owner', undefined, `guess ${i}`)).status
  assert.equal(last, 429)
  assert.equal((await call('GET', '/api/owner', undefined, KEY)).status, 200)
})

test('a customer cannot approve a cancellation', async (t) => {
  const { call, dataDir } = await start(t)
  const chat = await call('POST', '/api/chat', { sessionId: SESSION, text: 'Cancel my order MC-SAMPLE1-0000A1B2 03001234567' })
  const path = `/api/approvals/${chat.body.approvalId}`
  assert.equal((await call('POST', path, { approve: true })).status, 401)
  assert.equal((await call('GET', path)).body.status, 'waiting')
  assert.equal((await call('POST', path, { approve: true }, KEY)).status, 200)
  assert.equal((await call('GET', path)).body.status, 'approved')
  assert.equal(JSON.parse(readFileSync(join(dataDir, 'orders.json'), 'utf8'))[0].status, 'CANCELLED')
})

test('spending and requests survive a restart', async (t) => {
  const first = await start(t)
  await first.call('POST', '/api/chat', { sessionId: SESSION, text: 'Cancel my order MC-SAMPLE1-0000A1B2 03001234567' })
  const second = await start(t, {}, first.dataDir)
  const view = (await second.call('GET', '/api/owner', undefined, KEY)).body
  assert.ok(view.spent > 0)
  assert.equal(view.approvals.length, 1)
})

test('bad requests get a clear answer', async (t) => {
  const { call, base } = await start(t)
  assert.equal((await call('POST', '/api/chat', 'not json')).status, 400)
  assert.equal((await call('POST', '/api/chat', { text: 'Hi', sessionId: 'short' })).status, 400)
  assert.equal((await call('POST', '/api/chat', 'x'.repeat(5_000))).status, 413)
  assert.equal((await call('PUT', '/api/owner/cap', { cap: -1 }, KEY)).status, 400)
  assert.equal((await call('DELETE', '/index.html')).status, 405)
  assert.equal((await fetch(`${base}/%2e%2e/state.json`)).status, 404)
  assert.equal((await fetch(`${base}/..%2fstate.json`)).status, 404)
  assert.match((await call('GET', '/')).headers.get('content-security-policy') ?? '', /default-src 'self'/)
})

test('unsafe settings stop the server', () => {
  assert.throws(() => readConfig({}), /OWNER_KEY/)
  assert.throws(() => readConfig({ OWNER_KEY: KEY, MODEL_NAME: 'x' }), /or none of them/)
  assert.throws(() => readConfig({ OWNER_KEY: KEY, MODEL_NAME: 'x', MODEL_API_KEY: 'y', MODEL_BASE_URL: 'http://z' }), /price list/)
  assert.throws(() => readConfig({ OWNER_KEY: KEY, DAILY_CAP_USD: 'lots' }), /DAILY_CAP_USD/)
})

test('a damaged state file stops the server instead of resetting the cap', async (t) => {
  const { dataDir } = await start(t)
  writeFileSync(join(dataDir, 'state.json'), '{"budget":')
  assert.throws(() => createApp(readConfig({ OWNER_KEY: KEY, DATA_DIR: dataDir }), new FileOrders('none')))
})

test('works with an OpenAI-compatible model server', async (t) => {
  const seen: any[] = []
  const usage = { prompt_tokens: 1_000, completion_tokens: 50 }
  const model = createServer(async (req, res) => {
    let text = ''
    for await (const part of req) text += part
    const body = JSON.parse(text)
    seen.push({ body, key: req.headers.authorization, path: req.url })
    const message = seen.length === 1
      ? { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search_help', arguments: '{"question":"delivery charges"}' } }] }
      : { content: 'Delivery costs Rs. 200.' }
    res.end(JSON.stringify({ choices: [{ message }], usage }))
  })
  await new Promise<void>((done) => model.listen(0, done))
  t.after(() => model.close())
  const { call } = await start(t, { MODEL_BASE_URL: `http://localhost:${(model.address() as AddressInfo).port}/v1/`, MODEL_API_KEY: 'secret', MODEL_NAME: 'shop-model', PRICE_INPUT_PER_MILLION: '1', PRICE_OUTPUT_PER_MILLION: '4' })

  const answer = await call('POST', '/api/chat', { sessionId: SESSION, text: 'How much is delivery?' })
  assert.equal(answer.body.reply, 'Delivery costs Rs. 200.')
  assert.equal(answer.body.sources[0].id, 'delivery/delivery-charges')
  assert.equal(seen[0].path, '/v1/chat/completions')
  assert.equal(seen[0].key, 'Bearer secret')
  assert.deepEqual(seen[1].body.messages.slice(-2).map((m: any) => [m.role, m.tool_call_id ?? m.tool_calls[0].id]), [['assistant', 'c1'], ['tool', 'c1']])
  assert.equal((await call('GET', '/api/owner', undefined, KEY)).body.spent, 2 * (1_000 + 200))
})
