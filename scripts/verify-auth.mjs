import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const authDir = await mkdtemp(join(tmpdir(), 'cubeflow-auth-'))
const port = 24000 + Math.floor(Math.random() * 10000)
const base = `http://127.0.0.1:${port}`
const email = `race-${randomBytes(6).toString('hex')}@example.test`
const password = `Test-password-${randomBytes(8).toString('hex')}`
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(port), AUTH_SECRET: randomBytes(32).toString('hex'), CUBEFLOW_AUTH_DIR: authDir, BLOB_READ_WRITE_TOKEN: '', CMS_PASSWORD_HASH: '' },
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
  await page.getByRole('button', { name: /Tools/ }).click()
  await page.locator('.timer-tool-menu button').filter({ hasText: 'Race CPU' }).click()
  await page.getByRole('heading', { name: 'Sign in to battle.' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Start first to 5' }).count(), 0)
  await page.getByRole('button', { name: 'Sign up', exact: true }).click()
  await page.getByLabel('Display name').fill('Test Cubber')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByRole('heading', { name: '1v1 CPU battle' }).waitFor()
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
  await page.getByRole('button', { name: /Tools/ }).click()
  await page.locator('.timer-tool-menu button').filter({ hasText: 'Race CPU' }).click()
  await page.getByRole('heading', { name: '1v1 CPU battle' }).waitFor()

  const duplicate = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, displayName: 'Test Cubber', password }) })
  assert.equal(duplicate.status, 409)
  console.log('Verified account signup, login, session cookie, logout, CMS separation, and a signed-in first-to-five CPU battle.')
} finally {
  await browser?.close()
  server.kill()
  if (!resolve(authDir).startsWith(`${resolve(tmpdir())}${sep}`)) throw new Error('Refusing to remove auth test data outside the temporary directory.')
  await rm(authDir, { recursive: true, force: true })
}
