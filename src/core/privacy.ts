export const ORDER_NUMBER = /\bMC-[0-9A-Z]+-[0-9A-F]{8}\b/i
export const PHONE = /(?:\+92|0)[\s-]?3\d{2}[\s-]?\d{7}\b/

export const plainPhone = (value: string) => value.replace(/[\s-]/g, '').replace(/^\+92/, '0')

/** For the activity log: the owner sees what happened, not the customer's private details. */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(new RegExp(PHONE, 'g'), (m) => `${plainPhone(m).slice(0, 4)}…${m.slice(-2)}`)
    .replace(/\b\d{5}-?\d{7}-?\d\b/g, '[identity number]')
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, '[card number]')
}
