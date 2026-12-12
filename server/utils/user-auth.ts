import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { get, list, put } from '@vercel/blob'
import type { H3Event } from 'h3'
import { createError, deleteCookie, getCookie, getRequestURL, setCookie } from 'h3'
import type { UserProfile } from '../../shared/user-auth'

type StoredUser = UserProfile & {
  version: 1
  salt: string
  passwordHash: string
  createdAt: string
}

const scryptAsync = promisify(scrypt)
const prefix = 'cubeflow/users-v1/'
const cookieName = 'cubeflow-user-v1'
const sessionSeconds = 60 * 60 * 24 * 7
const fakeSalt = '0'.repeat(32)
const cleanSecret = (value: string | undefined) => (value || '').replace(/^\uFEFF/, '').trim().replace(/^(["'])(.*)\1$/, '$2')
const blobToken = () => process.env.BLOB_READ_WRITE_TOKEN
const sessionSecret = () => cleanSecret(process.env.AUTH_SECRET) || cleanSecret(process.env.BLOB_READ_WRITE_TOKEN) || cleanSecret(process.env.CMS_PASSWORD_HASH)
const localDirectory = () => (process.env.CUBEFLOW_AUTH_DIR || '').trim()

export function userAuthConfigured() {
  return !!sessionSecret() && !!(localDirectory() || process.env.BLOB_READ_WRITE_TOKEN || (process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN))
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
  return typeof value === 'string' && value.length >= 10 && value.length <= 128
}

function idForEmail(email: string) { return createHash('sha256').update(email).digest('hex') }
function pathForId(id: string) { return `${prefix}${id}.json` }
function publicUser(user: StoredUser): UserProfile { return { id: user.id, email: user.email, displayName: user.displayName } }

async function passwordHash(password: string, salt: string) {
  return (await scryptAsync(password, Buffer.from(salt, 'hex'), 64) as Buffer).toString('hex')
}

async function readUser(id: string): Promise<StoredUser | null> {
  let value: Partial<StoredUser>
  const directory = localDirectory()
  if (directory) {
    try { value = JSON.parse(await readFile(join(directory, `${id}.json`), 'utf8')) as Partial<StoredUser> }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  } else {
    const path = pathForId(id)
    let result
    try { result = await get(path, { access: 'private', useCache: false, token: blobToken() }) }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes('403 Forbidden')) throw error
      const found = await list({ prefix: path, limit: 1, token: blobToken() })
      if (found.blobs.some(blob => blob.pathname === path)) throw error
      return null
    }
    if (!result?.stream) return null
    value = await new Response(result.stream).json() as Partial<StoredUser>
  }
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
  const directory = localDirectory()
  if (directory) {
    await mkdir(directory, { recursive: true })
    try { await writeFile(join(directory, `${id}.json`), JSON.stringify(user), { flag: 'wx', mode: 0o600 }) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw createError({ statusCode: 409, statusMessage: 'An account already exists for this email.' })
      throw error
    }
    return publicUser(user)
  }
  try {
    await put(pathForId(id), JSON.stringify(user), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: false, token: blobToken() })
  } catch (error) {
    if (error instanceof Error && /already exists|409 Conflict/i.test(error.message)) throw createError({ statusCode: 409, statusMessage: 'An account already exists for this email.' })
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
