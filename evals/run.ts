// Measures the help-article search: `npm run eval`. Exits with an error if quality drops.
import { readFileSync } from 'node:fs'
import { KnowledgeBase, MIN_SCORE } from '../src/core/knowledge.ts'
import { loadKnowledge } from '../src/server/load-knowledge.ts'

type Case = [question: string, passageId: string | null]
const load = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as Case[]
const kb = new KnowledgeBase(loadKnowledge('knowledge'))

function measure(cases: Case[], minScore = MIN_SCORE) {
  const misses: string[] = []
  let first = 0, topTwo = 0, honest = 0
  const covered = cases.filter(([, id]) => id)
  const uncovered = cases.filter(([, id]) => !id)
  for (const [q, id] of covered) {
    const hits = kb.search(q, 2, minScore).map((h) => h.id)
    if (hits[0] === id) first++
    if (hits.includes(id!)) topTwo++
    if (hits[0] !== id) misses.push(`${q}  -> ${hits[0] ?? 'nothing'} (wanted ${id})`)
  }
  for (const [q] of uncovered) {
    const [hit] = kb.search(q, 1, minScore)
    if (!hit) honest++
    else misses.push(`${q}  -> ${hit.id} ${hit.score.toFixed(2)} (wanted nothing)`)
  }
  return { first, topTwo, covered: covered.length, honest, uncovered: uncovered.length, misses }
}

// questions.json was used while tuning the search. unseen.json was written before tuning and never tuned on.
if (process.argv.includes('--sweep')) {
  for (let m = 0.5; m <= 3; m += 0.25) {
    const r = measure(load('questions.json'), m)
    console.log(`minimum score ${m}: first ${r.first}, top two ${r.topTwo}, honest ${r.honest}`)
  }
}
let failed = false
for (const file of ['questions.json', 'unseen.json']) {
  const r = measure(load(file))
  console.log(`\n${file}`)
  console.log(`  Right article first:      ${r.first} of ${r.covered}`)
  console.log(`  Right article in top two: ${r.topTwo} of ${r.covered}`)
  console.log(`  Said "I do not know":     ${r.honest} of ${r.uncovered} questions the articles do not cover`)
  for (const m of r.misses) console.log(`    miss: ${m}`)
  failed ||= r.topTwo / r.covered < 0.75 || r.honest / r.uncovered < 0.8
}
if (failed) process.exit(1)
