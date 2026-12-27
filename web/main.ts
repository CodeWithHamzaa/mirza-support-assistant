import { mountChat } from './chat.ts'
import { connect } from './client.ts'
import { mountOwner } from './owner.ts'

const client = await connect()
document.documentElement.dataset.simulated = String(client.simulated)

const ownerRoot = document.getElementById('owner')
const chat = mountChat(document.getElementById('chat')!, client, () => void owner?.refresh())
const badge = document.getElementById('waiting-count')
const owner = ownerRoot && mountOwner(ownerRoot, client, () => void chat.refresh(), (n) => {
  if (!badge) return
  badge.textContent = n ? String(n) : ''
  badge.setAttribute('aria-label', n ? `${n} waiting` : '')
})
void owner?.refresh()
client.watch(() => {
  void owner?.refresh()
  void chat.refresh()
})

// On a phone the two sides are shown one at a time.
const tabs = [...document.querySelectorAll<HTMLButtonElement>('[data-side]')]
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    document.body.dataset.show = tab.dataset.side
    for (const t of tabs) t.setAttribute('aria-pressed', String(t === tab))
  })
}
