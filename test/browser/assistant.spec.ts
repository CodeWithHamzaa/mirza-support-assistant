import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const DEMO = 'http://localhost:4311/'
const SERVER = 'http://localhost:4310/'
const ask = async (page: Page, text: string) => {
  await page.getByLabel('Your message').fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Writing…')).toHaveCount(0)
}
const lastReply = (page: Page) => page.locator('.bubble.assistant').last()

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('cancelling needs both sides @phone', async ({ page, isMobile }) => {
  const side = (name: RegExp) => (isMobile ? page.getByRole('button', { name }).click() : Promise.resolve())
  await page.goto(DEMO)
  await page.getByRole('button', { name: 'Cancel my order', exact: true }).click()
  await page.getByRole('button', { name: /MC-SAMPLE1/ }).click()
  await expect(lastReply(page)).toContainText('Waiting for the owner')
  if (isMobile) await expect(page.getByLabel('1 waiting')).toBeVisible()
  await side(/^Owner/)
  await page.getByRole('button', { name: 'Cancel the order' }).click()
  await expect(page.getByText('MC-SAMPLE1-0000A1B2: Approved, order cancelled')).toBeVisible()
  await side(/^Customer/)
  await expect(lastReply(page)).toContainText('The owner approved')
  await ask(page, 'Where is my order?')
  await expect(lastReply(page)).toContainText('is cancelled')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('the assistant stops at the spending cap and continues when it is raised', async ({ page }) => {
  await page.goto(DEMO)
  await ask(page, 'How much is delivery?')
  await expect(lastReply(page)).toContainText('Rs. 200')
  await page.getByRole('button', { name: /Set the cap to today/ }).click()
  await ask(page, 'How do I pay?')
  await expect(lastReply(page)).toContainText('reached its limit')
  await page.getByLabel('Daily cap in US dollars').fill('0.02')
  await page.getByRole('button', { name: 'Save cap' }).click()
  await expect(page.getByText('Cap saved.')).toBeVisible()
  await ask(page, 'Can I pay by card?')
  await expect(lastReply(page)).toContainText('cash on delivery only')
})

test('the chat window and the owner page share one state', async ({ context, page }) => {
  const widget = await context.newPage()
  await page.goto(DEMO)
  await widget.goto(`${DEMO}widget.html`)
  await ask(widget, 'Cancel my order MC-SAMPLE1-0000A1B2 03001234567')
  await page.getByRole('button', { name: 'Decline' }).click()
  await expect(lastReply(widget)).toContainText('The owner declined')
})

test('a message is shown as text, never as markup', async ({ page }) => {
  await page.goto(DEMO)
  await ask(page, '<img src=x onerror="document.title=1"> <b>bold</b>')
  await expect(page.locator('.log img, .log b, .activity img')).toHaveCount(0)
})

test('on a server, the owner side needs the key', async ({ page }) => {
  await page.goto(SERVER)
  await ask(page, 'Is delivery free?')
  await expect(lastReply(page)).toContainText('Rs. 3,000')
  await page.getByLabel('Owner key').fill('wrong')
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByText('That key is not right.')).toBeVisible()
  await page.getByLabel('Owner key').fill('browser-test-owner-key-0123456789')
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.locator('.activity .question').first()).toHaveText('Is delivery free?')
})
