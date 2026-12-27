import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArticle } from '../core/knowledge.ts'
import type { Passage } from '../core/types.ts'

export function loadKnowledge(folder: string): Passage[] {
  return readdirSync(folder)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .flatMap((f) => parseArticle(f.slice(0, -3), readFileSync(join(folder, f), 'utf8')))
}
