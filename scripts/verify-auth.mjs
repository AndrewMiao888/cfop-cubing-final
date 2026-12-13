import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium, request } from 'playwright'

const authDir = await mkdtemp(join(tmpdir(), 'cubeflow-auth-'))
const databasePath = join(authDir, 'cubeflow.sqlite')
const port = 24000 + Math.floor(Math.random() * 10000)
const base = `http://127.0.0.1:${port}`
const email = `race-${randomBytes(6).toString('hex')}@example.test`
const password = `Test-password-${randomBytes(8).toString('hex')}`
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(port), AUTH_SECRET: randomBytes(32).toString('hex'), CUBEFLOW_DB_PATH: databasePath, CUBEFLOW_AUTH_DIR: '', BLOB_READ_WRITE_TOKEN: '', CMS_PASSWORD_HASH: '' },
  stdio: ['ignore', 'pipe', 'pipe']
})
let serverOutput = ''
server.stdout.on('data', data => { serverOutput = (serverOutput + data.toString()).slice(-4000) })
server.stderr.on('data', data => { serverOutput = (serverOutput + data.toString()).slice(-4000) })
let browser
let lastResponse = ''

async function api(path, options = {}) {
  return fetch(`${base}${path}`, { ...options, headers: { 'Content-Type': 'application/json', Origin: base, ...options.headers } })
}

async function assertTimerButtonsDoNotOverlap(page, label) {
  const buttons = page.locator('.timer-stage button:visible')
  const boxes = []
  for (let index = 0; index < await buttons.count(); index++) {
    const box = await buttons.nth(index).boundingBox()
    if (box) boxes.push({ index, ...box })
  }
  for (let left = 0; left < boxes.length; left++) for (let right = left + 1; right < boxes.length; right++) {
    const a = boxes[left], b = boxes[right]
    const overlaps = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5
    assert.equal(overlaps, false, `${label}: timer buttons ${a.index} and ${b.index} overlap`)
  }
}

try {
  let ready = false
  for (let attempt = 0; attempt < 480; attempt++) {
    try { const response = await fetch(base); lastResponse = `${response.status} ${(await response.text()).slice(0, 200)}`; if (response.ok) { ready = true; break } } catch (error) { lastResponse = String(error) }
    if (server.exitCode !== null) break
    await new Promise(resolvePromise => setTimeout(resolvePromise, 250))
  }
  assert(ready, `Auth test server did not start. Last response: ${lastResponse}. ${serverOutput}`)

  const initial = await api('/api/auth/me')
  assert.equal(initial.status, 200)
  assert.deepEqual(await initial.json(), { configured: true, authenticated: false, user: null })
  const invalid = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, displayName: 'Test Cubber', password: 'short' }) })
  assert.equal(invalid.status, 400)

  const installedChrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  browser = await chromium.launch({ headless: true, ...(existsSync(installedChrome) ? { executablePath: installedChrome } : {}) })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  await page.locator('.timer-nav').waitFor()
  await assertTimerButtonsDoNotOverlap(page, 'desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await assertTimerButtonsDoNotOverlap(page, 'mobile')
  await page.setViewportSize({ width: 1440, height: 900 })
  assert.equal(await page.locator('video, iframe').count(), 0, 'The modern timer must not include video surfaces')
  assert.equal(await page.getByText('Learning studio', { exact: true }).count(), 0, 'The modern timer must not link into the legacy UI')
  const legacyPage = await context.newPage()
  await legacyPage.goto(`${base}/og`, { waitUntil: 'domcontentloaded' })
  await legacyPage.locator('.side-nav').waitFor()
  await legacyPage.close()
  await page.keyboard.press('/')
  await page.locator('#global-alg-search-title').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.timer-nav button').filter({ hasText: /^Race/ }).click()
  await page.getByRole('heading', { name: 'Sign in to battle.' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Start first to 5' }).count(), 0)
  await page.getByRole('button', { name: 'Sign up', exact: true }).click()
  await page.getByLabel('Display name').fill('Test Cubber')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByRole('heading', { name: '1v1 battle' }).waitFor()
  assert.equal((await readFile(databasePath)).subarray(0, 15).toString(), 'SQLite format 3', 'Accounts and races must use a real SQLite database')
  await page.getByRole('button', { name: 'CPU', exact: true }).click()
  const userCookie = (await context.cookies()).find(cookie => cookie.name === 'cubeflow-user-v1')
  assert(userCookie?.httpOnly, 'User session must be HttpOnly')
  assert.equal(userCookie.sameSite, 'Strict')

  const cms = await context.request.get(`${base}/api/cms`)
  assert.equal(cms.status(), 200)
  assert.equal((await cms.json()).authenticated, false, 'User accounts must not grant CMS editor access')

  await page.getByRole('button', { name: 'Start first to 5' }).click()
  const display = page.locator('.timer-display')
  for (let round = 1; round <= 5; round++) {
    await display.dispatchEvent('pointerdown')
    await page.waitForTimeout(600)
    await display.dispatchEvent('pointerup')
    await display.dispatchEvent('pointerdown')
    await display.dispatchEvent('pointerup')
    await page.locator('.timer-race-score b').first().getByText(String(round), { exact: true }).waitFor()
  }
  await page.getByText('You won the battle').waitFor()
  await page.getByRole('button', { name: 'Result' }).click()
  await page.getByRole('heading', { name: 'You wins the battle' }).waitFor()
  assert.deepEqual(pageErrors, [])

  await page.getByRole('button', { name: 'Open account menu' }).click()
  await page.locator('.timer-account-menu button').filter({ hasText: 'Account' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('button', { name: 'Log in', exact: true }).last().waitFor()
  const wrong = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: 'Wrong-password-123' }) })
  assert.equal(wrong.status, 401)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log in', exact: true }).last().click()
  await page.getByText('Ready for 1v1 battles').waitFor()
  await page.locator('.timer-nav button').filter({ hasText: 'Algs' }).click()
  assert((await page.locator('.alg-catalog button').count()) > 800, 'The trainer must display the complete bundled algorithm catalog')
  for (const set of ['F2L', 'OLL', 'PLL', 'ZBLL', 'CMLL']) assert.equal(await page.locator('.alg-trainer-side button').filter({ hasText: new RegExp(`^${set}`) }).count(), 1)
  await page.locator('.timer-nav button').filter({ hasText: /^Race/ }).click()
  await page.getByRole('heading', { name: '1v1 battle' }).waitFor()

  const second = await request.newContext({ baseURL: base, extraHTTPHeaders: { 'Content-Type': 'application/json', Origin: base } })
  const secondEmail = `opponent-${randomBytes(6).toString('hex')}@example.test`
  const secondSignup = await second.post('/api/auth/signup', { data: { email: secondEmail, displayName: 'Race Opponent', password } })
  assert.equal(secondSignup.status(), 200)
  const waiting = await context.request.post(`${base}/api/races/match`, { headers: { Origin: base } })
  assert.equal(waiting.status(), 200)
  const waitingRace = (await waiting.json()).race
  assert.equal(waitingRace.status, 'waiting')
  const matched = await second.post('/api/races/match')
  assert.equal(matched.status(), 200)
  const matchedRace = (await matched.json()).race
  assert.equal(matchedRace.id, waitingRace.id)
  assert.equal(matchedRace.status, 'active')
  for (let round = 1; round <= 5; round++) {
    assert.equal((await context.request.post(`${base}/api/races/submit`, { headers: { Origin: base }, data: { id: matchedRace.id, round, timeMs: 4000 } })).status(), 200)
    assert.equal((await second.post('/api/races/submit', { data: { id: matchedRace.id, round, timeMs: 5000 } })).status(), 200)
    const state = await context.request.get(`${base}/api/races/state?id=${matchedRace.id}`)
    assert.equal(state.status(), 200)
  }
  const completed = (await (await context.request.get(`${base}/api/races/state?id=${matchedRace.id}`)).json()).race
  assert.equal(completed.status, 'complete')
  assert.equal(completed.players.find(player => player.displayName === 'Test Cubber').score, 5)
  await second.dispose()

  const duplicate = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, displayName: 'Test Cubber', password }) })
  assert.equal(duplicate.status, 409)
  console.log('Verified signup, login, CMS separation, CPU battle, and a signed-in two-player first-to-five online race.')
} finally {
  await Promise.race([browser ? browser.close() : Promise.resolve(), new Promise(resolvePromise => setTimeout(resolvePromise, 5000))])
  server.kill()
  if (server.exitCode === null) await Promise.race([new Promise(resolvePromise => server.once('exit', resolvePromise)), new Promise(resolvePromise => setTimeout(resolvePromise, 5000))])
  if (!resolve(authDir).startsWith(`${resolve(tmpdir())}${sep}`)) throw new Error('Refusing to remove auth test data outside the temporary directory.')
  for (let attempt = 0; attempt < 10; attempt++) {
    try { await rm(authDir, { recursive: true, force: true }); break }
    catch (error) { if ((error).code !== 'EBUSY' || attempt === 9) throw error; await new Promise(resolvePromise => setTimeout(resolvePromise, 200)) }
  }
}
