import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { commonSequences, worksOnTwoByTwo } from '../app/data/common-sequences.ts'
import cube from '../app/lib/cube-model.js'

assert.equal(new Set(commonSequences.map(item => item.name)).size, commonSequences.length)
for (const item of commonSequences) {
  assert(cube.parse(item.moves).length > 0, `${item.name} must contain moves`)
  if (worksOnTwoByTwo(item)) assert(item.moves.split(/\s+/).every(move => /^[URFDLB]/.test(move)), `${item.name} uses only 2×2 outer turns`)
}
const url = process.argv[2] || 'http://127.0.0.1:3333/#fundamentals'
const server = process.argv[2] ? null : spawn(process.execPath, ['.output/server/index.mjs'], { env: { ...process.env, PORT: '3333', HOST: '127.0.0.1' }, stdio: 'ignore' })
if (server) for (let attempt = 0; attempt < 120; attempt++) { try { if ((await fetch('http://127.0.0.1:3333/')).ok) break } catch {} await new Promise(resolve => setTimeout(resolve, 250)) }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' })
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', error => errors.push(error.message))
fs.mkdirSync('.screenshots', { recursive: true })
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('.fundamentals').waitFor()
  await page.screenshot({ path: '.screenshots/fundamentals-sequences.png' })
  assert.equal(await page.locator('.fundamentals-sequence-grid article').count(), commonSequences.length)
  assert.equal(await page.locator('.fundamentals-sequence-grid .practice-cube-net').count(), commonSequences.length)
  await page.getByRole('button', { name: '2×2', exact: true }).click()
  assert.equal(await page.locator('.fundamentals-sequence-grid article').count(), commonSequences.filter(worksOnTwoByTwo).length)
  await page.locator('.fundamentals-heading input').fill('Niklas')
  assert.equal(await page.locator('.fundamentals-sequence-grid article').count(), 3)
  await page.getByRole('button', { name: 'Cube notation' }).click()
  assert.equal(await page.locator('.fundamentals-notation-grid article').count(), 4)
  await page.getByRole('button', { name: '3×3', exact: true }).click()
  assert.equal(await page.locator('.fundamentals-notation-grid article').count(), 6)
  await page.getByRole('button', { name: 'Finger tricks' }).click()
  assert.equal(await page.locator('.fundamentals-finger-grid article').count(), 7)
  await page.getByRole('button', { name: 'Recognition & AUF' }).click()
  await page.locator('.fundamentals-auf-cases button').nth(1).click()
  await page.locator('.fundamentals-auf-answers button').nth(3).click()
  assert((await page.locator('.fundamentals-auf-feedback').textContent()).includes('Correct'))
  await page.getByRole('button', { name: '2×2', exact: true }).click()
  assert.equal(await page.locator('.fundamentals-shapes article').count(), 7)
  await page.getByRole('button', { name: 'Videos', exact: true }).click()
  assert.equal(await page.locator('.fundamentals-video-list button').count(), 10)
  await page.getByRole('button', { name: 'Recognition & AUF' }).click()
  await page.locator('.fundamentals-next button').click()
  assert(await page.locator('.two2-course').isVisible())
  await page.locator('.two2-methods button').filter({ hasText: 'Ortega' }).click()
  await page.locator('.two2-case').first().getByRole('button', { name: 'Study / replay' }).click()
  assert(await page.locator('.two2-studio').isVisible())
  await page.screenshot({ path: '.screenshots/two-by-two-case-studio.png' })
  assert(await page.locator('.two2-studio-content').getByText('Recognize this case').isVisible())
  await page.locator('.two2-studio-auf button').filter({ hasText: /^U$/ }).click()
  assert((await page.locator('.two2-studio-auf small').textContent()).includes("U'"))
  await page.getByRole('button', { name: 'Next move' }).click()
  assert((await page.locator('.two2-studio-player span').textContent()).includes('1 /'))
  await page.getByRole('button', { name: 'Close 2 by 2 case' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '2×2 mobile width')
  await page.locator('.two2-toolkit-link button').click()
  assert(await page.locator('.fundamentals').isVisible())
  assert(await page.getByRole('button', { name: '2×2', exact: true }).getAttribute('aria-pressed') === 'true')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Fundamentals mobile width')
  await page.screenshot({ path: '.screenshots/fundamentals-mobile.png' })
  assert.deepEqual(errors, [])
  console.log('Verified shared 2×2/3×3 sequences, notation, videos, recognition, AUF drill, and per-case replay.')
} finally { await browser.close(); server?.kill() }
