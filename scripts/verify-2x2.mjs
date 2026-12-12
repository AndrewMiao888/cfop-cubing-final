import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import cases from '../app/data/two-by-two-cases.json' with { type: 'json' }
import cube from '../app/lib/cube-model.js'

const expected = { oll: 7, pbl: 5, cll: 42, eg1: 43, eg2: 43 }
for (const [set, count] of Object.entries(expected)) {
  assert.equal(cases[set].length, count, `${set} case count`)
  for (const item of cases[set]) {
    const before = cube.facelets(cube.caseState(item.algorithm))
    assert([0, 2, 6, 8].every(index => before.D[index] === 'D'), `${item.id} must preserve the first face`)
    const after = cube.facelets(cube.apply(cube.caseState(item.algorithm), item.algorithm))
    assert([0, 2, 6, 8].every(index => after.U[index] === 'U' && after.D[index] === 'D'), `${item.id} must solve the 2×2 corners`)
    assert(['F', 'R', 'B', 'L'].every(face => new Set([0, 2, 6, 8].map(index => after[face][index])).size === 1), `${item.id} must finish each side as one color`)
  }
}

const url = process.argv[2] || 'http://127.0.0.1:3333/#2x2'
const server = process.argv[2] ? null : spawn(process.execPath, ['.output/server/index.mjs'], { env: { ...process.env, PORT: '3333', HOST: '127.0.0.1' }, stdio: 'ignore' })
if (server) for (let attempt = 0; attempt < 120; attempt++) { try { if ((await fetch('http://127.0.0.1:3333/')).ok) break } catch {} await new Promise(resolve => setTimeout(resolve, 250)) }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' })
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', error => errors.push(error.message))
fs.mkdirSync('.screenshots', { recursive: true })
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('.two2-course').waitFor()
  assert.equal(await page.locator('.two2-step').count(), 3)
  assert.equal(await page.locator('.two2-step-visual .cube-3d-scene').count(), 3, 'beginner steps use 3D diagrams')
  assert(await page.locator('.two2-step-visual [data-sticker]').count() >= 36, 'visible 2x2 corner stickers render in 3D')
  for (const [method, count] of [['Ortega', 12], ['CLL', 42], ['EG-1', 43], ['EG-2', 43]]) {
    await page.locator('.two2-methods button').filter({ hasText: method }).click()
    assert.equal(await page.locator('.two2-case').count(), count, `${method} rendered cases`)
    assert.equal(await page.locator('.two2-case > .two2-diagram').count(), count, `${method} rendered diagrams`)
    assert(await page.locator('.two2-video iframe').isVisible(), `${method} video`)
    assert.equal(await page.locator('.two2-steps-compact article a').count(), method === 'Ortega' ? 3 : 2, `${method} stage videos`)
    if (method === 'EG-2') {
      await page.locator('.two2-case').first().scrollIntoViewIfNeeded()
      await page.screenshot({ path: '.screenshots/two-by-two-eg2.png' })
    }
  }
  await page.locator('.two2-library-head input').fill('eg2-43')
  assert.equal(await page.locator('.two2-case').count(), 1)
  await page.locator('.two2-library-head input').fill('R2 F2 R2')
  assert.equal(await page.locator('.two2-case').count(), 1)
  await page.locator('.two2-methods button').filter({ hasText: 'Yiheng solves' }).click()
  assert.equal(await page.locator('.two2-yiheng article').count(), 4)
  assert.equal(await page.locator('.two2-recon-diagram .two2-diagram').count(), 3)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const method of ['Beginner', 'Ortega', 'CLL', 'EG-1', 'EG-2', 'Yiheng solves']) {
    await page.locator('.two2-methods button').filter({ hasText: method }).click()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${method} mobile overflow`)
  }
  await page.screenshot({ path: '.screenshots/two-by-two-mobile.png' })
  assert.deepEqual(errors, [])
  console.log('Verified 140 source cases, case diagrams, method videos, search, and mobile layout.')
} finally {
  await browser.close()
  server?.kill()
}
