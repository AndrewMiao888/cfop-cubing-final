import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { get, list, put } from '@vercel/blob'
import { createError } from 'h3'
import type { OnlineRace, RacePlayer } from '../../shared/race'
import type { UserProfile } from '../../shared/user-auth'

const racePrefix = 'cubeflow/races-v1/'
const queuePath = `${racePrefix}queue.json`
const localRoot = () => (process.env.CUBEFLOW_AUTH_DIR || '').trim()
const blobToken = () => process.env.BLOB_READ_WRITE_TOKEN
const racePath = (id: string) => `${racePrefix}${id}.json`
const submissionPath = (raceId: string, round: number, userId: string) => `${racePrefix}submissions/${raceId}/${round}/${userId}.json`
const safeId = (value: string) => /^[a-z0-9-]{12,80}$/i.test(value)

async function readJson<T>(path: string): Promise<T | null> {
  const root = localRoot()
  if (root) {
    try { return JSON.parse(await readFile(join(root, path.replaceAll('/', '_')), 'utf8')) as T }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
  }
  let result
  try { result = await get(path, { access: 'private', useCache: false, token: blobToken() }) }
  catch (error) {
    if (!(error instanceof Error) || !error.message.includes('403 Forbidden')) throw error
    const found = await list({ prefix: path, limit: 1, token: blobToken() })
    if (found.blobs.some(blob => blob.pathname === path)) throw error
    return null
  }
  return result?.stream ? await new Response(result.stream).json() as T : null
}

async function writeJson(path: string, value: unknown, overwrite = true) {
  const root = localRoot()
  if (root) {
    await mkdir(root, { recursive: true })
    await writeFile(join(root, path.replaceAll('/', '_')), JSON.stringify(value), { flag: overwrite ? 'w' : 'wx', mode: 0o600 })
    return
  }
  await put(path, JSON.stringify(value), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: overwrite, token: blobToken() })
}

function scrambleFor(raceId: string, round: number) {
  const bytes = createHash('sha256').update(`${raceId}:${round}`).digest()
  const faces = ['R', 'L', 'U', 'D', 'F', 'B'], suffixes = ['', "'", '2']
  const moves: string[] = []
  let previous = '', byte = 0
  while (moves.length < 20) {
    const face = faces[bytes[byte++ % bytes.length]! % faces.length]!
    if (face === previous) continue
    moves.push(face + suffixes[bytes[byte++ % bytes.length]! % suffixes.length])
    previous = face
  }
  return moves.join(' ')
}

function player(user: UserProfile): RacePlayer { return { id: user.id, displayName: user.displayName, score: 0, times: [] } }
function validRace(value: OnlineRace | null): value is OnlineRace { return !!value && safeId(value.id) && Array.isArray(value.players) && value.players.length <= 2 && Number.isInteger(value.round) }

export function onlineRacesConfigured() { return !!(localRoot() || blobToken() || (process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN)) }

export async function matchRace(user: UserProfile): Promise<OnlineRace> {
  if (!onlineRacesConfigured()) throw createError({ statusCode: 503, statusMessage: 'Online races are not configured.' })
  const queue = await readJson<{ raceId: string; userId: string; createdAt: string }>(queuePath)
  if (queue?.raceId && queue.userId !== user.id && Date.now() - Date.parse(queue.createdAt) < 120_000) {
    const waiting = await readJson<OnlineRace>(racePath(queue.raceId))
    if (validRace(waiting) && waiting.status === 'waiting' && waiting.players[0]?.id === queue.userId) {
      const race = { ...waiting, status: 'active' as const, players: [...waiting.players, player(user)], updatedAt: new Date().toISOString() }
      await writeJson(racePath(race.id), race)
      await writeJson(queuePath, { raceId: '', userId: '', createdAt: new Date().toISOString() })
      return race
    }
  }
  const id = `${Date.now().toString(36)}-${randomBytes(8).toString('hex')}`
  const now = new Date().toISOString()
  const race: OnlineRace = { id, status: 'waiting', players: [player(user)], round: 1, scramble: scrambleFor(id, 1), winnerId: null, createdAt: now, updatedAt: now }
  await writeJson(racePath(id), race, false)
  await writeJson(queuePath, { raceId: id, userId: user.id, createdAt: now })
  return race
}

export async function getRace(id: string): Promise<OnlineRace | null> {
  if (!safeId(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid race.' })
  const race = await readJson<OnlineRace>(racePath(id))
  if (!validRace(race) || race.status !== 'active' || race.players.length !== 2) return race
  const submissions = await Promise.all(race.players.map(item => readJson<{ timeMs: number }>(submissionPath(id, race.round, item.id))))
  if (submissions.some(item => !item)) return race
  const times = submissions.map(item => item!.timeMs)
  const winnerIndex = times[0]! <= times[1]! ? 0 : 1
  const players = race.players.map((item, index) => ({ ...item, score: item.score + (index === winnerIndex ? 1 : 0), times: [...item.times, times[index]!] }))
  const winner = players.find(item => item.score >= 5)
  const nextRound = race.round + 1
  const updated: OnlineRace = { ...race, players, round: nextRound, scramble: winner ? race.scramble : scrambleFor(id, nextRound), winnerId: winner?.id || null, status: winner ? 'complete' : 'active', updatedAt: new Date().toISOString() }
  await writeJson(racePath(id), updated)
  return updated
}

export async function submitRaceTime(id: string, user: UserProfile, round: number, timeMs: number) {
  const race = await getRace(id)
  if (!race || race.status !== 'active' || race.round !== round || !race.players.some(item => item.id === user.id)) throw createError({ statusCode: 409, statusMessage: 'This round is no longer accepting times.' })
  if (!Number.isFinite(timeMs) || timeMs < 0 || timeMs > 600_000) throw createError({ statusCode: 400, statusMessage: 'Invalid solve time.' })
  try { await writeJson(submissionPath(id, round, user.id), { timeMs, submittedAt: new Date().toISOString() }, false) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST' && !(error instanceof Error && /already exists|409 Conflict/i.test(error.message))) throw error }
  return await getRace(id)
}

export async function leaveRace(id: string, user: UserProfile) {
  const race = await getRace(id)
  if (!race || !race.players.some(item => item.id === user.id)) return null
  const updated: OnlineRace = { ...race, status: 'cancelled', updatedAt: new Date().toISOString() }
  await writeJson(racePath(id), updated)
  return updated
}
