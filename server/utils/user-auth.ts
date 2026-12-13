import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { H3Event } from 'h3'
import { createError, deleteCookie, getCookie, getRequestURL, setCookie } from 'h3'
import type { UserProfile } from '../../shared/user-auth'
import { cubeflowDatabase } from './database'

type StoredUser = UserProfile & {
  version: 1
  salt: string
  passwordHash: string
  createdAt: string
}

const scryptAsync = promisify(scrypt)
const cookieName = 'cubeflow-user-v1'
const sessionSeconds = 60 * 60 * 24 * 7
const fakeSalt = '0'.repeat(32)
const cleanSecret = (value: string | undefined) => (value || '').replace(/^\uFEFF/, '').trim().replace(/^(["'])(.*)\1$/, '$2')
const sessionSecret = () => cleanSecret(process.env.AUTH_SECRET) || cleanSecret(process.env.BLOB_READ_WRITE_TOKEN) || cleanSecret(process.env.CMS_PASSWORD_HASH)
const sharedLoginPassword = () => cleanSecret(process.env.CUBEFLOW_SHARED_PASSWORD)
const configuredNames = () => (process.env.CUBEFLOW_LOGIN_USERS || 'Darius,Andrew').split(',').map(value => value.trim()).filter(Boolean)
const accountEmail = (name: string) => `${name.toLowerCase()}@accounts.cubeflow.local`

export function userAuthConfigured() {
  return !!sessionSecret() && validUserPassword(sharedLoginPassword())
}

export function normalizeLoginName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  return configuredNames().find(item => item.toLowerCase() === name.toLowerCase()) || null
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

export function normalizeDisplayName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/\s+/g, ' ')
  return name.length >= 2 && name.length <= 40 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null
}

export function validUserPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128
}

function idForEmail(email: string) { return createHash('sha256').update(email).digest('hex') }
function publicUser(user: StoredUser): UserProfile { return { id: user.id, email: user.email, displayName: user.displayName } }

async function passwordHash(password: string, salt: string) {
  return (await scryptAsync(password, Buffer.from(salt, 'hex'), 64) as Buffer).toString('hex')
}

async function readUser(id: string): Promise<StoredUser | null> {
  const row = cubeflowDatabase().prepare('SELECT id, email, display_name, salt, password_hash, created_at FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined
  if (!row) return null
  const value: Partial<StoredUser> = { version: 1, id: String(row.id), email: String(row.email), displayName: String(row.display_name), salt: String(row.salt), passwordHash: String(row.password_hash), createdAt: String(row.created_at) }
  if (value.version !== 1 || value.id !== id || normalizeEmail(value.email) !== value.email ||
      normalizeDisplayName(value.displayName) !== value.displayName ||
      typeof value.salt !== 'string' || !/^[a-f\d]{32}$/i.test(value.salt) ||
      typeof value.passwordHash !== 'string' || !/^[a-f\d]{128}$/i.test(value.passwordHash)) {
    throw createError({ statusCode: 500, statusMessage: 'Stored account data is invalid.' })
  }
  return value as StoredUser
}

export async function registerUser(email: string, displayName: string, password: string): Promise<UserProfile> {
  const id = idForEmail(email)
  if (await readUser(id)) throw createError({ statusCode: 409, statusMessage: 'An account already exists for this email.' })
  const salt = randomBytes(16).toString('hex')
  const user: StoredUser = { version: 1, id, email, displayName, salt, passwordHash: await passwordHash(password, salt), createdAt: new Date().toISOString() }
  try {
    cubeflowDatabase().prepare('INSERT INTO users (id, email, display_name, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(user.id, user.email, user.displayName, user.salt, user.passwordHash, user.createdAt)
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed|PRIMARY KEY/i.test(error.message)) throw createError({ statusCode: 409, statusMessage: 'An account already exists for this email.' })
    throw error
  }
  return publicUser(user)
}

export async function verifyUser(email: string, password: string): Promise<UserProfile | null> {
  const user = await readUser(idForEmail(email))
  const calculated = await passwordHash(password, user?.salt || fakeSalt)
  if (!user || !timingSafeEqual(Buffer.from(calculated, 'hex'), Buffer.from(user.passwordHash, 'hex'))) return null
  return publicUser(user)
}

async function ensureConfiguredUsers() {
  const password = sharedLoginPassword()
  for (const name of configuredNames()) {
    const email = accountEmail(name)
    if (!await readUser(idForEmail(email))) await registerUser(email, name, password)
  }
}

export async function verifyLoginUser(name: string, password: string) {
  await ensureConfiguredUsers()
  return verifyUser(accountEmail(name), password)
}

function signature(id: string, expires: string) {
  return createHmac('sha256', sessionSecret()).update(`cubeflow-user-v1:${id}:${expires}`).digest('hex')
}

export function startUserSession(event: H3Event, user: UserProfile) {
  const expires = String(Date.now() + sessionSeconds * 1000)
  setCookie(event, cookieName, `${user.id}.${expires}.${signature(user.id, expires)}`, {
    httpOnly: true, sameSite: 'strict', secure: getRequestURL(event).protocol === 'https:',
    path: '/', maxAge: sessionSeconds
  })
}

export function endUserSession(event: H3Event) { deleteCookie(event, cookieName, { path: '/' }) }

export async function authenticatedUser(event: H3Event): Promise<UserProfile | null> {
  if (!userAuthConfigured()) return null
  const [id, expires, mac] = (getCookie(event, cookieName) || '').split('.')
  if (!id || !expires || !mac || !/^[a-f\d]{64}$/i.test(id) || !/^\d{13}$/.test(expires) || Number(expires) <= Date.now() || !/^[a-f\d]{64}$/i.test(mac)) return null
  const expected = signature(id, expires)
  if (!timingSafeEqual(Buffer.from(mac, 'hex'), Buffer.from(expected, 'hex'))) return null
  const user = await readUser(id)
  return user ? publicUser(user) : null
}
