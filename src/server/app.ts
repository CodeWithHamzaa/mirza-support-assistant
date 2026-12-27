import { createHash, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { Assistant } from '../core/assistant.ts'
import { Budget } from '../core/budget.ts'
import { KnowledgeBase } from '../core/knowledge.ts'
import { ownerView, snapshot } from '../core/state.ts'
import type { SavedState } from '../core/state.ts'
import type { OrderStore } from '../core/types.ts'
import type { Config } from './config.ts'
import { readJson, writeJson } from './files.ts'
import { loadKnowledge } from './load-knowledge.ts'

const CHANNEL = 'website'
const MAX_BODY = 4_096
const REQUESTS_PER_MINUTE = 30
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml' }
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function createApp(config: Config, orders: OrderStore, options: { knowledgeDir?: string; webDir?: string } = {}): { server: Server; assistant: Assistant } {
  const stateFile = join(config.dataDir, 'state.json')
  const saved = readJson<SavedState>(stateFile)
  const assistant = new Assistant({
    model: config.model,
    knowledge: new KnowledgeBase(loadKnowledge(options.knowledgeDir ?? 'knowledge')),
    orders,
    price: config.price,
    budget: new Budget({ caps: { [CHANNEL]: config.dailyCap }, state: saved?.budget }),
    approvals: saved?.approvals,
    activity: saved?.activity,
  })
  const save = () => writeJson(stateFile, snapshot(assistant))
  const webDir = options.webDir ?? 'dist/web'

  const visits = new Map<string, { count: number; since: number }>()
  const limit = (key: string) => {
    const now = Date.now()
    if (visits.size > 10_000) visits.clear()
    const visit = visits.get(key)
    if (!visit || now - visit.since > 60_000) return void visits.set(key, { count: 1, since: now })
    if (++visit.count > REQUESTS_PER_MINUTE) throw new HttpError(429, 'Too many requests. Please wait a minute.')
  }
  const address = (req: IncomingMessage) => {
    // Only a proxy that you run yourself may name the visitor. Otherwise anyone could invent an address.
    const forwarded = config.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : ''
    return forwarded || req.socket.remoteAddress || 'unknown'
  }
  const digest = (value: string) => createHash('sha256').update(value).digest()
  const requireOwner = (req: IncomingMessage) => {
    const given = String(req.headers.authorization ?? '').replace(/^Bearer /, '')
    if (timingSafeEqual(digest(given), digest(config.ownerKey))) return
    limit(`owner ${address(req)}`)
    throw new HttpError(401, 'Wrong owner key')
  }

  async function api(req: IncomingMessage, path: string): Promise<unknown> {
    const route = `${req.method} ${path}`
    if (route === 'GET /api/health') return { ok: true }
    if (route === 'GET /api/config') return { mode: 'server', simulated: config.model.name.startsWith('scripted') }
    if (route === 'POST /api/chat') {
      limit(address(req))
      const body = await readBody(req)
      if (typeof body.text !== 'string' || typeof body.sessionId !== 'string' || !/^[\w-]{16,64}$/.test(body.sessionId)) throw new HttpError(400, 'Send text and sessionId')
      const answer = await assistant.ask({ text: body.text, sessionId: body.sessionId, channel: CHANNEL })
      save()
      return answer
    }

    const approvalStatus = path.match(/^\/api\/approvals\/([\w-]{36})$/)?.[1]
    if (req.method === 'GET' && approvalStatus) {
      // The random id is known only to the chat that asked, and the answer holds no personal details.
      const approval = assistant.approvals.list.find((a) => a.id === approvalStatus)
      if (!approval) throw new HttpError(404, 'Not found')
      return { status: approval.status, orderNumber: approval.orderNumber }
    }

    if (path.startsWith('/api/')) requireOwner(req)
    if (route === 'GET /api/owner') return ownerView(assistant, CHANNEL)
    if (route === 'PUT /api/owner/cap') {
      const { cap } = await readBody(req)
      if (!Number.isSafeInteger(cap) || (cap as number) < 0) throw new HttpError(400, 'The cap must be zero or more')
      assistant.budget.setCap(CHANNEL, cap as number)
      save()
      return ownerView(assistant, CHANNEL)
    }
    if (req.method === 'POST' && approvalStatus) {
      const { approve } = await readBody(req)
      if (typeof approve !== 'boolean') throw new HttpError(400, 'Send approve as true or false')
      if (!(await assistant.approvals.decide(approvalStatus, approve))) throw new HttpError(404, 'Not found')
      save()
      return ownerView(assistant, CHANNEL)
    }
    throw new HttpError(404, 'Not found')
  }

  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    try {
      if (path.startsWith('/api/')) return send(res, 200, await api(req, path))
      if (path === '/config.json') return send(res, 200, await api(req, '/api/config').catch(() => ({})))
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed')
      file(res, webDir, path)
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500
      if (status === 500) console.error('request failed', error instanceof Error ? error.name : 'unknown')
      send(res, status, { error: error instanceof HttpError ? error.message : 'Something went wrong' })
    }
  })
  server.requestTimeout = 60_000
  server.headersTimeout = 10_000
  return { server, assistant }
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = ''
  for await (const part of req) {
    text += part
    if (text.length > MAX_BODY) throw new HttpError(413, 'The message is too large')
  }
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>
  } catch {
    // Answered below.
  }
  throw new HttpError(400, 'Send a JSON object')
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function file(res: ServerResponse, root: string, path: string) {
  let clean: string
  try {
    clean = normalize(decodeURIComponent(path)).replace(/^([/\\]|\.\.)+/, '')
  } catch {
    throw new HttpError(400, 'Bad address')
  }
  const name = join(root, clean || 'index.html')
  if (clean.includes('\0') || !existsSync(name) || !statSync(name).isFile()) throw new HttpError(404, 'Not found')
  res.writeHead(200, { ...HEADERS, 'content-type': TYPES[extname(name)] ?? 'application/octet-stream' })
  createReadStream(name).pipe(res)
}
