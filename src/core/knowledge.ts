import type { Passage } from './types.ts'

/**
 * Splits one Markdown file into passages: `# Article`, then one passage for each `## Title`.
 * An `Asked as:` line lists other ways customers say it. It is searched, but never shown.
 */
export function parseArticle(name: string, markdown: string): Passage[] {
  const article = markdown.match(/^# (.+)$/m)?.[1]?.trim() ?? name
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [title = '', ...body] = section.split('\n')
      const slug = title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      const askedAs = body.find((line) => line.startsWith('Asked as:'))?.slice(9).trim() ?? ''
      const text = body.filter((line) => !line.startsWith('Asked as:')).join(' ').replace(/\s+/g, ' ').trim()
      return { id: `${name}/${slug}`, article, title: title.trim(), text, askedAs }
    })
    .filter((p) => p.title && p.text)
}

const STOP = new Set(
  'a an and any are as at be been but by can could did do does for from had has have how i if in is it its me my of on or our please so some than that the their them then there they this to us was we what when where which who will with would you your am im ive hi hello thanks thank want need tell about policy came get got give let just really if possible first happen something thing'.split(' '),
)

// Customers and help articles use different words for the same thing.
const SAME: Record<string, string> = {
  shipping: 'deliver', ship: 'deliver', courier: 'deliver', arrive: 'deliver', dispatch: 'deliver', rider: 'deliver',
  fee: 'charge', cost: 'charge', price: 'charge', long: 'time', soon: 'time', day: 'time',
  cod: 'cash', jazzcash: 'wallet', easypaisa: 'wallet', visa: 'card', credit: 'card',
  broken: 'damage', faulty: 'damage', defective: 'damage', crack: 'damage', incorrect: 'wrong',
  swap: 'exchange', replace: 'exchange', guarantee: 'warranty',
  package: 'parcel', box: 'parcel', returnable: 'return', fragrance: 'perfume',
  abroad: 'country', international: 'country', overseas: 'country', signup: 'account', register: 'account', login: 'account',
  invoice: 'receipt', bill: 'receipt', unavailable: 'stock', preorder: 'booking', edit: 'chang',
}

const stem = (word: string) => {
  const root = word.length > 4 ? word.replace(/(ies)$/, 'y').replace(/(ing|ery|ed|es|s|e)$/, '') : word.replace(/s$/, '')
  return root
}
const SAME_STEMS = new Map(Object.entries(SAME).map(([from, to]) => [stem(from), stem(to)]))

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((w) => !STOP.has(w) && !/^(\d+|rs|pkr)$/.test(w))
    .map(stem)
    .map((w) => SAME_STEMS.get(w) ?? w)
}

export type Hit = Passage & { score: number }

/** BM25 keyword search. Small shops have tens of passages, so this needs no vector database. */
export class KnowledgeBase {
  readonly passages: Passage[]
  #docs: Map<string, number>[]
  #lengths: number[]
  #seenIn = new Map<string, number>()
  #average: number

  constructor(passages: Passage[]) {
    this.passages = passages
    this.#docs = passages.map((p) => {
      const counts = new Map<string, number>()
      // The title says what the passage is about, so it counts three times.
      for (const t of tokens(`${p.title} ${p.title} ${p.title} ${p.askedAs} ${p.article} ${p.text}`)) counts.set(t, (counts.get(t) ?? 0) + 1)
      for (const t of counts.keys()) this.#seenIn.set(t, (this.#seenIn.get(t) ?? 0) + 1)
      return counts
    })
    this.#lengths = this.#docs.map((d) => [...d.values()].reduce((a, b) => a + b, 0))
    this.#average = this.#lengths.reduce((a, b) => a + b, 0) / Math.max(1, passages.length)
  }

  /** The best passages, or none when the question is not covered. `minScore` is set by evals/run.ts. */
  search(question: string, limit = 3, minScore = MIN_SCORE): Hit[] {
    const words = [...new Set(tokens(question))]
    if (!words.length) return []
    const known = words.filter((w) => this.#seenIn.has(w)).length / words.length
    return this.passages
      .map((p, i) => ({ ...p, score: this.#score(words, i) * known }))
      .filter((hit) => hit.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
  }

  #score(words: string[], i: number): number {
    const doc = this.#docs[i]!
    let score = 0
    for (const w of words) {
      const n = doc.get(w)
      if (!n) continue
      const seen = this.#seenIn.get(w)!
      const rarity = Math.log(1 + (this.passages.length - seen + 0.5) / (seen + 0.5))
      score += (rarity * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * this.#lengths[i]!) / this.#average))
    }
    return score
  }
}

/** Below this the assistant says that it does not know. Chosen with `npm run eval -- --sweep`. */
export const MIN_SCORE = 2
