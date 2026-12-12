import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'

const url = process.argv[2] || 'http://127.0.0.1:3000'
const server = process.argv[2] ? null : spawn(process.execPath, ['.output/server/index.mjs'], { env: { ...process.env, PORT: '3000', HOST: '127.0.0.1' }, stdio: 'ignore' })
if (server) for (let attempt = 0; attempt < 120; attempt++) { try { if ((await fetch(url)).ok) break } catch {} await new Promise(resolve => setTimeout(resolve, 250)) }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', error => errors.push(error.message))
const filter = label => page.locator('.filter-tabs button').filter({ hasText: new RegExp(`^${label}$`) }).click()

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('.timer-tools-button').click()
  await page.locator('.timer-tool-menu button').filter({ hasText: 'Learning studio' }).click()
  await page.locator('.side-nav button').filter({ hasText: 'Algorithm library' }).click()
  await filter('F2L')
  await page.locator('.guide-case-row').first().waitFor()
  assert.equal(await page.locator('.library-reference-group').count(), 8)
  assert.equal(await page.locator('.guide-case-row').count(), 77)
  assert.equal(await page.locator('[data-case="f2l-1"] .guide-slot-solution').count(), 8)
  assert.match(await page.locator('[data-case="f2l-1"]').innerText(), /FR[\s\S]*FL[\s\S]*BL[\s\S]*BR/)
  await page.locator('.library-reference-group').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: '.screenshots/reference-f2l-desktop.png' })

  await filter('OLL')
  assert.equal(await page.locator('.library-reference-group').count(), 14)
  assert.equal(await page.locator('.guide-case-row').count(), 57)
  assert.match(await page.locator('[data-case="oll-33"]').innerText(), /Sexy followed by sledge/)
  await page.locator('.library-reference-group').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: '.screenshots/reference-oll-desktop.png' })

  await filter('PLL')
  assert.equal(await page.locator('.library-reference-group').count(), 5)
  assert.equal(await page.locator('.guide-case-row').count(), 21)
  assert.match(await page.locator('[data-case="pll-Ga"]').innerText(), /Recognize:[\s\S]*Execution:/)
  await page.locator('.library-reference-group').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: '.screenshots/reference-pll-desktop.png' })

  await filter('Common sequences')
  assert.equal(await page.locator('.common-sequence-card').count(), 27)
  assert.match(await page.locator('.common-sequences').innerText(), /Sexy[\s\S]*R U R' U'/)
  await page.locator('.side-nav button').filter({ hasText: 'Complete guides' }).click()
  await page.getByRole('tablist', { name: 'Reference guide' }).getByRole('tab', { name: /Common sequences/ }).click()
  assert.equal(await page.locator('.common-sequence-card').count(), 27)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.screenshot({ path: '.screenshots/reference-sequences-mobile.png' })
  assert.deepEqual(errors, [])
  console.log('Reference layout browser checks passed: all case families, per-case details, sequences and mobile width.')
} finally {
  await browser.close()
  server?.kill()
}
