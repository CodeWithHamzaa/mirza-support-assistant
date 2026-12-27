import { join } from 'node:path'
import type { Order } from '../core/types.ts'
import { SAMPLE_ORDERS } from '../sample-orders.ts'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { FileOrders, readJson, writeJson } from './files.ts'

try {
  const config = readConfig(process.env)
  const ordersFile = join(config.dataDir, 'orders.json')
  if (!readJson<Order[]>(ordersFile)) writeJson(ordersFile, SAMPLE_ORDERS)
  const { server } = createApp(config, new FileOrders(ordersFile))
  server.listen(config.port, () => console.log(`Listening on port ${config.port}, model: ${config.model.name}`))
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.close(() => process.exit(0)))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
