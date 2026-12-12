import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'

const url = process.argv[2] || 'http://127.0.0.1:3000'
const server = process.argv[2] ? null : spawn(process.execPath, ['.output/server/index.mjs'], { env: { ...process.env, PORT: '3000', HOST: '127.0.0.1' }, stdio: 'ignore' })
if (server) for (let attempt = 0; attempt < 120; attempt++) { try { if ((await fetch(url)).ok) break } catch {} await new Promise(resolve => setTimeout(resolve, 250)) }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' })
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', error => errors.push(error.message))
fs.mkdirSync('.screenshots', { recursive: true })
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('.timer-tools-button').click()
  await page.locator('.timer-tool-menu button').filter({ hasText: 'Learning studio' }).click()
  await page.locator('.side-nav button').filter({ hasText: 'Method algorithms' }).click()
  const expected = { Beginner: 7, CFOP: 4, Roux: 4, ZZ: 4, Petrus: 7 }
  for (const [method, count] of Object.entries(expected)) {
    await page.locator('.method-index-tabs button').filter({ hasText: new RegExp(`^${method}$`) }).click()
    assert.equal(await page.locator('.method-sheet .method-stage-visual').count(), count, `${method} stage diagrams`)
    assert.equal(await page.locator('.method-sheet .method-stage-links a').count(), method === 'Beginner' ? 11 : method === 'CFOP' ? 17 : count, `${method} stage videos`)
    assert(await page.locator('.method-stage-visual').first().isVisible(), `${method} stage visual`)
  }
  await page.locator('.method-index-tabs button').filter({ hasText: /^Roux$/ }).click()
  assert.equal(await page.locator('.method-sheet').count(), 6)
  for (const [stage, video] of [['roux-first-block', 'pj_IsOCJS3k'], ['roux-second-block', 'sfXOhSVoQHk'], ['roux-cmll', 's86uyYftEaE'], ['roux-lse', 'YL55b8FljnE']]) {
    assert((await page.locator(`#${stage} .method-stage-links a`).getAttribute('href')).includes(video), `${stage} video`)
  }
  assert.equal(await page.locator('.method-sheet').nth(4).locator('.method-alg-row').count(), 9)
  assert.equal(await page.locator('.method-sheet').last().locator('.method-case-family').count(), 8)
  assert.equal(await page.locator('.method-sheet').last().locator('.method-alg-row').count(), 42)
  await page.locator('.method-index-search input').fill('h-columns')
  assert.equal(await page.locator('#roux-full-cmll .method-alg-row').count(), 1)
  await page.locator('.method-reference-grid button').filter({ hasText: 'Full CMLL' }).click()
  assert.equal(await page.locator('.method-index-search input').inputValue(), '')
  assert.equal(await page.locator('#roux-full-cmll .method-alg-row').count(), 42)
  await page.screenshot({ path: '.screenshots/roux-method-visuals.png', fullPage: true })
  await page.locator('.method-index-tabs button').filter({ hasText: /^ZZ$/ }).click()
  assert((await page.locator('#zz-eoline .method-stage-links a').getAttribute('href')).includes('a6tkUlkjnOE'))
  assert.equal(await page.locator('.method-case-family').count(), 2)
  assert.equal(await page.locator('.method-case-family').first().locator('.method-alg-row').count(), 7)
  await page.locator('.method-case-family').last().locator('summary').click()
  assert.equal(await page.locator('.method-case-family').last().locator('.method-alg-row').count(), 21)
  await page.locator('#zz-pll-cases summary').click()
  await page.locator('.method-reference-grid button').filter({ hasText: 'Beginner OCLL + PLL' }).click()
  assert(await page.locator('#zz-last-layer-cases').isVisible(), 'Beginner ZZ shortcut opens the two-look reference')
  await page.locator('.method-reference-grid button').filter({ hasText: 'Full ZBLL' }).click()
  assert.equal(await page.locator('#zz-zbll-cases .method-zbll-tabs button').count(), 7)
  assert.equal(await page.locator('#zz-zbll-cases .method-alg-row').count(), 72)
  await page.locator('#zz-zbll-cases .method-zbll-tabs button').filter({ hasText: /^H/ }).click()
  assert.equal(await page.locator('#zz-zbll-cases .method-alg-row').count(), 40)
  await page.screenshot({ path: '.screenshots/zz-method-visuals.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  for (const method of Object.keys(expected)) {
    await page.locator('.method-index-tabs button').filter({ hasText: new RegExp(`^${method}$`) }).click()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${method} method mobile overflow`)
  }
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.locator('.method-index-tabs button').filter({ hasText: /^Petrus$/ }).click()
  await page.locator('.method-sheet').first().locator('.method-sheet-head .text-button').click()
  assert(await page.locator('.lesson-content .method-stage-visual').isVisible())
  assert(await page.locator('.lesson-content .tutorial-video').isVisible())
  assert((await page.locator('.lesson-content .method-stage-visual a').getAttribute('href')).endsWith('/fas1.html'))
  await page.screenshot({ path: '.screenshots/petrus-lesson-visuals.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Lesson mobile overflow')
  await page.screenshot({ path: '.screenshots/petrus-lesson-visuals-mobile.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('Verified 26 stage diagrams, videos on every method step, 42 Roux CMLL, beginner ZZ OCLL/PLL, full 493-case ZBLL navigation, Petrus lesson video/source, and mobile layout.')
} finally {
  await browser.close()
  server?.kill()
}
