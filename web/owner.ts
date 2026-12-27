import { WrongKey } from './client.ts'
import type { Client, OwnerView } from './client.ts'
import { dollars, h, rupees } from './dom.ts'

const STATUS: Record<string, string> = { approved: 'Approved, order cancelled', declined: 'Declined', failed: 'Too late, already shipped', expired: 'Expired' }

export function mountOwner(root: HTMLElement, client: Client & { ownerKey?: string }, changed: () => void, count: (n: number) => void) {
  const spending = h('section', { 'aria-labelledby': 'spend-title' })
  const approvals = h('section', { 'aria-labelledby': 'approve-title' })
  const activity = h('section', { 'aria-labelledby': 'activity-title' })
  const message = h('p', { class: 'owner-message', role: 'status' })

  const spent = h('strong', { class: 'spent' })
  const of = h('span')
  const bar = h('div', { class: 'bar' }, h('div'))
  const stopped = h('p', { class: 'stopped' }, 'The cap is reached. The model is not called until tomorrow, or until you raise the cap.')
  const capInput = h('input', { name: 'cap', type: 'number', min: '0', step: '0.0001', inputmode: 'decimal', id: 'cap' })
  let latest: OwnerView | undefined

  const run = async (work: () => Promise<OwnerView>, done?: string) => {
    try {
      render(await work())
      message.textContent = done ?? ''
      if (done) changed()
    } catch (error) {
      if (error instanceof WrongKey) askForKey(client.ownerKey ? 'That key is not right.' : '')
      else message.textContent = error instanceof Error ? error.message : 'Something went wrong'
    }
  }

  spending.append(
    h('h3', { id: 'spend-title' }, 'Spent today'),
    h('p', { class: 'figures' }, spent, of),
    bar,
    stopped,
    h('form', {
      class: 'cap',
      onsubmit: (e: Event) => {
        e.preventDefault()
        void run(() => client.setCap(Math.round(Number(capInput.value) * 1_000_000)), 'Cap saved.')
      },
    }, h('label', { for: 'cap' }, 'Daily cap in US dollars'), capInput, h('button', {}, 'Save cap')),
    h('button', { type: 'button', class: 'link', onclick: () => void run(() => client.setCap(latest?.spent ?? 0), 'Cap saved. Now send a message as the customer.') }, 'Set the cap to today’s spending, to see it stop'),
  )
  approvals.append(h('h3', { id: 'approve-title' }, 'Waiting for you'), h('div', { class: 'cards' }))
  activity.append(h('h3', { id: 'activity-title' }, 'What the assistant did'), h('ol', { class: 'activity' }))

  function askForKey(problem: string) {
    const key = h('input', { type: 'password', id: 'owner-key', name: 'owner-key', autocomplete: 'current-password', required: true })
    root.replaceChildren(
      h('form', { class: 'cap', onsubmit: (e: Event) => { e.preventDefault(); client.ownerKey = key.value; root.replaceChildren(spending, message, approvals, activity); void refresh() } },
        h('label', { for: 'owner-key' }, 'Owner key'), key, h('button', {}, 'Open'), problem && h('p', { class: 'stopped' }, problem)),
    )
  }

  function render(view: OwnerView) {
    latest = view
    spent.textContent = dollars(view.spent)
    of.textContent = ` of ${dollars(view.cap)}`
    const part = view.cap ? Math.min(1, view.spent / view.cap) : 1
    ;(bar.firstElementChild as HTMLElement).style.transform = `scaleX(${part})`
    stopped.hidden = view.activity[0]?.outcome !== 'stopped by the cap' && view.spent < view.cap
    bar.classList.toggle('full', !stopped.hidden)
    if (document.activeElement !== capInput) capInput.value = String(view.cap / 1_000_000)

    const open = view.approvals.filter((a) => a.status === 'waiting')
    const closed = view.approvals.filter((a) => a.status !== 'waiting').slice(0, 2)
    count(open.length)
    approvals.querySelector('.cards')!.replaceChildren(
      ...(open.length ? [] : [h('p', { class: 'empty' }, 'Nothing is waiting. Ask to cancel an order as the customer, and the request appears here.')]),
      ...open.map((a) =>
        h('article', { class: 'request' },
          h('h4', {}, `Cancel order ${a.orderNumber}?`),
          h('p', {}, `${rupees(a.orderTotal)}. The customer wrote: “${a.reason}”`),
          h('div', { class: 'choices' },
            h('button', { class: 'approve', onclick: () => void run(() => client.decide(a.id, true), 'Order cancelled.') }, 'Cancel the order'),
            h('button', { onclick: () => void run(() => client.decide(a.id, false), 'Request declined.') }, 'Decline')))),
      ...closed.map((a) => h('p', { class: 'closed' }, `${a.orderNumber}: ${STATUS[a.status]}`)),
    )

    const list = activity.querySelector('ol')!
    const wasOpen = new Set([...list.querySelectorAll('details[open]')].map((d) => (d as HTMLElement).dataset.id))
    const newest = view.activity[0]?.id
    const isNew = newest !== list.dataset.newest
    list.dataset.newest = newest ?? ''
    list.replaceChildren(
      ...(view.activity.length ? [] : [h('li', { class: 'empty' }, 'No messages yet.')]),
      ...view.activity.slice(0, 8).map((a) => {
        const row = h('details', { 'data-id': a.id },
          h('summary', {}, h('span', { class: 'question' }, a.question), h('span', { class: 'outcome', 'data-outcome': a.outcome }, a.outcome), h('span', { class: 'cost' }, dollars(a.cost))),
          h('ol', { class: 'steps' }, ...a.steps.map((s) => h('li', { 'data-kind': s.kind }, h('strong', {}, s.label), h('span', {}, s.detail)))))
        row.open = isNew ? a.id === newest : wasOpen.has(a.id)
        return h('li', {}, row)
      }),
    )
  }

  const refresh = () => run(() => client.owner())
  root.append(spending, message, approvals, activity)
  return { refresh }
}
