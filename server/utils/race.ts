import { createHash, randomBytes } from 'node:crypto'
import { createError } from 'h3'
import type { OnlineRace, RacePlayer } from '../../shared/race'
import type { UserProfile } from '../../shared/user-auth'
import { cubeflowDatabase } from './database'

const safeId = (value: string) => /^[a-z0-9-]{12,80}$/i.test(value)

function readRace(id: string): OnlineRace | null {
  const row = cubeflowDatabase().prepare('SELECT payload FROM races WHERE id = ?').get(id) as { payload: string } | undefined
  return row ? JSON.parse(row.payload) as OnlineRace : null
}

function writeRace(race: OnlineRace, overwrite = true) {
  const db = cubeflowDatabase()
  if (overwrite) db.prepare('INSERT INTO races (id, payload, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at').run(race.id, JSON.stringify(race), race.createdAt, race.updatedAt)
  else db.prepare('INSERT INTO races (id, payload, created_at, updated_at) VALUES (?, ?, ?, ?)').run(race.id, JSON.stringify(race), race.createdAt, race.updatedAt)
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

export function onlineRacesConfigured() { return true }

export async function matchRace(user: UserProfile): Promise<OnlineRace> {
  if (!onlineRacesConfigured()) throw createError({ statusCode: 503, statusMessage: 'Online races are not configured.' })
  const queueRow = cubeflowDatabase().prepare('SELECT race_id, user_id, created_at FROM race_queue WHERE slot = 1').get() as { race_id: string; user_id: string; created_at: string } | undefined
  const queue = queueRow ? { raceId: queueRow.race_id, userId: queueRow.user_id, createdAt: queueRow.created_at } : null
  if (queue?.raceId && queue.userId !== user.id && Date.now() - Date.parse(queue.createdAt) < 120_000) {
    const waiting = readRace(queue.raceId)
    if (validRace(waiting) && waiting.status === 'waiting' && waiting.players[0]?.id === queue.userId) {
      const race = { ...waiting, status: 'active' as const, players: [...waiting.players, player(user)], updatedAt: new Date().toISOString() }
      writeRace(race)
      cubeflowDatabase().prepare('DELETE FROM race_queue WHERE slot = 1').run()
      return race
    }
  }
  const id = `${Date.now().toString(36)}-${randomBytes(8).toString('hex')}`
  const now = new Date().toISOString()
  const race: OnlineRace = { id, status: 'waiting', players: [player(user)], round: 1, scramble: scrambleFor(id, 1), winnerId: null, createdAt: now, updatedAt: now }
  writeRace(race, false)
  cubeflowDatabase().prepare('INSERT INTO race_queue (slot, race_id, user_id, created_at) VALUES (1, ?, ?, ?) ON CONFLICT(slot) DO UPDATE SET race_id = excluded.race_id, user_id = excluded.user_id, created_at = excluded.created_at').run(id, user.id, now)
  return race
}

export async function getRace(id: string): Promise<OnlineRace | null> {
  if (!safeId(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid race.' })
  const race = readRace(id)
  if (!validRace(race) || race.status !== 'active' || race.players.length !== 2) return race
  const statement = cubeflowDatabase().prepare('SELECT time_ms FROM race_submissions WHERE race_id = ? AND round = ? AND user_id = ?')
  const submissions = race.players.map(item => statement.get(id, race.round, item.id) as { time_ms: number } | undefined)
  if (submissions.some(item => !item)) return race
  const times = submissions.map(item => item!.time_ms)
  const winnerIndex = times[0]! <= times[1]! ? 0 : 1
  const players = race.players.map((item, index) => ({ ...item, score: item.score + (index === winnerIndex ? 1 : 0), times: [...item.times, times[index]!] }))
  const winner = players.find(item => item.score >= 5)
  const nextRound = race.round + 1
  const updated: OnlineRace = { ...race, players, round: nextRound, scramble: winner ? race.scramble : scrambleFor(id, nextRound), winnerId: winner?.id || null, status: winner ? 'complete' : 'active', updatedAt: new Date().toISOString() }
  writeRace(updated)
  return updated
}

export async function submitRaceTime(id: string, user: UserProfile, round: number, timeMs: number) {
  const race = await getRace(id)
  if (!race || race.status !== 'active' || race.round !== round || !race.players.some(item => item.id === user.id)) throw createError({ statusCode: 409, statusMessage: 'This round is no longer accepting times.' })
  if (!Number.isFinite(timeMs) || timeMs < 0 || timeMs > 600_000) throw createError({ statusCode: 400, statusMessage: 'Invalid solve time.' })
  cubeflowDatabase().prepare('INSERT OR IGNORE INTO race_submissions (race_id, round, user_id, time_ms, submitted_at) VALUES (?, ?, ?, ?, ?)').run(id, round, user.id, Math.round(timeMs), new Date().toISOString())
  return await getRace(id)
}

export async function leaveRace(id: string, user: UserProfile) {
  const race = await getRace(id)
  if (!race || !race.players.some(item => item.id === user.id)) return null
  const updated: OnlineRace = { ...race, status: 'cancelled', updatedAt: new Date().toISOString() }
  writeRace(updated)
  return updated
}
