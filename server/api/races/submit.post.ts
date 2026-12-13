import { authenticatedUser } from '../../utils/user-auth'
import { submitRaceTime } from '../../utils/race'
import { validRequestOrigin } from '../../utils/cms'

export default defineEventHandler(async event => {
  if (!validRequestOrigin(event)) throw createError({ statusCode: 403, statusMessage: 'Invalid request origin.' })
  const user = await authenticatedUser(event)
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Sign in to race online.' })
  const body = await readBody<{ id?: unknown; round?: unknown; timeMs?: unknown }>(event)
  if (typeof body?.id !== 'string' || !Number.isInteger(body.round) || typeof body.timeMs !== 'number') throw createError({ statusCode: 400, statusMessage: 'Invalid race submission.' })
  return { race: await submitRaceTime(body.id, user, body.round as number, body.timeMs) }
})
